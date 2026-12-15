import { enuFrameAt } from "osm-h3";
import { describe, expect, it } from "vitest";

import { cityPart, FIXTURE_ORIGIN } from "./city-part-fixture.js";
import {
  applyCityUpdate,
  drawnKeys,
  EMPTY_CITY,
  fallbackBuildingsOf,
  partShift,
  placedCity,
  type HeldCity,
} from "./held-city.js";
import type { CityPart } from "./worker/protocol.js";

const part = (cell: string, buildKey = "1", over: Partial<CityPart> = {}) =>
  cityPart({ cell, buildKey, ...over });
const names = (city: HeldCity) =>
  city.parts.map((one) => `${one.cell}${one.buildKey}`);

/** A city of `cells`, every one built. */
function cityOf(...cells: string[]): HeldCity {
  return cells.reduce(
    (city, cell, i) =>
      applyCityUpdate(city, {
        part: part(cell),
        cells,
        owed: cells.length - 1 - i,
      }),
    EMPTY_CITY,
  );
}

describe("applyCityUpdate", () => {
  // WHY: a tap or an arriving cell must not touch what is already drawn; a
  // copied part would be uploaded to the GPU again.
  it("replaces the part of the same cell and keeps the others as they are", () => {
    const before = cityOf("a", "b");
    const after = applyCityUpdate(before, {
      part: part("b", "2"),
      cells: ["a", "b"],
      owed: 0,
    });
    expect(names(after)).toEqual(["a1", "b2"]);
    expect(after.parts[0]).toBe(before.parts[0]);
  });

  // WHY: after a move the cells that left still fill the view until the new
  // ones stand; dropped at once they leave a hole for seconds.
  it("keeps the part of a cell that left until nothing is owed", () => {
    const moved = { cells: ["b", "c"], owed: 1 };
    const between = applyCityUpdate(cityOf("a", "b"), moved);
    expect(names(between)).toEqual(["b1", "a1"]);
    const done = applyCityUpdate(between, {
      part: part("c"),
      cells: ["b", "c"],
      owed: 0,
    });
    expect(names(done)).toEqual(["b1", "c1"]);
  });

  // WHY: a cell whose build failed is left out of the cells, so without this
  // the failure would also take away the older build that still stands.
  it("keeps what was drawn of a cell whose new build failed", () => {
    const after = applyCityUpdate(cityOf("a", "b"), {
      cells: ["a"],
      owed: 0,
      failed: {
        cell: "b",
        message: "no",
        failedBuild: {
          colourScheme: "today",
          inventedRoofs: true,
          markings: true,
        },
      },
    });
    expect(names(after)).toEqual(["a1", "b1"]);
  });

  it("keeps the ground paint unless a new one came", () => {
    const painted = applyCityUpdate(EMPTY_CITY, {
      cells: [],
      owed: 0,
      ground: { key: "g" },
    });
    expect(applyCityUpdate(painted, { cells: [], owed: 0 }).ground?.key).toBe(
      "g",
    );
  });
});

describe("drawnKeys", () => {
  // WHY: the worker builds what these keys lack. A cell that left but is
  // still drawn must be named: coming back to it must not build it again.
  it("names every drawn part, a left cell's too, and the paint", () => {
    const city = applyCityUpdate(cityOf("a", "b"), {
      cells: ["b"],
      owed: 1,
      ground: { key: "g" },
    });
    expect(drawnKeys(city)).toEqual({ parts: { a: "1", b: "1" }, ground: "g" });
    expect(drawnKeys(EMPTY_CITY)).toEqual({ parts: {} });
  });
});

describe("partShift", () => {
  const at = (referenceHeightM?: number, frameOrigin = FIXTURE_ORIGIN) => ({
    frameOrigin,
    ...(referenceHeightM === undefined ? {} : { referenceHeightM }),
  });

  // WHY: heights are sent relative to their grid's reference. Two parts on
  // two references must meet at one absolute height.
  it("keeps a point at its absolute height when the reference moves", () => {
    const absolute = 57;
    const built = absolute - 50;
    expect(partShift(at(50), at(60))).toEqual({ x: 0, y: 0, up: -10 });
    expect(60 + built + partShift(at(50), at(60)).up).toBe(absolute);
  });

  // WHY: without terrain data a side stands on zero, not on a height; a step
  // taken from a missing number would lift the city by its altitude.
  it("moves nothing up when either side has no terrain data", () => {
    expect(partShift(at(), at(60)).up).toBe(0);
    expect(partShift(at(50), at()).up).toBe(0);
  });

  // WHY: a walk past the anchor's limit moves the frame; what stands around
  // the user must be in place exactly there.
  it("puts a place at the new origin where the old frame had it", () => {
    const next = { lat: FIXTURE_ORIGIN.lat + 0.05, lng: FIXTURE_ORIGIN.lng };
    const user = enuFrameAt(FIXTURE_ORIGIN).toEnu(next);
    const shift = partShift(at(50), at(50, next));
    expect(user.x + shift.x).toBeCloseTo(0, 9);
    expect(user.y + shift.y).toBeCloseTo(0, 9);
    expect(Math.abs(shift.y)).toBeGreaterThan(5000);
  });

  it("is exactly zero for a part built here and now", () => {
    expect(partShift(at(50), at(50))).toEqual({ x: 0, y: 0, up: 0 });
  });
});

describe("placedCity", () => {
  // WHY: the status line counts the city the user is in; a left cell's
  // buildings would be counted on top of it while it waits to be replaced.
  it("marks the part of a left cell as not held, and counts without it", () => {
    const two = applyCityUpdate(
      applyCityUpdate(EMPTY_CITY, {
        part: part("a", "1", { fallbackBuildings: 2 }),
        cells: ["a"],
        owed: 0,
      }),
      { part: part("b", "1", { fallbackBuildings: 3 }), cells: ["b"], owed: 1 },
    );
    const placed = placedCity(two, { frameOrigin: FIXTURE_ORIGIN });
    expect(placed.parts.map((p) => [p.part.cell, p.held])).toEqual([
      ["b", true],
      ["a", false],
    ]);
    expect(placed.slabs).toBeUndefined();
    expect(fallbackBuildingsOf(two)).toBe(3);
  });
});
