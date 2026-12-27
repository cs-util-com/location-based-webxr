/**
 * Why these tests matter: the reducer decides which points the user sees
 * when answers come late, fail or belong to an area already left.
 */
import { describe, expect, it } from 'vitest';
import {
  areaUncovered,
  loadAborted,
  loadFailed,
  loadStarted,
  loadSucceeded,
  surveyPointsReducer,
  type SurveyPointsState,
} from './survey-points-slice';

type Action = Parameters<typeof surveyPointsReducer>[1];

const POINT = { id: 'DEXX000000000G01', lat: 50, lon: 9, markCode: 1000 };
const started = (cell: string, at = 1) =>
  loadStarted({ sourceId: 'x', cell, at });
const succeeded = (cell: string, points = [POINT]) =>
  loadSucceeded({ cell, points, incomplete: true });

const run = (...actions: Action[]): SurveyPointsState =>
  actions.reduce<SurveyPointsState>(
    surveyPointsReducer,
    surveyPointsReducer(undefined, { type: 'init' })
  );

describe('the surveyPoints slice', () => {
  // Why: the note and the retry rule read these fields.
  it('goes from idle through loading to ready', () => {
    expect(run()).toMatchObject({ phase: 'idle', cell: null, points: [] });
    expect(run(started('x/0/0', 7))).toMatchObject({
      phase: 'loading',
      sourceId: 'x',
      cell: 'x/0/0',
      attempts: 1,
      lastAttemptAt: 7,
    });
    expect(run(started('x/0/0'), succeeded('x/0/0'))).toMatchObject({
      phase: 'ready',
      points: [POINT],
      incomplete: true,
    });
  });

  // Why: three attempts are allowed per cell; a new cell starts over.
  it('counts attempts per cell', () => {
    const twice = [started('x/0/0'), loadFailed({ cell: 'x/0/0' })];
    expect(run(...twice, started('x/0/0')).attempts).toBe(2);
    expect(run(...twice, started('x/200/0')).attempts).toBe(1);
  });

  // Why: an aborted request can still answer; it must not overwrite the
  // points of the cell the user is in now.
  it('drops an answer and a failure for another cell', () => {
    const before = run(started('x/200/0'));
    expect(surveyPointsReducer(before, succeeded('x/0/0'))).toBe(before);
    expect(surveyPointsReducer(before, loadFailed({ cell: 'x/0/0' }))).toBe(
      before
    );
  });

  // Why: the user walks on among the old points while the next box loads or
  // fails.
  it('keeps the points while loading and after a failure', () => {
    const ready = [started('x/0/0'), succeeded('x/0/0'), started('x/200/0')];
    expect(run(...ready).points).toEqual([POINT]);
    const failed = run(...ready, loadFailed({ cell: 'x/200/0' }));
    expect(failed).toMatchObject({ phase: 'failed', points: [POINT] });
  });

  // Why: points of an area the user left are wrong where nothing is known.
  it('clears the points in an area without a source', () => {
    expect(
      run(started('x/0/0'), succeeded('x/0/0'), areaUncovered())
    ).toMatchObject({
      phase: 'uncovered',
      points: [],
      cell: null,
      attempts: 0,
      incomplete: false,
    });
  });

  // Why: without this the next fix in the same cell would find the cell
  // "being loaded" or its attempts used up, and never load.
  it('forgets the cell and its attempts on an abort', () => {
    expect(run(started('x/0/0'), loadAborted())).toMatchObject({
      phase: 'idle',
      cell: null,
      attempts: 0,
    });
    expect(
      run(
        started('x/0/0'),
        succeeded('x/0/0'),
        started('x/200/0'),
        loadAborted()
      )
    ).toMatchObject({ phase: 'ready', cell: null, points: [POINT] });
  });

  // Why: an abort is dispatched whenever a recording ends; without a
  // running load it must change nothing.
  it('ignores an abort when nothing loads', () => {
    const ready = run(started('x/0/0'), succeeded('x/0/0'));
    expect(surveyPointsReducer(ready, loadAborted())).toBe(ready);
  });
});
