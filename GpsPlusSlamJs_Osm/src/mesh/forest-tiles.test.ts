import { cellToBoundary, latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { nominalFrameAt, enuFrameAt, type EnuFrame } from "./enu.js";
import {
  DEFAULT_FOREST_TILE_OPTIONS,
  FOREST_EXCLUSION_REACH_M,
  buildForestTile,
  forestTileBounds,
  forestTileCacheKey,
  forestTileCentre,
  forestTileFetchCells,
  forestTileKey,
  forestTileOutsideWindow,
  forestTileTransform,
  forestTilesAround,
  forestTreeLatLng,
  reheightForestTile,
  type ForestTile,
  type ForestTileInput,
  type ForestTileOptions,
  ORCHARD_HEIGHT_M,
} from "./forest-tiles.js";
import { FOREST_TREE_WORDS, decodeForestTree } from "./forest-tile-pack.js";

/**
 * WHY THESE TESTS MATTER. Forest tiles replace the window-wide woods with
 * trees generated per map tile in a worker, cached, and drawn without
 * matrices. Each rule here guards a way that goes wrong on screen: a tree on
 * a road or in a house, a tile that differs from its neighbour at the seam, a
 * tile built before the data around it arrived (and cached that way), an
 * orchard that loses its rows, a form or size outside the chosen ranges,
 * or a key or option that silently produces garbage.
 */
const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };
const KEY = forestTileKey(BASE.lat, BASE.lng);
const CENTRE = forestTileCentre(KEY);
const tileFrame = enuFrameAt(CENTRE);
const at = (x: number, y: number): LatLng => tileFrame.toLatLng({ x, y });
const square = (x0: number, y0: number, x1: number, y1: number): LatLng[] => [
  at(x0, y0),
  at(x1, y0),
  at(x1, y1),
  at(x0, y1),
  at(x0, y0),
];
const ALL_LOADED = { has: () => true };

let nextId = 1;
const way = (tags: Record<string, string>, geometry: LatLng[]): OsmFeature => ({
  type: "way",
  id: nextId++,
  tags,
  geometry,
});
const wood = (ring: LatLng[], tags: Record<string, string> = {}) =>
  way({ landuse: "forest", ...tags }, ring);

const input = (
  features: OsmFeature[],
  extra: Partial<ForestTileInput> = {},
): ForestTileInput => ({
  features,
  heightAt: () => 0,
  loadedCells: ALL_LOADED,
  ...extra,
});

function tileOf(
  features: OsmFeature[],
  options: ForestTileOptions = {},
  key = KEY,
  extra: Partial<ForestTileInput> = {},
): ForestTile {
  const result = buildForestTile(key, input(features, extra), options);
  if (result.status !== "ok") throw new Error(`tile ${key}: ${result.status}`);
  return result.tile;
}

/** Every tree of a tile, decoded, with its position in `frame` metres. */
function treesOf(tile: ForestTile, frame: EnuFrame = tileFrame) {
  const n = tile.words.length / FOREST_TREE_WORDS;
  return Array.from({ length: n }, (_, k) => {
    const fields = decodeForestTree(tile.words, k);
    const latLng = forestTreeLatLng(tile, k);
    return { ...fields, latLng, p: frame.toEnu(latLng) };
  });
}

// The tile's own half width in its frame, metres (a zoom-16 tile at 50 deg N
// is about 393 m across).
const bounds = forestTileBounds(KEY);
const HALF_X = tileFrame.toEnu({ lat: CENTRE.lat, lng: bounds.east }).x;

