import { describe, expect, it } from "vitest";

import { cutBackground } from "gps-plus-slam-app-framework/utils/cut-background";
import { CUT_SETTINGS } from "./cut-settings.js";
import { countError, diagnoseCount, findFigures } from "./sheet-cut.js";
import type { FigureRun } from "./sheet-pieces.js";
import { leaks, syntheticSheet } from "./test-support/synthetic-sheet.js";

const S = CUT_SETTINGS;

// Why these tests matter: the cut is the core of a character made from an
// image AI's picture; every refusal must name its step in words, and the
// flood fill must keep the light pixels inside a figure (eye whites) that a
// global colour key would punch out.
describe("cutBackground on a flat background", () => {
  const sheet = syntheticSheet({ width: 800, height: 520, noise: 2, seed: 3 });
  const cut = cutBackground(sheet.image, S);

  it("cuts the background away and keeps every figure pixel", () => {
    expect(cut.mode).toBe("white");
    expect(cut.bg).toEqual([254, 254, 254]);
    let lost = 0;
    sheet.truth.forEach((t, i) => {
      if (t === 1 && cut.alpha[i] === 0) {
        lost++;
      }
    });
    expect(lost).toBe(0);
    expect(leaks(cut.alpha, sheet.truth, 800).pixels).toBe(0);
  });

  it("keeps the eye whites inside the outline", () => {
    expect(sheet.eyes.length).toBeGreaterThan(0);
    expect(sheet.eyes.every((i) => cut.alpha[i] === 255)).toBe(true);
  });
});

describe("cutBackground with real transparency", () => {
  it("reads the alpha and snaps near-opaque to opaque", () => {
    const sheet = syntheticSheet({
      width: 800,
      height: 520,
      transparent: true,
    });
    const cut = cutBackground(sheet.image, S);
    expect(cut.mode).toBe("alpha");
    const i = sheet.truth.indexOf(1);
    expect(cut.alpha[i]).toBe(255);
    expect(cut.alpha[0]).toBe(0);
  });
});

describe("findFigures", () => {
  it("finds four poses that sit off their quarters, with their feet", () => {
    const sheet = syntheticSheet({ width: 800, height: 520, noise: 2 });
    const cut = cutBackground(sheet.image, S);
    const f = findFigures(cut.alpha, 800, 520, S);
    expect(f.runs).toHaveLength(4);
    f.runs.forEach((r, i) => {
      expect(r.x0).toBeLessThan(sheet.centres[i]!);
      expect(r.x1).toBeGreaterThan(sheet.centres[i]!);
      expect(Math.abs(r.y1 - sheet.feet[i]!)).toBeLessThanOrEqual(1);
    });
    expect(f.gaps).toHaveLength(3);
    expect(f.gaps.every((g) => g >= f.minGap)).toBe(true);
  });

  it("drops a column group far smaller than a pose as a speck", () => {
    const sheet = syntheticSheet({ width: 800, height: 520 });
    const cut = cutBackground(sheet.image, S);
    const alpha = cut.alpha.slice();
    // A 3 x 3 dot in the empty top-left corner.
    for (let y = 10; y < 13; y++) {
      for (let x = 2; x < 5; x++) {
        alpha[y * 800 + x] = 255;
      }
    }
    expect(findFigures(alpha, 800, 520, S).runs).toHaveLength(4);
  });
});

describe("diagnoseCount and countError", () => {
  const run = (x0: number, x1: number): FigureRun => ({
    x0,
    x1,
    y0: 0,
    y1: 9,
    mass: 1,
  });

  it("names none, too many, touching and missing poses", () => {
    expect(diagnoseCount([]).code).toBe("empty");
    expect(
      diagnoseCount([
        run(0, 9),
        run(20, 29),
        run(40, 49),
        run(60, 69),
        run(80, 89),
      ]).code,
    ).toBe("extra");
    expect(diagnoseCount([run(0, 9), run(20, 49), run(60, 69)])).toEqual({
      code: "joined",
      joined: [1],
    });
    expect(diagnoseCount([run(0, 9), run(20, 29), run(40, 49)]).code).toBe(
      "missing",
    );
  });

  it("words the refusal and keeps the runs for the page to draw", () => {
    const err = countError(
      { runs: [run(0, 9), run(20, 49), run(60, 69)], gaps: [], minGap: 2 },
      100,
      50,
    );
    expect(err.message).toBe("Found 3 instead of 4: two poses touch");
    expect(err.phase).toBe("poses");
    expect(err.detail.runs).toHaveLength(3);
  });
});
