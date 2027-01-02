/**
 * Why these tests matter: pages that show a recording take its lengths from
 * here. They must be those the person saw while recording, lie where the
 * photos are, and no file may break the page.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-js';
import { CAPTURE_ACTION, selectWalkCaptures } from '../ar/walk-captures';
import { pointActions, rayFrom, raysAt } from '../test-utils/measuring-rays';
import { distance } from '../utils/spacing';
import { addScaled, angleBetweenDeg, sub } from '../utils/vector3';
import { relocalizationObserved } from './ar-space-correction-slice';
import {
  areaClosed,
  lineFinished,
  pointDeleted,
  rayFired,
} from './measurements-slice';
import {
  measurementsInPhotoFrame,
  measurementsOfRecording,
} from './recording-measurements';
import { endSession, startSession } from './recording-slice';

const [A, B, C, D] = [
  [0, 1, -3],
  [2, 1, -3],
  [2, 1, -4],
  [0, 1, -4],
] as [Vector3, Vector3, Vector3, Vector3];
const NOTHING = { frame: 'odometry-nue', measurements: [] };

/** A recording as it comes back from its files. */
const recorded = (...actions: UnknownAction[]): UnknownAction[] =>
  JSON.parse(
    JSON.stringify([
      startSession({ contextTag: 'T', sessionName: 's', startTime: 0 }),
      ...actions,
      endSession(),
    ])
  ) as UnknownAction[];
const read = (...actions: UnknownAction[]) =>
  measurementsOfRecording(recorded(...actions));

/** The phone believes from 2000 on that it is 3 m further to the right. */
const jumpRight = relocalizationObserved({
  t: 2000,
  tLast: 1990,
  lastPose: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
  tPrev: null,
  prevPose: null,
  newPose: { position: [3, 1, 0], rotation: [0, 0, 0, 1] },
});

