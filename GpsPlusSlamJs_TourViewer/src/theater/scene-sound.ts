/**
 * Plays a scene: every take's voice at its own second, each from where its
 * figure is by then, and the one clock that the figures, the mouths and the
 * play head follow.
 *
 * Sidecar: `scene-sound.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { SoundSetting } from "./hearing";
import {
  createVoiceBus,
  createVoiceSpot,
  outputDelayS,
  type Place,
} from "./voice-sound";

/** One take as it is heard. */
export interface VoicePart {
  /** Seconds in the scene. */
  readonly startS: number;
  readonly lengthS: number;
  /** The recording, its second 0 at the take's start; `null` when it is not
   *  there: the others still play. */
  readonly buffer: AudioBuffer | null;
  /** How loud it is played. */
  readonly gain: number;
  /** Where the figure's mouth is, `t` seconds into the take. */
  readonly placeAt: (t: number) => Place;
}

/** Until the first sample: the browser starts nothing in the past. */
const LEAD_S = 0.05;
/** A voice that is stopped fades out, or it would click. */
const FADE_S = 0.01;

interface SceneSound {
  /** Plays `parts` from the scene's second `fromS` until `toS`; `Infinity`
   *  runs until it is paused. `ears` is the phone. Gives the seconds until
   *  `fromS` is heard. */
  play(
    parts: readonly VoicePart[],
    fromS: number,
    toS: number,
    ears: Pose,
  ): number;
  pause(): void;
  /** Stops, and stands at `s`. */
  seek(s: number): void;
  isPlaying(): boolean;
  /** Whether it has just reached the end; `true` only once. */
  hasEnded(): boolean;
  /** The second of the scene that is heard now. */
  timeS(): number;
  /** Every frame: the phone that hears, while the figures move. */
  hear(ears: Pose): void;
}

export function createSceneSound(
  context: AudioContext,
  setting: SoundSetting,
): SceneSound {
  const bus = createVoiceBus(context);
  bus.output.connect(context.destination);

  let voices: {
    /** The second of the scene after which it is silent. */
    readonly endS: number;
    readonly move: (t: number, ears: Pose) => void;
    readonly stop: () => void;
  }[] = [];
  /** While it plays: the scene's second `fromS` leaves the graph at `at`. */
  let run: { fromS: number; toS: number; at: number } | null = null;
  let headS = 0;

  function timeS(): number {
    if (run === null) return headS;
    const ran = context.currentTime - outputDelayS(context) - run.at;
    return Math.min(run.toS, run.fromS + Math.max(0, ran));
  }

  function start(
    { startS, lengthS, buffer, gain, placeAt }: VoicePart,
    { fromS, toS, at }: NonNullable<typeof run>,
    ears: Pose,
  ): void {
    const offset = Math.max(0, fromS - startS);
    const end = Math.min(lengthS, toS - startS, buffer?.duration ?? 0);
    if (buffer === null || end <= offset) return;
    const placeIn = (t: number): Place =>
      placeAt(Math.min(lengthS, Math.max(0, t - startS)));
    const spot = createVoiceSpot(context, setting, placeIn(fromS), ears);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const level = context.createGain();
    level.gain.value = gain;
    source.connect(level).connect(spot.input);
    spot.output.connect(bus.input);
    source.start(at + Math.max(0, startS - fromS), offset, end - offset);
    voices.push({
      endS: startS + end,
      move: (t, by) => spot.move(placeIn(t), by),
      stop() {
        const now = context.currentTime;
        level.gain.setTargetAtTime(0, now, FADE_S);
        source.stop(now + 5 * FADE_S);
      },
    });
  }

  function pause(): void {
    headS = timeS();
    run = null;
    for (const voice of voices) voice.stop();
    voices = [];
  }

  return {
    play(parts, fromS, toS, ears) {
      pause();
      headS = fromS;
      run = { fromS, toS, at: context.currentTime + LEAD_S };
      for (const part of parts) start(part, run, ears);
      return LEAD_S + outputDelayS(context);
    },
    pause,
    seek(s) {
      pause();
      headS = Math.max(0, s);
    },
    isPlaying: () => run !== null,
    hasEnded() {
      if (run === null || timeS() < run.toS) return false;
      pause();
      return true;
    },
    timeS,
    hear(ears) {
      const now = timeS();
      for (const voice of voices) if (now <= voice.endS) voice.move(now, ears);
    },
  };
}
