/**
 * Why these tests matter: a level on the screen comes from a chain of photos,
 * times and rebuilds that no example covers. Whatever the order, a line may
 * never overshoot the levels it moves between, and a rebuild may never move it.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import type { GridCell } from '../ar/bresenham3d';
import { cellKey } from '../ar/cell-key';
import { meshOccupiedCells } from '../ar/occupancy-mesher';
import { CoverageLines } from './coverage-lines';

const CELL: GridCell = [0, 0, 0];
const mesh = (cells: GridCell[]) =>
  meshOccupiedCells(cells, 0.2, { mode: 'smooth', includeVertexCells: true });

/** The marks are stored as bytes: two roundings lie between two readings. */
const BYTE = 1.01 / 255;

const level = fc.double({ min: 0, max: 1, noNaN: true });
const cells = fc.uniqueArray(
  fc.tuple(
    fc.integer({ min: -4, max: 4 }),
    fc.integer({ min: -4, max: 4 }),
    fc.integer({ min: -4, max: 4 })
  ),
  { minLength: 1, maxLength: 12, selector: (c) => c.join() }
);

function setup() {
  let time = 0;
  const lines = new CoverageLines(() => time);
  const show = (at: GridCell[], of: (key: number) => number) => {
    const m = mesh(at);
    lines.setSurface(m.positions, m.indices, m.vertexCells, of);
    return m;
  };
  const mark = () =>
    lines.mesh.geometry.getAttribute('mark') as THREE.BufferAttribute;
  return { lines, show, mark, wait: (ms: number) => (time += ms) };
}

describe('CoverageLines, for any input', () => {
  // Why: the hiding surface and the lines are two geometries of one shape. A
  // corner on another vertex draws a line through the air.
  it('draws every triangle where the shared surface has it, at its cell level', () => {
    fc.assert(
      fc.property(cells, level, level, (at, one, other) => {
        const { lines, show, mark } = setup();
        const first = cellKey(at[0]!);
        const of = (key: number) => (key === first ? one : other);
        const m = show(at, of);
        const index = lines.mesh.geometry.getIndex()!;
        const position = lines.mesh.geometry.getAttribute('position');
        expect(index.count).toBe(m.indices.length);
        for (let i = 0; i < index.count; i++) {
          const corner = index.getX(i);
          const v = m.indices[i]!;
          expect([
            position.getX(corner),
            position.getY(corner),
            position.getZ(corner),
          ]).toEqual([...m.positions.slice(v * 3, v * 3 + 3)]);
          // A new surface shows its levels at once, without a step.
          const target = of(m.vertexCells![v]!);
          expect(Math.abs(mark().getZ(corner) - target)).toBeLessThan(BYTE);
          expect(mark().getW(corner)).toBe(mark().getZ(corner));
        }
      }),
      { numRuns: 60 }
    );
  });

  // Why: an overshoot would show a spot as finished that is not.
  it('starts each step between the levels asked for so far, and ends at the last', () => {
    fc.assert(
      fc.property(
        level,
        fc.array(fc.tuple(level, fc.integer({ min: 0, max: 2000 })), {
          minLength: 1,
          maxLength: 8,
        }),
        (start, steps) => {
          const { lines, show, mark, wait } = setup();
          show([CELL], () => start);
          let low = start;
          let high = start;
          let last = start;
          for (const [next, ms] of steps) {
            wait(ms);
            lines.setLevels(() => next);
            const from = mark().getZ(0);
            expect(from).toBeGreaterThanOrEqual(low - BYTE);
            expect(from).toBeLessThanOrEqual(high + BYTE);
            low = Math.min(low, next);
            high = Math.max(high, next);
            last = next;
          }
          expect(Math.abs(mark().getW(0) - last)).toBeLessThan(BYTE);
        }
      )
    );
  });

  // Why: the surface is rebuilt five times a second while a line still moves.
  it('goes on after a rebuild from the level on the screen', () => {
    fc.assert(
      fc.property(
        level,
        level,
        fc.integer({ min: 0, max: 2000 }),
        (before, after, ms) => {
          const rebuilt = setup();
          const kept = setup();
          for (const s of [rebuilt, kept]) {
            s.show([CELL], () => before);
            s.lines.setLevels(() => after);
            s.wait(ms);
          }
          rebuilt.show([CELL], () => after);
          // The same step read without a rebuild: a new level starts from it.
          const probe = after > 0.5 ? 0 : 1;
          kept.lines.setLevels(() => probe);
          expect(
            Math.abs(rebuilt.mark().getZ(0) - kept.mark().getZ(0))
          ).toBeLessThan(BYTE);
        }
      )
    );
  });
});
