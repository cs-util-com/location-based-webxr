/**
 * Why these tests matter: the count decides which lines turn green. A photo
 * counted for a spot it cannot see tells the person to stop looking at a
 * surface that is missing in the splat, and nothing on the screen shows it.
 */
import { mat4 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import type { Matrix4, Quaternion, Vector3 } from 'gps-plus-slam-js';
import type { DepthSample } from '../types/ar-types';
import { cellKey } from './cell-key';
import { OccupancyGrid } from './occupancy-grid';
import type { Pose } from './qr/qr-pose';
import { ENOUGH_PHOTOS, ViewCoverage } from './view-coverage';

const CELL = 0.1;
const AHEAD: Quaternion = [0, 0, 0, 1];
/** 90 degrees both ways: at depth z the picture is 2z wide. */
const LENS = Array.from(
  mat4.perspective(new Float64Array(16), Math.PI / 2, 1, 0.1, 100)
) as unknown as Matrix4;

/** A depth picture whose readings all say `depthM`, or what `at` says. */
function depth(
  at: number | ((x: number, y: number) => number),
  pose: Pose = { position: [0, 0, 0], rotation: AHEAD }
): DepthSample {
  const g = 9;
  const points = Array.from({ length: g * g }, (_, i) => {
    const screenX = ((i % g) + 1) / (g + 1);
    const screenY = (Math.floor(i / g) + 1) / (g + 1);
    const depthM = typeof at === 'number' ? at : at(screenX, screenY);
    return { screenX, screenY, depthM };
  });
  return {
    timestamp: 0,
    cameraPos: pose.position,
    cameraRot: pose.rotation,
    points,
    projectionMatrix: LENS,
  };
}

/** A grid with one measured point in each named place. */
function gridOf(...points: Vector3[]): OccupancyGrid {
  const grid = new OccupancyGrid({ cellSizeM: CELL });
  for (const p of points) {
    // Looked at from just in front, straight ahead: the centre reading.
    grid.addSample({
      timestamp: 0,
      cameraPos: [p[0], p[1], p[2] + CELL * 0.4],
      cameraRot: AHEAD,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: CELL * 0.4 }],
      projectionMatrix: LENS,
    });
  }
  expect(grid.size).toBe(points.length);
  return grid;
}

const HERE: Pose = { position: [0, 0, 0], rotation: AHEAD };
const levelAt = (c: ViewCoverage, grid: OccupancyGrid, p: Vector3) =>
  c.level(cellKey(grid.cellForPosition(p)));

