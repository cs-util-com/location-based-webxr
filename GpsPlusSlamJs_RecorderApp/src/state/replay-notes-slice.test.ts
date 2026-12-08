/**
 * The replay notes slice: what a replay changed in the recording it plays,
 * for the views that say why it shows what it shows.
 */
import { describe, expect, it } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from './recorder-store';
import {
  loopClosuresIgnored,
  replayNotesReducer,
  selectLoopClosuresIgnored,
} from './replay-notes-slice';

describe('replay notes slice', () => {
  // Why this test matters: the stats row reads this count to say that the
  // recorded corrections were dropped; a store without the note must read 0.
  it('stores the count of ignored loop closures, 0 by default', () => {
    const store = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    expect(selectLoopClosuresIgnored(store.getState())).toBe(0);
    store.dispatch(loopClosuresIgnored(3));
    expect(selectLoopClosuresIgnored(store.getState())).toBe(3);
  });

  // Why this test matters: the count is set once at replay start, but the
  // replayed stream can reset the store between recordings; the note
  // describes the whole replay, so it must survive the reset.
  it('keeps the count across a store reset', () => {
    const store = createRecorderStore({
      storageBackend: new NullStorageBackend(),
    });
    store.dispatch(loopClosuresIgnored(2));
    store.dispatch(resetSlamAppState());
    expect(selectLoopClosuresIgnored(store.getState())).toBe(2);
  });

  // Why this test matters: a count that is not a whole number >= 0 would
  // put "NaN" or a negative number on the stats row.
  it('ignores a count that is not a whole number >= 0', () => {
    const start = replayNotesReducer(undefined, loopClosuresIgnored(1));
    for (const bad of [-1, 0.5, Number.NaN]) {
      expect(replayNotesReducer(start, loopClosuresIgnored(bad))).toBe(start);
    }
  });
});
