/**
 * The results file: what it holds, how it survives a reload, and what each
 * step's result says in plain words.
 *
 * Sidecar: `check-results.ts.md`.
 */

import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import type { MicHealth } from "./mic-recorder";
import {
  bestShift,
  type LatencyStepResult,
  type MotionResult,
  type RecordingResult,
  type TakesResult,
  type VoiceResult,
} from "./run-analysis";

const MEASURED_STEPS = [
  "mic-on",
  "mic-off",
  "swings",
  "speaker",
  "bluetooth",
  "wired",
] as const;
export type MeasuredStep = (typeof MEASURED_STEPS)[number];

export interface ArFacts {
  readonly complete: boolean;
  readonly supportedFrameRates: readonly number[] | null;
  readonly frameErrors: number;
  readonly firstError: string | null;
}

export interface MicResult {
  readonly kind: "mic";
  readonly ar: ArFacts;
  readonly mic: MicHealth;
  readonly formats: readonly string[];
  readonly motion: MotionResult;
  readonly recordings: readonly RecordingResult[];
  readonly voice: VoiceResult;
}

export interface SwingsResult {
  readonly kind: "swings";
  readonly ar: ArFacts;
  readonly mic: MicHealth;
  readonly shifts: TakesResult;
}

export interface LatencyRunResult {
  readonly kind: "latency";
  readonly mic: MicHealth;
  readonly latency: LatencyStepResult;
}

export type StepResult = MicResult | SwingsResult | LatencyRunResult;

export interface CheckRun {
  readonly step: MeasuredStep;
  readonly at: string;
  readonly result: StepResult;
  /** What the person said about it, one of the page's fixed answers. */
  readonly answer: string | null;
}

const KIND_OF_STEP: Readonly<Record<MeasuredStep, StepResult["kind"]>> = {
  "mic-on": "mic",
  "mic-off": "mic",
  swings: "swings",
  speaker: "latency",
  bluetooth: "latency",
  wired: "latency",
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

/** Written by this page, perhaps by an older version of it. */
function isRun(v: unknown): v is CheckRun {
  if (!isObject(v) || typeof v["at"] !== "string") return false;
  const step = MEASURED_STEPS.find((s) => s === v["step"]);
  const { result, answer } = v;
  return (
    step !== undefined &&
    isObject(result) &&
    result["kind"] === KIND_OF_STEP[step] &&
    (answer === null || typeof answer === "string")
  );
}

/** Raise it whenever a result's shape changes: old ones are then dropped. */
const VERSION = 1;
const STORAGE_KEY = `theater-check-runs-v${VERSION}`;

export interface RunStore {
  readonly runs: readonly CheckRun[];
  /** `false` when the browser refused to keep it beyond this visit. */
  add(run: CheckRun): boolean;
  /** Sets the answer of the newest run of `step`. */
  answer(step: MeasuredStep, answer: string): boolean;
}

export function createRunStore(
  storage: Pick<Storage, "getItem" | "setItem">,
): RunStore {
  let runs: CheckRun[] = [];
  try {
    const kept: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    if (Array.isArray(kept)) runs = kept.filter(isRun);
  } catch {
    // Unreadable or blocked: begin with none.
  }
  const save = (): boolean => {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(runs, roundNumbers));
      return true;
    } catch {
      return false;
    }
  };
  return {
    get runs() {
      return runs;
    },
    add(run) {
      runs = [...runs, run];
      return save();
    },
    answer(step, answer) {
      const newest = runs.filter((r) => r.step === step).at(-1);
      runs = runs.map((r) => (r === newest ? { ...r, answer } : r));
      return save();
    },
  };
}

/** A thousandth is finer than anything measured here. */
function roundNumbers(_key: string, value: unknown): unknown {
  if (typeof value !== "number" || Number.isInteger(value)) return value;
  // The limits of "silent" are smaller than that and stay as they are.
  return Math.abs(value) < 0.001 ? value : Math.round(value * 1000) / 1000;
}

export type DeviceFacts = Readonly<Record<string, string>>;

