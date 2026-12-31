/**
 * Why these tests matter: every length and area of the measuring mode rests
 * on this point and on its quality. The cases are known answers: rays made
 * up around a mark, so the right point is known.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import {
  bellCurve,
  raysOnArc,
  turnedBy,
  type ArcOptions,
} from '../test-utils/aim-rays.js';
import {
  errorAlongM,
  MEASURED_POINT_LIMITS,
  measurePoint,
  type AimRay,
  type MeasuredPoint,
  type PointQuality,
} from './measured-point.js';
import { distance } from './spacing.js';
import { dot, sub, toRad, unitOf } from './vector3.js';

const MARK: Vector3 = [0.4, 1.2, -2];

const missed = (rays: AimRay[], index: number, deg: number): AimRay[] =>
  rays.map((r, i) =>
    i === index ? { ...r, direction: turnedBy(r.direction, deg, 0) } : r
  );

function found(quality: PointQuality): MeasuredPoint {
  if (quality.state === 'none') throw new Error(quality.reason);
  return quality;
}

describe('measurePoint', () => {
  // Why this test matters: everything else rests on it.
  it('meets exactly in the mark, in any order and with any ray length', () => {
    const rays = raysOnArc({ mark: MARK, count: 4 }).reverse();
    const [x, y, z] = rays[1]!.direction;
    rays[1]!.direction = [x * 7, y * 7, z * 7];
    const point = found(measurePoint(rays));
    expect(distance(point.point, MARK)).toBeLessThan(1e-6);
    expect(point.state).toBe('good');
    expect(point.angleDeg).toBeCloseTo(60, 9);
    expect(point.residualDeg).toBeLessThan(1e-6);
    expect(point.used).toBe(4);
  });

  // Why this test matters: two rays always meet well, so they prove nothing.
  it('calls two rays weak', () => {
    expect(measurePoint(raysOnArc({ count: 2 }))).toMatchObject({
      state: 'weak',
      reason: 'few-rays',
    });
  });

  // Why this test matters: rays from nearly one spot agree and still miss in
  // depth, so agreement alone must not make a point good.
  it('is weak over a small angle and refuses a tiny one', () => {
    for (const fromM of [2, 5]) {
      expect(measurePoint(raysOnArc({ fromM })).state).toBe('good');
      expect(measurePoint(raysOnArc({ fromM, arcDeg: 30 }))).toMatchObject({
        state: 'weak',
        reason: 'small-angle',
      });
    }
    expect(measurePoint(raysOnArc({ arcDeg: 9, count: 5 }))).toMatchObject({
      state: 'none',
      reason: 'same-view',
      point: null,
    });
  });

  // Why this test matters: two rays from opposite sides of a mark run along
  // one line, so they fix its depth as badly as two from one place.
  it('counts opposite places as one view', () => {
    const [left, right] = raysOnArc({ count: 2, arcDeg: 175 });
    expect(measurePoint([left!, right!, right!])).toMatchObject({
      state: 'none',
      reason: 'same-view',
    });
  });

  // Why this test matters: from far away more angle no longer helps, and the
  // app must then say "go closer".
  it('names the distance when a wide angle is not enough', () => {
    const limits = { goodErrorPart: 0.001, goodErrorM: 0.01 };
    const wide = raysOnArc({ fromM: 20, arcDeg: 90 });
    expect(
      measurePoint(wide, { ...MEASURED_POINT_LIMITS, ...limits })
    ).toMatchObject({ state: 'weak', reason: 'large-error' });
  });

  // Why this test matters: one missed ray must do no harm, and only with four
  // or more is it known which one it was.
  it('leaves out one ray 3 degrees off among five, and doubts three', () => {
    const five = raysOnArc({ mark: MARK, count: 5 });
    for (let i = 0; i < 5; i++) {
      const point = found(measurePoint(missed(five, i, 3)));
      expect(point).toMatchObject({ badRay: i, state: 'good', used: 4 });
      expect(distance(point.point, MARK)).toBeLessThan(1e-6);
    }
    expect(measurePoint(missed(raysOnArc({ mark: MARK }), 1, 3))).toMatchObject(
      {
        state: 'conflict',
        reason: 'views-disagree',
        badRay: null,
      }
    );
  });

  // Why this test matters: lines meet behind the phone too, but nobody can
  // have aimed there.
  it('refuses a meeting behind the phone, and turning on the spot', () => {
    const rays = raysOnArc({ mark: MARK });
    const away = rays.map(({ origin, direction: [x, y, z] }) => ({
      origin,
      direction: [-x, -y, -z] as Vector3,
    }));
    expect(measurePoint(away)).toMatchObject({ reason: 'behind-camera' });
    const spot = rays.map((r) => ({ ...r, origin: [0, 1.6, 0] as Vector3 }));
    expect(measurePoint(spot)).toMatchObject({ reason: 'behind-camera' });
    expect(measurePoint(raysOnArc({ fromM: 60 }))).toMatchObject({
      reason: 'too-far',
    });
  });

  // Why this test matters: recorded rays come from a file. A broken one must
  // give "no point", not a NaN in a length or a throw in a listener.
  it('gives no point for none, one and broken rays', () => {
    const rays = raysOnArc({ count: 4 });
    expect(measurePoint([])).toMatchObject({ reason: 'no-rays', used: 0 });
    expect(measurePoint(rays.slice(1, 2))).toMatchObject({
      reason: 'one-ray',
      used: 1,
    });
    for (const broken of [
      { origin: [NaN, 0, 0], direction: [0, 0, 1] },
      { origin: [0, 0, 0], direction: [0, 0, 0] },
      { origin: [0, Infinity, 0], direction: [0, 0, 1] },
    ] as AimRay[]) {
      expect(measurePoint([...rays.slice(0, 2), broken])).toMatchObject({
        state: 'none',
        point: null,
      });
    }
  });

  // Why this test matters: the "+-" the app shows must fit what happens.
  it('misses by about 4 cm at 5 m over 60 degrees with three rays', () => {
    const TRIES = 4000;
    const random = bellCurve(7);
    const options: ArcOptions = {
      mark: MARK,
      aimDeg: 0.3,
      positionM: 0.01,
      random,
    };
    const points = Array.from({ length: TRIES }, () =>
      found(measurePoint(raysOnArc(options)))
    );
    const misses = points
      .map((q) => distance(q.point, MARK))
      .sort((a, b) => a - b);
    const p95 = misses[Math.floor(0.95 * TRIES)]!;
    const expected = points.reduce((s, q) => s + q.errorM, 0) / TRIES;
    expect(misses[TRIES / 2]!).toBeGreaterThan(0.03);
    expect(misses[TRIES / 2]!).toBeLessThan(0.045);
    expect(expected / p95).toBeGreaterThan(0.9);
    expect(expected / p95).toBeLessThan(1.3);
    const good = points.filter((q) => q.state === 'good').length;
    expect(good / TRIES).toBeGreaterThan(0.95);
  });

  // Why this test matters: blaming the wrong ray throws a good one away and
  // keeps the miss.
  it.each([4, 5, 6])('blames the right one of %i shaky rays', (count) => {
    const TRIES = 1000;
    const random = bellCurve(11);
    let right = 0;
    let wrong = 0;
    for (let n = 0; n < TRIES; n++) {
      const rays = raysOnArc({ count, aimDeg: 0.3, positionM: 0.01, random });
      const { badRay } = measurePoint(missed(rays, n % count, 3));
      if (badRay === n % count) right++;
      else if (badRay !== null) wrong++;
    }
    expect(wrong).toBeLessThan(0.05 * TRIES);
    expect(right).toBeGreaterThan(10 * wrong);
    expect(right).toBeGreaterThan(0.5 * TRIES);
  });
});

describe('a hand that is less steady than assumed', () => {
  /** How often a point of four rays is within the error it states. */
  const heldPart = (aimDeg: number): number => {
    const random = bellCurve(5);
    const tries = Array.from({ length: 600 }, () =>
      found(
        measurePoint(
          raysOnArc({ fromM: 5, count: 4, aimDeg, positionM: 0.01, random })
        )
      )
    );
    const held = tries.filter((p) => distance(p.point, [0, 1, 0]) <= p.errorM);
    return held.length / tries.length;
  };

  // Why this test matters: hands differ and none is measured, so the rays of
  // a point are the only sign that this hand shakes more than assumed.
  it('raises the error of the point, also by direction', () => {
    const rays = raysOnArc({ fromM: 5, count: 4 });
    const calm = found(measurePoint(rays));
    // One ray high and one low: the point stays, the rays miss it.
    const shaky = found(
      measurePoint(
        rays.map((r, i) => ({
          ...r,
          direction: turnedBy(r.direction, 0, [0.7, -0.7, -0.7, 0.7][i]!),
        }))
      )
    );
    expect(shaky.badRay).toBeNull();
    const by = shaky.errorM / calm.errorM;
    expect(by).toBeGreaterThan(1.5);
    expect(
      errorAlongM(shaky, [0, 0, 1]) / errorAlongM(calm, [0, 0, 1])
    ).toBeCloseTo(by, 1);
  });

  // Why this test matters: few rays that agree well may do so by chance, so
  // they must not promise more than the assumed hand does.
  it('never lowers it for rays that agree', () => {
    const steady = found(measurePoint(raysOnArc({ fromM: 5, count: 4 })));
    const usual = 2 * Math.hypot(toRad(0.3) * 5, 0.01);
    expect(steady.errorM).toBeGreaterThan(usual / Math.sqrt(4));
    expect(heldPart(0.15)).toBeGreaterThan(0.98);
  });

  // Why this test matters: without the raise only about 70 % would hold.
  it('states an error that holds for most points of twice the hand', () => {
    expect(heldPart(0.6)).toBeGreaterThan(0.8);
  });
});

