import { cellToBoundary, latLngToCell } from "h3-js";
import { describe, test } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import type { Bbox } from "../spatial/clip.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { enuFrameAt } from "./enu.js";
import {
  buildForestTile,
  forestTileBounds,
  forestTileKey,
  forestTilesAround,
  inventForestTrees,
  type ForestTileOptions,
} from "./forest-tiles.js";

/**
 * What a forest tile costs to generate in the worker, so the tile size and
 * the per-source densities rest on measured numbers.
 *
 * Why this bench matters: a forest tile is generated in the worker between
 * mesh and terrain jobs, one tile per macrotask, so a tile's time is the
 * longest a mesh build can wait behind it. The budget to beat is a fully
 * wooded tile under 30 ms on the dev box (a phone at about five times is
 * then 150 ms).
 *
 * CASES: a synthetic tile fully covered by a mixed wood with a road and a few
 * houses at 30, 60 and 120 trees per hectare; a synthetic tile fully covered
 * by an orchard at 6, 8 and 10 m (the densest source; no captured site holds
 * a large orchard); the same full wood owned by Web Mercator tiles of zoom 15
 * and 17 and by an H3 res-8 cell (the tiling alternatives, run once and
 * recorded); and the demo's 4.8 km window of tiles around each captured site
 * (most tiles there are empty: the captures are small).
 *
 * The tree counts and byte sizes are in `forest-tiles.ts.md`; times are local
 * so none are recorded there. Run with
 * `pnpm run bench src/mesh/forest-tiles.bench.ts --reporter=verbose` to see
 * the tables and the size lines.
 */

/** A fixed budget, so two runs on one machine stay comparable. */
const BUDGET = { iterations: 20, warmupIterations: 3 } as const;

const SITES = [
  "woodland-hinterzarten",
  "heidelberg-altstadt",
  "lucerne-meggen",
] as const;
const DEMO_REACH_M = 2400;
const ALL_LOADED = { has: () => true };
const flat = () => 0;

/** A place at 50 deg N, as the budget assumes. */
const PLACE: LatLng = { lat: 50.0003, lng: 8.0004 };
const KEY = forestTileKey(PLACE.lat, PLACE.lng);

let nextId = 1;
const way = (tags: Record<string, string>, geometry: LatLng[]): OsmFeature => ({
  type: "way",
  id: nextId++,
  tags,
  geometry,
});

/** A square of `halfM` around `centre`, closed. */
function square(centre: LatLng, halfM: number): LatLng[] {
  const f = enuFrameAt(centre);
  const p = (x: number, y: number) => f.toLatLng({ x, y });
  return [
    p(-halfM, -halfM),
    p(halfM, -halfM),
    p(halfM, halfM),
    p(-halfM, halfM),
    p(-halfM, -halfM),
  ];
}

/** A wood (or orchard) covering a 1 km square, with a road and ten houses. */
function scene(tags: Record<string, string>): OsmFeature[] {
  const f = enuFrameAt(PLACE);
  const p = (x: number, y: number) => f.toLatLng({ x, y });
  const houses = Array.from({ length: 10 }, (_, k) =>
    way({ building: "house" }, square(p(-150 + 30 * k, 80), 6)),
  );
  return [
    way(tags, square(PLACE, 500)),
    way({ highway: "track" }, [p(-500, -40), p(500, 10)]),
    ...houses,
  ];
}

const WOOD = scene({ landuse: "forest", leaf_type: "mixed" });
const ORCHARD = scene({ landuse: "orchard" });

/** Logs a tile's size once, so the sidecar can record trees and bytes. */
function describeTile(
  label: string,
  features: OsmFeature[],
  options: ForestTileOptions,
) {
  const result = buildForestTile(
    KEY,
    { features, heightAt: flat, loadedCells: ALL_LOADED },
    options,
  );
  if (result.status !== "ok") throw new Error(result.status);
  const { counts, words } = result.tile;
  console.info(
    `${label}: ${words.length / 4} trees (wood ${counts.wood}, orchard ${counts.orchard}, row ${counts.row}), ${words.byteLength} bytes`,
  );
}

