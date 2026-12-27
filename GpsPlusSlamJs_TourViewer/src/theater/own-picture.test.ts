// @vitest-environment jsdom
/**
 * Why these tests matter: the file can come from anybody. What is not looked
 * at before it is decoded can take all the memory of the phone, and three
 * pictures that are cut at the wrong place are three halves of a person.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pngBlob } from "../test-support/png-blob";
import { readFigure } from "./own-picture";

/** What was drawn on which canvas: how far the picture was moved. */
let moved: number[][];
let isClear: boolean;
const close = vi.fn();
const decode = vi.fn((file: Blob & { w?: number }) =>
  Promise.resolve({ width: file.w, height: 100, close }),
);
const fileOf = (w: number): Blob => Object.assign(pngBlob(w, 100), { w });

beforeEach(() => {
  vi.clearAllMocks();
  moved = [];
  isClear = false;
  vi.stubGlobal("createImageBitmap", decode);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: (_: unknown, ...at: number[]) => moved.push(at),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4).fill(isClear ? 0 : 255),
    }),
  } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the picture file of an own figure", () => {
  it("is cut into its three pictures, or is the one", async () => {
    const three = await readFigure(fileOf(150), { hasMouths: true });
    expect(moved.map(([x]) => Math.abs(x!))).toEqual([0, 50, 100]);
    expect(Object.keys(three)).toEqual(["idle", "talk-a", "talk-b"]);
    expect(three.idle).toMatchObject({ width: 50, height: 100 });
    const one = await readFigure(fileOf(150), {});
    expect(Object.keys(one)).toEqual(["idle"]);
    expect(one.idle.width).toBe(150);
    expect(close).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["with too many dots", pngBlob(30_000, 100)],
    ["of another kind", new Blob(["GIF89a"])],
    ["with nothing in it", new Blob([])],
  ])("is not decoded %s", async (_, file) => {
    await expect(readFigure(file, {})).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  });

  // Why this test matters: an empty picture is a figure nobody sees, with a
  // voice from nowhere. The outline with the name says what is wrong.
  it("is refused when nobody is in it", async () => {
    isClear = true;
    await expect(readFigure(fileOf(50), {})).rejects.toThrow("empty");
  });
});
