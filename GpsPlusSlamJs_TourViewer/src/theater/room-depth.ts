/**
 * The mesh of the room, built from the phone's depth while somebody needs it,
 * in the phone's own coordinates.
 *
 * Sidecar: `room-depth.ts.md`.
 */

import {
  getArWorldGroup,
  startDepthCapture,
  stopDepthCapture,
} from "gps-plus-slam-app-framework/ar";
import {
  createEnvironmentMesh,
  type EnvironmentMesh,
} from "gps-plus-slam-app-framework/ar/environment-mesh";
import { MESH_DEPTH } from "gps-plus-slam-app-framework/ar/mesh-surface";
import {
  subscribeReplayOccupancy,
  type DepthSampleStore,
} from "gps-plus-slam-app-framework/state/replay-occupancy-subscriber";
import type { DepthSample } from "gps-plus-slam-app-framework/types/ar-types";
import { createOccluderMeshWorker } from "gps-plus-slam-app-framework/visualization/occluder-mesh-worker-client";
import { Vector3, type Matrix4 } from "three";
import type { Triangles } from "./room-mesh";

export interface RoomDepth {
  /** Takes the samples of the session: a callback for `initAR`. */
  readonly onCaptured: (sample: DepthSample) => void;
  /** While AR runs: reads depth and builds the mesh, or stops. What was built
   *  stays, and is built on. */
  read(isRead: boolean): void;
  /** What is built by now, the same object until there is more; `null` while
   *  there is nothing. */
  triangles(): Triangles | null;
  /** The phone's coordinates are others now: `back` leads from the old ones to
   *  them. `null`: nobody knows, and the mesh is gone. */
  moved(back: Matrix4 | null): void;
  /** Lets go of everything: AR is over. */
  release(): void;
}

/** Mesh around the phone, metres: a room, not a flat. */
const AROUND_M = 4;
/** The mesh is built anew at most so often, milliseconds. A step slower than
 *  the pace of the depth, faster than a cursor's: a figure stands on it. */
const REMESH_MS = 500;

/** `triangles` where `by` puts them. */
export function movedTriangles(
  { positions, indices }: Triangles,
  by: Matrix4,
): Triangles {
  const moved = new Float32Array(positions.length);
  const p = new Vector3();
  for (let i = 0; i < moved.length; i += 3) {
    p.fromArray(positions, i).applyMatrix4(by).toArray(moved, i);
  }
  return { positions: moved, indices };
}

function joined(a: Triangles | null, b: Triangles | null): Triangles | null {
  if (a === null || b === null) return a ?? b;
  const positions = new Float32Array(a.positions.length + b.positions.length);
  positions.set(a.positions);
  positions.set(b.positions, a.positions.length);
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices);
  const first = a.positions.length / 3;
  for (let i = 0; i < b.indices.length; i++) {
    indices[a.indices.length + i] = first + b.indices[i]!;
  }
  return { positions, indices };
}

/** Hands the samples on in the shape that the framework's feed listens to. */
function depthStore() {
  let latestDepthSample: DepthSample | null = null;
  const listeners = new Set<() => void>();
  const store: DepthSampleStore = {
    getState: () => ({ recording: { latestDepthSample } }),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    store,
    take: (sample: DepthSample): void => {
      latestDepthSample = sample;
      for (const listener of listeners) listener();
    },
  };
}

const buildFrom = (store: DepthSampleStore): EnvironmentMesh =>
  createEnvironmentMesh({
    parent: getArWorldGroup()!,
    // Whoever wants to see it draws it.
    mesh: {
      ...{ meshMode: "smooth", debugStyle: "off" },
      ...{ radiusM: AROUND_M, occlude: false },
    },
    createWorker: () =>
      createOccluderMeshWorker(
        () =>
          new Worker(
            new URL("../workers/occlusion-mesher.worker.ts", import.meta.url),
            { type: "module" },
          ),
      ),
    feed: (grid, sink) =>
      subscribeReplayOccupancy({
        store,
        grid,
        onRefresh: (pose) => sink.refresh(grid, pose),
        refreshIntervalMs: REMESH_MS,
      }),
  });

export function createRoomDepth(): RoomDepth {
  const { store, take } = depthStore();
  let mesh: EnvironmentMesh | null = null;
  let isReading = false;
  /** From before the phone's coordinates became others. The grid cannot be
   *  moved: it begins anew, and this stays beside it. */
  let before: Triangles | null = null;
  /** What `all` was made with. */
  let own: ArrayLike<number> | null = null;
  let all: Triangles | null = null;

  function triangles(): Triangles | null {
    const now = mesh?.occlusionMesh().getTriangles() ?? null;
    const positions = now?.positions ?? null;
    if (positions !== own) {
      own = positions;
      all = joined(before, now);
    }
    return all;
  }

  return {
    onCaptured: take,
    read(isRead) {
      if (isRead === isReading) return;
      isReading = isRead;
      if (!isRead) return stopDepthCapture();
      mesh ??= buildFrom(store);
      startDepthCapture(MESH_DEPTH);
    },
    triangles,
    moved(back) {
      const was = triangles();
      mesh?.clear();
      own = null;
      all = before = was && back && movedTriangles(was, back);
    },
    release() {
      mesh?.dispose();
      mesh = before = own = all = null;
      isReading = false;
    },
  };
}
