/**
 * How far around the spot the person has come, and which way helps most. A
 * hint only: a shot counts from anywhere. No DOM, no store.
 *
 * @see aim.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  MEASURED_POINT_LIMITS,
  measurePoint,
  type AimRay,
  type PointQuality,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import { distance } from 'gps-plus-slam-app-framework/utils/spacing';
import {
  angleBetweenDeg,
  cross,
  dot,
  meanOf,
  sub,
  toDeg,
  toRad,
  unitOf,
} from 'gps-plus-slam-app-framework/utils/vector3';

export type WalkSide = 'left' | 'right' | 'both';

export interface Aim {
  /** The part of the ring, 0 to 1, that the shots alone fill. */
  readonly locked: number;
  /** The same with a shot from here. */
  readonly live: number;
  /** Which way leads away from the shots so far; null before the first. */
  readonly side: WalkSide | null;
  /** The crosshair is about on the spot of the shots so far. */
  readonly isOnSpot: boolean;
}

/** The point being aimed at, as far as the guidance needs it. */
export interface AimedPoint {
  readonly rays: readonly AimRay[];
  readonly quality: PointQuality;
}

/** Three shots over this angle make a good point near and far alike. */
const NEED_DEG = 55;
/** The ring closes only for a good point. */
export const NEARLY_FULL = 0.94;
const OFF_SPOT_DEG = 4;
/** Straight on and up to this far aside, both ways are as good. */
const ASIDE = 0.04;

const NOTHING_YET: Aim = {
  locked: 0,
  live: 0,
  side: null,
  isOnSpot: true,
};

/** While nobody knows where the phone is around the spot. */
const nowhere = (locked: number): Aim => ({
  locked,
  live: locked,
  side: 'both',
  isOnSpot: true,
});

/**
 * Turning on the spot must not count as walking, so angles are taken at the
 * spot between the places of the phone. After a single shot the spot is where
 * the view now meets that shot.
 *
 * @param here the ray through the crosshair now; null while the view is lost
 */
export function readAim(open: AimedPoint | null, here: AimRay | null): Aim {
  if (!open?.rays.length) return NOTHING_YET;
  const { quality } = open;
  const need = neededAngleDeg(quality);
  const locked =
    quality.state === 'good' ? 1 : ringPart(quality.angleDeg, need);
  const seen = here && lookAtSpot(open, here);
  if (!here || !seen) return nowhere(locked);
  const { spot, missDeg } = seen;
  const used = open.rays.filter((_, i) => i !== quality.badRay);
  const turns = used.map((r) =>
    angleBetweenDeg(sub(r.origin, spot), sub(here.origin, spot))
  );
  return {
    locked,
    live: Math.max(locked, ringPart(Math.max(...turns), need)),
    side: sideOf(used, here, spot),
    isOnSpot: missDeg < OFF_SPOT_DEG,
  };
}

/** Nearly full exactly from the needed angle on: walking on is then no longer
 *  what helps most. */
const ringPart = (deg: number, need: number): number =>
  NEARLY_FULL * Math.min(1, deg / need);

/** Where the spot is, and by how much the crosshair misses it now. */
function lookAtSpot(
  { rays, quality }: AimedPoint,
  here: AimRay
): { spot: Vector3; missDeg: number } | null {
  if (quality.point) {
    const to = sub(quality.point, here.origin);
    return {
      spot: quality.point,
      missDeg: angleBetweenDeg(here.direction, to),
    };
  }
  const seen = measurePoint([...rays, here], {
    ...MEASURED_POINT_LIMITS,
    refuseAngleDeg: 1,
  });
  return seen.point && { spot: seen.point, missDeg: seen.residualDeg };
}

function sideOf(
  used: readonly AimRay[],
  { origin, direction }: AimRay,
  spot: Vector3
): WalkSide {
  const right = unitOf(cross(direction, [0, 1, 0]));
  const walked = sub(origin, meanOf(used.map((r) => r.origin)));
  const aside = dot(walked, right) / distance(spot, origin);
  if (Math.abs(aside) < ASIDE) return 'both';
  return aside > 0 ? 'right' : 'left';
}

/** The error shrinks with the sine of half the angle: solved for the angle. */
function neededAngleDeg(quality: PointQuality): number {
  if (quality.state === 'none' || quality.used < 3) return NEED_DEG;
  const { goodErrorM, goodErrorPart } = MEASURED_POINT_LIMITS;
  const limit = Math.max(goodErrorM, goodErrorPart * quality.distanceM);
  const half =
    Math.sin(toRad(quality.angleDeg / 2)) * (quality.placesErrorM / limit);
  return Math.max(NEED_DEG / 2, 2 * toDeg(Math.asin(Math.min(1, half))));
}
