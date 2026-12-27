/**
 * Where an item of the tour is drawn in a running AR visit, in the visit's
 * odometry: the one rule for what draws it, what a finger takes and what an
 * edit is written from.
 *
 * Pure.
 *
 * @see visit-drawn-pose.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { objectPoseNue } from "./content-placement.js";
import { intoOdometry, type NuePose } from "./visit-anchoring.js";
import {
  readAlignment,
  type SettleAlignmentInput,
  type VisitPlacement,
} from "./visit-settle.js";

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

/**
 * The item's drawn pose: its placement's where this visit gave it a spot;
 * else its geo's, with the turn of its placement where this visit turned it.
 *
 * @returns null when it stands at its geo and there is no alignment or zero
 *   to draw it through.
 */
export function drawnInVisit(input: DrawnItemInput): NuePose | null {
  const { object, zero } = input;
  const here =
    input.placement?.visit === input.visit ? input.placement : undefined;
  if (here !== undefined && here.place !== "geo") return here.local;
  const through = input.drawnThrough ?? readAlignment(input.alignment);
  if (through === null || zero === null) return null;
  const { positionNue, rotationNue } = objectPoseNue(object.geo, zero);
  const atGeo = intoOdometry(
    { position: positionNue, rotation: rotationNue },
    through,
  );
  if (atGeo === null || here === undefined) return atGeo;
  return { position: atGeo.position, rotation: here.local.rotation };
}
