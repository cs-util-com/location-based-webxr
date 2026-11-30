import { describe, expect, it } from 'vitest';
import {
  isOdometryFrameMoveType,
  odometryFrameReducer,
  selectOdometryFrameMoves,
} from './odometry-frame-slice';
import { SEGMENTING_ACTION_TYPES } from './segmenting-actions';
import { originReset } from './tracking-slice';

describe('odometryFrame slice', () => {
  // Why: the revisit correction freezes placed objects on exactly these
  // actions; a type missing here would let a held correction move content
  // after the frame moved under it.
  it('counts every segmenting action and the reference-space reset', () => {
    let state = odometryFrameReducer(undefined, { type: '@@init' });
    expect(state.moves).toBe(0);
    for (const type of SEGMENTING_ACTION_TYPES) {
      state = odometryFrameReducer(state, { type, payload: {} });
    }
    state = odometryFrameReducer(state, originReset(null));
    expect(state.moves).toBe(SEGMENTING_ACTION_TYPES.length + 1);
  });

  // Why: any other action changing the count would freeze content for no
  // reason (every GPS fix would reset the correction).
  it('ignores every other action and keeps its reference', () => {
    const state = odometryFrameReducer(undefined, { type: '@@init' });
    expect(
      odometryFrameReducer(state, { type: 'gpsData/recordGpsEvent' })
    ).toBe(state);
    expect(isOdometryFrameMoveType('gpsData/revisitCorrectionReceived')).toBe(
      false
    );
  });

  // Why: a store built without the slice must read as "never moved", not throw.
  it('reads 0 without the slice', () => {
    expect(selectOdometryFrameMoves({})).toBe(0);
    expect(selectOdometryFrameMoves({ odometryFrame: { moves: 3 } })).toBe(3);
  });
});
