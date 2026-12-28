import type { Matrix4 } from 'gps-plus-slam-js';
import { describe, expect, it } from 'vitest';

import { DEPTH_SAMPLE_ACTION_TYPE } from '../storage/depth-sample-codec';
import { lensSampleOf, lensSpread, PROJ_TOL } from './walk-lens';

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
  const m = [...P] as unknown as number[];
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