describe("forest tile keys", () => {
  it("names zoom-16 Web Mercator tiles", () => {
    expect(forestTileKey(0.0001, 0.0001)).toBe("16/32768/32767");
    expect(forestTileKey(-0.0001, -0.0001)).toBe("16/32767/32768");
    expect(KEY).toMatch(/^16\/\d+\/\d+$/);
    // A tile at 50 deg N is about 393 m across.
    expect(2 * HALF_X).toBeGreaterThan(385);
    expect(2 * HALF_X).toBeLessThan(400);
  });

  it("gives every point of a tile's box that tile, and its centre", () => {
    const b = forestTileBounds(KEY);
    expect(forestTileKey(CENTRE.lat, CENTRE.lng)).toBe(KEY);
    // Half-open: the west and north edges belong to the tile.
    expect(forestTileKey(b.north - 1e-9, b.west)).toBe(KEY);
    expect(forestTileKey(b.south + 1e-9, b.east - 1e-9)).toBe(KEY);
    expect(forestTileKey(CENTRE.lat, b.east + 1e-9)).not.toBe(KEY);
  });

  it("wraps longitude 180 onto the first column", () => {
    expect(forestTileKey(10, 180)).toBe(forestTileKey(10, -180));
  });

  it("refuses positions outside Web Mercator and malformed keys", () => {
    for (const [lat, lng] of [
      [85.06, 0],
      [-85.06, 0],
      [Number.NaN, 0],
      [0, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(() => forestTileKey(lat, lng)).toThrow(RangeError);
    }
    for (const key of [
      "15/1/1",
      "16/-1/0",
      "16/65536/0",
      "16/0/65536",
      "16/1.5/2",
      "16/01/2",
      "16/1/02",
      "016/1/2",
      "abc",
      "",
    ]) {
      expect(() => forestTileBounds(key), key).toThrow(RangeError);
      expect(() => buildForestTile(key, input([]))).toThrow(RangeError);
    }
  });
});

describe("forestTilesAround", () => {
  it("lists every tile within the radius, nearest first", () => {
    const radius = 900;
    const keys = forestTilesAround(BASE, radius);
    expect(keys[0]).toBe(KEY);
    const frame = enuFrameAt(BASE);
    const distance = (key: string) => {
      const b = forestTileBounds(key);
      const lat = Math.min(Math.max(BASE.lat, b.south), b.north);
      const lng = Math.min(Math.max(BASE.lng, b.west), b.east);
      const p = frame.toEnu({ lat, lng });
      return Math.hypot(p.x, p.y);
    };
    const ds = keys.map(distance);
    expect([...ds].sort((a, b) => a - b)).toEqual(ds);
    expect(Math.max(...ds)).toBeLessThanOrEqual(radius);
    // Every tile of a wide neighbourhood within the radius is listed.
    const [, x0, y0] = KEY.split("/").map(Number) as [number, number, number];
    const expected = new Set<string>();
    for (let dx = -6; dx <= 6; dx++) {
      for (let dy = -6; dy <= 6; dy++) {
        const key = `16/${x0 + dx}/${y0 + dy}`;
        if (distance(key) <= radius) expected.add(key);
      }
    }
    expect(new Set(keys)).toEqual(expected);
  });

  it("wraps columns at the antimeridian and measures across it", () => {
    // Why: a walk near 180 deg needs the tiles across the line; without the
    // column wrap their keys fall off the grid, and without the turn shift
    // their boxes measure a whole turn away and are left out.
    for (const [lng, across] of [
      [179.9995, 0],
      [-179.9995, 65535],
    ] as const) {
      const centre = { lat: 10, lng };
      const keys = forestTilesAround(centre, 300);
      const y = forestTileKey(10, lng).split("/")[2];
      expect(keys).toContain(`16/${across}/${y}`);
      for (const key of keys) expect(() => forestTileBounds(key)).not.toThrow();
    }
  });

  it("gives the own tile alone for a radius of zero", () => {
    expect(forestTilesAround(BASE, 0)).toEqual([KEY]);
  });

  it("refuses a bad centre or radius", () => {
    expect(() => forestTilesAround(BASE, -1)).toThrow(RangeError);
    expect(() => forestTilesAround(BASE, Number.NaN)).toThrow(RangeError);
    expect(() => forestTilesAround(BASE, 1e6)).toThrow(RangeError);
    expect(() => forestTilesAround({ lat: Number.NaN, lng: 0 }, 100)).toThrow(
      RangeError,
    );
  });
});

describe("forestTileFetchCells", () => {
  /** Points on a grid over the tile's box grown by `growM`. */
  function sampleGrown(key: string, growM: number, steps = 40): LatLng[] {
    const b = forestTileBounds(key);
    const frame = enuFrameAt(forestTileCentre(key));
    const sw = frame.toEnu({ lat: b.south, lng: b.west });
    const ne = frame.toEnu({ lat: b.north, lng: b.east });
    const out: LatLng[] = [];
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        out.push(
          frame.toLatLng({
            x: sw.x - growM + ((ne.x - sw.x + 2 * growM) * i) / steps,
            y: sw.y - growM + ((ne.y - sw.y + 2 * growM) * j) / steps,
          }),
        );
      }
    }
    return out;
  }

  it("lists every res-7 cell that overlaps the tile grown by the reach", () => {
    for (const key of forestTilesAround(BASE, 3000).slice(0, 40)) {
      const cells = forestTileFetchCells(key);
      expect([...cells].sort()).toEqual(cells);
      expect(new Set(cells).size).toBe(cells.length);
      for (const p of sampleGrown(key, FOREST_EXCLUSION_REACH_M)) {
        expect(cells).toContain(latLngToCell(p.lat, p.lng, 7));
      }
    }
  });

  it("includes a cell that only the exclusion margin reaches", () => {
    // Search the neighbourhood for a tile whose grown margin touches a cell
    // the tile itself does not: such a cell must still be listed.
    let found: { key: string; cell: string } | undefined;
    for (const key of forestTilesAround(BASE, 6000)) {
      const inside = new Set(
        sampleGrown(key, 0, 60).map((p) => latLngToCell(p.lat, p.lng, 7)),
      );
      const margin = sampleGrown(key, FOREST_EXCLUSION_REACH_M, 60)
        .map((p) => latLngToCell(p.lat, p.lng, 7))
        .find((c) => !inside.has(c));
      if (margin !== undefined) {
        found = { key, cell: margin };
        break;
      }
    }
    expect(found).toBeDefined();
    expect(forestTileFetchCells(found!.key)).toContain(found!.cell);
  });

  it("covers tiles whose grown box crosses the antimeridian", () => {
    // Why: the westmost and eastmost tiles grow past +-180 deg; H3 returned no
    // cell for such a box, so the tile waited for nothing and its cache key
    // named no generation, and a later cell load never rebuilt it.
    for (const key of ["16/0/21000", "16/65535/21000"]) {
      const centre = forestTileCentre(key);
      expect(forestTileFetchCells(key)).toContain(
        latLngToCell(centre.lat, centre.lng, 7),
      );
    }
  });
});

