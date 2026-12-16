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
import {
  createForestRenderer,
  FOREST_DETAIL_STEP_M,
  type ForestRenderer,
} from "./forest-renderer.js";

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

  // WHY: a sort skips the tiles it cannot change and uploads only the
  // records it did change, so what the GPU draws is now the sum of many
  // partial uploads, some of them for a tile that was out of view for
  // several sorts. Whatever the walk, the rung changes and the frames
  // between, the records the GPU holds must be the ones a fresh renderer
  // would sort for that eye; a missed record is a tree drawn twice, or at
  // the place of another.
  it("leaves the GPU with the lists a fresh sort gives, whatever was skipped", () => {
    const frame = enuFrameAt(BASE);
    const walkArb = fc.array(
      fc.record({
        east: fc.integer({ min: -150, max: 150 }),
        north: fc.integer({ min: -150, max: 150 }),
        drawn: fc.boolean(),
        nearM: fc.constantFrom(undefined, undefined, 180, 420),
      }),
      { minLength: 2, maxLength: 12 },
    );
    const rung = (nearM: number) => ({ nearM, farDensity: 1, share: 1 });
    fc.assert(
      fc.property(
        walkArb,
        fc.integer({ min: 60, max: 420 }),
        (walk, detailM) => {
          const forest = detailForest(frame, detailM);
          const gpu = new GpuLists();
          const eye = new THREE.Vector3(0, GROUND_M + 1.7, 0);
          let nearM = 420;
          forest.setEye(eye);
          for (const step of walk) {
            if (Math.hypot(step.east, step.north) < FOREST_DETAIL_STEP_M) {
              continue;
            }
            if (step.nearM !== undefined) {
              nearM = step.nearM;
              forest.setRung(rung(nearM));
            }
            eye.x += step.east;
            eye.z -= step.north;
            forest.setEye(eye);
            if (step.drawn) gpu.draw(forest);
          }
          gpu.draw(forest);
          const fresh = detailForest(frame, detailM);
          fresh.setRung(rung(nearM));
          // From far away, so that it holds no tile from an earlier eye.
          fresh.setEye(new THREE.Vector3(0, 1e6, 0));
          fresh.setEye(eye);
          const held = gpu.drawnTrees(forest);
          const freshGpu = new GpuLists();
          freshGpu.draw(fresh);
          for (const [list, trees] of freshGpu.drawnTrees(fresh)) {
            expect(held.get(list) ?? "", list).toBe(trees);
          }
          forest.dispose();
          fresh.dispose();
        },
      ),
      { numRuns: 40 },
    );
  });
});

/** The woods in the detail crowns, close-up ones out to `detailM`. */
function detailForest(
  frame: ReturnType<typeof enuFrameAt>,
  detailM: number,
): ForestRenderer {
  const forest = createForestRenderer({
    parent: new THREE.Scene(),
    frame,
    crowns: "detail",
    detailM,
    nearM: 420,
  });
  for (const key of KEYS) forest.addTile(tileFor(key));
  return forest;
}

/**
 * The tree buffers as WebGL holds them: a whole copy at a buffer's first
 * draw, then the update ranges of each new version (the whole buffer when it
 * has none), as three's renderer uploads them.
 */
class GpuLists {
  private readonly held = new Map<
    THREE.BufferAttribute,
    { words: Uint32Array; version: number }
  >();

  private near(forest: ForestRenderer): THREE.Mesh[] {
    return forest.object.children.filter(
      (o): o is THREE.Mesh =>
        (o.userData["forest"] as { kind?: string } | undefined)?.kind ===
        "near",
    );
  }

  draw(forest: ForestRenderer): void {
    for (const mesh of this.near(forest)) {
      const a = mesh.geometry.getAttribute(
        "forestTree",
      ) as THREE.BufferAttribute;
      const words = a.array as Uint32Array;
      const held = this.held.get(a);
      if (held === undefined) {
        this.held.set(a, { words: words.slice(), version: a.version });
        // three calls it after every upload; the renderer clears the waiting
        // ranges in it.
        a.onUploadCallback();
        continue;
      }
      if (held.version === a.version) continue;
      const ranges =
        a.updateRanges.length > 0
          ? a.updateRanges
          : [{ start: 0, count: words.length }];
      for (const { start, count } of ranges) {
        held.words.set(words.subarray(start, start + count), start);
      }
      a.clearUpdateRanges();
      held.version = a.version;
    }
  }

  /** Each list's drawn records, by tile, form and crown shape. */
  drawnTrees(forest: ForestRenderer): Map<string, string> {
    const out = new Map<string, string>();
    for (const mesh of this.near(forest)) {
      const a = mesh.geometry.getAttribute(
        "forestTree",
      ) as THREE.BufferAttribute;
      const count = (mesh.geometry as THREE.InstancedBufferGeometry)
        .instanceCount;
      const words = this.held.get(a)?.words ?? new Uint32Array();
      const { tile, needle, shape } = mesh.userData["forest"] as {
        tile: string;
        needle: boolean;
        shape: string;
      };
      if (count === 0) continue;
      out.set(
        `${tile} ${needle} ${shape}`,
        words.subarray(0, count * 4).join(","),
      );
    }
    return out;
  }
}
