/**
 * Why these tests matter: "Continue" leaves the recorder for good. It may be
 * offered only for a recording that is safe in its file, and a late answer of
 * the last scan must not offer it for the next one.
 */
import type { UnknownAction } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import {
  handoverBegun,
  handoverEnded,
  handoverRefused,
  scanHandoverReducer,
  selectScanHandover,
} from './scan-handover-slice';

const run = (...actions: UnknownAction[]) =>
  actions.reduce(
    scanHandoverReducer,
    scanHandoverReducer(undefined, { type: 'init' })
  );

describe('scanHandover slice', () => {
  it('goes from saving to ready, and says whether there is a copy', () => {
    expect(run().status).toBe('none');
    expect(run(handoverBegun('a'))).toMatchObject({
      status: 'saving',
      scanId: 'a',
    });
    for (const copied of [true, false])
      expect(
        run(handoverBegun('a'), handoverEnded({ scanId: 'a', copied }))
      ).toEqual({ status: 'ready', scanId: 'a', copied });
  });

  it('offers nothing for a recording that was not released', () => {
    expect(run(handoverBegun('a'), handoverRefused('a'))).toEqual(run());
  });

  it('ignores the answer of another scan, and one that nobody waits for', () => {
    const waiting = run(handoverBegun('b'));
    for (const late of [
      handoverEnded({ scanId: 'a', copied: true }),
      handoverRefused('a'),
    ])
      expect(scanHandoverReducer(waiting, late)).toEqual(waiting);
    expect(run(handoverEnded({ scanId: 'a', copied: true }))).toEqual(run());
    const done = run(
      handoverBegun('a'),
      handoverEnded({ scanId: 'a', copied: true })
    );
    expect(scanHandoverReducer(done, handoverRefused('a'))).toEqual(done);
  });

  // Why: a replay's store and older tests have no such slice.
  it('reads as none where the store has no slice', () => {
    expect(selectScanHandover({}).status).toBe('none');
  });
});
