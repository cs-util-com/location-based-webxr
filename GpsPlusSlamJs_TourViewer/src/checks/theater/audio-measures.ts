/**
 * What the check page reads out of a decoded recording: how loud it is,
 * whether parts are missing, where a knock sits, and how loud a tone from
 * the phone's own speaker came back.
 *
 * Samples are one channel, -1 to 1.
 *
 * Sidecar: `audio-measures.ts.md`.
 */

import { interpolatingMedian } from "gps-plus-slam-app-framework/utils/median";
import { nearestRankPercentile } from "gps-plus-slam-app-framework/utils/percentile";

export interface Sound {
  readonly samples: Float32Array;
  readonly rate: number;
}

/** -120 dB: below any microphone, so a silent part still has a level. */
const FLOOR = 1e-6;

/** The part of `sound` between two times, cut to what there is. */
export function cut(sound: Sound, fromS: number, toS: number): Sound {
  const at = (s: number): number =>
    Math.min(sound.samples.length, Math.max(0, Math.round(s * sound.rate)));
  return {
    rate: sound.rate,
    samples: sound.samples.subarray(at(fromS), Math.max(at(fromS), at(toS))),
  };
}

function rootMeanSquare(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.sqrt(sum / samples.length);
}

/** The level in dB against full scale; `null` without a sample. */
export function levelDb({ samples }: Sound): number | null {
  if (samples.length === 0) return null;
  return 20 * Math.log10(Math.max(FLOOR, rootMeanSquare(samples)));
}

export interface SilentRuns {
  readonly count: number;
  readonly longestMs: number;
}

/**
 * Stretches longer than `minMs` in which no sample rises above `limit`.
 * Only those with sound on both sides: a recording's lead-in is no loss.
 */
export function findSilentRuns(
  { samples, rate }: Sound,
  limit: number,
  minMs: number,
): SilentRuns {
  let count = 0;
  let longestMs = 0;
  let lastLoud = -1;
  samples.forEach((v, i) => {
    if (Math.abs(v) <= limit) return;
    const ms = ((i - lastLoud - 1) / rate) * 1000;
    if (lastLoud >= 0 && ms > minMs) {
      count++;
      longestMs = Math.max(longestMs, ms);
    }
    lastLoud = i;
  });
  return { count, longestMs };
}

export interface DurationMark {
  /** How long the recorder had run, ms. */
  readonly wallMs: number;
  /** How much sound the file held by then, ms. */
  readonly decodedMs: number;
}

export interface DurationDeficit {
  readonly marks: readonly (DurationMark & { readonly deficitMs: number })[];
  /** Last deficit minus the first: a constant one is only a late start. */
  readonly growthMs: number | null;
}

export function measureDeficit(
  marks: readonly DurationMark[],
): DurationDeficit {
  const withDeficit = marks.map((m) => ({
    ...m,
    deficitMs: m.wallMs - m.decodedMs,
  }));
  const first = withDeficit[0];
  const last = withDeficit.at(-1);
  return {
    marks: withDeficit,
    growthMs:
      first === undefined || last === undefined || withDeficit.length < 2
        ? null
        : last.deficitMs - first.deficitMs,
  };
}

export interface Knock {
  readonly atS: number;
  /** Its loudest millisecond against the recording's usual level. */
  readonly overFloorDb: number;
}

/** A knock must stand out this far, or any rustle would count. */
const MIN_KNOCK_DB = 15;
/** Its beginning is looked for this far before its loudest moment. */
const KNOCK_RISE_S = 0.02;
/** It begins where it first reaches this part of its peak. */
const KNOCK_START_PART = 0.25;

/** The beginning of the loudest short sound; `null` when none stands out. */
export function findKnock({ samples, rate }: Sound): Knock | null {
  const block = Math.max(1, Math.round(rate / 1000));
  const levels: number[] = [];
  for (let i = 0; i + block <= samples.length; i += block) {
    levels.push(rootMeanSquare(samples.subarray(i, i + block)));
  }
  if (levels.length === 0) return null;
  const floor = interpolatingMedian(levels);
  const loudest = levels.reduce(
    (best, v, i) => (v > levels[best]! ? i : best),
    0,
  );
  const overFloorDb =
    20 * Math.log10(Math.max(FLOOR, levels[loudest]!) / Math.max(FLOOR, floor));
  if (overFloorDb < MIN_KNOCK_DB) return null;

  const end = (loudest + 1) * block;
  const from = Math.max(0, loudest * block - Math.round(KNOCK_RISE_S * rate));
  let peak = 0;
  for (let i = from; i < end; i++) peak = Math.max(peak, Math.abs(samples[i]!));
  let start = from;
  while (Math.abs(samples[start]!) < peak * KNOCK_START_PART) start++;
  return { atS: start / rate, overFloorDb };
}

/** The RMS level of one frequency in `samples` (Goertzel's algorithm). */
function toneRms(samples: Float32Array, rate: number, hz: number): number {
  const k = 2 * Math.cos((2 * Math.PI * hz) / rate);
  let s1 = 0;
  let s2 = 0;
  for (const v of samples) {
    const s = v + k * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  const power = Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2);
  return (Math.sqrt(power) * Math.SQRT2) / samples.length;
}

const TONE_BLOCK_S = 0.1;

/**
 * The level of `hz` while it sounds, dB: the 90th percentile over blocks of
 * 100 ms, so the pauses between tones do not count and one crackle neither.
 */
function toneLevelDb({ samples, rate }: Sound, hz: number): number | null {
  const block = Math.max(1, Math.round(TONE_BLOCK_S * rate));
  const levels: number[] = [];
  for (let i = 0; i + block <= samples.length; i += block) {
    levels.push(toneRms(samples.subarray(i, i + block), rate, hz));
  }
  if (levels.length === 0) return null;
  return 20 * Math.log10(Math.max(FLOOR, nearestRankPercentile(levels, 0.9)));
}

export interface ToneLeak {
  /** The tone that stands out most, dB against full scale. */
  readonly toneDb: number;
  /** Against the whole noise of the silent room, at every pitch. */
  readonly overRoomDb: number;
  /** Against the room at that tone's own pitch: this one decides. */
  readonly overRoomAtPitchDb: number;
}

/** How much of the played tones `listening` holds, against a silent `room`. */
export function measureLeak(
  room: Sound,
  listening: Sound,
  tonesHz: readonly number[],
): ToneLeak | null {
  const roomDb = levelDb(room);
  let worst: ToneLeak | null = null;
  for (const hz of tonesHz) {
    const toneDb = toneLevelDb(listening, hz);
    const pitchDb = toneLevelDb(room, hz);
    if (roomDb === null || toneDb === null || pitchDb === null) return null;
    const overRoomAtPitchDb = toneDb - pitchDb;
    // A loud tone at a pitch where the room is loud too says less.
    if (worst !== null && overRoomAtPitchDb <= worst.overRoomAtPitchDb) {
      continue;
    }
    worst = { toneDb, overRoomDb: toneDb - roomDb, overRoomAtPitchDb };
  }
  return worst;
}
