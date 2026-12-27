/**
 * `surveyPoints` slice: the official boundary points around the user, and
 * how their loading stands.
 *
 * The rules the reducer enforces:
 * - An answer or a failure for another cell than the current one is
 *   dropped, so a late one cannot replace newer points.
 * - A failure keeps the points: the user still walks among them.
 * - `areaUncovered` clears them: they belong to an area the user left.
 * - An abort clears the cell and its attempts, so the next fix loads again.
 *
 * NOT PERSISTED: the slice prefix is not in the recorder store's persisted
 * whitelist (pinned in `recorder-store.test.ts`), so no recording holds a
 * survey point. The slice is no part of the alignment and none of the
 * user's reference points.
 *
 * @see survey-points-slice.ts.md
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SurveyPoint } from '../survey-points/survey-point-source';

export interface SurveyPointsState {
  readonly phase: 'idle' | 'loading' | 'ready' | 'failed' | 'uncovered';
  readonly sourceId: string | null;
  /** The cell the last attempt was for; null after an abort. */
  readonly cell: string | null;
  /** How often this cell was asked for. */
  readonly attempts: number;
  readonly lastAttemptAt: number | null;
  /** Every marked point of the box. */
  readonly points: readonly SurveyPoint[];
  readonly incomplete: boolean;
}

const initialState: SurveyPointsState = {
  phase: 'idle',
  sourceId: null,
  cell: null,
  attempts: 0,
  lastAttemptAt: null,
  points: [],
  incomplete: false,
};

const surveyPointsSlice = createSlice({
  name: 'surveyPoints',
  initialState,
  reducers: {
    loadStarted: (
      state,
      {
        payload: { sourceId, cell, at },
      }: PayloadAction<{ sourceId: string; cell: string; at: number }>
    ): SurveyPointsState => ({
      ...state,
      phase: 'loading',
      sourceId,
      cell,
      attempts: cell === state.cell ? state.attempts + 1 : 1,
      lastAttemptAt: at,
    }),
    loadSucceeded: (
      state,
      {
        payload: { cell, points, incomplete },
      }: PayloadAction<{
        cell: string;
        points: readonly SurveyPoint[];
        incomplete: boolean;
      }>
    ): SurveyPointsState =>
      isAwaited(state, cell)
        ? { ...state, phase: 'ready', points, incomplete }
        : state,
    loadFailed: (
      state,
      { payload: { cell } }: PayloadAction<{ cell: string }>
    ): SurveyPointsState =>
      isAwaited(state, cell) ? { ...state, phase: 'failed' } : state,
    loadAborted: (state): SurveyPointsState =>
      state.phase === 'loading'
        ? {
            ...state,
            phase: state.points.length > 0 ? 'ready' : 'idle',
            cell: null,
            attempts: 0,
          }
        : state,
    areaUncovered: (): SurveyPointsState => ({
      ...initialState,
      phase: 'uncovered',
    }),
  },
});

function isAwaited(state: SurveyPointsState, cell: string): boolean {
  return state.phase === 'loading' && state.cell === cell;
}

export const {
  loadStarted,
  loadSucceeded,
  loadFailed,
  loadAborted,
  areaUncovered,
} = surveyPointsSlice.actions;
export const surveyPointsReducer = surveyPointsSlice.reducer;

export function selectSurveyPoints(state: {
  readonly surveyPoints: SurveyPointsState;
}): SurveyPointsState {
  return state.surveyPoints;
}
