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

export interface ShiftSummary {
  readonly count: number;
  readonly meanMs: number;
  /** Largest minus smallest. */
  readonly spreadMs: number;
  readonly enoughTakes: boolean;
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
    meanMs: shiftsMs.reduce((a, b) => a + b, 0) / shiftsMs.length,
    spreadMs,
    enoughTakes,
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
}

export interface LatencyResult {
  readonly reportedMs: number | null;
  readonly measuredMs: number | null;
  readonly measuredSpreadMs: number | null;
  readonly usedMs: number | null;
  readonly source: "measured" | "reported" | "none";
  /** The microphone heard the clicks, so the used value is checked. */
  readonly verified: boolean;
}

/**
 * The reported value is trusted while the microphone agrees with it within
 * one audio buffer (`baseMs`); otherwise what was heard counts.
 */
export function judgeLatency(reading: LatencyReading): LatencyResult {
  const { baseMs, outputMs, heardMs } = reading;
  const reportedMs = outputMs === null ? null : baseMs + outputMs;
  const verified = heardMs.length > 0;
  const measuredMs = verified ? interpolatingMedian(heardMs) : null;
  const agrees =
    reportedMs !== null &&
    (measuredMs === null || Math.abs(measuredMs - reportedMs) <= baseMs);
  return {
    reportedMs,
    measuredMs,
    measuredSpreadMs: verified
      ? Math.max(...heardMs) - Math.min(...heardMs)
      : null,
    usedMs: agrees ? reportedMs : measuredMs,
    source: agrees ? "reported" : verified ? "measured" : "none",
    verified,
  };
}
