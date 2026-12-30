/**
 * Why these tests matter: the ring, the arrow and "good place" are all a
 * person has to learn how to measure. Wrong, they teach the wrong thing.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  measurePoint,
  type AimRay,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import { rayFrom } from '../test-utils/measuring-rays';
import { NEARLY_FULL, readAim } from './aim';

const MARK: Vector3 = [0, 1, 0];
/** 5 m from the mark, `deg` around it. */
const from = (deg: number): AimRay => rayFrom(MARK, deg);
const shots = (...degrees: number[]) => {
  const rays = degrees.map(from);
  return { rays, quality: measurePoint(rays) };
};

describe('readAim', () => {
  // Why: if turning the phone filled the ring, nobody would walk.
  it('fills the ring by walking, not by turning on the spot', () => {
    const turned: AimRay = { ...from(0), direction: [1, 0, -5] };
    expect(readAim(shots(0), turned).live).toBe(0);
    const near = readAim(shots(0), from(8));
    const far = readAim(shots(0), from(25));
    expect(near.live).toBeGreaterThan(0.1);
    expect(far.live).toBeGreaterThan(near.live);
    expect(far.locked).toBe(0);
  });

  // Why: a closed ring says "done", so nothing but a good point may close it.
  it('closes the ring with a good point only', () => {
    expect(readAim(shots(0, 60), from(60)).locked).toBe(NEARLY_FULL);
    expect(readAim(shots(-30, 0, 30), from(30)).locked).toBe(1);
    expect(readAim(shots(0, 0.5, 1), from(0)).locked).toBeLessThan(0.05);
  });

  // Why: the arrow has to lead away from the shots, or the person walks back.
  it('points on in the direction of the walk', () => {
    expect(readAim(shots(0), from(0.5)).side).toBe('both');
    expect(readAim(shots(0), from(10)).side).toBe('right');
    expect(readAim(shots(0), from(-10)).side).toBe('left');
    expect(readAim(null, from(0)).side).toBeNull();
  });

  // Why: "good place" is the moment to press; too early the shot is wasted,
  // too late the person walks further than needed.
  it('calls a place good as soon as a shot from it helps', () => {
    const isGood = (rays: number[], deg: number, was = false) =>
      readAim(shots(...rays), from(deg), was).isGoodPlace;
    expect([24, 26].map((deg) => isGood([0], deg))).toEqual([false, true]);
    expect([29, 31].map((deg) => isGood([-25, 0], deg))).toEqual([false, true]);
    expect(isGood([0], 21, true)).toBe(true);
    expect(isGood([0], 19, true)).toBe(false);
    expect(readAim(null, from(0)).isGoodPlace).toBe(true);
  });

  // Why: a shot that repeats the one before it repeats its mistake as well,
  // and then nothing disagrees. A place between two shots is a new view.
  it('asks for a third view, also after one big step', () => {
    const isGood = (deg: number) =>
      readAim(shots(0, 60), from(deg)).isGoodPlace;
    expect([60, 80, 40, 30, 86].map(isGood)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  // Why: a nearly full ring brings up "between the shots", so it has to begin
  // exactly where a place between them counts.
  it('is nearly full only when a place between two shots is good', () => {
    for (const deg of [53, 56]) {
      const two = shots(0, deg);
      const isFull = readAim(two, from(deg)).locked >= NEARLY_FULL;
      expect(isFull).toBe(readAim(two, from(deg / 2)).isGoodPlace);
    }
  });

  // Why: with three shots a point is not always done, and in a narrow room
  // nobody can walk further and further around it.
  it('asks for less after the third shot', () => {
    expect(readAim(shots(0, 10, 20), from(35)).isGoodPlace).toBe(true);
  });

  // Why: far away no angle is enough, so going closer has to count.
  it('calls a closer place good when the spot is too far away', () => {
    const far = [-35, 0, 35].map((deg) => {
      const ray = from(deg);
      return {
        ...ray,
        origin: ray.origin.map((v, i) => (i === 1 ? v : 8 * v)),
      };
    }) as unknown as AimRay[];
    const quality = { ...measurePoint(far), state: 'weak' as const };
    const open = {
      rays: far,
      quality: { ...quality, reason: 'large-error' as const },
    } as Parameters<typeof readAim>[0];
    const at = (part: number): AimRay => {
      const { origin, direction } = far[1]!;
      return { origin: [0, 1, origin[2] * part], direction };
    };
    expect(readAim(open, at(0.9)).isGoodPlace).toBe(false);
    expect(readAim(open, at(0.7)).isGoodPlace).toBe(true);
  });

  // Why: a shot at another spot makes the point worse, so it must be noticed
  // before it is fired.
  it('notices a crosshair that left the spot', () => {
    const aside: AimRay = { ...from(25), direction: [1, 0, -1] };
    expect(readAim(shots(-20, 0), from(25)).isOnSpot).toBe(true);
    expect(readAim(shots(-20, 0), aside).isOnSpot).toBe(false);
  });

  // Why: without a view there is no place, and nothing may be recommended.
  it('recommends nothing while the view is lost', () => {
    const lost = readAim(shots(0, 25), null);
    expect(lost).toMatchObject({ side: 'both', isGoodPlace: false });
    expect(lost.live).toBe(lost.locked);
  });
});
