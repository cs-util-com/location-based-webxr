/**
 * The two records that say what is kept of a recording's training: the
 * job's (the recording and how its walk was cut into stretches) and a
 * finished stretch's (its files, numbers and verdict); and the judgement of
 * a record read back, which decides whether it may be used, replaced or
 * must be left alone. Pure.
 *
 * @see kept-records.ts.md
 */

import {
  isWalkedLine,
  type WalkedLine,
} from "../splat-view/splat-package-format.js";
import type {
  TrainerAdapter,
  TrainOutcome,
  WindowJudgement,
  WindowMetrics,
} from "./trainer-adapter.js";
import type { TrainerPageState, WindowState } from "./trainer-page-slice.js";

/**
 * The version both records are written in. RAISE IT when a field changes
 * its meaning or a new one is required, and keep a reader for the version
 * left behind ({@link Readers}). The field is called `version` and stands
 * at the top of the record in every version, or an older page could not
 * tell a newer record from a damaged one.
 */
export const RECORD_VERSION = 1;

type Census = NonNullable<NonNullable<TrainerPageState["recording"]>["census"]>;

/** One way the walk was cut into stretches. */
export interface KeptPlan {
  readonly id: string;
  /** The stretches' keys, along the walk. */
  readonly stretches: readonly string[];
  /** When its training last started (epoch ms). */
  readonly startedAt: number;
  readonly line: WalkedLine | null;
}

export interface JobRecord {
  readonly version: number;
  /** The recording's file name. */
  readonly name: string;
  readonly census: Census;
  readonly plans: readonly KeptPlan[];
}

/** What is known of a finished stretch, beside its two files. */
export interface StretchFacts {
  readonly index: number;
  readonly fromM: number;
  readonly toM: number;
  readonly frames: number;
  readonly trainer: TrainerAdapter["kind"];
  readonly attempt: number;
  /** A failed or cancelled run has no splat to keep. */
  readonly outcome: Exclude<TrainOutcome, "failed" | "cancelled">;
  readonly metrics: WindowMetrics | null;
  readonly judgement: WindowJudgement;
  readonly trainingS: number | null;
  readonly decision: WindowState["decision"];
  /** What made it, for the log: never compared. */
  readonly madeBy: { readonly page: string; readonly settings: object };
}

export interface StretchRecord extends StretchFacts {
  readonly version: number;
  /** File names within the stretch's own folder, with the sizes written. */
  readonly ply: string;
  readonly plyBytes: number;
  readonly look: string | null;
  readonly lookBytes: number | null;
}

export type Json = Readonly<Record<string, unknown>>;

/** How each version's record is read into today's; null when a field that
 *  version needs is missing or wrong. */
export type Readers<T> = Readonly<Record<number, (raw: Json) => T | null>>;

export type Judged<T> =
  | { readonly kind: "ok"; readonly record: T }
  | { readonly kind: "damaged" }
  /** Written by a newer page: not to be used, replaced or deleted. */
  | { readonly kind: "newer" }
  /** Of an older version nobody left a reader for: not to be replaced. */
  | { readonly kind: "older" };

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
// The checks a record is read with; the live page's own record uses them too.
export const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isVersion = (v: unknown): v is number =>
  isNumber(v) && Number.isInteger(v) && v >= 0;
export const isPositive = (v: unknown): boolean => isNumber(v) && v > 0;
export const isText = (v: unknown): v is string => typeof v === "string";
export const isFlag = (v: unknown): boolean => typeof v === "boolean";
export const oneOf =
  (...values: readonly unknown[]) =>
  (v: unknown): boolean =>
    values.includes(v);
export const orNull =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === null || check(v);
export const listOf =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    Array.isArray(v) && v.every(check);
export const fileOf =
  (ending: string) =>
  (v: unknown): boolean =>
    isText(v) && v.endsWith(ending) && !v.includes("/");

type Checks<T> = { readonly [K in keyof Required<T>]: (v: unknown) => boolean };
/** Whether an object's fields pass; naming every field of `T` is the
 *  compiler's to demand, so a new field cannot be forgotten here. */
export const shaped =
  <T>(checks: Checks<T>) =>
  (v: unknown): boolean =>
    isObject(v) &&
    Object.entries<(field: unknown) => boolean>(checks).every(([name, check]) =>
      check(v[name]),
    );

const isJob = shaped<JobRecord>({
  version: isNumber,
  name: isText,
  census: shaped<Census>({
    frames: isNumber,
    skippedFrames: isNumber,
    otherSizeFrames: isNumber,
    pathM: isNumber,
    medianSpacingM: orNull(isNumber),
    frameWidth: isNumber,
    frameHeight: isNumber,
    depthSamples: isNumber,
  }),
  plans: listOf(
    shaped<KeptPlan>({
      id: isText,
      stretches: listOf(isText),
      startedAt: isNumber,
      line: orNull(isWalkedLine),
    }),
  ),
});

const isStretch = shaped<StretchRecord>({
  version: isNumber,
  ply: fileOf(".ply"),
  plyBytes: isPositive,
  look: orNull(fileOf(".jpg")),
  lookBytes: orNull(isNumber),
  index: isNumber,
  fromM: isNumber,
  toM: isNumber,
  frames: isNumber,
  trainer: oneOf("gpu", "practice"),
  attempt: isNumber,
  outcome: oneOf("finished", "deadline", "gpu-lost"),
  metrics: orNull(
    shaped<WindowMetrics>({
      atCameraDb: isNumber,
      heldOutDb: orNull(isNumber),
      photosUsed: isNumber,
      positions: oneOf(undefined, "recorded", "corrected"),
    }),
  ),
  judgement: shaped<WindowJudgement>({
    verdict: oneOf("good", "weak", "poor"),
    reasons: listOf(isText),
    say: isText,
    retryHelps: (v) => v === undefined || isFlag(v),
  }),
  trainingS: orNull(isNumber),
  decision: oneOf("keep", "discard", null),
  madeBy: shaped<StretchFacts["madeBy"]>({ page: isText, settings: isObject }),
});

/** A job kept without the count of photos of another size reads as 0. */
const withSizeCount = (raw: Json): Json =>
  isObject(raw.census)
    ? { ...raw, census: { otherSizeFrames: 0, ...raw.census } }
    : raw;

/** The readers of the job's record, by version. */
export const JOB_READERS: Readers<JobRecord> = {
  1: (raw) => {
    const job = withSizeCount(raw);
    return isJob(job) ? (job as unknown as JobRecord) : null;
  },
};

/** The readers of a stretch's record, by version. */
export const STRETCH_READERS: Readers<StretchRecord> = {
  1: (raw) => (isStretch(raw) ? (raw as unknown as StretchRecord) : null),
};

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * What a record read back is. The order matters: not JSON, or a version that
 * is no whole number of 0 or more, is damaged; then a version above `own` is
 * newer, whatever else the record holds; only then are the fields asked, by
 * the rules of the record's own version.
 */
export function judgeRecord<T>(
  text: string,
  readers: Readers<T>,
  own: number = RECORD_VERSION,
): Judged<T> {
  const raw = parse(text);
  const version = isObject(raw) ? raw["version"] : undefined;
  if (!isObject(raw) || !isVersion(version)) return { kind: "damaged" };
  if (version > own) return { kind: "newer" };
  const read = readers[version];
  if (read === undefined) return { kind: "older" };
  const record = read(raw);
  return record === null ? { kind: "damaged" } : { kind: "ok", record };
}
