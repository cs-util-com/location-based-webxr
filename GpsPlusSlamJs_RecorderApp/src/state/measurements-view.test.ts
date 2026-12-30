/**
 * Why these tests matter: these are the numbers the person reads. They must
 * be right for known marks, and doubtful where the tracking moved.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { distance } from 'gps-plus-slam-app-framework/utils/spacing';
import { createSurveyPointTestStore } from '../test-utils/survey-point-store';
import { pointActions, raysAt } from '../test-utils/measuring-rays';
import {
  areaClosed,
  lineFinished,
  rayFired,
  retakeStarted,
} from './measurements-slice';
import { selectMeasurementsView } from './measurements-view';

const CORNERS: Vector3[] = [
  [0, 1, -3],
  [2, 1, -3],
  [2, 1, -4],
  [0, 1, -4],
];

function viewAfter(...actions: UnknownAction[]) {
  const store = createSurveyPointTestStore();
  actions.forEach((action) => store.dispatch(action));
  return selectMeasurementsView(store.getState());
}

/** The phone believes from `t` on that it is 3 m further to the right. */
const jumpRight = (t: number) =>
  relocalizationObserved({
    t,
    tLast: t - 10,
    lastPose: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
    tPrev: null,
    prevPose: null,
    newPose: { position: [3, 1, 0], rotation: [0, 0, 0, 1] },
  });

describe('selectMeasurementsView', () => {
  // Why: length, level distance and height are three different numbers, and
  // the frame change must not turn or mirror them.
  it('gives the length, level distance and height of a segment', () => {
    const view = viewAfter(
      ...pointActions([1, 0, -3]),
      ...pointActions([4, 2, -7])
    );
    const [segment] = view.active!.segments;
    expect(segment!.lengthM).toBeCloseTo(Math.hypot(3, 2, 4), 6);
    expect(segment!.levelM).toBeCloseTo(5, 6);
    expect(segment!.heightM).toBeCloseTo(2, 6);
    expect(segment!.isUncertain).toBe(false);
    expect(segment!.errorM).toBeGreaterThan(0.05);
    const place = view.active!.points[0]!.position;
    expect(distance(place, webxrToNUE([1, 0, -3]))).toBeLessThan(1e-6);
  });

  it('gives the size of a closed area and the length around it', () => {
    const marks = CORNERS.flatMap((mark) => pointActions(mark));
    const [area] = viewAfter(...marks, areaClosed()).measurements;
    expect(area!.area).toMatchObject({ headline: 'level', crosses: false });
    expect(area!.area!.levelM2).toBeCloseTo(2, 6);
    expect(area!.totalM).toBeCloseTo(6, 6);
    expect(area!.segments).toHaveLength(4);
  });

  // Why: the button must not offer an area that has no size.
  it('says why a line cannot be closed', () => {
    const [a, b, c, d] = CORNERS.map((mark) => pointActions(mark));
    expect(viewAfter(...a!, ...b!).closeProblem).toBe('few-points');
    expect(viewAfter(...a!, ...b!, ...c!).closeProblem).toBeNull();
    expect(viewAfter(...a!, ...b!, ...c!, a![0]!).closeProblem).toBe(
      'open-point'
    );
    expect(viewAfter(...a!, ...c!, ...b!, ...d!).closeProblem).toBe('crosses');
  });

  // Why: a weak point looks as exact as any other unless it is marked.
  it('marks a weak point and a point that is measured again', () => {
    const weak = pointActions(CORNERS[0]!, { count: 5, arcDeg: 20 });
    const view = viewAfter(...weak, retakeStarted({ pointId: 'p2' }));
    expect(view.active!.points[0]).toMatchObject({
      isWeak: true,
      isRetaken: true,
    });
    expect(view.open).toMatchObject({ isRetake: true, rays: [] });
  });

  // Why: without the correction the length would be wrong by the whole jump
  // and the mark would stand beside its place.
  it('carries a point over a relocalization and marks the length', () => {
    const [a, b] = [CORNERS[0]!, CORNERS[1]!];
    const seenLater: Vector3 = [b[0] + 3, b[1], b[2]];
    const view = viewAfter(
      ...pointActions(a),
      jumpRight(2000),
      ...pointActions(seenLater, { frame: 1, capturedAt: 3000 })
    );
    const [segment] = view.active!.segments;
    expect(segment!.lengthM).toBeCloseTo(2, 6);
    expect(segment!.isUncertain).toBe(true);
    expect(view.active!.isUncertain).toBe(true);
    const from = webxrToNUE([a[0] + 3, a[1], a[2]]);
    expect(distance(segment!.from, from)).toBeLessThan(1e-6);
  });

  // Why: a recording that was edited may hold rays that meet nowhere; the
  // rest of the line must still show.
  it('leaves out a finished point whose rays do not meet', () => {
    const [ray] = raysAt(CORNERS[1]!);
    const view = viewAfter(
      ...pointActions(CORNERS[0]!),
      rayFired({ ray: ray!, completesPoint: true }),
      ...pointActions(CORNERS[2]!)
    );
    expect(view.active!.points.map((p) => p.id)).toEqual(['p2', 'p4']);
    expect(view.active!.segments).toHaveLength(1);
  });

  // Why: every listener asks for this at 60 frames a second.
  it('is worked out once for the same state', () => {
    const store = createSurveyPointTestStore();
    pointActions(CORNERS[0]!).forEach((action) => store.dispatch(action));
    const first = selectMeasurementsView(store.getState());
    store.dispatch({ type: 'something/else' });
    expect(selectMeasurementsView(store.getState())).toBe(first);
    store.dispatch(lineFinished());
    expect(selectMeasurementsView(store.getState())).not.toBe(first);
  });
});
