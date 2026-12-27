import { describe, expect, it } from 'vitest';

import { buildDemoPackage } from '../splat-viewer-shared/splat-demo-package.mjs';
import { axesOf, hitBy, kept, moved, pointsOf, turned, turnedRound } from './move.js';

const start = { p: [0, 0, 0], yaw: 0, pitch: 0 };
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

describe('moving freely', () => {
  // Why: a sign the wrong way round sends the person backwards or mirrors
  // left and right, which no picture of a still page shows.
  it('goes where one looks, and to the right of it', () => {
    expect(apart(moved(start, { ahead: 2 }).p, [0, 0, -2])).toBeLessThan(1e-6);
    expect(apart(moved(turned(start, Math.PI / 2, 0), { ahead: 2 }).p, [-2, 0, 0])).toBeLessThan(1e-6);
    expect(apart(moved(turned(start, Math.PI / 2, 0), { right: 2 }).p, [0, 0, -2])).toBeLessThan(1e-6);
    expect(moved(turned(start, 0, 0.5), { ahead: 1 }).p[1]).toBeGreaterThan(0.4);
  });

  // Why: when the point drifts, the thing one turns slides out of the picture.
  it('turns round a point that stays where it is', () => {
    const to = turnedRound(start, 3, 1.1, -0.4);
    expect(apart(moved(to, { ahead: 3 }).p, [0, 0, -3])).toBeLessThan(1e-6);
  });

  // Why: outside the splats there is nothing to steer back by.
  it('never leaves the neighbourhood', () => {
    expect(apart(kept({ ...start, p: [0, 0, 30] }, [0, 0, 0], 10).p, [0, 0, 10])).toBeLessThan(1e-6);
    expect(kept(start, [0, 0, 5], 10)).toBe(start);
  });

  // Why: a tap goes to what one sees, not to a speck that floats before it.
  it('finds the wall behind a few floating splats', () => {
    const wall = Array.from({ length: 400 }, (_, i) => [(i % 20) * 0.05 - 0.5, Math.floor(i / 20) * 0.05 - 0.5, -4]);
    const { ahead } = axesOf(start);
    expect(hitBy([[0, 0, -1], ...wall], [0, 0, 0], ahead)).toBeCloseTo(4, 1);
    expect(hitBy(wall, [0, 0, 0], [0, 0, 1])).toBeNull();
  });

  // Why: a wrong offset in the file gives places that look like noise.
  it('reads where the splats are from the file', () => {
    const { count, points } = pointsOf(buildDemoPackage({ density: 0.05 }).stretches[0].ply, 500);
    expect(count).toBeGreaterThan(500);
    expect(points.length).toBeGreaterThan(200);
    expect(points.every((p) => Math.abs(p[0]) < 15 && p[1] > -3 && p[1] < 8 && p[2] < 10 && p[2] > -45)).toBe(true);
  });
});
