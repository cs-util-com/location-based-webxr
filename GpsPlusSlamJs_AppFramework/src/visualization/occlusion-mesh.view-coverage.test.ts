/**
 * The 'view-coverage' style from the grid to the vertex attributes.
 *
 * Why these tests matter: a level is known per cell, a surface is rebuilt in a
 * worker, and photos arrive in between. If any hand-over drops the cell of a
 * vertex, the lines stay pale for ever and nothing else shows it.
 */
import { mat4 } from 'gl-matrix';
import type { Matrix4 } from 'gps-plus-slam-js';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { unpackCellKey } from '../ar/cell-key';
import { OccupancyGrid } from '../ar/occupancy-grid';
import { createOccluderSink } from './occluder-sink';
import { OcclusionMesh } from './occlusion-mesh';

const LENS = Array.from(
  mat4.perspective(new Float64Array(16), Math.PI / 2, 1, 0.01, 100)
) as unknown as Matrix4;

/** A wall of measured points at x = 0, 2 to a cell. */
function wall(): OccupancyGrid {
  const grid = new OccupancyGrid({ cellSizeM: 0.1 });
  for (let y = 0; y < 4; y++) {
    for (let z = 0; z < 4; z++) {
      const point = [0, y * 0.1, z * 0.1] as const;
      for (let n = 0; n < 2; n++) {
        // Looked at straight ahead from 4 cm in front: the centre reading.
        grid.addSample({
          timestamp: 0,
          cameraPos: [point[0], point[1], point[2] + 0.04],
          cameraRot: [0, 0, 0, 1],
          points: [{ screenX: 0.5, screenY: 0.5, depthM: 0.04 }],
          projectionMatrix: LENS,
        });
      }
    }
  }
  return grid;
}

function levels(parent: THREE.Object3D): number[] {
  const lines = parent.children.find(
    (c) => c.name === 'occupancy-occluder-view-coverage'
  ) as THREE.Mesh;
  const mark = lines.geometry.getAttribute('mark');
  return Array.from({ length: mark.count }, (_, i) => mark.getW(i));
}

function setUp(level: (key: number) => number) {
  const parent = new THREE.Group();
  const handle = createOccluderSink(parent, {
    meshMode: 'smooth',
    debugStyle: 'view-coverage',
    radiusM: 0,
    minConfidence: 2,
    cellLevel: level,
  });
  return { parent, handle };
}

describe("the 'view-coverage' style", () => {
  it('has the level of each cell after a rebuild', () => {
    const { parent, handle } = setUp((key) =>
      unpackCellKey(key)[1] < 2 ? 0 : 1
    );
    handle.sink.refresh(wall());
    const seen = levels(parent);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([0, 1]));
  });

  it('takes new levels between two rebuilds', () => {
    let level = 0;
    const { parent, handle } = setUp(() => level);
    handle.sink.refresh(wall());
    expect(new Set(levels(parent))).toEqual(new Set([0]));
    level = 1;
    handle.occlusionMesh().refreshCellLevels();
    expect(new Set(levels(parent))).toEqual(new Set([1]));
  });

  // The invisible mesh is what hides; the lines are drawn on top of it.
  it('leaves the mesh that hides as it is without the style', () => {
    const { handle } = setUp(() => 1);
    handle.sink.refresh(wall());
    const plain = new OcclusionMesh(new THREE.Group(), { mode: 'smooth' });
    const grid = wall();
    plain.update(grid.getOccupiedCells(2), 0.1, (c) => grid.getCellPoint(c));
    expect(handle.occlusionMesh().getTriangles()).toEqual(plain.getTriangles());
    const { material } = handle.occlusionMesh().getMesh();
    expect(material).toMatchObject({ colorWrite: false, depthWrite: true });
  });

  it('draws the surface that is already there when switched on, and goes with it', () => {
    const parent = new THREE.Group();
    const grid = wall();
    const mesh = new OcclusionMesh(parent, { mode: 'smooth' });
    mesh.update(grid.getOccupiedCells(2), 0.1, (c) => grid.getCellPoint(c));
    mesh.setDebugStyle('view-coverage');
    expect(levels(parent).length).toBeGreaterThan(0);
    mesh.setVisible(false);
    expect(parent.children.every((c) => !c.visible)).toBe(true);
    mesh.setDebugStyle('off');
    expect(parent.children).toHaveLength(1);
  });

  // The other apps' worker traffic must not grow for a style they do not use.
  it('asks for the cells of the vertices only when there are levels', () => {
    const request = vi.fn();
    const options = {
      meshMode: 'smooth',
      debugStyle: 'wireframe',
      radiusM: 0,
      minConfidence: 2,
    } as const;
    const createWorker = () => ({ driver: { request }, dispose: vi.fn() });
    for (const cellLevel of [undefined, () => 1]) {
      createOccluderSink(
        new THREE.Group(),
        { ...options, ...(cellLevel && { cellLevel }) },
        { createWorker }
      ).sink.refresh(wall());
    }
    expect(request.mock.calls.map((call) => call[5] as unknown)).toEqual([
      undefined,
      true,
    ]);
  });
});
