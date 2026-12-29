// Two tests of how well a hand measures with this. Both work on finished
// points, given as their arrays of rays.
//
// - One mark, measured several times: the scatter.
// - Two marks a known distance apart, measured from near and from far: also a
//   crosshair that sits beside the true axis. Such an offset is the same in
//   every ray, so it leaves no scatter, but it moves a point sideways by more
//   the further away the phone stands.
import { SETTINGS } from './settings.js';
import { solve } from './solve.js';
import { cross, distance, dot, mean, sub, toDeg, unit } from './vec.js';

/** Root mean square with one less than the count, or null below two values. */
const spreadOf = (values) =>
  values.length > 1
    ? Math.sqrt(values.reduce((s, v) => s + v * v, 0) / (values.length - 1))
    : null;

/**
 * The aiming error of one ray per axis: how far the rays miss their own
 * points. The error of the phone's position is in it too, and so is a ray
 * aimed at something else: leaving out the worst ones would flatter the hand.
 */
function aimOf(raySets, settings) {
  const keepAll = { ...settings, residualWarnDeg: Infinity };
  let squares = 0;
  let freedom = 0;
  for (const rays of raySets) {
    const { point, residualsDeg } = solve(rays, keepAll);
    if (!point) continue;
    squares += residualsDeg.reduce((sum, deg) => sum + deg ** 2, 0);
    // A ray fixes two coordinates; the point itself used up three.
    freedom += 2 * rays.length - 3;
  }
  return freedom > 0 ? Math.sqrt(squares / freedom) : null;
}

/**
 * @param raySets one array of rays per time the mark was measured
 * @returns `{ times, refused, badRays, meanPoint, spreadM, farthestM, aimDeg }`
 *   with `spreadM` the root mean square distance from the mean point
 */
export function repeatOneMark(raySets, settings = SETTINGS) {
  const all = raySets.map((rays) => solve(rays, settings));
  const found = all.filter((q) => q.point);
  const meanPoint = found.length ? mean(found.map((q) => q.point)) : null;
  const away = found.map((q) => distance(q.point, meanPoint));
  return {
    times: found.length,
    refused: all.length - found.length,
    badRays: found.filter((q) => q.badRay !== null).length,
    meanPoint,
    spreadM: spreadOf(away),
    farthestM: away.length ? Math.max(...away) : null,
    aimDeg: aimOf(raySets, settings),
  };
}

/**
 * @param visits `[{ a: rays, b: rays }]`, one per time both marks were
 *   measured, always in the same order and from the same side
 * @param knownM the true distance between the marks
 * @returns `{ visits: [{ fromM, lengthM, errorM }], meanErrorM, spreadM,
 *   aimDeg, offsetRightDeg, offsetUpDeg }`. An offset says how far beside the
 *   crosshair the reported rays run; null when all visits are from one distance.
 */
export function compareKnownDistance(visits, knownM, settings = SETTINGS) {
  const solvedVisits = visits
    .map(({ a, b }) => ({
      a: { rays: a, quality: solve(a, settings) },
      b: { rays: b, quality: solve(b, settings) },
    }))
    .filter(({ a, b }) => a.quality.point && b.quality.point);
  const rows = solvedVisits.map(({ a, b }) => {
    const lengthM = distance(a.quality.point, b.quality.point);
    return {
      fromM: (a.quality.distanceM + b.quality.distanceM) / 2,
      lengthM,
      errorM: lengthM - knownM,
    };
  });
  const meanErrorM = rows.length
    ? rows.reduce((sum, r) => sum + r.errorM, 0) / rows.length
    : null;
  return {
    visits: rows,
    meanErrorM,
    spreadM: spreadOf(rows.map((r) => r.errorM - meanErrorM)),
    aimDeg: aimOf(
      visits.flatMap(({ a, b }) => [a, b]),
      settings
    ),
    ...offsetOf([solvedVisits.map((v) => v.a), solvedVisits.map((v) => v.b)]),
  };
}

/** How much a mark wanders to the right and up for every metre of distance. */
function offsetOf(marks) {
  let squares = 0;
  let right = 0;
  let up = 0;
  for (const mark of marks) {
    if (mark.length < 2) continue;
    const centre = mean(mark.map((m) => m.quality.point));
    const far =
      mark.reduce((sum, m) => sum + m.quality.distanceM, 0) / mark.length;
    const ahead = unit(
      mean(mark.flatMap((m) => m.rays.map((r) => unit(r.direction))))
    );
    const toRight = unit(cross(ahead, [0, 1, 0]));
    const toTop = cross(toRight, ahead);
    for (const { quality } of mark) {
      const further = quality.distanceM - far;
      const moved = sub(quality.point, centre);
      squares += further ** 2;
      right += further * dot(moved, toRight);
      up += further * dot(moved, toTop);
    }
  }
  // Visits that differ by less than about a metre say nothing.
  if (squares < 1) return { offsetRightDeg: null, offsetUpDeg: null };
  return {
    offsetRightDeg: toDeg(Math.atan(right / squares)),
    offsetUpDeg: toDeg(Math.atan(up / squares)),
  };
}
