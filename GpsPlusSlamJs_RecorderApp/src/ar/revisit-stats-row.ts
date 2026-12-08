/**
 * The stats overlay's revisit row, "revisit: switch G, jump J m": the
 * generation of the latest stored revisit correction and how far its switch
 * moved the camera, read from the store. Shown live with the stats overlay
 * and the revisit correction both on (`wire-ar-scene.ts`), and in a replay
 * with the stats overlay on (`replay/replay-mode.ts`), so a field tester
 * reads at a glance whether a correction switched in, next to the frame
 * time its re-placement costs. A replay that dropped the recorded
 * corrections ("Ignore loop closures") says how many instead.
 *
 * Sidecar: `revisit-stats-row.ts.md`.
 */
import { selectRevisitCorrection } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import type { PerfStatsOverlayHandle } from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { selectLoopClosuresIgnored } from '../state/replay-notes-slice';
import type { RecorderStore } from '../state/recorder-store';

const log = createLogger('RevisitStatsRow');

/**
 * The row's text for a stored correction, or dashes when there is none. A
 * replay that dropped the recorded corrections ("Ignore loop closures")
 * passes their count, and the row says so instead.
 */
export function revisitStatsRowText(
  correction: { readonly generation: number; readonly jumpM: number } | null,
  ignored = 0
): string {
  if (ignored > 0) {
    return `revisit: ${ignored} recorded switch${ignored === 1 ? '' : 'es'} ignored`;
  }
  if (correction === null) return 'revisit: switch -, jump - m';
  // A correction read back from a recording is data, whatever its type says.
  const jump = Number.isFinite(correction.jumpM)
    ? correction.jumpM.toFixed(2)
    : '-';
  return `revisit: switch ${correction.generation}, jump ${jump} m`;
}

type StoredCorrection = ReturnType<typeof selectRevisitCorrection>;

/** What the row shows: the stored correction and the ignored count. */
interface RowInput {
  readonly correction: StoredCorrection;
  readonly ignored: number;
}

/** The row's input, or `undefined` when the state cannot be read. */
function readRow(
  store: Pick<RecorderStore, 'getState'>,
  onError: (error: unknown) => void
): RowInput | undefined {
  try {
    const state = store.getState();
    return {
      correction: selectRevisitCorrection(state),
      ignored: selectLoopClosuresIgnored(state),
    };
  } catch (error) {
    onError(error);
    return undefined;
  }
}

/**
 * Keep the overlay's line on the latest stored correction. Writes only when
 * the stored correction changes (the store fires on every pose). The row is
 * instrumentation: a read that fails leaves the line out and never throws
 * out of the wiring or a store notification. Returns the stop, which
 * unsubscribes and removes the line.
 */
export function wireRevisitStatsRow(
  store: Pick<RecorderStore, 'getState' | 'subscribe'>,
  overlay: Pick<PerfStatsOverlayHandle, 'setLine'>
): () => void {
  let last: RowInput | undefined;
  let shown = false;
  let warned = false;
  // Once per wiring: the store notifies on every pose.
  const warnOnce = (error: unknown) => {
    if (warned) return;
    warned = true;
    log.warn(`revisit stats row not read: ${String(error)}`);
  };
  const show = () => {
    const next = readRow(store, warnOnce);
    const same =
      next === undefined || last === undefined
        ? next === last
        : next.correction === last.correction && next.ignored === last.ignored;
    if (shown && same) return;
    shown = true;
    last = next;
    overlay.setLine(
      next === undefined
        ? null
        : revisitStatsRowText(next.correction, next.ignored)
    );
  };
  show();
  const unsubscribe = store.subscribe(show);
  return () => {
    unsubscribe();
    overlay.setLine(null);
  };
}
