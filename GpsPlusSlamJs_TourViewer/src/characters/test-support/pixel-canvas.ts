/**
 * Test-only: real PNG pixels without a browser. `pngOfPixels` writes a PNG and
 * `pixelsOfPng` reads one; `installPixelCanvas` gives jsdom a decoder and
 * canvases that copy pixels one to one. No premultiplication: what a real
 * canvas does to soft edges is measured in the browser test.
 */
import { deflateSync, inflateSync } from "node:zlib";

import { readChunks, pngHeader } from "../png-text.js";
import { blankImage, type RgbaImage } from "../rgba-image.js";
import { chunk, png } from "./png-file.js";

/** An RGBA picture as a PNG whose rows have no filter. */
export function pngOfPixels(img: RgbaImage): Uint8Array<ArrayBuffer> {
  const stride = img.width * 4;
  const raw = new Uint8Array((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    const row = img.data.subarray(y * stride, (y + 1) * stride);
    raw.set(row, y * (stride + 1) + 1);
  }
  const packed = new Uint8Array(deflateSync(raw, { level: 1 }));
  return new Uint8Array(png(img.width, img.height, 6, [chunk("IDAT", packed)]));
}

/** The pixels of a PNG that `pngOfPixels` wrote, whatever chunks it got. */
export function pixelsOfPng(bytes: Uint8Array): RgbaImage {
  const chunks = readChunks(bytes);
  const { width, height } = pngHeader(chunks)!;
  const raw = inflateSync(chunks.find((c) => c.type === "IDAT")!.data);
  const img = blankImage(width, height);
  const stride = width * 4;
  if (raw.length !== (stride + 1) * height) throw new Error("no such picture");
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1) + 1;
    img.data.set(raw.subarray(from, from + stride), y * stride);
  }
  return img;
}

const pixels = new WeakMap<object, RgbaImage>();

/** The pixels of a canvas or bitmap; a canvas is blank until drawn on. */
function pixelsOf(source: { width: number; height: number }): RgbaImage {
  const known = pixels.get(source);
  if (known?.width === source.width && known.height === source.height) {
    return known;
  }
  const blank = blankImage(source.width, source.height);
  pixels.set(source, blank);
  return blank;
}

/** Copies a rectangle one to one, cut off at the edges of both pictures. */
function copy(
  from: RgbaImage,
  to: RgbaImage,
  [fromX, fromY, w0, h0, toX, toY]: readonly number[],
): void {
  // What is drawn over the left or the upper edge is cut off, too.
  const [cutX, cutY] = [Math.max(0, -toX!), Math.max(0, -toY!)];
  const [sx, sy] = [fromX! + cutX, fromY! + cutY];
  const [dx, dy] = [toX! + cutX, toY! + cutY];
  const [w, h] = [w0! - cutX, h0! - cutY];
  const wide = Math.min(w, from.width - sx, to.width - dx);
  const high = Math.min(h, from.height - sy, to.height - dy);
  for (let y = 0; y < high; y++) {
    const at = ((sy + y) * from.width + sx) * 4;
    to.data.set(
      from.data.subarray(at, at + wide * 4),
      ((dy + y) * to.width + dx) * 4,
    );
  }
}

/** `from` on a picture of its own, `w` times `h`, each pixel the nearest. */
function scaled(from: RgbaImage, w: number, h: number): RgbaImage {
  const to = blankImage(Math.round(w), Math.round(h));
  for (let y = 0; y < to.height; y++) {
    for (let x = 0; x < to.width; x++) {
      const column = Math.floor(((x + 0.5) * from.width) / to.width);
      const row = Math.floor(((y + 0.5) * from.height) / to.height);
      const at = (row * from.width + column) * 4;
      to.data.set(from.data.subarray(at, at + 4), (y * to.width + x) * 4);
    }
  }
  return to;
}

type Sized = { width: number; height: number };

let doesScale = false;

function contextOf(canvas: Sized) {
  return {
    drawImage(source: Sized, ...at: number[]) {
      const from = pixelsOf(source);
      const [sx, sy, w, h, dx, dy, dw, dh] =
        at.length === 2 ? [0, 0, from.width, from.height, ...at] : at;
      if (doesScale && at.length === 4) {
        const [x, y, wide, high] = at as [number, number, number, number];
        const all = scaled(from, wide, high);
        const place = [0, 0, all.width, all.height, x, y].map(Math.round);
        copy(all, pixelsOf(canvas), place);
        return;
      }
      if (at.length !== 2 && (dw !== w || dh !== h)) {
        throw new Error("this canvas does not scale");
      }
      copy(from, pixelsOf(canvas), [sx!, sy!, w!, h!, dx!, dy!]);
    },
    putImageData(img: RgbaImage, x: number, y: number) {
      copy(img, pixelsOf(canvas), [0, 0, img.width, img.height, x, y]);
    },
    getImageData: () => pixelsOf(canvas),
    clearRect(x: number, y: number, w: number, h: number) {
      const none = blankImage(w, h);
      copy(none, pixelsOf(canvas), [0, 0, w, h, x, y]);
    },
  };
}

/** `scales`: a whole picture can be drawn at another size. Without it that
 *  throws, so that a test sees where pixels are not taken one to one. */
export function installPixelCanvas({ scales = false } = {}): void {
  doesScale = scales;
  const page = globalThis as unknown as Record<string, unknown>;
  page.createImageBitmap = async (file: Blob) => {
    const img = pixelsOfPng(new Uint8Array(await file.arrayBuffer()));
    const bitmap = { width: img.width, height: img.height, close() {} };
    pixels.set(bitmap, img);
    return bitmap;
  };
  page.ImageData = class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  };
  page.OffscreenCanvas = class {
    constructor(
      readonly width: number,
      readonly height: number,
    ) {}
    getContext() {
      return contextOf(this);
    }
  };
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return contextOf(this);
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.toBlob = function (done) {
    done(new Blob([pngOfPixels(pixelsOf(this))], { type: "image/png" }));
  };
}
