import { describe, expect, it } from "vitest";

import {
  areaOf,
  FRAME,
  nodeOf,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import {
  forestTileCacheKey,
  inventForestTrees,
  type ForestArea,
  type ForestTileOptions,
} from "./forest-tiles.js";
import { treelessAreas } from "./treeless-areas.js";

const park = rectOf(1, { leisure: "park" }, [200, 150]);
const yard = rectOf(1, { landuse: "cemetery" }, [200, 150]);
const tree = (id: number, x: number) => nodeOf(id, { natural: "tree" }, [x, 0]);

const kinds = (features: readonly OsmFeature[]) => [
  ...treelessAreas(features).values(),
];

const low = FRAME.toLatLng({ x: -300, y: -300 });
const high = FRAME.toLatLng({ x: 300, y: 300 });
const area: ForestArea = {
  box: { south: low.lat, west: low.lng, north: high.lat, east: high.lng },
  owns: () => true,
};
const trees = (
  features: readonly OsmFeature[],
  options: ForestTileOptions,
  owned = area,
) =>
  inventForestTrees(features, owned, options, treelessAreas(features)).map(
    (one) => ({ ...one, ...FRAME.toEnu(one.at) }),
  );

describe("treelessAreas", () => {
  // Why this test matters: a mapped tree always wins. Trees may be invented
  // only where nobody mapped any, and a small green is often a lawn.
  it("names the large parks and cemeteries nobody mapped trees in", () => {
    expect(kinds([park])).toEqual(["park"]);
    expect(kinds([yard])).toEqual(["cemetery"]);
    expect(kinds([rectOf(1, { leisure: "garden" }, [90, 60])])).toEqual([
      "park",
    ]);
    // Three hectares: up to six trees are hardly any.
    const some = Array.from({ length: 6 }, (_, i) => tree(10 + i, i));
    expect(kinds([park, ...some])).toEqual(["park"]);
    expect(kinds([park, ...some, tree(20, 9)])).toEqual([]);
    expect(kinds([park, rectOf(2, { natural: "wood" }, [40, 40])])).toEqual([]);
    expect(kinds([rectOf(1, { leisure: "park" }, [50, 40])])).toEqual([]);
    expect(kinds([rectOf(1, { landuse: "grass" }, [200, 150])])).toEqual([]);
    expect(kinds([tree(1, 0)])).toEqual([]);
  });

  // Why this test matters: a relation can come without the geometry of its
  // members. One such park must not take the answer from all others.
  it("looks past an area without geometry", () => {
    const bare: OsmFeature = {
      type: "relation",
      id: 9,
      tags: { leisure: "park", type: "multipolygon" },
      members: [{ type: "way", ref: 90, role: "outer" }],
    };
    expect(kinds([bare, park])).toEqual(["park"]);
  });
});

describe("inventForestTrees in areas without trees", () => {
  const path = wayOf(2, { highway: "footway" }, [
    [-100, 0],
    [100, 0],
  ]);
  const pitch = rectOf(3, { leisure: "pitch" }, [60, 40]);

  // Why this test matters: about one tree in 400 m2, loosely; on a path, a
  // field or in a pond a tree is an error everyone sees.
  it("scatters a few trees over a park, clear of what is used", () => {
    const all = trees([park, path, pitch], { parkTrees: true });
    const perTreeM2 = (200 * 150 - 60 * 40) / all.length;
    expect(perTreeM2).toBeGreaterThan(300);
    expect(perTreeM2).toBeLessThan(550);
    for (const { x, y } of all) {
      expect(Math.abs(x)).toBeLessThanOrEqual(100);
      expect(Math.abs(y)).toBeLessThanOrEqual(75);
      expect(Math.abs(y)).toBeGreaterThan(1.9);
      expect(Math.abs(x) < 30 && Math.abs(y) < 20).toBe(false);
    }
  });

  // Why this test matters: an island in a lake is a hole of the water, and
  // the park on it has trees like any other.
  it("puts trees on an island in a lake", () => {
    const ring = (halfM: number) =>
      rectOf(0, {}, [2 * halfM, 2 * halfM]).geometry;
    const lake: OsmFeature = {
      type: "relation",
      id: 5,
      tags: { natural: "water", type: "multipolygon" },
      members: [
        { type: "way", ref: 50, role: "outer", geometry: ring(200) },
        { type: "way", ref: 51, role: "inner", geometry: ring(60) },
      ],
    };
    const all = trees([park, lake], { parkTrees: true });
    expect(all.length).toBeGreaterThan(10);
    for (const { x } of all) expect(Math.abs(x)).toBeLessThanOrEqual(60);
  });

  // Why this test matters: nothing of a garage under a park is seen above it,
  // while an open car park keeps trees away.
  it("puts trees over an underground car park, none on an open one", () => {
    const cars = (parking: string) =>
      rectOf(6, { amenity: "parking", parking }, [80, 60]);
    const onIt = (parking: string) =>
      trees([park, cars(parking)], { parkTrees: true }).filter(
        ({ x, y }) => Math.abs(x) < 40 && Math.abs(y) < 30,
      ).length;
    expect(onIt("underground")).toBeGreaterThan(3);
    expect(onIt("surface")).toBe(0);
  });

  // Why this test matters: a garden inside a park asks for the same places.
  // Two trees on one spot flicker and cost twice.
  it("plants no two trees on one spot where areas overlap", () => {
    const garden = rectOf(7, { leisure: "garden" }, [120, 90]);
    const grave = rectOf(8, { amenity: "grave_yard" }, [120, 90]);
    for (const nested of [
      [park, garden],
      [yard, grave],
    ]) {
      const all = trees(nested, { parkTrees: true, cemeteryTrees: true });
      const spots = new Set(all.map(({ at: { lat, lng } }) => `${lat},${lng}`));
      expect(new Set(all.map(({ key }) => key.split("#")[0])).size).toBe(2);
      expect(spots.size).toBe(all.length);
    }
  });

  // Why this test matters: more at the edge, as parks have them.
  it("puts more of them at the edge", () => {
    const all = trees([park], { parkTrees: true });
    const isInside = ({ x, y }: { x: number; y: number }) =>
      Math.abs(x) < 86 && Math.abs(y) < 61;
    const inside = all.filter(isInside).length / (172 * 122);
    const edge =
      all.filter((t) => !isInside(t)).length / (200 * 150 - 172 * 122);
    expect(edge).toBeGreaterThan(1.4 * inside);
  });

  // Why this test matters: both are a guess, so nothing may change where
  // nobody asked for it, and a stored tile without them must not be served to
  // a page that did.
  it("adds none unless asked, and keys the tiles apart", () => {
    expect(trees([park, yard], {})).toEqual([]);
    expect(trees([park], { cemeteryTrees: true })).toEqual([]);
    expect(trees([yard], { parkTrees: true })).toEqual([]);
    const keys = [{}, { parkTrees: true }, { cemeteryTrees: true }].map((o) =>
      forestTileCacheKey("16/34000/22000", o, new Map()),
    );
    expect(new Set(keys).size).toBe(3);
  });

  // Why this test matters: dark, narrow trees belong to a cemetery.
  it("plants a few conifers in a cemetery", () => {
    const all = trees([yard], { cemeteryTrees: true });
    expect(all.length).toBeGreaterThan(20);
    expect(all.length).toBeLessThan(60);
    expect(all.every(({ leaf }) => leaf === "needle")).toBe(true);
  });

  // Why this test matters: a park reaches over several tiles; the same trees
  // have to come from each of them.
  it("plants the same trees whichever tile asks", () => {
    const west = {
      box: { ...area.box, east: FRAME.origin.lng },
      owns: (at: { readonly lng: number }) => at.lng < FRAME.origin.lng,
    };
    const all = trees([park], { parkTrees: true });
    const half = trees([park], { parkTrees: true }, west);
    const keys = (of: typeof all) => of.map(({ key }) => key).sort();
    expect(keys(half)).toEqual(keys(all.filter(({ x }) => x < 0)));
  });

  // Why this test matters: a running track is mapped as a loop, and the paint
  // draws it as a band. The lawn inside it is park like the rest.
  it("puts trees inside the loop of a running track, and none on it", () => {
    const track = areaOf(3, { leisure: "track", sport: "running" }, [
      [-80, -60],
      [80, -60],
      [80, 60],
      [-80, 60],
    ]);
    const all = trees([park, track], { parkTrees: true });
    const inside = all.filter(
      ({ x, y }) => Math.abs(x) < 70 && Math.abs(y) < 50,
    );
    expect(inside.length).toBeGreaterThan(5);
    const onTrack = all.filter(
      ({ x, y }) =>
        Math.abs(Math.max(Math.abs(x) - 80, Math.abs(y) - 60)) < 2.8,
    );
    expect(onTrack).toEqual([]);
  });
});
