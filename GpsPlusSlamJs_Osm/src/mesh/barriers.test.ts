/**
 * Barrier tag reading.
 *
 * Why these tests matter:
 * The navigation design's motivating complaint is an agent walking up the
 * Tower's curtain wall, and the obstacle set is wider than `BuildingVolume` —
 * barriers count, and they must be DRAWN, because an NPC dodging geometry the
 * viewer cannot see demonstrates nothing.
 *
 * The numbers here are decisions, not inferred: an untagged `barrier=wall` is
 * 2 m, `barrier=hedge` is solid, and thickness comes from `width` falling
 * back to a constant. The rejected alternative was obstructing only where OSM
 * tags an explicit height — honest, but most walls are untagged, so the
 * curtain wall would have stayed passable and the demo would have shown
 * nothing at the one place that matters.
 *
 * The failure mode these guard is silence in both directions: too narrow a
 * solid set leaves the wall walkable, and too wide a one turns every gate and
 * kerb into an impassable obstacle, which looks like broken pathfinding rather
 * than like a tagging decision.
 *
 * @see barriers.ts.md
 */

import { describe, expect, it } from "vitest";

import {
  DEFAULT_BARRIER_HEIGHT_M,
  DEFAULT_BARRIER_THICKNESS_M,
  DEFAULT_CITY_WALL_HEIGHT_M,
  isSolidBarrier,
  resolveBarrier,
} from "./barriers.js";
import { buildBarriers } from "./barrier-volumes.js";
import { enuFrameAt } from "./enu.js";
import { buildObstacleIndex } from "../nav/obstacles.js";
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";

const way = (tags: Record<string, string>): OsmFeature => ({
  type: "way",
  id: 1,
  geometry: [
    { lat: 50.9413, lng: 6.9583 },
    { lat: 50.9414, lng: 6.9584 },
  ],
  tags,
});

/** The same tags on a closed ring. */
const closed = (tags: Record<string, string>): OsmFeature => ({
  type: "way",
  id: 3,
  geometry: [
    { lat: 50.9413, lng: 6.9583 },
    { lat: 50.9414, lng: 6.9583 },
    { lat: 50.9414, lng: 6.9584 },
    { lat: 50.9413, lng: 6.9583 },
  ],
  tags,
});

