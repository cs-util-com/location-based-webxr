/**
 * The note about official survey points below the status pill: how many
 * marks are shown, whose data it is, what not to do, and how the loading
 * stands.
 *
 * Mounted only when the page was opened with `?surveyPoints=1`, and shown
 * only while a recording runs. It has no control and lets taps through.
 *
 * @see survey-points-note.ts.md
 */
import type { RecorderStore } from '../state/recorder-store';
import {
  selectSurveyPoints,
  type SurveyPointsState,
} from '../state/survey-points-slice';
import { MAX_SHOWN_POINTS } from '../survey-points/nearest-survey-points';
import type { SurveyPointSource } from '../survey-points/survey-point-source';

const WARNING = 'Do not dig, do not move a mark, do not enter private land.';
const FAILED =
  'Survey points could not be loaded. The recording is not affected.';

interface SurveyPointsNoteText {
  /** Shown while points are held; null without. */
  readonly marks: string | null;
  readonly warning: string | null;
  readonly status: string | null;
}

function countText(count: number): string {
  if (count > MAX_SHOWN_POINTS) {
    return `The nearest ${MAX_SHOWN_POINTS} official boundary marks.`;
  }
  return `${count} official boundary mark${count === 1 ? '' : 's'} nearby.`;
}

function statusText(state: SurveyPointsState): string | null {
  switch (state.phase) {
    case 'idle':
      return null;
    case 'loading':
      // A retry says nothing new until it succeeds.
      return state.attempts > 1 ? FAILED : 'Loading survey points...';
    case 'failed':
      return FAILED;
    case 'uncovered':
      return 'No survey points available for this area.';
    case 'ready':
      if (state.incomplete) {
        return 'Not all marks of this area could be loaded.';
      }
      // The bounds reach beyond the state, where the register has nothing.
      return state.points.length === 0
        ? 'No boundary marks here in this register.'
        : null;
  }
}

function surveyPointsNoteText(
  state: SurveyPointsState,
  credit: string
): SurveyPointsNoteText {
  const held = state.points.length > 0;
  return {
    marks: held ? `${countText(state.points.length)} ${credit}` : null,
    warning: held ? WARNING : null,
    status: statusText(state),
  };
}

export interface SurveyPointsNoteDeps {
  readonly store: RecorderStore;
  readonly hud: HTMLElement;
  readonly sources: readonly SurveyPointSource[];
}

/** Adds the note to the HUD; the returned function removes it. */
export function mountSurveyPointsNote({
  store,
  hud,
  sources,
}: SurveyPointsNoteDeps): () => void {
  const note = document.createElement('div');
  note.id = 'survey-points-note';
  const lines = {
    marks: document.createElement('p'),
    warning: document.createElement('p'),
    status: document.createElement('p'),
  };
  lines.status.setAttribute('role', 'status');
  note.append(lines.marks, lines.warning, lines.status);
  hud.append(note);

  let rendered: SurveyPointsState | null = null;
  const render = (): void => {
    const state = store.getState();
    const surveyPoints = selectSurveyPoints(state);
    if (surveyPoints !== rendered) {
      rendered = surveyPoints;
      const credit =
        sources.find((s) => s.id === surveyPoints.sourceId)?.credit ?? '';
      const text = surveyPointsNoteText(surveyPoints, credit);
      for (const key of ['marks', 'warning', 'status'] as const) {
        lines[key].textContent = text[key] ?? '';
        lines[key].hidden = text[key] === null;
      }
    }
    const empty = lines.marks.hidden && lines.status.hidden;
    note.hidden = empty || !state.recording.isRecording;
  };
  render();
  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    note.remove();
  };
}
