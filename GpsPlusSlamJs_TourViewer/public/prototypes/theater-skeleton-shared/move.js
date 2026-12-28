// What a figure does while its head moves along a path: the head's own turns as
// the theater maps them, and what the path alone cannot say: legs, arms, the
// rock of a walk, a breath, how loud it speaks. Metres, seconds, radians.
import { Euler, Quaternion } from "three";
import { createHeadBodyMap } from "./real/theater.js";

const RAD = Math.PI / 180;
/** How strongly each of them shows; a page can change them. */
export const MOVES = Object.freeze({
  /** Degrees from the middle to each side. */
  leg: 18,
  arm: 10,
  knee: 14,
  rock: 4,
  /** Parts of the figure's height. */
  hop: 0.025,
  foot: 0.045,
  breath: 0.006,
});
const PERSON_M = 1.7;
/** A step of a person: this long, and longer the faster it goes. */
const STEP = { least: 0.07, perSpeed: 0.72 };
/** Below the first speed nothing walks, from the second on all of it. */
const WALK = { from: 0.06, full: 0.2 };
const SOFT_S = 0.12;
const BREATH_S = 4;
/** What a loud moment is worth one second later. */
const FALL = 1e-7;
const LAG = 0.01;

const smooth = (v, a, b) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * One figure through one stretch of time.
 * @param {{ sizeM: number, headM: number }} size its height, and that of the
 *   middle of its head
 * @returns {(head: { position: number[], rotation: number[] }, dt: number,
 *   how: { toViewer: number, loudness?: number, moves?: typeof MOVES }) =>
 *   object} the first call puts it at rest there
 */
export function createMotion({ sizeM, headM }) {
  const map = createHeadBodyMap({ sizeM, headM });
  // A small figure takes small steps: all of its lengths shrink with it.
  const part = sizeM / PERSON_M;
  let last = null;
  let phase = 0;
  let time = 0;
  let loud = 0;
  const speed = { x: 0, z: 0 };

  return (head, dt, { toViewer, loudness = 0, moves = MOVES }) => {
    const [x, , z] = head.position;
    if (last && dt > 0) {
      const k = 1 - Math.exp(-dt / SOFT_S);
      speed.x += ((x - last[0]) / dt - speed.x) * k;
      speed.z += ((z - last[1]) / dt - speed.z) * k;
    }
    last = [x, z];
    time += dt;
    const fast = Math.hypot(speed.x, speed.z) / part;
    const walks = smooth(fast, WALK.from, WALK.full);
    phase += (Math.PI * fast * dt) / (STEP.least + STEP.perSpeed * fast);
    loud = Math.max(loud * FALL ** dt, Math.sqrt(Math.max(0, Math.min(1, loudness))));

    const channels = map(head, dt);
    // Across the picture the legs swing; towards the viewer they only lift.
    const across = fast > 0 ? (speed.x * Math.cos(toViewer) - speed.z * Math.sin(toViewer)) / part / fast : 0;
    const wave = Math.sin(phase);
    const leg = (side) => {
      const forward = side * wave;
      const lifts = Math.max(0, side * Math.cos(phase)) * walks;
      return { swing: moves.leg * RAD * walks * across * forward, bend: -moves.knee * RAD * across * lifts, lift: moves.foot * sizeM * lifts };
    };
    const still = 1 - walks;
    const breath = Math.sin((2 * Math.PI * time) / BREATH_S) * still;
    const arm = (side, hangs) => ({
      // Against the leg of its own side.
      swing: -side * moves.arm * RAD * walks * wave * (across + 0.35 * (1 - Math.abs(across))) + hangs * 0.8 * RAD * breath,
      bend: -0.4 * moves.arm * RAD * walks * across * Math.max(0, -side * wave),
      lift: 0,
    });
    return {
      ...channels,
      headLag: Math.max(-LAG * sizeM, Math.min(LAG * sizeM, channels.headLag)),
      walks,
      phase,
      loud,
      hop: moves.hop * sizeM * walks * (0.5 + 0.5 * Math.cos(2 * phase)),
      rock: moves.rock * RAD * walks * wave,
      breath: moves.breath * breath,
      limbs: { legR: leg(1), legL: leg(-1), armR: arm(1, -1), armL: arm(-1, 1) },
    };
  };
}

