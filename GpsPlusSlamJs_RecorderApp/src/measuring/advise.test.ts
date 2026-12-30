/**
 * Why these tests matter: a person who has never measured is led by these
 * words alone. Each state has to name the one thing to do next.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import { measurePoint } from 'gps-plus-slam-app-framework/utils/measured-point';
import {
  lineFinished,
  measurementsReducer,
  rayFired,
  retakeStarted,
  type MeasuredRay,
} from '../state/measurements-slice';
import { selectMeasurementsView } from '../state/measurements-view';
import { pointActions, rayFrom } from '../test-utils/measuring-rays';
import { advise, type Target } from './advise';
import { readAim } from './aim';
import { doesPointEnd } from './point-end';

const MARK: Vector3 = [0, 1, 0];
const from = (deg: number, mark = MARK): MeasuredRay => rayFrom(mark, deg);

const stateAfter = (actions: readonly UnknownAction[]) =>
  actions.reduce(
    measurementsReducer,
    measurementsReducer(undefined, { type: 'start' })
  );
const viewAfter = (...actions: UnknownAction[]) =>
  selectMeasurementsView({ measurements: stateAfter(actions) });

/** One point shot from these places; each ray ends it when the app would. */
function shoot(...rays: MeasuredRay[]): UnknownAction[] {
  return rays.map((ray, i) => {
    const soFar = rays.slice(0, i + 1);
    const completesPoint = doesPointEnd(measurePoint(soFar), soFar.length);
    return rayFired({ ray, completesPoint });
  });
}

function adviceAt(
  actions: UnknownAction[],
  here: MeasuredRay | null,
  target: Target | null = null
) {
  const view = viewAfter(...actions);
  return advise({
    view,
    aim: readAim(view.open, here),
    target,
    isLost: here === null,
  });
}

const line = (...marks: Vector3[]) => marks.flatMap((m) => pointActions(m));
const SQUARE: Vector3[] = [
  [0, 1, 0],
  [1, 1, 0],
  [1, 1, 1],
  [0, 1, 1],
];
const point = (over: Partial<Extract<Target, { kind: 'point' }>>): Target => ({
  kind: 'point',
  id: 'p2',
  isFirst: false,
  isLast: false,
  ...over,
});