describe('measurementsOfRecording', () => {
  // Why: this is all a page gets; each part is drawn or written.
  it('gives the points and lengths of a line as plain data', () => {
    const found = read(...pointActions(A), ...pointActions(B));
    expect(JSON.parse(JSON.stringify(found))).toEqual(found);
    expect(found).toEqual({
      frame: 'odometry-nue',
      measurements: [
        {
          id: 'm1',
          isClosed: false,
          points: ['p2', 'p3'].map((id) => ({
            id,
            position: [
              expect.any(Number),
              expect.any(Number),
              expect.any(Number),
            ],
            errorM: expect.any(Number),
            isWeak: false,
            capturedAt: 1000,
          })),
          segments: [
            {
              fromId: 'p2',
              toId: 'p3',
              lengthM: expect.closeTo(2, 6),
              errorM: expect.any(Number),
            },
          ],
        },
      ],
    });
    const [a] = found.measurements[0]!.points;
    expect(distance(a!.position, webxrToNUE(A))).toBeLessThan(1e-6);
  });

  // Why: one number is shown for an area, so it has to be the one that fits:
  // a floor from above, a wall by its surface.
  it('names an area by the size that fits it', () => {
    const wall: Vector3[] = [A, B, [2, 4, -3], [0, 4, -3]];
    const found = read(
      ...[A, B, C, D].flatMap((mark) => pointActions(mark)),
      areaClosed(),
      ...wall.flatMap((mark) => pointActions(mark)),
      areaClosed()
    );
    const [floor, side] = found.measurements;
    expect(floor).toMatchObject({ isClosed: true });
    expect(floor!.segments).toHaveLength(4);
    expect(floor!.areaM2).toBeCloseTo(2, 6);
    expect(side!.areaM2).toBeCloseTo(6, 6);
  });

  // Why: the size of an outline that crosses itself is a wrong number that
  // looks like a right one.
  it('gives no size for an area that crosses itself', () => {
    const [crossed] = read(
      ...[A, C, B, D].flatMap((mark) => pointActions(mark)),
      areaClosed()
    ).measurements;
    expect(crossed!.isClosed).toBe(true);
    expect(crossed).not.toHaveProperty('areaM2');
  });

  // Why: a deleted or unfinished point is none the person wanted to keep.
  it('gives what was left at the end of the recording', () => {
    const found = read(
      ...pointActions(A),
      ...pointActions(B),
      pointDeleted({ pointId: 'p2' }),
      lineFinished(),
      ...pointActions(C).slice(0, 2)
    );
    expect(
      found.measurements.map(({ points }) => points.map((p) => p.id))
    ).toEqual([['p3']]);
  });

  // Why: a length over a move of the tracking is a guess and must not look
  // like the others; a point from before it has to move along.
  it('carries points over a relocalization and marks the length', () => {
    const [m] = read(
      ...pointActions(A),
      jumpRight,
      ...pointActions([B[0] + 3, B[1], B[2]], { frame: 1, capturedAt: 3000 })
    ).measurements;
    expect(m!.segments[0]!.lengthM).toBeCloseTo(2, 6);
    expect(m!.segments[0]!.isUncertain).toBe(true);
    const now = webxrToNUE([A[0] + 3, A[1], A[2]]);
    expect(distance(m!.points[0]!.position, now)).toBeLessThan(1e-6);
  });

  // Why: nearly every recording that exists has no measurement at all.
  it('gives an empty list without measurements', () => {
    expect(measurementsOfRecording([])).toEqual(NOTHING);
    expect(read()).toEqual(NOTHING);
  });

  // Why: rays that meet nowhere make a line without a point, and there is
  // nothing a page could draw of it.
  it('leaves out a measurement without a place', () => {
    const [ray] = raysAt(A);
    expect(read(rayFired({ ray: ray!, completesPoint: true }))).toEqual(
      NOTHING
    );
  });

  // Why: one damaged file in the zip must not take the other lengths away.
  it('passes over a broken action and keeps the rest', () => {
    const good = recorded(...pointActions(A), ...pointActions(B));
    const broken = [null, 7, 'x', {}, { type: 3 }, { type: rayFired.type }];
    const mixed = good.flatMap((action, i) => [
      broken[i % broken.length],
      action,
    ]) as UnknownAction[];
    expect(measurementsOfRecording(mixed)).toEqual(
      measurementsOfRecording(good)
    );
    expect(measurementsOfRecording(broken as UnknownAction[])).toEqual(NOTHING);
  });

  // Why: a damaged relocalization carries a good point out of all numbers.
  it.each([1e200, 1.7e308])('leaves out a place at %f m', (far) => {
    const { payload } = jumpRight;
    const broken = relocalizationObserved({
      ...payload,
      lastPose: { ...payload.lastPose, position: [-far, 0, 0] },
      newPose: { ...payload.newPose, position: [far, 0, 0] },
    });
    const marks = [A, B, C].flatMap((mark) => pointActions(mark));
    expect(read(...marks, areaClosed(), broken)).toEqual(NOTHING);
  });

  // Why: the page draws whatever comes back, and a place that is no number
  // breaks a whole 3D view.
  it('gives finite numbers or nothing, whatever a file holds', () => {
    const wild = fc.double({ noNaN: true, noDefaultInfinity: true });
    const place = fc.tuple(wild, wild, wild);
    const pose = fc.record({
      position: place,
      rotation: fc.constant([0, 0, 0, 1]),
    });
    const number = fc.oneof(fc.constantFrom(0, 1, 1000, 2000), wild);
    const action = fc.oneof(
      fc.record({
        type: fc.constant(rayFired.type),
        payload: fc.record({
          ray: fc.record({
            origin: place,
            direction: place,
            capturedAt: number,
            frame: fc.constantFrom(0, 1),
          }),
          completesPoint: fc.boolean(),
        }),
      }),
      fc.record({
        type: fc.constant(relocalizationObserved.type),
        payload: fc.record({
          t: number,
          tLast: fc.constant(-1),
          lastPose: pose,
          tPrev: fc.constant(null),
          prevPose: fc.constant(null),
          newPose: pose,
        }),
      }),
      fc
        .tuple(fc.constantFrom(0, 30, 60), fc.boolean())
        .map(([turn, completesPoint]) =>
          rayFired({ ray: rayFrom(A, turn), completesPoint })
        ),
      fc.constant(areaClosed()),
      fc.anything()
    );
    fc.assert(
      fc.property(fc.array(action, { maxLength: 30 }), (list) => {
        const found = measurementsOfRecording(list as UnknownAction[]);
        // JSON turns what is no finite number into null.
        expect(JSON.parse(JSON.stringify(found))).toEqual(found);
      }),
      { numRuns: 500 }
    );
  });
});

