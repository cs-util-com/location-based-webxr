/**
 * The numbers of a live run's log: how smooth the view was while it moved, how
 * long each renewal of the picture took and how fast each round trained. A
 * diagnostic buffer, not app state. Pure.
 *
 * @see live-log.ts.md
 */

import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import type { RoundResult } from "./live-trainer.js";

/** The value `part` of the way through `values` in order, by nearest rank;
 *  null without any. */
export function percentile(
  values: readonly number[],
  part: number,
): number | null {
  if (values.length === 0) return null;
  return percentileOfSorted(
    [...values].sort((a, b) => a - b),
    part,
  );
}

const ms = (n: number | null): string =>
  n === null ? "-" : `${String(Math.round(n))} ms`;
const db = (n: number | null): string =>
  n === null ? "not measured" : `${n.toFixed(2)} dB`;

export interface RoundNumbers {
  /** Time between two pictures of the moving view, ms. */
  gap(ms: number): void;
  /** A renewal: the step it shows and the ms until it was in the picture. */
  renewed(step: number, tookMs: number): void;
  /** The round's line; the next one starts empty. */
  line(r: RoundResult, kept: boolean): string;
}

export function createRoundNumbers(): RoundNumbers {
  let gaps: number[] = [];
  let renewals: string[] = [];
  return {
    gap: (n) => void gaps.push(n),
    renewed: (step, took) => void renewals.push(`${String(step)}: ${ms(took)}`),
    line(r, kept) {
      const { rest, moving } = r.speed;
      const rate = (x: typeof rest): string =>
        x.s < 0.05 ? "-" : (x.steps / x.s).toFixed(1);
      const text = [
        `round ${String(r.round)} ended at step ${String(r.step)}, ${String(r.splats)} splats, held out ${db(r.heldOutDb)}, trained on ${db(r.atCameraDb)}, ${kept ? "kept" : "worse, the one before is kept"}`,
        `steps a second at rest ${rate(rest)} over ${rest.s.toFixed(0)} s, while moving ${rate(moving)} over ${moving.s.toFixed(0)} s`,
        `between two pictures of the moving view: middle ${ms(percentile(gaps, 0.5))}, 95th of a hundred ${ms(percentile(gaps, 0.95))}, of ${String(gaps.length)}`,
        `renewals (step: time until shown) ${renewals.length === 0 ? "none" : renewals.join(", ")}`,
      ].join("; ");
      gaps = [];
      renewals = [];
      return text;
    },
  };
}
