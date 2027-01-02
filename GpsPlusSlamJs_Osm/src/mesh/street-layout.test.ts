import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { roadWidthM } from "./roads.js";
import { isDriven, streetLayout, wayDirection } from "./street-layout.js";

const street = (tags: Record<string, string>, left = false) =>
  streetLayout({ highway: "residential", ...tags }, left);

describe("streetLayout", () => {
  // Why this test matters: on the wrong side every car drives head on.
  it("puts the lanes of a direction on the side traffic keeps to", () => {
    for (const left of [false, true]) {
      const { lanes } = street({ highway: "primary", lanes: "4" }, left)!;
      expect(lanes).toHaveLength(4);
      for (const { forward, rightM } of lanes) {
        expect(rightM > 0).toBe(forward !== left);
      }
      // The first lane of a direction lies beside the middle of the road.
      const [inner, outer] = [0, 1].map((index) =>
        lanes.find((l) => l.forward && l.index === index)!,
      );
      expect(Math.abs(inner!.rightM)).toBeLessThan(Math.abs(outer!.rightM));
    }
  });

  // Why this test matters: these are the streets where a wrong guess shows.
  it("follows one-way streets and mapped counts of lanes", () => {
    expect(wayDirection({ oneway: "-1" })).toBe(-1);
    expect(wayDirection({ junction: "roundabout" })).toBe(1);
    expect(wayDirection({ highway: "motorway", oneway: "no" })).toBe(0);
    const against = street({ highway: "secondary", oneway: "-1", lanes: "2" })!;
    expect(against.lanes.map((l) => l.forward)).toEqual([false, false]);
    const split = street({
      highway: "primary",
      lanes: "3",
      "lanes:forward": "2",
      "lanes:backward": "1",
    })!;
    expect(split.lanes.filter((l) => l.forward)).toHaveLength(2);
    expect(split.lanes.filter((l) => !l.forward)).toHaveLength(1);
  });

  // Why this test matters: two cars that meet in a lane for one would pass
  // through each other.
  it("lets nobody drive where two cars cannot pass", () => {
    expect(street({ width: "3.2" })!.lanes).toEqual([]);
    expect(street({ width: "3.2", oneway: "yes" })!.lanes).toHaveLength(1);
  });

  // Why this test matters: paths and closed roads have no cars.
  it("knows where cars drive", () => {
    expect(isDriven({ highway: "footway" })).toBe(false);
    expect(isDriven({ highway: "residential", access: "private" })).toBe(false);
    expect(
      isDriven({ highway: "residential", access: "no", motor_vehicle: "yes" }),
    ).toBe(true);
    expect(streetLayout({ highway: "pedestrian" }, false)).toBeUndefined();
  });

  // Why this test matters: what the map says of parking is never contradicted.
  it("parks where the map says so and not where it forbids it", () => {
    const sides = (tags: Record<string, string>) =>
      street(tags)!.parking.map(({ rightM, row, isGuess }) => [
        Math.sign(rightM),
        row,
        isGuess,
      ]);
    expect(sides({ width: "12", "parking:both": "no" })).toEqual([]);
    expect(
      sides({
        width: "12",
        "parking:left": "no",
        "parking:right": "street_side",
        "parking:right:orientation": "perpendicular",
      }),
    ).toEqual([[1, "across", false]]);
    expect(sides({ width: "9" })).toEqual([
      [-1, "along", true],
      [1, "along", true],
    ]);
    expect(sides({ width: "9", highway: "primary" })).toEqual([]);
    expect(sides({ width: "9", bridge: "yes" })).toEqual([]);
  });

  // Why this test matters: a parked car in the way of a lane is driven
  // through, whatever width and tags a street has.
  it("keeps every lane on the road and clear of the parked cars", () => {
    fc.assert(
      fc.property(
        fc.record({
          highway: fc.constantFrom(
            "residential",
            "tertiary",
            "secondary",
            "unclassified",
            "living_street",
          ),
          width: fc.double({ min: 2.5, max: 24, noNaN: true }).map(String),
          lanes: fc.constantFrom("1", "2", "3", "4", "x"),
          oneway: fc.constantFrom("yes", "no", "-1"),
          "parking:left": fc.constantFrom("no", "lane", "street_side", "?"),
        }),
        fc.boolean(),
        (tags, left) => {
          const { lanes, parking } = streetLayout(tags, left)!;
          const half = roadWidthM(tags) / 2;
          for (const { rightM, widthM } of lanes) {
            expect(Math.abs(rightM) + widthM / 2).toBeLessThan(half + 1e-6);
            expect(widthM).toBeGreaterThan(1.9);
            for (const row of parking) {
              const room = Math.abs(row.rightM - rightM);
              const across = row.row === "along" ? 1.95 : 4.7;
              expect(room).toBeGreaterThan((across + widthM) / 2 - 1e-6);
            }
          }
        },
      ),
    );
  });
});
