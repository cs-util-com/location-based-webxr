/**
 * Why these properties matter: the photos of a walk arrive in an order nobody
 * controls, and the frame can jump at any time. Neither may change what the
 * person is told about a spot.
 */
import { mat4 } from 'gl-matrix';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Matrix4, Quaternion } from 'gps-plus-slam-js';
import type { DepthSample } from '../types/ar-types';
import { cellKey } from './cell-key';
import { OccupancyGrid } from './occupancy-grid';
import type { Pose } from './qr/qr-pose';
import { ViewCoverage } from './view-coverage';

const LENS = Array.from(
  mat4.perspective(new Float64Array(16), 1.2, 0.6, 0.1, 100)
) as unknown as Matrix4;
const G = 6;

const depthFrom = (pose: Pose, readings: readonly number[]): DepthSample => ({
  timestamp: 0,
  cameraPos: pose.position,
  cameraRot: pose.rotation,
  points: readings.map((depthM, i) => ({
    screenX: ((i % G) + 1) / (G + 1),
    screenY: (Math.floor(i / G) + 1) / (G + 1),
    depthM,
  })),
  projectionMatrix: LENS,
});

const metres = fc.double({ min: -1.5, max: 1.5, noNaN: true });
const turned = fc
  .double({ min: -Math.PI, max: Math.PI, noNaN: true })
  .map((a): Quaternion => [0, Math.sin(a / 2), 0, Math.cos(a / 2)]);
const pose: fc.Arbitrary<Pose> = fc.record({
  position: fc.tuple(metres, metres, metres),
  rotation: turned,
});
const shot = fc.record({
  pose,
  readings: fc.array(fc.double({ min: 0, max: 6, noNaN: true }), {
    minLength: G * G,
    maxLength: G * G,
  }),
});
type Shot = { pose: Pose; readings: number[] };

/** The surfaces the shots themselves measured. */
function gridFrom(shots: readonly Shot[]): OccupancyGrid {
  const grid = new OccupancyGrid({ cellSizeM: 0.2 });
  for (const s of shots) grid.addSample(depthFrom(s.pose, s.readings));
  return grid;
}

const levels = (c: ViewCoverage, grid: OccupancyGrid) =>
  grid.getOccupiedCells().map((cell) => c.level(cellKey(cell)));

describe('ViewCoverage properties', () => {
  // Why: photos are saved out of order when an encoder is slow.
  it('does not depend on the order of the photos', () => {
    fc.assert(
      fc.property(
        fc
          .array(shot, { minLength: 1, maxLength: 12 })
          .chain((shots) =>
            fc.tuple(
              fc.constant(shots),
              fc.shuffledSubarray(shots, { minLength: shots.length })
            )
          ),
        ([shots, shuffled]) => {
          const grid = gridFrom(shots);
          const count = (order: readonly Shot[]) => {
            // More than there are photos: a finished cell counts no more, so
            // that alone would depend on the order.
            const c = new ViewCoverage({ enough: 13 });
            for (const s of order) {
              c.addPhoto(s.pose, depthFrom(s.pose, s.readings), grid, 1);
            }
            return levels(c, grid);
          };
          const expected = count(shots);
          count(shuffled).forEach((level, i) => {
            expect(level).toBeCloseTo(expected[i]!, 6);
          });
        }
      ),
      { numRuns: 60 }
    );
  });

  // Why: a level outside 0 to 1, or a finished one that falls, would flicker
  // on screen; the return value decides whether the lines are drawn anew.
  it('levels stay within 0 to 1, a finished one stays, every change is reported', () => {
    fc.assert(
      fc.property(
        fc.array(shot, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 1, max: 4 }),
        fc.double({ min: 1, max: 90, noNaN: true }),
        (shots, enough, enoughDeg) => {
          const grid = gridFrom(shots);
          const c = new ViewCoverage({ enough, enoughDeg });
          let before = levels(c, grid);
          for (const s of shots) {
            const changed = c.addPhoto(
              s.pose,
              depthFrom(s.pose, s.readings),
              grid,
              1
            );
            const after = levels(c, grid);
            expect(after.some((v, i) => v !== before[i])).toBe(changed);
            after.forEach((v, i) => {
              expect(v).toBeGreaterThanOrEqual(0);
              expect(v).toBeLessThanOrEqual(1);
              expect(before[i] === 1 && v !== 1).toBe(false);
            });
            before = after;
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  // Why: a jump moves the frame, not the world. A shift by whole cells is the
  // case with an exact answer: every count must arrive, none be made up.
  it('a jump by whole cells carries every count along', () => {
    const cells = fc.integer({ min: -40, max: 40 });
    fc.assert(
      fc.property(
        fc.array(shot, { minLength: 1, maxLength: 6 }),
        fc.tuple(cells, cells, cells),
        (shots, by) => {
          const grid = gridFrom(shots);
          const c = new ViewCoverage();
          for (const s of shots) {
            c.addPhoto(s.pose, depthFrom(s.pose, s.readings), grid, 1);
          }
          const occupied = grid.getOccupiedCells();
          const before = occupied.map((cell) => c.level(cellKey(cell)));
          const size = c.size;
          c.move(
            {
              position: [by[0] * 0.2, by[1] * 0.2, by[2] * 0.2],
              rotation: [0, 0, 0, 1],
            },
            // Cell centres: a measured point on a cell's border may round
            // either way.
            {
              getCellPoint: () => null,
              getCellCenter: (cell) => grid.getCellCenter(cell),
              getOccupiedCellsWithinFlat: () => new Int32Array(),
              cellForPosition: (p) => grid.cellForPosition(p),
            }
          );
          expect(c.size).toBe(size);
          expect(
            occupied.map((o) =>
              c.level(cellKey([o[0] + by[0], o[1] + by[1], o[2] + by[2]]))
            )
          ).toEqual(before);
        }
      ),
      { numRuns: 60 }
    );
  });
});
