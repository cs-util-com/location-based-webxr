/**
 * `syncGpsAnchoredMeshes` — pure-function reconciler for a set of small
 * `THREE.Mesh` markers anchored at GPS coordinates.
 *
 * Replaces the framework's old stateful `GpsAnchoredMeshManager` class.
 *
 * Design:
 *
 * - **Caller owns the handle map** (`Map<id, THREE.Mesh>`). The reconciler
 *   accepts the previous map, produces a new one, and never holds state
 *   between calls.
 * - **Scene is injected explicitly.** No `getScene()` call.
 * - **Id-based incremental diff.** Items present only in the new list are
 *   created and added to the scene; items present only in the previous map
 *   are removed from the scene; items present in both have their position
 *   updated in place — the existing `THREE.Mesh` instance is preserved.
 * - **Shared GPU resources (geometry, `MeshBasicMaterial`) are
 *   cached at module scope** keyed by `"{shape}|{color}|{radius}"`, allocated
 *   lazily on first use, and **never disposed**. They represent true
 *   external-resource ownership of a small, finite set of marker styles;
 *   the next caller with the same style reuses them.
 */

import * as THREE from 'three';
import type { LatLong } from 'gps-plus-slam-app-framework/core';
import { calcRelativeCoordsInMeters } from 'gps-plus-slam-app-framework/core';

/**
 * Plain GPS-anchored item consumed by the reconciler. Callers project their
 * domain types (ref points, POIs, anchors, …) onto this shape.
 */
export interface GpsAnchoredItem {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly altitude?: number;
}

type MarkerShape = 'sphere' | 'cone';

export interface SyncGpsAnchoredMeshesOptions {
  /** GPS origin used to project items into local meters via `calcRelativeCoordsInMeters`. */
  readonly zeroRef: LatLong;
  /** Hex color for the shared `MeshBasicMaterial` (e.g. `0x00ff00`). */
  readonly color: number;
  /** Radius in meters. Defaults to `0.1` (10 cm). */
  readonly radius?: number;
  /**
   * `'sphere'` (default) is centered on the item. `'cone'` stands on its tip,
   * with the tip at the item, `CONE_HEIGHT_M` high.
   */
  readonly shape?: MarkerShape;
  /** Mesh `name` prefix. Mesh names become `${namePrefix}-${item.id}`. */
  readonly namePrefix: string;
}

const DEFAULT_RADIUS = 0.1;
const CONE_HEIGHT_M = 0.5;

interface SharedMarkerResources {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicMaterial;
}

const sharedResourceCache = new Map<string, SharedMarkerResources>();

function resourceKey(
  shape: MarkerShape,
  color: number,
  radius: number
): string {
  return `${shape}|${color}|${radius}`;
}

function createGeometry(
  shape: MarkerShape,
  radius: number
): THREE.BufferGeometry {
  if (shape === 'sphere') return new THREE.SphereGeometry(radius, 16, 16);
  // three.js builds a cone around its middle with the tip up.
  return new THREE.ConeGeometry(radius, CONE_HEIGHT_M, 16)
    .rotateX(Math.PI)
    .translate(0, CONE_HEIGHT_M / 2, 0);
}

function getSharedResources(
  shape: MarkerShape,
  color: number,
  radius: number
): SharedMarkerResources {
  const key = resourceKey(shape, color, radius);
  let entry = sharedResourceCache.get(key);
  if (!entry) {
    entry = {
      geometry: createGeometry(shape, radius),
      material: new THREE.MeshBasicMaterial({ color }),
    };
    sharedResourceCache.set(key, entry);
  }
  return entry;
}

/**
 * Reconcile `scene` so it contains exactly one `THREE.Mesh` per element in
 * `items`, reusing meshes from `prevHandles` where the id matches.
 *
 * Pure with respect to its inputs; the only "state" outside the returned
 * map is the module-level shared-resource cache, which is intentional and
 * never disposed.
 *
 * @returns the new handle map (do **not** mutate `prevHandles`).
 */
export function syncGpsAnchoredMeshes(
  scene: THREE.Scene,
  prevHandles: ReadonlyMap<string, THREE.Mesh>,
  items: readonly GpsAnchoredItem[],
  options: SyncGpsAnchoredMeshesOptions
): Map<string, THREE.Mesh> {
  const { zeroRef, color, namePrefix } = options;
  const radius = options.radius ?? DEFAULT_RADIUS;
  const { geometry, material } = getSharedResources(
    options.shape ?? 'sphere',
    color,
    radius
  );

  const next = new Map<string, THREE.Mesh>();
  const wantedIds = new Set<string>();

  for (const it of items) {
    wantedIds.add(it.id);
    const coords = calcRelativeCoordsInMeters(
      zeroRef,
      { lat: it.lat, lon: it.lon },
      it.altitude ?? 0,
      0
    );
    // Consult `next` first so a duplicate id within the *same* `items`
    // array reuses the mesh already created this call instead of
    // allocating a second, untracked one (last occurrence's coords win).
    // `items` may come from external/loaded data that does not guarantee
    // unique ids, so this dedup prevents a permanent scene/GPU leak.
    let mesh = next.get(it.id) ?? prevHandles.get(it.id);
    if (!mesh) {
      mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${namePrefix}-${it.id}`;
      scene.add(mesh);
    }
    mesh.position.set(coords[0], coords[1], coords[2]);
    next.set(it.id, mesh);
  }

  // Remove meshes whose ids are no longer present.
  for (const [id, mesh] of prevHandles) {
    if (!wantedIds.has(id)) {
      scene.remove(mesh);
      // Shared geometry/material are NOT disposed — they live forever in
      // the module-level cache and are reused by subsequent calls.
    }
  }

  return next;
}

/**
 * Test-only: drop the module-level shared-resource cache so each test
 * starts with a fresh `(geometry, material)` pair per style.
 * Production code never calls this; the cache is intentionally retained
 * for the lifetime of the page.
 */
export function __resetSharedSphereResourcesForTests(): void {
  for (const { geometry, material } of sharedResourceCache.values()) {
    geometry.dispose();
    material.dispose();
  }
  sharedResourceCache.clear();
}
