/**
 * How many photos saw each cell of a scanned surface.
 *
 * A photo counts for a cell when it could really use it: the cell lies in the
 * picture and near enough, and the depth shows nothing in front of it. Only
 * the number is kept. It says something about one spot, never that a scan as a
 * whole is finished.
 *
 * Pure (no three.js, no store): the live view, a replay and a measurement over
 * recordings all count with this one rule.
 *
 * @see view-coverage.ts.md
 */
import { mat4 } from 'gl-matrix';
import type { Quaternion, Vector3 } from 'gps-plus-slam-js';
import type { DepthSample } from '../types/ar-types';
import { isFiniteTriple } from '../utils/finite-triple';
import { composeRigid } from './ar-space-correction';
import { cellKey, unpackCellKey } from './cell-key';
import type { OccupancyGrid } from './occupancy-grid';
import type { Pose } from './qr/qr-pose';

/**
 * So many photos of a spot are enough. A starting value, not derived from the
 * quality of a finished splat; the sidecar has what 5 and 12 would change.
 */
export const ENOUGH_PHOTOS = 8;

/** Farther away a photo shows too little of a cell to count for it, metres. */
const SEEN_WITHIN_M = 5;

/** This share of the picture at each side does not count: the lens is worst
 *  there, and a pose a little off would put the cell outside. */
const PICTURE_EDGE = 0.05;

/** A depth reading below this share of the cell's own depth hides the cell.
 *  Depth is a few per cent off, so a closer limit would hide surfaces behind
 *  themselves. */
const HIDDEN_BELOW = 0.9;

/**
 * The most cells remembered. Far more than lies within reach of one photo, so
 * only a long walk gets there; it then forgets the spots farthest away.
 */
const MAX_CELLS = 100_000;

/** What is kept of {@link MAX_CELLS} when it is exceeded, so that forgetting
 *  is rare and not a part of every photo. */
const KEPT_SHARE = 0.75;

/** The part of the occupancy grid that is read. */
export type CoverageGrid = Pick<
  OccupancyGrid,
  'getOccupiedCellsWithinFlat' | 'getCellPoint' | 'getCellCenter'
>;

export interface ViewCoverageOptions {
  /** Photos after which a cell is complete. Default {@link ENOUGH_PHOTOS}. */
  readonly enough?: number;
  /** The most cells remembered. Default 100 000. */
  readonly maxCells?: number;
}

export class ViewCoverage {
  private readonly enough: number;
  private readonly maxCells: number;
  /** Photos per packed cell key, from 1 to `enough`. */
  private counts = new Map<number, number>();

  /** @throws RangeError when an option is not a positive integer. */
  constructor(options: ViewCoverageOptions = {}) {
    this.enough = positiveInteger('enough', options.enough ?? ENOUGH_PHOTOS);
    this.maxCells = positiveInteger('maxCells', options.maxCells ?? MAX_CELLS);
  }

  /** Cells that at least one photo saw. */
  get size(): number {
    return this.counts.size;
  }

  /** How far a cell is, by its packed key: 0 unseen, 1 enough photos. */
  level(key: number): number {
    return (this.counts.get(key) ?? 0) / this.enough;
  }

