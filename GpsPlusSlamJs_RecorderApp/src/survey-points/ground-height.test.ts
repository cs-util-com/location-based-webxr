/**
 * Why these tests matter: a symbol at the wrong height floats or is buried,
 * and the user searches at the wrong spot.
 */
import { describe, expect, it, vi } from 'vitest';
import * as floorEstimator from 'gps-plus-slam-app-framework/ar/floor-estimator';
import type { FloorEstimate } from 'gps-plus-slam-app-framework/ar/floor-estimator';
import { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import type { Matrix4, Vector3 } from 'gps-plus-slam-app-framework/core';
import { cameraInScene, groundHeight } from './ground-height';

vi.mock('gps-plus-slam-app-framework/ar/floor-estimator', { spy: true });

const CAMERA: Vector3 = [2, 1, -3];
const GRID = new OccupancyGrid();

function floorAt(heightAboveFloorM: number, confidence: number): void {
  vi.mocked(floorEstimator.estimateFloor).mockReturnValue({
    heightAboveFloorM,
    confidence,
  } as FloorEstimate);
}

const ground = (over: Partial<Parameters<typeof groundHeight>[0]> = {}) =>
  groundHeight({
    cameraPosition: CAMERA,
    cameraSceneY: 101,
    grid: GRID,
    previous: null,
    ...over,
  });

describe('groundHeight', () => {
  // Why: 0.5 is the estimator's own bound for use; at the bound it counts.
  it('takes the measured floor from a confidence of 0.5', () => {
    floorAt(1.2, 0.5);
    expect(ground()).toBeCloseTo(99.8, 9);
    // The grid and the estimator work in the raw AR frame.
    expect(floorEstimator.estimateFloor).toHaveBeenLastCalledWith(GRID, CAMERA);
  });

  // Why: many phones deliver no depth, and an uncertain floor is worse than
  // the usual height of a hand.
  it('falls back to 1.5 m below the phone', () => {
    floorAt(1.2, 0.49);
    expect(ground()).toBeCloseTo(99.5, 9);
    expect(ground({ grid: null })).toBeCloseTo(99.5, 9);
    vi.mocked(floorEstimator.estimateFloor).mockReturnValue(null);
    expect(ground()).toBeCloseTo(99.5, 9);
  });

  // Why: the estimate moves by centimeters at every fix; symbols that
  // follow would tremble.
  it('ignores changes up to 0.3 m', () => {
    const at = (previous: number) => ground({ grid: null, previous });
    expect(at(99.25)).toBe(99.25);
    expect(at(99.75)).toBe(99.75);
    expect(at(99.15)).toBeCloseTo(99.5, 9);
    expect(at(99.85)).toBeCloseTo(99.5, 9);
  });
});

describe('cameraInScene', () => {
  // Why: the axes differ: WebXR has x right and z back, the scene x north
  // and z east. Without an alignment the two are only swapped.
  it('gives north, up, east without an alignment', () => {
    expect(cameraInScene(CAMERA, null).toArray()).toEqual([3, 1, 2]);
  });

  // Why: the alignment sets the absolute altitude; the ground must jump
  // with it at once, not when the drawn camera has caught up.
  it('lifts the ground with an alignment that lifts the scene', () => {
    const lift: Matrix4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 80, -5, 1];
    const camera = cameraInScene(CAMERA, lift);
    expect(camera.toArray()).toEqual([13, 81, -3]);
    expect(
      ground({ grid: null, cameraSceneY: camera.y, previous: -0.5 })
    ).toBeCloseTo(79.5, 9);
  });
});
