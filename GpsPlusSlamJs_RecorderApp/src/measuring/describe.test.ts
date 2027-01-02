/**
 * Why these tests matter: these are the words a person takes a number home
 * with. A size without its name, or without its doubt, is a wrong size.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  areaClosed,
  lineFinished,
  measurementsReducer,
  retakeStarted,
} from 'gps-plus-slam-app-framework/state/measurements-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import { pointActions } from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import { cardContent, describeMeasurement } from './describe';

const SQUARE: Vector3[] = [
  [0, 0, -5],
  [2, 0, -5],
  [2, 0, -6],
  [0, 0, -6],
];
const [A, B, C, D] = SQUARE as [Vector3, Vector3, Vector3, Vector3];
const line = (...marks: Vector3[]) => marks.flatMap((m) => pointActions(m));
const viewAfter = (...actions: UnknownAction[]) =>
  selectMeasurementsView({
    measurements: actions.reduce(
      measurementsReducer,
      measurementsReducer(undefined, { type: 'start' })
    ),
  });
const describeAfter = (...actions: UnknownAction[]) =>
  describeMeasurement(viewAfter(...actions).measurements[0]!);

describe('describeMeasurement', () => {
  it('gives a line its total length', () => {
    expect(describeAfter(...line(A, B, C), lineFinished())).toEqual({
      title: 'Line of 3 points',
      value: '3.00 m',
      note: '',
      rows: [],
    });
    expect(describeAfter(...line(A, B)).title).toBe('Line');
  });

  it('names which size of an area it gives', () => {
    expect(describeAfter(...line(...SQUARE), areaClosed())).toMatchObject({
      title: 'Level area, from above',
      value: '2.00 m²',
      rows: [
        ['Area of the surface', '2.00 m²'],
        ['Length around', '6.00 m'],
      ],
    });
    const wall = SQUARE.map(([x, , z]): Vector3 => [x, -z - 5, -5]);
    expect(describeAfter(...line(...wall), areaClosed()).title).toBe(
      'Area of the surface'
    );
  });

  it('says when a number cannot be trusted', () => {
    const later = pointActions(C, { frame: 1 });
    expect(describeAfter(...line(A, B), ...later).note).toMatch(/^Not certain/);
    const lifted: Vector3 = [0, 0.8, -6];
    expect(describeAfter(...line(A, B, C, lifted), areaClosed()).note).toMatch(
      /not lie in one flat surface/
    );
    const crossed = describeAfter(
      ...line(...SQUARE),
      areaClosed(),
      retakeStarted({ pointId: 'p5' }),
      ...line([3, 0, -5.5])
    );
    expect(crossed.value).toBeNull();
    expect(crossed.note).toMatch(/crosses itself/);
  });
});

describe('cardContent', () => {
  const actions = (view: ReturnType<typeof viewAfter>, id: string) =>
    cardContent({ kind: 'point', id }, view)!.buttons.map((b) => b.action);

  // Why: closing on any other point would make another shape than meant.
  it('offers to close an area on the first point only', () => {
    const view = viewAfter(...line(A, B, C));
    expect(actions(view, 'p2')).toEqual([
      'close-area',
      'retake-point',
      'delete-point',
    ]);
    expect(actions(view, 'p3')).toEqual(['retake-point', 'delete-point']);
    expect(actions(viewAfter(...line(A, B)), 'p2')).not.toContain('close-area');
    const crossed = viewAfter(...line(A, C, B, D));
    expect(actions(crossed, 'p2')).not.toContain('close-area');
    expect(cardContent({ kind: 'point', id: 'p2' }, crossed)!.note).toMatch(
      /cannot be an area/
    );
  });

  it('gives a length its height difference and level distance', () => {
    const view = viewAfter(...line(A, [0, 3, -9]));
    const card = { kind: 'segment', fromId: 'p2', toId: 'p3' } as const;
    expect(cardContent(card, view)).toMatchObject({
      title: 'Length',
      value: '5.00 m',
      rows: [
        ['Height difference', '3.00 m'],
        ['Level distance', '4.00 m'],
      ],
    });
  });

  it('marks a weak point', () => {
    const view = viewAfter(...pointActions(A, { count: 5, arcDeg: 20 }));
    expect(cardContent({ kind: 'point', id: 'p2' }, view)!.note).toMatch(
      /^About ± \d+ cm, a weak point\.$/
    );
  });

  // Why: an undo can take away what the card is about.
  it('is gone when its subject is gone', () => {
    const view = viewAfter();
    expect(cardContent({ kind: 'point', id: 'p2' }, view)).toBeNull();
    expect(cardContent({ kind: 'shape', id: 'm1' }, view)).toBeNull();
    expect(
      cardContent({ kind: 'segment', fromId: 'p2', toId: 'p3' }, view)
    ).toBeNull();
    expect(cardContent(null, view)).toBeNull();
  });
});
