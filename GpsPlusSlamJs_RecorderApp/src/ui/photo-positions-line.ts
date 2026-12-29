/**
 * The line directly under the title of the summary that tells how the exact
 * photo positions are coming along. Pure wording plus the few DOM writes.
 *
 * @see photo-positions-line.ts.md
 */

import {
  selectPhotoPositions,
  type PhotoPositionsState,
  type WithPhotoPositions,
} from '../state/photo-positions-slice';
import { getRequiredElement } from '../utils/dom-helpers';
import { SAVING_LABEL } from './session-export-view';

interface PhotoPositionsLine {
  readonly text: string;
  /** How far the bar is, 0 to 1; null without one. */
  readonly bar: number | null;
  readonly skip: boolean;
}

/** What the line shows, or null for no line. */
function describePhotoPositions(
  s: PhotoPositionsState
): PhotoPositionsLine | null {
  switch (s.phase) {
    case 'off':
      return null;
    case 'running':
      return {
        text:
          s.pieces > 1
            ? `Improving photo positions, piece ${s.piece} of ${s.pieces}`
            : 'Improving photo positions',
        bar: s.fraction,
        skip: true,
      };
    case 'saving':
      return { text: SAVING_LABEL, bar: null, skip: false };
    case 'done':
      return { text: 'Photo positions improved', bar: null, skip: false };
    case 'kept':
      return { text: 'Kept the recorded positions', bar: null, skip: false };
    case 'failed':
      return {
        text: 'The zip may not be whole. Save it again with Share. The recording is still stored in this browser.',
        bar: null,
        skip: false,
      };
  }
}

/** Draws the line now and on every change; `onSkip` hears its button. Returns
 *  what takes it off the page's events again. */
export function wirePhotoPositionsLine(
  store: {
    getState(): WithPhotoPositions;
    subscribe(listener: () => void): () => void;
  },
  onSkip: () => void
): () => void {
  const line = getRequiredElement('summary-positions');
  const text = getRequiredElement('summary-positions-text');
  const track = getRequiredElement('summary-positions-track');
  const bar = getRequiredElement('summary-positions-bar');
  const skip = getRequiredElement<HTMLButtonElement>('btn-skip-positions');
  let drawn: PhotoPositionsState | null = null;
  const render = (): void => {
    const state = selectPhotoPositions(store.getState());
    if (state === drawn) return;
    drawn = state;
    const view = describePhotoPositions(state);
    // Never `display: none`: a screen reader may miss the first text of a
    // status that was not on the page before. Empty, it takes no room.
    line.dataset.phase = state.phase;
    // Written only when it changes: a screen reader reads each write.
    const words = view?.text ?? '';
    if (text.textContent !== words) text.textContent = words;
    const percent = Math.round((view?.bar ?? 0) * 100);
    track.classList.toggle('hidden', view === null || view.bar === null);
    track.setAttribute('aria-valuenow', String(percent));
    bar.style.width = `${percent}%`;
    const canSkip = view?.skip === true;
    // The button takes the focus along when it goes, back to the page's top.
    if (!canSkip && document.activeElement === skip) {
      text.focus({ preventScroll: true });
    }
    skip.classList.toggle('hidden', !canSkip);
  };
  render();
  skip.addEventListener('click', onSkip);
  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    skip.removeEventListener('click', onSkip);
  };
}
