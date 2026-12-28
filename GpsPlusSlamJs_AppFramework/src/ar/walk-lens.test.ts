import type { Matrix4 } from 'gps-plus-slam-js';
import { describe, expect, it } from 'vitest';

import { DEPTH_SAMPLE_ACTION_TYPE } from '../storage/depth-sample-codec';
import type { RecordedAction } from './walk-captures';
import {
  ASPECT_TOL,
  lensFor,
  lensSampleOf,
  lensSpread,
  PROJ_TOL,
} from './walk-lens';

/**
 * Why these tests matter: the lens is what the photos' positions are
 * calculated with. A broken sample taken for the lens, or a changed lens not
 * noticed, gives positions that look right and are not.
 */

const P: Matrix4 = [
  1.25, 0, 0, 0, 0, 1.6, 0, 0, 0.01, 0.02, -1, -1, 0, 0, -0.02, 0,
];
const payload = {
  timestamp: 1,
  cameraPos: [0, 1, 0],
  cameraRot: [0, 0, 0, 1],
  points: [],
  projectionMatrix: P,
};
const sample = (over: object = {}) => ({
  type: DEPTH_SAMPLE_ACTION_TYPE,
  payload: { ...payload, ...over },
});
const changed = (element: number, by: number): Matrix4 => {
  const m = [...P];
  m[element] = (m[element] ?? 0) + by;
  return m as unknown as Matrix4;
};

describe('lensSampleOf', () => {
  it('takes a whole depth sample', () => {
    expect(lensSampleOf(sample())).toEqual(payload);
  });

  it.each([
    ['another action', { type: 'gpsData/add2dImage', payload }],
    ['no content', { type: DEPTH_SAMPLE_ACTION_TYPE }],
    ['null', { type: DEPTH_SAMPLE_ACTION_TYPE, payload: null }],
    ['no projection', sample({ projectionMatrix: undefined })],
    ['a short projection', sample({ projectionMatrix: [1, 2] })],
    ['no place', sample({ cameraPos: [0, null, 0] })],
    ['no direction', sample({ cameraRot: undefined })],
    ['no points', sample({ points: undefined })],
  ])('takes nothing from %s', (_what, action) => {
    expect(lensSampleOf(action)).toBeNull();
  });

  // Why: an entry of a recording is any JSON. One that throws here would end
  // the reading of a walk whose other entries are fine.
  it.each([null, undefined, 3, 'text'])('takes nothing from %s', (entry) => {
    expect(lensSampleOf(entry as unknown as RecordedAction)).toBeNull();
  });
});

describe('lensSpread', () => {
  // Why: an app may move the clip planes without any change of lens.
  it('looks at the focal length and the centre only', () => {
    expect(lensSpread(P, P)).toBe(0);
    for (const element of [0, 5, 8, 9])
      expect(lensSpread(P, changed(element, 0.01))).toBeGreaterThan(PROJ_TOL);
    for (const element of [10, 14])
      expect(lensSpread(P, changed(element, 0.5))).toBe(0);
  });

  // Why: float round-off must pass, or no recording would have one lens.
  it('passes round-off', () => {
    expect(
      lensSpread(P, P.map(Math.fround) as unknown as Matrix4)
    ).toBeLessThan(PROJ_TOL);
  });
});

// Why: the splat page refuses a walk by this rule. An app that calculated its
// photos' positions all the same would spend minutes on something nobody uses.
describe('lensFor', () => {
  const FRAME = { width: 64, height: 50 };
  const wider = (by: number): Matrix4 => changed(0, (P[0] ?? 0) * by);

  it('gives the lens in pixels of the photos', () => {
    expect(lensFor(P, FRAME)).toEqual({
      kind: 'fits',
      intrinsics: { fx: 40, fy: 40, cx: 31.68, cy: 25.5 },
    });
  });

  it('gives none for a projection that is no pinhole, or photos without a size', () => {
    expect(lensFor(changed(5, -1.6), FRAME)).toEqual({ kind: 'no-lens' });
    expect(lensFor(P, { width: 0, height: 50 })).toEqual({ kind: 'no-lens' });
  });

  it('refuses a lens of another shape than the photos, past the tolerance', () => {
    for (const side of [1, -1]) {
      expect(lensFor(wider(side * ASPECT_TOL * 0.9), FRAME).kind).toBe('fits');
      expect(lensFor(wider(side * ASPECT_TOL * 1.1), FRAME)).toEqual({
        kind: 'stretched',
        stretch: expect.closeTo(ASPECT_TOL * 1.1) as number,
      });
    }
  });
});
