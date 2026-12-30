/**
 * Test-only: rays aimed at one mark from places on a level arc around it,
 * with known errors. For the measured point and for every app that measures
 * with rays.
 *
 * @see aim-rays.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';
import { mulberry32 } from '../utils/mulberry32.js';
import { addScaled, cross, sub, toRad, unitOf } from '../utils/vector3.js';

/** Draws from a bell curve with a spread of 1, the same for the same seed. */
export function bellCurve(seed: number): () => number {
  const next = mulberry32(seed);
  return () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

/** A direction turned to the right and up by small angles. */
export function turnedBy(
  direction: Vector3,
  rightDeg: number,
  upDeg: number
): Vector3 {
  const ahead = unitOf(direction);
  const right = unitOf(cross(ahead, [0, 1, 0]));
  const up = cross(right, ahead);
  const sideways = addScaled(ahead, right, Math.tan(toRad(rightDeg)));
  return unitOf(addScaled(sideways, up, Math.tan(toRad(upDeg))));
}

export interface ArcOptions {
  readonly mark?: Vector3;
  /** How far each place is from the mark. */
  readonly fromM?: number;
  /** From the first to the last place. */
  readonly arcDeg?: number;
  /** At least 2. */
  readonly count?: number;
  /** Aiming error and position error per axis, times `random()`. */
  readonly aimDeg?: number;
  readonly positionM?: number;
  readonly random?: () => number;
}

export function raysOnArc({
  mark = [0, 1, 0],
  fromM = 5,
  arcDeg = 60,
  count = 3,
  aimDeg = 0,
  positionM = 0,
  random = () => 0,
}: ArcOptions = {}): Array<{ origin: Vector3; direction: Vector3 }> {
  return Array.from({ length: count }, (_, i) => {
    const turn = toRad(arcDeg * (i / (count - 1) - 0.5));
    const eye = addScaled(mark, [Math.sin(turn), 0, Math.cos(turn)], fromM);
    const off = (): number => random() * positionM;
    return {
      origin: addScaled(eye, [off(), off(), off()]),
      direction: turnedBy(sub(mark, eye), random() * aimDeg, random() * aimDeg),
    };
  });
}
