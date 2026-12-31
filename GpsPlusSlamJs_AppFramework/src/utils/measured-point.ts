/**
 * A point measured with rays: where rays aimed at one spot from several
 * places meet, and how far that can be trusted.
 *
 * Three signals are judged together, because each alone is fooled: rays from
 * nearly one spot always agree and still miss in depth, and a small expected
 * error says nothing about a ray that was aimed at something else.
 *
 * @see measured-point.ts.md
 */
import type { Vector3 } from 'gps-plus-slam-js';
import { raysPoint } from './rays-point.js';
import { distance } from './spacing.js';
import {
  eigenRange,
  inverseOf,
  outerSum,
  squareAlong,
  type Symmetric3,
} from './symmetric3.js';
import {
  angleBetweenDeg,
  dot,
  lengthOf,
  sub,
  toDeg,
  toRad,
  unitOf,
} from './vector3.js';

export interface AimRay {
  readonly origin: Vector3;
  /** Any length but zero. */
  readonly direction: Vector3;
}

/** The limits of {@link measurePoint}. */
export interface MeasuredPointLimits {
  /** Below this largest angle between two rays there is no point at all. */
  readonly refuseAngleDeg: number;
  /** A point is good when the error of the assumed hand from its places is
   *  within the larger of these two: a length, and a part of the distance. */
  readonly goodErrorM: number;
  readonly goodErrorPart: number;
  /** Below this angle a weak point is helped most by a step to the side. */
  readonly wideAngleDeg: number;
  /** The assumed aiming error of one ray, per axis. */
  readonly sigmaAngDeg: number;
  /** The assumed error of the phone's own position, per axis. */
  readonly sigmaPosM: number;
  /** A ray that misses the point by more than this disagrees with it. */
  readonly residualWarnDeg: number;
  readonly minAheadM: number;
  readonly maxDistanceM: number;
}

/**
 * Provisional, from one simulation (level arcs, 1 cm of position noise): how
 * steadily a hand aims a phone has not been measured. The sidecar has the
 * numbers behind each value and what would change it.
 */
export const MEASURED_POINT_LIMITS: MeasuredPointLimits = Object.freeze({
  refuseAngleDeg: 10,
  goodErrorM: 0.05,
  goodErrorPart: 0.02,
  wideAngleDeg: 60,
  sigmaAngDeg: 0.3,
  sigmaPosM: 0.01,
  residualWarnDeg: 1,
  minAheadM: 0.1,
  maxDistanceM: 50,
});

/** Why there is no point. */
type NoPointReason =
  | 'no-rays'
  | 'one-ray'
  | 'same-view'
  | 'behind-camera'
  | 'too-far'
  | 'degenerate';

interface NoPoint {
  readonly state: 'none';
  readonly reason: NoPointReason;
  readonly point: null;
  readonly angleDeg: number;
  readonly badRay: null;
  readonly used: number;
}

export interface MeasuredPoint {
  /** `conflict`: the rays do not aim at one spot; do not use the point. */
  readonly state: 'good' | 'weak' | 'conflict';
  readonly reason:
    'ok' | 'few-rays' | 'small-angle' | 'large-error' | 'views-disagree';
  readonly point: Vector3;
  /** The largest angle between two rays. */
  readonly angleDeg: number;
  /** The expected error the worst way: about 95 % of points are closer.
   *  Larger when the rays miss the point by more than the assumed hand. */
  readonly errorM: number;
  /** The same for rays of the assumed hand from these places, however far
   *  these rays really miss: `good` and `weak` are judged by it. */
  readonly placesErrorM: number;
  /** The variance of the point in the frame of its rays, in square metres.
   *  Read it with {@link errorAlongM}. */
  readonly covariance: Symmetric3;
  /** How far away the point is from its rays' origins, on average. */
  readonly distanceM: number;
  /** By how much the worst used ray misses the point. */
  readonly residualDeg: number;
  /** The index of the one ray that clearly missed and is left out. */
  readonly badRay: number | null;
  /** The rays the point rests on. */
  readonly used: number;
}

export type PointQuality = NoPoint | MeasuredPoint;

/** Steps of the weighting: each ray's weight depends on its distance. */
const ROUNDS = 5;
/** Another suspect must fit this much worse before one ray gets the blame. */
const CLEARLY_WORSE = 4;
/** Any two of three rays can meet well enough to blame the third. */
const MIN_RAYS_TO_BLAME = 4;