describe("forestTileTransform", () => {
  it("is the identity in the tile's own frame", () => {
    const t = forestTileTransform(KEY, tileFrame);
    expect(t.offsetX).toBeCloseTo(0, 9);
    expect(t.offsetY).toBeCloseTo(0, 9);
    expect(t.xScale).toBeCloseTo(1, 12);
  });

  it("places a tile across the antimeridian a few hundred metres away, not a turn", () => {
    // Why: a frame just east of 180 deg sees the first column's tiles next
    // to it; measured without the turn shift they would sit 39,000 km west.
    const t = forestTileTransform(
      forestTileKey(10, -179.9995),
      enuFrameAt({ lat: 10, lng: 179.9995 }),
    );
    expect(Math.abs(t.offsetX)).toBeLessThan(500);
  });

  it("needs its x scale: without it a frame 5 km north is off by over 10 cm", () => {
    const tile = tileOf([wood(square(-300, -300, 300, 300))]);
    const frame = enuFrameAt(enuFrameAt(CENTRE).toLatLng({ x: 0, y: 5000 }));
    const t = forestTileTransform(KEY, frame);
    let worstScaled = 0;
    let worstUnscaled = 0;
    for (const tree of treesOf(tile, frame)) {
      const scaledX = tree.x * t.xScale + t.offsetX;
      const unscaledX = tree.x + t.offsetX;
      const y = tree.y * t.yScale + t.offsetY;
      worstScaled = Math.max(
        worstScaled,
        Math.hypot(scaledX - tree.p.x, y - tree.p.y),
      );
      worstUnscaled = Math.max(worstUnscaled, Math.abs(unscaledX - tree.p.x));
    }
    expect(worstScaled).toBeLessThan(1e-6);
    expect(worstUnscaled).toBeGreaterThan(0.1);
  });
});

