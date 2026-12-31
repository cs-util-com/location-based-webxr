// @vitest-environment jsdom
/**
 * Why these tests matter: a drawing that a person left out must not work in a
 * movement or in the edge of the figure any more, and has to be there to be
 * taken in again. A back that reaches far above the head made the whole figure
 * smaller: when it goes, each corrected point has to stay on its pixel.
 */
import { describe, expect, it, vi } from "vitest";
import {
  createCharacterLibrary,
  type SaveRequest,
} from "../../characters/character-library";
import { canvasOf, pngOf } from "../../characters/maker-preview";
import type { RgbaImage } from "../../characters/rgba-image";
import { memoryLibraryStore } from "../../characters/test-support/memory-library-store";
import { installPixelCanvas } from "../../characters/test-support/pixel-canvas";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { stepFigure } from "../../test-support/step-figure";
import { memoryStorage } from "../../test-support/memory-storage";
import { carried, restIn } from "../../theater/carried-skeleton";
import { pixelsOf } from "../../theater/library-sheet";
import { createSavedCharacters } from "../../theater/saved-characters";
import { spotsOf } from "../../theater/skeleton";
import type * as Stance from "../../theater/stance";
import type * as StepGuess from "../../theater/step-guess";
import type * as BackCheck from "../../characters/back-check";
import { drawingsToSave, figureOfSaved } from "./figure-drawings";

installPixelCanvas({ scales: true });

/** What a figure is made of, in its order; "rest" is where others had a turn. */
const order: string[] = [];
vi.mock("../../theater/stance", async (original) => {
  const all = await original<typeof Stance>();
  const stanceOf = (...given: Parameters<typeof all.stanceOf>) => {
    order.push("stance");
    setTimeout(() => order.push("rest"));
    return all.stanceOf(...given);
  };
  return { ...all, stanceOf };
});
vi.mock("../../theater/step-guess", async (original) => {
  const all = await original<typeof StepGuess>();
  const seenStep = (...given: Parameters<typeof all.seenStep>) => {
    order.push("step");
    setTimeout(() => order.push("rest"));
    return all.seenStep(...given);
  };
  return { ...all, seenStep };
});
vi.mock("../../characters/back-check", async (original) => {
  const all = await original<typeof BackCheck>();
  const isBackTheWrongWay = (
    ...given: Parameters<typeof all.isBackTheWrongWay>
  ) => {
    order.push("back");
    return all.isBackTheWrongWay(...given);
  };
  return { ...all, isBackTheWrongWay };
});

const BACK = 4;
/** Someone with a head and shoulders, whose crown is at 300 and whose feet are
 *  at 980. The back holds a pole that ends `above` the crown. */
