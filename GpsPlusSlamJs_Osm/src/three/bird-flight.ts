/**
 * How birds move: loops that never repeat and never leave their circle, and a
 * flock that flies up from the ground together and comes down again.
 *
 * @see bird-flight.ts.md
 */

import { lifeRandom } from "../mesh/life-random.js";

/** A bird's place beside the middle of its circle, and how it turns there. */
export interface Loop {
  x: number;
  z: number;
  /** Radians, 0 is north, clockwise. */
  heading: number;
  /** Radians a second to the right: how steeply it leans. */
  turning: number;
}

export const newLoop = (): Loop => ({ x: 0, z: 0, heading: 0, turning: 0 });

/**
 * Where a bird is at a second: a large circle with a small one on it, turning
 * at rates that never meet again. NEVER FARTHER than `radiusM` from the middle,
 * because the two radii add up to less than that.
 */
export function loopAt(
  seed: number,
  radiusM: number,
  speed: number,
  seconds: number,
  out: Loop,
): Loop {
  const wide = radiusM * (0.45 + 0.27 * lifeRandom(seed, 11));
  const small = radiusM * (0.12 + 0.15 * lifeRandom(seed, 12));
  const sense = lifeRandom(seed, 13) < 0.5 ? 1 : -1;
  const w1 = (sense * speed) / Math.max(wide, 0.01);
  const w2 = -w1 * (0.37 + 0.31 * lifeRandom(seed, 14));
  const a = lifeRandom(seed, 15) * 2 * Math.PI + w1 * seconds;
  const b = lifeRandom(seed, 16) * 2 * Math.PI + w2 * seconds;
  out.x = wide * Math.sin(a) + small * Math.sin(b);
  out.z = -wide * Math.cos(a) - small * Math.cos(b);
  // Its speed and how that changes, straight from the two circles.
  const vx = wide * w1 * Math.cos(a) + small * w2 * Math.cos(b);
  const vz = wide * w1 * Math.sin(a) + small * w2 * Math.sin(b);
  const ax = -wide * w1 * w1 * Math.sin(a) - small * w2 * w2 * Math.sin(b);
  const az = wide * w1 * w1 * Math.cos(a) + small * w2 * w2 * Math.cos(b);
  out.heading = Math.atan2(vx, -vz);
  out.turning = (vx * az - vz * ax) / Math.max(vx * vx + vz * vz, 1e-6);
  return out;
}

const smooth = (t: number): number => {
  const s = Math.min(1, Math.max(0, t));
  return s * s * (3 - 2 * s);
};

/** How long a bird takes up into the flock, and down again, seconds. */
const RISE_S = 4.5;

/**
 * How far up a bird of a flock is at a second: 0 on the ground, 1 in the
 * flock. The flock is down for most of the time; each bird a little later than
 * the one before.
 */
export function upAt(flock: number, bird: number, seconds: number): number {
  const roundS = 55 + 60 * lifeRandom(flock, 21);
  const flightS = 20 + 14 * lifeRandom(flock, 22);
  const late = 1.3 * lifeRandom(bird, 23);
  const into = (seconds + roundS * lifeRandom(flock, 24) - late) % roundS;
  return smooth(into / RISE_S) * smooth((flightS - into) / RISE_S);
}

/**
 * How strongly a gliding bird beats its wings at a second, 0 to 1: a few
 * strokes now and then. `busy` is the share of the time it does.
 */
export function beatAt(seed: number, busy: number, seconds: number): number {
  const wave =
    0.5 +
    0.3 * Math.sin(seconds * 0.61 + lifeRandom(seed, 31) * 40) +
    0.2 * Math.sin(seconds * 0.37 + lifeRandom(seed, 32) * 40);
  return smooth((busy - wave) * 6 + 0.5);
}
