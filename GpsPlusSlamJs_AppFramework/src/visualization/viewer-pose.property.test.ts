/**
 * Why this test matters: every viewer-local window asks this one function
 * whether it can be placed. A false "usable" snapshots nothing (no cell is
 * near NaN) and blanks the occluder; a false "unusable" freezes the window
 * where the user no longer is.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { hasUsablePosition } from './viewer-pose.js';

const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
const position = fc.tuple(finite, finite, finite);
const orientation = fc.option(
  fc.tuple(fc.double(), fc.double(), fc.double(), fc.double()),
  { nil: undefined }
);

describe('hasUsablePosition', () => {
  // Why this test matters: only the position places the window, so a broken
  // orientation must not hold it back.
  it('accepts any finite position, whatever the orientation', () => {
    fc.assert(
      fc.property(position, orientation, (cameraPos, cameraRot) => {
        expect(
          hasUsablePosition(
            cameraRot ? { cameraPos, cameraRot } : { cameraPos }
          )
        ).toBe(true);
      })
    );
  });

  // Why this test matters: a check that forgets one axis lets NaN distances
  // through, which no comparison ever reports as far away.
  it('refuses a position with one component that is not finite', () => {
    fc.assert(
      fc.property(
        position,
        fc.nat({ max: 2 }),
        fc.constantFrom(NaN, Infinity, -Infinity),
        (cameraPos, axis, broken) => {
          cameraPos[axis] = broken;
          expect(hasUsablePosition({ cameraPos })).toBe(false);
        }
      )
    );
  });

  // Why this test matters: a feed has no pose before its first sample.
  it.each([null, undefined])('refuses a missing pose (%s)', (pose) => {
    expect(hasUsablePosition(pose)).toBe(false);
  });
});
