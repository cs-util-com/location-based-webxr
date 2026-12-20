/**
 * Counts the messages of one measurement: which came back and how fast,
 * and how many of the other phone's own messages never arrived.
 *
 * Sidecar: `message-count.ts.md`.
 */

import { interpolatingMedian } from "gps-plus-slam-app-framework/utils/median";
import { nearestRankPercentile } from "gps-plus-slam-app-framework/utils/percentile";

export interface CountNumbers {
  readonly sent: number;
  /** Their echo came back. */
  readonly answered: number;
  readonly lost: number;
  readonly lostPercent: number;
  readonly roundTripMs: {
    readonly min: number;
    readonly median: number;
    readonly p95: number;
    readonly max: number;
  } | null;
  /** The longest time without any message from the other phone. */
  readonly longestSilenceMs: number;
  /** The other phone's own messages: arrived here, and gone on the way. */
  readonly received: number;
  readonly missed: number;
}

export interface MessageCount {
  /** Notes one more message as sent and gives its number. */
  sending(atMs: number): number;
  echoed(n: number, atMs: number): void;
  /** Message `n` of the `planned` ones of the other phone's `run`. */
  received(run: string, n: number, planned: number, atMs: number): void;
  result(atMs: number): CountNumbers;
}

/** A message this much younger may still be on its way. */
const ON_ITS_WAY_MS = 1000;

interface OtherRun {
  readonly firstAt: number;
  readonly firstN: number;
  readonly planned: number;
  readonly seen: Set<number>;
}

export function createMessageCount(
  intervalMs: number,
  startMs: number,
): MessageCount {
  const sentAt: number[] = [];
  const trips = new Map<number, number>();
  const runs = new Map<string, OtherRun>();
  let lastHeard = startMs;
  let silence = 0;
  const heard = (atMs: number): void => {
    silence = Math.max(silence, atMs - lastHeard);
    lastHeard = atMs;
  };
  /** How many of the run's messages should have arrived by now. */
  const due = (
    { firstAt, firstN, planned, seen }: OtherRun,
    atMs: number,
  ): number => {
    const later = Math.max(0, atMs - ON_ITS_WAY_MS - firstAt) / intervalMs;
    return Math.min(
      planned,
      Math.max(firstN + 1 + Math.floor(later), Math.max(...seen) + 1),
    );
  };

  return {
    sending(atMs) {
      sentAt.push(atMs);
      return sentAt.length - 1;
    },
    echoed(n, atMs) {
      const at = sentAt[n];
      if (at === undefined || trips.has(n)) return;
      heard(atMs);
      trips.set(n, atMs - at);
    },
    received(run, n, planned, atMs) {
      heard(atMs);
      const known = runs.get(run) ?? {
        firstAt: atMs,
        firstN: n,
        planned,
        seen: new Set<number>(),
      };
      known.seen.add(n);
      runs.set(run, known);
    },
    result(atMs) {
      let received = 0;
      let missed = 0;
      for (const run of runs.values()) {
        received += run.seen.size;
        missed += Math.max(0, due(run, atMs) - run.seen.size);
      }
      const times = [...trips.values()];
      const sent = sentAt.length;
      const lost = sent - times.length;
      return {
        sent,
        answered: times.length,
        lost,
        lostPercent: sent === 0 ? 0 : (100 * lost) / sent,
        roundTripMs:
          times.length === 0
            ? null
            : {
                min: Math.min(...times),
                median: interpolatingMedian(times),
                p95: nearestRankPercentile(times, 0.95),
                max: Math.max(...times),
              },
        longestSilenceMs: Math.max(silence, atMs - lastHeard),
        received,
        missed,
      };
    },
  };
}
