// @vitest-environment jsdom
/**
 * Why these tests matter: the note is the only place that credits the
 * source, warns against digging and tells an outage from an empty area.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  createSurveyPointTestStore,
  startTestRecording,
} from '../test-utils/survey-point-store';
import type { RecorderStore } from '../state/recorder-store';
import {
  areaUncovered,
  loadFailed,
  loadStarted,
  loadSucceeded,
} from '../state/survey-points-slice';
import { createNwSurveyPointSource } from '../survey-points/alkis-wfs-source';
import { mountSurveyPointsNote } from './survey-points-note';

const CREDIT = 'Source: Geobasis NRW, dl-de/zero-2.0';
const WARNING = 'Do not dig, do not move a mark, do not enter private land.';
const FAILED =
  'Survey points could not be loaded. The recording is not affected.';

let store: RecorderStore;
let dispose: () => void;

const note = () => document.getElementById('survey-points-note')!;
/** The lines a user sees. */
const lines = () =>
  note().hidden
    ? []
    : [...note().children]
        .filter((line) => !(line as HTMLElement).hidden)
        .map((line) => line.textContent);
const start = (cell: string) =>
  store.dispatch(loadStarted({ sourceId: 'nw', cell, at: 0 }));
const load = (cell: string, count: number, incomplete = false) => {
  start(cell);
  const points = Array.from({ length: count }, (_, i) => ({
    id: `DEXX${String(i).padStart(12, '0')}`,
    lat: 51,
    lon: 7,
    markCode: 1000,
  }));
  store.dispatch(loadSucceeded({ cell, points, incomplete }));
};

beforeEach(() => {
  document.head.innerHTML = `<style>${readFileSync('styles/app.css', 'utf-8')}</style>`;
  document.body.innerHTML = '<div id="hud"><div id="hud-pill"></div></div>';
  store = createSurveyPointTestStore();
  dispose = mountSurveyPointsNote({
    store,
    hud: document.getElementById('hud')!,
    sources: [createNwSurveyPointSource()],
  });
  startTestRecording(store);
});
afterEach(() => dispose());

describe('what the note says', () => {
  // Why: each state of the loading has its own meaning for the user.
  it('without points: one status line per state, no credit, no warning', () => {
    expect(lines()).toEqual([]);
    start('a');
    expect(lines()).toEqual(['Loading survey points...']);
    store.dispatch(loadFailed({ cell: 'a' }));
    expect(lines()).toEqual([FAILED]);
    // A retry that has not succeeded is still a failure to the user.
    start('a');
    expect(lines()).toEqual([FAILED]);
    load('b', 0);
    expect(lines()).toEqual(['No boundary marks here in this register.']);
    // An empty but cut answer does not prove the area empty.
    load('c', 0, true);
    expect(lines()).toEqual(['Not all marks of this area could be loaded.']);
    store.dispatch(areaUncovered());
    expect(lines()).toEqual(['No survey points available for this area.']);
  });

  // Why: credit and warning belong to the symbols, whatever the loading of
  // the next box does.
  it('with points: count, credit and warning stay in every state', () => {
    const held = [`2 official boundary marks nearby. ${CREDIT}`, WARNING];
    load('a', 2);
    expect(lines()).toEqual(held);
    start('b');
    expect(lines()).toEqual([...held, 'Loading survey points...']);
    store.dispatch(loadFailed({ cell: 'b' }));
    expect(lines()).toEqual([...held, FAILED]);
    load('c', 2, true);
    expect(lines()).toEqual([
      ...held,
      'Not all marks of this area could be loaded.',
    ]);
  });

  // Why: the number is what is drawn, not what is held.
  it('counts one mark, 200 marks and more than are drawn', () => {
    load('a', 1);
    expect(lines()[0]).toBe(`1 official boundary mark nearby. ${CREDIT}`);
    load('b', 200);
    expect(lines()[0]).toBe(`200 official boundary marks nearby. ${CREDIT}`);
    load('c', 201);
    expect(lines()[0]).toBe(
      `The nearest 200 official boundary marks. ${CREDIT}`
    );
  });
});

describe('where and when it shows', () => {
  // Why: the HUD also lies over the summary, where the note would cover
  // the results.
  it('is hidden outside a recording', () => {
    load('a', 2);
    expect(note().hidden).toBe(false);
    store.dispatch(endSession());
    expect(note().hidden).toBe(true);
    // The element's own display rule must not bring it back.
    expect(getComputedStyle(note()).display).toBe('none');
  });

  // Why: the HUD's children catch taps by default; this one lies over the
  // camera view and has nothing to tap.
  it('lets taps through', () => {
    load('a', 2);
    expect(getComputedStyle(note()).pointerEvents).toBe('none');
    expect(
      getComputedStyle(document.getElementById('hud-pill')!).pointerEvents
    ).toBe('auto');
  });

  it('is gone after its removal', () => {
    dispose();
    expect(document.getElementById('survey-points-note')).toBeNull();
    expect(() => load('a', 2)).not.toThrow();
  });
});
