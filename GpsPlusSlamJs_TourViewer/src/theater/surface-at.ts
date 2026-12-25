/**
 * Where a finger on the picture points to in the room: on the surface that
 * is seen there. The phone may move meanwhile.
 *
 * Sidecar: `surface-at.ts.md`.
 */

import { Matrix4, Quaternion, Vector3 } from "three";
import {
  createHitFollower,
  type FrameContext,
  type HitContext,
} from "./hit-follower";

/** A place on the picture: -1 to 1 from left to right and from below to
 *  above. */
export interface OnScreen {
  readonly x: number;
  readonly y: number;
}

/** The camera of a frame, in the phone's own coordinates. */
export interface SeenThrough {
  readonly eye: Vector3;
  /** From the room onto the picture. */
  readonly on: Matrix4;
}

interface SurfaceAt {
  /** Every frame of AR. */
  frame(context: HitContext & Pick<FrameContext, "pose">): void;
  /** The camera of the last frame that had one. */
  camera(): SeenThrough | null;
  /** Where `point`, in the phone's own coordinates, is on the picture; `null`
   *  behind the phone, and while it does not know its place. */
  toScreen(point: Vector3): OnScreen | null;
  /** What is at `at`, in the phone's own coordinates: on the surface that was
   *  seen there last, or as high as `elseY` before one was. `null` when that
   *  is nowhere near. Asked in every frame that needs it; `at` as `null` ends
   *  that and forgets the surface. */
  placeAt(at: OnScreen | null, elseY: number): Vector3 | null;
  /** Whether a surface to stand on is seen where was asked last, or was a
   *  moment ago: a finger that moves is answered some frames late. */
  isSeen(): boolean;
}

/** Rays less far apart than this are one question, radians: a centimetre at
 *  a metre and a half. */
const SAME_RAY_RAD = 0.007;
/** A surface to stand on is this level: up to 37 degrees. The side of a table
 *  is none. */
const LEVEL = 0.8;
/** A surface that was not seen in so many frames is not there: a third of a
 *  second, longer than an answer takes. */
const GONE_FRAMES = 20;
/** Further away nobody aims, metres. */
const REACH_M = 6;

const UP = new Vector3(0, 1, 0);

interface Lens extends SeenThrough {
  /** From the picture into the room. */
  readonly out: Matrix4;
  /** From the room to the phone. */
  readonly toPhone: Matrix4;
}

function lensOf(pose: FrameContext["pose"]): Lens | null {
  const view = pose?.views?.[0];
  if (!pose || !view) return null;
  const camera = new Matrix4().fromArray(view.transform.matrix);
  const projection = new Matrix4().fromArray(view.projectionMatrix);
  return {
    eye: new Vector3().setFromMatrixPosition(camera),
    out: camera.clone().multiply(projection.clone().invert()),
    on: projection.clone().multiply(camera.clone().invert()),
    toPhone: new Matrix4().fromArray(pose.transform.matrix).invert(),
  };
}

export function createSurfaceAt(): SurfaceAt {
  let viewer: Promise<XRSpace> | null = null;
  let askedOf: FrameContext["session"] | null = null;
  /** The rays hang on the phone, so that a finger that rests while the phone
   *  moves is one question. */
  const follower = createHitFollower(
    ({ session }) => {
      if (viewer === null || askedOf !== session) {
        askedOf = session;
        viewer = session.requestReferenceSpace("viewer");
        // The next question asks for it again.
        viewer.catch(() => (viewer = null));
      }
      return viewer;
    },
    (a, b) =>
      a.way.angleTo(b.way) < SAME_RAY_RAD &&
      a.from.distanceTo(b.from) < SAME_RAY_RAD,
  );
  let lens: Lens | null = null;
  let wanted: OnScreen | null = null;
  let seenY: number | null = null;
  /** Frames since a surface was seen. */
  let unseen = Infinity;

  /** From the eye through `at`, one metre long. */
  const wayTo = ({ eye, out }: Lens, at: OnScreen): Vector3 =>
    new Vector3(at.x, at.y, 0.5).applyMatrix4(out).sub(eye).normalize();

  return {
    frame(context) {
      lens = lensOf(context.pose) ?? lens;
      if (wanted === null || lens === null || !context.pose) return;
      const { eye, toPhone } = lens;
      const ray = {
        from: eye.clone().applyMatrix4(toPhone),
        way: wayTo(lens, wanted).transformDirection(toPhone),
      };
      unseen += 1;
      const hit = follower.frame(ray, context);
      if (hit === null) return;
      const { position, orientation: o } = hit.transform;
      const up = UP.clone().applyQuaternion(new Quaternion(o.x, o.y, o.z, o.w));
      if (up.y < LEVEL) return;
      seenY = position.y;
      unseen = 0;
    },
    camera: () => lens,
    toScreen(point) {
      if (lens === null) return null;
      const { x, y, z } = point.clone().applyMatrix4(lens.on);
      // Behind the eye the depth is out of its range.
      return z < -1 || z > 1 ? null : { x, y };
    },
    placeAt(at, elseY) {
      wanted = at;
      if (at === null) {
        follower.end();
        seenY = null;
        unseen = Infinity;
      }
      if (at === null || lens === null) return null;
      const { eye } = lens;
      const way = wayTo(lens, at);
      const down = (seenY ?? elseY) - eye.y;
      // Beside or above the surface there is no such place.
      if (down * way.y <= 0) return null;
      const place = way.multiplyScalar(down / way.y);
      return place.length() > REACH_M ? null : place.add(eye);
    },
    isSeen: () => unseen < GONE_FRAMES,
  };
}
