/**
 * Why this test matters: apps switch the mesh mode, change the skin and
 * re-mesh in any order while depth keeps arriving. Whatever the order, the
 * mesh must hold exactly what the mesher gives for the grid as it is now in
 * the mode picked last, or a collider built from it drifts from the room.
 */
import fc from 'fast-check';
import { Group } from 'three';
import { describe, expect, it } from 'vitest';

import { makeWorldPointSample } from '../test-utils/synthetic-depth-samples.js';
import {
  OCCLUDER_DEBUG_STYLES,
  OcclusionMesh,
} from '../visualization/occlusion-mesh.js';
import { createEnvironmentMesh } from './environment-mesh.js';
import type { MeshMode } from './occupancy-mesher.js';

const MODES: MeshMode[] = ['smooth', 'greedy', 'corner-fit'];
const coordinate = fc.double({ min: -1, max: 1, noNaN: true });
const step = fc.oneof(
  fc.record({
    kind: fc.constant('sample' as const),
    points: fc.array(fc.tuple(coordinate, coordinate, coordinate), {
      minLength: 1,
      maxLength: 12,
    }),
  }),
  fc.record({
    kind: fc.constant('mode' as const),
    mode: fc.option(fc.constantFrom(...MODES), { nil: undefined }),
  }),
  fc.record({
    kind: fc.constant('skin' as const),
    style: fc.constantFrom(...OCCLUDER_DEBUG_STYLES),
  })
);

describe('createEnvironmentMesh (property)', () => {
  it('holds the mesh of the current grid in the current mode after any steps', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 3 }),
        fc.array(step, { minLength: 1, maxLength: 12 }),
        (minConfidence, steps) => {
          const parent = new Group();
          const env = createEnvironmentMesh({
            parent,
            minConfidence,
            mesh: { meshMode: 'smooth', debugStyle: 'off', radiusM: 0 },
            feed: () => () => undefined,
          });
          let mode: MeshMode = 'smooth';
          for (const s of steps) {
            if (s.kind === 'sample') {
              env.grid.addSample(makeWorldPointSample([0, 2, 0], s.points));
            } else if (s.kind === 'mode') {
              mode = s.mode ?? mode;
              env.rebuild(s.mode);
            } else {
              env.setDebugStyle(s.style);
            }
          }
          env.remesh();
          const reference = new OcclusionMesh(new Group(), { mode });
          reference.update(
            env.grid.getOccupiedCells(minConfidence),
            env.grid.cellSizeM,
            (cell) => env.grid.getCellPoint(cell)
          );
          expect(env.occlusionMesh().getTriangles()).toEqual(
            reference.getTriangles()
          );
          env.dispose();
          reference.dispose();
          expect(parent.children).toHaveLength(0);
        }
      ),
      { numRuns: 60 }
    );
  });
});
