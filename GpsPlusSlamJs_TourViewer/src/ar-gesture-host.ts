/**
 * What the creator's page hands to the fingers' edits in AR, and nothing
 * else of it: types only. They stand outside `ar-edit/` so that the page can
 * name them without reaching that folder, which imports the desktop editor's
 * write rules and is loaded only when a creator edits.
 *
 * @see ar-gesture-host.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import type { ArPoseChange } from "./ar-pose-write.js";
import type { GesturePoseKind, PoseEditOutcome } from "./object-editing.js";
import type { SettleAlignmentInput, VisitPlacement } from "./visit-settle.js";

/** An item of the tour with all that says where it is drawn now. */
export interface DrawnItemInput extends Pick<
  SettleAlignmentInput,
  "visit" | "alignment" | "zero"
> {
  readonly object: TourObject;
  /** Its AR placement; one of an earlier visit counts as none. */
  readonly placement?: VisitPlacement | undefined;
  /** The alignment of the code whose frame an item standing at its geo
   *  hangs in now (`CreatorPreviews.drawnThrough`); absent or null: it is
   *  drawn plainly, through the visit's own `alignment`. */
  readonly drawnThrough?: readonly number[] | null;
}

/** What the scanned mesh shows at a screen point: x east, y up, z south of
 *  the odometry; `up` is how far its surface faces upwards (1: level). */
interface SurfaceHit {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly up: number;
}

/** The mesh under a screen point (x and y from -1 to 1, y up); null with
 *  none there. */
export type SurfaceAt = (ndc: {
  readonly x: number;
  readonly y: number;
}) => SurfaceHit | null;

/** What the gestures' writer needs of the page (`CreatorSetup.gestures`). */
export interface ArGestureWriteHost {
  /** The item as it stands now, or null outside a session and for one that
   *  is gone. */
  readonly drawn: (id: string) => DrawnItemInput | null;
  /** Whether a finger's edit of the item is refused now; says why. */
  readonly refuses: (id: string, kind: GesturePoseKind | "size") => boolean;
  readonly editPose: (
    id: string,
    change: ArPoseChange,
    kind: GesturePoseKind,
  ) => PoseEditOutcome;
}
