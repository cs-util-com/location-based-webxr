// @vitest-environment jsdom
/**
 * Why these tests matter: the file can come from anybody. What is not looked
 * at before it is decoded can take all the memory of the phone, and three
 * pictures that are cut at the wrong place are three halves of a person.
 */
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pngBlob } from "../test-support/png-blob";
import {
  drawn,
  oval,
  person,
  rect,
  torchBearer,
} from "../test-support/figure-pixels";
import { pixelCanvases } from "../test-support/pixel-canvas";
import type { Pixels } from "./figure-picture";
import { performerOf } from "./library-sheet";
import { figureIn, sizeOfFigure } from "./own-figure";
import { makePicture, readFigure } from "./own-picture";
import { MOST_DOTS, whyNoPicture } from "./picture-file";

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

  // Why this test matters: a back taken for a mouth is a head that turns round
  // with every word.
  it("has its back last, with mouths and without", async () => {
    const four = await readFigure(fileOf(200), {
      ...{ hasMouths: true, hasBack: true },
    });
    expect(moved.map(([x]) => Math.abs(x!))).toEqual([0, 50, 100, 150]);
    expect(Object.keys(four)).toEqual(["idle", "talk-a", "talk-b", "back"]);
    const two = await readFigure(fileOf(100), { hasBack: true });
    expect(Object.keys(two)).toEqual(["idle", "back"]);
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

/** `pictures` side by side. */
function sheetOf(...pictures: Pixels[]): Pixels {
  const [{ width: w, height }] = pictures as [Pixels];
  const width = w * pictures.length;
  const data = new Uint8ClampedArray(width * height * 4);
  pictures.forEach((one, i) => {
    for (let y = 0; y < height; y++) {
      const row = one.data.subarray(y * w * 4, (y + 1) * w * 4);
      data.set(row, (y * width + i * w) * 4);
    }
  });
  return { width, height, data };
}
/** Of the picture's height, where `has` holds for the first row. */
function firstRow(
  { data, width, height }: Pixels,
  has: (n: number) => boolean,
) {
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) n++;
    if (has(n)) return y / height;
  }
  return null;
}
const isAny = (n: number): boolean => n > 0;

