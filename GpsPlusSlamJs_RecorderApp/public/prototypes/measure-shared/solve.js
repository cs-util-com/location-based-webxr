// The point where several rays meet, and how far it can be trusted.
//
// A ray is `{ origin: [x, y, z], direction: [x, y, z] }`; other fields are
// ignored. Three signals are judged together, because each alone is fooled:
// rays from nearly one spot always agree and still miss in depth, and a small
// expected error says nothing about a ray that was aimed at something else.
import { SETTINGS } from './settings.js';
import {
  angleDeg,
  distance,
  dot,
  eigenRange,
  plus,
  solveSymmetric,
  sub,
  toDeg,
  toRad,
  unit,
} from './vec.js';

const ROUNDS = 5;
/** Another suspect must fit this much worse before one ray gets the blame. */
const CLEARLY_WORSE = 4;

/**
 * @returns `{ state, reason, point, angleDeg, errorM, distanceM, residualDeg,
 *   residualsDeg, badRay, used, canAccept, isComplete }`, see NOTES.md.
 */
export function solve(rays, settings = SETTINGS) {
  if (rays.length < 2) {
    return refused(rays.length ? 'one-ray' : 'no-rays', rays.length);
  }
  const lines = rays.map((ray) => ({
    origin: ray.origin,
    direction: unit(ray.direction),
  }));
  const all = fit(lines, settings);
  if (all.problem === 'same-view' || all.agrees || lines.length < 4) {
    return judge(all, lines, null, settings);
  }
  const bad = clearlyBadRay(lines, settings);
  return bad
    ? judge(bad.rest, lines, bad.index, settings)
    : judge(all, lines, null, settings);
}

function refused(reason, used, angle = 0) {
  return {
    state: 'none',
    reason,
    point: null,
    angleDeg: angle,
    errorM: null,
    distanceM: null,
    residualDeg: null,
    residualsDeg: [],
    badRay: null,
    used,
    canAccept: false,
    isComplete: false,
  };
}

function judge(found, lines, badRay, settings) {
  const used = lines.length - (badRay === null ? 0 : 1);
  if (found.problem) return refused(found.problem, used, found.angleDeg);
  const { state, reason } = verdict(found, used, settings);
  return {
    state,
    reason,
    point: found.point,
    angleDeg: found.angleDeg,
    errorM: found.errorM,
    distanceM: found.distanceM,
    residualDeg: found.residualDeg,
    residualsDeg: lines.map((line) => miss(line, found.point, settings).deg),
    badRay,
    used,
    canAccept: state !== 'conflict' && used >= settings.accept,
    isComplete: state === 'good' && used >= settings.finish,
  };
}

function verdict(found, used, settings) {
  if (used < 3) return { state: 'weak', reason: 'few-rays' };
  if (!found.agrees) return { state: 'conflict', reason: 'views-disagree' };
  const most = Math.max(
    settings.goodErrorM,
    settings.goodErrorPart * found.distanceM
  );
  if (found.errorM <= most) return { state: 'good', reason: 'ok' };
  return {
    state: 'weak',
    reason:
      found.angleDeg < settings.wideAngleDeg ? 'small-angle' : 'large-error',
  };
}

/** How far one ray passes the point: in degrees, and against its limit. */
function miss(line, point, settings) {
  const to = sub(point, line.origin);
  const deg = angleDeg(line.direction, to);
  // From close by, a small error of the phone's position is a large angle.
  const normal = Math.hypot(
    settings.sigmaAngDeg,
    toDeg(settings.sigmaPosM / distance(point, line.origin))
  );
  return { deg, part: deg / Math.max(settings.residualWarnDeg, 3 * normal) };
}

/** Weighted least squares: the point with the smallest distances to all lines. */
function fit(lines, settings) {
  const angle = largestAngle(lines);
  if (angle < settings.refuseAngleDeg) {
    return { problem: 'same-view', angleDeg: angle };
  }
  let weights = lines.map(() => 1);
  let point;
  let matrix;
  for (let round = 0; round < ROUNDS; round++) {
    matrix = [0, 0, 0, 0, 0, 0];
    let right = [0, 0, 0];
    lines.forEach(({ origin, direction }, i) => {
      const [x, y, z] = direction;
      const across = [1 - x * x, -x * y, -x * z, 1 - y * y, -y * z, 1 - z * z];
      matrix = matrix.map((v, n) => v + weights[i] * across[n]);
      const offset = plus(origin, direction, -dot(origin, direction));
      right = plus(right, offset, weights[i]);
    });
    const { min, max } = eigenRange(matrix);
    if (!(min > 1e-6 * max)) return { problem: 'degenerate', angleDeg: angle };
    point = solveSymmetric(matrix, right);
    weights = lines.map(({ origin }) => {
      const aim = toRad(settings.sigmaAngDeg) * distance(point, origin);
      return 1 / (settings.sigmaPosM ** 2 + aim ** 2);
    });
  }
  for (const { origin, direction } of lines) {
    if (dot(sub(point, origin), direction) <= settings.minAheadM) {
      return { problem: 'behind-camera', angleDeg: angle };
    }
    if (distance(point, origin) > settings.maxDistanceM) {
      return { problem: 'too-far', angleDeg: angle };
    }
  }
  const misses = lines.map((line) => miss(line, point, settings));
  const farAll = lines.reduce((sum, l) => sum + distance(point, l.origin), 0);
  return {
    problem: null,
    point,
    angleDeg: angle,
    residualDeg: Math.max(...misses.map((m) => m.deg)),
    agrees: misses.every((m) => m.part <= 1),
    misfit: misses.reduce((sum, m) => sum + m.part ** 2, 0),
    // The inverse of the matrix is the covariance of the point.
    errorM: 2 / Math.sqrt(eigenRange(matrix).min),
    distanceM: farAll / lines.length,
  };
}

function largestAngle(lines) {
  let largest = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let k = i + 1; k < lines.length; k++) {
      const angle = angleDeg(lines[i].direction, lines[k].direction);
      largest = Math.max(largest, Math.min(angle, 180 - angle));
    }
  }
  return largest;
}

/**
 * The one ray without which all others agree. Needs four rays: any two of
 * three can meet well enough to blame the third.
 */
function clearlyBadRay(lines, settings) {
  const suspects = [];
  lines.forEach((line, index) => {
    const others = lines.filter((_, i) => i !== index);
    const rest = fit(others, settings);
    if (rest.problem || !rest.agrees) return;
    if (miss(line, rest.point, settings).part > 1) {
      suspects.push({ index, rest });
    }
  });
  suspects.sort((a, b) => a.rest.misfit - b.rest.misfit);
  const [first, second] = suspects;
  if (!first) return null;
  const isClear =
    !second || second.rest.misfit > CLEARLY_WORSE * first.rest.misfit;
  return isClear ? first : null;
}