describe("woods", () => {
  it("fills a wood at the default 60 trees per hectare, inside its ring", () => {
    const tile = tileOf([wood(square(-150, -150, 150, 150))]);
    const trees = treesOf(tile);
    // 9 ha at 60/ha is 540, give or take the edge cells.
    expect(trees.length).toBeGreaterThan(500);
    expect(trees.length).toBeLessThan(580);
    expect(tile.counts).toEqual({
      wood: trees.length,
      orchard: 0,
      row: 0,
      clamped: 0,
    });
    for (const t of trees) {
      expect(t.source).toBe("wood");
      expect(Math.abs(t.p.x)).toBeLessThanOrEqual(150);
      expect(Math.abs(t.p.y)).toBeLessThanOrEqual(150);
    }
    expect(DEFAULT_FOREST_TILE_OPTIONS.woodDensityPerHa).toBe(60);
  });

  it("respects a hole", () => {
    const relation: OsmFeature = {
      type: "relation",
      id: nextId++,
      tags: { type: "multipolygon", natural: "wood" },
      members: [
        {
          type: "way",
          ref: 1,
          role: "outer",
          geometry: square(-150, -150, 150, 150),
        },
        {
          type: "way",
          ref: 2,
          role: "inner",
          geometry: square(-50, -50, 50, 50),
        },
      ],
    };
    const trees = treesOf(tileOf([relation]));
    expect(trees.length).toBeGreaterThan(400);
    expect(
      trees.some((t) => Math.abs(t.p.x) < 49 && Math.abs(t.p.y) < 49),
    ).toBe(false);
  });

  it("keeps out of building rings given as features", () => {
    const house = way({ building: "yes" }, square(-40, -40, 40, 40));
    const free = treesOf(tileOf([wood(square(-150, -150, 150, 150))]));
    const trees = treesOf(tileOf([wood(square(-150, -150, 150, 150)), house]));
    const inHouse = (p: { x: number; y: number }) =>
      Math.abs(p.x) < 40 && Math.abs(p.y) < 40;
    expect(free.some((t) => inHouse(t.p))).toBe(true);
    expect(trees.some((t) => inHouse(t.p))).toBe(false);
  });

  it("keeps out of every outer ring of a multipolygon building", () => {
    // Why: a multipolygon building has one outer ring per polygon, and an
    // exclusion that took only the first would grow trees inside every other
    // part of it. Two halls in the wood, one relation.
    const halls = [square(-100, -40, -20, 40), square(20, -40, 100, 40)];
    const twoHalls: OsmFeature = {
      type: "relation",
      id: nextId++,
      tags: { type: "multipolygon", building: "yes" },
      members: halls.map((geometry, i) => ({
        type: "way" as const,
        ref: 100 + i,
        role: "outer",
        geometry,
      })),
    };
    const forest = wood(square(-150, -150, 150, 150));
    const free = treesOf(tileOf([forest]));
    const trees = treesOf(tileOf([forest, twoHalls]));
    for (const x0 of [-100, 20]) {
      const inHall = (p: { x: number; y: number }) =>
        p.x > x0 && p.x < x0 + 80 && Math.abs(p.y) < 40;
      expect(free.some((t) => inHall(t.p))).toBe(true);
      expect(trees.some((t) => inHall(t.p))).toBe(false);
    }
  });

  it("keeps out of standalone building parts and ignores underground buildings", () => {
    // Why: the window builder excludes trees with its built volumes, which
    // include building:part outlines and leave out buildings below ground; a
    // tile that disagreed would grow trees through a part or leave a hole in
    // the wood over an underground garage.
    const inBox = (p: { x: number; y: number }) =>
      Math.abs(p.x) < 40 && Math.abs(p.y) < 40;
    const forest = wood(square(-150, -150, 150, 150));
    const part = way({ "building:part": "yes" }, square(-40, -40, 40, 40));
    const garage = way(
      { building: "yes", layer: "-1" },
      square(-40, -40, 40, 40),
    );
    expect(treesOf(tileOf([forest, part])).some((t) => inBox(t.p))).toBe(false);
    expect(treesOf(tileOf([forest, garage])).some((t) => inBox(t.p))).toBe(
      true,
    );
  });

  it("keeps out of a tall structure the city extrudes, not one it does not", () => {
    // Why: a mast with a height is a solid in the city, and a tile that
    // planted in its footprint would grow trees through it; without a height
    // the city draws nothing there, so the wood stays.
    const inBox = (p: { x: number; y: number }) =>
      Math.abs(p.x) < 40 && Math.abs(p.y) < 40;
    const forest = wood(square(-150, -150, 150, 150));
    const mast = (tags: Record<string, string>) =>
      way({ man_made: "mast", ...tags }, square(-40, -40, 40, 40));
    const tall = treesOf(tileOf([forest, mast({ height: "80" })]));
    const flat = treesOf(tileOf([forest, mast({})]));
    expect(tall.some((t) => inBox(t.p))).toBe(false);
    expect(flat.some((t) => inBox(t.p))).toBe(true);
  });

  it("keeps a road's half width plus the margin clear, at margins 0, 1 and 2 m", () => {
    const road = way({ highway: "residential", width: "6" }, [
      at(-200, 20),
      at(200, 20),
    ]);
    for (const roadMarginM of [0, 1, 2]) {
      const trees = treesOf(
        tileOf([wood(square(-150, -150, 150, 150)), road], { roadMarginM }),
      );
      const nearest = Math.min(...trees.map((t) => Math.abs(t.p.y - 20)));
      // Quantisation moves a tree by at most half a centimetre.
      expect(nearest).toBeGreaterThanOrEqual(3 + roadMarginM - 0.006);
      expect(nearest).toBeLessThan(3 + roadMarginM + 13);
    }
  });

  it("caps a road's clearance at the exclusion reach, so a wide road 25 m outside leaves the edge planted", () => {
    // Why: readiness waits only for the fetch cells within the reach; a
    // clearance past it would let a road in a cell the tile did not wait for
    // change its trees, and a cached tile would differ from a fresh one.
    const road = way({ highway: "primary", width: "60" }, [
      at(HALF_X + 25, -300),
      at(HALF_X + 25, 300),
    ]);
    const trees = treesOf(
      tileOf([wood(square(-150, -150, HALF_X + 60, 150)), road]),
    );
    expect(trees.some((t) => t.p.x > HALF_X - 5)).toBe(true);
  });

  it("clears exactly the exclusion reach around a wide road through the tile", () => {
    // Why: the cap is the same number readiness uses; a 60 m road would
    // otherwise clear 31 m (half its width plus the margin).
    const road = way({ highway: "primary", width: "60" }, [
      at(-300, 0),
      at(300, 0),
    ]);
    const trees = treesOf(
      tileOf([wood(square(-150, -150, 150, 150)), road], {
        woodDensityPerHa: 2000,
      }),
    );
    const nearest = Math.min(...trees.map((t) => Math.abs(t.p.y)));
    // Quantisation moves a tree by at most half a centimetre; the grid step
    // at 2,000 per hectare is about 2.2 m.
    expect(nearest).toBeGreaterThanOrEqual(FOREST_EXCLUSION_REACH_M - 0.006);
    expect(nearest).toBeLessThan(FOREST_EXCLUSION_REACH_M + 2.5);
  });

  it("plants an overlapped cell once, as the wood whose key sorts first, in any input order", () => {
    // Why: two woods often overlap in the data; planting both doubles the
    // trees there, and taking the first in input order makes a tile's bytes
    // depend on the order its features arrived in.
    const byId = (id: number, leaf: string, ring: LatLng[]): OsmFeature => ({
      type: "way",
      id,
      tags: { landuse: "forest", leaf_type: leaf },
      geometry: ring,
    });
    const first = byId(100, "needleleaved", square(-150, -150, 50, 150));
    const second = byId(200, "broadleaved", square(-50, -150, 150, 150));
    const overlap = (t: { p: { x: number; y: number } }) =>
      Math.abs(t.p.x) < 45 && Math.abs(t.p.y) < 145;
    const both = tileOf([second, first]);
    expect(both.words).toEqual(tileOf([first, second]).words);
    const inBoth = treesOf(both).filter(overlap);
    const alone = treesOf(tileOf([first])).filter(overlap);
    expect(inBoth.length).toBeGreaterThan(50);
    expect(inBoth.every((t) => t.leaf === "needle")).toBe(true);
    expect(inBoth.map((t) => t.latLng)).toEqual(alone.map((t) => t.latLng));
  });

  it("gives a mixed wood about half conifers, an untyped one about a quarter", () => {
    const share = (tags: Record<string, string>) => {
      const tile = tileOf([wood(square(-190, -190, 190, 190), tags)]);
      return tile.needleCount / (tile.needleCount + tile.broadleafCount);
    };
    expect(share({ leaf_type: "mixed" })).toBeGreaterThan(0.43);
    expect(share({ leaf_type: "mixed" })).toBeLessThan(0.57);
    expect(share({})).toBeGreaterThan(0.19);
    expect(share({})).toBeLessThan(0.31);
    expect(share({ leaf_type: "needleleaved" })).toBe(1);
    expect(share({ leaf_type: "broadleaved" })).toBe(0);
  });

  it("sizes trees as chosen: conifers 4.5-7 m wide and 13-22 m tall", () => {
    const trees = treesOf(
      tileOf([wood(square(-150, -150, 150, 150), { leaf_type: "mixed" })]),
    );
    const q = 0.05;
    const needles = trees.filter((t) => t.leaf === "needle");
    const broad = trees.filter((t) => t.leaf === "broad");
    expect(needles.length).toBeGreaterThan(100);
    expect(broad.length).toBeGreaterThan(100);
    for (const t of needles) {
      expect(t.widthM).toBeGreaterThanOrEqual(4.5 - q);
      expect(t.widthM).toBeLessThanOrEqual(7 + q);
      expect(t.heightM).toBeGreaterThanOrEqual(13 - q);
      expect(t.heightM).toBeLessThanOrEqual(22 + q);
    }
    // Broadleaf crowns 6.5-10.5 m across, 0.85-1.2 times that tall.
    for (const t of broad) {
      expect(t.widthM).toBeGreaterThanOrEqual(6.5 - q);
      expect(t.widthM).toBeLessThanOrEqual(10.5 + q);
      expect(t.heightM / t.widthM).toBeGreaterThanOrEqual(0.85 - 0.02);
      expect(t.heightM / t.widthM).toBeLessThanOrEqual(1.2 + 0.02);
    }
    // The ranges are used, not one value.
    const widths = trees
      .filter((t) => t.leaf === "needle")
      .map((t) => t.widthM);
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(2);
  });

  it("draws broadleaf first, then conifers, each run in rank order", () => {
    const tile = tileOf([
      wood(square(-150, -150, 150, 150), { leaf_type: "mixed" }),
    ]);
    const trees = treesOf(tile);
    const broad = trees.slice(0, tile.broadleafCount);
    const needle = trees.slice(tile.broadleafCount);
    expect(needle.length).toBe(tile.needleCount);
    expect(broad.every((t) => t.leaf === "broad")).toBe(true);
    expect(needle.every((t) => t.leaf === "needle")).toBe(true);
    for (const run of [broad, needle]) {
      const ranks = run.map((t) => t.rank);
      expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    }
  });

  it("thins evenly: a quarter share of each run leaves no quarter of a large wood empty", () => {
    const tile = tileOf([
      wood(square(-190, -190, 190, 190), { leaf_type: "mixed" }),
    ]);
    const trees = treesOf(tile);
    const kept = [
      ...trees.slice(0, Math.ceil(tile.broadleafCount * 0.25)),
      ...trees.slice(
        tile.broadleafCount,
        tile.broadleafCount + Math.ceil(tile.needleCount * 0.25),
      ),
    ];
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const inQuarter = kept.filter(
        (t) => Math.sign(t.p.x) === sx && Math.sign(t.p.y) === sy,
      );
      expect(inQuarter.length).toBeGreaterThan(kept.length / 8);
    }
  });

  it("plants a wood once even when the input repeats it", () => {
    const w = wood(square(-100, -100, 100, 100));
    expect(tileOf([w, w]).words).toEqual(tileOf([w]).words);
  });

  // WHY: neighbouring fetch cells can deliver one wood in two versions (an
  // edit landed between the two fetches). The tile must not depend on which
  // copy arrived first, or two workers cache different bytes under one key.
  it("keeps the newest version of a repeated wood, in either order", () => {
    const old: OsmFeature = {
      ...wood(square(-100, -100, 100, 100)),
      version: 3,
    };
    const edited: OsmFeature = {
      ...old,
      version: 4,
      tags: { landuse: "forest", leaf_type: "needleleaved" },
    };
    const newest = tileOf([edited]).words;
    expect(tileOf([old, edited]).words).toEqual(newest);
    expect(tileOf([edited, old]).words).toEqual(newest);
    expect(newest).not.toEqual(tileOf([old]).words);
  });

  // WHY: Overpass sends no version without `out meta`, so the usual tie
  // must still be broken by content, not by arrival order.
  it("breaks a version tie by content, in either order", () => {
    const a = wood(square(-100, -100, 100, 100));
    const b: OsmFeature = {
      ...a,
      tags: { landuse: "forest", leaf_type: "needleleaved" },
    };
    expect(tileOf([a, b]).words).toEqual(tileOf([b, a]).words);
  });

  it("scales with the wood density option", () => {
    const counts = [30, 60, 120].map(
      (woodDensityPerHa) =>
        treesOf(
          tileOf([wood(square(-150, -150, 150, 150))], { woodDensityPerHa }),
        ).length / 9,
    );
    expect(counts[0]! / 30).toBeCloseTo(1, 1);
    expect(counts[1]! / 60).toBeCloseTo(1, 1);
    expect(counts[2]! / 120).toBeCloseTo(1, 1);
  });
});

