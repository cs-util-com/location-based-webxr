import { describe, expect, it } from "vitest";

import {
  BOX,
  FRAME,
  groundOf,
  trianglesOf,
  wayOf,
} from "../test-utils/enu-features.js";
import { NEAR_BLOCK_FIELDS, NearDetailBuilder } from "./near-details.js";
import { buildRoads } from "./roads.js";
import { roadGroundIndex } from "./road-surface.js";
import { addStairSteps, stepCount, walkLine } from "./stair-steps.js";

const RGB = 0xc09b6e;
const LIFT_M = 0.08;

const flight = (tags: Record<string, string> = {}) =>
  wayOf(1, { highway: "steps", ...tags }, [
    [0, 0],
    [6, 0],
    [12, 3],
  ]);

function steps(
  tags: Record<string, string>,
  height: (x: number, y: number) => number,
) {
  const out = new NearDetailBuilder();
  const options = { frame: FRAME, groundHeightM: groundOf(height) };
  const way = flight(tags);
  const flights = addStairSteps(out, [way], {
    ...options,
    box: BOX,
    roadLiftM: LIFT_M,
    colourOf: () => RGB,
  });
  const path = roadGroundIndex(buildRoads([way], options));
  const built = out.build();
  const triangles = trianglesOf(built);
  const isFlat = ({ corners }: (typeof triangles)[number]) =>
    corners.every((c) => Math.abs(c.h - corners[0].h) < 1e-4);
  return {
    flights,
    path,
    blocks: built.blocks,
    triangles,
    treads: triangles.filter((t) => t.rgb === RGB),
    isFlat,
  };
}

describe("stepCount", () => {
  // Why this test matters: the map's count wins; without one, or with one
  // that would make steps of 5 cm or 3 m, the usual step decides.
  it("takes the map's count where it can be true", () => {
    expect(stepCount({ step_count: "36" }, 14)).toBe(36);
    expect(stepCount({}, 3.3)).toBe(10);
    expect(stepCount({ step_count: "300" }, 3.3)).toBe(10);
    expect(stepCount({ step_count: "2" }, 33)).toBe(100);
    expect(stepCount({ step_count: "many" }, 3.3)).toBe(10);
    expect(stepCount({}, 0.1)).toBe(1);
  });
});

describe("walkLine", () => {
  it("finds the place and direction at a distance", () => {
    const line = walkLine([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 4 },
    ]);
    expect(line.lengthM).toBe(7);
    expect(line.at(5)).toEqual({ p: { x: 3, y: 2 }, d: { x: 0, y: 1 } });
    expect(line.at(-1).p).toEqual({ x: 0, y: 0 });
    expect(line.at(99).p).toEqual({ x: 3, y: 4 });
  });
});

describe("addStairSteps", () => {
  // Why this test matters: a step in the air or under the path is seen at once.
  // Steps have to sit on the path that is drawn: none in the air, none under
  // it, whichever way the flight climbs.
  it.each([
    ["up", (x: number) => x * 0.5],
    ["down", (x: number) => x * -0.5],
    ["over a crest", (x: number) => 3 - Math.abs(x - 6) * 0.5],
    ["across a side slope", (x: number, y: number) => x * 0.4 + y * 0.3],
  ] as const)("puts treads on the path, %s", (_name, height) => {
    const { flights, path, treads } = steps({ step_count: "36" }, height);
    expect(flights).toBe(1);
    expect(treads).toHaveLength(72);
    for (const { corners, up } of treads) {
      expect(up).toBeGreaterThan(0);
      for (const p of corners) {
        const on = path.highestAt(p);
        if (on === undefined) continue;
        expect(p.h).toBeGreaterThan(on + LIFT_M);
        // One step's rise at most, and the lift: a riser closes that gap.
        expect(p.h - on - LIFT_M).toBeLessThan(0.36);
      }
    }
  });

  // Why this test matters: a gap between a riser and the path below it shows
  // the ground through the stairs.
  it("closes the front of every step down to the path", () => {
    const { path, triangles } = steps({ step_count: "36" }, (x) => x * 0.5);
    const risers = triangles.filter((t) => t.rgb !== RGB && t.reachM === 120);
    expect(risers.length).toBe(36 * 6);
    const feet = risers.flatMap(({ corners }) =>
      corners.flatMap((p) => {
        const on = path.highestAt(p);
        return on === undefined ? [] : [p.h - on - LIFT_M];
      }),
    );
    expect(Math.min(...feet)).toBeGreaterThan(-0.01);
    expect(feet.filter((gap) => gap < 0.01).length).toBeGreaterThan(36);
  });

  // Why this test matters: the ground's heights are 12 m apart, so many short
  // flights lie flat. They have to read as stairs all the same.
  it("marks the edge of each step where the ground is flat", () => {
    const { triangles } = steps({ step_count: "20" }, () => 5);
    const edges = triangles.filter((t) => t.rgb !== RGB && t.reachM === 120);
    expect(edges).toHaveLength(40);
    expect(edges.every(({ up }) => up > 0)).toBe(true);
  });

  // Why this test matters: farther out only stripes are drawn, and there have
  // to be a few of them and not one per step.
  it("leaves a few stripes for farther out", () => {
    const { triangles } = steps({}, () => 0);
    const stripes = triangles.filter((t) => t.reachM > 120);
    expect(stripes.length / 2).toBe(7);
  });

  // Why this test matters: a page without its roads hides what is marked as
  // lying on one. Steps without the mark would hang there with no path.
  it("marks its steps and its stripes as things on a path", () => {
    const { blocks } = steps({}, (x) => x * 0.5);
    const marks = Array.from(
      { length: blocks.length / NEAR_BLOCK_FIELDS },
      (_, b) => {
        const [reachM, onRoad] = blocks.subarray(b * NEAR_BLOCK_FIELDS + 4);
        return { reachM, onRoad };
      },
    );
    expect(new Set(marks.map(({ reachM }) => reachM))).toEqual(
      new Set([120, 320]),
    );
    expect(marks.every(({ onRoad }) => onRoad === 1)).toBe(true);
  });

  it("leaves moving stairs and other paths alone", () => {
    expect(steps({ conveying: "yes" }, () => 0).flights).toBe(0);
    expect(steps({ highway: "footway" }, () => 0).triangles).toEqual([]);
  });

  // Why this test matters: one mistyped width filled the memory, and then all
  // details of the place were missing. Such stairs are as wide as their path.
  it("gives stairs of an impossible width the usual one", () => {
    const xsOf = (tags: Record<string, string>) => {
      const out = new NearDetailBuilder();
      addStairSteps(out, [flight(tags)], {
        frame: FRAME,
        box: BOX,
        roadLiftM: LIFT_M,
        colourOf: () => RGB,
      });
      return [...out.build().positions];
    };
    const usual = xsOf({});
    expect(usual.length).toBeGreaterThan(0);
    expect(xsOf({ width: "1000000" })).toEqual(usual);
    expect(xsOf({ width: "101" })).toEqual(usual);
    const wide = xsOf({ width: "60" });
    expect(wide.length).toBeGreaterThan(0);
    expect(wide).not.toEqual(usual);
  });
});
