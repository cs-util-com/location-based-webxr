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
import type { RecorderStore } from '../state/recorder-store';

/** The row's text for a stored correction, or dashes when there is none. */
export function revisitStatsRowText(
  correction: { readonly generation: number; readonly jumpM: number } | null
): string {
  if (correction === null) return 'revisit: switch -, jump - m';
  return `revisit: switch ${correction.generation}, jump ${correction.jumpM.toFixed(2)} m`;
}

/**
 * Keep the overlay's line on the latest stored correction. Writes only when
 * the stored correction changes (the store fires on every pose). Returns the
 * stop, which unsubscribes and removes the line.
 */
export function wireRevisitStatsRow(
  store: Pick<RecorderStore, 'getState' | 'subscribe'>,
  overlay: Pick<PerfStatsOverlayHandle, 'setLine'>
): () => void {
  let last = selectRevisitCorrection(store.getState());
  overlay.setLine(revisitStatsRowText(last));
  const unsubscribe = store.subscribe(() => {
    const next = selectRevisitCorrection(store.getState());
    if (next === last) return;
    last = next;
    overlay.setLine(revisitStatsRowText(next));
  });
  return () => {
    unsubscribe();
    overlay.setLine(null);
  };
}
