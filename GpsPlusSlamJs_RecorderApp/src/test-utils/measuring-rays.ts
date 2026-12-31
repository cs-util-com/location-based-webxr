/**
 * Rays as the measuring mode records them, aimed exactly at known marks.
 * Test-only.
 *
 * @see measuring-rays.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { sub, toRad } from 'gps-plus-slam-app-framework/utils/vector3';
import { rayFired, type MeasuredRay } from '../state/measurements-slice';

interface RayOptions {
  readonly frame?: number;
  readonly capturedAt?: number;
  readonly count?: number;
  readonly arcDeg?: number;
  /** How far the phone is from the mark. */
  readonly fromM?: number;
}

/** One ray at the mark, from `turnDeg` around it. */
export function rayFrom(
  mark: Vector3,
  turnDeg: number,
  { frame = 0, capturedAt = 1000, fromM = 5 }: RayOptions = {}
): MeasuredRay {
  const turn = toRad(turnDeg);
  const origin: Vector3 = [
    mark[0] + fromM * Math.sin(turn),
    mark[1],
    mark[2] + fromM * Math.cos(turn),
  ];
  return { origin, direction: sub(mark, origin), capturedAt, frame };
}

/** Three rays over 60 degrees, in raw WebXR. */
export const raysAt = (
  mark: Vector3,
  options: RayOptions = {}
): MeasuredRay[] => {
  const { count = 3, arcDeg = 60 } = options;
  return Array.from({ length: count }, (_, i) =>
    rayFrom(mark, arcDeg * (i / (count - 1) - 0.5), options)
  );
};

/** The actions of one finished point. */
export const pointActions = (mark: Vector3, options?: RayOptions) =>
  raysAt(mark, options).map((ray, i, all) =>
    rayFired({ ray, completesPoint: i === all.length - 1 })
  );
