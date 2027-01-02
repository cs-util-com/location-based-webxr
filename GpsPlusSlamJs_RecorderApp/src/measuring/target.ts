/**
 * What of the measurements is at a place of the screen: a point, a length or
 * a whole shape.
 *
 * @see target.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  addScaled,
  meanOf,
  sub,
} from 'gps-plus-slam-app-framework/utils/vector3';
import type {
  MeasurementsView,
  SegmentView,
} from 'gps-plus-slam-app-framework/state/measurements-view';
import type { Target } from './advise';
import type { ScreenPlace } from './sight';

/** A line is long and thin: easy to hit by accident, so it gets less room. */
const SEGMENT_REACH = 0.8;
const PLACES_ON_SEGMENT = 40;

interface Candidate {
  readonly target: Target;
  readonly position: Vector3;
}

/** Points win over areas, and areas over lengths: a point ends two lengths. */
export function targetAt(
  { measurements, active }: MeasurementsView,
  toScreen: (place: Vector3) => ScreenPlace | null,
  at: ScreenPlace,
  radiusPx: number
): Target | null {
  const nearest = (from: readonly Candidate[], reachPx: number) =>
    nearestTo(at, from, toScreen, reachPx);
  const points = measurements.flatMap((m) =>
    m.points.map(({ id, position }, i): Candidate => ({
      position,
      target: {
        kind: 'point',
        id,
        isFirst: m === active && i === 0,
        isLast: m === active && i === m.points.length - 1,
      },
    }))
  );
  const areas = measurements
    .filter((m) => m.area !== null)
    .map(({ id, points: corners }): Candidate => ({
      position: meanOf(corners.map((p) => p.position)),
      target: { kind: 'shape', id },
    }));
  return (
    nearest(points, radiusPx) ??
    nearest(areas, radiusPx) ??
    nearest(
      measurements.flatMap((m) => m.segments.flatMap(placesOn)),
      radiusPx * SEGMENT_REACH
    )
  );
}

const placesOn = ({ fromId, toId, from, to }: SegmentView): Candidate[] =>
  Array.from({ length: PLACES_ON_SEGMENT + 1 }, (_, i) => ({
    target: { kind: 'segment', fromId, toId },
    position: addScaled(from, sub(to, from), i / PLACES_ON_SEGMENT),
  }));

function nearestTo(
  at: ScreenPlace,
  candidates: readonly Candidate[],
  toScreen: (place: Vector3) => ScreenPlace | null,
  reachPx: number
): Target | null {
  let best: Target | null = null;
  let bestPx = reachPx;
  for (const { target, position } of candidates) {
    const seen = toScreen(position);
    const px = seen ? Math.hypot(seen.x - at.x, seen.y - at.y) : Infinity;
    if (px <= bestPx) [best, bestPx] = [target, px];
  }
  return best;
}
