// Run with `node --test` in this folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compareKnownDistance, repeatOneMark } from './repeat.js';
import { bellCurve, raysOnArc } from './simulate.js';

const within = (value, low, high) =>
  assert.ok(value > low && value < high, `${value} is not in ${low}..${high}`);

// This number sets every threshold, so the test must give back what went in.
test('one mark: finds the aiming error and the scatter', () => {
  for (const aimDeg of [0.1, 0.3, 0.8]) {
    const random = bellCurve(3);
    const sets = Array.from({ length: 300 }, () =>
      raysOnArc({ count: 4, aimDeg, random })
    );
    within(repeatOneMark(sets).aimDeg, 0.93 * aimDeg, 1.07 * aimDeg);
  }
  const exact = repeatOneMark([
    raysOnArc(),
    raysOnArc(),
    raysOnArc({ arcDeg: 5 }),
  ]);
  assert.deepEqual([exact.times, exact.refused], [2, 1]);
  assert.ok(exact.spreadM < 1e-9 && exact.aimDeg < 1e-6);
  assert.deepEqual(repeatOneMark([]).spreadM, null);
});

// An offset of the crosshair leaves no scatter and hardly changes a length,
// so only the comparison of near and far can show it.
test('two marks: finds a crosshair beside the true axis', () => {
  const visit = (fromM, offset, random, aimDeg) => {
    const [a, b] = [-0.5, 0.5].map((x) =>
      raysOnArc({ mark: [x, 1, 0], fromM, count: 4, offset, random, aimDeg })
    );
    return { a, b };
  };
  for (const offset of [
    [0, 0],
    [0.5, -0.8],
  ]) {
    const random = bellCurve(5);
    // Many visits, so that chance does not decide the test.
    const visits = Array.from({ length: 40 }, (_, i) =>
      visit(i % 2 ? 5 : 2, offset, random, 0.1)
    );
    const found = compareKnownDistance(visits, 1);
    within(found.offsetRightDeg, offset[0] - 0.12, offset[0] + 0.12);
    within(found.offsetUpDeg, offset[1] - 0.12, offset[1] + 0.12);
    within(found.visits[1].fromM, 4.9, 5.1);
    within(found.meanErrorM, -0.03, 0.03);
  }
  const wrong = compareKnownDistance([visit(2, [0, 0])], 1.1);
  within(wrong.meanErrorM, -0.1001, -0.0999);
  assert.equal(wrong.offsetUpDeg, null);
});
