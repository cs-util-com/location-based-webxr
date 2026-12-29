// Lengths and areas of measured points: [x, y, z] in metres, y up.
import { SETTINGS } from './settings.js';
import {
  angleDeg,
  cross,
  distance,
  dot,
  mean,
  plus,
  smallestAxis,
  sub,
  unit,
} from './vec.js';

export const lengthOf = distance;
export const levelDistance = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]);
/** Positive when `b` is higher than `a`. */
export const heightDifference = (a, b) => b[1] - a[1];
/** Neighbouring points; a closed outline also joins its last and first. */
export const pairsOf = (points, isClosed = false) =>
  points
    .map((p, i) => [p, points[(i + 1) % points.length]])
    .slice(0, isClosed && points.length > 2 ? undefined : -1);
export const totalLength = (points, isClosed = false) =>
  pairsOf(points, isClosed).reduce((sum, [a, b]) => sum + distance(a, b), 0);
/** The middle of a length or an outline, for its label. */
export const middleOf = mean;
/** The error of a length from the errors of its two points. */
export const lengthError = (errorA, errorB) => Math.hypot(errorA, errorB);

/**
 * The plane that fits the points best, or null when they lie on one line.
 * `flatten(p)` gives a point's two coordinates in it.
 */
export function planeOf(points) {
  if (points.length < 3) return null;
  const centre = mean(points);
  const spread = [0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const [x, y, z] = sub(p, centre);
    [x * x, x * y, x * z, y * y, y * z, z * z].forEach((v, i) => {
      spread[i] += v;
    });
  }
  const normal = smallestAxis(spread);
  if (!normal) return null;
  const helper = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(helper, normal));
  const v = cross(normal, u);
  const flatten = (p) => [dot(sub(p, centre), u), dot(sub(p, centre), v)];
  return { centre, normal, flatten };
}

/**
 * The area inside of an outline. An outline that is not flat has no single
 * area, so both named ones are given with how far it is from flat.
 *
 * @returns null for fewer than 3 points or points on one line, otherwise
 *   `{ levelM2, planeM2, tiltDeg, deviationM, isBent, crosses, headline }`.
 *   `headline` names the size to show first: 'level' or 'plane'. The sizes of
 *   an outline that crosses itself mean nothing.
 */
export function areaOf(points, settings = SETTINGS) {
  const plane = planeOf(points);
  if (!plane) return null;
  // The vector area: its part along a direction is the area seen from there.
  const around = pairsOf(points, true).reduce(
    (sum, [a, b]) =>
      plus(sum, cross(sub(a, plane.centre), sub(b, plane.centre)), 0.5),
    [0, 0, 0]
  );
  const tilt = angleDeg(plane.normal, [0, 1, 0]);
  const tiltDeg = Math.min(tilt, 180 - tilt);
  const deviationM = Math.max(
    ...points.map((p) => Math.abs(dot(sub(p, plane.centre), plane.normal)))
  );
  const widest = Math.max(
    ...points.flatMap((a) => points.map((b) => distance(a, b)))
  );
  return {
    levelM2: Math.abs(around[1]),
    planeM2: Math.abs(dot(around, plane.normal)),
    tiltDeg,
    deviationM,
    isBent: deviationM > Math.max(settings.bentM, settings.bentPart * widest),
    crosses: crossesItself(points),
    headline: tiltDeg <= settings.levelTiltDeg ? 'level' : 'plane',
  };
}

/** Whether two sides of the closed outline cross, seen straight onto it. */
export function crossesItself(points) {
  const plane = points.length > 3 ? planeOf(points) : null;
  if (!plane) return false;
  const sides = pairsOf(points.map(plane.flatten), true);
  return sides.some((side, i) =>
    sides.some((other, k) => k > i && doCross(side, other))
  );
}

// Sides that only touch, such as two neighbours, do not cross.
function doCross([a, b], [c, d]) {
  const turn = (p, q, r) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const areApart = (x, y) =>
    Math.min(Math.abs(x), Math.abs(y)) > 1e-9 && x > 0 !== y > 0;
  return (
    areApart(turn(a, b, c), turn(a, b, d)) &&
    areApart(turn(c, d, a), turn(c, d, b))
  );
}

/** "3.42 m" in whole centimetres, from 10 m on "12.3 m". */
export function formatLength(metres, { isSigned = false } = {}) {
  if (!Number.isFinite(metres)) return '-';
  const cm = Math.round(Math.abs(metres) * 100);
  const text = cm < 1000 ? (cm / 100).toFixed(2) : Math.abs(metres).toFixed(1);
  const sign = metres < 0 ? '-' : isSigned ? '+' : '';
  return `${cm === 0 ? '' : sign}${text} m`;
}

/** "±4 cm", rounded up so that it never promises too much. */
export const formatError = (metres) =>
  Number.isFinite(metres) ? `±${Math.ceil(metres * 100)} cm` : '-';

export const formatArea = (m2) =>
  Number.isFinite(m2) ? `${m2.toFixed(2)} m²` : '-';