describe('errorAlongM', () => {
  // Why this test matters: rays from few degrees are sharp to the side and
  // blunt along the view. One number for both hides how good a width is.
  it('is small across the view and large along it', () => {
    const quality = found(measurePoint(raysOnArc({ fromM: 2, arcDeg: 12 })));
    // 1 cm and 0.3 degrees at 2 m are 1.45 cm for one ray: twice that over
    // the root of three rays.
    const across = (2 * Math.hypot(0.01, 2 * toRad(0.3))) / 3 ** 0.5;
    expect(errorAlongM(quality, [0, 1, 0])).toBeCloseTo(across, 4);
    expect(errorAlongM(quality, [5, 0, 0])).toBeCloseTo(across, 3);
    expect(errorAlongM(quality, [0, 0, -1])).toBeCloseTo(quality.errorM, 9);
    expect(quality.errorM).toBeGreaterThan(5 * across);
  });

  // Why this test matters: a length of zero has no direction, and NaN would
  // reach the screen.
  it('is the largest error without a direction', () => {
    const quality = found(measurePoint(raysOnArc()));
    expect(errorAlongM(quality, [0, 0, 0])).toBe(quality.errorM);
  });

  // Why this test matters: "± 3 cm" is a promise about real misses.
  it('holds for about 95 % of the points, in each direction', () => {
    const random = bellCurve(5);
    const options = { aimDeg: 0.3, positionM: 0.01, random };
    const tries = Array.from({ length: 600 }, () =>
      found(
        measurePoint(raysOnArc({ ...options, fromM: 2, arcDeg: 30, count: 4 }))
      )
    );
    for (const direction of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
    ] as Vector3[]) {
      const within = tries.filter(
        (q) =>
          Math.abs(dot(sub(q.point, [0, 1, 0]), unitOf(direction))) <=
          errorAlongM(q, direction)
      );
      expect(within.length / tries.length).toBeGreaterThan(0.92);
      expect(within.length / tries.length).toBeLessThan(0.98);
    }
  });
});
