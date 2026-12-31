/**
 * Why these tests matter: a number with more digits than it is exact, or an
 * error rounded down, promises what the measurement cannot keep.
 */
import { describe, expect, it } from 'vitest';
import {
  aboutError,
  formatArea,
  formatLength,
  lengthWithError,
} from './measure-format';

describe('measure-format', () => {
  it('writes centimetres up to 10 m, then decimetres', () => {
    expect([0, 3.4249, 9.994, 9.996, 12.34, 1500].map(formatLength)).toEqual([
      '0.00 m',
      '3.42 m',
      '9.99 m',
      '10.0 m',
      '12.3 m',
      '1500.0 m',
    ]);
  });

  it('rounds an error up, and a whole one not at all', () => {
    expect([0.031, 0.07, 0.999, 1].map(aboutError)).toEqual([
      'about ± 4 cm',
      'about ± 7 cm',
      'about ± 100 cm',
      'more than 1 m off',
    ]);
  });

  it('writes an area with its unit', () => {
    expect(formatArea(0.268)).toBe('0.27 m²');
  });

  // Why: this stands in the room over the thing itself, so it has to be
  // short, and to stay true where the error is large.
  it('writes a length with its error', () => {
    expect(lengthWithError(1.874, 0.021)).toBe('1.87 m ± 3 cm');
    expect(lengthWithError(12.34, 1.21)).toBe('12.3 m ± 1.3 m');
  });
});
