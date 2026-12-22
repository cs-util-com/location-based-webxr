import { enuFrameAt, heightfieldFrom } from "osm-h3";
import { describe, expect, it } from "vitest";
import {
  boxInFrame,
  largestDifferences,
  shareOf,
  spread,
  stepped,
} from "./measure-height-steps.mjs";

const SPACING_M = 12;

/** A grid of 5 by 5 posts, 24 m to each side of `x`, 0; `heightOf` its posts. */
const groundAt = (x, heightOf, datum = 0) =>
  heightfieldFrom({
    heights: Float32Array.from({ length: 25 }, (_, i) =>
      heightOf(x - 24 + (i % 5) * SPACING_M, Math.floor(i / 5) * 12 - 24),
    ),
    side: 5,
    extentM: 24,
    centreEnu: { x, y: 0 },
    datum,
    hasData: true,
    missing: 0,
    total: 25,
    reliefM: 0,
    nearReliefM: 0,
  });
const box = (west, east) => ({ west, east, south: -6, north: 6 });

describe("largestDifferences", () => {
  const slope = (x) => 100 + x / 4;

  it("finds nothing where two grids that moved read the same posts", () => {
    // Why this test matters: this is the case the measurement looks for. The
    // grids lie elsewhere and measure from another zero, and a cell that
    // stands inside both must still count as unchanged.
    const [here] = largestDifferences(
      groundAt(0, slope, 100),
      groundAt(12, slope, 103),
      [box(1, 11)],
      SPACING_M,
    );
    expect(here).toBeCloseTo(0, 6);
  });

  it("gives each box its own answer, a wider one never a smaller", () => {
    // Why this test matters: a change just outside a cell must show in the
    // margin and not in the cell, or the measured shares swap their meaning.
    const flat = groundAt(0, () => 5);
    const raised = groundAt(0, (x) => (x === 24 ? 8 : 5));
    expect(
      largestDifferences(
        flat,
        raised,
        [box(-23, -13), box(-23, 23)],
        SPACING_M,
      ),
    ).toEqual([0, 3]);
    expect(
      largestDifferences(flat, raised, [box(13, 23), box(-23, 23)], SPACING_M),
    ).toEqual([3, 3]);
  });

  it("sees the edge heights that a grid carries on beyond its reach", () => {
    // Why this test matters: a building past the measured ground stands on the
    // edge's height, so there a moved grid does change what it stands on.
    const [beyond] = largestDifferences(
      groundAt(0, slope),
      groundAt(12, slope),
      [box(49, 59)],
      SPACING_M,
    );
    expect(beyond).toBeCloseTo(3, 6);
  });
});

describe("the sample of steps", () => {
  it("walks by the compass and spreads its starts evenly", () => {
    // Why this test matters: a step along one axis only, or starts in one
    // corner of a cell, would give the shares of that case alone.
    const east = stepped({ x: 1, y: 2 }, 90, 100);
    expect(east.x).toBeCloseTo(101, 9);
    expect(east.y).toBeCloseTo(2, 9);
    expect([0, 1, 2, 3].map((i) => spread(i, 2))).toEqual([0, 0.5, 0.25, 0.75]);
    expect(spread(5, 3)).toBeCloseTo(7 / 9, 12);
  });

  it("takes a cell's box in metres with its margin", () => {
    // Why this test matters: a box in the wrong unit or place would measure
    // ground that no build of the cell reads.
    const frame = enuFrameAt({ lat: 10, lng: 20 });
    const corner = frame.toLatLng({ x: 100, y: 200 });
    const wide = boxInFrame(
      { south: 10, west: 20, north: corner.lat, east: corner.lng },
      frame,
      50,
    );
    expect(wide.south).toBeCloseTo(-50, 3);
    expect(wide.north).toBeCloseTo(250, 3);
    expect(wide.west).toBeCloseTo(-50, 3);
    expect(wide.east).toBeCloseTo(150, 0);
  });

  it("gives no share of nothing", () => {
    // Why this test matters: a step without a common cell must not read as
    // "0 % changed".
    expect(shareOf([], () => true)).toBeNaN();
    expect(shareOf([1, 2, 3, 4], (n) => n > 3)).toBe(0.25);
  });
});
