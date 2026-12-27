/**
 * A recorded voice that sounds from where its speaker stands and turns, for
 * ears that move too, and the tone that tells whether a phone plays stereo.
 *
 * Sidecar: `voice-sound.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { MathUtils, Quaternion, Vector3 } from "three";
import { closeness, hearingOf, type SoundSetting, type Spot } from "./hearing";
import type { Sound } from "./mic-recorder";

/** Between two rounds of the recording. */
const PAUSE_S = 1.5;
/**
 * The loudest moment of every recording is brought to this. For an ear turned
 * to a close voice the graph raises it, a low voice to at most 0.93, so that
 * hardly anything of it reaches `SOFT_CUT.from`.
 */
export const PEAK = 0.65;
/** A bright sound is raised more. Its tops are bent, or a phone cuts them. */
const SOFT_CUT = {
  /** Up to here nothing changes. */
  from: 0.9,
  /** Never passed: a little below full scale. */
  to: 0.98,
  /** Beyond the 3.5 to which the graph can raise the worst sound. */
  reach: 4,
  steps: 4097,
} as const;
/** A recording that never gets louder than this holds no voice. */
export const SILENCE = 0.003;
/** A frame's step is spread over this time, or it would crackle. */
const EASE_S = 0.03;
/** The flattest low-pass there is: no tone is raised before the cut, dB. */
const FLAT_Q_DB = -3;

export interface Place {
  readonly position: Vector3;
  /** Level, one metre long. */
  readonly facing: Vector3;
}

/** Where a person speaks into the phone held like `pose`, and which way. */
export function placeOf({ position, rotation }: Pose): Place {
  const turn = new Quaternion(...rotation);
  const forward = new Vector3(0, 0, -1).applyQuaternion(turn);
  const up = new Vector3(0, 1, 0).applyQuaternion(turn);
  // The camera of a phone held flat sees the floor or the sky; the more it
  // does, the more the phone's top says which way is ahead.
  const facing = forward.clone().addScaledVector(up, -forward.y);
  return {
    position: new Vector3(...position),
    facing: facing.setY(0).normalize(),
  };
}

/** Where `voice` is for ears at `ears`, the phone in the listener's hand. */
export function spotOf(
  voice: Place,
  ears: Pose,
): Spot & {
  /** In the ears' own directions: +x right, +y up, -z ahead. */
  readonly towards: Vector3;
} {
  const here = placeOf(ears);
  const way = voice.position.clone().sub(here.position);
  return {
    distanceM: way.length(),
    offVoiceDeg: MathUtils.RAD2DEG * voice.facing.angleTo(way.clone().negate()),
    turnedDeg: MathUtils.RAD2DEG * here.facing.angleTo(way),
    towards: way.applyQuaternion(new Quaternion(...ears.rotation).invert()),
  };
}

/** Where all voices come together: keeps each ear below full scale. Connect
 *  each voice to `input`, and `output` to what is heard. */
export function createVoiceBus(context: BaseAudioContext): {
  readonly input: AudioNode;
  readonly output: AudioNode;
} {
  const { from, to, reach, steps } = SOFT_CUT;
  const input = context.createGain();
  // The node takes -1 to 1 only.
  input.gain.value = 1 / reach;
  const output = context.createWaveShaper();
  output.curve = Float32Array.from({ length: steps }, (_, i) => {
    const plain = reach * ((2 * i) / (steps - 1) - 1);
    const over = Math.abs(plain) - from;
    if (over <= 0) return plain;
    const room = to - from;
    return Math.sign(plain) * (from + room * Math.tanh(over / room));
  });
  input.connect(output);
  return { input, output };
}

/** One voice's way from its recording to the ears. */
interface VoiceSpot {
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Every frame: where the speaker is by now, and the phone that hears. */
  readonly move: (voice: Place, ears: Pose) => void;
}

