/**
 * State of the camera to AR check: the camera, the step on screen and the
 * list of tries and camera errors. The reducers hold the rules of the list.
 *
 * @see camera-to-ar-slice.ts.md
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from '@reduxjs/toolkit';

/** `stop-first`: the camera stops in the tap, then AR is requested.
 *  `stop-after`: AR is requested, the camera stops once the session is there. */
export type Way = 'stop-first' | 'stop-after';

/** One tap on Start. Times are milliseconds since the tap. */
export interface Try {
  readonly kind: 'try';
  readonly way: Way;
  readonly sessionMs: number | null;
  readonly frameMs: number | null;
  readonly poseMs: number | null;
  /** What the browser granted; null when it does not say. */
  readonly features: readonly string[] | null;
  readonly error: string | null;
  /** The person's answer; null when not asked or not answered. */
  readonly black: boolean | null;
}

export type Entry =
  Try | { readonly kind: 'camera-error'; readonly error: string };

export interface CheckState {
  readonly way: Way;
  readonly camera: 'opening' | 'asking' | 'live' | 'refused' | 'failed';
  readonly step: 'camera' | 'starting' | 'ar' | 'question';
  readonly entries: readonly Entry[];
}

const initialState: CheckState = {
  way: 'stop-first',
  camera: 'opening',
  step: 'camera',
  entries: [],
};

export const selectLastTry = (state: CheckState): Try | undefined =>
  state.entries.filter((e) => e.kind === 'try').at(-1);

/** Changes the try that runs or was the last one. */
function withLastTry(state: CheckState, change: Partial<Try>): CheckState {
  const last = selectLastTry(state);
  return {
    ...state,
    entries: state.entries.map((e) => (e === last ? { ...e, ...change } : e)),
  };
}

const slice = createSlice({
  name: 'cameraToArCheck',
  initialState,
  reducers: {
    cameraOpening: (
      state,
      { payload }: PayloadAction<{ asks: boolean }>
    ): CheckState => ({
      ...state,
      camera: payload.asks ? 'asking' : 'opening',
    }),
    cameraLive: (state): CheckState => ({ ...state, camera: 'live' }),
    cameraFailed: (
      state,
      { payload }: PayloadAction<{ refused: boolean; error: string }>
    ): CheckState => ({
      ...state,
      camera: payload.refused ? 'refused' : 'failed',
      entries: [
        ...state.entries,
        { kind: 'camera-error', error: payload.error },
      ],
    }),
    tryStarted: (state): CheckState => ({
      ...state,
      step: 'starting',
      entries: [
        ...state.entries,
        {
          kind: 'try',
          way: state.way,
          sessionMs: null,
          frameMs: null,
          poseMs: null,
          features: null,
          error: null,
          black: null,
        },
      ],
    }),
    sessionArrived: (
      state,
      {
        payload,
      }: PayloadAction<{ sessionMs: number; features: string[] | null }>
    ): CheckState => ({ ...withLastTry(state, payload), step: 'ar' }),
    firstFrame: (state, { payload: frameMs }: PayloadAction<number>) =>
      withLastTry(state, { frameMs }),
    firstPose: (state, { payload: poseMs }: PayloadAction<number>) =>
      withLastTry(state, { poseMs }),
    /** The first error of a try is its cause; later ones only follow it. */
    tryFailed: (state, { payload: error }: PayloadAction<string>) =>
      selectLastTry(state)?.error === null
        ? withLastTry(state, { error })
        : state,
    /** The question is asked only when AR was there to look at. */
    tryEnded: (state): CheckState => ({
      ...state,
      step: selectLastTry(state)?.frameMs == null ? 'camera' : 'question',
    }),
    answered: (state, { payload: black }: PayloadAction<boolean>) => ({
      ...withLastTry(state, { black }),
      step: 'camera' as const,
    }),
  },
});

export const checkActions = slice.actions;

export function createCheckStore(way: Way) {
  return configureStore({
    reducer: slice.reducer,
    preloadedState: { ...initialState, way },
  });
}
export type CheckStore = ReturnType<typeof createCheckStore>;