  /**
   * Count one photo for the cells of `grid` it sees. `photo` and `depth` are
   * raw WebXR poses in the grid's frame; `depth` is the sample nearest to the
   * photo in time and also gives the lens, which photo and depth share.
   *
   * Counts nothing without a usable pose, lens or depth grid: a surface that
   * may be hidden is not a seen one.
   *
   * @returns whether any level changed.
   */
  addPhoto(
    photo: Pose,
    depth: DepthSample,
    grid: CoverageGrid,
    minObservations: number
  ): boolean {
    const sees = sightOf(photo, depth);
    if (!sees) return false;

    const cells = grid.getOccupiedCellsWithinFlat(
      photo.position,
      SEEN_WITHIN_M,
      minObservations
    );
    let changed = false;
    const cell: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < cells.length; i += 3) {
      cell[0] = cells[i]!;
      cell[1] = cells[i + 1]!;
      cell[2] = cells[i + 2]!;
      const key = cellKey(cell);
      const count = this.counts.get(key) ?? 0;
      if (count >= this.enough) continue;
      const point = grid.getCellPoint(cell);
      if (point && sees(point)) {
        this.counts.set(key, count + 1);
        changed = true;
      }
    }
    if (this.counts.size > this.maxCells) this.forget(photo.position, grid);
    return changed;
  }

  /**
   * The tracking jumped: what was at `x` in the raw frame is at `jump * x`
   * now. The counts go with the surface, so that a finished spot is finished
   * where it is measured again. Where two cells become one, the larger count
   * stays. `grid` still holds the cells from before the jump.
   */
  move(
    jump: Pose,
    grid: CoverageGrid & Pick<OccupancyGrid, 'cellForPosition'>
  ) {
    const before = this.counts;
    this.counts = new Map();
    for (const [key, count] of before) {
      const cell = unpackCellKey(key);
      const { position } = composeRigid(jump, {
        position: grid.getCellPoint(cell) ?? grid.getCellCenter(cell),
        rotation: [0, 0, 0, 1],
      });
      const to = cellKey(grid.cellForPosition(position));
      this.counts.set(to, Math.max(count, this.counts.get(to) ?? 0));
    }
  }

  /** Forget everything (a new recording). */
  clear(): void {
    this.counts.clear();
  }

  /** Drop the cells the grid no longer has, then the farthest ones. */
  private forget(from: Vector3, grid: CoverageGrid): void {
    const far = (cell: Vector3): number => {
      const c = grid.getCellCenter(cell);
      return Math.hypot(c[0] - from[0], c[1] - from[1], c[2] - from[2]);
    };
    const kept = [...this.counts]
      .map(([key, count]) => ({ key, count, cell: unpackCellKey(key) }))
      .filter(({ cell }) => grid.getCellPoint(cell) !== null)
      .map((c) => ({ ...c, far: far(c.cell) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, Math.max(1, Math.floor(this.maxCells * KEPT_SHARE)));
    this.counts = new Map(kept.map(({ key, count }) => [key, count]));
  }
}

function positiveInteger(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
  return value;
}

/** Whether the photo sees a point, or null without a usable pose, lens or depth. */
function sightOf(
  photo: Pose,
  depth: DepthSample
): ((point: Vector3) => boolean) | null {
  const lens = depth.projectionMatrix;
  const side = Math.sqrt(depth.points.length);
  if (lens?.length !== 16 || !Number.isInteger(side) || side < 1) return null;
  const picture = worldToClip(photo.position, photo.rotation, lens);
  const sensor = worldToClip(depth.cameraPos, depth.cameraRot, lens);
  if (!picture || !sensor) return null;
  return (point) =>
    isInPicture(picture, point) && !isHidden(sensor, depth.points, side, point);
}

/** Raw WebXR world to clip space (column-major), or null for a broken pose. */
function worldToClip(
  position: Vector3,
  rotation: Quaternion,
  projection: ArrayLike<number>
): Float64Array | null {
  if (!isFiniteTriple(position) || !rotation.every(Number.isFinite)) {
    return null;
  }
  const m = new Float64Array(16);
  mat4.fromRotationTranslation(m, rotation, position);
  if (!mat4.invert(m, m)) return null;
  mat4.multiply(m, projection as mat4, m);
  return m;
}

/** Depth along the view axis: the clip `w` of a WebXR projection. */
const depthOf = (m: Float64Array, p: Vector3): number =>
  m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;

/** Screen place from the left, 0 to 1 inside the picture. */
const screenX = (m: Float64Array, p: Vector3, z: number): number =>
  (1 + (m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!) / z) / 2;

/** Screen place from the top, 0 to 1 inside the picture. */
const screenY = (m: Float64Array, p: Vector3, z: number): number =>
  (1 - (m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!) / z) / 2;

function isInPicture(m: Float64Array, p: Vector3): boolean {
  const z = depthOf(m, p);
  if (!(z > 0)) return false;
  const x = screenX(m, p, z);
  const y = screenY(m, p, z);
  return Math.min(x, y, 1 - x, 1 - y) >= PICTURE_EDGE;
}

/**
 * Whether the nearest depth reading shows something in front of `p`. The
 * readings are the depth sampler's lattice: `side` rows of `side`, at
 * `(i + 1) / (side + 1)`. A reading without a depth shows nothing.
 */
function isHidden(
  m: Float64Array,
  points: DepthSample['points'],
  side: number,
  p: Vector3
): boolean {
  const z = depthOf(m, p);
  if (!(z > 0)) return false;
  const node = (at: number): number =>
    Math.min(side - 1, Math.max(0, Math.round(at * (side + 1)) - 1));
  const reading =
    points[node(screenY(m, p, z)) * side + node(screenX(m, p, z))]!.depthM;
  return reading > 0 && reading < z * HIDDEN_BELOW;
}