/** Lets a voice sound from `voice` for a phone at `ears`. */
export function createVoiceSpot(
  context: BaseAudioContext,
  setting: SoundSetting,
  voice: Place,
  ears: Pose,
): VoiceSpot {
  const dull = context.createBiquadFilter();
  dull.type = "lowpass";
  dull.Q.value = FLAT_Q_DB;
  const level = context.createGain();
  // Only the direction: how loud is this module's own arithmetic. The ears
  // stay at the node's zero, and the voice is placed around them.
  const around = context.createPanner();
  around.panningModel = "HRTF";
  around.rolloffFactor = 0;
  const side = context.createStereoPanner();

  const hear = (
    from: Place,
    by: Pose,
    set: (param: AudioParam, to: number) => void,
  ): void => {
    const spot = spotOf(from, by);
    const { distanceM, towards } = spot;
    const { gain, cutoffHz } = hearingOf(setting, spot);
    set(level.gain, gain);
    set(dull.frequency, cutoffHz);
    const right = distanceM > 0 ? towards.x / distanceM : 0;
    set(side.pan, setting.side * right * closeness(setting, distanceM));
    // The node eases a new direction in by itself.
    around.positionX.value = towards.x;
    around.positionY.value = towards.y;
    around.positionZ.value = towards.z;
  };
  hear(voice, ears, (param, to) => (param.value = to));

  dull.connect(level).connect(around).connect(side);
  return {
    input: dull,
    output: side,
    move: (from, by) =>
      hear(from, by, (param, to) =>
        param.setTargetAtTime(to, context.currentTime, EASE_S),
      ),
  };
}

/** No sound takes longer to come out, whatever the browser says, seconds. */
const LONGEST_DELAY_S = 1;

/** How long what leaves the graph now takes until it is heard, seconds, from
 *  0 to 1; 0 where the browser does not say. */
export function outputDelayS(context: BaseAudioContext): number {
  const said = "outputLatency" in context ? Number(context.outputLatency) : 0;
  return Math.min(LONGEST_DELAY_S, Math.max(0, said || 0));
}

export interface PlayingVoice {
  /** Every frame: where the speaker is by now, and the phone that hears. */
  move(voice: Place, ears: Pose): void;
  /** How far into the recording it is; beyond its end during the pause. */
  seconds(): number;
  /** Of this moment at the source, 0 to 1. */
  loudness(): number;
  stop(): void;
}

/** Plays `sound` again and again until stopped; `null`: it holds no voice. */
export function playVoice(
  context: AudioContext | OfflineAudioContext,
  { samples, rate }: Sound,
  setting: SoundSetting,
  voice: Place,
  ears: Pose,
): PlayingVoice | null {
  const peak = samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);
  if (peak < SILENCE) return null;

  const round = samples.length + Math.round(PAUSE_S * rate);
  const buffer = context.createBuffer(1, round, rate);
  buffer.getChannelData(0).set(samples.map((s) => (PEAK * s) / peak));
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const meter = context.createAnalyser();
  const now = new Float32Array(meter.fftSize);
  const spot = createVoiceSpot(context, setting, voice, ears);
  const bus = createVoiceBus(context);

  source.connect(meter).connect(spot.input);
  spot.output.connect(bus.input);
  bus.output.connect(context.destination);
  const startedAt = context.currentTime;
  source.start();
  return {
    move: spot.move,
    seconds() {
      // What is heard now left the graph a moment ago.
      const heardS = context.currentTime - outputDelayS(context) - startedAt;
      return Math.max(0, heardS) % buffer.duration;
    },
    loudness() {
      meter.getFloatTimeDomainData(now);
      return Math.sqrt(now.reduce((sum, s) => sum + s * s, 0) / now.length);
    },
    stop: () => source.stop(),
  };
}

const SWEEP = {
  hz: 880,
  seconds: 1.5,
  level: 0.4,
  /** In and out, or it would click. */
  fadeS: 0.03,
  /** Silence after it, before the voice. */
  restS: 0.3,
} as const;

/** One tone from the left ear to the right, wherever the head turns. */
export async function playSweep(
  context: AudioContext | OfflineAudioContext,
): Promise<void> {
  const from = context.currentTime;
  const to = from + SWEEP.seconds;
  const tone = context.createOscillator();
  tone.frequency.value = SWEEP.hz;
  const level = context.createGain();
  level.gain.setValueAtTime(0, from);
  level.gain.linearRampToValueAtTime(SWEEP.level, from + SWEEP.fadeS);
  level.gain.setValueAtTime(SWEEP.level, to - SWEEP.fadeS);
  level.gain.linearRampToValueAtTime(0, to);
  const side = context.createStereoPanner();
  side.pan.setValueAtTime(-1, from);
  side.pan.linearRampToValueAtTime(1, to);
  tone.connect(level).connect(side).connect(context.destination);
  tone.start(from);
  tone.stop(to);
  // By the page's clock: a sound output that never runs must not hold it up.
  await new Promise((resolve) =>
    setTimeout(resolve, (SWEEP.seconds + SWEEP.restS) * 1000),
  );
}