describe("isSolidBarrier", () => {
  it("accepts the barriers a person cannot walk through", () => {
    // WALL AND HEDGE ARE DECISIONS. Fence and the wall variants follow from
    // the same question — you cannot walk through any of them — and they are
    // listed explicitly rather than matched by a pattern, so adding one is a
    // decision someone makes on purpose.
    for (const value of [
      "wall",
      "city_wall",
      "retaining_wall",
      "fence",
      "hedge",
    ]) {
      expect(isSolidBarrier(way({ barrier: value })), value).toBe(true);
    }
  });

  it("rejects the barriers that are openings", () => {
    // A GATE IS A HOLE IN A WALL, not a wall. Treating it as solid would seal
    // the one route the design's own test case depends on — the path that
    // reaches the gate rather than going over the wall.
    for (const value of ["gate", "lift_gate", "entrance", "cycle_barrier"]) {
      expect(isSolidBarrier(way({ barrier: value })), value).toBe(false);
    }
  });

  it("takes the rim of a fountain area, at its own size", () => {
    // WHY THIS TEST MATTERS: a fountain's height tag is its jet's and its width
    // the basin's; read as a wall's they would raise a tower.
    const tags = { amenity: "fountain", height: "12", width: "8" };
    expect(isSolidBarrier(closed(tags))).toBe(true);
    expect(resolveBarrier(tags)).toEqual({ heightM: 0.6, thicknessM: 0.4 });
    expect(isSolidBarrier(closed({ ...tags, building: "yes" }))).toBe(false);
    const node: OsmFeature = {
      type: "node",
      id: 2,
      position: { lat: 50.9, lng: 6.9 },
      tags,
    };
    expect(isSolidBarrier(node)).toBe(false);
  });

  it("leaves a fountain without a basin to the ground", () => {
    // WHY THIS TEST MATTERS: people walk across a splash pad, and an unclosed
    // way holds no water. A rim round either blocks open paving, and one that
    // is indexed but cannot be drawn blocks it invisibly.
    const splash = { amenity: "fountain", fountain: "splash_pad" };
    expect(isSolidBarrier(closed(splash))).toBe(false);
    expect(isSolidBarrier(way({ amenity: "fountain" }))).toBe(false);
  });

  it("rejects a wall below ground, for the drawing and the obstacles alike", () => {
    // WHY THIS TEST MATTERS: excavated walls under a square are mapped with a
    // negative level. Drawn at ground height they fence off open pavement, and
    // the two consumers must agree, or an agent detours around thin air.
    const buried: Record<string, string>[] = [
      { historic: "citywalls", level: "-1" },
      { barrier: "wall", layer: "-1" },
      { barrier: "wall", location: "underground" },
    ];
    for (const tags of buried) {
      const wall = way(tags);
      expect(isSolidBarrier(wall), JSON.stringify(tags)).toBe(false);
      expect(
        buildBarriers([wall], { frame: enuFrameAt({ lat: 50.94, lng: 6.95 }) }),
      ).toHaveLength(0);
      expect(buildObstacleIndex([wall]).cells.size).toBe(0);
    }
    // An upper terrace and an unreadable level stay on the surface.
    expect(isSolidBarrier(way({ barrier: "wall", level: "1" }))).toBe(true);
    expect(isSolidBarrier(way({ barrier: "wall", level: "-1;0" }))).toBe(true);
  });

  it("rejects barriers below the step threshold", () => {
    // A kerb is ~0.15 m and a bollard is something you walk around in a metre.
    // Both are inside `STEP_THRESHOLD_M`, so making them obstacles would
    // contradict the column model rather than complement it.
    for (const value of ["kerb", "bollard", "block"]) {
      expect(isSolidBarrier(way({ barrier: value })), value).toBe(false);
    }
  });

  it("rejects a feature with no barrier tag", () => {
    expect(isSolidBarrier(way({ highway: "footway" }))).toBe(false);
    expect(isSolidBarrier(way({}))).toBe(false);
  });

  it("rejects an unknown barrier value rather than guessing", () => {
    // FAILS TOWARDS PASSABLE. An unknown value could be anything, and an
    // invented obstacle is the worse error: it produces a detour with no
    // visible cause, which reads as a pathfinding bug. A missed obstacle at
    // least looks like the thing it is.
    expect(isSolidBarrier(way({ barrier: "yes" }))).toBe(false);
    expect(isSolidBarrier(way({ barrier: "spinning_top_of_the_line" }))).toBe(
      false,
    );
  });

  it("ignores a barrier tag on a node", () => {
    // A node barrier has no extent to obstruct — `barrier=gate` on a node is
    // the common tagging, and a zero-length wall is not a wall.
    expect(
      isSolidBarrier({
        type: "node",
        id: 2,
        position: { lat: 50.9413, lng: 6.9583 },
        tags: { barrier: "wall" },
      }),
    ).toBe(false);
  });

  it("accepts historic=citywalls, which carries no barrier tag at all", () => {
    // MEASURED, NOT ASSUMED. The design named `historic=citywalls` in pass B's
    // obstacle set and the first implementation keyed solely on `barrier=*`,
    // which drops it. All four `historic=citywalls` ways in the Cologne fixture
    // carry NO `barrier` tag, so every one of them was invisible — and a city
    // wall is the design's motivating example. See `site-barriers.test.ts`,
    // which asserts the same thing on the real extract.
    expect(isSolidBarrier(way({ historic: "citywalls" }))).toBe(true);
  });

  it("still ignores other historic values", () => {
    // The narrow reading, so this does not become "anything old is solid". A
    // `historic=castle` outline is a building question, not a barrier one — and
    // treating it as a wall would trace a band around the whole bailey.
    expect(isSolidBarrier(way({ historic: "castle" }))).toBe(false);
    expect(isSolidBarrier(way({ historic: "monument" }))).toBe(false);
  });
});

