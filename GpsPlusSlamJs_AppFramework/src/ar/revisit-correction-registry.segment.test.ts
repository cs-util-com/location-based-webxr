/**
 * Which stored segment holds a time (`selectRevisitSegmentAt`): the lookup
 * the library applies when it maps a pose captured at that time.
 */
import '../test-setup';
import { describe, expect, it } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { gpsDataReducer, setZeroPos } from 'gps-plus-slam-js';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';
import { selectRevisitSegmentAt } from './revisit-correction-registry';

function storeWithSegments() {
  const store = configureStore({
    reducer: { gpsData: gpsDataReducer },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  const segments = [
    correctionOf(
      [
        [10_000, 0, 0, 0, 0],
        [20_000, 0.5, 0, 0.2, 3],
        [30_000, 1, 0, 0.4, 6],
      ],
      { segment: 0, generation: 1 }
    ),
    correctionOf(
      [
        [50_000, 0, 0, 0, 0],
        [60_000, 0.3, 0, 0, 1],
      ],
      { segment: 1, generation: 2 }
    ),
    correctionOf(
      [
        [80_000, 0, 0, 0, 0],
        [90_000, 0.2, 0, 0.1, 2],
      ],
      { segment: 2, generation: 3, segmentStartT: 75_000 }
    ),
  ];
  for (const payload of segments) {
    store.dispatch({ type: 'gpsData/revisitCorrectionReceived', payload });
  }
  return store;
}

describe('selectRevisitSegmentAt', () => {
  // Why: a new segment can start without a frame move (a node desync, a
  // capture clock restart), so a time can lie in a finished segment, whose
  // map still moves a pose there. Content placed by a segment's nodes must
  // read the segment the library maps that time by: each runs from its
  // start to the next one's start inclusive, the first also holds every
  // earlier time, and a segment starts at `segmentStartT` when it has one.
  it('gives the segment the library maps a time by', () => {
    const state = storeWithSegments().getState();
    const held = (t: number) => selectRevisitSegmentAt(state, t)?.segment;
    expect(held(0)).toBe(0);
    expect(held(10_000)).toBe(0);
    expect(held(40_000)).toBe(0);
    // At a segment start both maps agree; the lookup gives the boundary to
    // the finished segment, and a caller that reads node times relies on it.
    expect(held(50_000)).toBe(0);
    expect(held(50_001)).toBe(1);
    expect(held(75_000)).toBe(1);
    expect(held(76_000)).toBe(2);
    expect(held(200_000)).toBe(2);
  });

  // Why: without a stored correction no segment holds any time, and
  // another source's corrections are not this one's.
  it('gives null without a correction of the source', () => {
    const state = storeWithSegments().getState();
    expect(selectRevisitSegmentAt(state, 15_000, 'replay')).toBeNull();
    const empty = configureStore({ reducer: { gpsData: gpsDataReducer } });
    expect(selectRevisitSegmentAt(empty.getState(), 15_000)).toBeNull();
  });
});
