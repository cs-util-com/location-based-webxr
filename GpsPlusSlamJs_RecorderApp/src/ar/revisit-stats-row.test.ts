/**
 * The stats overlay's revisit row: the latest stored correction's switch
 * (generation) and jump, read from the store.
 */
import { describe, expect, it, vi } from 'vitest';
import { setZeroPos } from 'gps-plus-slam-app-framework/state';
import { correctionOf } from 'gps-plus-slam-app-framework/test-utils/revisit-correction-fixtures';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createLiveRecorderStore } from '../state/live-recorder-store';
import { validateRecordingOptions } from '../state/recording-options';
import { revisitStatsRowText, wireRevisitStatsRow } from './revisit-stats-row';

function liveStore() {
  const store = createLiveRecorderStore({
    storageBackend: new NullStorageBackend(),
    readRecordingOptions: () =>
      validateRecordingOptions({
        revisitCorrection: { enabled: true, alignment: true },
      }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  return store;
}

function stored(generation: number, jumpM: number) {
  return {
    type: 'gpsData/revisitCorrectionReceived',
    payload: {
      ...correctionOf(
        [
          [10_000, 0, 0, 0, 0],
          [20_000, 0.4, 0, -0.2, 2],
        ],
        { generation }
      ),
      jumpM,
    },
  };
}

describe('revisit stats row', () => {
  // Why: in the field the tester reads at a glance whether a correction
  // switched in and how far it moved the camera, next to the framerate the
  // re-placement costs; the row must follow each stored correction.
  it('shows the latest stored switch and jump, and clears on dispose', () => {
    const store = liveStore();
    const setLine = vi.fn<(text: string | null) => void>();
    const stop = wireRevisitStatsRow(store, { setLine });
    expect(setLine).toHaveBeenLastCalledWith('revisit: switch -, jump - m');

    store.dispatch(stored(1, 0.4234));
    expect(setLine).toHaveBeenLastCalledWith('revisit: switch 1, jump 0.42 m');
    const calls = setLine.mock.calls.length;
    store.dispatch({ type: 'unrelated/tick' });
    expect(setLine).toHaveBeenCalledTimes(calls);

    store.dispatch(stored(2, 1.5));
    expect(setLine).toHaveBeenLastCalledWith('revisit: switch 2, jump 1.50 m');

    stop();
    expect(setLine).toHaveBeenLastCalledWith(null);
    store.dispatch(stored(3, 0.1));
    expect(setLine).toHaveBeenLastCalledWith(null);
  });

  // Why: the text is the field reading; it must say plainly when no
  // correction has switched in yet.
  it('formats a missing correction with dashes', () => {
    expect(revisitStatsRowText(null)).toBe('revisit: switch -, jump - m');
    expect(revisitStatsRowText({ generation: 4, jumpM: 0.005 })).toBe(
      'revisit: switch 4, jump 0.01 m'
    );
  });
});
