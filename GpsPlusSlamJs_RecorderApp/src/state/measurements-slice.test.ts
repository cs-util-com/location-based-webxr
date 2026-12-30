/**
 * Why these tests matter: the reducer holds the rules of a line, and it runs
 * again on every replay. What it does wrong is wrong in the recording too.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { MAX_RAYS } from '../measuring/point-end';
import { pointActions, raysAt } from '../test-utils/measuring-rays';
import {
  areaClosed,
  lineFinished,
  lineReopened,
  measurementsReducer,
  measuringLeft,
  openRaysDropped,
  pointDeleted,
  rayFired,
  retakeStarted,
  stepUndone,
  type MeasurementsState,
} from './measurements-slice';

const A: Vector3 = [0, 0, -3];
const B: Vector3 = [1, 0, -3];
const C: Vector3 = [1, 0, -4];
const D: Vector3 = [0, 0, -4];

const run = (
  actions: readonly UnknownAction[],
  from?: MeasurementsState
): MeasurementsState =>
  actions.reduce(
    measurementsReducer,
    from ?? measurementsReducer(undefined, { type: 'start' })
  );
const [ray1, ray2] = raysAt(A).map((ray): UnknownAction =>
  rayFired({ ray, completesPoint: false })
) as [UnknownAction, UnknownAction];
/** The points of each measurement, a closed one with a `*`. */
const shape = (state: MeasurementsState): string[] =>
  state.measurements.map(
    (m) => m.points.map((p) => p.id).join(' ') + (m.isClosed ? '*' : '')
  );
const triangle = [A, B, C].flatMap((mark) => pointActions(mark));

describe('points of a line', () => {
  // Why: this is the whole life of the most common measurement.
  it('go one after the other into the same line until it is finished', () => {
    const line = run([...pointActions(A), ...pointActions(B)]);
    expect(shape(line)).toEqual(['p2 p3']);
    expect(line.open).toBeNull();
    const next = run([lineFinished(), ...pointActions(C)], line);
    expect(shape(next)).toEqual(['p2 p3', 'p5']);
    expect(next.activeId).toBe('m4');
  });

  // Why: the stored rays are the measurement; a lost one cannot come back.
  it('keep every ray as it was fired', () => {
    const [m] = run(pointActions(A)).measurements;
    expect(m!.points[0]!.rays).toEqual(raysAt(A));
  });

  // Why: rays that never agree must not pile up without end.
  it('take no more than the largest number of rays', () => {
    const many = raysAt(A, { count: MAX_RAYS + 1 }).map((ray) =>
      rayFired({ ray, completesPoint: false })
    );
    expect(run(many).open!.rays).toHaveLength(MAX_RAYS);
  });
});

describe('an area', () => {
  // Why: two points or an unfinished one enclose nothing.
  it('closes from three points on, and not over an open point', () => {
    const two = run(triangle.slice(0, 6));
    expect(run([areaClosed()], two)).toBe(two);
    const withOpen = run([...triangle, ray1]);
    expect(run([areaClosed()], withOpen)).toBe(withOpen);
    const area = run([...triangle, areaClosed()]);
    expect(shape(area)).toEqual(['p2 p3 p4*']);
    expect(area.activeId).toBeNull();
  });

  // Why: two points cannot be an area, and the person will go on measuring.
  it('is a line again when only two points are left', () => {
    const left = run([
      ...triangle,
      areaClosed(),
      pointDeleted({ pointId: 'p3' }),
    ]);
    expect(shape(left)).toEqual(['p2 p4']);
    expect(left.activeId).toBe('m1');
  });

  // Why: "Add more points" on a finished shape has to go on with that shape.
  it('can be gone on with as a line', () => {
    const area = run([...triangle, areaClosed()]);
    const on = run(
      [lineReopened({ measurementId: 'm1' }), ...pointActions(D)],
      area
    );
    expect(shape(on)).toEqual(['p2 p3 p4 p5']);
  });
});