describe('ViewCoverage', () => {
  // Why: the level is what the lines show; it must rise with every photo and
  // stop at 1, where the shader turns green.
  it('rises by one photo at a time and stops at enough', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    expect(levelAt(coverage, grid, p)).toBe(0);
    for (let n = 1; n <= ENOUGH_PHOTOS; n++) {
      expect(coverage.addPhoto(HERE, depth(2), grid, 1)).toBe(true);
      expect(levelAt(coverage, grid, p)).toBe(n / ENOUGH_PHOTOS);
    }
    // Nothing to draw anew once it is finished.
    expect(coverage.addPhoto(HERE, depth(2), grid, 1)).toBe(false);
    expect(levelAt(coverage, grid, p)).toBe(1);
  });

  // Why: at z = 2 the picture runs from -2 to 2 and its outer 5 % begin at
  // 1.8. A swapped or flipped axis passes a centre-only test.
  it.each([
    ['inside, right', [1.7, 0, -2], true],
    ['just inside, right', [1.78, 0, -2], true],
    ['just at the edge, right', [1.83, 0, -2], false],
    ['at the edge, right', [1.9, 0, -2], false],
    ['at the edge, left', [-1.9, 0, -2], false],
    ['at the edge, top', [0, 1.9, -2], false],
    ['at the edge, bottom', [0, -1.9, -2], false],
    ['outside', [2.5, 0, -2], false],
    ['behind the camera', [0, 0, 2], false],
    ['near enough', [0, 0, -4.9], true],
    ['too far', [0, 0, -5.2], false],
  ] as const)('%s', (_name, at, seen) => {
    const p: Vector3 = [...at];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    expect(coverage.addPhoto(HERE, depth(0), grid, 1)).toBe(seen);
    expect(levelAt(coverage, grid, p) > 0).toBe(seen);
  });

  // Why: depth is a few per cent off, so a surface must not hide itself, but
  // anything clearly in front must.
  it.each([
    ['nothing in front', 2, true],
    ['its own depth, a little short', 1.85, true],
    ['something in front', 1.7, false],
    ['no reading', 0, true],
    ['a broken reading', NaN, true],
  ])('depth: %s', (_name, reading, seen) => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    expect(new ViewCoverage().addPhoto(HERE, depth(reading), grid, 1)).toBe(
      seen
    );
  });

  // Why: the reading must be the one at the cell's own place. Rows and
  // columns swapped, or up and down, would hide the wrong half of a scan.
  it('takes the reading at the place of the cell', () => {
    const topRight: Vector3 = [1, 1.2, -2];
    const bottomRight: Vector3 = [1, -1.2, -2];
    const topLeft: Vector3 = [-1, 1.2, -2];
    const grid = gridOf(topRight, bottomRight, topLeft);
    const coverage = new ViewCoverage();
    const post = depth((x, y) => (x > 0.5 && y < 0.5 ? 1 : 2));
    coverage.addPhoto(HERE, post, grid, 1);
    expect(levelAt(coverage, grid, topRight)).toBe(0);
    expect(levelAt(coverage, grid, bottomRight)).toBeGreaterThan(0);
    expect(levelAt(coverage, grid, topLeft)).toBeGreaterThan(0);
  });

  // Why: photo and depth are taken at different moments of a walk. The depth
  // must be asked from where it was measured.
  it('asks the depth from the depth camera, not from the photo', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    // Taken a metre behind the photo: the cell is 3 m from it.
    const back: Pose = { position: [0, 0, 1], rotation: AHEAD };
    expect(new ViewCoverage().addPhoto(HERE, depth(3, back), grid, 1)).toBe(
      true
    );
    expect(new ViewCoverage().addPhoto(HERE, depth(2, back), grid, 1)).toBe(
      false
    );
  });

  // Why: the noise floor of the mesh is the caller's; a cell that is not
  // drawn must not be counted on the quiet.
  it('counts only cells above the noise floor', () => {
    const grid = gridOf([0, 0, -2]);
    expect(new ViewCoverage().addPhoto(HERE, depth(2), grid, 2)).toBe(false);
  });

  // Why: a sample from before the lens was recorded, or a pose from a
  // tracking glitch, must cost this photo and nothing else.
  it('counts nothing for a photo or a depth sample it cannot use', () => {
    const grid = gridOf([0, 0, -2]);
    const coverage = new ViewCoverage();
    const { projectionMatrix: _lens, ...noLens } = depth(2);
    expect(coverage.addPhoto(HERE, noLens, grid, 1)).toBe(false);
    expect(coverage.addPhoto(HERE, { ...depth(2), points: [] }, grid, 1)).toBe(
      false
    );
    expect(
      coverage.addPhoto(
        { position: [NaN, 0, 0], rotation: AHEAD },
        depth(2),
        grid,
        1
      )
    ).toBe(false);
    expect(coverage.size).toBe(0);
  });

  // Why: thin things flicker in the grid. A spot that goes and comes back
  // would otherwise never get finished.
  it('keeps the count of a cell that is carved away and comes back', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    coverage.addPhoto(HERE, depth(2), grid, 1);
    const level = levelAt(coverage, grid, p);
    grid.clear();
    expect(coverage.addPhoto(HERE, depth(4), grid, 1)).toBe(false);
    expect(levelAt(coverage, gridOf(p), p)).toBe(level);
  });

  // Why: after a jump the same wall is measured at another place. Its spots
  // must be finished there, and the place left behind must not stay green.
  it('moves the counts with the surface when the tracking jumps', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage({ enough: 1 });
    coverage.addPhoto(HERE, depth(2), grid, 1);
    // A quarter turn to the left about the origin, then 1 m up.
    const h = Math.SQRT1_2;
    coverage.move({ position: [0, 1, 0], rotation: [0, h, 0, h] }, grid);
    expect(levelAt(coverage, grid, [-2, 1, 0])).toBe(1);
    expect(levelAt(coverage, grid, p)).toBe(0);
    expect(coverage.size).toBe(1);
  });

  // Why: the grid snaps each point to a cell. Moving the cell's centre instead
  // of what was measured would put the count beside the wall.
  it('moves the measured point, not the centre of its cell', () => {
    const p: Vector3 = [0.04, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage({ enough: 1 });
    coverage.addPhoto(HERE, depth(2), grid, 1);
    coverage.move({ position: [0.03, 0, 0], rotation: AHEAD }, grid);
    expect(levelAt(coverage, grid, [0.1, 0, -2])).toBe(1);
  });

  // Why: two spots can land in one cell, in any order. The better known one
  // counts, or a finished wall would lose its green at a jump.
  it.each([
    [0.2, 0],
    [0, 0.2],
  ])('keeps the larger count when cells merge (%s first)', (first, second) => {
    const grid = gridOf([first, 0, -2], [second, 0, -2]);
    const coverage = new ViewCoverage({ enough: 4 });
    // The picture of the second photo begins right of the cell at 0.
    const aside: Pose = { position: [1.9, 0, 0], rotation: AHEAD };
    coverage.addPhoto(HERE, depth(2), grid, 1);
    coverage.addPhoto(aside, depth(2, aside), grid, 1);
    expect(levelAt(coverage, grid, [0, 0, -2])).toBe(0.25);
    expect(levelAt(coverage, grid, [0.2, 0, -2])).toBe(0.5);
    const merged = {
      getOccupiedCellsWithinFlat: () => new Int32Array(),
      getCellPoint: () => null,
      getCellCenter: () => [0, 0, 0] as Vector3,
      cellForPosition: () => [0, 0, 0] as Vector3,
    };
    coverage.move(HERE, merged);
    expect(coverage.size).toBe(1);
    expect(coverage.level(cellKey([0, 0, 0]))).toBe(0.5);
  });

  // Why: a cell the grid has dropped is drawn nowhere. It must not push out a
  // spot that is still on the wall.
  it('forgets first what is no longer in the grid', () => {
    const near: Vector3 = [0, 0, -1];
    const far: Vector3[] = [0, 0.2, 0.4].map((x) => [x, 0, -3]);
    const coverage = new ViewCoverage({ maxCells: 3 });
    coverage.addPhoto(HERE, depth(1), gridOf(near), 1);
    const grid = gridOf(...far);
    coverage.addPhoto(HERE, depth(3), grid, 1);
    expect(coverage.size).toBe(2);
    expect(coverage.level(cellKey(grid.cellForPosition(near)))).toBe(0);
  });

  // Why: a walk round a house must not fill the phone. What is far away goes
  // first; what the person stands in front of never does.
  it('forgets the farthest cells above its limit', () => {
    const near: Vector3[] = [0, 1, 2].map((i) => [i * 0.2, 0, -1]);
    const farOff: Vector3[] = [0, 1, 2].map((i) => [i * 0.2, 0, -21]);
    const grid = gridOf(...near, ...farOff);
    const coverage = new ViewCoverage({ maxCells: 4 });
    const there: Pose = { position: [0, 0, -20], rotation: AHEAD };
    coverage.addPhoto(there, depth(1, there), grid, 1);
    expect(coverage.size).toBe(3);
    coverage.addPhoto(HERE, depth(1), grid, 1);
    expect(coverage.size).toBeLessThanOrEqual(4);
    for (const p of near) {
      expect(levelAt(coverage, grid, p)).toBeGreaterThan(0);
    }
  });

  // Why: a new recording starts in a new frame, where old counts are lies.
  it('starts again from nothing after clear', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    coverage.addPhoto(HERE, depth(2), grid, 1);
    coverage.clear();
    expect(levelAt(coverage, grid, p)).toBe(0);
  });

  // Why: "enough: 0" would divide by zero and paint everything finished.
  it.each([0, -1, 1.5, NaN])('refuses %s as a limit', (bad) => {
    expect(() => new ViewCoverage({ enough: bad })).toThrow(RangeError);
    expect(() => new ViewCoverage({ maxCells: bad })).toThrow(RangeError);
  });
});
