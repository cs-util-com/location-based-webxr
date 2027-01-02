/**
 * Why these tests matter: this decides what a tap opens and when the shutter
 * offers to close an area. The wrong hit edits the wrong point.
 */
import { describe, expect, it } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  areaClosed,
  measurementsReducer,
} from 'gps-plus-slam-app-framework/state/measurements-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import { pointActions } from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import { targetAt } from './target';

const MARKS: Vector3[] = [
  [0, 0, -5],
  [3, 0, -5],
  [3, 2, -5],
];
/** Looks straight on: 100 px per metre, x to the right (east in NUE), y up. */
const toScreen = ([, up, east]: Vector3) => ({ x: east * 100, y: -up * 100 });
const viewOf = (isClosed: boolean) =>
  selectMeasurementsView({
    measurements: [
      ...MARKS.flatMap((mark) => pointActions(mark)),
      ...(isClosed ? [areaClosed()] : []),
    ].reduce(
      measurementsReducer,
      measurementsReducer(undefined, { type: 'start' })
    ),
  });
const hit = (x: number, y: number, isClosed = false) =>
  targetAt(viewOf(isClosed), toScreen, { x, y }, 24);

describe('targetAt', () => {
  it('finds a point and says whether it is the first or the last', () => {
    expect(hit(10, 5)).toEqual({
      kind: 'point',
      id: 'p2',
      isFirst: true,
      isLast: false,
    });
    expect(hit(300, -200)).toMatchObject({ id: 'p4', isLast: true });
    // A finished shape has no first point to come back to.
    expect(hit(0, 0, true)).toMatchObject({ id: 'p2', isFirst: false });
  });

  it('finds a length away from its points, with less reach', () => {
    const segment = { kind: 'segment', fromId: 'p2', toId: 'p3' };
    expect(hit(150, 18)).toEqual(segment);
    expect(hit(150, 21)).toBeNull();
  });

  it('finds an area at its middle', () => {
    expect(hit(200, -67, true)).toEqual({ kind: 'shape', id: 'm1' });
    expect(hit(200, -67)).toBeNull();
  });

  it('hits nothing behind the camera', () => {
    expect(targetAt(viewOf(true), () => null, { x: 0, y: 0 }, 24)).toBeNull();
  });
});
