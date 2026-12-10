import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { createForestFeatureIndex } from "./forest-feature-index.js";
import {
  buildForestTile,
  forestTileCentre,
  forestTileKey,
  forestTilesAround,
} from "./forest-tiles.js";

/**
 * WHY THIS PROPERTY MATTERS. A worker hands each forest tile only the
 * features the index picks for it, instead of the whole city. If the pick
 * ever dropped a feature that reaches the tile (a wood crossing its edge, a
 * road just outside it that clears trees inside, a house on the line), the
 * tile would gain or lose trees, and a cached tile would disagree with its
 * neighbour at the seam. So every tile built from the pick must have the
 * same bytes as the tile built from everything.
 */
const ALL_LOADED = { has: () => true };
const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };
const KEY = forestTileKey(BASE.lat, BASE.lng);
const frame = enuFrameAt(forestTileCentre(KEY));

let nextId = 1;
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });

/** A feature of one kind, placed by its anchor and size in metres. */
function feature(kind: number, x: number, y: number, size: number): OsmFeature {
  const id = nextId++;
  const box = [
    at(x, y),
    at(x + size, y),
    at(x + size, y + size),
    at(x, y + size),
    at(x, y),
  ];
  switch (kind) {
    case 0:
      return { type: "way", id, tags: { landuse: "forest" }, geometry: box };
    case 1:
      return { type: "way", id, tags: { landuse: "orchard" }, geometry: box };
    case 2:
      return {
        type: "way",
        id,
        tags: { natural: "tree_row" },
        geometry: [at(x, y), at(x + size, y + size / 3)],
      };
    case 3:
      return {
        type: "way",
        id,
        tags: { highway: "primary" },
        geometry: [at(x, y), at(x + size, y - size)],
      };
    case 4:
      return {
        type: "way",
        id,
        tags: { building: "yes" },
        geometry: box,
      };
    case 5:
      return {
        type: "node",
        id,
        tags: { natural: "tree" },
        position: at(x, y),
      };
    default:
      return {
        type: "relation",
        id,
        tags: { type: "multipolygon", landuse: "forest" },
        members: [{ type: "way", ref: id, role: "outer", geometry: box }],
      };
  }
}

const featureArb = fc
  .tuple(
    fc.integer({ min: 0, max: 6 }),
    fc.integer({ min: -900, max: 900 }),
    fc.integer({ min: -900, max: 900 }),
    fc.integer({ min: 5, max: 600 }),
  )
  .map(([kind, x, y, size]) => feature(kind, x, y, size));

describe("forest feature index", () => {
  it("gives every tile the same bytes as the whole feature set", () => {
    const keys = forestTilesAround(forestTileCentre(KEY), 450);
    fc.assert(
      fc.property(
        fc.array(featureArb, { minLength: 1, maxLength: 25 }),
        (features) => {
          const index = createForestFeatureIndex(features);
          for (const key of keys) {
            const whole = buildForestTile(key, {
              features,
              heightAt: () => 0,
              loadedCells: ALL_LOADED,
            });
            const picked = buildForestTile(key, {
              features: index.near(key),
              heightAt: () => 0,
              loadedCells: ALL_LOADED,
            });
            expect(picked).toEqual(whole);
          }
        },
      ),
      { numRuns: 15 },
    );
  });

  it("leaves out a feature far from the tile and counts what it holds", () => {
    const near = feature(0, -50, -50, 100);
    const far = feature(0, 5_000, 5_000, 100);
    const pointless: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: {},
      geometry: [],
    };
    const index = createForestFeatureIndex([near, far, pointless]);
    expect(index.size).toBe(2);
    expect(index.near(KEY)).toEqual([near]);
  });
});