describe('advise', () => {
  // Why: this is the order a first visitor is led through.
  it('leads from the first shot to the next point', () => {
    const steps = [
      adviceAt([], from(0)),
      adviceAt(shoot(from(0)), from(1)),
      adviceAt(shoot(from(0)), from(26)),
      adviceAt(shoot(from(0), from(26)), from(27)),
      adviceAt(shoot(from(0), from(26)), from(57)),
      adviceAt(shoot(from(0), from(25), from(60)), from(60)),
    ];
    expect(steps.map((s) => [s.text, s.shutter.kind])).toEqual([
      ['Aim at a corner or an edge', 'ready'],
      ['Now step to the side', 'wait'],
      ['Good place. Shoot the same spot', 'ready'],
      ['Further to the side', 'wait'],
      ['Good place. Shoot the same spot', 'ready'],
      ['Aim at the next point', 'ready'],
    ]);
    expect(steps[1]!.side).toBe('both');
    expect(steps[3]!.side).toBe('right');
  });

  // Why: whoever took one big step stands where the second shot was. A third
  // one from there would confirm a wrong aim instead of finding it.
  it('asks for another place after two shots far apart', () => {
    const two = shoot(from(0), from(60));
    expect(adviceAt(two, from(60))).toMatchObject({
      text: 'Now from another place',
      shutter: { kind: 'wait' },
      side: 'both',
    });
    expect(adviceAt(two, from(30)).shutter.kind).toBe('ready');
  });

  // Why: the shutter must not stay on "Shoot" once more shots are refused.
  it('says what to do with shots that do not match', () => {
    const wrong = [0, 40, 20].map((deg, i) =>
      from(deg, i === 2 ? [0.9, 1.9, 0] : MARK)
    );
    // From the same place again nobody can tell which shot missed.
    const conflict = (deg: number) => adviceAt(shoot(...wrong), from(deg));
    expect(conflict(20)).toMatchObject({
      text: 'The shots do not match',
      detail: 'Shoot the spot from another place, or undo.',
      shutter: { kind: 'wait' },
      side: 'both',
    });
    expect(conflict(70)).toMatchObject({
      text: 'The shots do not match',
      shutter: { kind: 'ready' },
    });
    const six = [
      ...wrong,
      ...[-30, 10, 55].map((d, i) => from(d, [i - 2, i, 0])),
    ];
    const open = six.map((ray) => rayFired({ ray, completesPoint: false }));
    expect(adviceAt(open, from(20)).shutter).toEqual({
      kind: 'undo',
      label: 'Undo shot',
    });
  });

  it('takes back a shot that meets the others behind the phone', () => {
    const away = { ...from(40), direction: [1, 0, 0.2] as Vector3 };
    expect(adviceAt(shoot(from(0), away), from(40))).toMatchObject({
      text: 'These shots do not meet',
      shutter: { kind: 'undo' },
    });
  });

  // Why: a shot at another spot is the most common mistake.
  it('asks back to the spot when the crosshair left it', () => {
    const aside = { ...from(25), direction: [1, 0, -1] as Vector3 };
    expect(adviceAt(shoot(from(-25), from(0)), aside)).toMatchObject({
      text: 'Aim at the same spot',
      shutter: { kind: 'aside' },
    });
  });

  // Why: the third shot is not enough when one misses a little; the person
  // has to know that the point is fine and one more is all it takes.
  it('asks for one more shot when three agree less closely', () => {
    const rays = [-30, 0, 30].map((deg, i) =>
      from(deg, i === 1 ? [0, 1.12, 0] : MARK)
    );
    const advice = adviceAt(shoot(...rays), from(50));
    expect(advice.text).toBe('Good. One more shot');
    expect(advice.detail).toMatch(/^About ± \d+ cm\. /);
    expect(advice.shutter.kind).toBe('ready');
    // The place of the third shot would only repeat it.
    const same = adviceAt(shoot(...rays), from(30));
    expect(same.detail).toMatch(/another place/);
    expect(same.shutter.kind).toBe('wait');
  });

  it('waits while the view is lost', () => {
    expect(adviceAt(shoot(from(0)), null)).toMatchObject({
      text: 'View lost',
      shutter: { kind: 'off' },
    });
  });

  it('asks for the same point again on a retake', () => {
    const retake = [...line(MARK), retakeStarted({ pointId: 'p2' })];
    expect(adviceAt(retake, from(0)).text).toBe('Aim at this point again');
  });

  // Why: closing must be offered where the person points at the first point,
  // and never for an outline that has no size.
  it('offers the area back at the first point', () => {
    const [a, b, c, d] = SQUARE as [Vector3, Vector3, Vector3, Vector3];
    const first = point({ isFirst: true });
    expect(adviceAt(line(a, b, c), from(0), first).shutter.kind).toBe('close');
    expect(adviceAt(line(a, b), from(0), first).shutter.kind).toBe('ready');
    expect(adviceAt(line(a, c, b, d), from(0), first)).toMatchObject({
      text: 'This outline crosses itself',
      shutter: { kind: 'ready' },
    });
  });

  // Why: the most common measurement is a line of two points, and its end
  // must not hide behind the editing of the point just made.
  it('offers one quiet action, the end of the line first', () => {
    const action = (actions: UnknownAction[], target: Target | null) =>
      adviceAt(actions, from(0), target).extra?.action;
    const two = line(MARK, [1, 1, 0]);
    const segment = { kind: 'segment', fromId: 'p2', toId: 'p3' } as const;
    expect(action(two, point({ isLast: true }))).toBe('finish-line');
    expect(action(two, segment)).toBe('finish-line');
    expect(action(two, point({ isFirst: true }))).toBe('edit-point');
    expect(action(line(MARK), null)).toBeUndefined();
    const done = [...two, lineFinished()];
    expect(action(done, null)).toBeUndefined();
    expect(action(done, segment)).toBe('details');
    expect(adviceAt(done, from(0)).text).toBe('Aim at the start of a new line');
  });
});