export function resultsText(
  device: DeviceFacts,
  runs: readonly CheckRun[],
  now: Date,
): string {
  return JSON.stringify(
    {
      format: "theater-check",
      version: VERSION,
      writtenAt: now.toISOString(),
      contents: "Numbers only: no sound, no positions, no camera picture.",
      device,
      runs,
    },
    roundNumbers,
    2,
  );
}

export function resultsFileName(now: Date): string {
  return datedFileName("theater-check.json", now, "prefix");
}

const ms = (v: number): string => `${Math.round(v)} ms`;

const MOTION_TEXT: Readonly<Record<MotionResult["outcome"], string>> = {
  pass: "Motion: fast moves are caught well enough.",
  degrade: "Motion: fast moves are caught only in part.",
  fail: "Motion: too few positions a second for fast moves.",
  "no-data": "Motion: not measured, the fast part was not reached.",
};

function describeMotion(motion: MotionResult): string[] {
  const { mostCharacters } = motion;
  return [
    MOTION_TEXT[motion.outcome],
    ...(mostCharacters === null
      ? []
      : [`Other characters playing at the same time: ${mostCharacters} work.`]),
  ];
}

function describeVoice(voice: VoiceResult): string[] {
  const heard =
    voice.marginDb === null
      ? "Voice: not measured."
      : voice.live[0]!.holds
        ? "Voice: the microphone heard you."
        : "Voice: the microphone hardly heard you.";
  if (voice.speakerCovered === null) return [heard];
  return [
    heard,
    voice.speakerCovered
      ? "Speaker: its tones cannot be heard in the recording."
      : "Speaker: its tones can be heard in the recording.",
  ];
}

function describeRecordings(recordings: readonly RecordingResult[]): string {
  if (recordings.some((r) => r.deficit.growthMs === null)) {
    return "Recording: too short or unreadable, so gaps are not known.";
  }
  return recordings.every((r) => r.steady.at(-1)!.holds)
    ? "Recording: no sound went missing over time."
    : "Recording: sound went missing over time.";
}

function describeMic(result: MicResult): string[] {
  return [
    ...describeMotion(result.motion),
    ...describeVoice(result.voice),
    ...(result.mic.endedEarly
      ? ["The microphone stopped during the run."]
      : []),
    describeRecordings(result.recordings),
  ];
}

function describeSwings({ shifts }: SwingsResult): string[] {
  const best = bestShift(shifts);
  const asked = shifts.takes.length;
  if (best === null) return [`None of ${asked} swings could be read.`];
  return [
    `${best.count} of ${asked} swings could be read.`,
    `Sound and motion are ${ms(Math.abs(best.meanMs))} apart, varying by ${ms(best.spreadMs)}.`,
    ...(best.enoughTakes ? [] : ["Five are needed. Please repeat this step."]),
  ];
}

function describeLatency({ latency }: LatencyRunResult): string[] {
  const { heardMs, clicksPlayed, measuredMs, reportedMs } = latency;
  return [
    `The microphone heard ${heardMs.length} of ${clicksPlayed} clicks.`,
    ...(measuredMs === null ? [] : [`Measured delay: ${ms(measuredMs)}.`]),
    reportedMs === null
      ? "The browser reports no delay."
      : `The browser reports ${ms(reportedMs)}.`,
  ];
}

/** An AR run that did not reach the end of its script. */
export function endedEarly(result: StepResult): boolean {
  return result.kind !== "latency" && !result.ar.complete;
}

/** What a result says, one short sentence per line. */
export function describeResult(result: StepResult): string[] {
  if (result.kind === "latency") return describeLatency(result);
  return [
    ...(endedEarly(result) ? ["The run ended early. You can repeat it."] : []),
    ...(result.kind === "mic" ? describeMic(result) : describeSwings(result)),
  ];
}

/** The newest known shift between a file's time and real time. */
export function knownInputShiftMs(runs: readonly CheckRun[]): number | null {
  for (const { result } of [...runs].reverse()) {
    if (result.kind !== "swings") continue;
    const best = bestShift(result.shifts);
    if (best !== null) return best.meanMs;
  }
  return null;
}
