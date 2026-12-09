import { describe, expect, it } from "vitest";

import { loadSite } from "../../test-utils/load-fixtures.js";
import { parseOverpassJson } from "../../model/overpass-parser.js";
import type { LatLng } from "../../model/osm-feature.js";
import { enuFrameAt } from "../../mesh/enu.js";
import { buildCity } from "../../mesh/city.js";
import { FOREST_TREE_WORDS } from "../../mesh/forest-tile-pack.js";
import {
  buildForestTile,
  forestTilesAround,
  forestTreeLatLng,
  inventForestTrees,
} from "../../mesh/forest-tiles.js";

/**
 * WHY THESE TESTS MATTER. Forest tiles replace the window-wide generator, so
 * on real captured data they must plant what it planted, at the new density:
 * woods at 60 trees per hectare instead of 200 (about 0.3 times as many),
 * orchards and rows exactly as before (their spacing did not change), and
 * the same exclusions (at 200 per hectare the counts are identical, which
 * shows the road and building rules were moved, not copied). The per-tile
 * counts are pinned so a change to the grid, the exclusions or the ownership
 * rule shows here, and their sum must equal one generation over the whole
 * capture: the seam rule on real woods, roads and buildings.
 *
 * Counts are of trees inside the capture's box: tiles reach past it, where
 * the capture holds no data.
 */
const CASES = [
  {
    id: "woodland-hinterzarten",
    old: { wood: 772, orchard: 282, row: 26 },
    neu: { wood: 212, orchard: 282, row: 26 },
    tiles: {
      "16/34243/22806": 4,
      "16/34243/22807": 368,
      "16/34243/22808": 16,
      "16/34244/22806": 24,
      "16/34244/22807": 56,
      "16/34244/22808": 52,
    },
  },
  {
    id: "heidelberg-altstadt",
    old: { wood: 148, orchard: 0, row: 0 },
    neu: { wood: 41, orchard: 0, row: 0 },
    tiles: {
      "16/34353/22392": 11,
      "16/34354/22391": 21,
      "16/34354/22392": 9,
    },
  },
  {
    id: "lucerne-meggen",
    old: { wood: 96, orchard: 20, row: 11 },
    neu: { wood: 25, orchard: 20, row: 11 },
    tiles: {
      "16/34292/23037": 5,
      "16/34292/23038": 17,
      "16/34293/23037": 6,
      "16/34293/23038": 28,
    },
  },
] as const;

describe.each(CASES)("forest tiles on $id", ({ id, old, neu, tiles }) => {
  const site = loadSite(id);
  const features = parseOverpassJson(site.payload).features;
  const box = site.bbox;
  const inBox = (at: LatLng) =>
    at.lat >= box.south &&
    at.lat < box.north &&
    at.lng >= box.west &&
    at.lng < box.east;
  const bySource = (sources: readonly string[]) => ({
    wood: sources.filter((s) => s === "wood").length,
    orchard: sources.filter((s) => s === "orchard").length,
    row: sources.filter((s) => s === "row" || s === "tree_row").length,
  });

  it("keeps the old generator's counts at its density, and its orchards and rows at 60/ha", () => {
    const city = buildCity(
      features,
      { frame: enuFrameAt(site.centre) },
      { window: box },
    );
    expect(bySource(city.cosmeticTrees.map((t) => t.source))).toEqual(old);
    const at200 = inventForestTrees(
      features,
      { box, owns: inBox },
      { woodDensityPerHa: 200 },
    );
    expect(bySource(at200.map((t) => t.source))).toEqual(old);
    const at60 = bySource(
      inventForestTrees(features, { box, owns: inBox }).map((t) => t.source),
    );
    expect(at60).toEqual(neu);
    // Woods at 0.3 times, within the sampling of a small capture.
    expect(at60.wood / (old.wood * 0.3)).toBeGreaterThan(0.8);
    expect(at60.wood / (old.wood * 0.3)).toBeLessThan(1.2);
  });

  it("splits the capture's trees over its tiles as pinned, summing to one generation", () => {
    const counts: Record<string, number> = {};
    for (const key of forestTilesAround(site.centre, 1000)) {
      const result = buildForestTile(key, {
        features,
        heightAt: () => 0,
        loadedCells: { has: () => true },
      });
      if (result.status !== "ok") throw new Error(`${key}: ${result.status}`);
      let n = 0;
      for (let k = 0; k < result.tile.words.length / FOREST_TREE_WORDS; k++) {
        if (inBox(forestTreeLatLng(result.tile, k))) n++;
      }
      if (n > 0) counts[key] = n;
    }
    expect(counts).toEqual(tiles);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(neu.wood + neu.orchard + neu.row);
  });
});
