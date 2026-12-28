import type { UnknownAction } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';

import {
  photoPositionsAwaited,
  photoPositionsEnded,
  photoPositionsProgressed,
  photoPositionsReducer,
  photoPositionsSaving,
  photoPositionsStarted,
  selectSavingPositions,
} from './photo-positions-slice';

/**
 * Why these tests matter: `saving` is what stops a person from leaving while
 * the zip is written, and a late answer of the last recording must not move
 * the line of the next one.
 */

const run = (...actions: UnknownAction[]) =>
  actions.reduce(
    photoPositionsReducer,
    photoPositionsReducer(undefined, { type: 'init' })
  );
const at = (piece: number, fraction: number, sessionName = 'a') =>
  photoPositionsProgressed({ sessionName, piece, pieces: 4, fraction });
const ended = (phase: 'done' | 'kept' | 'failed', sessionName = 'a') =>
  photoPositionsEnded({ sessionName, phase });
const started = photoPositionsStarted('a');
const saving = photoPositionsSaving('a');

describe('photoPositions slice', () => {
  it('goes from running over saving to done', () => {
    expect(run(started, at(2, 0.5))).toMatchObject({
      phase: 'running',
      piece: 2,
      pieces: 4,
      fraction: 0.375,
    });
    expect(run(started, saving).phase).toBe('saving');
    expect(run(started, saving, ended('done')).phase).toBe('done');
  });

  // Why: "improved" may be said only of a zip that was written.
  it('is never done without a write', () => {
    expect(run(started, ended('done')).phase).toBe('running');
    expect(run(started, ended('kept')).phase).toBe('kept');
    expect(run(started, ended('kept'), saving).phase).toBe('kept');
    expect(run(saving).phase).toBe('off');
  });

  it('never counts down, and takes no number that is none', () => {
    const s = run(started, at(3, 0));
    for (const bad of [at(2, 0.9), at(3, NaN), at(9, 0)])
      expect(photoPositionsReducer(s, bad)).toEqual(s);
  });

  it('ignores another recording', () => {
    const s = run(started, at(1, 0.5));
    for (const late of [
      at(2, 0, 'b'),
      photoPositionsSaving('b'),
      ended('kept', 'b'),
      photoPositionsStarted('b'),
    ])
      expect(photoPositionsReducer(s, late)).toEqual(s);
  });

  // Why: the button that says it waits is drawn from this. Without a
  // calculation it would wait for nothing, and nothing would end it.
  it('is waited for only while there is a calculation', () => {
    expect(run(photoPositionsAwaited(true)).leaving).toBe(false);
    const waits = run(started, photoPositionsAwaited(true));
    expect(waits.leaving).toBe(true);
    expect(
      photoPositionsReducer(waits, photoPositionsAwaited(false)).leaving
    ).toBe(false);
  });

  it('says when nobody may leave', () => {
    expect(selectSavingPositions({ photoPositions: run(started) })).toBe(false);
    expect(
      selectSavingPositions({ photoPositions: run(started, saving) })
    ).toBe(true);
    expect(selectSavingPositions({})).toBe(false);
  });
});
