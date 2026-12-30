/**
 * Why these tests matter: the person never decides when a point is done. A
 * point that ends too early keeps a missed ray nobody notices; one that never
 * ends holds the person up.
 */
import { describe, expect, it } from 'vitest';
import {
  raysOnArc,
  turnedBy,
} from 'gps-plus-slam-app-framework/test-utils/aim-rays';
import { measurePoint } from 'gps-plus-slam-app-framework/utils/measured-point';
import { doesPointEnd, MAX_RAYS } from './point-end';

type Rays = ReturnType<typeof raysOnArc>;

const ends = (rays: Rays): boolean =>
  doesPointEnd(measurePoint(rays), rays.length);

/** Three rays over 60 degrees, the middle one turned up, so that the worst
 *  ray misses the point by about `missDeg`. */
function threeMissingBy(missDeg: number): Rays {
  const build = (deg: number): Rays =>
    raysOnArc().map((r, i) =>
      i === 1 ? { ...r, direction: turnedBy(r.direction, 0, deg) } : r
    );
  const worst = (rays: Rays): number => {
    const quality = measurePoint(rays);
    return quality.state === 'none' ? NaN : quality.residualDeg;
  };
  return build(missDeg / worst(build(1)));
}

describe('doesPointEnd', () => {
  // Why: with two rays a ray aimed at the wrong spot goes unnoticed in about
  // a fifth of the cases, however well they meet.
  it('never ends a point on two rays', () => {
    expect(ends(raysOnArc({ count: 2 }))).toBe(false);
    expect(doesPointEnd(measurePoint([]), 0)).toBe(false);
  });

  // Why: this limit is all that stands between a quick point and a missed
  // ray that nobody notices.
  it('ends a good point on the 3rd ray up to 0.5 degrees, not above', () => {
    const [near, over] = [threeMissingBy(0.48), threeMissingBy(0.52)];
    for (const [rays, isEnd] of [
      [near, true],
      [over, false],
    ] as const) {
      expect(measurePoint(rays).state).toBe('good');
      expect(ends(rays)).toBe(isEnd);
    }
  });

  // Why: a person may insist on a shot from the same place. It repeats the
  // ray before it, and would confirm a wrong one.
  it('ends no good point on a ray that repeats a place, before the 5th', () => {
    const quality = measurePoint(raysOnArc());
    expect(
      [3, 4, 5].map((count) => doesPointEnd(quality, count, false))
    ).toEqual([false, false, true]);
  });

  // Why: the 4th ray is the confirmation a hand that shakes more needs.
  it('ends a good point on the 4th ray whatever the 3rd missed by', () => {
    const over = threeMissingBy(0.7);
    const four = [...over, raysOnArc({ count: 4 })[2]!];
    expect(measurePoint(four)).toMatchObject({ state: 'good', used: 4 });
    expect(ends(four)).toBe(true);
  });

  // Why: a ray that is left out confirms nothing, so three close rays carry
  // the point by themselves, or one more is needed.
  it('does not count a ray that is left out', () => {
    const [a, b, c, d] = raysOnArc({ count: 4, arcDeg: 80 });
    const missed = { ...d!, direction: turnedBy(d!.direction, 6, 0) };
    const exact = [a!, b!, c!, missed];
    expect(measurePoint(exact)).toMatchObject({ badRay: 3, used: 3 });
    expect(ends(exact)).toBe(true);
    const loose = [...threeMissingBy(0.8), missed];
    const quality = measurePoint(loose);
    expect(quality).toMatchObject({ state: 'good', badRay: 3, used: 3 });
    expect(ends(loose)).toBe(false);
  });

  // Why: nobody should shoot for ever at a spot with no room to walk.
  it('ends a weak point on the 5th ray, not before', () => {
    const narrow = (count: number): Rays => raysOnArc({ count, arcDeg: 20 });
    for (const count of [3, 4, 5]) {
      expect(measurePoint(narrow(count)).state).toBe('weak');
      expect(ends(narrow(count))).toBe(count === 5);
    }
  });

  // Why: rays that disagree have a point by arithmetic only.
  it('never ends on rays that disagree or do not meet', () => {
    const conflict = raysOnArc({ count: MAX_RAYS }).map((r, i) => ({
      ...r,
      direction: turnedBy(r.direction, i % 2 ? 5 : -5, i % 3 ? 4 : -4),
    }));
    expect(measurePoint(conflict).state).toBe('conflict');
    expect(ends(conflict)).toBe(false);
    const oneView = raysOnArc({ count: 5, arcDeg: 3 });
    expect(measurePoint(oneView).state).toBe('none');
    expect(ends(oneView)).toBe(false);
  });
});
