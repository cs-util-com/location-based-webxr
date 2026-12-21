/**
 * The rim of the ground beside the globe: its border posts take the globe's
 * heights, and the band inside them leads from the ground's own heights to
 * those.
 *
 * Why these tests matter: the city square sits in a square hole of the globe's
 * terrain. Where the two disagree at the hole's rim, a step of metres to tens
 * of metres shows from above, and only a wall under the edge hides it.
 */

import { describe, expect, it } from "vitest";
import {
  enuFrameAt,
  gridOffsets,
  outerPoints,
  withOuterHeights,
  type ElevationProvider,
  type HeightfieldData,
} from "osm-h3";

import { OUTER_RING } from "./outer-heights.js";
import { RIM_BAND_M, readRimHeights, rimPoints, withRim } from "./rim-blend.js";

/** Rolling ground with another value at every post, on a moved window. */
function nearField(): HeightfieldData {
  const side = 401;
  const heights = Float32Array.from({ length: side * side }, (_, i) => {
    const col = i % side;
    const row = Math.floor(i / side);
    return 500 + Math.sin(col * 0.05) * 30 + Math.cos(row * 0.03) * 20;
  });
  return {
    heights,
    side,
    extentM: 2400,
    centreEnu: { x: 96, y: -48 },
    datum: 480,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 100,
    nearReliefM: 100,
  };
}

/** The ground with its outer part, from a source of its own. */
function joinedField(): HeightfieldData {
  const near = nearField();
  return withOuterHeights(
    near,
    OUTER_RING,
    outerPoints(near, OUTER_RING).map(
      ({ x, y }) => 520 + Math.sin(x / 400) * 40 + Math.cos(y / 300) * 25,
    ),
  );
}

/** The globe's ground: another surface, 5 to 48 m off the near one. */
const globeAt = ({ x, y }: { x: number; y: number }): number =>
  530 + Math.sin(x / 350 + 1) * 45 + Math.cos(y / 260) * 30;

/** The globe's heights at the joined grid's border. */
const rimOf = (): number[] => rimPoints(nearField(), OUTER_RING).map(globeAt);

/**
 * The globe's height minus the field's at each border post, in the order of
 * `rimPoints`: south, north, west, east.
 */
function rimOffsets(field: HeightfieldData): number[] {
  const rim = rimOf();
  const { side } = field;
  const last = side - 1;
  return rim.map((height, k) => {
    const j = k % side;
    const post = [j, last * side + j, j * side, j * side + last][
      Math.floor(k / side)
    ];
    return height - (field.heights[post ?? -1] ?? NaN);
  });
}

/** Every post with its place in the scene and its distance from the rim. */
function* posts(field: HeightfieldData) {
  const lines = gridOffsets(field);
  const last = field.side - 1;
  for (let row = 0; row <= last; row++) {
    for (let col = 0; col <= last; col++) {
      const x = lines[col] ?? NaN;
      const y = lines[row] ?? NaN;
      yield {
        i: row * field.side + col,
        row,
        col,
        at: { x: x + field.centreEnu.x, y: y + field.centreEnu.y },
        fromRimM: field.extentM - Math.max(Math.abs(x), Math.abs(y)),
        onRim: row === 0 || col === 0 || row === last || col === last,
      };
    }
  }
}

describe("rimPoints", () => {
  // Why this test matters: the points are asked for before the near heights
  // are there. They must be the posts of the joined grid's border, or the
  // blend would pin the wrong posts to the globe.
  it("names the joined grid's border posts, side by side", () => {
    const near = nearField();
    const joined = joinedField();
    const points = rimPoints(near, OUTER_RING);
    const lines = gridOffsets(joined);
    const last = joined.side - 1;
    expect(points).toHaveLength(joined.side * 4);
    const at = (col: number, row: number) => ({
      x: (lines[col] ?? NaN) + near.centreEnu.x,
      y: (lines[row] ?? NaN) + near.centreEnu.y,
    });
    for (let i = 0; i < joined.side; i++) {
      expect(points[i]).toEqual(at(i, 0));
      expect(points[joined.side + i]).toEqual(at(i, last));
      expect(points[joined.side * 2 + i]).toEqual(at(0, i));
      expect(points[joined.side * 3 + i]).toEqual(at(last, i));
    }
  });
});

describe("readRimHeights", () => {
  /** A globe that stands at `height` everywhere. */
  const flatGlobe = (height: number): ElevationProvider => ({
    attribution: "test",
    sourceId: "flat",
    elevationAt: (positions) => Promise.resolve(positions.map(() => height)),
  });

  it("lowers each height by the Earth's curve at its distance", async () => {
    // Why this test matters: the scene is drawn on a flat plane that touches
    // the Earth at the frame's origin, so a post d metres out is drawn about
    // d^2/2R above the globe's point of the same height: 2.4 m mid-side and
    // 4.9 m at the corners of the ring, measured through the page's own
    // placement. Read without this, the rim stands that much above the globe.
    const near = nearField();
    const frame = enuFrameAt({ lat: 46.98, lng: 7.78 });
    const rim = await readRimHeights(flatGlobe(100), frame, near, OUTER_RING);
    const points = rimPoints(near, OUTER_RING);
    const expected = points.map(
      ({ x, y }) => 100 - (x * x + y * y) / 12_742_000,
    );
    expect(rim).toHaveLength(points.length);
    rim?.forEach((height, k) => {
      expect(height).toBeCloseTo(expected[k] ?? NaN, 6);
    });
    expect(Math.min(...(rim ?? []))).toBeLessThan(100 - 4.8);
  });

  it("gives nothing when the globe's read fails", async () => {
    // Why this test matters: a failed read must leave the rim unblended, not
    // pin it to a height of zero.
    const failing: ElevationProvider = {
      attribution: "test",
      sourceId: "failing",
      elevationAt: () => Promise.reject(new Error("offline")),
    };
    const frame = enuFrameAt({ lat: 46.98, lng: 7.78 });
    expect(
      await readRimHeights(failing, frame, nearField(), OUTER_RING),
    ).toBeUndefined();
  });
});

