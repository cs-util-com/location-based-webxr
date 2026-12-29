/**
 * AR for the puppet page: the phone's place in each frame and the mesh of the
 * room, built from the phone's depth, both in the phone's own coordinates.
 *
 * Sidecar: `puppet-ar.ts.md`.
 */

import {
  getArWorldGroup,
  initAR,
  registerXrFrameUpdate,
  startDepthCapture,
} from "gps-plus-slam-app-framework/ar";
import { createEnvironmentMesh } from "gps-plus-slam-app-framework/ar/environment-mesh";
import { MESH_DEPTH } from "gps-plus-slam-app-framework/ar/mesh-surface";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import {
  subscribeReplayOccupancy,
  type DepthSampleStore,
} from "gps-plus-slam-app-framework/state/replay-occupancy-subscriber";
import type { DepthSample } from "gps-plus-slam-app-framework/types/ar-types";
import { createOccluderMeshWorker } from "gps-plus-slam-app-framework/visualization/occluder-mesh-worker-client";
import type { Object3D } from "three";
import { trackingStore } from "../../theater/ar-stage";
import { knownPose } from "../../theater/pose-track";
import type { Triangles } from "../../theater/room-mesh";

export interface PuppetArHandlers {
  /** `null`: the phone does not know its place. */
  readonly onFrame: (timeS: number, dt: number, phone: Pose | null) => void;
  readonly onRoom: (triangles: Triangles) => void;
  /** The phone found its place anew: every place from before is another. */
  readonly onReset: () => void;
  /** This phone gives no depth, so there will be no mesh. */
  readonly onNoDepth: () => void;
  readonly onEnded: () => void;
}

/** Mesh around the phone, metres: a room, not a flat. */
const AROUND_M = 4;
/** The mesh is built anew at most so often, milliseconds. A step slower than
 *  the pace of the depth, faster than the cursor's: the figure stands on it. */
const REMESH_MS = 500;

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

/** Starts AR over `overlay`, from within a tap, and shows `content` in it.
 *  Rejects when the browser or the person refuses, and leaves nothing
 *  behind. */
export async function openPuppetAr(
  overlay: HTMLElement,
  content: Object3D,
  handlers: PuppetArHandlers,
): Promise<void> {
  const depth = depthStore();
  let release = (): void => undefined;
  let forget = (): void => undefined;
  await initAR(
    overlay,
    {
      enableCameraAccess: false,
      enableCameraTextureAcquisition: false,
      enableDepthSensingFeature: true,
      enableCss3dRenderer: false,
    },
    {},
    {
      tracking: { store: trackingStore(() => forget()) },
      depth: { onCaptured: depth.take, onUnavailable: handlers.onNoDepth },
      onSessionEnd() {
        release();
        handlers.onEnded();
      },
    },
  );

  const world = getArWorldGroup()!;
  content.matrixAutoUpdate = false;
  content.matrix.copy(WEBXR_TO_NUE);
  content.matrixWorldNeedsUpdate = true;
  world.add(content);
  const mesh = createEnvironmentMesh({
    parent: world,
    // Drawn by the page itself.
    mesh: {
      ...{ meshMode: "smooth", debugStyle: "off" },
      ...{ radiusM: AROUND_M, occlude: false },
    },
    createWorker: () =>
      createOccluderMeshWorker(
        () =>
          new Worker(
            new URL(
              "../../workers/occlusion-mesher.worker.ts",
              import.meta.url,
            ),
            { type: "module" },
          ),
      ),
    feed: (grid, sink) =>
      subscribeReplayOccupancy({
        store: depth.store,
        grid,
        onRefresh: (pose) => sink.refresh(grid, pose),
        refreshIntervalMs: REMESH_MS,
      }),
  });
  release = () => {
    mesh.dispose();
    content.removeFromParent();
  };
  forget = () => {
    mesh.clear();
    handlers.onReset();
  };
  startDepthCapture(MESH_DEPTH);

  let shown: Float32Array | null = null;
  registerXrFrameUpdate(({ pose, dt, elapsed }) => {
    const triangles = mesh.occlusionMesh().getTriangles();
    if (triangles !== null && triangles.positions !== shown) {
      shown = triangles.positions;
      handlers.onRoom(triangles);
    }
    handlers.onFrame(elapsed, dt, knownPose(pose));
  });
}