describe("buildForestTile, one zoom-16 tile at 50 deg N", () => {
  const cases: [string, OsmFeature[], ForestTileOptions][] = [
    ["full wood 30/ha", WOOD, { woodDensityPerHa: 30 }],
    ["full wood 60/ha", WOOD, {}],
    ["full wood 120/ha", WOOD, { woodDensityPerHa: 120 }],
    ["full orchard 6 m", ORCHARD, {}],
    ["full orchard 8 m", ORCHARD, { orchardSpacingM: 8 }],
    ["full orchard 10 m", ORCHARD, { orchardSpacingM: 10 }],
  ];
  for (const [label, features, options] of cases) {
    describeTile(label, features, options);
    test(label, async ({ bench }) => {
      await bench(label, () => {
        buildForestTile(
          KEY,
          { features, heightAt: flat, loadedCells: ALL_LOADED },
          options,
        );
      }).run(BUDGET);
    });
  }
});

/** The zoom-z Web Mercator tile holding a point, as a box. */
function mercatorBox(lat: number, lng: number, zoom: number): Bbox {
  const n = 2 ** zoom;
  const x = Math.floor(((lng + 180) / 360) * n);
  const phi = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * n);
  const latOf = (row: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return {
    south: latOf(y + 1),
    north: latOf(y),
    west: (x / n) * 360 - 180,
    east: ((x + 1) / n) * 360 - 180,
  };
}

function boxOwner(box: Bbox) {
  return (at: LatLng) =>
    at.lat >= box.south &&
    at.lat < box.north &&
    at.lng >= box.west &&
    at.lng < box.east;
}

describe("the full wood at 60/ha under other tilings", () => {
  const cell = latLngToCell(PLACE.lat, PLACE.lng, 8);
  const ring = cellToBoundary(cell);
  const cellBox: Bbox = {
    south: Math.min(...ring.map((p) => p[0])),
    north: Math.max(...ring.map((p) => p[0])),
    west: Math.min(...ring.map((p) => p[1])),
    east: Math.max(...ring.map((p) => p[1])),
  };
  const areas = [
    ["zoom 15", mercatorBox(PLACE.lat, PLACE.lng, 15), undefined],
    ["zoom 16", forestTileBounds(KEY), undefined],
    ["zoom 17", mercatorBox(PLACE.lat, PLACE.lng, 17), undefined],
    [
      "H3 res 8",
      cellBox,
      (at: LatLng) => latLngToCell(at.lat, at.lng, 8) === cell,
    ],
  ] as const;
  for (const [label, box, owns] of areas) {
    const area = { box, owns: owns ?? boxOwner(box) };
    console.info(`${label}: ${inventForestTrees(WOOD, area).length} trees`);
    test(label, async ({ bench }) => {
      await bench(label, () => {
        inventForestTrees(WOOD, area);
      }).run(BUDGET);
    });
  }
});

describe("the demo's 4.8 km window of tiles, per captured site", () => {
  for (const id of SITES) {
    const site = loadSite(id);
    const features = parseOverpassJson(site.payload).features;
    const keys = forestTilesAround(site.centre, DEMO_REACH_M);
    let trees = 0;
    for (const key of keys) {
      const r = buildForestTile(key, {
        features,
        heightAt: flat,
        loadedCells: ALL_LOADED,
      });
      if (r.status === "ok") trees += r.tile.words.length / 4;
    }
    console.info(`${id}: ${keys.length} tiles, ${trees} trees`);
    test(id, async ({ bench }) => {
      await bench(id, () => {
        for (const key of keys) {
          buildForestTile(key, {
            features,
            heightAt: flat,
            loadedCells: ALL_LOADED,
          });
        }
      }).run({ iterations: 5, warmupIterations: 1 });
    });
  }
});
