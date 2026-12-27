/**
 * Why these tests matter: the box is all the server learns about the user,
 * and the walk-out rule decides how often it learns it.
 */
import { describe, expect, it } from 'vitest';
import { cellAt, hasWalkedOut, requestBox } from './request-cell';

const CELL = cellAt('nw', { east: 400110, north: 5000120 });

describe('the request cell', () => {
  // Why: a box that is not aligned to the grid would move with the user.
  it('is the 200 m grid cell plus 50 m on each side', () => {
    expect(CELL).toBe('nw/400000/5000000');
    expect(requestBox(CELL)).toEqual({
      minE: 399950,
      minN: 4999950,
      maxE: 400250,
      maxN: 5000250,
    });
  });

  // Why: a position on a border belongs to exactly one cell.
  it('starts at its south-west corner and ends before the next', () => {
    expect(cellAt('nw', { east: 400000, north: 5000000 })).toBe(CELL);
    expect(cellAt('nw', { east: 400199.9, north: 5000199.9 })).toBe(CELL);
    expect(cellAt('nw', { east: 400200, north: 5000000 })).not.toBe(CELL);
  });

  // Why: GPS jitters by meters; each side of the cell needs the slack.
  it.each([
    ['west', (d: number) => ({ east: 400000 - d, north: 5000100 })],
    ['east', (d: number) => ({ east: 400200 + d, north: 5000100 })],
    ['south', (d: number) => ({ east: 400100, north: 5000000 - d })],
    ['north', (d: number) => ({ east: 400100, north: 5000200 + d })],
  ])('is left 26 m past its %s border, not 24 m', (_side, at) => {
    expect(hasWalkedOut(CELL, at(24))).toBe(false);
    expect(hasWalkedOut(CELL, at(26))).toBe(true);
  });

  it('is not left inside it', () => {
    expect(hasWalkedOut(CELL, { east: 400100, north: 5000100 })).toBe(false);
  });
});
