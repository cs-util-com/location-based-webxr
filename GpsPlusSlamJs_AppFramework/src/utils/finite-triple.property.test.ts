/**
 * Why this test matters: this guard stands in front of every camera position,
 * measured surface point and colour the reconstruction averages. One NaN that
 * passes poisons each sum it enters for good; a finite triple it refuses is a
 * reading lost.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isFiniteTriple } from './finite-triple.js';

const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
const triple = fc.tuple(finite, finite, finite);

describe('isFiniteTriple', () => {
  // Why this test matters: a centroid comes as a plain or as a typed array.
  it('accepts any three finite numbers, in a plain or a typed array', () => {
    fc.assert(
      fc.property(triple, (v) => {
        expect(isFiniteTriple(v)).toBe(true);
        expect(isFiniteTriple(Float64Array.from(v))).toBe(true);
      })
    );
  });

  // Why this test matters: a check that forgets one axis passes every test
  // that breaks another one.
  it('refuses a triple with one component that is not finite', () => {
    fc.assert(
      fc.property(
        triple,
        fc.nat({ max: 2 }),
        fc.constantFrom(NaN, Infinity, -Infinity),
        (v, axis, broken) => {
          v[axis] = broken;
          expect(isFiniteTriple(v)).toBe(false);
        }
      )
    );
  });

  // Why this test matters: callers pass on what a file or plain JavaScript
  // gave them, and a throw here would end the feed instead of one sample.
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['no component', []],
    ['two components', [1, 2]],
    ['text', ['1', '2', '3']],
  ])('refuses %s without a throw', (_name, v) => {
    expect(isFiniteTriple(v as unknown as number[])).toBe(false);
  });
});
