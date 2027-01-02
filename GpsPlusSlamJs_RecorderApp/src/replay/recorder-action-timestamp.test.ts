/**
 * Why these tests matter: a Recorder recording persists its ref point
 * entries, and each one carries the time of its mark. The framework's
 * replay engine knows only the framework's own actions, so the Recorder
 * reads this one itself; without it both replay delays next to every mark
 * are 0 and the real gap around it is skipped.
 */

import { describe, expect, it } from 'vitest';
import { recorderActionTimestamp } from './recorder-action-timestamp';
import {
  lineFinished,
  rayFired,
} from 'gps-plus-slam-app-framework/state/measurements-slice';
import {
  addRefPointEntry,
  type RefPointEntry,
} from '../state/ref-points-slice';

function entry(timestamp: unknown) {
  return addRefPointEntry({
    id: '8a1fb46622dffff',
    timestamp,
    rawGpsPoint: { latitude: 50, longitude: 8, timestamp: 1708300000000 },
  } as unknown as RefPointEntry);
}

describe('recorderActionTimestamp', () => {
  it('reads the ref point entry type that recordings persist', () => {
    // Recordings on disk carry this type, and readers outside this app
    // (the PhysicsDemo's replay pacing) match it as text; a rename of the
    // action must fail here rather than silently change what they read.
    expect(addRefPointEntry.type).toBe('refPoints/addRefPointEntry');
  });

  it('returns the epoch ms of a ref point mark', () => {
    expect(recorderActionTimestamp(entry(1708300009000))).toBe(1708300009000);
  });

  it('returns null for a mark whose time is unknown or not a positive finite epoch', () => {
    // The legacy-recording migration writes 0 when the old mark had no
    // time; pacing on it would turn the delay after it into the max clamp.
    for (const timestamp of [0, -5, Number.NaN, null]) {
      expect(recorderActionTimestamp(entry(timestamp))).toBeNull();
    }
  });

  it('returns when a measuring ray was aimed', () => {
    // Without it the replay skips the time around every shot.
    const shot = (capturedAt: number) =>
      rayFired({
        ray: { origin: [0, 0, 0], direction: [0, 0, -1], capturedAt, frame: 0 },
        completesPoint: false,
      });
    expect(recorderActionTimestamp(shot(1708300009000.5))).toBe(
      1708300009000.5
    );
    for (const unknown of [0, -5, Number.NaN]) {
      expect(recorderActionTimestamp(shot(unknown))).toBeNull();
    }
    expect(
      recorderActionTimestamp({ type: rayFired.type, payload: null })
    ).toBeNull();
    expect(recorderActionTimestamp(lineFinished())).toBeNull();
  });

  it("reads every other action as the framework's replay engine does", () => {
    const ts = 1708300001000;
    expect(
      recorderActionTimestamp({
        type: 'gpsData/recordGpsEvent',
        payload: { rawGpsPoint: { latitude: 50, longitude: 8, timestamp: ts } },
      })
    ).toBe(ts);
    expect(recorderActionTimestamp({ type: 'other/action', payload: {} })).toBe(
      null
    );
  });
});
