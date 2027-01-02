/**
 * Why these tests matter: the button that opens the 3D view is drawn from this
 * slice. A late answer for a recording that was left must not put "could not
 * be opened" on the next recording's page.
 */
import type { UnknownAction } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import {
  endPageReducer,
  replayNotOpened,
  replayOpened,
  replayOpening,
  selectEndPage,
} from './end-page-slice';

const run = (...actions: UnknownAction[]) =>
  actions.reduce(endPageReducer, endPageReducer(undefined, { type: 'init' }))
    .replay;

describe('endPage slice', () => {
  it('goes from opening to open or failed, and allows another try', () => {
    expect(run()).toBe('idle');
    expect(run(replayOpening())).toBe('opening');
    expect(run(replayOpening(), replayOpened())).toBe('idle');
    expect(run(replayOpening(), replayNotOpened())).toBe('failed');
    expect(run(replayOpening(), replayNotOpened(), replayOpening())).toBe(
      'opening'
    );
  });

  it('ignores an answer nobody waits for', () => {
    expect(run(replayNotOpened())).toBe('idle');
    expect(run(replayOpening(), replayNotOpened(), replayOpened())).toBe(
      'failed'
    );
  });

  it('reads as idle where the store has no slice', () => {
    expect(selectEndPage({}).replay).toBe('idle');
  });
});
