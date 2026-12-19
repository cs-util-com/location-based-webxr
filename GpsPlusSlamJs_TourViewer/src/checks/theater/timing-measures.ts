/**
 * The two time shifts a recorded take needs: between its sound and its
 * motion, and between a sound the app plays and the moment it is heard.
 *
 * Sidecar: `timing-measures.ts.md`.
 */

import { interpolatingMedian } from "gps-plus-slam-app-framework/utils/median";

/** Fewer takes say nothing about how much the shift varies. */
export const MIN_TAKES = 5;

/** The answer is given at each of these, ms, never at one alone. */
const SPREAD_BOUNDS_MS = [40, 80, 120] as const;
/** The widest of them. Takes or clicks further apart hold a wrong pair. */
const MAX_SPREAD_MS = 120;

export interface ShiftSummary {
  readonly count: number;
  /** Not the mean: one wrong pair would move that. */
  readonly medianMs: number;
  /** Largest minus smallest. */
  readonly spreadMs: number;
  readonly enoughTakes: boolean;
  /** Enough takes, all within the widest bound: good for a correction. */
  readonly usable: boolean;
  /** Does one fixed correction serve every take? Per bound. */
  readonly oneValueServes: readonly {
    readonly boundMs: number;
    readonly holds: boolean;
  }[];
}

export function summarizeShifts(
  shiftsMs: readonly number[],
): ShiftSummary | null {
  if (shiftsMs.length === 0) return null;
  const spreadMs = Math.max(...shiftsMs) - Math.min(...shiftsMs);
  const enoughTakes = shiftsMs.length >= MIN_TAKES;
  return {
    count: shiftsMs.length,
    medianMs: interpolatingMedian(shiftsMs),
    spreadMs,
    enoughTakes,
    usable: enoughTakes && spreadMs <= MAX_SPREAD_MS,
    oneValueServes: SPREAD_BOUNDS_MS.map((boundMs) => ({
      boundMs,
      holds: enoughTakes && spreadMs <= boundMs,
    })),
  };
}

export interface LatencyReading {
  /** What the browser reports, ms. */
  readonly baseMs: number;
  readonly outputMs: number | null;
  /** From "play" to the microphone, per click heard, ms. */
  readonly heardMs: readonly number[];
  /** The microphone's own lateness is already taken off `heardMs`. */
  readonly corrected: boolean;
}

export interface LatencyResult {
  readonly reportedMs: number | null;
  readonly measuredMs: number | null;
  readonly measuredSpreadMs: number | null;
  readonly usedMs: number | null;
  readonly source: "measured" | "reported" | "none";
  readonly corrected: boolean;
  /** `false` for a measured delay that may not be one. */
  readonly plausible: boolean;
  /** A corrected, plausible measurement confirms the used value. */
  readonly verified: boolean;
}

/** Nothing is heard before it is played, and no earphone is this late. */
const MAX_LATENCY_MS = 800;
/** One click alone may be another one's: only a second can contradict it. */
const MIN_CLICKS = 2;

/**
 * The reported value is trusted while the microphone agrees with it within
 * one audio buffer (`baseMs`); otherwise what was heard counts, unless it
 * cannot be a delay or the clicks do not agree on one.
 */
export function judgeLatency(reading: LatencyReading): LatencyResult {
  const { baseMs, outputMs, heardMs, corrected } = reading;
  const reportedMs = outputMs === null ? null : baseMs + outputMs;
  const measuredMs = heardMs.length > 0 ? interpolatingMedian(heardMs) : null;
  const measuredSpreadMs =
    measuredMs === null ? null : Math.max(...heardMs) - Math.min(...heardMs);
  const plausible =
    measuredMs === null ||
    (measuredMs >= 0 &&
      measuredMs <= MAX_LATENCY_MS &&
      heardMs.length >= MIN_CLICKS &&
      measuredSpreadMs! <= MAX_SPREAD_MS);
  const heard = plausible ? measuredMs : null;
  const useReport =
    reportedMs !== null &&
    (heard === null || Math.abs(heard - reportedMs) <= baseMs);
  return {
    reportedMs,
    measuredMs,
    measuredSpreadMs,
    usedMs: useReport ? reportedMs : heard,
    source: useReport ? "reported" : heard === null ? "none" : "measured",
    corrected,
    plausible,
    verified: corrected && heard !== null,
  };
}