interface Fit {
  readonly problem: null;
  readonly point: Vector3;
  readonly angleDeg: number;
  readonly residualDeg: number;
  readonly agrees: boolean;
  readonly misfit: number;
  readonly placesErrorM: number;
  readonly errorM: number;
  readonly covariance: Symmetric3;
  readonly distanceM: number;
}
interface FailedFit {
  readonly problem: NoPointReason;
  readonly angleDeg: number;
}

/**
 * Where the rays meet and how good that is. Never throws: a ray that is not
 * finite or has no direction gives `none` with the reason `degenerate`.
 */
export function measurePoint(
  rays: readonly AimRay[],
  limits: MeasuredPointLimits = MEASURED_POINT_LIMITS
): PointQuality {
  if (rays.length < 2) {
    return noPoint(rays.length === 0 ? 'no-rays' : 'one-ray', rays.length, 0);
  }
  const lines = rays.map(({ origin, direction }) => ({
    origin,
    direction: unitOf(direction),
  }));
  const all = fit(lines, limits);
  const isSettled = all.problem === null && all.agrees;
  const bad =
    isSettled || lines.length < MIN_RAYS_TO_BLAME
      ? null
      : clearlyBadRay(lines, limits);
  return bad
    ? judge(bad.rest, lines.length - 1, bad.index, limits)
    : judge(all, lines.length, null, limits);
}

/**
 * The expected error of the point in one direction, about 95 % again: large
 * along the view, small across it. Never larger than its `errorM`, and just
 * that for a direction without a length.
 *
 * @param direction in the frame of the rays, of any length
 */
export function errorAlongM(
  { covariance, errorM }: MeasuredPoint,
  direction: Vector3
): number {
  if (lengthOf(direction) === 0) return errorM;
  return 2 * Math.sqrt(squareAlong(covariance, unitOf(direction)));
}

const noPoint = (
  reason: NoPointReason,
  used: number,
  angleDeg: number
): NoPoint => ({
  state: 'none',
  reason,
  point: null,
  angleDeg,
  badRay: null,
  used,
});

function judge(
  found: Fit | FailedFit,
  used: number,
  badRay: number | null,
  limits: MeasuredPointLimits
): PointQuality {
  if (found.problem !== null) {
    return noPoint(found.problem, used, found.angleDeg);
  }
  const { point, angleDeg, errorM, placesErrorM } = found;
  const { covariance, distanceM, residualDeg } = found;
  return {
    ...verdict(found, used, limits),
    point,
    angleDeg,
    errorM,
    placesErrorM,
    covariance,
    distanceM,
    residualDeg,
    badRay,
    used,
  };
}

function verdict(
  found: Fit,
  used: number,
  limits: MeasuredPointLimits
): Pick<MeasuredPoint, 'state' | 'reason'> {
  if (used < 3) return { state: 'weak', reason: 'few-rays' };
  if (!found.agrees) return { state: 'conflict', reason: 'views-disagree' };
  // Whether the places are good, not whether these rays happened to scatter:
  // the assumed hand alone would otherwise ask for a fourth ray in one of
  // five points.
  if (found.placesErrorM <= goodErrorLimitM(found.distanceM, limits)) {
    return { state: 'good', reason: 'ok' };
  }
  return found.angleDeg < limits.wideAngleDeg
    ? { state: 'weak', reason: 'small-angle' }
    : { state: 'weak', reason: 'large-error' };
}

/** The largest error of the assumed hand for a good point this far away. */
const goodErrorLimitM = (
  distanceM: number,
  limits: MeasuredPointLimits = MEASURED_POINT_LIMITS
): number => Math.max(limits.goodErrorM, limits.goodErrorPart * distanceM);

/** How far one ray passes the point: in degrees, against its limit, and
 *  against the error every ray is assumed to have. */
function miss(
  line: AimRay,
  point: Vector3,
  limits: MeasuredPointLimits
): { deg: number; part: number; sigmas: number } {
  const to = sub(point, line.origin);
  const deg = angleBetweenDeg(line.direction, to);
  // From close by, a small error of the phone's position is a large angle.
  const normal = Math.hypot(
    limits.sigmaAngDeg,
    toDeg(limits.sigmaPosM / distance(point, line.origin))
  );
  return {
    deg,
    part: deg / Math.max(limits.residualWarnDeg, 3 * normal),
    sigmas: deg / normal,
  };
}

/** By how much more the rays scatter than assumed, never less than 1: rays
 *  that agree well may do so by chance, so they promise nothing extra. Two
 *  rays are too few to show it. */
function scatter(sigmas: readonly number[]): number {
  if (sigmas.length < 3) return 1;
  // Each ray misses in two directions, and the point itself takes up three.
  const free = 2 * sigmas.length - 3;
  const squares = sigmas.reduce((sum, s) => sum + s ** 2, 0);
  return Math.max(1, Math.sqrt(squares / free));
}

