import { describe, it, expect, vi } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from './recorder-store';
import { navigateTo } from './routing-slice';
import { followRecordings, selectRecordingCounter } from './recording-counter';

function makeStore() {
  return createRecorderStore({ storageBackend: new NullStorageBackend() });
}

describe('recording counter', () => {
  it('moves on each reset of the store', () => {
    // Why this test matters: the views that keep state of their own learn
    // that a new recording started only from this counter; a reset that
    // did not move it would carry the last recording's tiles and votes on.
    const store = makeStore();
    expect(selectRecordingCounter(store.getState())).toBe(0);
    store.dispatch(resetSlamAppState());
    store.dispatch(resetSlamAppState());
    expect(selectRecordingCounter(store.getState())).toBe(2);
  });
});

describe('followRecordings', () => {
  it('attaches now and again at each new recording, and not on other actions', () => {
    // Why this test matters: this is what replaced the store swap. A view
    // attached once would keep its previous recording's state; one attached
    // on every action would lose its state mid-recording.
    const store = makeStore();
    const detach = vi.fn();
    const attach = vi.fn(() => detach);
    const stop = followRecordings(store, attach);
    expect(attach).toHaveBeenCalledTimes(1);

    store.dispatch(navigateTo('recording'));
    expect(attach).toHaveBeenCalledTimes(1);

    store.dispatch(resetSlamAppState());
    expect(detach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledTimes(2);

    stop();
    expect(detach).toHaveBeenCalledTimes(2);
    store.dispatch(resetSlamAppState());
    expect(attach).toHaveBeenCalledTimes(2);
  });

  it("never calls a detached attachment's listener, not even in the reset dispatch", () => {
    // Why this test matters: Redux still calls, in the current dispatch, a
    // listener removed during it. Without the guard the old attachment
    // would handle the reset state once, after the new one took over (a
    // late tile or vote of the old recording drawn into the new one).
    const store = makeStore();
    const seen: Array<{ attachment: number; counter: number }> = [];
    let attachments = 0;
    followRecordings(store, (s) => {
      const attachment = ++attachments;
      return s.subscribe(() => {
        seen.push({
          attachment,
          counter: selectRecordingCounter(s.getState()),
        });
      });
    });

    store.dispatch(resetSlamAppState());
    store.dispatch(navigateTo('recording'));

    expect(seen).toEqual([{ attachment: 2, counter: 1 }]);
  });
});
