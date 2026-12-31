import { createHash } from "node:crypto";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import type { RgbaImage } from "./rgba-image.js";
import { alignFrames } from "./sheet-align.js";
import { analyzeSheet } from "./sheet-analyze.js";
import { extents } from "./sheet-check.js";
import { cutBackground } from "gps-plus-slam-app-framework/utils/cut-background";
import { findFigures } from "./sheet-cut.js";
import {
  crowdedSheet,
  FIGURE_RED,
  type CrowdedSheet,
} from "./test-support/crowded-sheet.js";
import { syntheticSheet } from "./test-support/synthetic-sheet.js";

const S = CUT_SETTINGS;

/** How many clearly solid pixels of each figure a frame holds. */
function redsIn(frame: RgbaImage): number[] {
  const counts = [0, 0, 0, 0];
  for (let p = 0; p < frame.data.length; p += 4) {
    if (frame.data[p + 3]! >= 250) {
      const k = FIGURE_RED.findIndex((r) => Math.abs(frame.data[p]! - r) <= 3);
      if (k >= 0) {
        counts[k] = counts[k]! + 1;
      }
    }
  }
  return counts;
}

/** Whether each frame shows its own figure and not a pixel of another. */
function ownFiguresOnly(frames: readonly RgbaImage[]): boolean[] {
  return frames.map((f, i) =>
    redsIn(f).every((c, k) => (k === i ? c > 1000 : c === 0)),
  );
}

const ALL_OWN = [true, true, true, true];

function posesOf(sheet: CrowdedSheet) {
  const { width: w, height: h } = sheet.image;
  const cut = cutBackground(sheet.image, S);
  return { cut, found: findFigures(cut.alpha, w, h, S), w, h };
}

function emptyColumns(sheet: CrowdedSheet, x0: number, x1: number): number {
  const w = sheet.image.width;
  let empty = 0;
  for (let x = x0; x <= x1; x++) {
    let on = false;
    for (let i = x; i < sheet.owner.length; i += w) {
      on ||= sheet.owner[i]! > 0;
    }
    empty += on ? 0 : 1;
  }
  return empty;
}

// Why these tests matter: an image AI draws figures with things in their
// hands so that a torch stands above the next figure's axe handle. The
// figures are plainly apart in the picture, yet no empty column lies
// between them, and a cut that looks only for empty columns refuses a good
// sheet as one single pose.
describe("four figures whose columns overlap", () => {
  for (const flat of [false, true]) {
    const sheet = crowdedSheet({ glow: flat ? 0 : 90, flat });
    const name = flat ? "a flat background" : "real transparency and a glow";

    it(`are found as four poses on ${name}`, () => {
      // The sheet is what it claims: no empty column between the figures.
      expect(emptyColumns(sheet, 100, 700)).toBe(0);
      const { found } = posesOf(sheet);
      expect(found.runs).toHaveLength(4);
      for (const r of found.runs) {
        expect(Math.abs(r.y1 - sheet.feet)).toBeLessThanOrEqual(1);
      }
      expect(found.gaps.every((g) => g < 0)).toBe(true);
    });

    it(`give frames without a neighbour's pixels on ${name}`, () => {
      const r = analyzeSheet(sheet.image, S);
      expect(ownFiguresOnly(r.frames)).toEqual(ALL_OWN);
      const bottoms = r.frames.map((f) => extents(f).bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(
        1,
      );
      expect(r.check.warnings).not.toContain("sizes");
    });
  }

  it("keep every loose spark with its own torch", () => {
    const sheet = crowdedSheet({ glow: 90 });
    const { found } = posesOf(sheet);
    expect(sheet.sparks).toHaveLength(12);
    for (const [k, i] of sheet.sparks) {
      expect(found.owner?.[i]).toBe(k);
    }
  });

  // Why: a flame drawn apart from its torch is a loose piece itself; the
  // sparks above it are near the flame, not near the figure.
  it("keep the sparks above a detached flame with the flame's figure", () => {
    const sheet = crowdedSheet({ flameGap: 3 });
    const { found } = posesOf(sheet);
    expect(found.runs).toHaveLength(4);
    let wrong = 0;
    sheet.owner.forEach((k, i) => {
      wrong += k > 0 && found.owner?.[i] !== k ? 1 : 0;
    });
    expect(wrong).toBe(0);
  });

  it("give the glow of each shape to that shape's figure", () => {
    const sheet = crowdedSheet({ glow: 90 });
    const { cut, found, w } = posesOf(sheet);
    let glowing = 0;
    let wrong = 0;
    sheet.owner.forEach((k, i) => {
      if (k > 0) {
        // The glow right beside a solid pixel belongs to the same figure.
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (cut.alpha[j]! > 0 && sheet.owner[j] === 0) {
            glowing++;
            wrong += found.owner?.[j] === k ? 0 : 1;
          }
        }
      }
    });
    expect(glowing).toBeGreaterThan(1000);
    expect(wrong).toBe(0);
  });

  it("leaves a far speck out, and refuses a far drawing as a fifth shape", () => {
    const far = (side: number) => {
      const sheet = crowdedSheet({ height: 600 });
      const d = sheet.image.data;
      for (let y = 10; y < 10 + side; y++) {
        for (let x = 10; x < 10 + side; x++) {
          d.set([5, 5, 5, 255], (y * 800 + x) * 4);
        }
      }
      return posesOf(sheet).found;
    };
    const clean = posesOf(crowdedSheet({ height: 600 })).found;
    const speck = far(4);
    expect(speck.runs).toEqual(clean.runs);
    expect(speck.owner?.[12 * 800 + 12]).toBe(0);
    expect(far(40).runs).toHaveLength(5);
  });
});

