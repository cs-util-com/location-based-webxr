/**
 * A play of a few seconds for two, made in code: one is quiet, looks at the
 * other, speaks, nods, tilts its head, walks away, turns round and comes back.
 * Then it walks across before the other, there and back, slowly and fast.
 * A function of time alone, so any moment can be looked at.
 *
 * Sidecar: `small-play.ts.md`.
 */

import { MathUtils } from "three";
import { smoothstep } from "../../smoothstep";
import type { HeadOffset } from "../../theater/quiet-stretches";
import { turnsOf } from "../../theater/quiet-stretches";
import { headPoseAt } from "../../theater/synthetic-head-motion";

export const PLAY_S = 27.5;

/** Someone on the stage: metres from its middle, `z` towards who watches at
 *  first; `offset` as `idle-motion.ts` takes it. */
export interface Role {
  readonly x: number;
  readonly z: number;
  readonly offset: HeadOffset;
  readonly isSpeaking: boolean;
}

/** `[second, value]`, softly from one to the next. */
type Keys = readonly (readonly [at: number, value: number])[];

function along(keys: Keys, t: number): number {
  const next = keys.findIndex(([at]) => at > t);
  if (next < 0) return keys.at(-1)![1];
  if (next === 0) return keys[0]![1];
  const [from, a] = keys[next - 1]!;
  const [to, b] = keys[next]!;
  return MathUtils.lerp(a, b, smoothstep(from, to, t));
}

/** The way that is gone by the second `t` at these speeds. */
function gone(speeds: Keys, t: number): number {
  let way = 0;
  speeds.slice(1).forEach(([to, b], n) => {
    const [from, a] = speeds[n]!;
    const k = MathUtils.clamp((t - from) / (to - from), 0, 1);
    // `along`, added up.
    way += (to - from) * (a * k + (b - a) * (k ** 3 - k ** 4 / 2));
  });
  return way;
}

/** Degrees from facing the front, + to the right of who watches there. */
const YOUR_YAW: Keys = [
  [1.2, 0],
  [1.9, -60],
  [6.2, -60],
  [7, -180],
  [8.2, -180],
  [9.1, -360],
  // Across to the left, and back to the right.
  [12.3, -360],
  [12.8, -450],
  [14.3, -450],
  [15.4, -270],
  // Round over its back, across once more, and to where it came from.
  [19.1, -270],
  [20.2, -90],
  [21.6, -90],
  [22.7, 90],
  [24.1, 90],
  [24.6, 180],
  [25.6, 180],
  [26.7, 360],
];
const YOUR_ROLL: Keys = [
  [5.1, 0],
  [5.5, 18],
  [5.8, 18],
  [6.2, 0],
];
const YOUR_Z: Keys = [
  [6.8, 0.45],
  [8.2, -0.6],
  [9, -0.6],
  [10.4, 0.45],
  [11.4, 0.45],
  [12.3, 0.95],
  [24.6, 0.95],
  [25.5, 0.45],
];
const YOUR_X = 0.38;
/** How fast it goes to the right, metres a second. It ends where it began. */
const YOUR_SPEED: Keys = [
  [12.7, 0],
  [12.95, -1],
  [13.75, -1],
  [14, 0],
  // Slowly, a stop, and on.
  [15.5, 0],
  [15.8, 0.45],
  [17.2, 0.45],
  [17.45, 0],
  [18.05, 0],
  [18.3, 1],
  [18.65, 1],
  [18.9, 0],
  // Fast to the left, and back.
  [20.2, 0],
  [20.45, -1.3],
  [21.25, -1.3],
  [21.5, 0],
  [22.7, 0],
  [22.95, 1],
  [23.76125, 1],
  [24.01125, 0],
];
/** The steps begin and end softly. */
const STEPS: Keys = [
  [6.8, 0],
  [7.1, 1],
  [7.9, 1],
  [8.2, 0],
  [9, 0],
  [9.3, 1],
  [10.1, 1],
  [10.4, 0],
  [11.4, 0],
  [11.7, 1],
  [12, 1],
  [12.3, 0],
  [24.6, 0],
  [24.9, 1],
  [25.2, 1],
  [25.5, 0],
];
const SPEAKS = { from: 2, to: 4 } as const;
/** The second time it nods as it walks. */
const NODS = [
  { from: 4.1, to: 5.1, times: 2, deg: 20 },
  { from: 15.9, to: 17.1, times: 2, deg: 20 },
] as const;

const PARTNER = { x: -0.38, z: 0.45 } as const;
const PARTNER_YAW: Keys = [
  [0, 25],
  [1.6, 25],
  [2.2, 55],
  [6.6, 55],
  [7.4, 110],
  [9.2, 110],
  [10.4, 25],
];
/** It answers with a nod. */
const PARTNER_PITCH: Keys = [
  [5.2, 0],
  [5.5, -14],
  [5.9, 0],
];

/** Between these everybody stays. */
export const PLAY_SPOTS = [
  { x: PARTNER.x, z: PARTNER.z },
  { x: YOUR_X, z: YOUR_Z[0]![1] },
  { x: YOUR_X, z: YOUR_Z[1]![1] },
  ...[-0.7, 0.7].map((x) => ({ x, z: YOUR_Z[5]![1] })),
];

const { degToRad, clamp } = MathUtils;

/** Where both are at `t` seconds; after its end it begins again. */
export function playAt(t: number): Readonly<Record<"you" | "partner", Role>> {
  const at = ((t % PLAY_S) + PLAY_S) % PLAY_S;
  const bow = NODS.reduce((sum, { from, to, times, deg }) => {
    const nod = clamp((at - from) / (to - from), 0, 1);
    return sum + (deg * (1 - Math.cos(2 * Math.PI * times * nod))) / 2;
  }, 0);
  const steps = Math.max(
    along(STEPS, at),
    smoothstep(0, 0.4, Math.abs(along(YOUR_SPEED, at))),
  );
  const walk = headPoseAt("walk", at);
  const gait = turnsOf(walk.rotation);
  const level = headPoseAt("walk", 0).position[1];
  return {
    you: {
      x: YOUR_X + gone(YOUR_SPEED, at),
      z: along(YOUR_Z, at),
      isSpeaking: at > SPEAKS.from && at < SPEAKS.to,
      offset: {
        x: 0,
        y: steps * (walk.position[1] - level),
        z: 0,
        yaw: degToRad(along(YOUR_YAW, at)),
        pitch: steps * gait.pitch - degToRad(bow),
        roll: steps * gait.roll + degToRad(along(YOUR_ROLL, at)),
      },
    },
    partner: {
      ...PARTNER,
      isSpeaking: false,
      offset: {
        ...{ x: 0, y: 0, z: 0, roll: 0 },
        yaw: degToRad(along(PARTNER_YAW, at)),
        pitch: degToRad(along(PARTNER_PITCH, at)),
      },
    },
  };
}

/** Syllables a second, and how long a phrase and the breath after it are. */
const VOICE = { syllablesHz: 4.3, phraseS: 1.9, breathS: 0.5 } as const;

/** How loud somebody who talks is at `t` seconds, 0 to 1: no words, only the
 *  rise and fall of them. */
export function madeUpVoice(t: number): number {
  const inPhrase = t % (VOICE.phraseS + VOICE.breathS);
  if (inPhrase > VOICE.phraseS) return 0;
  const syllable = Math.abs(Math.sin(Math.PI * VOICE.syllablesHz * t));
  return syllable * (0.7 + 0.3 * Math.sin(2.1 * t));
}
