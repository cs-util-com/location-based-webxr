/**
 * The numbers of a live run's log: how smooth the view was while it moved, how
 * long each renewal of the picture took and how fast it trained. A
 * diagnostic buffer, not app state. Pure.
 *
 * @see live-log.ts.md
 */

import { nearestRankPercentile } from "gps-plus-slam-app-framework/utils/percentile";
import type { RunResult } from "./live-trainer.js";

/** The value `part` of the way through `values` in order, by nearest rank;
 *  null without any. */
export function percentile(
  values: readonly number[],
  part: number,
): number | null {
  return values.length === 0 ? null : nearestRankPercentile(values, part);
}

const ms = (n: number | null): string =>
  n === null ? "-" : `${String(Math.round(n))} ms`;
const db = (n: number | null): string =>
  n === null ? "not measured" : `${n.toFixed(2)} dB`;

/** The scores of a finished splat and of the one a longer run made of it. */
export function bothScores(
  ...both: readonly [
    { step: number; result: RunResult | null },
    { step: number; result: RunResult | null },
  ]
): string {
  const [first, sharper] = both.map(
    ({ step, result: r }) =>
      `step ${String(step)}, held out ${db(r?.heldOutDb ?? null)}, trained on ${db(r?.atCameraDb ?? null)}`,
  );
  return `first splat: ${first ?? ""}; sharper one: ${sharper ?? ""}`;
}

export interface RunNumbers {
  /** Time between two pictures of the moving view, ms. */
  gap(ms: number): void;
  /** A renewal: the step it shows and the ms until it was in the picture. */
  renewed(step: number, tookMs: number): void;
  /** The run's last line. */
  line(r: RunResult): string;
}

export function createRunNumbers(): RunNumbers {
  const gaps: number[] = [];
  const renewals: string[] = [];
  return {
    gap: (n) => void gaps.push(n),
    renewed: (step, took) => void renewals.push(`${String(step)}: ${ms(took)}`),
    line(r) {
      const { steps, s, restedS } = r.speed;
      return [
        `the run ended at step ${String(r.step)}, ${String(r.splats)} splats, held out ${db(r.heldOutDb)}, trained on ${db(r.atCameraDb)}`,
        `steps a second ${s < 0.05 ? "-" : (steps / s).toFixed(1)} over ${s.toFixed(0)} s, rested ${restedS.toFixed(0)} s`,
        `between two pictures of the moving view: middle ${ms(percentile(gaps, 0.5))}, 95th of a hundred ${ms(percentile(gaps, 0.95))}, of ${String(gaps.length)}`,
        `renewals (step: time until shown) ${renewals.length === 0 ? "none" : renewals.join(", ")}`,
      ].join("; ");
    },
  };
}
