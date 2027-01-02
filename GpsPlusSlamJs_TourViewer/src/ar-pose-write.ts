/**
 * The one way an edit in AR writes an item's pose: a move, a turn or a
 * lift of an item the creator sees through the camera.
 *
 * WHY ONE. An item placed in the running visit stands at an odometry
 * placement, and the visit's settle rebuilds its geo from it at the end: a
 * pose written to the geo alone is lost there. And the geo is not the
 * placement through the alignment in hand, but through the one the settle
 * goes through (`settleAlignment`, corrected once this visit saw a stored
 * code); an edit composed through the raw alignment lands off by the
 * correction, up to metres and tens of degrees. Both halves are written
 * here, together.
 *
 * Which views stand in the world and which of them turn is the placement
 * rows' to say (`placement/placement-rows.ts`), never a kind tested here.
 *
 * Pure: the caller writes the result into the tour document
 * (`creator-document.ts` `move`).
 *
 * @see ar-pose-write.ts.md
 */

import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { Quaternion } from "three";

import {
  headingOfGeo,
  liftedGeo,
  turnedGeo,
} from "./placement/geo-pose-rules.js";
import { withGround } from "./placement/item-ground.js";
import { blockPlacement, turnsWithPose } from "./placement/placement-rows.js";
import { hasStationPoints } from "./station-points.js";
import {
  intoOdometry,
  throughAlignment,
  type NuePose,
} from "./visit-anchoring.js";
import { drawnInVisit } from "./visit-drawn-pose.js";
import {
  planMove,
  settleAlignment,
  type PoseSource,
  type SettleAlignmentInput,
  type SettleChoice,
  type VisitPlacement,
} from "./visit-settle.js";

/** What an edit in AR changes. */
export type ArPoseChange =
  /** It goes to this spot (odometry-NUE: the ring) and keeps its facing. */
  | { readonly to: Pick<NuePose, "position"> }
  /** It turns about up where it stands, clockwise seen from above. */
  | { readonly turnDeg: number }
  /** It rises (sinks when negative) where it stands. `groundM`: how high over
   *  its new pose the ground stands that it is in from now on (the record's
   *  `groundM`), null or absent for one that is in none. */
  | { readonly liftM: number; readonly groundM?: number | null };

/** An edit's two halves, written together. */
export interface ArPoseWrite {
  readonly object: TourObject;
  /** The placement to give it; null when the edit changes the geo alone, of
   *  an item that stands there: it keeps the placement it has, if any. */
  readonly placement: VisitPlacement | null;
  /** The placement it has says no more where it faces, and goes. */
  readonly unplaced?: true;
  /** What the geo went through; null for an edit of the geo itself. */
  readonly choice: SettleChoice | null;
}

/** `q` turned `deg` clockwise (seen from above) about up, the turn first
 *  in the world: the convention of `turnedGeo`. An alignment turns only
 *  about up, so the turn is the same in odometry. */
function turnedAboutUp(
  q: NuePose["rotation"],
  deg: number,
): NuePose["rotation"] {
  const half = (-deg * Math.PI) / 360;
  const { x, y, z, w } = new Quaternion(0, Math.sin(half), 0, Math.cos(half))
    .multiply(new Quaternion(...q))
    .normalize();
  return [x, y, z, w];
}

/** The odometry rotation an item at `position` is drawn with to stand as
 *  `facing` (GPS-world) says, through `alignment`; the identity when it
 *  cannot be taken back. */
function drawnFacing(
  facing: NuePose["rotation"],
  position: NuePose["position"],
  alignment: readonly number[],
): NuePose["rotation"] {
  const world = throughAlignment(
    { position, rotation: [0, 0, 0, 1] },
    alignment,
  );
  const local =
    world === null
      ? null
      : intoOdometry(
          { position: world.position, rotation: [...facing] },
          alignment,
        );
  return local?.rotation ?? [0, 0, 0, 1];
}

/**
 * An edit in AR of `object`, whose placement is `placement` (absent, or of
 * an earlier visit: it stands at its geo).
 *
 * - A move always gives it a placement in this visit. Its facing stays
 *   what it was: the room's when its placement in this visit says so
 *   (its odometry rotation goes along), else its own geo heading.
 * - A turn is made by eye against the room, so it makes the facing the
 *   room's: the facing as drawn now, turned.
 * - A lift changes the height only.
 * - An item that stands at its geo is lifted there, by the difference. A
 *   turn leaves it at its geo as well, but is made against the room: drawn
 *   plainly, the item gets a placement of its heading alone, which the
 *   settle turns with the room. In a code's frame it is drawn in the tour's
 *   own coordinates, and the turn changes its geo: the heading seen there
 *   stays, whichever code the visit is settled through.
 *
 * @returns null when nothing can be written: a view the world does not
 *   show, a turn of an item whose turn does not show, a change that is no finite
 *   number, or (with a placement to write) no alignment or zero to
 *   convert through.
 */