// Why these tests matter: a figure must never be cut through by guesswork,
// and two figures in one piece must never pass as one; the author gets the
// honest refusal instead.
describe("figures the page cannot tell apart", () => {
  it("refuses two figures joined by a thin solid bridge as touching", () => {
    const sheet = crowdedSheet({ bridge: 2 });
    expect(() => analyzeSheet(sheet.image, S)).toThrow(
      "Found 3 instead of 4: two poses touch",
    );
  });

  it("splits figures joined only by a faint shadow", () => {
    const sheet = crowdedSheet({ bridge: 12, bridgeAlpha: 100 });
    const { frames } = analyzeSheet(sheet.image, S);
    expect(ownFiguresOnly(frames)).toEqual(ALL_OWN);
  });

  it("does not let a detached piece stand in for a joined figure", () => {
    // Figures 1 and 2 are one piece; a loose drawing in columns of its own
    // makes the column count four again.
    const sheet = crowdedSheet({
      width: 900,
      overlap: -20,
      bridge: 2,
      sparks: false,
    });
    const d = sheet.image.data;
    for (let y = 300; y < 330; y++) {
      for (let x = 885; x < 899; x++) {
        d.set([5, 5, 5, 255], (y * 900 + x) * 4);
      }
    }
    expect(() => analyzeSheet(sheet.image, S)).toThrow("instead of 4");
  });

  it("refuses two rows of two figures", () => {
    const one = crowdedSheet({ width: 400, height: 300, count: 2 }).image;
    const data = new Uint8ClampedArray(one.data.length * 2);
    data.set(one.data);
    data.set(one.data, one.data.length);
    const grid = { width: 400, height: 600, data };
    expect(() => analyzeSheet(grid, S)).toThrow(
      "Found 2 above and 2 below instead of 4 and 4",
    );
  });

  it("counts one pose in the singular", () => {
    const sheet = crowdedSheet({ width: 400, count: 1 });
    expect(() => analyzeSheet(sheet.image, S)).toThrow(
      /Found only 1 pose instead/,
    );
  });
});