describe("orchards", () => {
  it("plants a 6 m grid along the longest edge of a rotated orchard", () => {
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const r = (u: number, v: number) => at(u * c - v * s, u * s + v * c);
    const ring = [r(0, 0), r(60, 0), r(60, 30), r(0, 30), r(0, 0)];
    const trees = treesOf(tileOf([way({ landuse: "orchard" }, ring)]));
    expect(trees).toHaveLength(10 * 5);
    for (const t of trees) {
      expect(t.source).toBe("orchard");
      expect(t.leaf).toBe("broad");
      expect(t.heightM).toBeGreaterThanOrEqual(ORCHARD_HEIGHT_M * 0.75 - 0.05);
      expect(t.heightM).toBeLessThanOrEqual(ORCHARD_HEIGHT_M * 1.25 + 0.05);
      const u = t.p.x * c + t.p.y * s;
      const v = -t.p.x * s + t.p.y * c;
      expect(Math.abs(((u / 6) % 1) - 0.5)).toBeLessThan(0.09);
      expect(Math.abs(((v / 6) % 1) - 0.5)).toBeLessThan(0.09);
    }
  });

  it("keeps its own spacing whatever the wood density", () => {
    const orchard = way({ landuse: "orchard" }, square(0, 0, 60, 30));
    for (const woodDensityPerHa of [30, 120]) {
      expect(treesOf(tileOf([orchard], { woodDensityPerHa }))).toHaveLength(50);
    }
    expect(treesOf(tileOf([orchard], { orchardSpacingM: 10 }))).toHaveLength(
      18,
    );
  });
});

