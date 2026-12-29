// Run with `node --test` in this folder. The steps are tested through the
// controller where a page calls them there.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMeasuring } from './controller.js';
import {
  addRay,
  emptyDocument,
  finishPoint,
  retakePoint,
  undo,
  viewOf,
} from './model.js';
import { raysOnArc } from './simulate.js';

const SQUARE = [
  [0, 0, 0],
  [2, 0, 0],
  [2, 0, 1],
  [0, 0, 1],
];
function start() {
  const messages = [];
  const page = createMeasuring({ onMessage: (name) => messages.push(name) });
  const measure = (mark, options = {}) =>
    raysOnArc({ mark, count: 4, fromM: 3, ...options }).forEach(page.fire);
  const ids = (n = 0) => page.view().measurements[n].points.map((p) => p.id);
  const choose = (id, answer) => {
    const { options } = page.choose(id);
    return page.answer(answer) && options;
  };
  return { page, messages, measure, ids, choose };
}
const lengths = (measurement) =>
  measurement.segments.map((s) => Number(s.lengthM.toFixed(6)));

// Measuring one thing after another is the everyday use.
test('points finish by themselves and form lines', () => {
  const { page, messages, measure } = start();
  SQUARE.slice(0, 3).forEach((mark) => measure(mark));
  assert.deepEqual(lengths(page.view().active), [2, 1]);
  assert.equal(page.view().open, null);
  assert.deepEqual(messages, Array(3).fill('point-finished'));
  assert.equal(page.finishLine(), true);
  assert.equal(page.view().active, null);
  measure([5, 0, 0]);
  measure([5, 0, 3]);
  const [first, second] = page.view().measurements;
  assert.equal(first.points.length, 3);
  assert.deepEqual(lengths(second), [3]);
  assert.equal(second.isActive, true);
});

test('closes only on the first point, from three points on, once asked', () => {
  const { page, measure, ids } = start();
  measure(SQUARE[0]);
  measure(SQUARE[1]);
  const [first, second] = ids();
  assert.deepEqual(page.choose(first).options, ['retake', 'delete']);
  assert.equal(page.answer('close'), false);
  measure(SQUARE[2]);
  measure(SQUARE[3]);
  assert.deepEqual(page.choose(second).options, ['retake', 'delete']);
  assert.deepEqual(page.choose(first).options, ['close', 'retake', 'delete']);
  assert.equal(page.view().measurements[0].isClosed, false);
  assert.equal(page.answer('close'), true);
  const [square] = page.view().measurements;
  assert.deepEqual(lengths(square), [2, 1, 2, 1]);
  assert.ok(Math.abs(square.area.levelM2 - 2) < 1e-6);
  assert.equal(page.view().active, null);
  assert.equal(page.reopen(square.id), true);
  assert.equal(page.view().active.area, null);
});

test('an outline that crosses itself cannot be closed, and says why', () => {
  const { page, measure, ids } = start();
  [0, 2, 1, 3].forEach((i) => measure(SQUARE[i]));
  const asked = page.choose(ids()[0]);
  assert.equal(asked.closeProblem, 'crosses');
  assert.equal(asked.options.includes('close'), false);
});

// A failed second try must never cost the point that was already there.
test('a retake keeps the order, and the old point until it is accepted', () => {
  const { page, measure, ids, choose } = start();
  SQUARE.slice(0, 3).forEach((mark) => measure(mark));
  const before = ids();
  choose(before[1], 'retake');
  measure([4, 0, 0], { count: 2 });
  assert.deepEqual(lengths(page.view().active), [2, 1]);
  assert.equal(page.view().active.points[1].isRetaken, true);
  page.cancelRetake();
  assert.deepEqual(lengths(page.view().active), [2, 1]);
  choose(before[1], 'retake');
  measure([4, 0, 1]);
  assert.deepEqual(ids(), before);
  assert.equal(lengths(page.view().active)[1], 2);
  page.undo();
  assert.deepEqual(lengths(page.view().active), [2, 1]);
});

