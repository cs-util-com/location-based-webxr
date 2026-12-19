/**
 * A height field with a coarse ring around its finely spaced middle.
 *
 * Why these tests matter: roads, houses and trees all stand on `heightAt`, and
 * a wrong grid square far out still answers with a plausible height. So the
 * middle is compared bit by bit with the field it came from, and the ring
 * point by point with its source.
 */

import { describe, expect, it } from "vitest";

import {
  gridOffsets,
  heightfieldFrom,
  type HeightfieldData,
} from "./heightfield.js";
import { outerPoints, withOuterHeights } from "./outer-ring.js";

const CENTRE = { x: 96, y: -144 };
const RING = { extentM: 480, spacingM: 48 };

/** The same numbers on every run (a linear congruential generator). */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** A rough middle: 12 m spacing, 240 m to each side, heights around 300 m. */
function middle(seed = 1): HeightfieldData {
  const random = seededRandom(seed);
  const side = 41;
  const heights = Float32Array.from(
    { length: side * side },
    () => 300 + random() * 40,
  );
  return {
    heights,
    side,
    extentM: 240,
    centreEnu: CENTRE,
    datum: 311.25,
    hasData: true,
    missing: 2,
    total: side * side,
    reliefM: 40,
    nearReliefM: 40,
  };
}

/** The middle joined with a ring of random heights, and those heights. */
function joined(seed = 2) {
  const near = middle();
  const points = outerPoints(near, RING);
  const random = seededRandom(seed);
  const values = points.map(() => 100 + random() * 500);
  return { near, points, values, data: withOuterHeights(near, RING, values) };
}

