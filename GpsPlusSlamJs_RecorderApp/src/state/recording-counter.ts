/**
 * The recorder's recording counter: a kept slice that counts the resets of
 * the one live store, and `followRecordings`, which attaches a view and
 * attaches it again each time the counter moves.
 *
 * The recorder records every session in one store and dispatches the
 * framework's `resetSlamAppState` between them. Views that keep state of
 * their own (the frame tiles, the occupancy grid, the QR votes, the debug
 * wheel, the AR content corrections) must start each recording empty; they
 * compare this counter, which the reset moves, instead of a store identity.
 *
 * Sidecar: `recording-counter.ts.md`.
 */

import { createSlice } from '@reduxjs/toolkit';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';

export interface RecordingCounterState {
  /** How many times the store was reset for a new recording. */
  readonly value: number;
}

const initialState: RecordingCounterState = { value: 0 };

const recordingCounterSlice = createSlice({
  name: 'recordingCounter',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    // The slice is kept across the reset and moves on it.
    builder.addCase(resetSlamAppState, (state) => ({
      value: state.value + 1,
    }));
  },
});

export const recordingCounterReducer = recordingCounterSlice.reducer;

export function selectRecordingCounter(state: {
  readonly recordingCounter: RecordingCounterState;
}): number {
  return state.recordingCounter.value;
}

/** The part of a store `followRecordings` needs. */
export interface CountedStore {
  getState(): { readonly recordingCounter: RecordingCounterState };
  subscribe(listener: () => void): () => void;
}

/**
 * Attach a view to `store` now and again at the start of each new
 * recording (each time the counter moves); returns the disposer.
 *
 * `attach` gets the store with one change: its `subscribe` stops calling a
 * listener once that attachment is detached. Redux still calls, within the
 * dispatch that resets the store, a listener that was removed during it, so
 * without this an old attachment would see the reset state once more.
 *
 * The counter watcher is subscribed before the first attachment, so on a
 * reset it detaches the old attachment before that attachment's own
 * listeners run.
 */
export function followRecordings<S extends CountedStore>(
  store: S,
  attach: (store: S) => () => void
): () => void {
  let counter = selectRecordingCounter(store.getState());
  const attachScoped = (): (() => void) => {
    let active = true;
    const scoped: S = {
      ...store,
      subscribe: (listener: () => void) =>
        store.subscribe(() => {
          if (active) listener();
        }),
    };
    const detach = attach(scoped);
    return () => {
      active = false;
      detach();
    };
  };
  let detach: () => void = () => {};
  const unsubscribe = store.subscribe(() => {
    const next = selectRecordingCounter(store.getState());
    if (next === counter) return;
    counter = next;
    detach();
    detach = attachScoped();
  });
  detach = attachScoped();
  return () => {
    detach();
    unsubscribe();
  };
}
