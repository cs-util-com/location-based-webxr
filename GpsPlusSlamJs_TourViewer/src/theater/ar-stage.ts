/**
 * The AR session of the theater page and its stage: a spot of the floor whose
 * own coordinates every take is recorded and played in.
 *
 * Sidecar: `ar-stage.ts.md`.
 */

import { configureStore } from "@reduxjs/toolkit";
import {
  getArWorldGroup,
  getRenderer,
  initAR,
  registerXrFrameUpdate,
  startHitTestReticle,
} from "gps-plus-slam-app-framework/ar";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import {
  originReset,
  trackingReducer,
  type ResetTransformData,
} from "gps-plus-slam-app-framework/state/tracking-slice";
import { Group, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import type { ArView } from "../ar-edit/ar-view";
import { knownPose } from "./pose-track";
import { createSurfaceAt, type OnScreen } from "./surface-at";
import { createSurfaceBelow } from "./surface-below";

export interface StageFrame {
  /** On the page's clock. */
  readonly timeMs: number;
  /** Seconds since the last frame. */
  readonly dt: number;
  /** The phone, seen from the stage: its floor is at 0, and +z points to where
   *  the person stood as it was placed. `null` while the phone does not know
   *  its place or there is no stage. */
  readonly pose: Pose | null;
}

export interface ArStageHandlers {
  readonly onFrame: (frame: StageFrame) => void;
  /** AR is over. Called once. */
  readonly onEnded: (by: "left" | "page") => void;
  /** The phone found its place anew while there is a stage. `false`: it did
   *  not say by how much it was off, so the stage may have moved. */
  readonly onReset: (isKnown: boolean) => void;
}

export interface ArStage {
  /** What the browser granted. */
  readonly features: readonly string[];
  /** Stands on the stage: its origin, its floor, metres. */
  readonly content: Object3D;
  /** Whether the ring lies on something. */
  hasSurface(): boolean;
  /** The height of the first surface straight below `point`, both seen from
   *  the stage; `null` while none is known. Asked in every frame that may
   *  need it, for the answer comes some frames later; `null` ends that. */
  surfaceBelow(point: Pose["position"] | null): number | null;
  /** What the phone sees, from the stage: +x to the right of the person as it
   *  was placed, its floor at 0. `null` before a first frame and without a
   *  stage. */
  view(): ArView | null;
  /** Where `point` is on the picture; `null` where it is not, and without a
   *  stage. */
  toScreen(point: Pose["position"]): OnScreen | null;
  /** The place on a surface that is seen at `at`, or as high as `elseY` until
   *  one is; `null` when that is nowhere near. Asked in every frame that may
   *  need it; `at` as `null` ends that. */
  surfaceAt(at: OnScreen | null, elseY: number): Pose["position"] | null;
  /** Whether a surface is seen there, or the place is only as high as
   *  `elseY` or as the last one that was. */
  isSurfaceSeen(): boolean;
  /** Puts the stage where the ring is; `false` when that is nowhere. */
  place(): boolean;
  /** Takes it up again. */
  unplace(): void;
}

/** Nearer than this the person says nothing about which way the stage looks,
 *  metres. */
const BESIDE_M = 0.05;
const ONE = new Vector3(1, 1, 1);

const matrixOf = ({ position, rotation }: Pose): Matrix4 =>
  new Matrix4().compose(
    new Vector3(...position),
    new Quaternion(...rotation),
    ONE,
  );

function poseOf(matrix: Matrix4): Pose {
  const p = new Vector3();
  const q = new Quaternion();
  matrix.decompose(p, q, new Vector3());
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** On the floor at `spot`, turned so that +z points to `person`. */
function stageAt(spot: Vector3, person: Vector3): Matrix4 {
  const way = person.clone().sub(spot).setY(0);
  const yaw = way.length() < BESIDE_M ? 0 : Math.atan2(way.x, way.z);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  return new Matrix4().compose(spot, turn, ONE);
}

/** What tells that the phone's coordinates moved. */
function trackingStore(
  onMoved: (by: ResetTransformData | null | undefined) => void,
) {
  const store = configureStore({
    reducer: { tracking: trackingReducer },
    // A pose in every frame: the checks of the development build cost more
    // than the frame.
    middleware: (all) =>
      all({ serializableCheck: false, immutableCheck: false }),
    devTools: false,
  });
  return {
    ...store,
    dispatch(action: { type: string; payload?: unknown }): unknown {
      const result = store.dispatch(action);
      if (originReset.match(action)) onMoved(action.payload);
      return result;
    },
  };
}

/** Starts AR over `overlay`, from within a tap. Rejects when the browser or
 *  the person refuses, and leaves nothing behind. */
export async function openArStage(
  overlay: HTMLElement,
  { onFrame, onEnded, onReset }: ArStageHandlers,
): Promise<ArStage> {
  /** The phone and the stage, both in the phone's own coordinates. */
  let phone: Pose | null = null;
  let stage: Matrix4 | null = null;
  let toStage = new Matrix4();
  const content = new Group();
  content.name = "theater stage";
  content.matrixAutoUpdate = false;
  content.visible = false;

  function setStage(next: Matrix4 | null): void {
    stage = next;
    content.visible = next !== null;
    if (next === null) return;
    toStage = next.clone().invert();
    content.matrix.multiplyMatrices(WEBXR_TO_NUE, next);
    content.matrixWorldNeedsUpdate = true;
  }

  function moved(by: ResetTransformData | null | undefined): void {
    if (stage === null) return;
    if (by) {
      const { position, orientation: rotation } = by;
      // `by` is where the new coordinates begin, in the old ones.
      const back = matrixOf({
        position: [...position],
        rotation: [...rotation],
      }).invert();
      setStage(back.multiply(stage));
    }
    onReset(Boolean(by));
  }

  await initAR(
    overlay,
    {
      enableCameraAccess: false,
      enableCameraTextureAcquisition: false,
      enableDepthSensingFeature: false,
      enableCss3dRenderer: false,
    },
    { requestHitTest: true },
    {
      tracking: { store: trackingStore(moved) },
      onSessionEnd: ({ requestedByApp }) =>
        onEnded(requestedByApp ? "page" : "left"),
    },
  );

  const world = getArWorldGroup()!;
  world.add(content);
  const reticle = startHitTestReticle({ arWorldGroup: world });
  const below = createSurfaceBelow();
  const finger = createSurfaceAt();
  registerXrFrameUpdate((context) => {
    const { pose, dt, elapsed } = context;
    phone = knownPose(pose);
    below.frame(context);
    finger.frame(context);
    const seen =
      phone && stage
        ? poseOf(new Matrix4().multiplyMatrices(toStage, matrixOf(phone)))
        : null;
    onFrame({ timeMs: elapsed * 1000, dt, pose: seen });
  });

  return {
    features: getRenderer()?.xr.getSession()?.enabledFeatures ?? [],
    content,
    hasSurface: () => reticle.isVisible(),
    surfaceBelow(point) {
      if (stage === null || point === null) return below.heightAt(null);
      const y = below.heightAt(new Vector3(...point).applyMatrix4(stage));
      return y === null
        ? null
        : y - new Vector3().setFromMatrixPosition(stage).y;
    },
    view() {
      const camera = finger.camera();
      if (stage === null || camera === null) return null;
      const { x, y, z } = camera.eye.clone().applyMatrix4(toStage);
      return {
        viewProjection: camera.on.clone().multiply(stage).toArray(),
        eye: { x, y, z },
        widthPx: overlay.clientWidth,
        heightPx: overlay.clientHeight,
      };
    },
    toScreen(point) {
      if (stage === null) return null;
      return finger.toScreen(new Vector3(...point).applyMatrix4(stage));
    },
    surfaceAt(at, elseY) {
      if (stage === null || at === null) {
        finger.placeAt(null, 0);
        return null;
      }
      const floorY = new Vector3().setFromMatrixPosition(stage).y;
      const place = finger.placeAt(at, floorY + elseY);
      return place && place.applyMatrix4(toStage).toArray();
    },
    isSurfaceSeen: () => finger.isSeen(),
    place() {
      if (phone === null || !reticle.isVisible()) return false;
      const spot = world
        .worldToLocal(reticle.getWorldPosition(new Vector3()))
        .applyMatrix4(WEBXR_TO_NUE.clone().invert());
      setStage(stageAt(spot, new Vector3(...phone.position)));
      return true;
    },
    unplace: () => setStage(null),
  };
}