describe("tree rows", () => {
  const row = (positions: LatLng[]) => way({ natural: "tree_row" }, positions);

  it("plants every 8 m, starting half a step in, at nine tenths of a wood tree's size", () => {
    // In the frame a row is laid out in, whose fixed metre is 0.2 % off here.
    const trees = treesOf(
      tileOf([row([at(0, 0), at(80, 0)])]),
      nominalFrameAt(CENTRE),
    );
    expect(
      trees.map((t) => Math.round(t.p.x * 100) / 100).sort((a, b) => a - b),
    ).toEqual([4, 12, 20, 28, 36, 44, 52, 60, 68, 76]);
    for (const t of trees) {
      expect(t.source).toBe("row");
      expect(t.leaf).toBe("broad");
      expect(t.widthM).toBeGreaterThanOrEqual(6.5 * 0.9 - 0.05);
      expect(t.widthM).toBeLessThanOrEqual(10.5 * 0.9 + 0.05);
    }
    expect(
      treesOf(tileOf([row([at(0, 0), at(80, 0)])], { rowSpacingM: 10 })),
    ).toHaveLength(8);
  });

  it("drops a row tree within 4 m of a mapped tree, and only that one", () => {
    const mapped: OsmFeature = {
      type: "node",
      id: nextId++,
      tags: { natural: "tree" },
      position: at(21, 0),
    };
    const trees = treesOf(tileOf([row([at(0, 0), at(80, 0)]), mapped]));
    expect(trees.map((t) => Math.round(t.p.x)).sort((a, b) => a - b)).toEqual([
      4, 12, 28, 36, 44, 52, 60, 68, 76,
    ]);
  });
});

