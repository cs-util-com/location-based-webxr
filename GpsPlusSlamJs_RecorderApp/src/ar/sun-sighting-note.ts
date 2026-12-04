/**
 * Logs an accepted sun-check Mark into the running recording, as a
 * `diagnostics/note` of kind `sun-sighting` (plan
 * 2026-09-24-0100-ar-sun-overlay-heading-check-plan.md §6.3). The note carries
 * the sighting's flat record, so the Investigation can re-derive the heading
 * error offline for any solver preset.
 */

import type { SunCheck } from 'gps-plus-slam-app-framework/ar/sun-check';
import { recordDiagnostic } from 'gps-plus-slam-app-framework/state';
import {
  selectRecordingCounter,
  type RecordingCounterState,
} from '../state/recording-counter';

/** One accepted Mark's record, as the framework's sun check produces it. */
export type SunSighting = Extract<
  Awaited<ReturnType<SunCheck['mark']>>,
  { ok: true }
>['sighting'];

export const SUN_SIGHTING_KIND = 'sun-sighting';

/** The store surface the recorder needs (read the gate, dispatch the note). */
interface NoteStore {
  getState(): {
    readonly recordingCounter: RecordingCounterState;
    readonly recording?: { readonly isRecording?: boolean };
  };
  dispatch(action: ReturnType<typeof recordDiagnostic>): unknown;
}

export interface SunSightingRecorderDeps {
  /** The live store; its recording counter is read at the press and at the result. */
  readonly store: NoteStore;
  /** True between Stop's action flush and the session's end. */
  readonly isStopInProgress: () => boolean;
  /** True while a replay runs (a live Mark never goes into a replayed recording). */
  readonly isReplaying: () => boolean;
  /** The dispatch time for the note's envelope (default `Date.now`). */
  readonly nowEpochMs?: () => number;
}

/** Records one Mark's sighting; bound to the recording current at the press. */
export type SunSightingRecord = (
  sighting: SunSighting
) => 'recorded' | 'not-recording';

/**
 * Returns a function to call at a Mark's PRESS: it binds the recording
 * current then and returns that Mark's recorder. The recorder answers
 * `'recorded'` when the note was dispatched into a running recording,
 * `'not-recording'` when no recording would keep it or a new recording
 * started while the Mark ran (a sighting belongs to the recording it was
 * measured in).
 */
export function createSunSightingRecorder(
  deps: SunSightingRecorderDeps
): () => SunSightingRecord {
  const now = deps.nowEpochMs ?? (() => Date.now());
  return () => {
    const { store } = deps;
    const pressed = selectRecordingCounter(store.getState());
    return (sighting) => {
      if (selectRecordingCounter(store.getState()) !== pressed) {
        return 'not-recording';
      }
      // Mirrors the persistence middleware's gate (ref-point-handlers.ts has
      // the same mirror): outside it the note would be dropped silently.
      const recording = store.getState().recording?.isRecording ?? false;
      // Stop flushes the action writes before the zip export and ends the
      // session only after it: a note in between would pass the gate above
      // and still miss the zip.
      if (!recording || deps.isStopInProgress() || deps.isReplaying()) {
        return 'not-recording';
      }
      store.dispatch(
        recordDiagnostic({
          kind: SUN_SIGHTING_KIND,
          // The envelope's time is the dispatch: the replay engine paces
          // notes by it, and the Mark's middle frame (detail.atMs) is up to
          // ~3 s older. The middle frame stays the measurement's time.
          atMs: now(),
          detail: { ...sighting },
        })
      );
      return 'recorded';
    };
  };
}
