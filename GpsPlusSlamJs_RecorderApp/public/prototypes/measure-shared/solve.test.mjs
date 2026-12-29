// Run with `node --test` in this folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readSettings, SETTINGS } from './settings.js';
import { bellCurve, missesOf, raysOnArc, turned } from './simulate.js';
import { solve } from './solve.js';
import { distance } from './vec.js';

const MARK = [0.4, 1.2, -2];
const near = (a, b, most = 1e-6) =>
  assert.ok(distance(a, b) < most, `${a} is not near ${b}`);
const missed = (rays, index, deg) =>
  rays.map((r, i) =>
    i === index ? { ...r, direction: turned(r.direction, deg, 0) } : r
  );

// Everything else rests on this: exact rays meet exactly in their mark.
test('exact rays meet in the mark, in any order and of any length', () => {
  const rays = raysOnArc({ mark: MARK, count: 4 }).reverse();
  rays[1].direction = rays[1].direction.map((v) => v * 7);
  const found = solve(rays);
  near(found.point, MARK);
  assert.equal(found.state, 'good');
  assert.ok(Math.abs(found.angleDeg - 60) < 1e-9);
  assert.ok(found.residualDeg < 1e-6);
  assert.equal(found.isComplete, true);
});

// With three rays a miss can go unnoticed, so only the fourth ends by itself.
test('three rays can be accepted, the fourth finishes', () => {
  const [two, three, four] = [2, 3, 4].map((count) =>
    solve(raysOnArc({ mark: MARK, count }))
  );
  assert.deepEqual(
    [two.state, two.reason, two.canAccept],
    ['weak', 'few-rays', false]
  );
  assert.deepEqual([three.canAccept, three.isComplete], [true, false]);
  assert.deepEqual([four.canAccept, four.isComplete], [true, true]);
});

// Rays from nearly one spot always agree, and still miss in depth.
test('a small angle is weak, a tiny one gives no point', () => {
  for (const fromM of [2, 5]) {
    assert.equal(solve(raysOnArc({ fromM, arcDeg: 60 })).state, 'good');
    const weak = solve(raysOnArc({ fromM, arcDeg: 30 }));
    assert.deepEqual(
      [weak.state, weak.reason, weak.canAccept],
      ['weak', 'small-angle', true]
    );
  }
  const refused = solve(raysOnArc({ arcDeg: 9, count: 5 }));
  assert.deepEqual(
    [refused.state, refused.reason, refused.point],
    ['none', 'same-view', null]
  );
});

// One missed ray must do no harm, and only with four or more is it known.
test('one ray 3 degrees off is found among five, only noticed among three', () => {
  const five = raysOnArc({ mark: MARK, count: 5 });
  for (let i = 0; i < 5; i++) {
    const found = solve(missed(five, i, 3));
    assert.equal(found.badRay, i);
    assert.equal(found.state, 'good');
    near(found.point, MARK);
  }
  const three = solve(missed(raysOnArc({ mark: MARK }), 1, 3));
  assert.deepEqual(
    [three.state, three.reason, three.badRay, three.canAccept],
    ['conflict', 'views-disagree', null, false]
  );
});

// The lines meet, but nobody can look at something behind the phone.
test('refuses a meeting behind the phone and turning on the spot', () => {
  const rays = raysOnArc({ mark: MARK });
  const away = rays.map((r) => ({
    ...r,
    direction: r.direction.map((v) => -v),
  }));
  assert.equal(solve(away).reason, 'behind-camera');
  const spot = rays.map((r) => ({ ...r, origin: [0, 1.6, 0] }));
  assert.equal(solve(spot).reason, 'behind-camera');
  assert.deepEqual(
    [solve([]).reason, solve(rays.slice(1, 2)).reason],
    ['no-rays', 'one-ray']
  );
});

// The numbers a page shows as "±" must fit what really happens.
test('misses by about 4 cm at 5 m, 60 degrees, three rays', (t) => {
  const options = { fromM: 5, arcDeg: 60, aimDeg: 0.3, positionM: 0.01 };
  const found = missesOf(solve, 20000, options);
  t.diagnostic(JSON.stringify(found));
  assert.ok(found.medianM > 0.03 && found.medianM < 0.045);
  assert.ok(found.expectedM > 0.9 * found.p95M);
  assert.ok(found.expectedM < 1.3 * found.p95M);
  assert.ok(found.good > 0.95);
});

// A clear culprit must be the right one, or a good ray is thrown away.
test('blames the right ray when hands shake', (t) => {
  for (const count of [4, 5, 6]) {
    const random = bellCurve(11);
    let right = 0;
    let wrong = 0;
    for (let n = 0; n < 2000; n++) {
      const rays = raysOnArc({ count, aimDeg: 0.3, positionM: 0.01, random });
      const { badRay } = solve(missed(rays, n % count, 3));
      if (badRay === n % count) right++;
      else if (badRay !== null) wrong++;
    }
    t.diagnostic(`${count} rays: right ${right / 20} %, wrong ${wrong / 20} %`);
    assert.ok(wrong < 0.05 * 2000);
    assert.ok(right > 10 * wrong);
  }
});

// The address is typed by hand: nonsense must not switch a check off.
test('settings come from the address, nonsense is ignored', () => {
  const read = readSettings('?finish=5&sigmaAngDeg=abc&goodErrorM=-1&other=2');
  assert.deepEqual(read, { ...SETTINGS, finish: 5 });
  assert.equal(readSettings('?refuseAngleDeg=0').refuseAngleDeg, 10);
  assert.equal(readSettings('?maxRays=Infinity').maxRays, 6);
});
