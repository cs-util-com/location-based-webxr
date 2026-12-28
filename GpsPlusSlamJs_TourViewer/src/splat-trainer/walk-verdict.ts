/**
 * One verdict for a walk that is trained in pieces: what its finished pieces
 * are together, which of them stands for the walk, and where the walk is
 * weaker than its verdict says. Pure.
 *
 * @see walk-verdict.ts.md
 */

import {
  isFinished,
  keptResult,
  type TwoVersions,
  type VersionResult,
} from "./sharper-version.js";
import type { Verdict, WindowJudgement } from "./trainer-adapter.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";

/** What the verdict reads of a piece. */
export interface WalkPiece extends TwoVersions {
  readonly fromM: number;
  readonly toM: number;
  /** How many photos of it were held out of training. */
  readonly holdouts: number;
}

/** A part of the walk, in walked metres. */
export interface WalkSpan {
  readonly fromM: number;
  readonly toM: number;
}

const RANK: Readonly<Record<Verdict, number>> = { poor: 0, weak: 1, good: 2 };

/** The mean of `value` over `items`, each counted `weight` times; null when
 *  none has a value. An item of no weight counts once. */
function mean<T>(
  items: readonly T[],
  value: (item: T) => number | null,
  weight: (item: T) => number,
): number | null {
  let sum = 0;
  let of = 0;
  for (const item of items) {
    const v = value(item);
    if (v === null) continue;
    const w = Math.max(1, weight(item));
    sum += v * w;
    of += w;
  }
  return of === 0 ? null : sum / of;
}

/** The verdict of a mean over held-out photos, by the bars of one piece. A
 *  walk without such photos is weak, unless no piece of it is even that. */
function verdictOf(heldOutDb: number | null, all: readonly Verdict[]): Verdict {
  if (heldOutDb === null)
    return all.every((v) => v === "poor") ? "poor" : "weak";
  if (heldOutDb >= TRAINER_DEFAULTS.goodHeldOutDb) return "good";
  return heldOutDb >= TRAINER_DEFAULTS.weakHeldOutDb ? "weak" : "poor";
}

/**
 * What was measured of the finished ones of `pieces` together, in the
 * versions that count, or null when none is finished. A single piece speaks
 * for itself. Of several, every held-out photo counts the same, whichever
 * piece it lies in; the reasons are those of the pieces that are not good.
 */
export function walkResult(pieces: readonly WalkPiece[]): VersionResult | null {
  const finished = pieces.filter(isFinished);
  const results = finished.map((piece) => ({ piece, ...keptResult(piece) }));
  const [first] = results;
  if (first === undefined) return null;
  if (results.length === 1) {
    const { metrics, judgement, trainingS } = first;
    return { metrics, judgement, trainingS };
  }
  const heldOutDb = mean(
    results,
    (r) => r.metrics?.heldOutDb ?? null,
    (r) => r.piece.holdouts,
  );
  const atCameraDb = mean(
    results,
    (r) => r.metrics?.atCameraDb ?? null,
    (r) => r.metrics?.photosUsed ?? 0,
  );
  const judged = results.flatMap((r) => r.judgement ?? []);
  const verdicts = judged.map((j) => j.verdict);
  const byMean = verdictOf(heldOutDb, verdicts);
  // A piece can be worse than its sharpness says: one that ran out of time.
  const verdict = verdicts.some((v) => RANK[v] >= RANK[byMean])
    ? byMean
    : verdicts.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "poor");
  const reasons =
    verdict === "good"
      ? []
      : judged.filter((j) => j.verdict !== "good").flatMap((j) => j.reasons);
  const judgement: WindowJudgement = {
    verdict,
    reasons: [...new Set(reasons)],
    say:
      heldOutDb === null
        ? (judged[0]?.say ?? "")
        : `It shows photos it did not train on at ${heldOutDb.toFixed(1)} dB.`,
  };
  const sum = (of: (r: VersionResult) => number): number =>
    results.reduce((n, r) => n + of(r), 0);
  return {
    metrics:
      atCameraDb === null
        ? null
        : {
            atCameraDb,
            heldOutDb,
            photosUsed: sum((r) => r.metrics?.photosUsed ?? 0),
          },
    judgement,
    trainingS: sum((r) => r.trainingS ?? 0),
  };
}

/** `pieces` as parts of the walk, those that touch joined. */
export function spansOf(pieces: readonly WalkSpan[]): WalkSpan[] {
  const out: { fromM: number; toM: number }[] = [];
  for (const { fromM, toM } of pieces) {
    const last = out.at(-1);
    if (last !== undefined && fromM - last.toM < 0.5) last.toM = toM;
    else out.push({ fromM, toM });
  }
  return out;
}

/** The parts of the walk whose piece is a class below the walk's verdict. A
 *  piece no held-out photo checked is not known to be. */
export function weakerSpans(pieces: readonly WalkPiece[]): WalkSpan[] {
  const whole = walkResult(pieces)?.judgement?.verdict;
  if (whole === undefined) return [];
  return spansOf(
    pieces.filter((p) => {
      if (!isFinished(p)) return false;
      const { judgement, metrics } = keptResult(p);
      return (
        judgement !== null &&
        (metrics?.heldOutDb ?? null) !== null &&
        RANK[judgement.verdict] < RANK[whole]
      );
    }),
  );
}

/** The finished one of `pieces` that came out best, for the one picture of
 *  the walk; undefined without one. On a tie the earlier. */
export function bestPiece<P extends WalkPiece>(
  pieces: readonly P[],
): P | undefined {
  const score = (p: P): number => {
    const { metrics } = keptResult(p);
    return metrics?.heldOutDb ?? (metrics?.atCameraDb ?? 0) - 1000;
  };
  let best: P | undefined;
  for (const p of pieces) {
    if (isFinished(p) && (best === undefined || score(p) > score(best)))
      best = p;
  }
  return best;
}
