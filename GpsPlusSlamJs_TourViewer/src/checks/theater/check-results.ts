/**
 * The results file: what it holds, how it survives a reload, and what each
 * step's result says in plain words.
 *
 * Sidecar: `check-results.ts.md`.
 */

import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import type { MicHealth } from "../../theater/mic-recorder";
import type { DeviceFacts } from "../device-facts";
import {
  isObject,
  loadKept,
  roundNumbers,
  saveKept,
  type Failure,
  type PageStorage,
} from "../step-page";
import {
  bestShift,
  type AtLimit,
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

/** The page can tell what it says; a missing part throws or has no words. */
function isReadable(run: CheckRun): boolean {
  try {
    return describeRun(run).every((line) => typeof line === "string");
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
    isReadable(v as unknown as CheckRun)
  );
}

/** Raise it whenever a result's shape changes: old ones are then dropped. */
const VERSION = 5;
const STORAGE_KEY = `theater-check-runs-v${VERSION}`;

/** What the browser kept; nothing when it is unreadable or blocked. */
export function loadResults(storage: PageStorage): Results {
  const { entries, failures } = loadKept(storage, STORAGE_KEY, "runs", isRun);
  return { runs: entries, failures };
}

/** `false` when the browser refused to keep them beyond this visit. */
export const saveResults = (
  storage: PageStorage,
  { runs, failures }: Results,
): boolean => saveKept(storage, STORAGE_KEY, { runs, failures });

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
      contents:
        "Numbers, and this phone's model and browser. No sound, no positions, no camera picture.",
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
const db = (v: number): string => `${Math.round(v)} dB`;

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

/** A verdict in words: at every limit, at some of them, or at none. */
function inWords<T>(
  at: readonly AtLimit[],
  [all, some, none]: readonly [T, T, T],
): T {
  if (at.every((l) => l.holds)) return all;
  return at.some((l) => l.holds) ? some : none;
}

/** A person who counts out loud is never this quiet, dB of full scale. */
const SILENT_DB = -100;

function describeVoice(voice: VoiceResult): string[] {
  const { speechDb, marginDb, leak, speakerHeard } = voice;
  if (
    speechDb === null ||
    marginDb === null ||
    leak === null ||
    speakerHeard === null
  ) {
    return [`Voice and speaker: not measured. ${AGAIN}.`];
  }
  if (speechDb <= SILENT_DB) {
    return [
      `Voice and speaker: the recording is silent. Is the microphone switched off for all apps? ${AGAIN}.`,
    ];
  }
  const tones = db(leak.overRoomAtPitchDb);
  return [
    `Voice: the microphone ${inWords(voice.live, ["heard you", "heard you only weakly", "hardly heard you"])}, ${db(marginDb)} over the room.`,
    inWords(speakerHeard, [
      `Speaker: its tones can be heard in the recording, ${tones} over the room.`,
      `Speaker: its tones can be heard only weakly in the recording, ${tones} over the room.`,
      `Speaker: its tones cannot be told from the room, ${tones} over it.`,
    ]),
  ];
}

/** Which of the three limits of "silent" the words go by. */
const HOLES_AT = 1;

function describeHoles(recordings: readonly RecordingResult[]): string[] {
  const holes = recordings
    .flatMap(({ silences }) => silences?.[HOLES_AT] ?? [])
    .reduce((a, b) => (b.longestMs > a.longestMs ? b : a), {
      limit: 0,
      count: 0,
      longestMs: 0,
    });
  if (holes.count === 0) return [];
  const { limit, count, longestMs } = holes;
  return [
    `Recording: ${count} silent ${count === 1 ? "hole" : "holes"} (below ${db(20 * Math.log10(limit))}), the longest ${ms(longestMs)}.`,
  ];
}

function describeRecordings(recordings: readonly RecordingResult[]): string[] {
  if (recordings.length === 0) return [`No recording was made. ${AGAIN}.`];
  const grown = recordings.map(({ deficit, steady }) => ({
    growthMs: deficit.growthMs === null ? null : Math.abs(deficit.growthMs),
    steady,
  }));
  const unread = grown.some((g) => g.growthMs === null);
  if (unread) return [`Recording: too short or unreadable. ${AGAIN}.`];
  const worst = grown.reduce((a, b) => (b.growthMs! > a.growthMs! ? b : a));
  const missing = inWords(worst.steady, [
    "no sound",
    "a little sound",
    "sound",
  ]);
  return [
    `Recording: ${missing} went missing over time (${ms(worst.growthMs!)}).`,
    ...describeHoles(recordings),
  ];
}

function describeMic(result: MicResult, soundBrokeOff: boolean): string[] {
  return [
    ...describeMotion(result.motion),
    ...(soundBrokeOff
      ? [
          "Voice, speaker and recording: not judged, because the sound broke off.",
        ]
      : [
          ...describeVoice(result.voice),
          ...describeRecordings(result.recordings),
        ]),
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

/** The phone's own clicks are easy to hear: fewer mean too little volume. */
export const MIN_SPEAKER_CLICKS = 6;
/** The answer that makes a delay the earphones' own. */
export const IN_EARPHONES = "In the earphones";

/** What the clicks say about the thing the step is for. */
function describeSource(
  { step, answer }: CheckRun,
  { heardMs, reportedMs }: LatencyStepResult,
): string[] {
  const heard = heardMs.length;
  if (step === "speaker") {
    return heard >= MIN_SPEAKER_CLICKS
      ? []
      : [
          `At least ${MIN_SPEAKER_CLICKS} are needed. ${AGAIN} with a higher media volume.`,
        ];
  }
  if (heard === 0 && reportedMs === null) {
    return [
      `Nothing was measured. ${AGAIN} and hold the earphone at the phone's microphone.`,
    ];
  }
  return answer === null || answer === IN_EARPHONES
    ? []
    : [
        "You did not hear the clicks in the earphones, so this delay does not belong to the earphones. While it records, the browser can move the sound to the phone.",
      ];
}

function describeLatency(
  run: CheckRun,
  { latency }: LatencyRunResult,
): string[] {
  const { heardMs, clicksPlayed, measuredMs, reportedMs } = latency;
  const measured = (delayMs: number): string => {
    if (!latency.plausible) {
      return `Measured delay: ${ms(delayMs)}, which cannot be trusted. ${AGAIN} in a quiet room.`;
    }
    return latency.corrected
      ? `Measured delay: ${ms(delayMs)}.`
      : `Measured delay: ${ms(delayMs)}, not corrected. Do the six swings first. ${AGAIN} after them.`;
  };
  const heard = latency.readable
    ? [
        `The microphone heard ${heardMs.length} of ${clicksPlayed} clicks.`,
        ...(measuredMs === null ? [] : [measured(measuredMs)]),
        ...describeSource(run, latency),
      ]
    : [`The recording could not be read. ${AGAIN}.`];
  return [
    ...heard,
    reportedMs === null
      ? "The browser reports no delay."
      : `The browser reports ${ms(reportedMs)}.`,
  ];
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
  const { endedEarly, timesMuted, mutedAtEnd } = result.mic;
  return [
    ...(endedEarly ? [`The microphone stopped during the run. ${AGAIN}.`] : []),
    ...(timesMuted > 0 || mutedAtEnd
      ? [
          `The microphone was muted during the run, perhaps by a call or another app. ${AGAIN}.`,
        ]
      : []),
    ...(error === undefined
      ? []
      : [`The recording broke off: ${error}. ${AGAIN}.`]),
  ];
}

/** What a run says, one short sentence per line. */
export function describeRun(run: CheckRun): string[] {
  const { result } = run;
  const soundLoss = describeSoundLoss(result);
  if (result.kind === "latency") {
    return [...soundLoss, ...describeLatency(run, result)];
  }
  const { complete, firstError } = result.ar;
  return [
    ...(complete ? [] : [`The run was interrupted or ended early. ${AGAIN}.`]),
    ...(firstError === null ? [] : [`An error during the run: ${firstError}`]),
    ...soundLoss,
    ...(result.kind === "mic"
      ? describeMic(result, soundLoss.length > 0)
      : describeSwings(result)),
  ];
}

/**
 * `false` while its own words ask for another try: a step that is marked
 * done is not repeated.
 */
export function isComplete(run: CheckRun): boolean {
  return !describeRun(run).some((line) => line.includes(AGAIN));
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
