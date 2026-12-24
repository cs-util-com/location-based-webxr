/**
 * Turns what one step recorded into the numbers the results file holds. All
 * of it is arithmetic on poses, times and decoded sound; nothing here
 * touches the browser.
 *
 * Sidecar: `run-analysis.ts.md`.
 */

import { createFrameHistogram } from "gps-plus-slam-app-framework/utils/frame-histogram";
import type { DurationMark, Sound } from "../../theater/mic-recorder";
import { LEAD_MS, type SegmentKind } from "./ar-script";
import type { ArRun, SegmentTime } from "./ar-session";
import {
  cut,
  findKnock,
  findSilentRuns,
  levelDb,
  measureDeficit,
  measureLeak,
  type DurationDeficit,
  type SilentRuns,
  type ToneLeak,
} from "./audio-measures";
import {
  findAccelerationHit,
  findSwingStop,
  judgePoseRate,
  measurePoseRate,
  type AccelerationSample,
  type IntervalStats,
  type PoseRate,
  type PoseRateOutcome,
} from "./pose-measures";
import type { PoseBound } from "./pose-rate-sweep";
import {
  judgeLatency,
  summarizeShifts,
  type LatencyResult,
  type ShiftSummary,
} from "./timing-measures";

/** The poses a second each accuracy needs; the middle one decides. */
export interface NeededRate {
  readonly bound: PoseBound;
  readonly hz: number | null;
}

type MotionOutcome = PoseRateOutcome | "too-gentle";

interface SegmentRate {
  readonly id: string;
  readonly kind: SegmentKind;
  readonly characters: number;
  readonly rate: PoseRate;
  readonly outcomes: readonly {
    readonly neededHz: number | null;
    readonly outcome: PoseRateOutcome;
  }[];
  /** At the deciding bound; a fast part must also have been fast. */
  readonly outcome: MotionOutcome;
}

export interface MotionResult {
  readonly needed: readonly NeededRate[];
  readonly segments: readonly SegmentRate[];
  /** The largest cast up to which every fast segment passes. */
  readonly mostCharacters: number | null;
  /** The fast segment without characters, at the deciding bound. */
  readonly outcome: MotionOutcome;
}

/** The middle bound decides; the outer ones show how the answer moves. */
const DECIDING = 1;

/**
 * Four fifths of the top speed of the slowest nod the needed rates were
 * worked out for (15 degrees at 2 a second: 188 degrees a second). Slower
 * ones need fewer poses, so passing them proves nothing.
 */
const MIN_FAST_DEG_PER_S = 150;

function measuredPart({ fromMs, toMs }: SegmentTime): [number, number] {
  return [fromMs + LEAD_MS, toMs];
}

/**
 * When the first part of that kind starts to count; `null` when none was
 * reached. The lead-in is left out of the room only: the swings are judged
 * from their first moment.
 */
export function measuredFrom(
  segments: readonly SegmentTime[],
  kind: "room" | "swing",
): number | null {
  const first = segments.find((s) => s.segment.kind === kind);
  if (first === undefined) return null;
  return kind === "room" ? measuredPart(first)[0] : first.fromMs;
}

export function analyseMotion(
  run: Pick<ArRun, "samples" | "segments">,
  needed: readonly NeededRate[],
): MotionResult {
  const segments = run.segments.map((time, i): SegmentRate => {
    const [from, to] = measuredPart(time);
    const rate = measurePoseRate(
      run.samples.filter((s) => s.t >= from && s.t <= to),
      from,
      // The frame after a pause is the next segment's first one.
      run.segments[i + 1]?.fromMs ?? to,
    );
    const { id, kind, characters } = time.segment;
    const outcomes = needed.map(({ hz }) => ({
      neededHz: hz,
      outcome: hz === null ? "fail" : judgePoseRate(rate, hz),
    }));
    const decided = outcomes[DECIDING]?.outcome ?? "no-data";
    const gentle =
      kind === "fast" && (rate.turn.p95DegPerS ?? 0) < MIN_FAST_DEG_PER_S;
    return {
      id,
      kind,
      characters,
      rate,
      outcomes,
      outcome: decided === "pass" && gentle ? "too-gentle" : decided,
    };
  });
  const fast = segments
    .filter((s) => s.kind === "fast")
    .sort((a, b) => a.characters - b.characters);
  const firstMiss = fast.findIndex((s) => s.outcome !== "pass");
  const passing = firstMiss < 0 ? fast : fast.slice(0, firstMiss);
  return {
    needed,
    segments,
    mostCharacters: passing.at(-1)?.characters ?? null,
    outcome: fast.find((s) => s.characters === 0)?.outcome ?? "no-data",
  };
}

/** A verdict given at several limits, so a reader sees where it turns. */
export interface AtLimit {
  readonly limit: number;
  readonly holds: boolean;
}

