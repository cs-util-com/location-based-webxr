// Run with `node --test` in this folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  areaOf,
  crossesItself,
  formatArea,
  formatError,
  formatLength,
  heightDifference,
  lengthOf,
  levelDistance,
  totalLength,
} from './shape.js';

const about = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
/** 3 m wide, 2 m deep, its far side raised by a tilt in degrees. */
const tilted = (deg) => {
  const [c, s] = [Math.cos, Math.sin].map((f) => f((deg * Math.PI) / 180));
  return [
    [5, 1, 5],
    [8, 1, 5],
    [8, 1 + 2 * s, 5 + 2 * c],
    [5, 1 + 2 * s, 5 + 2 * c],
  ];
};

// The three sizes of a slanted segment are easily mixed up.
test('a segment has a length, a level distance and a height', () => {
  const [a, b] = [
    [0, 2, 0],
    [3, -10, 4],
  ];
  assert.deepEqual(
    [lengthOf(a, b), levelDistance(a, b), heightDifference(a, b)],
    [13, 5, -12]
  );
  const square = tilted(0);
  about(totalLength(square), 8);
  about(totalLength(square, true), 10);
  about(totalLength(square.slice(0, 2), true), 3);
  assert.equal(totalLength(square.slice(0, 1)), 0);
});

// A roof has another size than the floor below it: both must be right.
test('a tilted rectangle has a level area and one in its own plane', () => {
  for (const deg of [0, 9, 35, 90]) {
    for (const points of [tilted(deg), tilted(deg).reverse()]) {
      const area = areaOf(points);
      about(area.planeM2, 6);
      about(area.levelM2, 6 * Math.cos((deg * Math.PI) / 180));
      about(area.tiltDeg, deg);
      about(area.deviationM, 0);
      assert.equal(area.headline, deg <= 10 ? 'level' : 'plane');
      assert.deepEqual([area.isBent, area.crosses], [false, false]);
    }
  }
});

// A bent outline has no single area, so the page must be able to say so.
test('names a bend, and no area for points on a line', () => {
  const points = tilted(0);
  points[2] = [8, 1.4, 7];
  const area = areaOf(points);
  assert.ok(area.isBent);
  about(area.levelM2, 6);
  assert.ok(area.deviationM > 0.09 && area.deviationM < 0.11);
  assert.equal(
    areaOf([
      [0, 0, 0],
      [1, 1, 1],
      [3, 3, 3],
    ]),
    null
  );
  assert.equal(areaOf(points.slice(0, 2)), null);
});

// An outline that crosses itself would give a small area without a warning.
test('sees an outline that crosses itself, at any tilt', () => {
  for (const deg of [0, 40, 90]) {
    const [a, b, c, d] = tilted(deg);
    assert.equal(crossesItself([a, b, c, d]), false);
    assert.equal(crossesItself([a, c, b, d]), true);
    assert.equal(crossesItself([a, b, c]), false);
  }
});

test('writes sizes the way a person reads them', () => {
  assert.equal(formatLength(3.4249), '3.42 m');
  assert.equal(formatLength(0.05), '0.05 m');
  assert.equal(formatLength(9.996), '10.0 m');
  assert.equal(formatLength(12.34), '12.3 m');
  assert.equal(formatLength(-0.35, { isSigned: true }), '-0.35 m');
  assert.equal(formatLength(0.35, { isSigned: true }), '+0.35 m');
  assert.equal(formatLength(-0.001, { isSigned: true }), '0.00 m');
  assert.equal(formatLength(NaN), '-');
  assert.equal(formatError(0.031), '±4 cm');
  assert.equal(formatArea(6), '6.00 m²');
});
