/**
 * Loads the survey points around the user while a recording runs: a store
 * listener that watches the last GPS fix, asks the area's source for the
 * fix's cell and dispatches the result into the `surveyPoints` slice.
 *
 * Nothing in the recording waits for it, and every error ends in the slice.
 *
 * @see wire-survey-point-loading.ts.md
 */
import { selectGpsPositions } from 'gps-plus-slam-app-framework/state/app-selectors';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { GpsPoint } from 'gps-plus-slam-app-framework/core';
import type { RecorderStore } from '../state/recorder-store';
import { followRecordings } from '../state/recording-counter';
import {
  areaUncovered,
  loadAborted,
  loadFailed,
  loadStarted,
  loadSucceeded,
  selectSurveyPoints,
  type SurveyPointsState,
} from '../state/survey-points-slice';
import { cellAt, hasWalkedOut, requestBox } from './request-cell';
import {
  SurveyPointAnswerError,
  sourceFor,
  type SurveyPointSource,
} from './survey-point-source';
import { latLonToUtm, type UtmPosition } from './utm';

const log = createLogger('SurveyPoints');

/** A worse fix can name the wrong cell. */
const MAX_FIX_ACCURACY_M = 100;
/** For all requests of a cell together. The slowest box took 2 s over a
 *  fixed line; the rest is room for a slow mobile network. Not tried
 *  outdoors yet. */
const TIME_LIMIT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 60_000;

export interface SurveyPointLoadingDeps {
  readonly store: RecorderStore;
  readonly sources: readonly SurveyPointSource[];
  readonly fetchImpl: typeof fetch;
  /** Epoch ms. */
  readonly now: () => number;
}

/** Starts watching; the returned function ends it and any request. */
export function wireSurveyPointLoading(
  deps: SurveyPointLoadingDeps
): () => void {
  return followRecordings(deps.store, (store) => attach({ ...deps, store }));
}

function attach({
  store,
  sources,
  fetchImpl,
  now,
}: SurveyPointLoadingDeps): () => void {
  let lastFix: GpsPoint | undefined;
  let running: AbortController | null = null;

  const abort = (): void => {
    const controller = running;
    if (!controller) return;
    running = null;
    controller.abort();
    store.dispatch(loadAborted());
  };

  const load = async (
    source: SurveyPointSource,
    cell: string
  ): Promise<void> => {
    // The old cell's request goes without `loadAborted`: `loadStarted`
    // names the new cell in one step.
    running?.abort();
    const controller = new AbortController();
    running = controller;
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(), TIME_LIMIT_MS);
    let result: Parameters<typeof store.dispatch>[0];
    try {
      store.dispatch(loadStarted({ sourceId: source.id, cell, at: now() }));
      const answer = await Promise.race([
        source.load(requestBox(cell), { fetchImpl, signal }),
        rejectOnAbort(signal),
      ]);
      result = loadSucceeded({ cell, ...answer });
    } catch (err) {
      result = loadFailed({ cell });
      if (running === controller) log.warn(`Load failed: ${faultOf(err)}`);
    } finally {
      clearTimeout(timer);
    }
    // Aborted, or another cell is loading by now.
    if (running !== controller) return;
    running = null;
    store.dispatch(result);
  };

  const onFix = (fix: GpsPoint): void => {
    if (!((fix.latLongAccuracy ?? Infinity) <= MAX_FIX_ACCURACY_M)) return;
    const position = { lat: fix.latitude, lon: fix.longitude };
    const source = sourceFor(position, sources);
    const state = selectSurveyPoints(store.getState());
    if (!source) {
      if (state.phase === 'uncovered') return;
      abort();
      store.dispatch(areaUncovered());
      return;
    }
    const at = latLonToUtm(position, source.zone);
    const cell = dueCell(state, source.id, at, now());
    if (cell === null) return;
    load(source, cell).catch((err: unknown) => {
      // Another subscriber of the store threw at the result.
      log.warn(`Result not delivered: ${faultOf(err)}`);
    });
  };

  const onStoreChange = (): void => {
    const state = store.getState();
    if (!state.recording.isRecording) {
      abort();
      return;
    }
    const fix = selectGpsPositions(state).at(-1);
    if (!fix || fix === lastFix) return;
    lastFix = fix;
    onFix(fix);
  };

  const unsubscribe = store.subscribe(() => {
    // Redux calls this inside the dispatch that records a fix: a throw
    // would reach the recording.
    try {
      onStoreChange();
    } catch (err) {
      log.warn(`Loading skipped: ${faultOf(err)}`);
    }
  });
  return () => {
    unsubscribe();
    abort();
  };
}

/** The cell to ask for now, or null. */
function dueCell(
  state: SurveyPointsState,
  sourceId: string,
  at: UtmPosition,
  now: number
): string | null {
  const { cell, phase, attempts, lastAttemptAt } = state;
  if (cell === null || state.sourceId !== sourceId || hasWalkedOut(cell, at)) {
    return cellAt(sourceId, at);
  }
  const retry =
    phase === 'failed' &&
    attempts < MAX_ATTEMPTS &&
    now - (lastAttemptAt ?? 0) >= RETRY_AFTER_MS;
  return retry ? cell : null;
}

/** A source that hangs, for example while it reads a body, must not outlive
 *  the time limit. */
function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => reject(new DOMException('aborted', 'AbortError')),
      { once: true }
    );
  });
}

/** What may be logged about an error: the log becomes part of the
 *  recording, and a foreign message can hold the address. */
function faultOf(err: unknown): string {
  if (err instanceof SurveyPointAnswerError) return err.message;
  return err instanceof Error ? err.name : 'unknown';
}