/** How far a voice or a tone must stand out from the room. */
const OVER_ROOM_LIMITS_DB = [3, 6, 10] as const;
const GROWTH_LIMITS_MS = [20, 60, 120] as const;
const SILENCE_LIMITS = [0, 1e-5, 1e-4] as const;
/** One frame of the sound codec. */
const DROPOUT_MS = 20;
/** The end of a segment is not used: the file lags the motion a little. */
const TAIL_MS = 500;

export interface RecordingInput {
  readonly timesliceMs: number;
  readonly format: string;
  readonly startedMs: number;
  readonly error: string | null;
  readonly chunkTimes: readonly number[];
  readonly marks: readonly DurationMark[];
  readonly sound: Sound | null;
}

export interface RecordingResult {
  readonly timesliceMs: number;
  readonly format: string;
  readonly error: string | null;
  readonly chunks: number;
  readonly chunkGaps: IntervalStats;
  /**
   * Silences longer than 20 ms, counted at three limits of "silent"; `null`
   * when the recording could not be decoded.
   */
  readonly silences:
    readonly (SilentRuns & { readonly limit: number })[] | null;
  readonly deficit: DurationDeficit;
  readonly steady: readonly AtLimit[];
}

export function analyseRecording(input: RecordingInput): RecordingResult {
  const { sound, chunkTimes } = input;
  const gaps = createFrameHistogram();
  chunkTimes.forEach((t, i) => {
    if (i > 0) gaps.push(t - chunkTimes[i - 1]!);
  });
  const { count, p50Ms, p95Ms, maxMs } = gaps.snapshot();
  const { marks, growthMs } = measureDeficit(input.marks);
  // Parts that can be decoded say nothing about a whole that cannot.
  const deficit = { marks, growthMs: sound === null ? null : growthMs };
  return {
    timesliceMs: input.timesliceMs,
    format: input.format,
    error: input.error,
    chunks: chunkTimes.length,
    chunkGaps: { count, p50Ms, p95Ms, maxMs },
    silences:
      sound === null
        ? null
        : SILENCE_LIMITS.map((limit) => ({
            limit,
            ...findSilentRuns(sound, limit, DROPOUT_MS),
          })),
    deficit,
    steady: GROWTH_LIMITS_MS.map((limit) => ({
      limit,
      holds: deficit.growthMs !== null && Math.abs(deficit.growthMs) <= limit,
    })),
  };
}

export interface VoiceResult {
  readonly roomDb: number | null;
  readonly speechDb: number | null;
  readonly marginDb: number | null;
  readonly live: readonly AtLimit[];
  readonly leak: ToneLeak | null;
  /**
   * The speaker's tones stand out from the room at their own pitch: an ear
   * hears a tone through louder noise of another pitch.
   */
  readonly speakerHeard: readonly AtLimit[] | null;
}

const overRoom = (db: number | null): AtLimit[] =>
  OVER_ROOM_LIMITS_DB.map((limit) => ({
    limit,
    holds: db !== null && db >= limit,
  }));

export function analyseVoice(
  input: Pick<RecordingInput, "sound" | "startedMs">,
  segments: readonly SegmentTime[],
  tonesHz: readonly number[],
): VoiceResult {
  const part = (kind: SegmentKind): Sound => {
    const time = segments.find((s) => s.segment.kind === kind);
    if (input.sound === null || time === undefined) {
      return { samples: new Float32Array(0), rate: 1 };
    }
    const [from, to] = measuredPart(time);
    return cut(
      input.sound,
      (from - input.startedMs) / 1000,
      (to - TAIL_MS - input.startedMs) / 1000,
    );
  };
  const room = part("room");
  const roomDb = levelDb(room);
  const speechDb = levelDb(part("speak"));
  const marginDb =
    roomDb === null || speechDb === null ? null : speechDb - roomDb;
  const leak = measureLeak(room, part("listen"), tonesHz);
  return {
    roomDb,
    speechDb,
    marginDb,
    live: overRoom(marginDb),
    leak,
    speakerHeard: leak === null ? null : overRoom(leak.overRoomAtPitchDb),
  };
}

export interface TakeInput {
  readonly time: SegmentTime;
  readonly startedMs: number;
  readonly sound: Sound | null;
  readonly error: string | null;
}

interface TakeResult {
  /** Add this to a time in the file to get the time of the motion. */
  readonly byPoseMs: number | null;
  readonly byAccelerationMs: number | null;
  /** How exact the stop is known from the poses: one interval. */
  readonly poseResolutionMs: number | null;
  readonly accelerationResolutionMs: number | null;
  /** How clear each event was: a weak one may be the wrong one. */
  readonly knockDb: number | null;
  readonly swingMPerS: number | null;
  readonly hitMPerS2: number | null;
  /** Why the recorder broke off; such a take counts for nothing. */
  readonly error: string | null;
}

