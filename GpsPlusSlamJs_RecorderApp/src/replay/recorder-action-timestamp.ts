/**
 * The pacing time of an action in a Recorder recording, for replay.
 *
 * A Recorder recording persists its ref point entries, and each carries
 * the epoch ms of its mark. The framework's replay engine knows only the
 * framework's own actions, so this reader handles the Recorder's entry and
 * hands every other action to the framework's `extractActionTimestamp`.
 *
 * @see recorder-action-timestamp.ts.md
 */

import {
  extractActionTimestamp,
  payloadEpochTimestamp,
  type ReplayAction,
} from 'gps-plus-slam-app-framework/state/replay-engine';
import { addRefPointEntry } from '../state/ref-points-slice';

/**
 * Epoch ms an action is paced by on replay, or null for none. A ref point
 * entry gives its mark's time when that is a positive finite epoch (the
 * legacy-recording migration writes 0 for an unknown time).
 */
export function recorderActionTimestamp(action: ReplayAction): number | null {
  return action.type === addRefPointEntry.type
    ? payloadEpochTimestamp(action)
    : extractActionTimestamp(action);
}
