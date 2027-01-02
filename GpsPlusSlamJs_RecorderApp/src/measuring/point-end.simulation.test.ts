/**
 * Why these tests matter: a shot counts from any place, so nothing but this
 * rule stands between few degrees and a point that promises too much. Known
 * marks and a known hand show how far off its points really are.
 *
 * Made-up rays: 0.3 degrees of aiming error and 1 cm of position error per
 * axis, the phone a little above the mark. No real hand is in it. At 5 m a
 * hand of 0.15 or 0.6 degrees makes the errors about half or twice as large.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  bellCurve,
  turnedBy,
} from 'gps-plus-slam-app-framework/test-utils/aim-rays';
import {
  measurePoint,
  type AimRay,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import { mulberry32 } from 'gps-plus-slam-app-framework/utils/mulberry32';
import {
  addScaled,
  lengthOf,
  sub,
  toRad,
} from 'gps-plus-slam-app-framework/utils/vector3';
import { MAX_RAYS } from 'gps-plus-slam-app-framework/state/measurements-slice';
import { doesPointEnd } from './point-end';

const TRIES = 400;
const HAND_DEG = 0.3;
const POSITION_M = 0.01;
const MARK: Vector3 = [0, 0, 0];

/** Where the shots are taken, in degrees around the mark. */
type Walk = (random: () => number) => number[];

const steps =
  (from: number, to: number): Walk =>
  (random) => {
    let at = 0;
    return Array.from({ length: MAX_RAYS }, () => {
      const here = at;
      at += from + (to - from) * random();
      return here;
    });
  };
const WALKS = {
  small: steps(5, 10),
  middle: steps(10, 20),
  bigThenSame: () => [0, 60, 60, 60, 60, 60],
} satisfies Record<string, Walk>;

/** Many points measured on one walk, each shot until the app would end it. */
function measureMany(walk: Walk, distanceM: number) {
  const random = mulberry32(7);
  const bell = bellCurve(11);
  const off = () => bell() * POSITION_M;
  const shot = (deg: number): AimRay => {
    const turn = toRad(deg);
    const eye: Vector3 = [
      distanceM * Math.sin(turn),
      0.2 * distanceM,
      distanceM * Math.cos(turn),
    ];
    return {
      origin: addScaled(eye, [off(), off(), off()]),
      direction: turnedBy(sub(MARK, eye), bell() * HAND_DEG, bell() * HAND_DEG),
    };
  };
  const points = Array.from({ length: TRIES }, () => {
    const rays: AimRay[] = [];
    for (const deg of walk(random)) {
      rays.push(shot(deg));
      const quality = measurePoint(rays);
      if (quality.point && doesPointEnd(quality, rays.length)) {
        const offM = lengthOf(sub(quality.point, MARK));
        return { offM, shots: rays.length, isGood: quality.state === 'good' };
      }
    }
    return null;
  }).filter((p) => p !== null);
  const errors = points.map((p) => p.offM).sort((a, b) => a - b);
  return {
    ended: points.length / TRIES,
    good: points.filter((p) => p.isGood).length / points.length,
    shots: points.reduce((sum, p) => sum + p.shots, 0) / points.length,
    /** 95 % of the points are closer than this. */
    errorCm: 100 * errors[Math.floor(0.95 * errors.length)]!,
  };
}

describe('points shot from any place', () => {
  it.each([
    ['small', 1, 6.5],
    ['small', 2, 7.6],
    ['small', 5, 15],
    ['middle', 1, 4],
    ['middle', 2, 4],
    ['middle', 5, 9],
    ['bigThenSame', 1, 3],
    ['bigThenSame', 2, 4],
    ['bigThenSame', 5, 7],
  ] as const)('%s steps, %i m away: within %f cm', (walk, distanceM, cm) => {
    const { ended, errorCm } = measureMany(WALKS[walk], distanceM);
    expect(ended).toBeGreaterThan(0.99);
    expect(errorCm).toBeGreaterThan(0.7 * cm);
    expect(errorCm).toBeLessThan(1.3 * cm);
  });

  // Why: few degrees must cost shots and be marked, never pass as good.
  it('takes five shots and says weak in small steps, fewer in a wide walk', () => {
    const small = measureMany(WALKS.small, 2);
    expect(small.good).toBeLessThan(0.2);
    expect(small.shots).toBeGreaterThan(4.8);
    const wide = measureMany(WALKS.bigThenSame, 2);
    expect(wide.good).toBeGreaterThan(0.95);
    expect(wide.shots).toBeLessThan(4);
  });
});
