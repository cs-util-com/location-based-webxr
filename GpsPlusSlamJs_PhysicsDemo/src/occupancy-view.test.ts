/**
 * Tests for the occupancy view — the demo's single reconstructed mesh.
 *
 * Why this test matters:
 * This is the one building block used for BOTH occlusion and physics. It must fold
 * each depth sample into the grid and re-mesh the occluder (else neither the
 * collider nor the occlusion would grow); switch the visible shader live; and
 * switch the mesher MODE by recreating the occluder while re-meshing from the
 * persisted grid — with `getMesh()` a stable handle across that recreation (the
 * physics runtime reads it every frame). Real framework objects + a fake store.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  OccupancyGrid,
  DEFAULT_OCCUPANCY_CELL_SIZE_M,
  DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
} from "gps-plus-slam-app-framework/ar/occupancy-grid";
import { OcclusionMesh } from "gps-plus-slam-app-framework/visualization/occlusion-mesh";
import { createOccupancyView } from "./occupancy-view";
import type { DepthSampleStore } from "gps-plus-slam-app-framework/state/replay-occupancy-subscriber";
import type { DepthSample } from "gps-plus-slam-app-framework/types/ar-types";
import * as THREE from "three";

function makeFakeStore(): DepthSampleStore & {
  push(sample: DepthSample): void;
} {
  let latest: DepthSample | null = null;
  const listeners = new Set<() => void>();
  return {
    getState: () => ({ recording: { latestDepthSample: latest } }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push(sample) {
      latest = sample;
      for (const l of [...listeners]) l();
    },
  };
}

const sample: DepthSample = {
  timestamp: 1,
  cameraPos: [0, 1.5, 0],
  cameraRot: [0, 0, 0, 1],
  points: [],
};

/**
 * One depth sample from a camera at (0, 0, 0.9) looking along -Z. With the
 * identity rotation and projection, the screen point (0.5, 0.5) at depth d
 * unprojects to (0, 0, 0.9 - d): a depth of 0.9 lands in the cell [0, 0, 0].
 */
const IDENTITY_PROJECTION = [
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
] as unknown as NonNullable<DepthSample["projectionMatrix"]>;
let nextTimestamp = 1;
function depthSample(
  points: DepthSample["points"],
  cameraPos: DepthSample["cameraPos"] = [0, 0, 0.9],
): DepthSample {
  return {
    // Distinct objects and timestamps: the feed skips a sample it folded.
    timestamp: nextTimestamp++,
    cameraPos,
    cameraRot: [0, 0, 0, 1],
    points,
    projectionMatrix: IDENTITY_PROJECTION,
  };
}
const ray = (depthM: number): DepthSample =>
  depthSample([{ screenX: 0.5, screenY: 0.5, depthM }]);

