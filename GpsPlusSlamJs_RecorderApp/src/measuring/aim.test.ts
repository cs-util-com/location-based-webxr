/**
 * Why these tests matter: the ring and the arrow are all a person has to learn
 * how to measure. Wrong, they teach the wrong thing.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  measurePoint,
  type AimRay,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import { turnedBy } from 'gps-plus-slam-app-framework/test-utils/aim-rays';
import { rayFrom } from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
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

  // Why: a nearly full ring brings up "from another place", so it has to
  // begin exactly where walking on stops being the best advice.
  it('is nearly full once two shots reach far enough around', () => {
    const locked = (deg: number) => readAim(shots(0, deg), from(deg)).locked;
    expect(locked(54)).toBeLessThan(NEARLY_FULL);
    expect(locked(56)).toBe(NEARLY_FULL);
  });

  // Why: shots that scatter say nothing about how far the person came around;
  // a ring that empties would send them walking for nothing.
  it('stays nearly full when three shots from far around disagree', () => {
    const high: AimRay = {
      ...from(30),
      direction: turnedBy(from(30).direction, 0, 2.5),
    };
    const rays = [from(0), high, from(60)];
    const quality = measurePoint(rays);
    expect(quality.state).toBe('conflict');
    expect(readAim({ rays, quality }, from(60)).locked).toBe(NEARLY_FULL);
  });

  // Why: a shot at another spot makes the point worse, so it must be noticed
  // before it is fired.
  it('notices a crosshair that left the spot', () => {
    const aside: AimRay = { ...from(25), direction: [1, 0, -1] };
    expect(readAim(shots(-20, 0), from(25)).isOnSpot).toBe(true);
    expect(readAim(shots(-20, 0), aside).isOnSpot).toBe(false);
  });

  // Why: without a view there is no place, and no way may be recommended.
  it('recommends no way while the view is lost', () => {
    const lost = readAim(shots(0, 25), null);
    expect(lost).toMatchObject({ side: 'both', isOnSpot: true });
    expect(lost.live).toBe(lost.locked);
  });
});
