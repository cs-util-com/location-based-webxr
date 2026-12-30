/**
 * Why these tests matter: a shot is one press of a shaking hand. The average
 * takes the shaking out, but over a movement it would aim at nothing.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { createSteadyAim } from './steady-aim';

const at = (ms: number, x = 0, slope = 0) => ({
  origin: [x, 1.5, 0] as Vector3,
  direction: [slope, 0, -1] as Vector3,
  capturedAt: ms,
});

describe('createSteadyAim', () => {
  it('averages a hand that shakes a little around its aim', () => {
    const aim = createSteadyAim();
    for (let i = 0; i <= 10; i++) {
      const side = i % 2 ? 1 : -1;
      aim.add(at(i * 25, side * 0.004, side * 0.004));
    }
    expect(aim.isStill()).toBe(true);
    const shot = aim.shot()!;
    expect(Math.abs(shot.origin[0])).toBeLessThan(0.001);
    expect(Math.abs(shot.direction[0])).toBeLessThan(0.001);
    expect(shot.capturedAt).toBe(250);
  });

  it.each([
    ['walks', (i: number) => at(i * 25, i * 0.01)],
    ['turns', (i: number) => at(i * 25, 0, i * 0.01)],
  ])('gives the last ray of a hand that %s', (_, sample) => {
    const aim = createSteadyAim();
    for (let i = 0; i <= 10; i++) aim.add(sample(i));
    expect(aim.isStill()).toBe(false);
    expect(aim.shot()).toEqual(sample(10));
  });

  // Why: one frame looks perfectly still.
  it('needs a moment before it calls a hand still', () => {
    const aim = createSteadyAim();
    expect(aim.shot()).toBeNull();
    aim.add(at(0));
    aim.add(at(100));
    expect(aim.isStill()).toBe(false);
    aim.add(at(160));
    expect(aim.isStill()).toBe(true);
  });

  // Why: rays of two tracking frames must never be averaged.
  it('forgets the past on clear, and by itself after 0.3 s', () => {
    const aim = createSteadyAim();
    aim.add(at(0, 5));
    for (const ms of [301, 400, 500]) aim.add(at(ms));
    expect(aim.isStill()).toBe(true);
    aim.clear();
    expect(aim.now()).toBeNull();
    expect(aim.isStill()).toBe(false);
  });
});
