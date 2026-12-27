/**
 * Test-only: canvases that hold their pixels, of which the DOM of the tests
 * has none. What is drawn takes the nearest pixel and covers what was there.
 * A "file" is the header of a PNG of that size and a number, by which its
 * pixels are found again wherever it was copied to.
 */
import { vi } from "vitest";
import type { Pixels } from "../theater/figure-picture";
import { pngBlob } from "./png-blob";

/** Holds until `vi.unstubAllGlobals` and `vi.restoreAllMocks`. */
export function pixelCanvases() {
  const canvases = new WeakMap<HTMLCanvasElement, Pixels>();
  const files: Pixels[] = [];
  const blank = (width: number, height: number): Pixels => ({
    ...{ width, height, data: new Uint8ClampedArray(width * height * 4) },
  });
  function of(canvas: HTMLCanvasElement): Pixels {
    const { width, height } = canvas;
    const known = canvases.get(canvas);
    if (known?.width === width && known.height === height) return known;
    const made = blank(width, height);
    canvases.set(canvas, made);
    return made;
  }
  const fileOf = (pixels: Pixels): Blob => {
    files.push(pixels);
    const head = pngBlob(pixels.width, pixels.height);
    return new Blob([head, `#${files.length - 1}`], { type: head.type });
  };
  const penOf = (canvas: HTMLCanvasElement) => ({
    drawImage(
      source: HTMLCanvasElement | Pixels,
      left: number,
      top: number,
      w: number = source.width,
      h: number = source.height,
    ): void {
      const from = "data" in source ? source : of(source);
      const to = of(canvas);
      for (let y = 0; y < to.height; y++) {
        for (let x = 0; x < to.width; x++) {
          const [fx, fy] = [
            Math.floor(((x + 0.5 - left) * from.width) / w),
            Math.floor(((y + 0.5 - top) * from.height) / h),
          ];
          const isIn = fx >= 0 && fy >= 0 && fx < from.width;
          if (!isIn || fy >= from.height) continue;
          const at = (fy * from.width + fx) * 4;
          if (from.data[at + 3] === 0) continue;
          to.data.set(from.data.subarray(at, at + 4), (y * to.width + x) * 4);
        }
      }
    },
    getImageData: () => of(canvas),
    putImageData: (pixels: Pixels): void => {
      const { data } = of(canvas);
      if (pixels.data !== data) data.set(pixels.data);
    },
  });
  const decode = vi.fn(async (file: Blob) => {
    const [, number] = /#(\d+)$/.exec(await file.text()) ?? [];
    const pixels = files[Number(number)];
    if (pixels === undefined) throw new Error("broken");
    return { ...pixels, close: () => undefined };
  });
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Pixels["data"],
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  const { prototype } = HTMLCanvasElement;
  vi.spyOn(prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return penOf(this) as never;
  });
  vi.spyOn(prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    done,
  ) {
    done(fileOf(of(this)));
  });
  return { of, fileOf, decode };
}