// Why these tests matter: a figure whose light belt was cut away with the
// background is two large pieces; both halves are the same pose, whether or
// not the columns of the poses are apart.
describe("a figure in two halves", () => {
  for (const overlap of [8, -20]) {
    it(`is one pose with ${overlap} shared columns`, () => {
      const sheet = crowdedSheet({ waistGap: 6, overlap });
      const { frames } = analyzeSheet(sheet.image, S);
      expect(ownFiguresOnly(frames)).toEqual(ALL_OWN);
    });
  }
});

// Why these tests matter: where the poses are apart by columns, a frame holds
// everything in the pose's columns, and the search for shapes must not change
// one byte of it.
describe("poses with empty columns between them", () => {
  it("are taken by their columns, with no pixel owner", () => {
    for (const transparent of [false, true]) {
      const image = syntheticSheet({
        width: 800,
        height: 520,
        transparent,
        ...(transparent ? {} : { shadowCore: 210 }),
        noise: transparent ? 0 : 3,
      }).image;
      const cut = cutBackground(image, S);
      const f = findFigures(cut.alpha, 800, 520, S);
      expect(f.owner).toBeUndefined();
      expect(f.gaps.every((g) => g >= f.minGap)).toBe(true);
    }
  });

  it("give the same frames, byte for byte", () => {
    // A change here means that sheets which are cut well give other pixels.
    const frames = (spec: object): string => {
      const { image } = syntheticSheet({ width: 800, height: 520, ...spec });
      const r = analyzeSheet(image, S);
      const hash = createHash("sha256");
      for (const f of [...r.frames, ...r.steadyFrames]) {
        hash.update(f.data);
      }
      return hash.digest("hex").slice(0, 16);
    };
    expect(frames({ noise: 2 })).toBe("61fefdf6536f3b11");
    expect(frames({ noise: 4, shadowCore: 210 })).toBe("f4076898abb8516c");
    expect(frames({ transparent: true })).toBe("c65de5f851bb245d");
  });

  it("give the same frames when an owner map says the same", () => {
    const image = syntheticSheet({ width: 800, height: 520, noise: 2 }).image;
    const cut = cutBackground(image, S);
    const { runs } = findFigures(cut.alpha, 800, 520, S);
    const owner = new Uint8Array(800 * 520);
    for (let i = 0; i < owner.length; i++) {
      owner[i] = 1 + runs.findIndex((r) => i % 800 >= r.x0 && i % 800 <= r.x1);
    }
    const plain = alignFrames(cut, 800, 520, runs, S);
    const owned = alignFrames(cut, 800, 520, runs, S, owner);
    owned.frames.forEach((f, i) => {
      expect(
        Buffer.from(f.data).compare(Buffer.from(plain.frames[i]!.data)),
      ).toBe(0);
    });
  });
});

// Why this test matters: how far the columns overlap, how strong the glow
// is and how large the picture is vary from sheet to sheet; none of it may
// lose a pose, mix two figures or drop a spark.
describe("crowded sheets of any size", () => {
  it("always give four clean poses and keep every spark", () => {
    fc.assert(
      fc.property(
        fc.record({
          width: fc.integer({ min: 640, max: 1100 }),
          height: fc.integer({ min: 360, max: 480 }),
          overlap: fc.integer({ min: -12, max: 24 }),
          glow: fc.integer({ min: 0, max: 120 }),
        }),
        (spec) => {
          const sheet = crowdedSheet(spec);
          const { cut, found, w, h } = posesOf(sheet);
          expect(found.runs).toHaveLength(4);
          let wrong = 0;
          sheet.owner.forEach((k, i) => {
            if (k > 0) {
              const x = i % w;
              const mine =
                found.owner !== undefined
                  ? found.owner[i]
                  : 1 + found.runs.findIndex((r) => x >= r.x0 && x <= r.x1);
              wrong += mine === k ? 0 : 1;
            }
          });
          expect(wrong).toBe(0);
          const { frames } = alignFrames(cut, w, h, found.runs, S, found.owner);
          expect(ownFiguresOnly(frames)).toEqual(ALL_OWN);
        },
      ),
      { numRuns: 15 },
    );
  }, 30_000);
});
