/**
 * Why these tests matter: this text leaves the app. Whoever reads it has
 * neither the picture nor the person who measured.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  areaClosed,
  lineFinished,
  measurementsReducer,
} from '../state/measurements-slice';
import { selectMeasurementsView } from '../state/measurements-view';
import { pointActions } from '../test-utils/measuring-rays';
import { measurementList, measurementsAsText } from './measurement-list';

const A: Vector3 = [0, 0, -4];
const B: Vector3 = [2, 0, -4];
const C: Vector3 = [2, 0, -5];
const line = (...marks: Vector3[]) => marks.flatMap((m) => pointActions(m));
const listAfter = (...actions: UnknownAction[]) =>
  measurementList(
    selectMeasurementsView({
      measurements: actions.reduce(
        measurementsReducer,
        measurementsReducer(undefined, { type: 'start' })
      ),
    })
  );

describe('measurementList', () => {
  it('writes lines and areas with their names and numbers', () => {
    const items = listAfter(
      ...line(A, [0, 3, -8]),
      lineFinished(),
      ...line(A, B, C),
      lineFinished(),
      ...line(A, B, C),
      areaClosed()
    );
    expect(measurementsAsText(items).split('\n')).toEqual([
      'Measurements',
      '1. Line: 5.00 m',
      '   Height difference: 3.00 m',
      '   Level distance: 4.00 m',
      expect.stringMatching(/^ {3}About ± \d+ cm\.$/),
      '2. Line of 3 points: 3.00 m',
      '   Parts: 2.00 m, 1.00 m',
      '3. Level area, from above: 1.00 m²',
      '   Area of the surface: 1.00 m²',
      '   Length around: 5.24 m',
      '   Sides: 2.00 m, 1.00 m, 2.24 m',
    ]);
  });

  // Why: a number that is passed on without its doubt becomes a fact.
  it('marks what is weak or not certain', () => {
    const [item] = listAfter(
      ...line(A, B),
      ...pointActions(C, { frame: 1, count: 5, arcDeg: 20 })
    );
    expect(item!.details).toEqual([
      'Parts: 2.00 m, 1.00 m (weak, not certain)',
      'A weak point is in it, so it is less exact.',
      'Not certain: the view jumped in between.',
    ]);
  });

  it('leaves out what has no size', () => {
    expect(listAfter()).toEqual([]);
    expect(listAfter(...line(A), pointActions(B)[0]!)).toEqual([]);
  });
});
