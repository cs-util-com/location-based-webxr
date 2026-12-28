// @vitest-environment jsdom
/**
 * Why these tests matter: the line is all a person sees of minutes of work on
 * their phone, and the only place that tells them when the zip needs saving
 * again. It runs on the page's own HTML.
 */
import { readFileSync } from 'node:fs';
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  photoPositionsEnded,
  photoPositionsProgressed,
  photoPositionsReducer,
  photoPositionsSaving,
  photoPositionsStarted,
} from '../state/photo-positions-slice';
import { wirePhotoPositionsLine } from './photo-positions-line';

const html = readFileSync('index.html', 'utf8');
const get = (id: string) => document.getElementById(id)!;
const shown = (id: string) => !get(id).classList.contains('hidden');

function setup() {
  const store = configureStore({
    reducer: { photoPositions: photoPositionsReducer },
  });
  const onSkip = vi.fn();
  const dispose = wirePhotoPositionsLine(store, onSkip);
  const at = (piece: number, pieces: number, fraction: number) =>
    store.dispatch(
      photoPositionsProgressed({ sessionName: 'a', piece, pieces, fraction })
    );
  const line = () => ({
    text: get('summary-positions-text').textContent,
    bar: shown('summary-positions-track')
      ? get('summary-positions-bar').style.width
      : null,
    skip: shown('btn-skip-positions'),
  });
  return { store, onSkip, dispose, at, line };
}

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    'text/html'
  ).body.innerHTML;
});

describe('the photo positions line', () => {
  it('stands directly under the title, hidden until something runs', () => {
    const t = setup();
    expect(shown('summary-positions')).toBe(false);
    const title = document.querySelector('#session-summary-panel h1');
    expect(title?.nextElementSibling).toBe(get('summary-positions'));
    t.store.dispatch(photoPositionsStarted('a'));
    expect(shown('summary-positions')).toBe(true);
  });

  it('shows the piece and the bar, with Skip', () => {
    const t = setup();
    t.store.dispatch(photoPositionsStarted('a'));
    // The number of pieces is not known yet.
    expect(t.line()).toEqual({
      text: 'Improving photo positions',
      bar: '0%',
      skip: true,
    });
    t.at(2, 5, 0.5);
    expect(t.line()).toEqual({
      text: 'Improving photo positions, piece 2 of 5',
      bar: '30%',
      skip: true,
    });
    expect(get('summary-positions-track').getAttribute('aria-valuenow')).toBe(
      '30'
    );
  });

  it('does not count a single piece', () => {
    const t = setup();
    t.store.dispatch(photoPositionsStarted('a'));
    t.at(1, 1, 0.5);
    expect(t.line().text).toBe('Improving photo positions');
  });

  it.each([
    ['done', 'Photo positions improved'],
    ['kept', 'Kept the recorded positions'],
    ['failed', expect.stringMatching(/Save it again with Share.*still stored/)],
  ] as const)('says how it ended: %s', (phase, text) => {
    const t = setup();
    t.store.dispatch(photoPositionsStarted('a'));
    t.store.dispatch(photoPositionsSaving('a'));
    expect(t.line()).toEqual({
      text: 'Saving, a moment',
      bar: null,
      skip: false,
    });
    t.store.dispatch(photoPositionsEnded({ sessionName: 'a', phase }));
    expect(t.line()).toEqual({ text, bar: null, skip: false });
  });

  it('hears Skip until it is taken off', () => {
    const t = setup();
    get('btn-skip-positions').click();
    expect(t.onSkip).toHaveBeenCalledOnce();
    t.dispose();
    get('btn-skip-positions').click();
    t.store.dispatch(photoPositionsStarted('a'));
    expect(t.onSkip).toHaveBeenCalledOnce();
    expect(shown('summary-positions')).toBe(false);
  });
});
