import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { laneLayout } from "./lane-layout.js";
import type { RoadHabits } from "./road-habits.js";

const maybe = (...values: string[]) =>
  fc.option(fc.constantFrom(...values), { nil: undefined });

const tagsArb = fc
  .record({
    highway: fc.constantFrom("motorway", "primary", "tertiary", "residential"),
    oneway: maybe("yes", "no", "-1"),
    lanes: maybe("1", "2", "3", "5", "12", "40", "x"),
    "lanes:forward": maybe("1", "2", "9"),
    "lanes:both_ways": maybe("1"),
    "lanes:bus": maybe("1", "3"),
    cycleway: maybe("lane", "opposite_lane", "track"),
    "cycleway:left": maybe("lane", "no"),
    "cycleway:both": maybe("lane"),
    "turn:lanes": maybe("left|through", "||", ""),
  })
  .map(
    (tags) =>
      Object.fromEntries(
        Object.entries(tags).filter(([, value]) => value !== undefined),
      ) as Record<string, string>,
  );

describe("laneLayout, for any tags", () => {
  // Why this test matters: a gap or an overlap between two lanes is a line
  // beside its lane, and a lane beyond the edge is paint on the pavement.
  it("fills the road from edge to edge, every lane wider than nothing", () => {
    fc.assert(
      fc.property(
        tagsArb,
        fc.double({ min: 3, max: 40, noNaN: true }),
        fc.boolean(),
        (tags, widthM, keepsLeft) => {
          const habits: RoadHabits = {
            keepsLeft,
            yellowCentre: false,
            doubleCentre: false,
            cycleLane: undefined,
            busLane: undefined,
            writesBus: true,
            dash: [3, 6],
          };
          const layout = laneLayout(tags, widthM, habits);
          const lanes = layout?.lanes ?? [];
          // Each lane begins where the one before it ends, the first at the
          // left edge and the last ends at the right one.
          const starts = lanes.map(({ left }) => left);
          const ends = lanes.map(({ right }) => right);
          const should = lanes.length === 0 ? [] : [widthM / 2, ...ends];
          [...starts, ...(lanes.length === 0 ? [] : [-widthM / 2])].forEach(
            (at, i) => {
              expect(at).toBeCloseTo(should[i]!, 6);
            },
          );
          expect(lanes.every(({ left, right }) => left > right)).toBe(true);
          expect(laneLayout(tags, widthM, habits)).toEqual(layout);
        },
      ),
    );
  });
});
