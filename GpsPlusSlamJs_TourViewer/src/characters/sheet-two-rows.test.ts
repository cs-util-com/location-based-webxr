import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import {
  broadFigure,
  drawn,
  oval,
  rect,
} from "../test-support/figure-pixels.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import { composeSheet } from "./sheet-align.js";
import { analyzeSheet } from "./sheet-analyze.js";
import { extents } from "./sheet-check.js";
import {
  DRAWING_RED,
  rowSheet,
  type RowSheetSpec,
} from "./test-support/row-sheet.js";

const S = CUT_SETTINGS;
const cut = (spec: RowSheetSpec) => analyzeSheet(rowSheet(spec).image, S);
/** With small frames, where only what is in them counts. */
const quick = (spec: RowSheetSpec) =>
  analyzeSheet(rowSheet(spec).image, { ...S, cellW: 128, cellH: 256 });
/** The drawings (1-8) of which `frame` has clearly solid pixels. */
function drawingsIn(frame: RgbaImage): number[] {
  const counts = DRAWING_RED.map(() => 0);
  for (let p = 0; p < frame.data.length; p += 4) {
    if (frame.data[p + 3]! < 250) continue;
    const k = DRAWING_RED.findIndex((r) => Math.abs(frame.data[p]! - r) <= 3);
    if (k >= 0) counts[k]! += 1;
  }
  return counts.flatMap((n, k) => (n > 20 ? [k + 1] : []));
}
const drawings = (r: ReturnType<typeof quick>) =>
  [...r.frames, ...(r.bottom?.frames ?? [])].flatMap(drawingsIn);
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8];
const heightOf = (frame: RgbaImage): number => {
  const { top, bottom } = extents(frame);
  return bottom - top + 1;
};

const BUILDS: readonly (readonly [string, RowSheetSpec])[] = [
  ["a person", {}],
  ["a large head", { headPart: 0.45, headWide: 1.1 }],
  ["a robe under a flat hat", { isRobed: true, hasFlatHat: true }],
  ["empty hands", { hasStaff: false }],
  // Round above, straight below: its outline tells least of all.
  [
    "a ghost",
    { ...{ isRobed: true, headPart: 0.5, headWide: 0.6 }, hasStaff: false },
  ],
];