describe('moveRay', () => {
  const marks = [A, B, C, D].flatMap((mark) => pointActions(mark));
  const actions = recorded(...marks, areaClosed());

  // Why: a page without corrected photo positions moves nothing, and must get
  // exactly what one that never asks for a move gets.
  it('changes nothing where each ray stays', () => {
    expect(measurementsOfRecording(actions, { moveRay: (ray) => ray })).toEqual(
      measurementsOfRecording(actions)
    );
  });

  // Why: photo positions are corrected in raw WebXR, the frame of the rays.
  // A line has to go the same way as they, or it stands beside its thing.
  it('moves every point like the rays, and keeps the lengths', () => {
    const by: Vector3 = [0.3, -0.1, 0.5];
    const turned = ([x, y, z]: Vector3): Vector3 => [z, y, -x];
    const moved = measurementsInPhotoFrame(
      measurementsOfRecording(actions, {
        moveRay: ({ origin, direction }) => ({
          origin: addScaled(turned(origin), by),
          direction: turned(direction),
        }),
      })
    ).measurements[0]!;
    expect(moved.points).toHaveLength(4);
    [A, B, C, D].forEach((mark, i) => {
      const there = addScaled(turned(mark), by);
      expect(distance(moved.points[i]!.position, there)).toBeLessThan(1e-6);
    });
    const [kept] = measurementsOfRecording(actions).measurements;
    expect(moved.areaM2).toBeCloseTo(kept!.areaM2!, 6);
    moved.segments.forEach(({ lengthM, errorM }, i) => {
      expect(lengthM).toBeCloseTo(kept!.segments[i]!.lengthM, 6);
      expect(errorM).toBeCloseTo(kept!.segments[i]!.errorM, 6);
    });
  });
});

describe('measurementsInPhotoFrame', () => {
  /** A photo taken at `from`, looking straight ahead (-z). */
  const photo = (from: Vector3): UnknownAction => ({
    type: CAPTURE_ACTION,
    payload: {
      imageFile: 'images/1.jpg',
      position: from,
      rotation: [0, 0, 0, 1],
      width: 4,
      height: 3,
      capturedAt: 1000,
    },
  });
  /** How far off its middle the photo sees the place. */
  const offMiddleDeg = (actions: UnknownAction[], place: Vector3): number => {
    const found = selectWalkCaptures(actions, '', new Set(['images/1.jpg']));
    if (found.kind === 'refused') throw new Error(found.reason);
    return angleBetweenDeg(sub(place, found.captures[0]!.position), [0, 0, -1]);
  };

  // Why: a page draws the lines over photos and splats, which are in raw
  // WebXR. In the other frame a line would stand turned by a quarter.
  it('puts a point where a photo of it looks', () => {
    const actions = recorded(photo([2, 1, 0]), ...pointActions(B));
    const found = measurementsOfRecording(actions);
    const shown = measurementsInPhotoFrame(found);
    expect(shown.frame).toBe('webxr');
    const [point] = shown.measurements[0]!.points;
    expect(distance(point!.position, B)).toBeLessThan(1e-6);
    expect(offMiddleDeg(actions, point!.position)).toBeLessThan(1e-4);
    const [inNue] = found.measurements[0]!.points;
    expect(offMiddleDeg(actions, inNue!.position)).toBeGreaterThan(30);
  });

  // Why: only the places change frame; a length is the same in both.
  it('keeps everything but the places', () => {
    const found = read(
      ...[A, B, C, D].flatMap((mark) => pointActions(mark)),
      areaClosed()
    );
    const [before] = found.measurements;
    const [after] = measurementsInPhotoFrame(found).measurements;
    expect(after).toEqual({
      ...before,
      points: before!.points.map((p) => ({
        ...p,
        position: expect.any(Array),
      })),
    });
  });

  // Why: this is as far as it goes: after a relocalization the places
  // fit the photos taken since.
  it('fits the photos taken after a relocalization', () => {
    const [m] = measurementsInPhotoFrame(
      read(...pointActions(A), jumpRight)
    ).measurements;
    expect(
      distance(m!.points[0]!.position, [A[0] + 3, A[1], A[2]])
    ).toBeLessThan(1e-6);
  });
});
