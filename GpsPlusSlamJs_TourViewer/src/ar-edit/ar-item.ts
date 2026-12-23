/**
 * An item of the tour as the AR gestures see it: where it stands and faces
 * in the numbers of `ar-gesture.ts`, its size with its bounds, and which of
 * the ring's knob, the ring's dots and the height handle it has.
 *
 * The pose is the one the item is DRAWN at, so nothing jumps when a finger
 * takes it. What an item can do is its placement row's to say
 * (`placement/placement-rows.ts`); no kind is named here.
 *
 * Pure.
 *
 * @see ar-item.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { objectPoseNue } from "../content-placement.js";
import type { DotBounds, WorldPoint } from "../editor3d/gizmo-maths.js";
import { headingOfGeo } from "../placement/geo-pose-rules.js";
import {
  blockPlacement,
  extentOf,
  movesWithPose,
  turnsWithPose,
  writesBlockNumber,
} from "../placement/placement-rows.js";
import { intoOdometry, type NuePose } from "../visit-anchoring.js";
import {
  settleAlignment,
  type SettleAlignmentInput,
  type VisitPlacement,
} from "../visit-settle.js";
import type { ArItemPose } from "./ar-gesture.js";

/** The size the ring is laid out for where an item has none of its own. */
const NO_SIZE_M = 1;

export interface ArItem {
  /** Where it stands: x east, y up, z south, of the odometry. */
  readonly foot: WorldPoint;
  /** Degrees clockwise from the odometry's north. */
  readonly headingDeg: number;
  /** The value its dots change; without dots a stand-in for the ring, with
   *  bounds that hold it. */
  readonly sizeM: number;
  readonly sizeBounds: DotBounds;
  /** Its own turn shows: it has the knob. */
  readonly turns: boolean;
  /** It has the dots. */
  readonly sizes: boolean;
  /** It has the height handle. */
  readonly lifts: boolean;
}

/** Where the item is drawn in odometry; null when it stands at its geo and
 *  there is nothing to draw it through. */
function drawnPose(input: ArItemInput): NuePose | null {
  const { object, placement, zero } = input;
  if (placement?.visit === input.visit) return placement.local;
  const through =
    input.drawnThrough ?? settleAlignment(input)?.alignment ?? null;
  if (through === null || zero === null) return null;
  const { positionNue, rotationNue } = objectPoseNue(object.geo, zero);
  return intoOdometry(
    { position: positionNue, rotation: rotationNue },
    through,
  );
}

export interface ArItemInput extends SettleAlignmentInput {
  readonly object: TourObject;
  /** Its AR placement; one of an earlier visit counts as none. */
  readonly placement?: VisitPlacement | undefined;
  /** The alignment an item standing at its geo is drawn through now
   *  (`CreatorPreviews.drawnThrough`); absent or null: the one the settle
   *  would choose. */
  readonly drawnThrough?: readonly number[] | null;
}

/**
 * The item as the gestures see it, or null for one they have nothing to
 * hold of: a view whose drawing does not follow its pose, or an item that
 * stands at its geo while there is no alignment or zero to draw it through.
 */
export function arItemOf(input: ArItemInput): ArItem | null {
  const { object } = input;
  const row = blockPlacement(object.kind, object.view);
  if (row === null || !movesWithPose(object)) return null;
  const drawn = drawnPose(input);
  if (drawn === null) return null;
  const [north, up, east] = drawn.position;
  const extent = extentOf(row, object);
  const sizes = extent !== null && writesBlockNumber(extent);
  const sizeM = sizes ? extent.value : NO_SIZE_M;
  return {
    foot: { x: east, y: up, z: -north },
    headingDeg: headingOfGeo({ ...object.geo, rotation: drawn.rotation }),
    sizeM,
    sizeBounds: sizes
      ? { min: extent.min, max: extent.max }
      : { min: sizeM, max: sizeM },
    turns: turnsWithPose(object),
    sizes,
    lifts: row.lifts,
  };
}

/** The item's pose over a level ground at `groundY`, for the gestures. */
export function overGround(item: ArItem, groundY: number): ArItemPose {
  const { foot, headingDeg, sizeM } = item;
  return {
    x: foot.x,
    z: foot.z,
    liftM: foot.y - groundY,
    headingDeg,
    sizeM,
  };
}
