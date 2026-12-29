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
import type { MeshNow } from "./figure-lead";
import { roomCameraOf } from "./room-camera";
import { createRoomDepth, movedTriangles } from "./room-depth";
import { createRoomMesh, type Triangles } from "./room-mesh";
import { createStageAim, stageAt, yawTo, type FloorPoint } from "./stage-aim";
import { createSurfaceBelow } from "./surface-below";

export interface StageFrame {
  /** On the page's clock. */
  readonly timeMs: number;
  /** Seconds since the last frame. */
  readonly dt: number;
  /** The phone, seen from the stage: its floor is at 0, and +z points to where
   *  the person stood as it was placed. `null` while the phone does not know
   *  its place or there is no stage, and while a place is looked for. */
  readonly pose: Pose | null;
  /** The phone, seen from where the stage would lie; `null` while no place is
   *  looked for or none is found. */
  readonly aimed: Pose | null;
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
  /** From now on depth is read and the mesh of the room built from it, or not
   *  any more: what was built stays. Does nothing on a phone that gives no
   *  depth. Never throws. */
  readRoom(isRead: boolean): void;
  /** That mesh, seen from the stage; `null` while there is none. */
  room(): MeshNow | null;
  /** What the phone sees, from the stage: +x to the right of the person as it
   *  was placed, its floor at 0. `null` before a first frame and without a
   *  stage. */
  view(): ArView | null;
  /** Looks for a place: what stands on the stage is seen at the ring, turned
   *  to the person, with `middle` on it. Asked again it goes on from where it
   *  is. `null`: nothing is seen, for the middle is not known. The stage that
   *  there is stays where it is until `place`. */
  aim(middle: FloorPoint | null): void;
  /** Puts the stage where it is seen, or else where the ring is; `false` when
   *  that is nowhere. */
  place(): boolean;
  /** Looks for no other place: the stage is seen where it was. */
  stay(): void;
  /** Takes it up again. */
  unplace(): void;
}

const ONE = new Vector3(1, 1, 1);

const matrixOf = ({ position, rotation }: Pose): Matrix4 =>
  new Matrix4().compose(
    new Vector3(...position),
    new Quaternion(...rotation),
    ONE,
  );

/** How high a stage lies, in the phone's own coordinates. */
const floorOf = (stage: Matrix4): number =>
  new Vector3().setFromMatrixPosition(stage).y;

