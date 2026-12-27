/**
 * Why these tests matter: the check page's numbers decide whether a phone
 * can show a whole walk. A rate that skips a freeze, a camera that stands
 * beside the stretches that were loaded, or a copied text that leaves out
 * how much was loaded would give a wrong answer that looks like a
 * measurement.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { WalkedLine } from "../../splat-view/splat-package-format.js";
import {
  frameRate,
  type LineState,
  numbersText,
  placeOnLine,
  viewOptions,
} from "./view-measure.js";

describe("the page's address", () => {
  it.each([
    ["", { stretches: null, turn: false }],
    ["?stretches=2&turn=1", { stretches: 2, turn: true }],
    ["?stretches=0", { stretches: null, turn: false }],
    ["?stretches=1.5&turn=0", { stretches: null, turn: false }],
    ["?stretches=two&turn=", { stretches: null, turn: false }],
  ])("%j", (search, options) => {
    expect(viewOptions(search)).toEqual(options);
  });
});

describe("the frames per second", () => {
  it("are none before five seconds, then the count of the last five", () => {
    const rate = frameRate();
    for (let ms = 0; ms < 5000; ms += 20) rate.frame(ms);
    expect(rate.figures()).toEqual({ last: null, lowest: null });
    rate.frame(5000);
    expect(rate.figures()).toEqual({ last: 50, lowest: 50 });
    for (let ms = 5040; ms <= 10_000; ms += 40) rate.frame(ms);
    expect(rate.figures()).toEqual({ last: 25, lowest: 25 });
    for (let ms = 10_020; ms <= 15_000; ms += 20) rate.frame(ms);
    expect(rate.figures()).toEqual({ last: 50, lowest: 25 });
  });

  it("show a freeze, and forget all on a restart", () => {
    const rate = frameRate();
    for (let ms = 0; ms <= 5000; ms += 20) rate.frame(ms);
    rate.frame(12_000);
    expect(rate.figures()).toEqual({ last: 0.2, lowest: 0.2 });
    rate.restart();
    rate.frame(12_020);
    expect(rate.figures()).toEqual({ last: null, lowest: null });
  });

  it("have a lowest that is never above the last (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 3000 }), {
          maxLength: 80,
          size: "max",
        }),
        (gaps) => {
          const rate = frameRate();
          let now = 0;
          rate.frame(now);
          for (const gap of gaps) {
            now += gap;
            rate.frame(now);
            const { last, lowest } = rate.figures();
            expect(last === null).toBe(now < 5000);
            if (last === null || lowest === null) continue;
            expect(last).toBeGreaterThan(0);
            expect(lowest).toBeLessThanOrEqual(last);
          }
        },
      ),
    );
  });
});

describe("where the camera stands", () => {
  const at = (atM: number) =>
    ({ atM, position: [atM, 1.5, 0], look: [1, 0, 0] }) as const;
  const line: WalkedLine = [
    [at(0), at(1), at(12)],
    [at(40), at(60)],
  ];

  it("is the line's point nearest the middle of what is loaded", () => {
    expect(placeOnLine(line, [{ fromM: 0, toM: 60 }])?.atM).toBe(40);
    // Only the first stretch is loaded: not the middle of the whole walk.
    expect(placeOnLine(line, [{ fromM: 0, toM: 20 }])?.atM).toBe(12);
    expect(
      placeOnLine(line, [
        { fromM: 30, toM: 50 },
        { fromM: 50, toM: 80 },
      ])?.atM,
    ).toBe(60);
  });

  // Why: with stretches missing in between, the middle of the walk is where
  // the file has no splats, and the camera would turn in an empty place.
  it("is inside a listed stretch when some between them are missing", () => {
    const steady: WalkedLine = [Array.from({ length: 101 }, (_, m) => at(m))];
    const ends = [
      { fromM: 0, toM: 20 },
      { fromM: 80, toM: 100 },
    ];
    expect(placeOnLine(steady, ends)?.atM).toBe(20);
    // No point in either: the nearest one is better than none.
    expect(placeOnLine([[at(45)]], ends)?.atM).toBe(45);
  });

  it("is nowhere without a line, a point or a stretch", () => {
    const loaded = [{ fromM: 0, toM: 60 }];
    expect(placeOnLine(null, loaded)).toBeNull();
    expect(placeOnLine([], loaded)).toBeNull();
    expect(placeOnLine(line, [])).toBeNull();
  });
});

describe("the text to copy", () => {
  const facts = {
    device: { commit: "abc", model: "Pixel" },
    fileMb: 292.31,
    version: 1,
    line: "with" as LineState,
    stand: "on the line, at 71.2 m",
    picture: { width: 824, height: 1700 },
    inFile: 5,
    splatsShown: 1_234_567,
    stretches: [
      { number: 1, splats: 700_000, readMs: 512, pictureMs: 1834 },
      { number: 2, splats: null, readMs: 480, pictureMs: null },
    ],
    rate: { last: 31.4, lowest: 12.6 },
    loading: false,
  };

  it("holds every number the question needs", () => {
    expect(numbersText(facts)).toBe(
      [
        "Splat view check",
        "commit: abc",
        "model: Pixel",
        "file: 292.3 MB, version 1, with a line",
        "camera: on the line, at 71.2 m",
        "picture: 824 x 1700 px",
        "splats shown: 1234567, stretches loaded: 1 of 5",
        "frames per second: 31.4 (last 5 s), 12.6 (lowest 5 s)",
        "stretch 1: 700000 splats, read in 0.5 s, in the picture after 1.8 s",
        "stretch 2: read in 0.5 s, not in the picture",
      ].join("\n"),
    );
  });

  it("says when a rate is of the loading, or not counted", () => {
    const lines = (over: object) => numbersText({ ...facts, ...over });
    expect(lines({ loading: true })).toContain("(lowest 5 s), still loading");
    expect(lines({ rate: { last: null, lowest: null } })).toContain(
      "frames per second: not yet",
    );
    expect(lines({ rate: null })).toContain(
      "frames per second: not counted without ?turn=1",
    );
    expect(lines({ line: "without", version: 0 })).toContain(
      "version 0, without a line",
    );
    // A damaged line is a fault of the file, not an old file.
    expect(lines({ line: "damaged" })).toContain("version 1, line damaged\n");
  });
});
