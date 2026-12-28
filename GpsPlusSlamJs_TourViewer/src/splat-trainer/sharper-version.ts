/**
 * The sharper version of a finished stretch: what the page's state holds of
 * it beside the first version, and the rules that read the two together -
 * when one is offered, how long it will take on this device, and which of
 * the two counts. The first version's own fields are never part of it, so
 * nothing that happens to a sharper version can change them. Pure.
 *
 * @see sharper-version.ts.md
 */

import type {
  TrainOutcome,
  TrainStage,
  TrainTiming,
  VersionName,
  WindowJudgement,
  WindowMetrics,
} from "./trainer-adapter.js";

/** What was measured of one version of a stretch. */
export interface VersionResult {
  readonly metrics: WindowMetrics | null;
  readonly judgement: WindowJudgement | null;
  readonly trainingS: number | null;
}

export interface SharperVersion extends VersionResult {
  /** `failed`: it came to nothing, for any reason; `why` says which. */
  readonly status: "queued" | "training" | "ready" | "failed";
  /** 0 to 1 while it trains. */
  readonly progress: number;
  readonly secondsLeft: number | null;
  readonly stage: TrainStage | null;
  /** Why there is none to choose, in a sentence. */
  readonly why: string | null;
  /** True when another run may end better than the one that failed. */
  readonly retryHelps: boolean;
  /** It trains with less memory: on its second try, or from the start where
   *  the first version already needed that. */
  readonly lessMemory: boolean;
  /** The version the person chose for the whole walk; null while they have
   *  not. */
  readonly choice: VersionName | null;
}

/** Whether a first run that ended so left a splat. The time limit scores and
 *  exports what is there, so it does; a run it left nothing of is `failed`. */
export const leavesSplat = (outcome: TrainOutcome | null): boolean =>
  outcome === "finished" || outcome === "deadline";

/** What the rules read of a stretch. */
export interface TwoVersions extends VersionResult {
  readonly status: string;
  readonly outcome: TrainOutcome | null;
  /** How long the first version took; null when nothing measured it. */
  readonly timing: TrainTiming | null;
  /** How many times the first version's steps a sharper one trains. */
  readonly stepGain: number;
  readonly sharper: SharperVersion | null;
}

/** A sharper version that was asked for and has not begun. */
export const askedVersion = (lessMemory: boolean): SharperVersion => ({
  status: "queued",
  progress: 0,
  secondsLeft: null,
  stage: null,
  metrics: null,
  judgement: null,
  trainingS: null,
  why: null,
  retryHelps: false,
  lessMemory,
  choice: null,
});

/** The first version is there: trained to its end, or as far as its time limit
 *  let it. A run that failed is over too and left nothing. */
export const isFinished = (
  w: Pick<TwoVersions, "status" | "outcome">,
): boolean => w.status === "done" && leavesSplat(w.outcome);

/** A finished stretch can have one sharper version, when that has more steps
 *  than the first, and another try when the first try failed for a cause that
 *  can pass. */
export const canSharpen = (w: TwoVersions): boolean =>
  isFinished(w) &&
  (w.sharper === null ||
    (w.sharper.status === "failed" && w.sharper.retryHelps)) &&
  w.stepGain > 1;

/** Both versions are there to be compared. */
export const canCompare = (w: TwoVersions): boolean =>
  w.sharper?.status === "ready";

/**
 * How long the sharper version of `w` will take on this device, in seconds:
 * the first one's steps scaled to the sharper one's, and its loading and
 * checking once. Null when the first was not measured.
 */
export function sharperSeconds(
  w: Pick<TwoVersions, "timing" | "stepGain">,
): number | null {
  if (w.timing === null) return null;
  const s = w.timing.stepsS * w.stepGain + w.timing.otherS;
  return Number.isFinite(s) && s >= 0 ? s : null;
}

/** The version that counts and goes into the file: the first one, until the
 *  person keeps a finished sharper one. */
export const keptVersion = (w: TwoVersions): VersionName =>
  canCompare(w) && w.sharper?.choice === "sharper" ? "sharper" : "first";

/** What was measured of `version` of `w`. */
export function resultOf(w: TwoVersions, version: VersionName): VersionResult {
  const { metrics, judgement, trainingS } =
    version === "sharper" && w.sharper !== null ? w.sharper : w;
  return { metrics, judgement, trainingS };
}

export const keptResult = (w: TwoVersions): VersionResult =>
  resultOf(w, keptVersion(w));

/**
 * Why a sharper run came to nothing, or null when it gave a version to
 * choose. A run cut off by its time limit counts as nothing: it had fewer
 * steps than it was offered for. So does one that came out poor.
 */
export function whyNoVersion(
  outcome: TrainOutcome,
  judgement: WindowJudgement,
): string | null {
  if (outcome === "deadline") return "It ran out of time before it was done.";
  if (outcome !== "finished") return judgement.say;
  return judgement.verdict === "poor"
    ? `It did not come out well enough. ${judgement.say}`
    : null;
}

/** Whether another sharper run may end better: after a lost card, too little
 *  memory or an error, unless the error said no. More of the same time or
 *  steps would give the same again. */
export const sharperRetryHelps = (
  outcome: TrainOutcome,
  judgement: WindowJudgement,
): boolean =>
  (outcome === "gpu-lost" || outcome === "failed") &&
  judgement.retryHelps !== false;
