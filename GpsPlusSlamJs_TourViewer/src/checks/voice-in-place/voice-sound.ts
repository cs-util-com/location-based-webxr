/**
 * A recorded voice that sounds from the place where it was spoken, facing the
 * way the speaker faced, and the ears that hear it.
 *
 * Sidecar: `voice-sound.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import type { Sound } from "../theater/audio-measures";

/** How the voice fills its surroundings: first guesses, to be judged by ear. */
const VOICE = {
  /** Full loudness within this angle in front, degrees across. */
  coneInnerAngle: 90,
  /** From here on it is as quiet as behind. */
  coneOuterAngle: 240,
  /** Behind: a quarter, 12 dB less. */
  coneOuterGain: 0.25,
  /** Closer than this it gets no louder, metres. */
  refDistance: 1,
  /** 1: half as loud at twice the distance, as in the open air. */
  rolloffFactor: 1,
} as const;

/** Between two rounds of the recording. */
const PAUSE_S = 1.5;
/** The loudest moment of every recording is brought to this. */
const PEAK = 0.9;
/** A recording that never gets louder than this holds no voice. */
const SILENCE = 0.003;

export interface Place {
  readonly position: Vector3;
  /** Level, one metre long. */
  readonly facing: Vector3;
}

/** The phone's place and directions in the world. */
export function listenerOf({ position, rotation }: Pose) {
  const turn = new Quaternion(...rotation);
  return {
    position: new Vector3(...position),
    forward: new Vector3(0, 0, -1).applyQuaternion(turn),
    up: new Vector3(0, 1, 0).applyQuaternion(turn),
  };
}

/** Where a person speaks into the phone held like `pose`, and which way. */
export function placeOf(pose: Pose): Place {
  const { position, forward, up } = listenerOf(pose);
  // The camera of a phone held flat sees the floor or the sky; the more it
  // does, the more the phone's top says which way is ahead.
  const facing = forward.clone().addScaledVector(up, -forward.y);
  return { position, facing: facing.setY(0).normalize() };
}

function setVector(
  [x, y, z]: readonly [AudioParam, AudioParam, AudioParam],
  to: Vector3,
): void {
  x.value = to.x;
  y.value = to.y;
  z.value = to.z;
}

export function moveListener(context: AudioContext, pose: Pose): void {
  const { position, forward, up } = listenerOf(pose);
  const ears = context.listener;
  setVector([ears.positionX, ears.positionY, ears.positionZ], position);
  setVector([ears.forwardX, ears.forwardY, ears.forwardZ], forward);
  setVector([ears.upX, ears.upY, ears.upZ], up);
}

export interface PlayingVoice {
  /** Of this moment at the source, 0 to 1. */
  loudness(): number;
  stop(): void;
}

/** Plays `sound` from `place` until stopped; `null` when it holds no voice. */
export function playVoice(
  context: AudioContext,
  { samples, rate }: Sound,
  { position, facing }: Place,
): PlayingVoice | null {
  const peak = samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);
  if (peak < SILENCE) return null;

  const round = samples.length + Math.round(PAUSE_S * rate);
  const buffer = context.createBuffer(1, round, rate);
  buffer.getChannelData(0).set(samples.map((s) => (s * PEAK) / peak));
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const panner = context.createPanner();
  Object.assign(panner, VOICE, {
    panningModel: "HRTF",
    distanceModel: "inverse",
  });
  setVector([panner.positionX, panner.positionY, panner.positionZ], position);
  setVector(
    [panner.orientationX, panner.orientationY, panner.orientationZ],
    facing,
  );

  const meter = context.createAnalyser();
  const now = new Float32Array(meter.fftSize);
  source.connect(meter).connect(panner).connect(context.destination);
  source.start();
  return {
    loudness() {
      meter.getFloatTimeDomainData(now);
      return Math.sqrt(now.reduce((sum, s) => sum + s * s, 0) / now.length);
    },
    stop: () => source.stop(),
  };
}