describe("outerPoints", () => {
  it("lists the coarse lattice's points on and outside the middle's edge, once each", () => {
    // Why: each point is one read of a tile and one entry of the answer, so a
    // point inside or a doubled one would shift every later height.
    const points = outerPoints(middle(), RING);
    const keys = new Set(points.map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(points.length);
    expect(points.length).toBe(21 * 21 - 9 * 9);
    for (const p of points) {
      const reach = Math.max(
        Math.abs(p.x - CENTRE.x),
        Math.abs(p.y - CENTRE.y),
      );
      expect(reach).toBeGreaterThanOrEqual(240);
      expect(reach).toBeLessThanOrEqual(480);
      // `Math.abs`: the remainder of a negative multiple is -0.
      expect(Math.abs((p.x - CENTRE.x) % 48)).toBe(0);
      expect(Math.abs((p.y - CENTRE.y) % 48)).toBe(0);
    }
  });

  it("refuses a ring whose lattice does not fit the middle's", () => {
    // Why: the middle's edge must lie on the coarse lattice, or the two parts
    // would not share their edge.
    expect(() => outerPoints(middle(), { extentM: 480, spacingM: 50 })).toThrow(
      RangeError,
    );
    expect(() => outerPoints(middle(), { extentM: 240, spacingM: 48 })).toThrow(
      RangeError,
    );
  });
});

describe("withOuterHeights", () => {
  it("leaves every height of the middle as it was, to the bit", () => {
    // Why: the near ground is what people stand on and what cells were built
    // on; the ring must not move it by even a rounding.
    const { near, data } = joined();
    const before = heightfieldFrom(near);
    const after = heightfieldFrom(data);
    const random = seededRandom(3);
    for (let i = 0; i < 5000; i += 1) {
      const p = {
        x: CENTRE.x + (random() * 2 - 1) * 240,
        y: CENTRE.y + (random() * 2 - 1) * 240,
      };
      expect(after.heightAt(p)).toBe(before.heightAt(p));
    }
    for (const x of [-240, 0, 240]) {
      for (const y of [-240, 0, 240]) {
        const p = { x: CENTRE.x + x, y: CENTRE.y + y };
        expect(after.heightAt(p)).toBe(before.heightAt(p));
      }
    }
  });

  it("gives every ring point exactly its own height", () => {
    // Why: a ring that is off by one row still looks like land.
    const { near, points, values, data } = joined();
    const field = heightfieldFrom(data);
    points.forEach((p, i) => {
      const reach = Math.max(
        Math.abs(p.x - CENTRE.x),
        Math.abs(p.y - CENTRE.y),
      );
      if (reach === 240) return; // the shared edge is the middle's
      expect(field.heightAt(p)).toBeCloseTo((values[i] ?? NaN) - near.datum, 3);
    });
  });

  it("lays the strips beside the middle on the straight line between ring points", () => {
    // Why: the strips keep the fine spacing in one direction, and no height
    // was read for those points.
    const { points, values, data } = joined();
    const field = heightfieldFrom(data);
    const at = (x: number, y: number): number => {
      const i = points.findIndex(
        (p) => p.x === CENTRE.x + x && p.y === CENTRE.y + y,
      );
      return (values[i] ?? NaN) - data.datum;
    };
    for (const part of [0.25, 0.5, 0.75]) {
      const along = 48 * part;
      const between = (a: number, b: number): number => a + (b - a) * part;
      expect(
        field.heightAt({ x: CENTRE.x + along, y: CENTRE.y + 336 }),
      ).toBeCloseTo(between(at(0, 336), at(48, 336)), 3);
      expect(
        field.heightAt({ x: CENTRE.x - 336, y: CENTRE.y - 96 + along }),
      ).toBeCloseTo(between(at(-336, -96), at(-336, -48)), 3);
    }
  });

  it("has no jump across the middle's edge, nor anywhere else", () => {
    // Why: a jump would be a crack in the ground and a step in every road.
    const { data } = joined();
    const field = heightfieldFrom(data);
    const steepest = 600 / 12; // the heights' whole range over one fine square
    for (const side of [-1, 1]) {
      for (let v = -470; v <= 470; v += 7.3) {
        for (const edge of [192, 240, 288, 480 - 0.01]) {
          const inner = {
            x: CENTRE.x + side * (edge - 0.005),
            y: CENTRE.y + v,
          };
          const outer = {
            x: CENTRE.x + side * (edge + 0.005),
            y: CENTRE.y + v,
          };
          const jump = Math.abs(field.heightAt(inner) - field.heightAt(outer));
          expect(jump).toBeLessThan(0.01 * steepest * 2 + 1e-3);
        }
      }
    }
  });

  it("clamps beyond the ring's end, as the plain field does beyond its own", () => {
    // Why: a road of an outer cell can reach past the last post. A height that
    // ran on with the last slope would lift it off into the air.
    const { data } = joined();
    const field = heightfieldFrom(data);
    const end = field.heightAt({ x: CENTRE.x + 480, y: CENTRE.y + 100 });
    expect(field.heightAt({ x: CENTRE.x + 9000, y: CENTRE.y + 100 })).toBe(end);
    const low = field.heightAt({ x: CENTRE.x - 480, y: CENTRE.y + 100 });
    expect(field.heightAt({ x: CENTRE.x - 9000, y: CENTRE.y + 100 })).toBe(low);
  });

  it("says how far heights reach, how far the fine spacing reaches, and what it holds", () => {
    // Why: `extentM` answers "is there a measured height here" for every
    // reader, so it has to be the ring's end and not the middle's.
    const { near, points, data } = joined();
    expect(data.extentM).toBe(480);
    expect(data.fine).toEqual({ side: 41, extentM: 240 });
    expect(data.side).toBe(41 + 2 * 5);
    expect(data.heights).toHaveLength(data.side ** 2);
    expect(data.centreEnu).toEqual(near.centreEnu);
    expect(data.datum).toBe(near.datum);
    expect(data.missing).toBe(2);
    expect(data.total).toBe(near.total + points.length - 40);
    expect(data.nearReliefM).toBe(40);
    let min = Infinity;
    let max = -Infinity;
    for (const h of data.heights) {
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
    expect(data.reliefM).toBeCloseTo(max - min, 3);
  });

  it("refuses heights that do not match the points, and a middle without data", () => {
    // Why: shifted by one point or with a gap, the ring would still draw, as
    // needles and cliffs far from the user where nobody looks for the cause.
    const near = middle();
    const points = outerPoints(near, RING);
    expect(() => withOuterHeights(near, RING, [1, 2])).toThrow(RangeError);
    const gap = points.map(() => 1);
    gap[7] = NaN;
    expect(() => withOuterHeights(near, RING, gap)).toThrow(RangeError);
    expect(() =>
      withOuterHeights(
        { ...near, hasData: false },
        RING,
        points.map(() => 1),
      ),
    ).toThrow(RangeError);
  });
});

describe("gridOffsets", () => {
  it("lists the grid lines of a plain field evenly", () => {
    // Why: a field without a ring is drawn from the same lines, so one that is
    // off would shift the whole ground against the buildings.
    const offsets = gridOffsets(middle());
    expect(offsets).toHaveLength(41);
    expect(offsets[0]).toBe(-240);
    expect(offsets[20]).toBe(0);
    expect(offsets[40]).toBe(240);
  });

  it("lists both spacings of a joined field, and a height read there is the stored one", () => {
    // Why: the drawn ground puts its vertices on these lines; a line that
    // disagrees with `heightAt` would lift the roads off the ground.
    const { data } = joined();
    const offsets = gridOffsets(data);
    expect(offsets).toHaveLength(data.side);
    const steps = Array.from(offsets)
      .slice(1)
      .map((v, i) => v - (offsets[i] ?? NaN));
    expect(steps.slice(0, 5)).toEqual([48, 48, 48, 48, 48]);
    expect(steps.slice(5, 45).every((s) => s === 12)).toBe(true);
    expect(steps.slice(45)).toEqual([48, 48, 48, 48, 48]);
    const field = heightfieldFrom(data);
    offsets.forEach((y, row) => {
      offsets.forEach((x, col) => {
        expect(
          field.heightAt({ x: CENTRE.x + x, y: CENTRE.y + y }),
        ).toBeCloseTo(
          (data.heights[row * data.side + col] ?? NaN) - data.datum,
          3,
        );
      });
    });
  });
});
