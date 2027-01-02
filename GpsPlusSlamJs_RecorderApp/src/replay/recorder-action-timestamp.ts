/**
 * The pacing time of an action in a Recorder recording, for replay.
 *
 * A Recorder recording persists its ref point entries and the rays of its
 * measurements, and each carries its epoch ms. The framework's replay engine
 * knows only the framework's own actions, so this reader handles these two
 * and hands every other action to the framework's `extractActionTimestamp`.
 *
 * @see recorder-action-timestamp.ts.md
 */

import {
  extractActionTimestamp,
  payloadEpochTimestamp,
  type ReplayAction,
} from 'gps-plus-slam-app-framework/state/replay-engine';
import { rayFired } from 'gps-plus-slam-app-framework/state/measurements-slice';
import { addRefPointEntry } from '../state/ref-points-slice';

/**
 * Epoch ms an action is paced by on replay, or null for none. A ref point
 * entry gives its mark's time when that is a positive finite epoch (the
 * legacy-recording migration writes 0 for an unknown time), a measuring ray
 * the time it was aimed.
 */
export function recorderActionTimestamp(action: ReplayAction): number | null {
  switch (action.type) {
    case addRefPointEntry.type:
      return payloadEpochTimestamp(action);
    case rayFired.type:
      return aimedAt(action.payload);
    default:
      return extractActionTimestamp(action);
  }
}

function aimedAt(payload: unknown): number | null {
  const at = (payload as { ray?: { capturedAt?: unknown } } | null | undefined)
    ?.ray?.capturedAt;
  return typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : null;
}
