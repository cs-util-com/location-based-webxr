/**
 * How well the photos of a scan saw each cell of its surface: how many, and
 * from how far apart.
 *
 * A photo counts for a cell when it could really use it: the cell lies in the
 * picture and near enough, and the depth shows nothing in front of it. Kept
 * are the number and the sum of the directions to the cameras. They say
 * something about one spot, never that a scan as a whole is finished.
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

/**
 * So many degrees of spread are enough: a splat needs a spot from several
 * sides, and many photos from one place are one side. The spread is the angle
 * whose cosine is the length of the mean direction from the cell to the
 * cameras: 0 from one place, half the angle between two. A starting value too.
 */
export const ENOUGH_SPREAD_DEG = 20;

/**
 * Once a cell has enough photos, one within this share of the spread asked for
 * from the mean direction adds nothing: a hundred photos from one side would
 * outweigh the few from another. A share and not an angle, because it must
 * stay below the spread itself, which else could never be reached.
 */
const CLOSE_SHARE = 0.5;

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
  /** Degrees of spread after which a cell is complete, above 0 and at most
   *  90. Default {@link ENOUGH_SPREAD_DEG}. */
  readonly enoughDeg?: number;
  /** The most cells remembered. Default 100 000. */
  readonly maxCells?: number;
}

/** What the photos so far know of one cell. */
interface Seen {
  /** Photos. */
  n: number;
  /** Sum of the unit directions from the cell to the cameras. */
  x: number;
  y: number;
  z: number;
  /** What follows from these, 0 to 1. Kept, because it is read far more often
   *  than it changes. */
  level: number;
}

export class ViewCoverage {
  private readonly enough: number;
  private readonly enoughDeg: number;
  /** Cosine of the angle within which a photo is one more of the same side. */
  private readonly closeCos: number;
  private readonly maxCells: number;
  /** By packed cell key; only cells that a photo saw. */
  private seen = new Map<number, Seen>();

  /** @throws RangeError when a number of photos or cells is not a positive
   *  integer, or the degrees are not above 0 and at most 90. */
  constructor(options: ViewCoverageOptions = {}) {
    this.enough = positiveInteger('enough', options.enough ?? ENOUGH_PHOTOS);
    this.enoughDeg = options.enoughDeg ?? ENOUGH_SPREAD_DEG;
    if (!(this.enoughDeg > 0 && this.enoughDeg <= 90)) {
      throw new RangeError(
        `enoughDeg must be above 0 and at most 90, got ${this.enoughDeg}`
      );
    }
    this.closeCos = Math.cos((this.enoughDeg * CLOSE_SHARE * Math.PI) / 180);
    this.maxCells = positiveInteger('maxCells', options.maxCells ?? MAX_CELLS);
  }

  /** Cells that at least one photo saw. */
  get size(): number {
    return this.seen.size;
  }

  /** How far a cell is, by its packed key: 0 unseen or seen from one place
   *  only, 1 enough photos from far enough apart. */
  level(key: number): number {
    return this.seen.get(key)?.level ?? 0;
  }

