/**
 * The frame target, checked from a run's exact threshold counts.
 *
 * @see frame-target.ts.md
 */

import type { FrameOverCount } from './frame-histogram.js';

/** A frame target: no interval over `hardMs`, at most `softAllowed` over `softMs`. */
export interface FrameTarget {
  readonly hardMs: number;
  readonly softMs: number;
  readonly softAllowed: number;
}

/**
 * In a warm run of the scripted zoom on one phone, no frame over 50 ms and
 * at most 5 over 33 ms. The thresholds were set for a 60 Hz display, where
 * both lines sit within rAF jitter of a period multiple: 33 ms sits 0.3 ms
 * under two periods (33.3 ms, one dropped frame), 50 ms sits on three, and
 * "over" is strictly greater. So the count catches one drop most of the
 * time, and two drops in a row only when jitter pushes the interval past
 * the line (the open question the sidecar keeps on intervals that land on
 * whole periods). 5 allows a handful of single drops per run.
 */
export const FRAME_TARGET: FrameTarget = {
  hardMs: 50,
  softMs: 33,
  softAllowed: 5,
};

/**
 * "A handful" is set to 5 and also reported at 3 and 10, so a run shows how
 * close it is to the line.
 */
export const FRAME_TARGET_HANDFULS: readonly number[] = [3, 5, 10];

export interface FrameTargetVerdict {
  readonly pass: boolean;
  /** Intervals over `target.hardMs`. */
  readonly overHard: number;
  /** Intervals over `target.softMs`. */
  readonly overSoft: number;
  readonly target: FrameTarget;
  /** The same check with `softAllowed` replaced by each handful, in the order given. */
  readonly handfuls: readonly {
    readonly allowed: number;
    readonly pass: boolean;
  }[];
}

const isCount = (n: number) => Number.isInteger(n) && n >= 0;

function countAt(over: readonly FrameOverCount[], thresholdMs: number): number {
  const hit = over.find((o) => o.thresholdMs === thresholdMs);
  if (hit === undefined) {
    throw new RangeError(
      `no count at ${thresholdMs} ms; the run counted ${over.map((o) => o.thresholdMs).join(', ') || 'nothing'}`
    );
  }
  return hit.count;
}

/**
 * Checks a run's exact counts (`FrameHistogramSnapshot.over`) against a
 * target.
 *
 * @throws RangeError when the counts do not include the target's two
 *   thresholds (an uncounted threshold would read as zero frames over it,
 *   a silent PASS), or when `softAllowed` or a handful is not a
 *   non-negative integer.
 */
export function checkFrameTarget(
  over: readonly FrameOverCount[],
  target: FrameTarget = FRAME_TARGET,
  handfuls: readonly number[] = FRAME_TARGET_HANDFULS
): FrameTargetVerdict {
  for (const allowed of [target.softAllowed, ...handfuls]) {
    if (!isCount(allowed)) {
      throw new RangeError(
        `an allowed count must be a non-negative integer, got ${String(allowed)}`
      );
    }
  }
  const overHard = countAt(over, target.hardMs);
  const overSoft = countAt(over, target.softMs);
  const passWith = (allowed: number) => overHard === 0 && overSoft <= allowed;
  return {
    pass: passWith(target.softAllowed),
    overHard,
    overSoft,
    target,
    handfuls: handfuls.map((allowed) => ({ allowed, pass: passWith(allowed) })),
  };
}