describe("withRim", () => {
  it.each([200, 300, 500])(
    "meets the globe along all four sides with a band of %i m",
    (bandM) => {
      // Why this test matters: this is the whole point. A post of the rim off
      // the globe's height by more than half a metre is a step again.
      const field = joinedField();
      const blended = withRim(field, rimOf(), bandM);
      const off = [...posts(field)]
        .filter(({ onRim }) => onRim)
        .map(({ i, at }) => Math.abs((blended.heights[i] ?? NaN) - globeAt(at)))
        .filter((step) => !(step <= 0.5));
      expect(off).toEqual([]);
    },
  );

  it.each([200, 300, 500])(
    "leaves every post 500 m inside the rim as it was with a band of %i m",
    (bandM) => {
      // Why this test matters: the city stands inside; the blend must not
      // reach under it, nor shift the ground the user walks on.
      const field = joinedField();
      const blended = withRim(field, rimOf(), bandM);
      const moved = [...posts(field)]
        .filter(({ fromRimM }) => fromRimM >= 500)
        .filter(({ i }) => blended.heights[i] !== field.heights[i]);
      expect(moved).toEqual([]);
    },
  );

  it("keeps every post of the band between its own and the globe's height", () => {
    // Why this test matters: a blend that overshoots digs a trench or throws a
    // bank along the rim, which is a step of its own.
    const field = joinedField();
    const blended = withRim(field, rimOf(), RIM_BAND_M);
    const { side } = field;
    const offsets = rimOffsets(field);
    const out = [...posts(field)].filter(({ i, row, col }) => {
      // The offsets of the rim posts this post faces, and no move at all.
      const faced = [
        0,
        offsets[col] ?? NaN,
        offsets[side + col] ?? NaN,
        offsets[side * 2 + row] ?? NaN,
        offsets[side * 3 + row] ?? NaN,
      ];
      const move = (blended.heights[i] ?? NaN) - (field.heights[i] ?? NaN);
      return (
        move < Math.min(...faced) - 1e-3 || move > Math.max(...faced) + 1e-3
      );
    });
    expect(out).toEqual([]);
  });

  it("moves neighbouring posts no more apart than a smooth fade allows", () => {
    // Why this test matters: a blend that jumps between two posts, say where
    // two sides meet in a corner, draws a crease that shows as a step.
    const field = joinedField();
    const blended = withRim(field, rimOf(), RIM_BAND_M);
    const { side } = field;
    const last = side - 1;
    const offsets = rimOffsets(field);
    const largest = Math.max(...offsets.map(Math.abs));
    const rimJump = largestJumpAlongSides(offsets, side);
    const lines = gridOffsets(field);
    const move = (i: number) =>
      (blended.heights[i] ?? NaN) - (field.heights[i] ?? NaN);
    const creases: string[] = [];
    for (let row = 0; row <= last; row++) {
      for (let col = 0; col <= last; col++) {
        const i = row * side + col;
        for (const [j, apartM] of neighboursOf(lines, side, row, col)) {
          // The steepest smoothstep is 1.5 times the straight line's slope.
          const allowed = (1.5 * largest * apartM) / RIM_BAND_M + rimJump;
          if (Math.abs(move(i) - move(j)) > allowed)
            creases.push(`${row}/${col}`);
        }
      }
    }
    expect(creases).toEqual([]);
  });

  it("gives the field itself back without the globe's heights", () => {
    // Why this test matters: without the globe nothing may change, not even a
    // copy that a cache would take for new heights.
    const field = joinedField();
    expect(withRim(field, undefined, RIM_BAND_M)).toBe(field);
  });

  it("gives the field itself back when the heights do not fit its rim", () => {
    // Why this test matters: heights read for another grid (a near square
    // alone, when the outer part did not fit) must not be pinned to this one.
    const near = nearField();
    expect(withRim(near, rimOf(), RIM_BAND_M)).toBe(near);
  });

  it("keeps the field's shape and datum", () => {
    // Why this test matters: every reader finds the ground's posts by these.
    const field = joinedField();
    const blended = withRim(field, rimOf(), RIM_BAND_M);
    expect({ ...blended, heights: undefined, reliefM: undefined }).toEqual({
      ...field,
      heights: undefined,
      reliefM: undefined,
    });
    expect(field.heights).toEqual(joinedField().heights);
  });
});

/** The largest change of the rim's offset between two posts of one side. */
function largestJumpAlongSides(offsets: readonly number[], side: number) {
  let jump = 0;
  for (let k = 0; k < offsets.length - 1; k++) {
    if ((k + 1) % side === 0) continue;
    jump = Math.max(
      jump,
      Math.abs((offsets[k] ?? NaN) - (offsets[k + 1] ?? NaN)),
    );
  }
  return jump;
}

/** The post east of and north of `row`/`col`, with how far each lies. */
function neighboursOf(
  lines: ArrayLike<number>,
  side: number,
  row: number,
  col: number,
): [number, number][] {
  const i = row * side + col;
  const pairs: [number, number][] = [];
  if (col < side - 1)
    pairs.push([i + 1, (lines[col + 1] ?? NaN) - (lines[col] ?? NaN)]);
  if (row < side - 1)
    pairs.push([i + side, (lines[row + 1] ?? NaN) - (lines[row] ?? NaN)]);
  return pairs;
}