  /**
   * Count one photo for the cells of `grid` it sees. `photo` and `depth` are
   * raw WebXR poses in the grid's frame; `depth` is the sample nearest to the
   * photo in time and also gives the lens, which photo and depth share.
   *
   * Counts nothing without a usable pose, lens or depth grid: a surface that
   * may be hidden is not a seen one. A complete cell counts no more: photos
   * from one side only would bring its mean direction back to that side, and
   * a finished spot would turn pale. A cell with enough photos counts no more
   * from the side it was mostly seen from.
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
      let seen = this.seen.get(key);
      if (seen?.level === 1) continue;
      const point = grid.getCellPoint(cell);
      if (!point || !sees(point)) continue;
      if (!seen) {
        seen = { n: 0, x: 0, y: 0, z: 0, level: 0 };
        this.seen.set(key, seen);
      }
      const before = seen.level;
      this.countFrom(seen, directionFrom(point, photo.position));
      changed ||= seen.level !== before;
    }
    if (this.seen.size > this.maxCells) this.forget(photo.position, grid);
    return changed;
  }

  /**
   * The tracking jumped: what was at `x` in the raw frame is at `jump * x`
   * now. What is known goes with the surface, so that a finished spot is
   * finished where it is measured again, and the directions turn with it.
   * Where two cells become one, their photos and directions add up. `grid`
   * still holds the cells from before the jump.
   */
  move(
    jump: Pose,
    grid: CoverageGrid & Pick<OccupancyGrid, 'cellForPosition'>
  ) {
    const before = this.seen;
    this.seen = new Map();
    const turn: Pose = { position: [0, 0, 0], rotation: jump.rotation };
    for (const [key, seen] of before) {
      const cell = unpackCellKey(key);
      const { position } = composeRigid(jump, {
        position: grid.getCellPoint(cell) ?? grid.getCellCenter(cell),
        rotation: [0, 0, 0, 1],
      });
      const to = cellKey(grid.cellForPosition(position));
      const [x, y, z] = composeRigid(turn, {
        position: [seen.x, seen.y, seen.z],
        rotation: [0, 0, 0, 1],
      }).position;
      const there = this.seen.get(to);
      if (there) {
        there.n += seen.n;
        there.x += x;
        there.y += y;
        there.z += z;
        there.level = this.levelOf(there);
      } else {
        // The level as it was: a turn does not change it, rounding would.
        this.seen.set(to, { n: seen.n, x, y, z, level: seen.level });
      }
    }
  }

  /** Forget everything (a new recording). */
  clear(): void {
    this.seen.clear();
  }

  /** One more photo of a cell, from the unit direction `to`. */
  private countFrom(seen: Seen, to: Vector3): void {
    if (this.isMoreOfTheSame(seen, to)) return;
    seen.n++;
    seen.x += to[0];
    seen.y += to[1];
    seen.z += to[2];
    seen.level = this.levelOf(seen);
  }

  /** Whether a cell with enough photos was mostly seen from there already:
   *  the unit direction `to` lies close to the mean of those so far. */
  private isMoreOfTheSame({ n, x, y, z }: Seen, to: Vector3): boolean {
    if (n < this.enough) return false;
    const along = x * to[0] + y * to[1] + z * to[2];
    return along >= this.closeCos * Math.sqrt(x * x + y * y + z * z);
  }

  private levelOf({ n, x, y, z }: Seen): number {
    // One direction has no spread; rounding would make it a hair more.
    if (n < 2) return 0;
    const mean = Math.min(1, Math.sqrt(x * x + y * y + z * z) / n);
    const spreadDeg = (Math.acos(mean) * 180) / Math.PI;
    // Two sides exactly far enough apart are enough, whatever rounding says.
    const wide =
      spreadDeg > this.enoughDeg - 1e-6 ? 1 : spreadDeg / this.enoughDeg;
    return Math.min(1, n / this.enough) * wide;
  }

  /** Drop the cells the grid no longer has, then the farthest ones. */
  private forget(from: Vector3, grid: CoverageGrid): void {
    const far = (cell: Vector3): number => {
      const c = grid.getCellCenter(cell);
      return Math.hypot(c[0] - from[0], c[1] - from[1], c[2] - from[2]);
    };
    const kept = [...this.seen]
      .map(([key, seen]) => ({ key, seen, cell: unpackCellKey(key) }))
      .filter(({ cell }) => grid.getCellPoint(cell) !== null)
      .map((c) => ({ ...c, far: far(c.cell) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, Math.max(1, Math.floor(this.maxCells * KEPT_SHARE)));
    this.seen = new Map(kept.map(({ key, seen }) => [key, seen]));
  }
}

function directionFrom(point: Vector3, to: Vector3): Vector3 {
  const x = to[0] - point[0];
  const y = to[1] - point[1];
  const z = to[2] - point[2];
  const away = Math.sqrt(x * x + y * y + z * z);
  return [x / away, y / away, z / away];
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
