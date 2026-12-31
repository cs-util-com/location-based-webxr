/**
 * Which cell each vertex of the smooth mesh lies on.
 *
 * Why these tests matter: whatever is known of a cell (how many photos saw
 * it) can be drawn on the surface only through this list. A vertex tied to a
 * cell that is not in the mesh, or to the far side of an edge, shows another
 * spot's state, and nobody can see that from the outside.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-js';
import type { GridCell } from './bresenham3d';
import { cellKey, unpackCellKey } from './cell-key';
import { packMeshRequest, runMeshRequest } from './occlusion-mesh-worker';
import { meshOccupiedCells } from './occupancy-mesher';

const SIZE = 0.2;
const coordinate = fc.integer({ min: -3, max: 3 });
const cellsArb = fc.array(fc.tuple(coordinate, coordinate, coordinate), {
  minLength: 1,
  maxLength: 40,
});
/** A measured point somewhere in the cell, the same one every time. */
const pointOf = ([x, y, z]: GridCell): Vector3 => {
  const off = (n: number): number => Math.sin(n * 12.9 + 4.1) * 0.4;
  return [
    (x + off(x + 3 * y)) * SIZE,
    (y + off(y + 5 * z)) * SIZE,
    (z + off(z + 7 * x)) * SIZE,
  ];
};
const options = { mode: 'smooth', getCellPoint: pointOf } as const;

describe('vertex cells of the smooth mesh', () => {
  // Why: the defining rule, against a search over every occupied cell that
  // touches the vertex.
  it('names for each vertex the nearest cell among those it is made of', () => {
    fc.assert(
      fc.property(cellsArb, (cells) => {
        const mesh = meshOccupiedCells(cells, SIZE, {
          ...options,
          includeVertexCells: true,
        });
        const occupied = new Set(cells.map(cellKey));
        const { positions, vertexCells } = mesh;
        expect(vertexCells).toHaveLength(positions.length / 3);
        vertexCells!.forEach((key, v) => {
          expect(occupied.has(key)).toBe(true);
          const at = positions.subarray(v * 3, v * 3 + 3);
          const far = (cell: GridCell): number => {
            const p = pointOf(cell);
            return Math.hypot(p[0] - at[0]!, p[1] - at[1]!, p[2] - at[2]!);
          };
          const own = unpackCellKey(key);
          // Its cells lie in one block of 2 x 2 x 2: a neighbour that is
          // nearer in every such block would have been chosen.
          const blocks = [0, 1, 2, 3, 4, 5, 6, 7].map((b) =>
            cells.filter((c) =>
              c.every((n, a) => {
                const low = own[a]! - ((b >> a) & 1);
                return n === low || n === low + 1;
              })
            )
          );
          expect(
            blocks.some((block) =>
              block.every((c) => far(c) >= far(own) - 1e-6)
            )
          ).toBe(true);
        });
      }),
      { numRuns: 100 }
    );
  });

  // Why: the farthest of its cells also lies in some block of its own, so the
  // property above lets it pass; at a corner it would show the wrong wall.
  it('takes the cell in the corner for the vertex in the corner', () => {
    const cells: GridCell[] = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ];
    const { positions, vertexCells } = meshOccupiedCells(cells, 1, {
      mode: 'smooth',
      includeVertexCells: true,
    });
    const ofAllThree = [...vertexCells!].filter(
      (_, v) =>
        Math.abs(positions[v * 3]! - 2 / 3) < 1e-6 &&
        Math.abs(positions[v * 3 + 1]! - 1 / 3) < 1e-6
    );
    expect(ofAllThree.length).toBeGreaterThan(0);
    expect(new Set(ofAllThree)).toEqual(new Set([cellKey([1, 0, 0])]));
  });

  // Why: every other app meshes without the list, and must get what it got.
  it('changes nothing else, and is absent unless asked for', () => {
    const cells: GridCell[] = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ];
    const plain = meshOccupiedCells(cells, SIZE, options);
    const asked = meshOccupiedCells(cells, SIZE, {
      ...options,
      includeVertexCells: true,
    });
    expect(plain).not.toHaveProperty('vertexCells');
    expect(asked.positions).toEqual(plain.positions);
    expect(asked.indices).toEqual(plain.indices);
  });

  // Why: the phone meshes in the worker; a list lost on the way back leaves
  // every line pale for good.
  it('comes back from the worker, transferred, only when asked for', () => {
    const cells: GridCell[] = [
      [0, 0, 0],
      [0, 0, 1],
    ];
    const run = (vertexCells?: boolean) =>
      runMeshRequest(
        packMeshRequest(1, cells, SIZE, 'smooth', pointOf, vertexCells).request
      );
    const { response, transfer } = run(true);
    expect(response.vertexCells).toEqual(
      meshOccupiedCells(cells, SIZE, { ...options, includeVertexCells: true })
        .vertexCells
    );
    expect(transfer).toContain(response.vertexCells!.buffer);
    expect(run().response).not.toHaveProperty('vertexCells');
  });
});
