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
  readonly longestGapMs: number;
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

/** An attempt that gave no result: refused, or broken off by an error. */
export interface Failure {
  readonly step: string;
  readonly at: string;
  /** The error's name and words. */
  readonly name: string;
  readonly message: string;
}

/** Everything the page has to tell. */
export interface Results {
  readonly runs: readonly CheckRun[];
  readonly failures: readonly Failure[];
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

/** The page can tell what it says; a missing part throws or has no words. */
function isReadable(result: StepResult): boolean {
  try {
    isComplete(result);
    return describeResult(result).every((line) => typeof line === "string");
  } catch {
    return false;
  }
}

/** Written by this page; it may be damaged. */
function isRun(v: unknown): v is CheckRun {
  if (!isObject(v) || typeof v["at"] !== "string") return false;
  const step = MEASURED_STEPS.find((s) => s === v["step"]);
  const { result, answer } = v;
  return (
    step !== undefined &&
    isObject(result) &&
    result["kind"] === KIND_OF_STEP[step] &&
    (answer === null || typeof answer === "string") &&
    isReadable(result as unknown as StepResult)
  );
}

function isFailure(v: unknown): v is Failure {
  return (
    isObject(v) &&
    ["step", "at", "name", "message"].every((k) => typeof v[k] === "string")
  );
}

/** Raise it whenever a result's shape changes: old ones are then dropped. */
const VERSION = 3;
const STORAGE_KEY = `theater-check-runs-v${VERSION}`;

type RunStorage = Pick<Storage, "getItem" | "setItem">;

/** What the browser kept; nothing when it is unreadable or blocked. */
export function loadResults(storage: RunStorage): Results {
  let kept: unknown = null;
  try {
    kept = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    // Damaged or blocked: the page starts empty.
  }
  const list = (key: keyof Results): unknown[] => {
    const value = isObject(kept) ? kept[key] : null;
    return Array.isArray(value) ? value : [];
  };
  return {
    runs: list("runs").filter(isRun),
    failures: list("failures").filter(isFailure),
  };
}

/** `false` when the browser refused to keep them beyond this visit. */
export function saveResults(
  storage: RunStorage,
  { runs, failures }: Results,
): boolean {
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ runs, failures }, roundNumbers),
    );
    return true;
  } catch {
    return false;
  }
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
  { runs, failures }: Results,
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
      failures,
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
  lost: "Motion: the phone lost its place during the fast moves.",
  paused: "Motion: the picture stopped for a moment during the fast moves.",
  "too-gentle": "Motion: the fast moves were too gentle to judge.",
  "no-data": "Motion: not measured, the fast part was not reached.",
};

const AGAIN = "Please repeat this step";
/** What to do about a fast part that could not be judged. */
const MOTION_ADVICE: Partial<Record<MotionResult["outcome"], string>> = {
  lost: `${AGAIN} in a bright room with things to see.`,
  paused: `${AGAIN} with all other apps closed.`,
  "too-gentle": `${AGAIN} and nod harder, as fast as you can.`,
};

/** The first fast part that could not be judged decides what to do. */
function motionAdvice({ segments }: MotionResult): string[] {
  const unjudged = segments.find(
    (s) => s.kind === "fast" && MOTION_ADVICE[s.outcome] !== undefined,
  );
  if (unjudged === undefined) return [];
  const { characters, outcome } = unjudged;
  const advice = MOTION_ADVICE[outcome]!;
  return characters === 0
    ? [advice]
    : [`With ${characters} characters. ${MOTION_TEXT[outcome]} ${advice}`];
}

function describeMotion(motion: MotionResult): string[] {
  const { mostCharacters } = motion;
  return [
    MOTION_TEXT[motion.outcome],
    ...(mostCharacters === null
      ? []
      : [`Other characters playing at the same time: ${mostCharacters} work.`]),
    ...motionAdvice(motion),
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
  if (recordings.length === 0) return `No recording was made. ${AGAIN}.`;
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
    describeRecordings(result.recordings),
  ];
}

function describeSwings({ shifts }: SwingsResult): string[] {
  const best = bestShift(shifts);
  const asked = shifts.takes.length;
  if (best === null) {
    return [`None of ${asked} swings could be read. ${AGAIN}.`];
  }
  return [
    `${best.count} of ${asked} swings could be read.`,
    `Sound and motion are ${ms(Math.abs(best.medianMs))} apart, varying by ${ms(best.spreadMs)}.`,
    ...(best.usable
      ? []
      : best.enoughTakes
        ? [
            `They vary too much. ${AGAIN}: one hard stop per swing, and quiet in between.`,
          ]
        : [`Five are needed. ${AGAIN}.`]),
  ];
}

function describeLatency({ latency }: LatencyRunResult): string[] {
  const { heardMs, clicksPlayed, measuredMs, reportedMs } = latency;
  const measured = (delayMs: number): string => {
    if (!latency.plausible) {
      return `Measured delay: ${ms(delayMs)}, which cannot be trusted. ${AGAIN} in a quiet room.`;
    }
    return latency.corrected
      ? `Measured delay: ${ms(delayMs)}.`
      : `Measured delay: ${ms(delayMs)}, not corrected. Do the six swings first. ${AGAIN} after them.`;
  };
  return [
    `The microphone heard ${heardMs.length} of ${clicksPlayed} clicks.`,
    ...(measuredMs === null ? [] : [measured(measuredMs)]),
    reportedMs === null
      ? "The browser reports no delay."
      : `The browser reports ${ms(reportedMs)}.`,
  ];
}

/** `false` for a run with a hole in it: it has to be done again. */
export function isComplete(result: StepResult): boolean {
  if (result.mic.endedEarly) return false;
  if (result.kind === "latency") return true;
  return (
    result.ar.complete &&
    (result.kind === "swings" || result.recordings.length > 0)
  );
}

function recorderErrors(result: StepResult): (string | null)[] {
  if (result.kind === "latency") return [result.latency.error];
  return result.kind === "mic"
    ? result.recordings.map((r) => r.error)
    : result.shifts.takes.map((t) => t.error);
}

/** What cut the sound short: the numbers then cover only a part. */
function describeSoundLoss(result: StepResult): string[] {
  const error = recorderErrors(result).find((e) => e !== null);
  return [
    ...(result.mic.endedEarly
      ? [`The microphone stopped during the run. ${AGAIN}.`]
      : []),
    ...(error === undefined
      ? []
      : [`The recording broke off: ${error}. ${AGAIN}.`]),
  ];
}

/** What a result says, one short sentence per line. */
export function describeResult(result: StepResult): string[] {
  if (result.kind === "latency") {
    return [...describeSoundLoss(result), ...describeLatency(result)];
  }
  const { complete, firstError } = result.ar;
  return [
    ...(complete ? [] : [`The run was interrupted or ended early. ${AGAIN}.`]),
    ...(firstError === null ? [] : [`An error during the run: ${firstError}`]),
    ...describeSoundLoss(result),
    ...(result.kind === "mic" ? describeMic(result) : describeSwings(result)),
  ];
}

/** Its words ask for another try, though the run may be complete. */
export function asksForRepeat(result: StepResult): boolean {
  return describeResult(result).some((line) => line.includes(AGAIN));
}

/** The newest usable shift between a file's time and real time. */
export function knownInputShiftMs(runs: readonly CheckRun[]): number | null {
  for (const { result } of [...runs].reverse()) {
    if (result.kind !== "swings") continue;
    const best = bestShift(result.shifts);
    if (best?.usable === true) return best.medianMs;
  }
  return null;
}