describe("heights", () => {
  it("samples the ground under each tree, and re-heighting changes only that", () => {
    const heightAt = (lat: number, lng: number) => (lat - 50) * 1e5 + lng;
    const tile = tileOf([wood(square(-100, -100, 100, 100))], {}, KEY, {
      heightAt,
    });
    const trees = treesOf(tile);
    for (const t of trees) {
      expect(t.groundM).toBe(Math.fround(heightAt(t.latLng.lat, t.latLng.lng)));
    }
    const flat = reheightForestTile(tile, () => 7.25);
    expect(flat).not.toBe(tile);
    expect(flat.words).not.toBe(tile.words);
    for (let k = 0; k < flat.words.length; k++) {
      if (k % FOREST_TREE_WORDS === 1) continue;
      expect(flat.words[k]).toBe(tile.words[k]);
    }
    expect(treesOf(flat).every((t) => t.groundM === 7.25)).toBe(true);
    expect({ ...flat, words: undefined }).toEqual({
      ...tile,
      words: undefined,
    });
    // The original is untouched (the worker keeps it in its cache).
    expect(treesOf(tile)[0]!.groundM).toBe(trees[0]!.groundM);
  });

  it("refuses a sampler that is not a function or returns a non-finite height", () => {
    const features = [wood(square(-50, -50, 50, 50))];
    expect(() =>
      buildForestTile(KEY, input(features, { heightAt: undefined as never })),
    ).toThrow(RangeError);
    expect(() =>
      buildForestTile(KEY, input(features, { heightAt: () => Number.NaN })),
    ).toThrow(RangeError);
    const tile = tileOf(features);
    expect(() => reheightForestTile(tile, () => Number.NaN)).toThrow(
      RangeError,
    );
  });
});

describe("empty and polar tiles", () => {
  it("builds an empty tile with nothing to plant", () => {
    const tile = tileOf([way({ building: "yes" }, square(0, 0, 10, 10))]);
    expect(tile.words.length).toBe(0);
    expect(tile.broadleafCount + tile.needleCount).toBe(0);
    expect(tile.key).toBe(KEY);
    expect(tile.centre).toEqual(CENTRE);
  });

  it("draws no forest above 85 deg N, even with no data loaded", () => {
    const polar = "16/100/0";
    expect(forestTileBounds(polar).south).toBeGreaterThan(85);
    const result = buildForestTile(polar, {
      features: [wood(square(-100, -100, 100, 100))],
      heightAt: () => 0,
      loadedCells: { has: () => false },
    });
    expect(result).toMatchObject({ status: "ok", tile: { needleCount: 0 } });
    expect(result.status === "ok" && result.tile.words.length).toBe(0);
  });
});

