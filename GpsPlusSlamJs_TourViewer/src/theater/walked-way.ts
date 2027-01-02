/**
 * How far somebody is in their steps, from the way they went and not from a
 * clock: a table over a whole take, so that a moment looks the same however one
 * comes to it.
 *
 * Sidecar: `walked-way.ts.md`.
 */

import { MathUtils } from "three";
import { smoothstep } from "../smoothstep";
import { STANCE } from "./figure-gait";

/** Metres on the ground; it looks to `(sin yaw, cos yaw)`. */
export interface WayPlace {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface Steps {
  /** How many times both legs have stepped; less again for one who goes
   *  backwards. */
  readonly strides: number;
  /** How much of a walk is seen in the legs, 0 to 1. */
  readonly share: number;
}

const HZ = 60;
/** Nobody steps more often: one who is faster slides. */
export const MOST_STEPS_A_SECOND = 4;
/** The speed is that over so many seconds: a hand that trembles goes nowhere. */
const OVER_S = 0.3;
/** Heights a second. It starts above the first and stops below the second. */
const SPEED = { on: 0.1, off: 0.05 } as const;
/** How long the legs take to begin, and to be at rest again. */
const FADE_S = { on: 0.2, off: 0.35 } as const;
/** With a foot on the ground right under it, one passes the other. */
const PASSING = STANCE / 2;

const { clamp, lerp } = MathUtils;

/** The steps on the way `placeAt` of `lengthS` seconds, for a figure of `sizeM`
 *  whose half step is `halfStep` of its height. */
export function walkedWay(
  placeAt: (t: number) => WayPlace,
  lengthS: number,
  { sizeM, halfStep }: { readonly sizeM: number; readonly halfStep: number },
): (t: number) => Steps {
  const count = Math.ceil(lengthS * HZ) + 1;
  /** Along the look since the frame before, in heights. */
  const ahead = Array.from({ length: count }, (_, i) => {
    if (i === 0) return 0;
    const [a, b] = [placeAt((i - 1) / HZ), placeAt(i / HZ)];
    const { sin, cos } = Math;
    return ((b.x - a.x) * sin(b.yaw) + (b.z - a.z) * cos(b.yaw)) / sizeM;
  });
  const half = Math.round((OVER_S * HZ) / 2);
  const speedAt = (i: number): number =>
    ahead
      .slice(Math.max(0, i - half + 1), i + half + 1)
      .reduce((a, b) => a + b) / OVER_S;

  const stride = (2 * halfStep) / STANCE;
  const most = MOST_STEPS_A_SECOND / 2 / HZ;
  const stepAt = (i: number): number => clamp(ahead[i]! / stride, -most, most);
  const isWalking: boolean[] = [];
  for (let i = 0; i < count; i++) {
    const speed = halfStep > 0 ? Math.abs(speedAt(i)) : 0;
    isWalking.push(speed > (isWalking[i - 1] ? SPEED.off : SPEED.on));
  }
  /** By how much the steps from `i` on are longer or shorter, so that they end
   *  as they began: a foot that is still on its way when the body stands would
   *  have to slide home. */
  const fitted = (from: number): number => {
    const end = isWalking.indexOf(false, from);
    let all = 0;
    for (let i = from; i < (end < 0 ? count : end); i++) all += stepAt(i);
    const whole = Math.max(1, Math.round(Math.abs(2 * all))) / 2;
    return Math.abs(all) < 1e-6 ? 1 : whole / Math.abs(all);
  };
  const table: Steps[] = [];
  let [strides, share, fit] = [PASSING, 0, 1];
  for (let i = 0; i < count; i++) {
    if (isWalking[i]) {
      if (!isWalking[i - 1]) fit = fitted(i);
      strides += fit * stepAt(i);
    }
    const by = isWalking[i] ? 1 / FADE_S.on : -1 / FADE_S.off;
    share = clamp(share + by / HZ, 0, 1);
    table.push({ strides, share: smoothstep(0, 1, share) });
  }
  return (t) => {
    const at = clamp(t * HZ, 0, count - 1);
    const [a, b] = [table[Math.floor(at)]!, table[Math.ceil(at)]!];
    return {
      strides: lerp(a.strides, b.strides, at % 1),
      share: lerp(a.share, b.share, at % 1),
    };
  };
}
