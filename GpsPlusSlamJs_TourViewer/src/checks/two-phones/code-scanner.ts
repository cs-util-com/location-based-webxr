/**
 * Reads a QR code from the camera picture: with the browser's own detector
 * where it works, else with a script decoder that is kept with the page.
 *
 * Sidecar: `code-scanner.ts.md`.
 */

import { createBarcodeDetectorFrontEnd } from "gps-plus-slam-app-framework/ar/qr/qr-frontend";

import { sleep } from "../../sleep";

type ReadCode = (image: ImageData) => Promise<string | null>;

/** The script decoder; the browser fetches it once, with the page's copy. */
export async function loadScriptDecoder(): Promise<ReadCode> {
  const [reader, wasm] = await Promise.all([
    import("zxing-wasm/reader"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);
  await reader.prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? wasm.default : prefix + path,
    },
    fireImmediately: true,
  });
  return async (image) => {
    const [found] = await reader.readBarcodes(image, {
      formats: ["QRCode"],
      maxNumberOfSymbols: 1,
    });
    return found?.isValid === true ? found.text : null;
  };
}

function nativeDecoder(): ReadCode | null {
  const detector = createBarcodeDetectorFrontEnd();
  return detector === null
    ? null
    : async (image) => (await detector.detect(image))?.text ?? null;
}

/** After this many pictures without a code the script decoder helps too. */
const PATIENCE = 15;

/**
 * One reader from both: the detector alone while it may still find the
 * code. It can be present and yet never find anything, when the phone has
 * not downloaded its part of it.
 */
export function createCodeReader(
  native: ReadCode | null = nativeDecoder(),
  loadScript: () => Promise<ReadCode> = loadScriptDecoder,
): ReadCode {
  let misses = native === null ? PATIENCE : 0;
  let script: Promise<ReadCode> | null = null;
  return async (image) => {
    if (native !== null) {
      try {
        const text = await native(image);
        if (text !== null) return text;
        misses += 1;
      } catch {
        misses = PATIENCE;
      }
    }
    if (misses < PATIENCE) return null;
    script ??= loadScript();
    return (await script)(image);
  };
}

/** Wide enough for the code, small enough for the script decoder. */
const MAX_WIDTH_PX = 1280;
const PAUSE_MS = 100;

/** The picture now on the video, or `null` before the first one. */
function pictureOf(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): ImageData | null {
  const { videoWidth, videoHeight } = video;
  if (videoWidth === 0) return null;
  const scale = Math.min(1, MAX_WIDTH_PX / Math.max(videoWidth, videoHeight));
  canvas.width = Math.round(videoWidth * scale);
  canvas.height = Math.round(videoHeight * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("The browser gave no canvas.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Looks until `onText` takes a code (returns `true`) or `signal` ends it. */
export async function scanCodes(
  video: HTMLVideoElement,
  read: ReadCode,
  onText: (text: string) => Promise<boolean>,
  signal: AbortSignal,
): Promise<void> {
  const canvas = video.ownerDocument.createElement("canvas");
  while (!signal.aborted) {
    const picture = pictureOf(video, canvas);
    const text = picture === null ? null : await read(picture);
    if (signal.aborted) return;
    if (text !== null && (await onText(text))) return;
    await sleep(PAUSE_MS);
  }
}