function fit(
  lines: readonly AimRay[],
  limits: MeasuredPointLimits
): Fit | FailedFit {
  const angleDeg = largestAngleDeg(lines);
  if (angleDeg < limits.refuseAngleDeg) {
    return { problem: 'same-view', angleDeg };
  }
  const met = meet(lines, limits);
  const problem =
    met === null ? 'degenerate' : placeProblem(lines, met.point, limits);
  if (met === null || problem !== null) {
    return { problem: problem ?? 'degenerate', angleDeg };
  }
  const { point } = met;
  const misses = lines.map((line) => miss(line, point, limits));
  const wider = scatter(misses.map((m) => m.sigmas));
  const farAll = lines.reduce((sum, l) => sum + distance(point, l.origin), 0);
  return {
    problem: null,
    point,
    angleDeg,
    residualDeg: Math.max(...misses.map((m) => m.deg)),
    agrees: misses.every((m) => m.part <= 1),
    misfit: misses.reduce((sum, m) => sum + m.part ** 2, 0),
    placesErrorM: met.errorM,
    errorM: wider * met.errorM,
    covariance: scaled(met.covariance, wider ** 2),
    distanceM: farAll / lines.length,
  };
}

const scaled = (
  [xx, xy, xz, yy, yz, zz]: Symmetric3,
  by: number
): Symmetric3 => [by * xx, by * xy, by * xz, by * yy, by * yz, by * zz];

/** Weighted least squares: a ray's error across its line grows with the
 *  distance, so each ray is weighted by where the last round met. */
function meet(
  lines: readonly AimRay[],
  limits: MeasuredPointLimits
): Pick<Fit, 'point' | 'errorM' | 'covariance'> | null {
  const origins = lines.map((l) => l.origin);
  const directions = lines.map((l) => l.direction);
  let weights = lines.map(() => 1);
  let point: Vector3 | null = null;
  let said: Symmetric3 | null = null;
  for (let round = 0; round < ROUNDS; round++) {
    said = across(directions, weights);
    const { min, max } = eigenRange(said);
    if (!(min > 1e-6 * max)) return null;
    point = raysPoint(origins, directions, weights);
    if (point === null) return null;
    const met = point;
    weights = origins.map((origin) => {
      const aim = toRad(limits.sigmaAngDeg) * distance(met, origin);
      return 1 / (limits.sigmaPosM ** 2 + aim ** 2);
    });
  }
  if (!point || !said) return null;
  return {
    point,
    errorM: 2 / Math.sqrt(eigenRange(said).min),
    covariance: inverseOf(said),
  };
}

/** What the rays say about the point: each only across its own line. */
function across(
  directions: readonly Vector3[],
  weights: readonly number[]
): Symmetric3 {
  const total = weights.reduce((sum, w) => sum + w, 0);
  const [xx, xy, xz, yy, yz, zz] = outerSum(directions, weights);
  return [total - xx, -xy, -xz, total - yy, -yz, total - zz];
}

/** Why nobody can have aimed at this place, or null. */
function placeProblem(
  lines: readonly AimRay[],
  point: Vector3,
  limits: MeasuredPointLimits
): NoPointReason | null {
  for (const { origin, direction } of lines) {
    if (!(dot(sub(point, origin), direction) > limits.minAheadM)) {
      return 'behind-camera';
    }
    if (distance(point, origin) > limits.maxDistanceM) return 'too-far';
  }
  return null;
}

function largestAngleDeg(lines: readonly AimRay[]): number {
  let largest = 0;
  lines.forEach((line, i) => {
    for (const other of lines.slice(i + 1)) {
      const angle = angleBetweenDeg(line.direction, other.direction);
      largest = Math.max(largest, Math.min(angle, 180 - angle));
    }
  });
  return largest;
}

/** The one ray without which all others agree. */
function clearlyBadRay(
  lines: readonly AimRay[],
  limits: MeasuredPointLimits
): { index: number; rest: Fit } | null {
  const suspects: Array<{ index: number; rest: Fit }> = [];
  lines.forEach((line, index) => {
    const rest = fit(
      lines.filter((_, i) => i !== index),
      limits
    );
    if (rest.problem !== null || !rest.agrees) return;
    if (miss(line, rest.point, limits).part > 1) suspects.push({ index, rest });
  });
  suspects.sort((a, b) => a.rest.misfit - b.rest.misfit);
  const [first, second] = suspects;
  if (!first) return null;
  const isClear =
    !second || second.rest.misfit > CLEARLY_WORSE * first.rest.misfit;
  return isClear ? first : null;
}