test('deleting joins the neighbours, and two points are no area', () => {
  const { page, measure, ids, choose } = start();
  SQUARE.forEach((mark) => measure(mark));
  const [a, b, c, d] = ids();
  choose(a, 'close');
  choose(b, 'delete');
  assert.deepEqual(ids(), [a, c, d]);
  assert.equal(page.view().measurements[0].isClosed, true);
  choose(c, 'delete');
  const line = page.view().measurements[0];
  assert.deepEqual([line.isClosed, line.isActive], [false, true]);
  assert.deepEqual(lengths(line), [1]);
  choose(a, 'delete');
  choose(d, 'delete');
  assert.equal(page.view().measurements.length, 0);
});

// Someone who cannot step aside further must still get on, but marked.
test('a weak point can be accepted anyway and keeps that mark', () => {
  const { page, measure } = start();
  measure([0, 0, 0], { count: 2, arcDeg: 25 });
  assert.equal(page.accept(), false);
  page.undo();
  page.undo();
  measure([0, 0, 0], { count: 4, arcDeg: 25 });
  assert.equal(page.view().open.quality.state, 'weak');
  assert.equal(page.accept(), true);
  assert.equal(page.view().active.points[0].acceptedAs, 'weak');
});

// Rays from before and after a move of the tracking meet in a wrong place.
test('a move of the tracking drops open rays and marks lengths across it', () => {
  const { page, messages, measure, ids, choose } = start();
  measure(SQUARE[0]);
  measure(SQUARE[1], { count: 3 });
  page.frameMoved();
  assert.equal(page.view().open, null);
  assert.equal(messages.at(-1), 'rays-dropped');
  // Not told about a move, the stamps of the rays still show it.
  measure(SQUARE[1], { count: 3 });
  measure(SQUARE[1], { epoch: 1 });
  assert.equal(messages.at(-2), 'rays-dropped');
  measure(SQUARE[2], { epoch: 1 });
  measure(SQUARE[3], { epoch: 1 });
  const uncertain = () => page.view().measurements[0].segments;
  assert.deepEqual(
    uncertain().map((s) => s.isUncertain),
    [true, false, false]
  );
  choose(ids()[0], 'close');
  assert.equal(page.view().measurements[0].isUncertain, true);
  choose(ids()[0], 'retake');
  page.frameMoved();
  assert.equal(page.view().open.isRetake, true);
  measure(SQUARE[0], { epoch: 1 });
  assert.equal(page.view().measurements[0].isUncertain, false);
});

test('leaving drops an open point and keeps the line', () => {
  const { page, measure } = start();
  measure(SQUARE[0]);
  measure(SQUARE[1], { count: 2 });
  page.leave();
  assert.equal(page.view().open, null);
  assert.equal(page.view().active.points.length, 1);
});

// Six is the most: more rays cost time and win little.
test('takes no seventh ray', () => {
  const { page, messages, measure } = start();
  measure([0, 0, 0], { count: 7, arcDeg: 12 });
  assert.equal(page.view().open.rays.length, 6);
  assert.equal(messages.at(-1), 'no-more-rays');
});

// Pages compare states, and the log tells points apart by their id.
test('steps never change an old state, and undo gives no id twice', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  };
  const rays = raysOnArc({ count: 4, mark: [0, 0, 0] });
  let state = freeze(emptyDocument());
  assert.equal(undo(state), state);
  assert.equal(finishPoint(state), state);
  assert.equal(retakePoint(state, 'p9'), state);
  for (const ray of rays) state = freeze(addRay(state, ray));
  const { pointId } = state.open;
  state = freeze(finishPoint(state));
  assert.equal(viewOf(state).measurements[0].points[0].id, pointId);
  for (let i = 0; i < 5; i++) state = freeze(undo(state));
  assert.equal(state.measurements.length, 0);
  assert.notEqual(addRay(state, rays[0]).open.pointId, pointId);
});