function poseOf(matrix: Matrix4): Pose {
  const p = new Vector3();
  const q = new Quaternion();
  matrix.decompose(p, q, new Vector3());
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** The store AR reports its poses to; it tells when the phone's coordinates
 *  moved. */
export function trackingStore(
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
 *  the person refuses, and leaves nothing behind. `asksDepth`: for
 *  `readRoom`. A phone without depth starts all the same. */
export async function openArStage(
  overlay: HTMLElement,
  { onFrame, onEnded, onReset }: ArStageHandlers,
  asksDepth = false,
): Promise<ArStage> {
  /** The phone and the stage, both in the phone's own coordinates. */
  let phone: Pose | null = null;
  let stage: Matrix4 | null = null;
  let toStage = new Matrix4();
  /** While a place is looked for, and where the stage would lie. */
  let looking: { readonly middle: FloorPoint | null } | null = null;
  let tried: Matrix4 | null = null;
  const aim = createStageAim();
  const depth = createRoomDepth();
  let hasDepth = asksDepth;
  /** What was built last, and since when. */
  let mesh: { readonly of: Triangles; readonly builtS: number } | null = null;
  /** The same from the stage, made only when it is asked for. */
  let seenMesh: (MeshNow & { of: Triangles; at: Matrix4 }) | null = null;
  const content = new Group();
  content.name = "theater stage";
  content.matrixAutoUpdate = false;
  content.visible = false;

  /** What stands on the stage is seen there; `null`: nowhere. */
  function show(at: Matrix4 | null): void {
    content.visible = at !== null;
    if (at === null) return;
    content.matrix.multiplyMatrices(WEBXR_TO_NUE, at);
    content.matrixWorldNeedsUpdate = true;
  }
  function setStage(next: Matrix4 | null): void {
    stage = next;
    if (next !== null) toStage = next.clone().invert();
    looking = tried = null;
    aim.drop();
    show(next);
  }
  /** Shows where the stage would lie. */
  function tryAt(next: Matrix4 | null): void {
    tried = next;
    if (next === null) aim.drop();
    show(next);
  }
  const phoneFrom = (at: Matrix4 | null): Pose | null =>
    phone && at ? poseOf(at.clone().invert().multiply(matrixOf(phone))) : null;

  /** The ring, in the phone's own coordinates; `null` when it is nowhere. */
  function ringSpot(): Vector3 | null {
    if (!reticle.isVisible()) return null;
    return world
      .worldToLocal(reticle.getWorldPosition(new Vector3()))
      .applyMatrix4(WEBXR_TO_NUE.clone().invert());
  }

  function lookFor({ middle }: NonNullable<typeof looking>, dt: number): void {
    const ring = ringSpot();
    if (middle === null || ring === null || phone === null) return tryAt(null);
    const { spot, yaw } = aim.follow(ring, new Vector3(...phone.position), dt);
    tryAt(stageAt(spot, yaw, middle));
  }

  /** The same place in the room, in the phone's new coordinates. */
  function moveBack(back: Matrix4 | null): void {
    if (stage !== null && back !== null) {
      stage = back.clone().multiply(stage);
      toStage = stage.clone().invert();
    }
    if (looking === null) return show(stage);
    const aimedAt = back && aim.moveBy(back);
    const { middle } = looking;
    tryAt(aimedAt && middle && stageAt(aimedAt.spot, aimedAt.yaw, middle));
  }

  function moved(by: ResetTransformData | null | undefined): void {
    let back: Matrix4 | null = null;
    if (by) {
      const { position, orientation: rotation } = by;
      // `by` is where the new coordinates begin, in the old ones.
      back = matrixOf({
        position: [...position],
        rotation: [...rotation],
      }).invert();
    }
    moveBack(back);
    depth.moved(back);
    // Its height is that of the old coordinates.
    below.heightAt(null);
    if (stage !== null) onReset(Boolean(by));
  }

  await initAR(
    overlay,
    {
      enableCameraAccess: false,
      enableCameraTextureAcquisition: false,
      // An optional feature: a phone or a person that refuses it has AR too.
      enableDepthSensingFeature: asksDepth,
      enableCss3dRenderer: false,
    },
    { requestHitTest: true },
    {
      tracking: { store: trackingStore(moved) },
      ...(asksDepth && { depth: { onCaptured: depth.onCaptured } }),
      onSessionEnd({ requestedByApp }) {
        depth.release();
        onEnded(requestedByApp ? "page" : "left");
      },
    },
  );

  const features = getRenderer()?.xr.getSession()?.enabledFeatures;
  if (features?.includes("depth-sensing") === false) hasDepth = false;
  const world = getArWorldGroup()!;
  world.add(content);
  const reticle = startHitTestReticle({ arWorldGroup: world });
  const below = createSurfaceBelow();
  /** Of the last frame that had one. */
  let camera: ReturnType<typeof roomCameraOf> = null;
  registerXrFrameUpdate((context) => {
    const { pose, dt, elapsed } = context;
    phone = knownPose(pose);
    below.frame(context);
    camera = roomCameraOf(pose) ?? camera;
    if (looking !== null) lookFor(looking, dt);
    const built = depth.triangles();
    if (built !== (mesh?.of ?? null)) {
      mesh = built && { of: built, builtS: elapsed };
    }
    onFrame({
      ...{ timeMs: elapsed * 1000, dt },
      pose: looking === null ? phoneFrom(stage) : null,
      aimed: phoneFrom(tried),
    });
  });

  return {
    features: features ?? [],
    content,
    hasSurface: () => reticle.isVisible(),
    surfaceBelow(point) {
      if (stage === null || point === null) return below.heightAt(null);
      const y = below.heightAt(new Vector3(...point).applyMatrix4(stage));
      return y === null ? null : y - floorOf(stage);
    },
    readRoom(isRead) {
      if (!hasDepth) return;
      try {
        depth.read(isRead);
      } catch {
        // The figure is led without a mesh.
        hasDepth = false;
      }
    },
    room() {
      if (stage === null || mesh === null) return null;
      if (seenMesh?.of !== mesh.of || seenMesh.at !== toStage) {
        const room = createRoomMesh(movedTriangles(mesh.of, toStage));
        seenMesh = { ...mesh, room, at: toStage };
      }
      return seenMesh;
    },
    view() {
      if (stage === null || camera === null || looking !== null) return null;
      const { x, y, z } = camera.eye.clone().applyMatrix4(toStage);
      return {
        viewProjection: camera.on.clone().multiply(stage).toArray(),
        eye: { x, y, z },
        widthPx: overlay.clientWidth,
        heightPx: overlay.clientHeight,
      };
    },
    aim(middle) {
      const isSame = looking?.middle?.every((v, i) => v === middle?.[i]);
      if (isSame && middle !== null) return;
      looking = { middle };
      // Until the next frame nothing is seen in a place of before.
      tryAt(null);
    },
    place() {
      if (looking !== null && looking.middle !== null) {
        if (tried === null) return false;
        setStage(tried);
        return true;
      }
      const spot = ringSpot();
      if (phone === null || spot === null) return false;
      setStage(stageAt(spot, yawTo(spot, new Vector3(...phone.position))));
      return true;
    },
    stay: () => setStage(stage),
    unplace: () => setStage(null),
  };
}