export function writeArPose(
  input: SettleAlignmentInput & {
    readonly object: TourObject;
    readonly placement?: VisitPlacement | undefined;
    /** The code's frame it hangs in while it stands at its geo
     *  (`DrawnItemInput`); absent or null: none, it is drawn plainly. */
    readonly drawnThrough?: readonly number[] | null;
    /** The odometry frame now (`selectOdometryFrameMoves`); absent: a Move
     *  keeps no drawn turn (`VisitPlacement.hungTurnIn`). */
    readonly odometryFrame?: number;
    readonly change: ArPoseChange;
  },
): ArPoseWrite | null {
  const { object, change, visit } = input;
  const row = blockPlacement(object.kind, object.view);
  if (row?.posed !== true) return null;
  const placement =
    input.placement?.visit === visit ? input.placement : undefined;

  // Asked once, when the visit first places the item: what it gets later
  // is made from where it stands in this visit.
  const pointsStay =
    placement === undefined ? hasStationPoints(object) : placement.pointsStay;

  const written = (
    local: NuePose,
    source: PoseSource,
    item: TourObject = object,
    hungTurnIn?: number,
  ): ArPoseWrite | null => {
    const planned = planMove({ ...input, object: item, local, ...source });
    if (planned === null) return null;
    const { object: after, ...choice } = planned;
    return {
      object: after,
      placement: {
        visit,
        local,
        ...source,
        ...(pointsStay === true ? { pointsStay } : {}),
        ...(hungTurnIn === undefined ? {} : { hungTurnIn }),
      },
      choice,
    };
  };

  if ("to" in change) {
    const { position } = change.to;
    if (placement?.facing === "room") {
      const { rotation } = placement.local;
      return written({ position, rotation }, { facing: "room" });
    }
    const frame = input.odometryFrame;
    if (placement?.hungTurnIn !== undefined && placement.hungTurnIn === frame) {
      // Beside another code its heading would be drawn through that one: the
      // item would turn under the finger by what the two codes disagree.
      const { rotation } = placement.local;
      return written({ position, rotation }, { facing: "geo" }, object, frame);
    }
    const choice = settleAlignment(input);
    if (choice === null) return null;
    // Drawn as the geo faces, in every view: the station's frame is hung
    // from this rotation and the geo's, and would hang askew if they
    // differed.
    const { geo } = object;
    const facing =
      geo.rotation ?? turnedAboutUp([0, 0, 0, 1], headingOfGeo(geo));
    // Through the frame it hung in, so letting go does not turn it.
    const hung = input.drawnThrough ?? null;
    const through = hung ?? choice.alignment;
    const rotation = drawnFacing(facing, position, through);
    return written(
      { position, rotation },
      { facing: "geo" },
      object,
      hung === null ? undefined : frame,
    );
  }
  if ("turnDeg" in change) {
    const { turnDeg } = change;
    if (!Number.isFinite(turnDeg) || !turnsWithPose(object)) return null;
    const atGeo = placement === undefined || placement.place === "geo";
    const through = input.drawnThrough ?? null;
    if (atGeo && through !== null) {
      // A turn this visit gave it before is the room's: as seen there.
      const seen = placement && throughAlignment(placement.local, through);
      const geo = turnedGeo(
        seen ? { ...object.geo, rotation: [...seen.rotation] } : object.geo,
        turnDeg,
      );
      const turned = { object: { ...object, geo }, choice: null };
      return placement === undefined
        ? { ...turned, placement: null }
        : { ...turned, placement: null, unplaced: true };
    }
    const drawn = drawnInVisit(input);
    if (drawn === null) return null;
    const { position, rotation } = drawn;
    return written(
      { position, rotation: turnedAboutUp(rotation, turnDeg) },
      atGeo ? { facing: "room", place: "geo" } : { facing: "room" },
    );
  }
  const { liftM, groundM } = change;
  if (!Number.isFinite(liftM)) return null;
  const geo = liftedGeo(object.geo, liftM);
  const lifted = { ...withGround(object, groundM ?? null), geo };
  if (placement === undefined || placement.place === "geo") {
    return { object: lifted, placement: null, choice: null };
  }
  const [north, up, east] = placement.local.position;
  return written(
    { ...placement.local, position: [north, up + liftM, east] },
    { facing: placement.facing },
    lifted,
    placement.hungTurnIn,
  );
}