describe("resolveBarrier", () => {
  it("uses the default height for an untagged wall", () => {
    // The default, stated as a number so a later edit has to argue with a
    // test.
    expect(resolveBarrier({ barrier: "wall" }).heightM).toBe(
      DEFAULT_BARRIER_HEIGHT_M,
    );
    expect(DEFAULT_BARRIER_HEIGHT_M).toBe(2);
  });

  it("prefers an explicit height tag over the default", () => {
    expect(resolveBarrier({ barrier: "wall", height: "8" }).heightM).toBe(8);
  });

  it("reads a height with units", () => {
    // `parseLengthMetres` already handles the unit forms OSM uses; this pins
    // that barriers go through it rather than growing a second parser.
    expect(resolveBarrier({ barrier: "wall", height: "3 m" }).heightM).toBe(3);
  });

  it("falls back to the default for an unparseable height", () => {
    // `height=tall` is real tagging. A NaN height would propagate into the
    // column model, where a non-finite value makes every step non-adjacent —
    // an invisible wall around the whole feature.
    expect(resolveBarrier({ barrier: "wall", height: "tall" }).heightM).toBe(
      DEFAULT_BARRIER_HEIGHT_M,
    );
    expect(resolveBarrier({ barrier: "wall", height: "" }).heightM).toBe(
      DEFAULT_BARRIER_HEIGHT_M,
    );
  });

  it("ignores a non-positive height", () => {
    // A 0 m wall obstructs nothing and would be drawn as a degenerate quad.
    expect(resolveBarrier({ barrier: "wall", height: "0" }).heightM).toBe(
      DEFAULT_BARRIER_HEIGHT_M,
    );
    expect(resolveBarrier({ barrier: "wall", height: "-3" }).heightM).toBe(
      DEFAULT_BARRIER_HEIGHT_M,
    );
  });

  it("gives a city wall its own taller default", () => {
    // NOT 2 m. The design's motivating example is an 8 m curtain wall, and a
    // 2 m city wall is wrong in the one case this feature exists for. Tagged
    // heights still win.
    expect(resolveBarrier({ barrier: "city_wall" }).heightM).toBeGreaterThan(
      DEFAULT_BARRIER_HEIGHT_M,
    );
    expect(resolveBarrier({ barrier: "city_wall", height: "8" }).heightM).toBe(
      8,
    );
  });

  it("gives historic=citywalls the city-wall height, not the general one", () => {
    // Same reasoning as `barrier=city_wall`: it IS a city wall, and the tag it
    // happens to be recorded under does not change how tall it is. Reading it
    // as a generic 2 m barrier would leave Cologne's walls looking climbable in
    // exactly the case the design set out to fix.
    expect(resolveBarrier({ historic: "citywalls" }).heightM).toBe(
      DEFAULT_CITY_WALL_HEIGHT_M,
    );
    expect(resolveBarrier({ historic: "citywalls", height: "9" }).heightM).toBe(
      9,
    );
  });

  it("takes thickness from width, falling back to the kind's thickness", () => {
    // The wall's own 0.4 m; the 0.5 m constant
    // is left for tags of no known kind only.
    expect(resolveBarrier({ barrier: "wall" }).thicknessM).toBe(0.4);
    expect(resolveBarrier({ barrier: "wall", width: "1.2" }).thicknessM).toBe(
      1.2,
    );
    expect(resolveBarrier({ barrier: "wall", width: "junk" }).thicknessM).toBe(
      0.4,
    );
    expect(resolveBarrier({}).thicknessM).toBe(DEFAULT_BARRIER_THICKNESS_M);
    expect(resolveBarrier({}).heightM).toBe(DEFAULT_BARRIER_HEIGHT_M);
  });

  it("gives each kind its own untagged size, and tagged values still win", () => {
    // WHY THIS MATTERS. These sizes are drawn AND indexed for navigation from
    // this one function, so a 1.2 m fence is never drawn at 1.2 m while the
    // agent treats it as 2 m. Apart from the 2 m wall and hedge and the 1.2 m
    // fence, the sizes are the O1 lab's guesses. The retaining wall's 1 m
    // holds in navigation too, and stays an obstacle above the 0.5 m step
    // threshold.
    const sizes: [OsmTags, number, number][] = [
      [{ barrier: "hedge" }, 2, 0.8],
      [{ barrier: "wall" }, 2, 0.4],
      [{ barrier: "city_wall" }, 6, 1.2],
      [{ barrier: "wall", wall: "castle_wall" }, 6, 1.2],
      [{ barrier: "wall", wall: "brick" }, 2, 0.4],
      [{ historic: "citywalls" }, 6, 1.2],
      [{ barrier: "retaining_wall" }, 1, 0.4],
      [{ barrier: "fence" }, 1.2, 0.12],
    ];
    for (const [tags, heightM, thicknessM] of sizes) {
      expect(resolveBarrier(tags), JSON.stringify(tags)).toEqual({
        heightM,
        thicknessM,
      });
      expect(
        resolveBarrier({ ...tags, height: "3.5", width: "0.3" }),
        JSON.stringify(tags),
      ).toEqual({ heightM: 3.5, thicknessM: 0.3 });
    }
    expect(
      resolveBarrier({ barrier: "retaining_wall" }).heightM,
    ).toBeGreaterThan(0.5);
  });

  it("reads prototype names as no known kind", () => {
    // WHY THIS MATTERS. A plain-object table found inherited functions for
    // `barrier=constructor`; the table is a Map, so the fallback applies.
    for (const value of ["constructor", "__proto__", "toString"]) {
      expect(resolveBarrier({ barrier: value })).toEqual({
        heightM: DEFAULT_BARRIER_HEIGHT_M,
        thicknessM: DEFAULT_BARRIER_THICKNESS_M,
      });
    }
  });

  it("always returns finite, positive numbers", () => {
    // THE INVARIANT THE COLUMN MODEL DEPENDS ON. A non-finite height reaching
    // `columnsAdjacent` makes every step involving it non-adjacent, sealing
    // the feature off invisibly.
    const cases: OsmTags[] = [
      { barrier: "wall" },
      { barrier: "hedge", height: "NaN" },
      { barrier: "fence", height: "Infinity", width: "-1" },
      { barrier: "wall", height: "1e400" },
    ];
    for (const tags of cases) {
      const resolved = resolveBarrier(tags);
      expect(Number.isFinite(resolved.heightM), JSON.stringify(tags)).toBe(
        true,
      );
      expect(resolved.heightM).toBeGreaterThan(0);
      expect(Number.isFinite(resolved.thicknessM)).toBe(true);
      expect(resolved.thicknessM).toBeGreaterThan(0);
    }
  });
});