// Why these tests matter: an image AI is asked for two rows, and a pose that
// lands in the wrong place or holds a piece of its neighbour is a figure that
// turns into somebody else.
describe("a sheet of two rows", () => {
  it.each(BUILDS)("gives all eight in their order: %s", (_, build) => {
    // The raised staff stands higher than the feet of the row above.
    for (const spec of [{ rowGap: 0.08, raisedBy: 0.12 }, { rowGap: 0.2 }]) {
      expect(drawings(quick({ ...build, ...spec }))).toEqual(EIGHT);
    }
  });

  // Why this test matters: a saved character is a picture of two rows, and
  // somebody will bring it to the maker as one. All its figures stand on one
  // line there and are as tall as each other, more even than any sheet.
  it.each(BUILDS)("may be the picture of a saved character: %s", (_, build) => {
    const made = quick({ ...build, rowGap: 0.35, raisedBy: 0.12 });
    const rows = [made.frames, made.bottom!.frames].map(composeSheet);
    const tall = blankImage(512, 512);
    tall.data.set(rows[0]!.data);
    tall.data.set(rows[1]!.data, rows[0]!.data.length);
    const again = analyzeSheet(tall, { ...S, cellW: 128, cellH: 256 });
    expect(drawings(again)).toEqual(EIGHT);
  });

  it("may have a lower row that is drawn smaller", () => {
    for (const [, build] of BUILDS) {
      const spec = { ...build, lowerSize: 0.8, raisedBy: 0.05 };
      expect(drawings(quick(spec))).toEqual(EIGHT);
    }
  });

  it.each([
    ["3:2", 960, 640],
    ["4:3", 880, 660],
    ["16:9", 1066, 600],
  ])("may be %s, transparent or on one colour", (_, width, height) => {
    const spec = { width, height, raisedBy: 0.1 };
    expect(drawings(quick(spec))).toEqual(EIGHT);
    const background = [250, 250, 250] as const;
    expect(quick({ ...spec, background }).bottom?.frames).toHaveLength(4);
  });

  // Why this test matters: a light belt goes with the background, and then
  // each figure is two pieces, one above the other, just as two rows are.
  it.each(BUILDS.slice(0, 4))("is not one whose belts are gone: %s", (_, b) => {
    for (const belt of [0.02, 0.08]) {
      const one = quick({ ...b, rows: 1, belt });
      expect(one.bottom).toBeUndefined();
      expect(drawings(one)).toEqual([1, 2, 3, 4]);
    }
    expect(drawings(quick({ ...b, belt: 0.04, raisedBy: 0.1 }))).toEqual(EIGHT);
    const some = quick({ ...b, rows: 1, belt: 0.04, beltless: [2, 3] });
    expect(drawings(some)).toEqual([1, 2, 3, 4]);
  });

  // Why this test matters: white shorts go with the background, too. Then each
  // figure is one piece above two legs, and the hands beside the shorts make
  // the space between them vary as it does between two rows.
  it("is not one of figures in white shorts", () => {
    const bare = { rows: 1, hasStaff: false } as const;
    for (const [headPart, hipAt, shorts] of [
      [0.15, 0.25, 0.16],
      [0.15, 0.35, 0.12],
      [0.22, 0.3, 0.12],
    ] as const) {
      const one = quick({ ...bare, headPart, hipAt, shorts });
      expect(one.bottom).toBeUndefined();
      expect(drawings(one)).toEqual([1, 2, 3, 4]);
    }
    const two = { hasStaff: false, raisedBy: 0.05 };
    expect(drawings(quick({ ...two, shorts: 0.08 }))).toEqual(EIGHT);
    // Two in the columns of one drawing are no parts of it when one of them
    // is a figure: something large lies beside that.
    const { image } = rowSheet({ rowGap: 0.12, raisedBy: 0.05 });
    for (let y = 100; y < 250; y++) {
      for (let x = 412; x < 452; x++) {
        image.data.set([DRAWING_RED[1], 60, 20, 255], (y * 960 + x) * 4);
      }
    }
    const beside = analyzeSheet(image, { ...S, cellW: 128, cellH: 256 });
    expect(drawings(beside)).toEqual(EIGHT);
  });

  // Why this test matters: a large round head without its collar is nearly
  // as tall as the body under it. The space alone would take it for a row.
  it("is not one of heads that came off", () => {
    const heads = { headPart: 0.45, headWide: 1.1, belt: 0.05, beltAt: 0.4 };
    const one = quick({ ...heads, rows: 1 });
    expect(drawings(one)).toEqual([1, 2, 3, 4]);
  });

  it.each([
    [[7], "Found 4 above and 3 below instead of 4 and 4"],
    [[2, 7, 8], "Found 3 above and 2 below instead of 4 and 4"],
    [[6, 7, 8], "Found 4 above and 1 below instead of 4 and 4"],
  ])("without the drawings %s says what is there", (without, words) => {
    expect(() => quick({ without, raisedBy: 0.1 })).toThrow(words);
  });

  it("whose rows touch is refused with these words", () => {
    // The staff of the raised arm runs into the one held above it.
    expect(() => quick({ rowGap: 0.04, raisedBy: 0.3 })).toThrow(
      "the two rows touch",
    );
  });
});