describe('measuring a point again', () => {
  // Why: until the new rays agree the old point is the better one, and the
  // line must keep its order.
  it('keeps the old point until the new one is done, then its place', () => {
    const begun = run([...triangle, retakeStarted({ pointId: 'p3' }), ray1]);
    expect(begun.measurements[0]!.points[1]!.rays).toEqual(raysAt(B));
    const done = run([...triangle, retakeStarted({ pointId: 'p3' })]);
    const after = run(pointActions(D), done);
    expect(shape(after)).toEqual(['p2 p3 p4']);
    expect(after.measurements[0]!.points[1]!.rays).toEqual(raysAt(D));
    expect(after.activeId).toBe('m1');
  });

  // Why: deleting the point that is being retaken must not leave a retake
  // of nothing.
  it('ends when the point is deleted', () => {
    const state = run([
      ...triangle,
      retakeStarted({ pointId: 'p3' }),
      pointDeleted({ pointId: 'p3' }),
    ]);
    expect(state.open).toBeNull();
    expect(shape(state)).toEqual(['p2 p4']);
  });
});

describe('undo', () => {
  // Why: one press has to take back exactly what the last press did, also
  // when that ray finished the point.
  it('takes back the last ray, also the one that finished a point', () => {
    const undone = run([...pointActions(A), stepUndone()]);
    expect(undone.open!.rays).toEqual(raysAt(A).slice(0, 2));
    expect(run([stepUndone(), stepUndone()], undone).measurements).toEqual([]);
  });

  // Why: an id that comes back would make an old choice mean a new point.
  it('never gives an id out twice', () => {
    const state = run([...pointActions(A), stepUndone(), stepUndone()]);
    const again = run([stepUndone(), ...pointActions(B)], state);
    expect(shape(again)).toEqual(['p4']);
  });

  it('brings back a deleted point and an area', () => {
    const area = run([...triangle, areaClosed()]);
    const state = run([pointDeleted({ pointId: 'p2' }), stepUndone()], area);
    expect(shape(state)).toEqual(['p2 p3 p4*']);
    expect(run([stepUndone()], run([]))).toEqual(run([]));
  });
});

describe('when the tracking moves or the person leaves', () => {
  // Why: rays from two frames meet somewhere wrong without a sign of it.
  it('drops the rays of the open point and keeps the line', () => {
    const state = run([...pointActions(A), ray1, ray2, openRaysDropped()]);
    expect(state.open).toBeNull();
    expect(shape(state)).toEqual(['p2']);
  });

  // Why: undo is the way old rays could come back in after all. The last
  // finished point then goes as a whole, and no press does nothing.
  it('undo then takes back a whole point, never old rays', () => {
    const moved = run([...triangle, ray1, ray2, openRaysDropped()]);
    const undone = run([stepUndone()], moved);
    expect(undone.open).toBeNull();
    expect(shape(undone)).toEqual(['p2 p3']);
  });

  it('goes on with a retake, without its rays', () => {
    const state = run([
      ...triangle,
      retakeStarted({ pointId: 'p3' }),
      ray1,
      openRaysDropped(),
    ]);
    expect(state.open).toMatchObject({ id: 'p3', isRetake: true, rays: [] });
  });

  // Why: the reset of the origin itself is never recorded, so on a replay
  // only the ray after it tells that the frame moved.
  it('a ray from another frame drops the rays before it by itself', () => {
    const [late] = raysAt(A, { frame: 7 });
    const state = run([
      ray1,
      ray2,
      rayFired({ ray: late!, completesPoint: false }),
    ]);
    expect(state.open!.rays).toEqual([late]);
  });

  // Why: a stop or a leave in the middle of a point must end cleanly, and
  // the line can be gone on with.
  it.each([measuringLeft(), endSession()])('$type drops an open point', (a) => {
    const state = run([...pointActions(A), ray1, a]);
    expect(state.open).toBeNull();
    expect(state.activeId).toBe('m1');
    const retaken = run([retakeStarted({ pointId: 'p2' }), ray1, a], state);
    expect(retaken).toEqual(state);
    expect(run([ray1, a])).toMatchObject({ measurements: [], activeId: null });
  });
});

describe('a recording that was edited or is broken', () => {
  // Why: the actions come from a file, and one bad line must not end the
  // whole replay.
  it('changes nothing', () => {
    const state = run(triangle);
    const [good] = raysAt(A);
    const bad = [
      undefined,
      null,
      7,
      {},
      { ray: { ...good, origin: [0, 0] } },
      { ray: { ...good, direction: [0, 0, 0] } },
      { ray: { ...good, capturedAt: null } },
      { ray: { ...good, frame: 'x' } },
    ].map((payload) => ({ type: rayFired.type, payload }));
    const unknown = [retakeStarted, pointDeleted, lineReopened].flatMap(
      ({ type }) => [{ type }, { type, payload: { pointId: 'nope' } }]
    );
    expect(run([...bad, ...unknown], state)).toBe(state);
  });
});