describe("the picture file made for an own figure", () => {
  let canvases: ReturnType<typeof pixelCanvases>;
  beforeEach(() => {
    // That of jsdom cannot be read.
    vi.stubGlobal("Blob", NodeBlob);
    canvases = pixelCanvases();
  });

  // Why this test matters: a figure is as tall as its whole picture. Air that
  // stays above the head or below the feet makes it smaller and lets it float.
  it("holds the one figure of a picture without the air around it", async () => {
    const { picture, neck } = person({ headPart: 0.25, wide: 1 });
    const made = await makePicture({ picture: canvases.fileOf(picture) });
    expect(made).toMatchObject({ sure: "neck" });
    expect(made.look).not.toHaveProperty("hasMouths");
    expect(await whyNoPicture(made.file, made.look)).toBe(null);
    const { idle } = await readFigure(made.file, made.look);
    const pixels = canvases.of(idle);
    expect(pixels.height).toBeLessThan(0.94 * picture.height);
    expect(firstRow(pixels, isAny)).toBeLessThan(0.01);
    // The neck is 4 % lower in the cell, which the figure fills to 92 %.
    expect(made.look.neck).toBeCloseTo((neck - 0.04) / 0.92, 1);
    const figure = figureIn({ figureId: "a", heightM: 1.7, ...made.look });
    expect(sizeOfFigure(figure!).sizeM).toBeCloseTo(1.7, 1);
  });

  it("holds the three mouths of a saved character, not where it points", async () => {
    const plain = person({ headPart: 0.25, wide: 1 }).picture;
    const { width: w, height: h } = plain;
    const with_ = (x: number): Pixels =>
      drawn(w, h, [
        rect(x, h * 0.1, 6, 6),
        (px, py) => plain.data[(py * w + px) * 4 + 3]! > 0,
      ]);
    const wide = drawn(w, h, [rect(0, h * 0.3, w, 20)]);
    // What tells them apart is left, in the middle of and right of the head.
    const cells = [with_(10), with_(20), with_(w - 16), wide];
    const frames = canvases.fileOf(sheetOf(...cells));
    const { file, look } = await makePicture({ frames });
    expect(look.hasMouths).toBe(true);
    expect(await whyNoPicture(file, look)).toBe(null);
    const pictures = await readFigure(file, look);
    const all = [pictures.idle, pictures["talk-a"]!, pictures["talk-b"]!];
    const marks = all.map((canvas) => {
      const { data, width, height } = canvases.of(canvas);
      const y = Math.round(height * (0.075 / 0.92));
      const row = Array.from({ length: width }, (_, x) => x);
      return row.filter((x) => data[(y * width + x) * 4 + 3]).at(0)!;
    });
    // The first two lie left of the head, the third has the head first.
    expect(marks[1]! - marks[0]!).toBe(10);
    expect(marks[2]).toBeGreaterThan(marks[1]!);
    // The wide cell would have needed all of the width.
    expect(all[0]!.width).toBeLessThan(w);
  });

  // Why this test matters: a back that is smaller, higher or cut off makes the
  // figure jump in the moment it turns round.
  it("holds the back of a saved character, as large as its front", async () => {
    const { picture } = person({ headPart: 0.25, wide: 1 });
    const { width: w, height: h } = picture;
    // Half as large, on the same line of the feet.
    const small = drawn(w, h, [
      (x, y) => {
        const [fx, fy] = [
          w / 2 + 2 * (x - w / 2),
          h * 0.96 + 2 * (y - h * 0.96),
        ];
        const at = Math.floor(fy) * w + Math.floor(fx);
        return fx >= 0 && fx < w && fy >= 0 && picture.data[at * 4 + 3]! > 0;
      },
    ]);
    const none = drawn(w, h, []);
    const frames = canvases.fileOf(sheetOf(picture, picture, picture, picture));
    const lower = canvases.fileOf(sheetOf(small, none, none, none));
    const bottom = { picture: lower, sizes: [0.5, null, null, null] };
    const { file, look } = await makePicture({ frames, bottom });
    expect(look).toMatchObject({ hasMouths: true, hasBack: true });
    expect(await whyNoPicture(file, look)).toBe(null);
    const { idle, back } = await readFigure(file, look);
    const [front, behind] = [canvases.of(idle), canvases.of(back!)];
    let differs = 0;
    for (let i = 3; i < front.data.length; i += 4) {
      if (front.data[i] !== behind.data[i]) differs += 1;
    }
    expect(differs / (front.data.length / 4)).toBeLessThan(0.02);
    // The neck is that of the front, whatever the back looks like.
    const without = await makePicture({ frames });
    expect(look.neck).toBeCloseTo(without.look.neck, 2);
    expect(without.look).not.toHaveProperty("hasBack");
  });

  it("has no back when it was left out", async () => {
    const { picture } = person({ headPart: 0.25, wide: 1 });
    const four = sheetOf(picture, picture, picture, picture);
    const bottom = {
      ...{ picture: canvases.fileOf(four), sizes: [null, 1, 1, 1] },
    };
    const saved = { frames: canvases.fileOf(four), bottom };
    expect((await makePicture(saved)).look).not.toHaveProperty("hasBack");
    expect((await performerOf(saved)).sheet.pictures.back).toBeUndefined();
    const whole = { ...saved, bottom: { ...bottom, sizes: [1, 1, 1, 1] } };
    expect((await performerOf(whole)).sheet.pictures.back).toBeDefined();
  });

  // Why this test matters: a photo of a phone has twelve million dots, and
  // what is stored has to be read again on every phone that gets the play.
  it.each([
    ["tall", 900, 4200],
    ["wide", 4200, 900],
  ])("is made smaller, in its shape: %s", async (_, width, height) => {
    const block = drawn(width, height, [rect(0, 0, width, height)]);
    const { file, look } = await makePicture({
      picture: canvases.fileOf(block),
    });
    expect(await whyNoPicture(file, look)).toBe(null);
    const { idle } = await readFigure(file, look);
    expect(Math.max(idle.width, idle.height)).toBe(MOST_DOTS);
    expect(idle.width / idle.height / (width / height)).toBeCloseTo(1, 1);
  });

  it("counts a raised torch for the picture, not for the person", async () => {
    const { picture } = torchBearer({
      ...{ headPart: 0.25, side: 1, gap: 0.05, over: 0.1 },
    });
    const { look } = await makePicture({ picture: canvases.fileOf(picture) });
    expect(look.crownTop).toBeGreaterThan(0);
    const figure = figureIn({ figureId: "a", heightM: 1.7, ...look })!;
    expect(sizeOfFigure(figure).sizeM).toBeGreaterThan(1.75);
  });

  // Why this test matters: who chose the wrong file reads why, and not that
  // something went wrong. Nothing of a huge one is decoded.
  it("says in words what cannot be one", async () => {
    const says = (picture: Blob) =>
      makePicture({ picture }).then(
        () => "made",
        (e: unknown) => (e as Error).message,
      );
    const opened = "This picture could not be opened. PNG, JPEG and WebP work.";
    expect(await says(new Blob(["words"]))).toBe(opened);
    expect(await says(pngBlob(5000, 5000))).toBe(
      "This picture is too large for this device.",
    );
    expect(canvases.decode).not.toHaveBeenCalled();
    expect(await says(pngBlob(50, 50))).toBe(opened);
    const empty = canvases.fileOf(drawn(20, 40, []));
    expect(await says(empty)).toBe("There is nobody in this picture.");
    const speck = canvases.fileOf(drawn(20, 40, [oval(10, 20, 0.6, 0.6)]));
    expect(typeof (await says(speck))).toBe("string");
  });
});
