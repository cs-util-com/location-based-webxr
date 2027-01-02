/**
 * Why these tests matter: these are the numbers the person reads. They must
 * be right for known marks, and doubtful where the tracking moved.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { combineReducers, type UnknownAction } from '@reduxjs/toolkit';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-js';
import {
  arSpaceCorrectionReducer,
  relocalizationObserved,
} from './ar-space-correction-slice';
import { bellCurve, turnedBy } from '../test-utils/aim-rays';
import { distance } from '../utils/spacing';
import { dot, sub, unitOf } from '../utils/vector3';
import { pointActions, raysAt } from '../test-utils/measuring-rays';
import {
  areaClosed,
  lineFinished,
  measurementsReducer,
  rayFired,
  retakeStarted,
} from './measurements-slice';
import { selectMeasurementsView, type SegmentView } from './measurements-view';

const CORNERS: Vector3[] = [
  [0, 1, -3],
  [2, 1, -3],
  [2, 1, -4],
  [0, 1, -4],
];

/** The two slices the view reads, as any app's store holds them. */
const reduce = combineReducers({
  measurements: measurementsReducer,
  arSpaceCorrection: arSpaceCorrectionReducer,
});
const stateAfter = (...actions: UnknownAction[]) =>
  actions.reduce(reduce, reduce(undefined, { type: 'start' }));

const viewAfter = (...actions: UnknownAction[]) =>
  selectMeasurementsView(stateAfter(...actions));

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
    const state = stateAfter(...pointActions(CORNERS[0]!));
    const first = selectMeasurementsView(state);
    const same = reduce(state, { type: 'something/else' });
    expect(selectMeasurementsView(same)).toBe(first);
    const finished = reduce(state, lineFinished());
    expect(selectMeasurementsView(finished)).not.toBe(first);
  });

  describe('the error of a length', () => {
    /** Both ends shot from 2 m, three rays over a little more than 10
     *  degrees, looking along -z. */
    const near = { fromM: 2, arcDeg: 10.5 };
    const START: Vector3 = [0, 1, 0];
    const lengthTo = (...end: Vector3): SegmentView => {
      const view = viewAfter(
        ...pointActions(START, near),
        ...pointActions(end, near)
      );
      return view.active!.segments[0]!;
    };

    // Why: a width measured from the front is good to a few centimetres even
    // when nobody could say how far away it is.
    it('is small across the view and large along it', () => {
      const across = lengthTo(1.87, 1, 0);
      const along = lengthTo(0, 1, -1.87);
      expect(across.lengthM).toBeCloseTo(1.87, 6);
      expect(along.lengthM).toBeCloseTo(1.87, 6);
      expect(across.errorM).toBeLessThan(0.03);
      expect(along.errorM).toBeGreaterThan(0.25);
    });

    // Why: it may only be more exact than the two points taken at their
    // worst, whatever way the length runs.
    it('is never larger than both points at their worst', () => {
      const metres = fc.double({ min: -3, max: 3, noNaN: true });
      fc.assert(
        fc.property(fc.tuple(metres, metres, metres), (end) => {
          const view = viewAfter(
            ...pointActions(START, near),
            ...pointActions(end, { fromM: 3, arcDeg: 40 })
          );
          const [a, b] = view.active!.points;
          const { errorM } = view.active!.segments[0]!;
          expect(errorM).toBeGreaterThan(0);
          expect(errorM).toBeLessThanOrEqual(
            Math.hypot(a!.errorM, b!.errorM) * (1 + 1e-6)
          );
        }),
        { numRuns: 50 }
      );
    });

    // Why: over few degrees the depth of both ends is open, which tilts a
    // short line and makes it longer. Read along the true line instead of the
    // measured one, "10 cm ± 2 cm" would hold in a third of the tries.
    it.each([0.05, 0.1, 0.5, 1.87])('holds for a length of %f m', (lengthM) => {
      const random = bellCurve(3);
      const shaky = (mark: Vector3): UnknownAction[] =>
        raysAt(mark, { ...near, arcDeg: 12, count: 4 }).map((ray, i) =>
          rayFired({
            ray: {
              ...ray,
              origin: ray.origin.map(
                (v) => v + 0.01 * random()
              ) as unknown as Vector3,
              direction: turnedBy(
                ray.direction,
                0.3 * random(),
                0.3 * random()
              ),
            },
            completesPoint: i === 3,
          })
        );
      const segments = Array.from(
        { length: 200 },
        () =>
          viewAfter(...shaky(START), ...shaky([lengthM, 1, 0])).active!
            .segments[0]
      ).filter((s) => s !== undefined);
      const kept = segments.filter(
        (s) => Math.abs(s.lengthM - lengthM) <= s.errorM
      );
      expect(segments.length).toBeGreaterThan(150);
      expect(kept.length / segments.length).toBeGreaterThan(0.9);
    });

    // Why: a relocalization turns the points. An error that kept its old
    // direction would swap the good and the bad one.
    it('turns with its points', () => {
      const end: Vector3 = [1.87, 1, 0];
      const quarter = Math.SQRT1_2;
      const turn = relocalizationObserved({
        t: 2000,
        tLast: 1990,
        lastPose: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
        tPrev: null,
        prevPose: null,
        newPose: { position: [0, 1, 0], rotation: [0, quarter, 0, quarter] },
      });
      const view = viewAfter(
        ...pointActions(START, near),
        ...pointActions(end, near),
        turn
      );
      const [segment] = view.active!.segments;
      const before = lengthTo(...end);
      const wayOf = (s: SegmentView) => unitOf(sub(s.to, s.from));
      expect(Math.abs(dot(wayOf(segment!), wayOf(before)))).toBeLessThan(0.01);
      expect(segment!.errorM).toBeCloseTo(before.errorM, 6);
    });
  });
});