// Why these tests matter: a raised weapon must not make the figure small, and
// a back that is not as tall as the front jumps when somebody turns round.
describe("the frames of the lower row", () => {
  const spec = { rowGap: 0.35, raisedBy: 0.3 };
  const both = cut(spec);

  it("leave the upper row as large as it is alone", () => {
    const figureShare = rowSheet(spec).tall / 640;
    const alone = cut({ rows: 1, figureShare });
    for (const [i, frame] of both.frames.entries()) {
      expect(heightOf(frame)).toBeCloseTo(heightOf(alone.frames[i]!), -1);
    }
  });

  it("have a figure as tall as the first pose, on the same line", () => {
    for (const lowerSize of [0.85, 1, 1.1]) {
      const { frames, bottom } = cut({ rowGap: 0.35, lowerSize, raisedBy: 0 });
      const wanted = extents(frames[0]!);
      for (const i of [0, 1, 3]) {
        const got = extents(bottom!.frames[i]!);
        expect(Math.abs(got.bottom - wanted.bottom)).toBeLessThanOrEqual(1);
        expect(Math.abs(got.top - wanted.top)).toBeLessThanOrEqual(14);
      }
      expect(bottom!.sizes).toEqual([1, 1, 1, 1]);
    }
  });

  it("make only the one smaller of which too much sticks out, and say it", () => {
    const tall = cut({ rowGap: 0.5, raisedBy: 0.45 });
    const { frames, sizes } = tall.bottom!;
    expect([sizes[0], sizes[1], sizes[3]]).toEqual([1, 1, 1]);
    expect(sizes[2]).toBeLessThan(1);
    const { top } = extents(frames[2]!);
    expect(top).toBeGreaterThan(0);
    // Drawn larger again it is as tall as the first.
    const whole = heightOf(frames[2]!) / sizes[2]! / 1.45;
    expect(whole / heightOf(tall.frames[0]!)).toBeCloseTo(1, 1);
  });

  // Why this test matters: held against a large head a weapon is taken for its
  // crown, and the figure under it would be made small.
  it("are as tall when the weapon touches the head", () => {
    const head = { headPart: 0.45, headWide: 1.1, rowGap: 0.35 };
    for (const raisedBy of [0.06, 0.2]) {
      const { frames, bottom } = cut({ ...head, raisedBy });
      const { sizes, frames: lower } = bottom!;
      const whole = heightOf(lower[2]!) / sizes[2]! / (1 + raisedBy);
      expect(Math.abs(whole / heightOf(frames[0]!) - 1)).toBeLessThan(0.03);
    }
  });

  /** Heads on the shoulders, and an arm that goes up beside the raised one,
   *  so that no neck is seen there. That one is `size` of the others, and its
   *  staff reaches `over` of its height above its crown. */
  const armAtTheNeck = (size: number, over: number): RgbaImage => {
    const [w, h, usual] = [1536, 1024, 420];
    /** With the line that is drawn round it. */
    const box = (x: number, y: number, wide: number, high: number) =>
      rect(x - 2.5, y - 2.5, wide + 5, high + 5);
    const shapes = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => {
      const x = ((k % 4) + 0.5) * (w / 4);
      const y = k < 4 ? 450 : 990;
      const by = k === 6 ? size : 1;
      const tall = usual * by;
      const up = k === 6 ? (over + 0.2) * tall : 0;
      const head = 0.16 * tall + 2.5;
      return [
        oval(x, y - 0.84 * tall, head, head),
        box(x - 62 * by, y - 0.7 * tall, 124 * by, 0.42 * tall),
        box(x - 44 * by, y - 0.3 * tall, 36 * by, 0.3 * tall),
        box(x + 8 * by, y - 0.3 * tall, 36 * by, 0.3 * tall),
        box(x - 102 * by, y - 0.55 * tall - up, 60 * by, 20 * by + up),
        box(x - 101 * by, y - 0.8 * tall - up, 10 * by, 0.7 * tall),
      ];
    });
    const { data } = drawn(w, h, shapes);
    return { width: w, height: h, data: new Uint8ClampedArray(data) };
  };

  // Why this test matters: where the head sits on the shoulders and an arm goes
  // up beside it no neck is seen, and the weapon is taken for the crown.
  it("are as tall when the raised arm hides the neck", () => {
    const { frames, bottom } = analyzeSheet(armAtTheNeck(1, 0.075), S);
    // Its legs are as long as those of the first.
    const widthAt = (frame: RgbaImage, up: number): number => {
      const y = Math.round(S.cellH * 0.96 - up * heightOf(frames[0]!));
      const row = frame.data.subarray(y * S.cellW * 4, (y + 1) * S.cellW * 4);
      return row.filter((v, i) => i % 4 === 3 && v > 127).length;
    };
    const legs = widthAt(frames[0]!, 0.05);
    const raised = widthAt(bottom!.frames[2]!, 0.05) / bottom!.sizes[2]!;
    expect(Math.abs(raised / legs - 1)).toBeLessThan(0.03);
  });

  // Why this test matters: a size says how far a drawing was made smaller to
  // fit its cell, and nothing of how large it was in the sheet. Whoever reads
  // it as the sheet's own ratio looks for a fault where there is none.
  it("say with the size only how far one was made smaller to fit", () => {
    const over = 0.45;
    const small = { rowGap: 0.55, raisedBy: over, raisedSize: 0.91 };
    const seen = cut(small);
    // From head to foot against the first pose, as it stands in its cell.
    const share = (r: ReturnType<typeof analyzeSheet>, above: number) =>
      heightOf(r.bottom!.frames[2]!) / (1 + above) / heightOf(r.frames[0]!);
    expect(seen.bottom!.sizes[2]).toBeLessThan(0.95);
    // Head and neck are seen: it is made as tall as the first pose.
    expect(share(seen, over) / seen.bottom!.sizes[2]!).toBeCloseTo(1, 1);
    // They are not: it stays as much smaller as it was drawn.
    for (const [size, above] of [
      [0.95, 0.16],
      [0.91, 0.2],
    ] as const) {
      const hidden = analyzeSheet(armAtTheNeck(size, above), S);
      expect(hidden.bottom!.sizes[2]).toBeLessThan(0.95);
      const left = share(hidden, above) / hidden.bottom!.sizes[2]!;
      expect(Math.abs(left - size)).toBeLessThan(0.01);
    }
  });

  // Why this test matters: someone broad has the head between the shoulders.
  // There is no neck then, and a weapon at the head was taken for the crown.
  it.each([
    ["the shoulders are seen", { headPart: 0.12, waist: 1.6 }],
    [
      "the shoulders are seen but in the raised one",
      { headPart: 0.15, waist: 1.45 },
    ],
    ["a waist can be the neck", { headPart: 0.15, waist: 1 }],
  ])("are as tall when the figure has no neck and %s", (_, build) => {
    const [wide, high] = [420, 520];
    const { picture, crownTop } = broadFigure({
      ...{ ...build, shoulders: 2.4, hasTorch: false },
    });
    const { data, width, height } = picture;
    const tall = 0.8 * height;
    const headAt = width / 2 + 0.5 * build.headPart * tall;
    for (const over of [0.06, 0.2]) {
      const weapon = rect(
        ...([headAt - 4, crownTop * height - over * tall] as const),
        ...([14, (over + build.headPart + 0.1) * tall] as const),
      );
      const shapes = [0, 1, 2, 3, 4, 5, 6, 7].map(
        (k) => (atX: number, atY: number) => {
          const x = atX - (k % 4) * wide - 30;
          const y = atY - (k < 4 ? 0 : high);
          const isBody =
            [x >= 0, x < width, y >= 0, y < height].every(Boolean) &&
            data[(y * width + x) * 4 + 3]! > 0;
          return isBody || (k === 6 && weapon(x, y));
        },
      );
      const sheet = drawn(4 * wide, 2 * high, shapes);
      const image = { ...sheet, data: new Uint8ClampedArray(sheet.data) };
      const { frames, bottom } = analyzeSheet(image, S);
      const whole = heightOf(bottom!.frames[2]!) / bottom!.sizes[2]!;
      const against = whole / (1 + over) / heightOf(frames[0]!);
      expect(Math.abs(against - 1), `${over}`).toBeLessThan(0.03);
    }
  });

  it("say when the back holds its staff in the wrong hand", () => {
    expect(both.bottom!.isBackTheWrongWay).toBe(false);
    const wrong = cut({ ...spec, isBackUnmirrored: true });
    expect(wrong.bottom!.isBackTheWrongWay).toBe(true);
    // Nothing tells the sides of this one apart.
    const even = cut({ ...spec, hasStaff: false, isBackUnmirrored: true });
    expect(even.bottom!.isBackTheWrongWay).toBe(false);
  });
});
