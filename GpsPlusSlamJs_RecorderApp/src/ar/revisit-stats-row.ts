/**
 * The stats overlay's revisit row, "revisit: switch G, jump J m": the
 * generation of the latest stored revisit correction and how far its switch
 * moved the camera, read from the store. Shown only with the stats overlay
 * and the revisit correction both on (`wire-ar-scene.ts`), so a field tester
 * reads at a glance whether a correction switched in, next to the frame
 * time its re-placement costs.
 *
 * Sidecar: `revisit-stats-row.ts.md`.
 */
import { selectRevisitCorrection } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import type { PerfStatsOverlayHandle } from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { RecorderStore } from '../state/recorder-store';

const log = createLogger('RevisitStatsRow');

/** The row's text for a stored correction, or dashes when there is none. */
export function revisitStatsRowText(
  correction: { readonly generation: number; readonly jumpM: number } | null
): string {
  if (correction === null) return 'revisit: switch -, jump - m';
  // A correction read back from a recording is data, whatever its type says.
  const jump = Number.isFinite(correction.jumpM)
    ? correction.jumpM.toFixed(2)
    : '-';
  return `revisit: switch ${correction.generation}, jump ${jump} m`;
}

type StoredCorrection = ReturnType<typeof selectRevisitCorrection>;

/** The stored correction, or `undefined` when the state cannot be read. */
function readCorrection(
  store: Pick<RecorderStore, 'getState'>,
  onError: (error: unknown) => void
): StoredCorrection | undefined {
  try {
    return selectRevisitCorrection(store.getState());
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
  let last: StoredCorrection | undefined | null = null;
  let shown = false;
  let warned = false;
  // Once per wiring: the store notifies on every pose.
  const warnOnce = (error: unknown) => {
    if (warned) return;
    warned = true;
    log.warn(`revisit stats row not read: ${String(error)}`);
  };
  const show = () => {
    const next = readCorrection(store, warnOnce);
    if (shown && next === last) return;
    shown = true;
    last = next;
    overlay.setLine(next === undefined ? null : revisitStatsRowText(next));
  };
  show();
  const unsubscribe = store.subscribe(show);
  return () => {
    unsubscribe();
    overlay.setLine(null);
  };
}
