// Made-up rays with known errors, for the tests: a mark seen from places on a
// level arc around it.
import { cross, distance, plus, sub, toRad, unit } from './vec.js';

/** Random numbers from a bell curve, the same ones for the same seed. */
export function bellCurve(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 2 ** 32;
  };
  return () =>
    Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** A direction turned to the right and up by small angles. */
export function turned(direction, rightDeg, upDeg) {
  const ahead = unit(direction);
  const right = unit(cross(ahead, [0, 1, 0]));
  const up = cross(right, ahead);
  const sideways = plus(ahead, right, Math.tan(toRad(rightDeg)));
  return unit(plus(sideways, up, Math.tan(toRad(upDeg))));
}

/**
 * @param o `mark`, `fromM`, `arcDeg` (first to last ray), `count`; the errors
 *   `aimDeg` and `positionM` per axis with `random`; `offset` `[right, up]` in
 *   degrees, the same for every ray; `epoch`
 */
export function raysOnArc({
  mark = [0, 1, 0],
  fromM = 5,
  arcDeg = 60,
  count = 3,
  aimDeg = 0,
  positionM = 0,
  random = () => 0,
  offset = [0, 0],
  epoch = 0,
} = {}) {
  return Array.from({ length: count }, (_, i) => {
    const turn = toRad(arcDeg * (i / (count - 1) - 0.5));
    const eye = plus(mark, [Math.sin(turn), 0, Math.cos(turn)], fromM);
    return {
      origin: eye.map((v) => v + random() * positionM),
      direction: turned(
        sub(mark, eye),
        offset[0] + random() * aimDeg,
        offset[1] + random() * aimDeg
      ),
      epoch,
    };
  });
}

/** How often and how far solved points miss, over many tries. */
export function missesOf(solve, tries, options, settings) {
  const random = bellCurve(7);
  const mark = [0, 1, 0];
  const found = Array.from({ length: tries }, () =>
    solve(raysOnArc({ ...options, mark, random }), settings)
  );
  const misses = found
    .filter((q) => q.point)
    .map((q) => ({ missM: distance(q.point, mark), ...q }))
    .sort((a, b) => a.missM - b.missM);
  const at = (part) => misses[Math.floor(part * (misses.length - 1))].missM;
  const share = (is) => misses.filter(is).length / tries;
  return {
    medianM: at(0.5),
    p95M: at(0.95),
    expectedM: misses.reduce((s, q) => s + q.errorM, 0) / misses.length,
    good: share((q) => q.state === 'good'),
    weak: share((q) => q.state === 'weak'),
    conflict: share((q) => q.state === 'conflict'),
  };
}
