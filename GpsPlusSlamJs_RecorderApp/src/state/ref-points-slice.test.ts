/**
 * Unit tests for the flat `refPoints` slice.
 *
 * Reducer cases under test:
 *   - `addRefPointEntry` appends a single observation/imported entry
 *   - `setImportedRefPointEntries` replaces the imported entries and keeps
 *     the live marks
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
  // Why: replay counts its own frame moves, so only the reducer can stamp the frame.
  it('rejects a caller-supplied frame in an add payload', () => {
    // @ts-expect-error The frame belongs to the stored entry.
    const action = addRefPointEntry({ ...baseEntry, frame: 7 });
    expect(refPointsReducer(undefined, action).entries[0].frame).toBe(0);
  });

  // Why: consumers can only read the resulting frame after dispatch.
  it('keeps frameMovesSincePose out of the stored entry type', () => {
    const action = addRefPointEntry({ ...baseEntry, frameMovesSincePose: 1 });
    const entry = refPointsReducer(undefined, action).entries[0];
    // @ts-expect-error Only the action carries the moves since the pose.
    expect(entry.frameMovesSincePose).toBeUndefined();
  });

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

  // Why: a live mark reads its pose before the name picker is awaited; a
  // frame move during the picker must leave it on the pose's frame. The
  // action carries the moves since the pose, not a count, and nothing of it
  // is stored but the stamp.
  it('addRefPointEntry stamps the frame of the pose, less the moves since it', () => {
    let state = refPointsReducer(undefined, { type: 'tracking/originReset' });
    state = refPointsReducer(
      state,
      addRefPointEntry({ ...baseEntry, frameMovesSincePose: 1 })
    );
    expect(state.frameMoves).toBe(1);
    expect(state.entries[0]!.frame).toBe(0);
    expect(state.entries[0]).not.toHaveProperty('frameMovesSincePose');
  });

  // Why: a difference that is not a whole number >= 0 (an edited
  // recording, or a store reset while the picker was open, giving 0 - k)
  // would stamp a future frame that a later frame move then makes current,
  // placing an old pose by a new alignment. It is stamped -1, never current.
  it('addRefPointEntry stamps -1 for a frame move difference that is not a whole number >= 0', () => {
    for (const bad of [-1, 0.5, Number.NaN, '1' as unknown as number]) {
      let state = refPointsReducer(undefined, { type: '@@INIT' });
      state = refPointsReducer(
        state,
        addRefPointEntry({ ...baseEntry, frameMovesSincePose: bad })
      );
      expect(state.entries[0]!.frame).toBe(-1);
      state = refPointsReducer(state, { type: 'tracking/originReset' });
      expect(state.entries[0]!.frame).not.toBe(state.frameMoves);
    }
  });

  // Why: a replay does not see every live frame move (an origin reset is
  // not recorded), so a count recorded live would not match the replay's.
  // A mark made after an origin reset must be in the current frame in the
  // live session and in its replay alike, so both place it by its pose;
  // one whose picker spanned a frame move is in an older frame in both.
  it('a mark after an origin reset is in the current frame live and in the replay', () => {
    const live = [
      { type: 'tracking/originReset' },
      { type: 'gpsData/odometryTrackingRestarted' },
      addRefPointEntry({ ...baseEntry, id: 'after-reset' }),
      { type: 'gpsData/odometryTrackingRestarted' },
      addRefPointEntry({
        ...baseEntry,
        id: 'move-in-picker',
        frameMovesSincePose: 1,
      }),
    ];
    const recorded = live.filter((a) => a.type !== 'tracking/originReset');
    const ends = [live, recorded].map((actions) =>
      actions.reduce(
        (s, a) => refPointsReducer(s, a),
        refPointsReducer(undefined, { type: '@@INIT' })
      )
    );
    // The counts differ between the two runs, the frames agree with them.
    expect(ends.map((s) => s.frameMoves)).toEqual([3, 2]);
    for (const state of ends) {
      const [after, inPicker] = state.entries;
      expect(after!.frame).toBe(state.frameMoves! - 1);
      expect(inPicker!.frame).toBe(state.frameMoves! - 1);
    }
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

  // Why this test matters: reading a scenario's saved points can take longer
  // than the start of the next recording. Points that arrive late, or none at
  // all, must not take away what was marked meanwhile.
  it('setImportedRefPointEntries replaces the imported entries and keeps the live marks', () => {
    const before: RefPointEntry = {
      id: 'cell-old',
      timestamp: 0,
      rawGpsPoint: RAW,
    };
    let state = refPointsReducer(
      undefined,
      setImportedRefPointEntries([before])
    );
    state = refPointsReducer(state, addRefPointEntry(baseEntry));
    const live = state.entries[1]!;
    const imported: RefPointEntry[] = [
      {
        id: 'cell-a',
        timestamp: 0,
        name: 'Bench Corner',
        rawGpsPoint: RAW,
      },
      {
        id: 'cell-b',
        timestamp: 0,
        name: 'Front Door',
        rawGpsPoint: RAW,
      },
    ];
    state = refPointsReducer(state, setImportedRefPointEntries(imported));
    expect(state.entries).toEqual([...imported, live]);

    state = refPointsReducer(state, setImportedRefPointEntries([]));
    expect(state.entries).toEqual([live]);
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
