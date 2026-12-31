/**
 * The rhythm of a walk: which way of walking is shown, how it wanders, and
 * how far in its steps somebody is after some seconds. Nothing here knows a
 * figure.
 *
 * Sidecar: `figure-gait.ts.md`.
 */

import { MathUtils } from "three";

/** Lengths are parts of the figure's height, turns are radians. */
export interface Gait {
  /** How much further a foot is taken up than its own height. */
  readonly lift: number;
  /** How much lower the hips are than when it stands. */
  readonly squat: number;
  /** The hips go over the standing leg, and tip. */
  readonly sway: number;
  readonly roll: number;
  /** The shoulders turn against the hips. */
  readonly twist: number;
  /** How near the feet come to the middle line, times how they stand. */
  readonly together: number;
  readonly arm: number;
  readonly nod: number;
}

/** The two ends that a walk drifts between. */
export const PLAIN: Gait = Object.freeze({
  ...{ lift: 0.05, squat: 0.012, sway: 0.008, roll: 0.01 },
  ...{ twist: 0.05, together: 0.85, arm: 0.12, nod: 0 },
});
export const HEAVY: Gait = Object.freeze({
  ...{ lift: 0.06, squat: 0.02, sway: 0.03, roll: 0.05 },
  ...{ twist: 0.2, together: 0.72, arm: 0.3, nod: 0.03 },
});

export interface WalkStyle {
  /** 0 is plain, 1 has all the weight, "drifting" goes slowly between them. */
  readonly weight: number | "drifting";
  /** How much chance is in it: 0 makes every step like the last. */
  readonly uneven: number;
}
/** How every character walks. */
export const WALK_STYLE: WalkStyle = Object.freeze({
  ...({ weight: "drifting", uneven: 1 } as const),
});

/** Of two steps, one with each leg, at an even pace. */
export const WALK_SECONDS = 1.2;
/** So much of that a foot is on the ground. */
export const STANCE = 0.6;

const { clamp, lerp } = MathUtils;
export const eased = (t: number): number => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};

/** From -1 to 1 for a whole number, the same each time for one `seed`. */
export function chance(seed: number, n: number): number {
  let h = Math.imul((seed * 7919 + n) | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 31 - 1;
}
/** A slow, smooth way from one such number to the next. */
export function drift(seed: number, at: number): number {
  const n = Math.floor(at);
  return lerp(chance(seed, n), chance(seed, n + 1), eased(at - n));
}

/** A number for `chance` from what a character is known by. */
export function seedOf(key: string): number {
  let h = 0;
  for (const c of key) h = (Math.imul(h, 31) + c.codePointAt(0)!) | 0;
  return (h >>> 0) % 100_000;
}

/** Each thing that wanders has a chance of its own, or all of the body would
 *  shake as one. */
export const OWN = Object.freeze({
  ...{ pace: 1, haste: 2, weight: 3, sway: 4, roll: 5, twist: 6, arms: 7 },
  ...{ yaw: 8, lean: 10, tilt: 11, shake: 12, squat: 13, armSway: 14 },
  ...{ spot: 20, wide: 30, lift: 40 },
});

/** How many times both legs have stepped after `second`. The pace wanders, and
 *  never goes back. */
export function stridesAt(
  seed: number,
  second: number,
  { uneven }: WalkStyle = WALK_STYLE,
): number {
  const x = second / WALK_SECONDS;
  return (
    x +
    uneven *
      (0.13 * drift(seed + OWN.pace, x * 0.45) +
        0.04 * drift(seed + OWN.haste, x * 1.3))
  );
}

/** How it walks after so many strides. */
export function gaitAt(
  seed: number,
  strides: number,
  { weight, uneven }: WalkStyle = WALK_STYLE,
): Gait {
  const heavy =
    weight === "drifting"
      ? eased(0.5 + 1.1 * drift(seed + OWN.weight, strides * 0.22))
      : weight;
  const of = (part: keyof Gait): number =>
    lerp(PLAIN[part], HEAVY[part], heavy);
  const wandering = (
    part: "sway" | "roll" | "twist",
    much: number,
    pace: number,
  ): number =>
    of(part) * (1 + much * uneven * drift(seed + OWN[part], strides * pace));
  return {
    ...{ lift: of("lift"), squat: of("squat"), nod: of("nod") },
    together: of("together"),
    sway: wandering("sway", 0.45, 0.7),
    roll: wandering("roll", 0.45, 0.6),
    twist: wandering("twist", 0.4, 0.5),
    arm:
      of("arm") * (1 + 0.45 * uneven * drift(seed + OWN.arms, strides * 0.6)),
  };
}

/** One foot: where it is in its own step, and what chance does to it. */
export interface Footfall {
  readonly isOnGround: boolean;
  /** 0 to 1 of its time on the ground, or else of that in the air. */
  readonly part: number;
  /** Forward from under the body, times half a step: from 1 to -1 on the
   *  ground, at the pace of the ground. */
  readonly ahead: number;
  /** So much nearer or farther it came down, times half a step, and to its
   *  side, part of the height. */
  readonly spot: number;
  readonly wide: number;
  /** How near it comes to the middle line, times how it stands. */
  readonly together: number;
  /** 0 to about 1.4: how high it is, times the lift. */
  readonly up: number;
  /** How far it is tipped: the toes up is more than 0. */
  readonly tip: number;
}

const TIP = { heel: 0.28, toes: -0.5 } as const;

/** `leg`: 0 for the right one, 1 for the left. */
export function footfallAt(
  seed: number,
  strides: number,
  leg: 0 | 1,
  style: WalkStyle = WALK_STYLE,
): Footfall {
  const { uneven } = style;
  const all = strides + leg / 2;
  const turn = Math.floor(all);
  const p = all - turn;
  // Only what is in the air changes its mind: a foot on the ground goes back
  // with the ground and never slides.
  const onLanding = (n: number) => ({
    spot: 0.2 * uneven * chance(seed + OWN.spot + leg, n),
    wide: 0.016 * uneven * chance(seed + OWN.wide + leg, n),
    together: gaitAt(seed, n - leg / 2, style).together,
  });
  const now = onLanding(turn);
  if (p < STANCE) {
    return {
      ...now,
      ...{ isOnGround: true, part: p / STANCE, up: 0 },
      ahead: 1 - (2 * p) / STANCE,
      tip:
        p < 0.12
          ? TIP.heel * (1 - p / 0.12)
          : TIP.toes * Math.max(0, (p - 0.45) / (STANCE - 0.45)),
    };
  }
  const part = (p - STANCE) / (1 - STANCE);
  const k = eased(part);
  const next = onLanding(turn + 1);
  return {
    ...{ isOnGround: false, part, ahead: 2 * k - 1 },
    spot: lerp(now.spot, next.spot, k),
    wide: lerp(now.wide, next.wide, k),
    together: lerp(now.together, next.together, k),
    up:
      (1 + 0.4 * uneven * chance(seed + OWN.lift + leg, turn)) *
      Math.sin(Math.PI * part),
    tip: lerp(TIP.toes, TIP.heel, k),
  };
}
