import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../mesh/enu.js";
import { FOREST_TREE_BYTES } from "../mesh/forest-tile-pack.js";
import {
  buildForestTile,
  forestTileBounds,
  forestTilesAround,
  type ForestTile,
} from "../mesh/forest-tiles.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { createForestRenderer } from "./forest-renderer.js";

/**
 * Whatever order tiles are added, replaced and removed in, and wherever the
 * eye moves between those steps: the renderer holds exactly the tiles last
 * added and not removed, its GPU bytes are its tiles' records once plus once
 * more for each near tile, and removing every tile leaves no object and no
 * byte behind.
 */

const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };
const GROUND_M = 200;
const KEYS = forestTilesAround(BASE, 700);

const tiles = new Map<string, ForestTile>();
function tileFor(key: string): ForestTile {
  const cached = tiles.get(key);
  if (cached !== undefined) return cached;
  const b = forestTileBounds(key);
  const g = 0.002;
  const wood: OsmFeature = {
    type: "way",
    id: 1,
    tags: { landuse: "forest" },
    geometry: [
      { lat: b.south - g, lng: b.west - g },
      { lat: b.south - g, lng: b.east + g },
      { lat: b.north + g, lng: b.east + g },
      { lat: b.north + g, lng: b.west - g },
      { lat: b.south - g, lng: b.west - g },
    ],
  };
  const result = buildForestTile(
    key,
    {
      features: [wood],
      heightAt: () => GROUND_M,
      loadedCells: { has: () => true },
    },
    { woodDensityPerHa: 4 },
  );
  if (result.status !== "ok") throw new Error(`${key}: ${result.status}`);
  tiles.set(key, result.tile);
  return result.tile;
}

const stepArb = fc.oneof(
  fc.record({
    kind: fc.constant("add" as const),
    key: fc.constantFrom(...KEYS),
  }),
  fc.record({
    kind: fc.constant("remove" as const),
    key: fc.constantFrom(...KEYS),
  }),
  fc.record({
    kind: fc.constant("eye" as const),
    east: fc.integer({ min: -900, max: 900 }),
    north: fc.integer({ min: -900, max: 900 }),
  }),
);

describe("forest renderer properties", () => {
  it("holds exactly the live tiles and frees everything when they go", () => {
    const frame = enuFrameAt(BASE);
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        const forest = createForestRenderer({
          parent: new THREE.Scene(),
          frame,
        });
        const live = new Set<string>();
        let wrongRemoves = 0;
        for (const step of steps) {
          if (step.kind === "add") {
            forest.addTile(tileFor(step.key));
            live.add(step.key);
          } else if (step.kind === "remove") {
            const held = live.delete(step.key);
            if (forest.removeTile(step.key) !== held) wrongRemoves++;
          } else {
            forest.setEye(
              new THREE.Vector3(step.east, GROUND_M + 1.7, -step.north),
            );
          }
          const stats = forest.stats();
          expect(stats.tiles).toBe(live.size);
          expect(stats.nearTiles).toBeLessThanOrEqual(live.size);
          let resident = 0;
          for (const key of live) resident += tileFor(key).words.byteLength;
          expect(stats.gpuBytes).toBeGreaterThanOrEqual(resident);
          expect((stats.gpuBytes - resident) % FOREST_TREE_BYTES).toBe(0);
          expect(stats.gpuBytes).toBeLessThanOrEqual(2 * resident);
        }
        expect(wrongRemoves).toBe(0);
        for (const key of [...live]) forest.removeTile(key);
        expect(forest.stats().gpuBytes).toBe(0);
        expect(forest.object.children).toHaveLength(0);
        forest.dispose();
      }),
      { numRuns: 25 },
    );
  });
});