/** `m`, a moment of a motion, held still by hand instead: `pose` turns single
 *  parts about their joints, radians, to the left as the picture is seen.
 *  @param {{ head?: number, armR?: number, armL?: number, legR?: number,
 *    legL?: number }} pose what it leaves out hangs as it was drawn */
export const withPose = (m, pose) => ({
  ...m,
  lift: 0,
  hop: 0,
  rock: 0,
  breath: 0,
  headRoll: -(pose.head ?? 0),
  limbs: Object.fromEntries(Object.keys(m.limbs).map((limb) => [limb, { swing: pose[limb] ?? 0, bend: 0, lift: 0 }])),
});

/** A pose of a head: yaw turns to its left from -z, pitch up, roll to its left. */
export function headPose([x, y, z], yaw, pitch = 0, roll = 0) {
  return { position: [x, y, z], rotation: new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, "YXZ")).toArray() };
}

/** The demo: `[second, yaw, pitch, roll, x]`; pi looks at the viewer. */
const PI = Math.PI;
const KEYS = [
  [0, PI, 0, 0, 0], [1.6, PI, 0, 0, 0],
  [2.3, PI + 1, 0, 0, 0], [3, PI + 1, 0, 0, 0], [3.9, PI - 1, 0.05, 0, 0], [4.6, PI - 1, 0, 0, 0], [5.3, PI, 0, 0, 0],
  [5.7, PI, -0.42, 0, 0], [6.1, PI, 0.12, 0, 0], [6.5, PI, -0.4, 0, 0], [7, PI, 0, 0, 0],
  [7.6, PI, 0, 0.35, 0], [8.2, PI, 0, 0.35, 0], [9, PI, 0, -0.35, 0], [9.6, PI, 0, 0, 0],
  [10.3, PI * 0.5, 0, 0, 0], [12, PI * 0.5, 0, 0, -1], [12.8, PI * 1.5, 0, 0, -1],
  [16, PI * 1.5, 0, 0, 1], [17.4, PI * 2.5, 0, 0, 1], [19, PI * 2.5, 0, 0, 0], [20, PI * 3, 0, 0, 0],
  [24, PI * 3, 0, 0, 0], [24.8, PI * 4, 0, 0, 0], [26.2, PI * 4, 0, 0, 0], [27, PI * 5, 0, 0, 0], [27.6, PI * 5, 0, 0, 0],
];
export const DEMO_S = KEYS.at(-1)[0];
/** The seconds at which the demo shows one thing. */
export const DEMO_AT = Object.freeze({ stand: 1, turn: 2.8, nod: 5.7, tilt: 7.9, walk: 14, talk: 21.5, behind: 25.5 });

/** Where the head is at a second of the demo, and how loud it speaks: stand,
 *  look round, nod, tilt, walk across, turn, walk back, talk, turn round. */
export function demoAt(t, { sizeM, headM }) {
  const s = ((t % DEMO_S) + DEMO_S) % DEMO_S;
  const n = Math.max(1, KEYS.findIndex(([at]) => at > s));
  const [a, b] = [KEYS[n - 1], KEYS[n]];
  const plain = (s - a[0]) / (b[0] - a[0]);
  const eased = smooth(plain, 0, 1);
  // A walk has an even speed but for its first and last step.
  const steady = Math.max(0, Math.min(1, (plain * 1.12 - 0.06 + 0.06 * (eased * 2 - 1)) / 1));
  const at = (i, k = eased) => a[i] + (b[i] - a[i]) * k;
  const speaks = s > 20 && s < 23.8;
  return {
    head: headPose([at(4, a[4] === b[4] ? 0 : steady) * (sizeM / PERSON_M), headM, 0], at(1), at(2) + (speaks ? 0.05 * Math.sin(7 * s) : 0), at(3) + (speaks ? 0.05 * Math.sin(3 * s) : 0)),
    loudness: speaks ? Math.max(0, Math.sin(11 * s) * 0.6 + Math.sin(4.3 * s) * 0.4) ** 2 : 0,
  };
}
