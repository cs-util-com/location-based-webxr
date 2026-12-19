/**
 * Head motions generated in code: what a performer's phone, held in front
 * of the head, would report while walking, looking around, nodding,
 * leaning, or hopping a small character along. Tests and measurements run
 * on these, so no recording of a person is needed.
 *
 * Every motion is a function of time alone, so it can be sampled at any
 * rate and any phase.
 *
 * Sidecar: `synthetic-head-motion.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion } from "three";

export const HEAD_MOTIONS = ["walk", "look", "nods", "lean", "hop"] as const;

export type HeadMotion = (typeof HEAD_MOTIONS)[number];

/** The values a sweep changes; the rest is fixed in the motions below. */
export interface HeadMotionParams {
  /** Half the swing of a fast nod, degrees. */
  readonly nodAmplitudeDeg: number;
  /** How long a hop's landing takes to come to rest, ms; 0 is a hard stop. */
  readonly landingMs: number;
}

/**
 * A 15 degree swing at 4 Hz peaks at 377 degrees a second, a hard shake of
 * the head. 40 ms is a landing that brakes at about 3 g, what a hand does.
 */
export const DEFAULT_HEAD_MOTION: HeadMotionParams = Object.freeze({
  nodAmplitudeDeg: 15,
  landingMs: 40,
});

export interface HeadTrack {
  /** Seconds, ascending. */
  readonly times: readonly number[];
  readonly poses: readonly Pose[];
}

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const HEAD_HEIGHT_M = 1.6;

type Vec3 = [number, number, number];

function pose(
  position: Vec3,
  pitchDeg: number,
  yawDeg: number,
  rollDeg: number,
): Pose {
  const q = new Quaternion().setFromEuler(
    new Euler(pitchDeg * RAD, yawDeg * RAD, rollDeg * RAD, "YXZ"),
  );
  return { position, rotation: [q.x, q.y, q.z, q.w] };
}

/** 1.2 m/s with two steps a second: up and down each step, a sway each two. */
function walk(t: number): Pose {
  const step = TAU * 1.9 * t;
  return pose(
    [
      0.02 * Math.sin(step / 2),
      HEAD_HEIGHT_M + 0.025 * Math.sin(step),
      -1.2 * t,
    ],
    1.5 * Math.sin(step),
    0,
    2 * Math.sin(step / 2),
  );
}

/** A slow look from side to side, with a little up and down. */
function look(t: number): Pose {
  return pose(
    [0, HEAD_HEIGHT_M, 0],
    10 * Math.sin(TAU * 0.2 * t),
    60 * Math.sin(TAU * 0.25 * t),
    0,
  );
}

/** Seconds over which the nods speed up from 2 to 4 Hz and back. */
const NOD_CYCLE_S = 6;

/** Nods that go from 2 to 4 Hz and back, the phone 12 cm from the neck. */
function nods(t: number, { nodAmplitudeDeg }: HeadMotionParams): Pose {
  // The integral of 3 - cos(...) Hz, so the speed itself runs 2..4..2 Hz.
  const turns = 3 * t - (NOD_CYCLE_S / TAU) * Math.sin((TAU * t) / NOD_CYCLE_S);
  const pitch = nodAmplitudeDeg * Math.sin(TAU * turns);
  const reach = 0.12;
  return pose(
    [
      0,
      HEAD_HEIGHT_M + reach * Math.sin(pitch * RAD),
      -reach * Math.cos(pitch * RAD),
    ],
    pitch,
    0,
    0,
  );
}

function smoothstep01(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

/** A lean to the side in 0.6 s, held, and back; every 3 s. */
function lean(t: number): Pose {
  const u = ((t % 3) + 3) % 3;
  const k = smoothstep01((u - 0.5) / 0.6) - smoothstep01((u - 2) / 0.6);
  return pose([0.15 * k, HEAD_HEIGHT_M - 0.04 * k, 0], 0, 0, -20 * k);
}

const HOP_AIR_S = 0.35;
const HOP_PERIOD_S = 0.6;
const HOP_HEIGHT_M = 0.1;
const HOP_LENGTH_M = 0.2;

interface HopState {
  readonly forward: number;
  readonly up: number;
  readonly pitchDeg: number;
}

/** A thrown hop, nose up and then down, with a hard landing, then a rest. */
function hardHop(t: number): HopState {
  const n = Math.floor(t / HOP_PERIOD_S);
  const air = Math.min(1, (t - n * HOP_PERIOD_S) / HOP_AIR_S);
  return {
    forward: HOP_LENGTH_M * (n + air),
    up: 4 * HOP_HEIGHT_M * air * (1 - air),
    pitchDeg: 15 * Math.sin(TAU * air),
  };
}

/** A small character carried along in hops. */
function hop(t: number, { landingMs }: HeadMotionParams): Pose {
  // The mean over the landing time turns the hard stop into a braked one.
  const steps = landingMs > 0 ? 16 : 0;
  let forward = 0;
  let up = 0;
  let pitchDeg = 0;
  for (let i = 0; i <= steps; i++) {
    const shift = steps === 0 ? 0 : (i / steps - 0.5) * (landingMs / 1000);
    const at = hardHop(t + shift);
    forward += at.forward / (steps + 1);
    up += at.up / (steps + 1);
    pitchDeg += at.pitchDeg / (steps + 1);
  }
  return pose([0, 0.2 + up, -forward], pitchDeg, 0, 0);
}

/** Where the phone is, `t` seconds into `motion`. */
export function headPoseAt(
  motion: HeadMotion,
  t: number,
  params: HeadMotionParams = DEFAULT_HEAD_MOTION,
): Pose {
  switch (motion) {
    case "walk":
      return walk(t);
    case "look":
      return look(t);
    case "nods":
      return nods(t, params);
    case "lean":
      return lean(t);
    case "hop":
      return hop(t, params);
  }
}

/** `motion` sampled evenly at `rateHz` from `startS` up to `durationS`. */
export function sampleHeadMotion(
  motion: HeadMotion,
  options: {
    readonly rateHz: number;
    readonly durationS: number;
    readonly startS?: number;
    readonly params?: HeadMotionParams;
  },
): HeadTrack {
  const { rateHz, durationS, startS = 0, params } = options;
  if (!(Number.isFinite(rateHz) && rateHz > 0)) {
    throw new RangeError(`rateHz must be finite and positive, got ${rateHz}`);
  }
  if (!(Number.isFinite(durationS) && durationS > startS)) {
    throw new RangeError(
      `durationS must be finite and beyond startS, got ${durationS}`,
    );
  }
  const times: number[] = [];
  // A hair of slack, so a rate that divides the duration keeps its last sample.
  const count = Math.floor((durationS - startS) * rateHz + 1e-9);
  for (let i = 0; i <= count; i++) times.push(startS + i / rateHz);
  return { times, poses: times.map((t) => headPoseAt(motion, t, params)) };
}
