import { describe, expect, it } from "vitest";
import type { OsmFeature } from "osm-h3";

import { tileBounds } from "../fetch-extent.js";
import { cellUnder } from "./cell-order.js";
import { featureMaker, FRAME, HOME } from "./city-world-fixture.js";
import { openSquares, roadsOver } from "./open-squares.js";

/**
 * Which squares are built over all cells, and from which roads.
 *
 * WHY THESE TESTS MATTER. A square left out of this list can bury a path that
 * only the neighbour's data holds. One too many costs time at every arrival:
 * building all squares of a large city takes about as long as a whole cell. A
 * road left out buries the path again.
 */

const own = cellUnder(HOME);
const { x: east, y: north } = FRAME.toEnu({
  lat: tileBounds(own).north,
  lng: tileBounds(own).east,
});
const SQUARE = { highway: "pedestrian", area: "yes" };

describe("openSquares", () => {
  const open = (feature: OsmFeature) => openSquares(own, [feature]).length > 0;

  it("takes a square that a road outside the cell's box can cross", () => {
    const at = (gapM: number) =>
      featureMaker().box(SQUARE, east - 40 - gapM, 0, 40, 40);
    expect(open(at(-10))).toBe(true);
    // Inside, but a wide road just beyond the edge still lies on it.
    expect(open(at(5))).toBe(true);
    expect(open(at(30))).toBe(false);
    expect(open(featureMaker().box(SQUARE, 0, north - 30, 40, 60))).toBe(true);
  });

  it("takes a square mapped as a relation, and one of any path's kind", () => {
    const ring = featureMaker().box({}, east - 20, 0, 40, 40);
    if (ring.type !== "way") throw new Error("a box is a way");
    const relation: OsmFeature = {
      type: "relation",
      id: 9,
      tags: { ...SQUARE, highway: "footway", type: "multipolygon" },
      members: [
        { type: "way", ref: 1, role: "outer", geometry: ring.geometry },
      ],
    };
    expect(open(relation)).toBe(true);
  });

  it("leaves everything that is not a square alone to its cell", () => {
    // WHY: what leaves the cell's build here comes back as a surface only, so
    // a building or a wall mapped on the same outline would be lost.
    const box = (tags: Record<string, string>) =>
      featureMaker().box(tags, east - 20, 0, 40, 40);
    expect(open(box({ highway: "pedestrian" }))).toBe(false);
    expect(open(box({ leisure: "park" }))).toBe(false);
    for (const key of ["building", "building:part", "barrier"]) {
      expect(open(box({ ...SQUARE, [key]: "yes" }))).toBe(false);
    }
    expect(open(featureMaker().node(SQUARE, east, 0))).toBe(false);
  });
});

describe("roadsOver", () => {
  it("takes the roads that reach a square with their width, and no others", () => {
    const make = featureMaker();
    const square = make.box(SQUARE, 0, 0, 40, 40);
    const along = (x: number, tags: Record<string, string>) =>
      make.way(tags, [
        [x, -100],
        [x, 100],
      ]);
    const across = along(20, { highway: "footway" });
    const wide = along(45, { highway: "primary", width: "12" });
    const narrowBeside = along(45, { highway: "footway", width: "2" });
    const far = along(200, { highway: "primary" });
    const tunnel = along(20, { highway: "primary", tunnel: "yes" });
    const all = [square, across, wide, narrowBeside, far, tunnel];
    expect(roadsOver([square], all)).toEqual([across, wide]);
    expect(roadsOver([], all)).toEqual([]);
  });
});
