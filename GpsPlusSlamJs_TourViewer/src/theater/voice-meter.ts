/**
 * How loud the microphone is while a take with the text is recorded, and where
 * in an own line the voice lies. It only listens: what is recorded does not
 * pass through it.
 *
 * Sidecar: `voice-meter.ts.md`.
 */

import { voiceSpan, type LoudFrame, type VoiceSpan } from "./voice-span";

/** The browser keeps so many samples, 0.34 s at 48 kHz: longer than the page's
 *  timer waits (0.25 s), which reads them while AR draws no picture. */
const KEPT_SAMPLES = 16_384;
/** How long each piece is that is measured. */
const STEP_S = 0.02;
/** Nothing is quieter than this. */
const FLOOR_DB = -100;
/** The room is as loud as the quietest tenth of this time. */
const ROOM_S = 30;
/** A voice is so much louder than the room, and never below this. */
const MARGIN_DB = 8;
const LEAST_DB = -58;

export interface VoiceMeter {
  /** With every frame, on the timer and before `voiceIn`; `now` is the second of the recording. */
  read(now: number): void;
  /** Where the voice of a turn lies; `null` when there was none. */
  voiceIn(turn: {
    readonly beganS: number;
    readonly tapS: number;
    readonly isAfterVoice: boolean;
  }): VoiceSpan | null;
  /** Whether somebody speaks now. */
  hears(): boolean;
  close(): void;
}

/** The loudness of each whole piece of `samples`, the last one ends at `now`;
 *  none that ended by `afterS`. */
export function framesOf(
  samples: Float32Array,
  rate: number,
  now: number,
  afterS: number,
): LoudFrame[] {
  const size = Math.round(rate * STEP_S);
  const frames: LoudFrame[] = [];
  for (let end = samples.length; end >= size; end -= size) {
    const t = now - (samples.length - end) / rate;
    if (t < Math.max(afterS + STEP_S / 2, STEP_S - 1e-9)) break;
    let sum = 0;
    for (let i = end - size; i < end; i++) sum += samples[i]! ** 2;
    const db = Math.max(FLOOR_DB, 10 * Math.log10(sum / size));
    frames.unshift({ t, db });
  }
  return frames;
}

/** `null` where the browser cannot do that: a take is recorded all the same. */
export function createVoiceMeter(
  context: AudioContext,
  stream: MediaStream,
): VoiceMeter | null {
  let source: MediaStreamAudioSourceNode;
  let analyser: AnalyserNode;
  try {
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = KEPT_SAMPLES;
    source.connect(analyser);
  } catch {
    return null;
  }
  const samples = new Float32Array(KEPT_SAMPLES);
  const frames: LoudFrame[] = [];
  const roomDb = (): number | null => {
    const last = frames.slice(-Math.round(ROOM_S / STEP_S));
    if (last.length === 0) return null;
    const loud = last.map(({ db }) => db).sort((a, b) => a - b);
    return loud[Math.floor(loud.length / 10)]!;
  };
  return {
    read(now) {
      analyser.getFloatTimeDomainData(samples);
      const afterS = frames.at(-1)?.t ?? 0;
      frames.push(...framesOf(samples, context.sampleRate, now, afterS));
    },
    voiceIn: (turn) =>
      voiceSpan(frames, { ...turn, roomDb: roomDb(), stepS: STEP_S }),
    hears() {
      const last = frames.at(-1);
      const leastDb = Math.max(LEAST_DB, (roomDb() ?? FLOOR_DB) + MARGIN_DB);
      return last !== undefined && last.db > leastDb;
    },
    close() {
      source.disconnect();
      analyser.disconnect();
    },
  };
}
