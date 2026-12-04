/**
 * HUD subscriber for the tracking-quality reporter.
 *
 * The recorder records every session in one store and resets it at
 * `Start Recording`. This module follows the recording counter
 * (`followRecordings`): at each new recording it (i) detaches, (ii) reads
 * the reset store's current report and pushes it through `updateHud` so
 * the panel never sits stale across the reset, (iii) subscribes again.
 */

import {
  selectTrackingQuality,
  type TrackingQualityReport,
} from 'gps-plus-slam-app-framework/state/tracking-quality';
import type { RecorderStore } from '../state/recorder-store';
import { followRecordings } from '../state/recording-counter';

export interface SubscribeHudToTrackingQualityOptions {
  readonly store: RecorderStore;
  readonly updateHud: (report: TrackingQualityReport) => void;
}

/**
 * Wire the HUD to receive `TrackingQualityReport` updates from `store`.
 * Returns a `dispose` function that detaches both the store subscription
 * and the recording-counter listener.
 */
export function subscribeHudToTrackingQuality(
  options: SubscribeHudToTrackingQualityOptions
): () => void {
  const { store: liveStore, updateHud } = options;
  let lastReport: TrackingQualityReport | null = null;

  const attach = (store: RecorderStore): (() => void) => {
    // Push the current state immediately so the HUD reflects the reset
    // store without having to wait for the next dispatch.
    const initial = selectTrackingQuality(store.getState());
    if (initial && initial !== lastReport) {
      lastReport = initial;
      updateHud(initial);
    } else {
      lastReport = initial;
    }

    return store.subscribe(() => {
      const report = selectTrackingQuality(store.getState());
      if (report && report !== lastReport) {
        lastReport = report;
        updateHud(report);
      }
    });
  };

  return followRecordings(liveStore, attach);
}
