/**
 * Failing-first tests for the new flat `refPoints` slice.
 *
 * Plan: [2026-05-27-collapse-refpoint-and-frame-slices-plan.md §B.5 5.1].
 * Reducer cases under test:
 *   - `addRefPointEntry` appends a single observation/imported entry
 *   - `setImportedRefPointEntries` replaces the entries array wholesale
 *     (used by the OPFS sidecar fast-path on startup)
 *   - `resetRefPoints` restores the initial empty state
 *
 * Why these matter: the slice is the future single source of truth for
 * ref points (recorder-only domain). Multiple entries per H3 cell `id`
 * are valid and grouping is a selector concern (see
 * `ref-points-v2-selectors.test.ts`).
 */

import { describe, it, expect } from 'vitest';
import type { RawGpsPoint } from 'gps-plus-slam-app-framework/state';
import {
  addRefPointEntry,
  refPointsReducer,
  resetRefPoints,
  setImportedRefPointEntries,
  type RefPointEntry,
  type RefPointsState,
} from './ref-points-slice';

const RAW: RawGpsPoint = {
  id: 'gps-1',
  latitude: 50.123,
  longitude: 6.789,
  altitude: 200,
  latLongAccuracy: 4,
  altitudeAccuracy: 3,
  timestamp: 1_700_000_000_000,
};

const FUSED: RawGpsPoint = {
  ...RAW,
  latitude: 50.124,
  longitude: 6.79,
};

const baseEntry: RefPointEntry = {
  id: '8a1fb46622dffff',
  timestamp: 1_700_000_000_000,
  rawGpsPoint: RAW,
  gpsPoint: FUSED,
};

describe('refPoints slice — reducer', () => {
  it('starts with an empty entries array', () => {
    const state = refPointsReducer(undefined, { type: '@@INIT' });
    expect(state.entries).toEqual([]);
  });

  it('addRefPointEntry appends a single entry', () => {
    const state = refPointsReducer(undefined, addRefPointEntry(baseEntry));
    expect(state.entries).toHaveLength(1);
    // Stamped with the odometry frame in force (none moved yet).
    expect(state.entries[0]).toEqual({ ...baseEntry, frame: 0 });
  });

  // Why: a mark's raw AR pose only means something in the odometry frame it
  // was read in; after a frame move the display must fall back to the
  // recorded place. An action without a frame (a recording from before the
  // field) is stamped with the count at dispatch, the same on a replay.
  it('addRefPointEntry stamps the count of frame moves seen before it', () => {
    let state = refPointsReducer(undefined, addRefPointEntry(baseEntry));
    state = refPointsReducer(state, { type: 'tracking/originReset' });
    state = refPointsReducer(state, { type: 'unrelated/tick' });
    state = refPointsReducer(state, addRefPointEntry(baseEntry));
    expect(state.frameMoves).toBe(1);
    expect(state.entries.map((e) => e.frame)).toEqual([0, 1]);
  });

  // Why: a live mark reads its frame with the pose, before the name picker
  // is awaited; a frame move during the picker must not restamp it, and a
  // replay must read the frame the recording holds.
  it('addRefPointEntry keeps the frame the action carries', () => {
    let state = refPointsReducer(undefined, { type: 'tracking/originReset' });
    state = refPointsReducer(
      state,
      addRefPointEntry({ ...baseEntry, frame: 0 })
    );
    expect(state.frameMoves).toBe(1);
    expect(state.entries[0]!.frame).toBe(0);
  });

  it('addRefPointEntry preserves insertion order for multiple entries with the same id', () => {
    let state = refPointsReducer(undefined, addRefPointEntry(baseEntry));
    const second: RefPointEntry = {
      ...baseEntry,
      timestamp: baseEntry.timestamp + 1000,
    };
    state = refPointsReducer(state, addRefPointEntry(second));
    expect(state.entries.map((e) => e.timestamp)).toEqual([
      baseEntry.timestamp,
      baseEntry.timestamp + 1000,
    ]);
  });

  it('setImportedRefPointEntries replaces the entries array wholesale', () => {
    let state = refPointsReducer(undefined, addRefPointEntry(baseEntry));
    const imported: RefPointEntry[] = [
      {
        id: 'cell-a',
        timestamp: 1,
        name: 'Bench Corner',
        rawGpsPoint: RAW,
      },
      {
        id: 'cell-b',
        timestamp: 2,
        name: 'Front Door',
        rawGpsPoint: RAW,
      },
    ];
    state = refPointsReducer(state, setImportedRefPointEntries(imported));
    expect(state.entries).toEqual(imported);
  });

  it('resetRefPoints returns to the initial empty state', () => {
    const populated: RefPointsState = {
      entries: [baseEntry, { ...baseEntry, timestamp: 2 }],
    };
    const reset = refPointsReducer(populated, resetRefPoints());
    expect(reset.entries).toEqual([]);
  });

  it('action types use the `refPoints/` namespace', () => {
    expect(addRefPointEntry(baseEntry).type).toBe('refPoints/addRefPointEntry');
    expect(setImportedRefPointEntries([]).type).toBe(
      'refPoints/setImportedRefPointEntries'
    );
    expect(resetRefPoints().type).toBe('refPoints/resetRefPoints');
  });
});