/** The mesh's vertices as the collider and the renderer read them. */
function vertices(view: { getMesh(): THREE.Mesh }): THREE.Vector3[] {
  const position = view.getMesh().geometry.getAttribute("position");
  if (!position) return [];
  return Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  );
}
/** Is the cell at the origin (where `ray(0.9)` lands) in the mesh? */
const meshesOriginCell = (view: { getMesh(): THREE.Mesh }): boolean =>
  vertices(view).some((v) => Math.abs(v.z) < 0.3);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createOccupancyView", () => {
  it("folds each depth sample into the grid and re-meshes the occluder", () => {
    const addSample = vi.spyOn(OccupancyGrid.prototype, "addSample");

    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    const before = view.getMesh().geometry;
    store.push(sample);

    expect(addSample).toHaveBeenCalledTimes(1);
    // The occluder re-meshes — it feeds BOTH occlusion and the physics collider.
    // At once: the mesh is built on the main thread, inside the push.
    expect(view.getMesh().geometry).not.toBe(before);
    view.dispose();
  });

  it("inherits the framework voxel size + noise floor for the mesh (FAST reconstruction)", () => {
    // The demo must use the same framework defaults as the recorder: the voxel
    // size is the speed lever and the noise floor keeps phantom colliders low.
    // Read off the mesh itself (one cell as one cube), against the constants.
    vi.useFakeTimers();
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store, {
      meshMode: "greedy",
    });
    for (let i = 1; i < DEFAULT_OCCUPANCY_MIN_OBSERVATIONS; i++) {
      store.push(ray(0.9));
      vi.advanceTimersByTime(300);
      expect(vertices(view)).toHaveLength(0);
    }
    store.push(ray(0.9));
    vi.advanceTimersByTime(300);
    const size = new THREE.Box3()
      .setFromPoints(vertices(view))
      .getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(DEFAULT_OCCUPANCY_CELL_SIZE_M, 5);
    expect(size.y).toBeCloseTo(DEFAULT_OCCUPANCY_CELL_SIZE_M, 5);
    expect(size.z).toBeCloseTo(DEFAULT_OCCUPANCY_CELL_SIZE_M, 5);
    view.dispose();
  });

  // The collider and the occlusion both read this geometry, so its bytes are
  // the behaviour: whatever path builds it, each mode must give exactly what
  // the mesher gives for the cells at the noise floor, with their measured
  // points.
  it.each(["smooth", "greedy", "corner-fit"] as const)(
    "gives exactly the mesher's %s geometry for the cells at the noise floor",
    (meshMode) => {
      vi.useFakeTimers();
      const store = makeFakeStore();
      const view = createOccupancyView(new THREE.Group(), store, { meshMode });
      const grid = new OccupancyGrid({
        cellSizeM: DEFAULT_OCCUPANCY_CELL_SIZE_M,
        carveConfidenceThreshold: DEFAULT_OCCUPANCY_MIN_OBSERVATIONS,
      });
      // An uneven wall seen three times, plus one stray cell seen once.
      const wall: { screenX: number; screenY: number; depthM: number }[] = [];
      for (let x = 0.3; x <= 0.7; x += 0.05) {
        for (let y = 0.3; y <= 0.7; y += 0.05) {
          wall.push({ screenX: x, screenY: y, depthM: 1.5 + 0.3 * x * y });
        }
      }
      for (const points of [
        wall,
        wall,
        wall,
        [{ screenX: 0.5, screenY: 0.5, depthM: 4 }],
      ]) {
        const next = depthSample(points);
        store.push(next);
        grid.addSample(next);
      }
      vi.advanceTimersByTime(300);

      const reference = new OcclusionMesh(new THREE.Group(), {
        mode: meshMode,
      });
      reference.update(
        grid.getOccupiedCells(DEFAULT_OCCUPANCY_MIN_OBSERVATIONS),
        DEFAULT_OCCUPANCY_CELL_SIZE_M,
        (cell) => grid.getCellPoint(cell),
      );
      const actual = view.getMesh().geometry;
      const expected = reference.getMesh().geometry;
      expect(reference.getTriangleCount()).toBeGreaterThan(20);
      expect(actual.getAttribute("position").array).toEqual(
        expected.getAttribute("position").array,
      );
      expect(actual.getIndex()!.array).toEqual(expected.getIndex()!.array);
      view.dispose();
      reference.dispose();
    },
  );

  // Balls keep resting where the user no longer stands, so the mesh has no
  // camera window.
  it("keeps the whole room meshed when the camera walks away", () => {
    vi.useFakeTimers();
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    for (let i = 0; i < 3; i++) store.push(ray(0.9));
    store.push(depthSample([], [100, 0, 0]));
    vi.advanceTimersByTime(300);
    expect(meshesOriginCell(view)).toBe(true);
    view.dispose();
  });

  // The re-mesh runs on the main thread, so its rate is a frame-time cost.
  it("re-meshes at most every 250 ms", () => {
    vi.useFakeTimers();
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    store.push(ray(0.9));
    const first = view.getMesh().geometry;
    store.push(ray(0.9));
    vi.advanceTimersByTime(249);
    expect(view.getMesh().geometry).toBe(first);
    vi.advanceTimersByTime(1);
    expect(view.getMesh().geometry).not.toBe(first);
    view.dispose();
  });

  // Occlusion is on in every skin, "Off" included: the depth-only mesh is
  // visible, writes depth and draws no colour.
  it.each(["off", "depth-shaded-wireframe"] as const)(
    "occludes with the %s skin, before and after a rebuild",
    (debugStyle) => {
      const view = createOccupancyView(new THREE.Group(), makeFakeStore(), {
        debugStyle,
      });
      for (let i = 0; i < 2; i++) {
        expect(view.getMesh().visible).toBe(true);
        expect(view.getMesh().material).toMatchObject({
          depthWrite: true,
          colorWrite: false,
        });
        view.rebuild();
      }
      view.dispose();
    },
  );

  it("defaults to Surface nets + the combined shader", () => {
    const setDebugStyle = vi.spyOn(OcclusionMesh.prototype, "setDebugStyle");
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    // Default debug style is applied at construction.
    expect(setDebugStyle).toHaveBeenLastCalledWith("depth-shaded-wireframe");
    view.dispose();
  });

  it("changes the visible shader live via setDebugStyle", () => {
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    const setDebugStyle = vi.spyOn(OcclusionMesh.prototype, "setDebugStyle");
    view.setDebugStyle("wireframe");
    expect(setDebugStyle).toHaveBeenLastCalledWith("wireframe");
    view.dispose();
  });

  it("setMeshMode recreates the occluder (new mesh handle) and re-meshes", () => {
    vi.useFakeTimers();
    const store = makeFakeStore();
    const parent = new THREE.Group();
    const view = createOccupancyView(parent, store, { meshMode: "smooth" });
    for (let i = 0; i < 3; i++) store.push(ray(0.9));
    vi.advanceTimersByTime(300);
    const before = view.getMesh();
    const smooth = vertices(view);

    view.setMeshMode("greedy");

    // A brand-new occluder mesh (the collider source getMesh() must follow it).
    expect(view.getMesh()).not.toBe(before);
    expect(parent.children).toContain(view.getMesh());
    expect(parent.children).not.toContain(before);
    // Re-meshed from the persisted grid immediately: one cell as one cube.
    expect(view.getOcclusionMesh().getTriangleCount()).toBe(12);
    // ...and in the new mode, not the old one again.
    expect(vertices(view)).not.toEqual(smooth);
    // The current mode again is no change: the occluder stays.
    const greedy = view.getMesh();
    view.setMeshMode("greedy");
    expect(view.getMesh()).toBe(greedy);
    view.dispose();
  });

  it("guards established cells against deeper readings (confidence-guarded carve)", () => {
    // Why this matters: the 2026-07-16 synthetic-scene ground-truth
    // investigation showed legacy carving continuously deletes established
    // silhouette cells (churn) and, under sensor noise, destroys occluded
    // background. The demo — whose collider IS the reconstruction — wires
    // carveConfidenceThreshold = its noise floor. The guard DECAYS on
    // contradiction (the fossilization fix): a single deeper
    // reading costs one observation instead of deleting the cell, so a
    // well-observed cell stays meshed while persistent contradictions can
    // still un-build it.
    // Fake timers: the replay subscriber throttles refreshes (leading +
    // 250 ms trailing), so synchronous pushes need the trailing refresh
    // flushed before the mesh reflects the latest grid state.
    vi.useFakeTimers();
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);

    // Establish the cell at world (0,0,0) ONE observation above the noise
    // floor (a decay must not un-mesh it)…
    for (let i = 0; i < DEFAULT_OCCUPANCY_MIN_OBSERVATIONS + 1; i++) {
      store.push(ray(0.9));
      vi.advanceTimersByTime(300);
    }
    expect(meshesOriginCell(view)).toBe(true);

    // …then a deeper reading straight through it. Legacy carving would DELETE
    // the cell outright (the meshed set would go empty); the decay guard
    // costs one observation and keeps it meshed.
    store.push(ray(2.7));
    vi.advanceTimersByTime(300);
    expect(meshesOriginCell(view)).toBe(true);

    // Persistent contradictions drain it below the floor — the mesh un-builds
    // (the fossilization fix: noise can never become immortal).
    for (let i = 0; i < 2; i++) {
      store.push(ray(2.7));
      vi.advanceTimersByTime(300);
    }
    expect(meshesOriginCell(view)).toBe(false);
    view.dispose();
  });

  // The AR shadows give the receiver to whichever occluder is current each
  // frame; a stale handle would leave the new mesh without it.
  it("getOcclusionMesh follows the occluder setMeshMode recreates", () => {
    const view = createOccupancyView(new THREE.Group(), makeFakeStore());
    const first = view.getOcclusionMesh();
    expect(first).toBeInstanceOf(OcclusionMesh);
    expect(first.getMesh()).toBe(view.getMesh());
    view.setMeshMode("greedy");
    const second = view.getOcclusionMesh();
    expect(second).not.toBe(first);
    expect(second.getMesh()).toBe(view.getMesh());
    view.dispose();
  });

  // The physics runtime asks every rebuild: it must get the CURRENT
  // occluder's surface, also after a mode change replaced it.
  it("getTriangles follows the current occluder, and is null while empty", () => {
    vi.useFakeTimers();
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    expect(view.getTriangles()).toBeNull();
    for (let i = 0; i < 3; i++) store.push(ray(0.9));
    vi.advanceTimersByTime(300);
    for (const mode of ["greedy", "smooth"] as const) {
      view.setMeshMode(mode);
      const { positions, indices } = view.getTriangles()!;
      const geometry = view.getMesh().geometry;
      expect(positions).toBe(geometry.getAttribute("position").array);
      expect(indices).toBe(geometry.getIndex()!.array);
    }
    view.dispose();
  });

  // The shadow probe re-meshes on demand (the paused replay has no depth
  // stream): it must re-mesh the CURRENT occluder from the grid, the same
  // call a depth refresh makes, without adding a sample.
  it("remesh re-meshes the current occluder from the grid, no sample added", () => {
    const addSample = vi.spyOn(OccupancyGrid.prototype, "addSample");
    const view = createOccupancyView(new THREE.Group(), makeFakeStore());
    view.setMeshMode("greedy");
    const current = view.getOcclusionMesh();
    const before = view.getMesh().geometry;
    view.remesh();
    expect(view.getOcclusionMesh()).toBe(current);
    expect(view.getMesh().geometry).not.toBe(before);
    expect(addSample).not.toHaveBeenCalled();
    view.dispose();
  });

  // The status line's depth diagnostics (r752 first-load report): how many
  // depth samples reached the grid, and when the last one did.
  it("counts the depth samples it folds in and stamps the last one", () => {
    let now = 1000;
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store, {
      now: () => now,
    });
    expect(view.depthStats()).toEqual({ samples: 0, lastSampleAtMs: null });
    store.push(sample);
    now = 1500;
    store.push({ ...sample, timestamp: 2 });
    expect(view.depthStats()).toEqual({ samples: 2, lastSampleAtMs: 1500 });
    view.dispose();
  });

  // The first-visit rebuild (owner report on r753): the Mesh dropdown's
  // path, switching away and back, repaired a missing shadow. `rebuild` is
  // that path without changing the mode: a NEW occluder, same mode and skin,
  // re-meshed from the grid at once, and the old one disposed.
  it("rebuild recreates the occluder in the same mode and re-meshes it", () => {
    vi.useFakeTimers();
    const dispose = vi.spyOn(OcclusionMesh.prototype, "dispose");
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store, {
      meshMode: "smooth",
      debugStyle: "off",
    });
    for (let i = 0; i < 3; i++) store.push(ray(0.9));
    vi.advanceTimersByTime(300);
    // A skin picked since the start is the one a rebuild must keep.
    view.setDebugStyle("matcap");
    const first = view.getOcclusionMesh();
    const firstPositions = vertices(view);
    expect(firstPositions.length).toBeGreaterThan(0);
    const setStyle = vi.spyOn(OcclusionMesh.prototype, "setDebugStyle");
    view.rebuild();
    const second = view.getOcclusionMesh();
    expect(second).not.toBe(first);
    expect(dispose.mock.contexts).toContain(first);
    expect(vertices(view)).toEqual(firstPositions);
    expect(setStyle.mock.contexts).toContain(second);
    expect(setStyle).toHaveBeenLastCalledWith("matcap");
    view.dispose();
  });

  it("detaches the subscription on dispose", () => {
    const addSample = vi.spyOn(OccupancyGrid.prototype, "addSample");
    const store = makeFakeStore();
    const view = createOccupancyView(new THREE.Group(), store);
    view.dispose();
    store.push(sample);
    expect(addSample).not.toHaveBeenCalled();
  });
});
