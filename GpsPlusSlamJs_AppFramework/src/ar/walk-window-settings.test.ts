import { expect, it } from 'vitest';

import { WALK_WINDOW_DEFAULTS } from './walk-window-settings.js';

// Why this test matters: photo positions stored in a recording belong to the
// pieces these values cut. A change makes every stored one useless, so it must
// be meant, never a side effect.
it('cuts every walk with these values', () => {
  expect(WALK_WINDOW_DEFAULTS).toEqual({
    jumpSpeedMPerS: 3,
    holdoutEvery: 8,
    minHoldouts: 5,
    windowM: 90,
    minFrames: 20,
    maxFrames: 300,
    overlapFraction: 7.5 / 90,
  });
});
