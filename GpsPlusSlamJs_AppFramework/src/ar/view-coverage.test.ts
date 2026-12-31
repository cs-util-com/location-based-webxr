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
import { composeRigid } from './ar-space-correction';
import {
  ENOUGH_PHOTOS,
  ENOUGH_SPREAD_DEG,
  ViewCoverage,
} from './view-coverage';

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

/** 2 m from `p`, looking at it, `degrees` round it to the right. */
function from(p: Vector3, degrees: number): Pose {
  const a = (degrees * Math.PI) / 180;
  return {
    position: [p[0] + 2 * Math.sin(a), p[1], p[2] + 2 * Math.cos(a)],
    rotation: [0, Math.sin(a / 2), 0, Math.cos(a / 2)],
  };
}
/** One photo of `p` from each of these sides. */
function photos(
  coverage: ViewCoverage,
  grid: OccupancyGrid,
  p: Vector3,
  sides: readonly number[]
): void {
  for (const side of sides) {
    const pose = from(p, side);
    coverage.addPhoto(pose, depth(2, pose), grid, 1);
  }
}

describe('ViewCoverage', () => {
  // Why: the level is what the lines show; with views from both sides it must
  // rise with every photo and stop at 1, where the shader turns green.
  it('rises by one photo at a time and stops at enough', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    expect(levelAt(coverage, grid, p)).toBe(0);
    // One direction has no spread yet, and nothing is drawn anew for it.
    const first = from(p, -40);
    expect(coverage.addPhoto(first, depth(2, first), grid, 1)).toBe(false);
    expect(coverage.size).toBe(1);
    expect(levelAt(coverage, grid, p)).toBe(0);
    for (let n = 2; n <= ENOUGH_PHOTOS; n++) {
      const pose = from(p, n % 2 === 0 ? 40 : -40);
      expect(coverage.addPhoto(pose, depth(2, pose), grid, 1)).toBe(true);
      expect(levelAt(coverage, grid, p)).toBe(n / ENOUGH_PHOTOS);
    }
    // Nothing to draw anew once it is finished.
    expect(coverage.addPhoto(HERE, depth(2), grid, 1)).toBe(false);
    expect(levelAt(coverage, grid, p)).toBe(1);
  });

  // Why: a splat needs views from several sides. A person who stands still
  // takes 4 photos a second, and must not be told that this is enough. The
  // hand is never still: a few centimetres and degrees must not do it either.
  it('never turns green for a person who stands still', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    for (let n = 0; n < 1000; n++) {
      const a = Math.sin(n * 1.7) * 0.05;
      const pose: Pose = {
        position: [Math.sin(n) * 0.05, Math.cos(n * 1.3) * 0.05, 0],
        rotation: [0, Math.sin(a), 0, Math.cos(a)],
      };
      coverage.addPhoto(pose, depth(2, pose), grid, 1);
      expect(levelAt(coverage, grid, p)).toBeLessThan(0.15);
    }
  });

  // Why: whoever has stood at a spot for half a minute and then walks to its
  // other side has seen it well. If the many photos from the first side
  // weighed as much as each new one, it would take dozens more to say so.
  it.each([40, 45, 60])(
    'after 100 photos from one side needs few from %s degrees',
    (side) => {
      const p: Vector3 = [0, 0, -2];
      const grid = gridOf(p);
      const coverage = new ViewCoverage();
      photos(coverage, grid, p, new Array<number>(100).fill(0));
      expect(levelAt(coverage, grid, p)).toBeLessThan(0.01);
      let more = 0;
      while (levelAt(coverage, grid, p) < 1 && more < 200) {
        photos(coverage, grid, p, [side]);
        more++;
      }
      expect(more).toBeLessThanOrEqual(ENOUGH_PHOTOS);
    }
  );

  // Why: what is close is a part of the spread asked for. As a fixed angle it
  // would leave out the very photos that a smaller spread is made of.
  it.each([5, 10, 40, 80])(
    'after 100 photos from one side can reach a spread of %s degrees',
    (enoughDeg) => {
      const p: Vector3 = [0, 0, -2];
      const grid = gridOf(p);
      const coverage = new ViewCoverage({ enoughDeg });
      photos(coverage, grid, p, new Array<number>(100).fill(0));
      const side = enoughDeg * 2.05;
      photos(coverage, grid, p, new Array<number>(ENOUGH_PHOTOS).fill(side));
      expect(levelAt(coverage, grid, p)).toBe(1);
    }
  );

  it('turns green for a person who walks round', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    photos(coverage, grid, p, [0, 10, 20, 30]);
    expect(levelAt(coverage, grid, p)).toBeLessThan(1);
    photos(coverage, grid, p, [40, 50, 60, 70]);
    expect(levelAt(coverage, grid, p)).toBe(1);
  });

  // Why: the rule in numbers. Half of the views from each of two sides have
  // a spread of half the angle between them.
  it.each([
    [ENOUGH_SPREAD_DEG / 4, 0.25],
    [ENOUGH_SPREAD_DEG / 2, 0.5],
    [ENOUGH_SPREAD_DEG * 1.01, 1],
  ])('%s degrees to each side make a level of %s', (side, level) => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    photos(coverage, grid, p, [-side, side, -side, side]);
    expect(levelAt(coverage, grid, p)).toBeCloseTo(level / 2, 6);
    photos(coverage, grid, p, [-side, side, -side, side]);
    expect(levelAt(coverage, grid, p)).toBeCloseTo(level, 6);
  });

  // Why: more photos from one side bring the mean direction back to it. What
  // was shown as finished must not turn pale because somebody stays there.
  it('keeps a finished spot finished', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage({ enough: 2 });
    photos(coverage, grid, p, [-25, 25]);
    expect(levelAt(coverage, grid, p)).toBe(1);
    photos(coverage, grid, p, new Array<number>(50).fill(25));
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
    coverage.addPhoto(HERE, depth(0), grid, 1);
    expect(coverage.size).toBe(seen ? 1 : 0);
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
    const coverage = new ViewCoverage();
    coverage.addPhoto(HERE, depth(reading), grid, 1);
    expect(coverage.size).toBe(seen ? 1 : 0);
  });

  // Why: the reading must be the one at the cell's own place. Rows and
  // columns swapped, or up and down, would hide the wrong half of a scan.
  it('takes the reading at the place of the cell', () => {
    const topRight: Vector3 = [1, 1.2, -2];
    const bottomRight: Vector3 = [1, -1.2, -2];
    const topLeft: Vector3 = [-1, 1.2, -2];
    const grid = gridOf(topRight, bottomRight, topLeft);
    const coverage = new ViewCoverage();
    const post = (x: number, y: number) => (x > 0.5 && y < 0.5 ? 1 : 2);
    coverage.addPhoto(HERE, depth(post), grid, 1);
    const aside: Pose = { position: [0.1, 0, 0], rotation: AHEAD };
    coverage.addPhoto(aside, depth(post), grid, 1);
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
    const coverage = new ViewCoverage();
    coverage.addPhoto(HERE, depth(2, back), grid, 1);
    expect(coverage.size).toBe(0);
    coverage.addPhoto(HERE, depth(3, back), grid, 1);
    expect(coverage.size).toBe(1);
  });

  // Why: the noise floor of the mesh is the caller's; a cell that is not
  // drawn must not be counted on the quiet.
  it('counts only cells above the noise floor', () => {
    const coverage = new ViewCoverage();
    coverage.addPhoto(HERE, depth(2), gridOf([0, 0, -2]), 2);
    expect(coverage.size).toBe(0);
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
    photos(coverage, grid, p, [-25, 25]);
    const level = levelAt(coverage, grid, p);
    expect(level).toBeGreaterThan(0);
    grid.clear();
    expect(coverage.addPhoto(HERE, depth(4), grid, 1)).toBe(false);
    expect(levelAt(coverage, gridOf(p), p)).toBe(level);
  });

  // Why: after a jump the same wall is measured at another place. Its spots
  // must be finished there, and the place left behind must not stay green.
  it('moves the counts with the surface when the tracking jumps', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage({ enough: 2 });
    photos(coverage, grid, p, [-25, 25]);
    // A quarter turn to the left about the origin, then 1 m up.
    const h = Math.SQRT1_2;
    coverage.move({ position: [0, 1, 0], rotation: [0, h, 0, h] }, grid);
    expect(levelAt(coverage, grid, [-2, 1, 0])).toBe(1);
    expect(levelAt(coverage, grid, p)).toBe(0);
    expect(coverage.size).toBe(1);
  });

  // Why: a photo taken after the jump gives its direction in the new frame.
  // Added to directions of the old one, a turn of the frame would look like a
  // walk round the spot, and a person who stood still would see green.
  it('turns the directions with the surface when the tracking jumps', () => {
    const p: Vector3 = [0, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage();
    const still = new Array<number>(ENOUGH_PHOTOS).fill(0);
    photos(coverage, grid, p, still);
    const h = Math.SQRT1_2;
    const jump: Pose = { position: [0, 1, 0], rotation: [0, h, 0, h] };
    coverage.move(jump, grid);
    const now: Vector3 = [-2, 1, 0];
    const after = gridOf(now);
    const samePlace = composeRigid(jump, from(p, 0));
    for (const _ of still) {
      coverage.addPhoto(samePlace, depth(2, samePlace), after, 1);
    }
    expect(coverage.size).toBe(1);
    expect(levelAt(coverage, after, now)).toBeLessThan(0.01);
    // From another side, seen from the new frame, it gets finished.
    const other = composeRigid(jump, from(p, 60));
    for (const _ of still) {
      coverage.addPhoto(other, depth(2, other), after, 1);
    }
    expect(levelAt(coverage, after, now)).toBe(1);
  });

  // Why: the grid snaps each point to a cell. Moving the cell's centre instead
  // of what was measured would put the count beside the wall.
  it('moves the measured point, not the centre of its cell', () => {
    const p: Vector3 = [0.04, 0, -2];
    const grid = gridOf(p);
    const coverage = new ViewCoverage({ enough: 2 });
    photos(coverage, grid, p, [-25, 25]);
    coverage.move({ position: [0.03, 0, 0], rotation: AHEAD }, grid);
    expect(levelAt(coverage, grid, [0.1, 0, -2])).toBe(1);
  });

  // Why: two spots can land in one cell, in any order. What is known of both
  // counts: seen from the left there and from the right here is seen from both.
  it('adds up photos and directions when cells merge', () => {
    const left: Vector3 = [0, 0, -2];
    const right: Vector3 = [0.2, 0, -2];
    const coverage = new ViewCoverage();
    photos(coverage, gridOf(left), left, [-25, -25, -25, -25]);
    photos(coverage, gridOf(right), right, [25, 25, 25, 25]);
    const grid = gridOf(left, right);
    expect(levelAt(coverage, grid, left)).toBeLessThan(1e-6);
    expect(levelAt(coverage, grid, right)).toBeLessThan(1e-6);
    coverage.move(HERE, {
      getOccupiedCellsWithinFlat: () => new Int32Array(),
      getCellPoint: () => null,
      getCellCenter: () => [0, 0, 0] as Vector3,
      cellForPosition: () => [0, 0, 0] as Vector3,
    });
    expect(coverage.size).toBe(1);
    expect(coverage.level(cellKey([0, 0, 0]))).toBe(1);
  });

  // Why: a cell the grid has dropped is drawn nowhere. It must not push out a
  // spot that is still on the wall.
  it('forgets first what is no longer in the grid', () => {
    const near: Vector3 = [0, 0, -1];
    const far: Vector3[] = [0, 0.2, 0.4].map((x) => [x, 0, -3]);
    const coverage = new ViewCoverage({ maxCells: 3 });
    photos(coverage, gridOf(near), near, [-25, 25]);
    const grid = gridOf(...far);
    expect(levelAt(coverage, grid, near)).toBeGreaterThan(0);
    coverage.addPhoto(HERE, depth(3), grid, 1);
    expect(coverage.size).toBe(2);
    expect(levelAt(coverage, grid, near)).toBe(0);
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
    for (const x of [0, 0.5]) {
      const pose: Pose = { position: [x, 0, 0], rotation: AHEAD };
      coverage.addPhoto(pose, depth(1, pose), grid, 1);
    }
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
    photos(coverage, grid, p, [-25, 25]);
    expect(levelAt(coverage, grid, p)).toBeGreaterThan(0);
    coverage.clear();
    expect(levelAt(coverage, grid, p)).toBe(0);
    expect(coverage.size).toBe(0);
  });

  // Why: "enough: 0" would divide by zero and paint everything finished.
  it.each([0, -1, 1.5, NaN])('refuses %s as a limit', (bad) => {
    expect(() => new ViewCoverage({ enough: bad })).toThrow(RangeError);
    expect(() => new ViewCoverage({ maxCells: bad })).toThrow(RangeError);
  });

  // Why: the angle of a mean direction ends at 90 degrees, and nothing would
  // ever get finished above it.
  it.each([0, -1, 91, NaN])('refuses %s degrees as enough', (bad) => {
    expect(() => new ViewCoverage({ enoughDeg: bad })).toThrow(RangeError);
  });
});
