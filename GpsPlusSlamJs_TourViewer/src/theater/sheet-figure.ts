/**
 * An own figure from a picture that is a whole sheet of poses: cut as the
 * character maker cuts it, and made as from a character that was saved.
 *
 * Sidecar: `sheet-figure.ts.md`.
 */

import { imageInfoOfBlob } from "gps-plus-slam-app-framework/utils/image-header";
import {
  createCutClient,
  CutFailed,
  type CutWorker,
} from "../characters/cut-client";
import { CUT_SETTINGS } from "../characters/cut-settings";
import { canvasOf as drawnOf, pngOf } from "../characters/maker-preview";
import { isOneCharacter } from "../characters/pose-sheet";
import type { RgbaImage } from "../characters/rgba-image";
import { composeSheet } from "../characters/sheet-align";
import type { SheetAnalysis } from "../characters/sheet-analyze";
import { canvasOf, penOf, type SavedPictures } from "./library-sheet";
import { makePicture, type MadePicture } from "./own-picture";

/** So many dots are enough for eight poses as large as a figure is kept. */
const MOST_CUT = 2048 * 2048;
/** A Worker that says nothing for so long is not waited for any more. */
const MOST_S = 30;

interface Options {
  readonly spawn: () => CutWorker;
  /** Ends the cut at once. */
  readonly signal: AbortSignal;
  /** Four or eight figures were found, and are being cut out. */
  readonly onFound?: () => void;
}

export interface SheetFigure {
  readonly made: MadePicture;
  readonly poses: 4 | 8;
}

/** What is cut of `file`; `null` when it cannot be a sheet. */
async function toCut(file: Blob): Promise<Blob | null> {
  const info = await imageInfoOfBlob(file);
  if (info === null) return null;
  const { width, height } = info;
  const dots = width * height;
  if (width < height || dots > CUT_SETTINGS.maxPixels) return null;
  if (dots <= MOST_CUT) return file;
  const bitmap = await createImageBitmap(file);
  try {
    // A photo can lie on its side in the file: its size is that of the bitmap.
    const k = Math.sqrt(MOST_CUT / dots);
    const [w, h] = [bitmap.width, bitmap.height].map((n) => Math.floor(k * n));
    if (w! < h!) return null;
    const canvas = canvasOf(w!, h!);
    const pen = penOf(canvas);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(bitmap, 0, 0, w!, h!);
    return await pngOf(canvas);
  } finally {
    bitmap.close();
  }
}

const rowOf = (frames: readonly RgbaImage[]): Promise<Blob> =>
  pngOf(drawnOf(composeSheet(frames)));

/** As the character maker saves it. */
async function savedOf(cut: SheetAnalysis): Promise<SavedPictures> {
  const { steadyFrames, bottom } = cut;
  return {
    frames: await rowOf(steadyFrames),
    ...(bottom && {
      bottom: { sizes: bottom.sizes, picture: await rowOf(bottom.frames) },
    }),
  };
}

/** `null` when `file` is not surely a sheet of one character, or was called
 *  off. Rejects when the cut itself broke down. */
export async function figureOfSheet(
  file: Blob,
  { spawn, signal, onFound }: Options,
): Promise<SheetFigure | null> {
  const picture = await toCut(file);
  if (picture === null || signal.aborted) return null;
  const client = createCutClient(spawn);
  const end = (): void => client.close();
  signal.addEventListener("abort", end);
  let isLate = false;
  const clock = setTimeout(() => {
    isLate = true;
    end();
  }, MOST_S * 1000);
  try {
    const cut = await client.cut(picture, {}, (phase, state) => {
      if (phase === "poses" && state === "done") onFound?.();
    });
    clearTimeout(clock);
    if (!isOneCharacter(cut)) return null;
    const made = await makePicture(await savedOf(cut));
    return signal.aborted ? null : { made, poses: cut.bottom ? 8 : 4 };
  } catch (e) {
    const isRefused =
      e instanceof CutFailed && !["failed", "crashed"].includes(e.code);
    if (signal.aborted || isRefused) return null;
    if (isLate) {
      const what = `The cut did not answer in ${MOST_S} seconds.`;
      throw new Error(what, { cause: e });
    }
    throw e;
  } finally {
    clearTimeout(clock);
    signal.removeEventListener("abort", end);
    end();
  }
}