describe("readiness", () => {
  /** A tile whose grown box overlaps at least two fetch cells. */
  const straddling = forestTilesAround(BASE, 6000).find(
    (k) => forestTileFetchCells(k).length >= 2,
  )!;

  it("refuses a tile while a fetch cell it overlaps is not loaded", () => {
    const cells = forestTileFetchCells(straddling);
    const missing = cells[cells.length - 1]!;
    const result = buildForestTile(straddling, {
      features: [],
      heightAt: () => 0,
      loadedCells: new Set(cells.filter((c) => c !== missing)),
    });
    expect(result).toEqual({ status: "not-ready", missingCells: [missing] });
  });

  it("refuses a tile that is not wholly inside the consumer's terrain window", () => {
    const b = forestTileBounds(KEY);
    const inside = {
      south: b.south - 0.01,
      west: b.west - 0.01,
      north: b.north + 0.01,
      east: b.east + 0.01,
    };
    const cut = { ...inside, east: (b.west + b.east) / 2 };
    expect(buildForestTile(KEY, input([], { window: inside })).status).toBe(
      "ok",
    );
    expect(buildForestTile(KEY, input([], { window: cut }))).toEqual({
      status: "outside-window",
    });
  });

  // WHY: a consumer that cached a tile under an earlier window must refuse
  // it once the window moves off it, exactly as a fresh build would; one
  // check, shared with the builder, keeps the two answers the same.
  it("says outside-window for exactly the tiles the builder refuses", () => {
    const b = forestTileBounds(KEY);
    const inside = {
      south: b.south - 0.01,
      west: b.west - 0.01,
      north: b.north + 0.01,
      east: b.east + 0.01,
    };
    for (const window of [
      inside,
      { ...inside, east: (b.west + b.east) / 2 },
      { ...inside, south: (b.south + b.north) / 2 },
      { ...b },
    ]) {
      const built = buildForestTile(KEY, input([], { window }));
      expect(forestTileOutsideWindow(KEY, window)).toBe(
        built.status === "outside-window",
      );
    }
    expect(forestTileOutsideWindow(KEY, inside)).toBe(false);
    expect(forestTileOutsideWindow(KEY, { ...b, north: b.north - 1e-6 })).toBe(
      true,
    );
  });

  it("waits for every covering cell, and then a road 10 m past the edge clears its trees", () => {
    const frame = enuFrameAt(forestTileCentre(straddling));
    const b = forestTileBounds(straddling);
    const east = frame.toEnu({
      lat: forestTileCentre(straddling).lat,
      lng: b.east,
    }).x;
    const north = frame.toEnu({
      lat: b.north,
      lng: forestTileCentre(straddling).lng,
    }).y;
    const p = (x: number, y: number) => frame.toLatLng({ x, y });
    const forest = wood([
      p(-east - 50, -north - 50),
      p(east + 50, -north - 50),
      p(east + 50, north + 50),
      p(-east - 50, north + 50),
      p(-east - 50, -north - 50),
    ]);
    // A 24 m wide road clears 13 m from its centre line at the default margin.
    const road = way({ highway: "primary", width: "24" }, [
      p(east + 10, -north - 100),
      p(east + 10, north + 100),
    ]);
    const cells = forestTileFetchCells(straddling);
    const nearEdge = (tile: ForestTile) =>
      treesOf(tile, frame).filter((t) => t.p.x > east - 3).length;
    const without = tileOf([forest], {}, straddling);
    expect(nearEdge(without)).toBeGreaterThan(0);
    const roadCell = latLngToCell(p(east + 10, 0).lat, p(east + 10, 0).lng, 7);
    const ownCell = cells.find((c) => c !== roadCell) ?? cells[0]!;
    const partial = buildForestTile(straddling, {
      features: [forest],
      heightAt: () => 0,
      loadedCells: new Set([ownCell]),
    });
    expect(partial.status).toBe("not-ready");
    const loaded = tileOf([forest, road], {}, straddling, {
      loadedCells: new Set(cells),
    });
    expect(nearEdge(loaded)).toBe(0);
  });

  it("checks the H3 cells it names are real res-7 cells", () => {
    for (const cell of forestTileFetchCells(KEY)) {
      expect(cellToBoundary(cell).length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe("options", () => {
  it("refuses options out of range", () => {
    const features = [wood(square(-50, -50, 50, 50))];
    const bad: ForestTileOptions[] = [
      { woodDensityPerHa: 0 },
      { woodDensityPerHa: -5 },
      { woodDensityPerHa: Number.NaN },
      { woodDensityPerHa: Number.POSITIVE_INFINITY },
      { woodDensityPerHa: 5000 },
      { orchardSpacingM: 0 },
      { orchardSpacingM: 1 },
      { rowSpacingM: 0.5 },
      { rowSpacingM: Number.NaN },
      { roadMarginM: -1 },
      { roadMarginM: FOREST_EXCLUSION_REACH_M + 1 },
      { roadMarginM: Number.NaN },
    ];
    for (const options of bad) {
      expect(
        () => buildForestTile(KEY, input(features), options),
        JSON.stringify(options),
      ).toThrow(RangeError);
      expect(() => forestTileCacheKey(KEY, options, new Map())).toThrow(
        RangeError,
      );
    }
  });

  it("refuses an input without loaded cells", () => {
    expect(() =>
      buildForestTile(KEY, {
        features: [],
        heightAt: () => 0,
        loadedCells: undefined as never,
      }),
    ).toThrow(RangeError);
  });
});

describe("forestTileCacheKey", () => {
  const generations = new Map(forestTileFetchCells(KEY).map((c) => [c, 1]));

  it("differs when any one generation option differs, and not for spelt-out defaults", () => {
    const base = forestTileCacheKey(KEY, {}, generations);
    expect(
      forestTileCacheKey(KEY, { ...DEFAULT_FOREST_TILE_OPTIONS }, generations),
    ).toBe(base);
    const variants: ForestTileOptions[] = [
      { woodDensityPerHa: 61 },
      { orchardSpacingM: 7 },
      { rowSpacingM: 9 },
      { roadMarginM: 2 },
    ];
    const keys = variants.map((o) => forestTileCacheKey(KEY, o, generations));
    expect(new Set([base, ...keys]).size).toBe(variants.length + 1);
  });

  it("differs when a covering fetch cell reloads, and per tile", () => {
    const base = forestTileCacheKey(KEY, {}, generations);
    const [first] = forestTileFetchCells(KEY);
    const reloaded = new Map(generations).set(first!, 2);
    expect(forestTileCacheKey(KEY, {}, reloaded)).not.toBe(base);
    const other = forestTilesAround(BASE, 1000)[1]!;
    expect(forestTileCacheKey(other, {}, generations)).not.toBe(base);
  });
});
