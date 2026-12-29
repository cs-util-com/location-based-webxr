// Run with `node --test` in this folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMeasuring } from '../measure-shared/controller.js';
import { SETTINGS } from '../measure-shared/settings.js';
import { sub, unit } from '../measure-shared/vec.js';
import { advise, readAim } from './guide.js';

const MARK = [0, 1, 0];
/** The camera 2 m from the mark, `deg` around it, aimed at `target`. */
function from(deg, target = MARK) {
  const turn = (deg * Math.PI) / 180;
  const origin = [2 * Math.sin(turn), 1.4, 2 * Math.cos(turn)];
  return { origin, direction: unit(sub(target, origin)), epoch: 0 };
}
function shotFrom(...degrees) {
  const measuring = createMeasuring();
  degrees.forEach((deg) => measuring.fire(from(deg)));
  return measuring;
}
const aimOf = (measuring, ray) => readAim(measuring.view().open, ray, SETTINGS);
const adviceOf = (measuring, ray, focus) =>
  advise({ view: measuring.view(), aim: aimOf(measuring, ray), focus });

// Why this test matters: the ring teaches that walking counts. If turning the
// phone filled it, it would teach the wrong thing.
test('turning on the spot does not fill the ring, walking does', () => {
  const measuring = shotFrom(0);
  assert.equal(aimOf(measuring, from(0, [1, 1, 0])).live, 0);
  const near = aimOf(measuring, from(8));
  const far = aimOf(measuring, from(25));
  assert.ok(near.live > 0.1 && far.live > near.live, `${near.live}`);
  assert.equal(far.locked, 0);
});

// Why this test matters: more shots from one place must not look like progress.
test('shots from one place leave the ring empty', () => {
  const measuring = shotFrom(0, 0.5, 1);
  assert.ok(aimOf(measuring, from(0)).locked < 0.05);
  assert.equal(adviceOf(measuring, from(0)).text, 'Take a bigger step');
});

// Why this test matters: the ring is only full when the point is good.
test('the ring closes with a good point', () => {
  assert.ok(aimOf(shotFrom(0, 60), from(60)).locked < 1);
  assert.equal(aimOf(shotFrom(-30, 0, 30), from(30)).locked, 1);
});

// Why this test matters: the arrow has to lead away from the earlier shots.
test('the arrow goes on in the direction of the walk', () => {
  const measuring = shotFrom(0);
  assert.equal(aimOf(measuring, from(0.5)).side, 'both');
  assert.equal(aimOf(measuring, from(10)).side, 'right');
  assert.equal(aimOf(measuring, from(-10)).side, 'left');
});

// Why this test matters: this is the order a first visitor is led through.
test('one instruction at a time, from the first shot to the next point', () => {
  const measuring = createMeasuring();
  const kinds = [];
  const note = (deg) => kinds.push(adviceOf(measuring, from(deg)).shutter.kind);
  note(0);
  measuring.fire(from(0));
  note(0);
  note(20);
  measuring.fire(from(20));
  note(20);
  measuring.fire(from(50));
  note(50);
  measuring.fire(from(70));
  note(70);
  assert.deepEqual(kinds, ['ready', 'wait', 'ready', 'wait', 'ready', 'ready']);
  assert.equal(measuring.view().active.points.length, 1);
  measuring.undo();
  assert.equal(adviceOf(measuring, from(70)).shutter.kind, 'accept');
});

// Why this test matters: the most common measurement is a line of two points,
// and its end must not hide behind the editing of the point just made.
test('a line can be finished right after its last point', () => {
  const measuring = createMeasuring();
  for (const target of [MARK, [1, 1, 0]]) {
    for (const deg of [-30, 0, 30, 45]) measuring.fire(from(deg, target));
  }
  const at = (focus) => adviceOf(measuring, from(0), focus).extra.action;
  assert.equal(at({ kind: 'point', isLast: true }), 'finish-line');
  assert.equal(at({ kind: 'segment' }), 'finish-line');
  assert.equal(at({ kind: 'point', isFirst: true }), 'choose');
});

// Why this test matters: every bad state must name a way on.
test('shots that do not match say what to do', () => {
  const measuring = shotFrom(0, 40);
  measuring.fire(from(20, [0.4, 1.5, 0]));
  const advice = adviceOf(measuring, from(20));
  assert.equal(measuring.view().open.quality.state, 'conflict');
  assert.match(advice.detail, /again, or undo/);
  assert.equal(advice.extra, null);
});