function person(red: number, above = 0, size = 1): RgbaImage {
  const [width, height] = [512, 1024];
  const data = new Uint8ClampedArray(width * height * 4);
  const block = (l: number, t: number, r: number, b: number): void => {
    for (let y = Math.round(t * size); y < b * size; y++) {
      for (let x = Math.round(l * size); x < r * size; x++) {
        data.set([red, 90, 90, 255], (y * width + x) * 4);
      }
    }
  };
  block(196, 300, 316, 440);
  block(236, 440, 276, 470);
  block(166, 470, 346, 720);
  block(186, 720, 246, 980);
  block(266, 720, 326, 980);
  if (above > 0) block(330, 300 - above, 340, 700);
  return { width, height, data };
}
async function row(all: readonly RgbaImage[]): Promise<Blob> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [2048, 1024];
  const pen = canvas.getContext("2d")!;
  all.forEach((one, i) => pen.drawImage(canvasOf(one), 512 * i, 0));
  return pngOf(canvas);
}
const square = async (red: number): Promise<Blob> => {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [512, 512];
  const pen = canvas.getContext("2d")!;
  pen.drawImage(canvasOf(person(red, 0, 0.5)), 128, 0);
  return pngOf(canvas);
};
/** Somebody in the middle of a step, as high as `person`. */
function stepping(): RgbaImage {
  const { width: w, height: h, data: from } = stepFigure();
  const [width, height] = [512, 1024];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = Math.round((x - width / 2) / 1.7 + w / 2);
      const py = Math.round((y - 980) / 1.7 + 392);
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const at = (py * w + px) * 4;
      data.set(from.subarray(at, at + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
async function requestWith(
  above: number,
  step = person(51),
): Promise<SaveRequest> {
  const mouths = [10, 11, 12, 13].map((red) => person(red));
  const lower = [person(50, above), step, person(52), person(53)];
  const actions = Array.from({ length: 8 }, () => null) as (null | {
    size: number;
    picture: Blob;
  })[];
  actions[0] = { size: 1, picture: await square(80) };
  return {
    ...{ name: "Rita", steady: true, describedAs: "" },
    ...{ frames: await row(mouths), image: await row(mouths) },
    bottom: { sizes: [1, 1, 1, 1], picture: await row(lower) },
    actions,
  };
}
async function savedWith(above: number, step?: RgbaImage) {
  const library = createCharacterLibrary(
    ...[memoryLibraryStore(), undefined, memoryStorage()],
  );
  const request = await requestWith(above, step);
  const { libraryId } = await library.save(request);
  return {
    ...{ library, libraryId, request },
    saved: createSavedCharacters(() => Promise.resolve(library)),
  };
}
type Sheet = Awaited<ReturnType<typeof figureOfSaved>>;
/** As text: `expect` takes seconds to walk through so many numbers. */
const idleOf = ({ sheet }: Sheet) => {
  const { width, height, data } = pixelsOf(sheet.pictures.idle);
  return { width, height, data, text: Buffer.from(data).toString("base64") };
};
const outOf = ({ drawings }: Sheet) =>
  drawings.shown.filter(({ isOut }) => isOut).map(({ index }) => index);

describe("a back that is left out", () => {
  it("takes its edge along, and each point stays on its pixel", async () => {
    const { saved, library, libraryId } = await savedWith(150);
    const before = await figureOfSaved(saved, libraryId);
    await library.leaveOut(libraryId, BACK, true);
    const after = await figureOfSaved(saved, libraryId);
    const [high, low] = [idleOf(before), idleOf(after)];
    // The air above the head was that of the pole.
    expect(high.height - low.height).toBe(150);
    const given = madeSkeleton();
    const now = spotsOf(carried(given, restIn(high), restIn(low)));
    for (const [name, [x, y]] of spotsOf(given)) {
      const [nowX, nowY] = now.get(name)!;
      expect(nowX * low.height).toBeCloseTo(x * high.height, 6);
      expect(nowY * low.height).toBeCloseTo(y * high.height - 150, 6);
    }
  });

  it("is shown as left out and turned to by nobody, and comes back whole", async () => {
    const { saved, library, libraryId } = await savedWith(150);
    const before = await figureOfSaved(saved, libraryId);
    expect(before.sheet.pictures.back).toBeDefined();
    expect(outOf(before)).toEqual([]);
    await library.leaveOut(libraryId, BACK, true);
    const without = await figureOfSaved(saved, libraryId);
    expect(without.sheet.pictures.back).toBeUndefined();
    expect(outOf(without)).toEqual([BACK]);
    expect(without.drawings.shown).toHaveLength(9);
    await library.leaveOut(libraryId, BACK, false);
    const again = await figureOfSaved(saved, libraryId);
    expect(outOf(again)).toEqual([]);
    expect(idleOf(again).text).toBe(idleOf(before).text);
    expect(again.drawings.shown[BACK]!.high).toBe(
      before.drawings.shown[BACK]!.high,
    );
  });

  // Why: what cannot be shown must be known before the record is written.
  it("can be seen as it will be, before it is written", async () => {
    const { saved, library, libraryId } = await savedWith(150);
    const next = await figureOfSaved(saved, libraryId, [BACK]);
    expect(outOf(next)).toEqual([BACK]);
    await library.leaveOut(libraryId, BACK, true);
    const written = await figureOfSaved(saved, libraryId);
    expect(idleOf(written).text).toBe(idleOf(next).text);
    const back = await figureOfSaved(saved, libraryId, []);
    expect(outOf(back)).toEqual([]);
    expect(back.sheet.pictures.back).toBeDefined();
  });
});

describe("a strike that is left out", () => {
  it("is no movement of its own any more", async () => {
    const { saved, library, libraryId } = await savedWith(0);
    const before = await figureOfSaved(saved, libraryId);
    expect(before.drawings.own.map(({ id }) => id)).toEqual(["strike"]);
    await library.leaveOut(libraryId, 8, true);
    const after = await figureOfSaved(saved, libraryId);
    expect(after.drawings.own).toEqual([]);
    expect(outOf(after)).toEqual([8]);
    // The edge of the figure is that of its mouths and its back.
    expect(idleOf(after).text).toBe(idleOf(before).text);
  });
});

// Why: a sheet is shown out of what is about to be saved. What differs from
// that at the next visit would move the figure under its skeleton.
it("a figure is the same before its save and after it, with what is left out", async () => {
  const { saved, library, request } = await savedWith(150);
  const leftOut = [BACK, 5, 8];
  const given = { ...request, leftOut };
  const before = await figureOfSaved(drawingsToSave(given), "");
  const { libraryId } = await library.save(given);
  const after = await figureOfSaved(saved, libraryId);
  expect(outOf(before)).toEqual(leftOut);
  expect(outOf(after)).toEqual(leftOut);
  expect(idleOf(after).text).toBe(idleOf(before).text);
});

// Why: the walk is only seen from the side where the sheet shows a step. One
// that a person left out came out badly, and somebody who stands is no step.
it("finds the drawing of a step, unless it is left out or shows none", async () => {
  const { libraryId, saved } = await savedWith(0, stepping());
  const { drawings } = await figureOfSaved(saved, libraryId);
  expect(drawings.step?.seen.feet.L.at[0]).toBeGreaterThan(
    drawings.step!.seen.feet.R.at[0],
  );
  const without = await figureOfSaved(saved, libraryId, [5]);
  expect(without.drawings.step).toBeUndefined();
  const standing = await savedWith(0);
  const none = await figureOfSaved(standing.saved, standing.libraryId);
  expect(none.drawings.step).toBeUndefined();
});

// Why: the step has a skeleton of its own to be guessed. In one go with all the
// rest a slow phone stands still for seconds when a character is opened.
it("guesses the step in a task of its own", async () => {
  const { saved, libraryId } = await savedWith(0, stepping());
  order.length = 0;
  await figureOfSaved(saved, libraryId);
  expect(order).toEqual(["stance", "rest", "step", "rest", "back"]);
});
