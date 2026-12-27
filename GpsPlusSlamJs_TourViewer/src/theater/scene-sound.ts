/**
 * Plays a scene: every take's voice at its own second, each from where its
 * figure is by then, and the one clock that the figures, the mouths and the
 * play head follow.
 *
 * Sidecar: `scene-sound.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { SoundSetting } from "./hearing";
import type { HeardPiece } from "./rest-sound";
import {
  createVoiceBus,
  createVoiceSpot,
  outputDelayS,
  type Place,
} from "./voice-sound";

/** What is heard of a take: its recording, or a changed voice made of it. */
export interface HeardVoice {
  /** All of it, from the recording's second 0 on; `null` when it is not there: the others
   *  still play. */
  readonly buffer: AudioBuffer | null;
  /** How loud it is played. */
  readonly gain: number;
}

/** A take that is heard. */
export interface VoicePart {
  /** Seconds in the scene. */
  readonly startS: number;
  readonly lengthS: number;
  /** What is heard of its voice and when; all of it from its second 0 on
   *  unless given. */
  readonly pieces?: readonly HeardPiece[];
  /** Asked for in every frame while it plays: another buffer takes over at
   *  the same moment of the scene. Each is as long as the first. */
  readonly voice: () => HeardVoice;
  /** Asked for in every frame: it runs on in silence meanwhile. */
  readonly isMuted: () => boolean;
  /** Where the figure's mouth is, `t` seconds after `startS`. */
  readonly placeAt: (t: number) => Place;
}

/** Until the first sample: the browser starts nothing in the past. */
const LEAD_S = 0.05;
/** A voice that is stopped or muted fades out, or it would click. */
const FADE_S = 0.01;
/** Until another voice takes over: the browser starts nothing in the past. */
const CHANGE_S = 0.02;
/** So long before its moment a piece is given to the browser. A rest of an
 *  hour has thousands of them, and no frame comes for longer than this while
 *  the page is seen. */
const AHEAD_S = 30;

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
  /** Every frame: the phone that hears, while the figures move and voices are
   *  changed. */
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
    /** Starts the pieces that come near. */
    readonly near: () => void;
    /** Lets the voice take over that the take has by now. */
    readonly follow: () => void;
    /** Silences it, or lets it be heard again. */
    readonly mute: () => void;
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
    { startS, lengthS, voice, isMuted, placeAt, ...part }: VoicePart,
    { fromS, toS, at }: NonNullable<typeof run>,
    ears: Pose,
  ): void {
    const first = voice();
    if (first.buffer === null) return;
    const { duration } = first.buffer;
    const { pieces = [{ atS: 0, lengthS, voiceS: 0 }] } = part;
    const heard = pieces.flatMap((piece) => {
      const { atS, voiceS } = piece;
      const offset = Math.max(0, fromS - startS - atS);
      const mostS = Math.min(lengthS, toS - startS) - atS;
      const end = Math.min(piece.lengthS, mostS, duration - voiceS);
      return end <= offset ? [] : [{ piece, offset, end }];
    });
    if (heard.length === 0) return;
    const placeIn = (t: number): Place =>
      placeAt(Math.min(lengthS, Math.max(0, t - startS)));
    const spot = createVoiceSpot(context, setting, placeIn(fromS), ears);
    spot.output.connect(bus.input);
    const gate = context.createGain();
    let isShut = isMuted();
    gate.gain.value = isShut ? 0 : 1;
    gate.connect(spot.input);
    let heardNow = first;
    const playing = heard.map(({ piece, offset, end }) => {
      const { atS, voiceS } = piece;
      const beginsAt = at + Math.max(0, startS + atS - fromS);
      /** From `from` seconds after the start of the piece on. */
      const startAt = (
        of: HeardVoice,
        when: number,
        from: number,
        isFadedIn = false,
      ) => {
        const into = edgeOf(piece, when, from, gate);
        const source = sourceOf(of, into);
        source.start(when, voiceS + from, end - from, isFadedIn);
        return source;
      };
      let sounding: ReturnType<typeof startAt> | null = null;
      return {
        endS: startS + atS + end,
        near(): void {
          const now = context.currentTime;
          if (sounding !== null || beginsAt > now + AHEAD_S) return;
          const isLate = beginsAt < now;
          const when = isLate ? now + CHANGE_S : beginsAt;
          const from = offset + when - beginsAt;
          if (from < end) sounding = startAt(heardNow, when, from, isLate);
        },
        follow(next: HeardVoice): void {
          if (sounding === null) return;
          const now = context.currentTime;
          const when = Math.max(now + CHANGE_S, beginsAt);
          const from = offset + when - beginsAt;
          if (from >= end) return;
          // Both hold the same moment: what the one loses the other gains.
          const isBegun = when > beginsAt;
          if (isBegun) sounding.stop(when);
          else sounding.drop();
          sounding = startAt(next, when, from, isBegun);
        },
        stop: () => sounding?.stop(context.currentTime),
      };
    });
    const near = (): void => playing.forEach((one) => one.near());
    near();
    voices.push({
      endS: Math.max(...playing.map(({ endS }) => endS)),
      move: (t, by) => spot.move(placeIn(t), by),
      near,
      follow() {
        const next = voice();
        if (next.buffer === null || next.buffer === heardNow.buffer) return;
        heardNow = next;
        for (const one of playing) one.follow(next);
      },
      mute() {
        if (isShut === isMuted()) return;
        isShut = !isShut;
        const to = isShut ? 0 : 1;
        gate.gain.setTargetAtTime(to, context.currentTime, FADE_S);
      },
      stop: () => playing.forEach((one) => one.stop()),
    });
  }

  /** What a source of `piece` goes through, begun `from` seconds after the
   *  start of that at `when`: it lets the piece in and out softly. */
  function edgeOf(
    { lengthS, fadeInS = 0, fadeOutS = 0 }: HeardPiece,
    when: number,
    from: number,
    into: AudioNode,
  ): AudioNode {
    if (fadeInS <= 0 && fadeOutS <= 0) return into;
    const edge = context.createGain();
    const { gain } = edge;
    const outS = lengthS - fadeOutS;
    const isIn = from >= fadeInS;
    const now = isIn ? 1 : from / fadeInS;
    gain.setValueAtTime(from > outS ? (lengthS - from) / fadeOutS : now, when);
    if (!isIn) gain.linearRampToValueAtTime(1, when + fadeInS - from);
    if (fadeOutS > 0) {
      if (from < outS) gain.setValueAtTime(1, when + outS - from);
      gain.linearRampToValueAtTime(0, when + lengthS - from);
    }
    edge.connect(into);
    return edge;
  }

  function sourceOf({ buffer, gain }: HeardVoice, into: AudioNode) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    const level = context.createGain();
    level.gain.value = gain;
    source.connect(level).connect(into);
    return {
      start(when: number, fromS: number, lengthS: number, isFadedIn = false) {
        if (isFadedIn) {
          level.gain.value = 0;
          level.gain.setTargetAtTime(gain, when, FADE_S);
        }
        source.start(when, fromS, lengthS);
      },
      stop(when: number) {
        level.gain.setTargetAtTime(0, when, FADE_S);
        source.stop(when + 5 * FADE_S);
      },
      /** For one that has not begun. */
      drop: () => source.stop(),
    };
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
      for (const voice of voices) {
        if (now > voice.endS) continue;
        voice.move(now, ears);
        voice.follow();
        voice.near();
        voice.mute();
      }
    },
  };
}
