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

const page = () =>
  new DOMParser().parseFromString(html, 'text/html').body.innerHTML;

beforeEach(() => {
  document.body.innerHTML = page();
});

describe('the photo positions line', () => {
  it('stands directly under the title, and is off until something runs', () => {
    const t = setup();
    expect(get('summary-positions').dataset.phase).toBe('off');
    const title = document.querySelector('#session-summary-panel h1');
    expect(title?.nextElementSibling).toBe(get('summary-positions'));
    t.store.dispatch(photoPositionsStarted('a'));
    expect(get('summary-positions').dataset.phase).toBe('running');
  });

  // Why: a screen reader may miss the first text of a status that was not on
  // the page before. The first one says that minutes of work begin.
  it('is on the page before its first text', () => {
    setup();
    for (
      let e: Element | null = get('summary-positions-text');
      e !== null && e.id !== 'session-summary-panel';
      e = e.parentElement
    )
      expect(e.classList.contains('hidden')).toBe(false);
    expect(get('summary-positions-text').textContent).toBe('');
  });

  // Why: a button that goes with the focus on it sends a keyboard or a screen
  // reader back to the top of the page.
  it('takes the focus from Skip when that goes, and only then', () => {
    const t = setup();
    t.store.dispatch(photoPositionsStarted('a'));
    get('btn-new-recording').focus();
    t.store.dispatch(photoPositionsSaving('a'));
    expect(document.activeElement).toBe(get('btn-new-recording'));

    document.body.innerHTML = page();
    const again = setup();
    again.store.dispatch(photoPositionsStarted('a'));
    get('btn-skip-positions').focus();
    again.at(1, 2, 0.5);
    expect(document.activeElement).toBe(get('btn-skip-positions'));
    again.store.dispatch(photoPositionsSaving('a'));
    expect(document.activeElement).toBe(get('summary-positions-text'));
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
    [
      'failed',
      expect.stringMatching(
        /may not be whole.*Save it again with Share.*still stored/
      ),
    ],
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
    expect(get('summary-positions').dataset.phase).toBe('off');
  });
});