export interface TakesResult {
  readonly takes: readonly TakeResult[];
  readonly byPose: ShiftSummary | null;
  readonly byAcceleration: ShiftSummary | null;
}

/** Further apart, the knock and the stop are not the same event. */
const MAX_SHIFT_MS = 1000;

const isNumber = (v: number | null): v is number => v !== null;

export function analyseTakes(
  run: Pick<ArRun, "samples">,
  acceleration: readonly AccelerationSample[],
  inputs: readonly TakeInput[],
): TakesResult {
  const takes = inputs.map((input): TakeResult => {
    const { time, startedMs, sound, error } = input;
    const during = (s: { t: number }): boolean =>
      s.t >= time.fromMs && s.t <= time.toMs;
    const knock = sound === null ? null : findKnock(sound);
    const stop = findSwingStop(run.samples.filter(during));
    const hit = findAccelerationHit(acceleration.filter(during));
    const shift = (at: { t: number } | null): number | null => {
      if (knock === null || at === null) return null;
      const ms = at.t - (startedMs + knock.atS * 1000);
      return Math.abs(ms) <= MAX_SHIFT_MS ? ms : null;
    };
    return {
      byPoseMs: shift(stop),
      byAccelerationMs: shift(hit),
      poseResolutionMs: stop?.resolutionMs ?? null,
      accelerationResolutionMs: hit?.resolutionMs ?? null,
      knockDb: knock?.overFloorDb ?? null,
      swingMPerS: stop?.strength ?? null,
      hitMPerS2: hit?.strength ?? null,
      error,
    };
  });
  const whole = takes.filter((t) => t.error === null);
  return {
    takes,
    byPose: summarizeShifts(whole.map((t) => t.byPoseMs).filter(isNumber)),
    byAcceleration: summarizeShifts(
      whole.map((t) => t.byAccelerationMs).filter(isNumber),
    ),
  };
}

/**
 * The one shift to apply: from the acceleration (the finer clock) where its
 * takes are usable, else from the poses. Without a usable one, the one with
 * more takes.
 */
export function bestShift({
  byPose,
  byAcceleration,
}: TakesResult): ShiftSummary | null {
  if (byAcceleration === null || byPose === null) {
    return byAcceleration ?? byPose;
  }
  if (byAcceleration.usable) return byAcceleration;
  if (byPose.usable) return byPose;
  return byAcceleration.count >= byPose.count ? byAcceleration : byPose;
}

export interface LatencyInput {
  readonly sound: Sound | null;
  readonly error: string | null;
  readonly startedMs: number;
  /** When each click was handed to the sound output, page clock, ms. */
  readonly playedMs: readonly number[];
  readonly baseMs: number;
  readonly outputMs: number | null;
  /** From the swings: file time to real time. `null`: not measured. */
  readonly inputShiftMs: number | null;
}

export interface LatencyStepResult extends LatencyResult {
  readonly baseMs: number;
  readonly outputMs: number | null;
  readonly heardMs: readonly number[];
  readonly clicksPlayed: number;
  /** `false`: the recording could not be decoded, so nobody listened. */
  readonly readable: boolean;
  readonly inputShiftMs: number | null;
  /** Why the recorder broke off; its clicks then measure nothing. */
  readonly error: string | null;
}

/**
 * When the clicks are played. No two of them are the same time apart: a
 * delay so long that each is taken for the next one then differs from click
 * to click by more than a true one may.
 */
export const CLICKS_AT_MS = [
  0, 1000, 2130, 3390, 4780, 6300, 7950, 9730,
] as const;
/** A click is looked for this long: before the next one is played. */
const CLICK_WINDOW_MS = 900;
/** The room just before the click, which it must stand out from. */
const BEFORE_CLICK_MS = 60;

export function analyseLatency(input: LatencyInput): LatencyStepResult {
  const { sound, baseMs, outputMs, inputShiftMs, error } = input;
  const fileStartMs = input.startedMs + (inputShiftMs ?? 0);
  const heardMs =
    sound === null
      ? []
      : input.playedMs.flatMap((played) => {
          const from = Math.max(0, played - BEFORE_CLICK_MS - fileStartMs);
          const until = played + CLICK_WINDOW_MS - fileStartMs;
          const knock = findKnock(cut(sound, from / 1000, until / 1000));
          if (knock === null) return [];
          return [fileStartMs + from + knock.atS * 1000 - played];
        });
  return {
    ...judgeLatency({
      baseMs,
      outputMs,
      heardMs: error === null ? heardMs : [],
      corrected: inputShiftMs !== null,
    }),
    baseMs,
    outputMs,
    heardMs,
    clicksPlayed: input.playedMs.length,
    readable: sound !== null,
    inputShiftMs,
    error,
  };
}
