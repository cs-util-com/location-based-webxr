/**
 * Why these tests matter: "Continue" leaves the recorder for good. It may be
 * offered only for a recording that is safe in its file, and a late answer of
 * the last scan must not offer it for the next one. A scan that no splat can
 * be made of must be known as such, since it would push out one that has all.
 */
import type { UnknownAction } from '@reduxjs/toolkit';
import { CAPTURE_ACTION } from 'gps-plus-slam-app-framework/ar/walk-captures';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import { describe, expect, it } from 'vitest';
import {
  handoverBegun,
  handoverEnded,
  handoverRefused,
  scanHandoverReducer,
  scanLacks,
  selectScanHandover,
} from './scan-handover-slice';

const run = (...actions: UnknownAction[]) =>
  actions.reduce(
    scanHandoverReducer,
    scanHandoverReducer(undefined, { type: 'init' })
  );

describe('scanHandover slice', () => {
  it('goes from saving to ready', () => {
    expect(run().status).toBe('none');
    expect(run(handoverBegun('a'))).toMatchObject({
      status: 'saving',
      scanId: 'a',
    });
    expect(run(handoverBegun('a'), handoverEnded('a'))).toMatchObject({
      status: 'ready',
      scanId: 'a',
    });
  });

  it('offers nothing for a recording that was not released', () => {
    expect(run(handoverBegun('a'), handoverRefused('a'))).toEqual(run());
  });

  it('ignores the answer of another scan, and one that nobody waits for', () => {
    const waiting = run(handoverBegun('b'));
    for (const late of [handoverEnded('a'), handoverRefused('a')])
      expect(scanHandoverReducer(waiting, late)).toEqual(waiting);
    expect(run(handoverEnded('a'))).toEqual(run());
    const done = run(handoverBegun('a'), handoverEnded('a'));
    expect(scanHandoverReducer(done, handoverRefused('a'))).toEqual(done);
  });

  // Why: counted from what was captured, so a second Stop, after the capture
  // is gone, still knows of it; and the hand-over must not forget it.
  it('knows what a scan lacks for a splat, until there is some', () => {
    const photo = { type: CAPTURE_ACTION };
    const depth = recordDepthSample({
      timestamp: 1,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      points: [],
    });
    expect(scanLacks(run())).toBe('photos');
    expect(scanLacks(run(depth))).toBe('photos');
    expect(scanLacks(run(photo))).toBe('depth');
    const all = [photo, depth, handoverBegun('a')];
    for (const more of [[], [handoverRefused('a')], [handoverEnded('a')]])
      expect(scanLacks(run(...all, ...more))).toBeNull();
  });

  // Why: a replay's store and older tests have no such slice.
  it('reads as none where the store has no slice', () => {
    expect(selectScanHandover({}).status).toBe('none');
  });
});
