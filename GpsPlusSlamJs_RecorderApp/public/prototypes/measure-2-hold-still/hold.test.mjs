import assert from 'node:assert/strict';
import { test } from 'node:test';

import { solve } from '../measure-shared/solve.js';
import { angleDeg, mean, sub, unit } from '../measure-shared/vec.js';
import {
  createHold,
  guessSpot,
  isNewView,
  isOnSpot,
  passing,
  placesAround,
} from './hold.js';

const SPOT = [0, 1, 0];
/** A view of a target from a place around the spot, right is positive. */
const viewFrom = (deg, target = SPOT, timeMs = 0) => {
  const turn = (deg * Math.PI) / 180;
  const origin = [2 * Math.sin(turn), 1.6, 2 * Math.cos(turn)];
  return { origin, direction: unit(sub(target, origin)), timeMs, epoch: 0 };
};
const still = { turnDeg: 0.2, moveM: 0.002 };
const openOf = (...rays) => ({ rays, quality: solve(rays) });

// A view taken by accident spoils a point, so this is the promise of the page.
test('the circle closes only while allowed, still and in place', () => {
  const hold = createHold();
  const at = (timeMs, change = {}, ray = viewFrom(0, SPOT, timeMs)) =>
    hold.update({
      ray,
      steadiness: still,
      isAllowed: true,
      holdMs: 1000,
      ...change,
    });
  assert.equal(at(0, { isAllowed: false }), 0);
  assert.equal(at(0, { steadiness: { turnDeg: 3, moveM: 0 } }), 0);
  assert.equal(at(0), 0);
  assert.equal(at(500), 0.5);
  assert.equal(at(600, {}, viewFrom(0, [0.2, 1, 0], 600)), 0, 'aimed away');
  assert.equal(at(1500, {}, viewFrom(0, [0.2, 1, 0], 1500)), 0.9);
  assert.equal(at(1550, {}, viewFrom(4, [0.2, 1, 0], 1550)), 0, 'stepped away');
  assert.equal(at(2000, { isAllowed: false }), 0);
  assert.equal(at(3000), 0, 'starts anew');
  assert.equal(at(4000), 1);
  assert.equal(at(4010), 0, 'takes one view, not two');
});

// A shaking hand must get there, and a slow pan must not count as holding.
test('a trembling hand gets its view, a slow pan never does', () => {
  /** When the first view is taken, with a direction for every moment. */
  const takenAt = (aim) => {
    const hold = createHold();
    const trail = [];
    for (let timeMs = 0; timeMs < 20000; timeMs += 33) {
      const [x, y] = aim(timeMs / 1000).map((deg) => (deg * Math.PI) / 180);
      const direction = unit([Math.tan(x), Math.tan(y), -1]);
      const ray = { origin: [0, 1.6, 0], direction, timeMs, epoch: 0 };
      trail.push(direction);
      if (trail.length > 10) trail.shift();
      const middle = unit(mean(trail));
      const turnDeg = Math.max(...trail.map((d) => angleDeg(d, middle)));
      const steadiness = { turnDeg, moveM: 0 };
      if (hold.update({ ray, steadiness, isAllowed: true, holdMs: 1300 }) === 1)
        return timeMs;
    }
    return Infinity;
  };
  const speedsHz = [1.3, 3.1, 6.7];
  /** Shaking by 0.6 degrees per axis, twice what the solver assumes. */
  const shaking = (seed) => (s) =>
    [0, 1].map((axis) =>
      speedsHz.reduce(
        (sum, hz, i) =>
          sum +
          0.6 *
            Math.sqrt(2 / 3) *
            Math.sin(2 * Math.PI * hz * s + seed * (i + 1) + axis * 2),
        0
      )
    );
  for (let seed = 0; seed < 40; seed++) {
    const atMs = takenAt(shaking(seed));
    assert.ok(atMs < 7000, `seed ${seed}: ${atMs} ms`);
  }
  assert.equal(
    takenAt((s) => [4 * s - 40, 0]),
    Infinity
  );
});

// People stop to look at the lights on the floor; that must take nothing.
test('only the same spot from a clearly new place counts', () => {
  const one = openOf(viewFrom(0));
  assert.ok(isOnSpot(viewFrom(20), one));
  assert.ok(!isOnSpot(viewFrom(20, [0.6, 1, 0.3]), one));
  assert.ok(!isOnSpot(viewFrom(20, [1.5, 0, 1.5]), one));
  const walkedOn = { ...viewFrom(0), origin: [1, 1.6, 2] };
  assert.ok(!isOnSpot(walkedOn, one), 'walked without turning');
  assert.ok(!isNewView(viewFrom(8), one.rays));
  assert.ok(isNewView(viewFrom(20), one.rays));
  const two = openOf(viewFrom(0), viewFrom(20));
  assert.ok(isOnSpot(viewFrom(-20), two));
  assert.ok(!isOnSpot(viewFrom(-20, [0.3, 1, 0]), two));
});

// The arc must sit at the spot although one view gives no distance.
test('a second view on its way tells where the spot is', () => {
  const { place, besideDeg } = passing(viewFrom(0), viewFrom(6));
  place.forEach((v, i) => assert.ok(Math.abs(v - SPOT[i]) < 1e-9));
  assert.ok(besideDeg < 1e-6);
  const down = { origin: [0, 1.5, 0], direction: [0, -1, 0] };
  assert.deepEqual(guessSpot(down, 0), [0, 0, 0]);
});

// The guidance is the lesson of the page: sideways, one way round.
test('offers both sides first, then goes on in the direction taken', () => {
  const first = placesAround(SPOT, [viewFrom(0)], viewFrom(0).origin);
  assert.deepEqual(
    first.next.map((p) => Math.round(p.fromMeDeg)).sort((a, b) => a - b),
    [-20, 20]
  );
  const rays = [viewFrom(0), viewFrom(20)];
  const { next, places } = placesAround(SPOT, rays, rays[1].origin);
  assert.deepEqual(
    next.map((p) => Math.round(p.fromMeDeg)),
    [20]
  );
  assert.equal(places.filter((p) => p.isUsed).length, 2);
  const back = placesAround(SPOT, rays, viewFrom(-8).origin);
  assert.ok(back.next[0].fromMeDeg < 0);
});
