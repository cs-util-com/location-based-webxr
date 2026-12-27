/**
 * Why this property matters: if the box depended on where in the cell the
 * user stands, the addresses would tell the server more than the cell.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { cellAt, hasWalkedOut, requestBox } from './request-cell';

describe('the request box', () => {
  it('is the same for every point of a cell and holds it with 50 m to spare', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 4000 }),
        fc.integer({ min: 25000, max: 31000 }),
        fc.double({ min: 0, max: 199.9, noNaN: true }),
        fc.double({ min: 0, max: 199.9, noNaN: true }),
        (column, row, dE, dN) => {
          const corner = { east: column * 200, north: row * 200 };
          const point = { east: corner.east + dE, north: corner.north + dN };
          const box = requestBox(cellAt('nw', point));
          expect(box).toEqual(requestBox(cellAt('nw', corner)));
          expect(point.east - box.minE).toBeGreaterThanOrEqual(50);
          expect(box.maxE - point.east).toBeGreaterThanOrEqual(50);
          expect(point.north - box.minN).toBeGreaterThanOrEqual(50);
          expect(box.maxN - point.north).toBeGreaterThanOrEqual(50);
          expect(hasWalkedOut(cellAt('nw', point), point)).toBe(false);
        }
      )
    );
  });
});
