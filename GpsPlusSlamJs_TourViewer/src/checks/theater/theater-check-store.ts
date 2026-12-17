/**
 * The state of `theater-check.html`: the results so far, the step on screen
 * and what it is doing. The results are also kept in the browser's storage,
 * so they survive a reload.
 *
 * Sidecar: `theater-check-store.ts.md`.
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import {
  loadRuns,
  saveRuns,
  type CheckRun,
  type MeasuredStep,
} from "./check-results";
import { STEPS, type StepId } from "./check-steps";

interface TheaterCheckStatus {
  readonly text: string;
  readonly state: "idle" | "busy" | "done" | "error";
}

export interface TheaterCheckState {
  /** Every attempt, in order. */
  readonly runs: readonly CheckRun[];
  /** `false` when the browser refused to keep the runs beyond this visit. */
  readonly saved: boolean;
  readonly step: StepId;
  /** `busy` while a step runs; nothing else can be started then. */
  readonly status: TheaterCheckStatus;
}

const IDLE: TheaterCheckStatus = { text: "", state: "idle" };

const initialState: TheaterCheckState = {
  runs: [],
  saved: true,
  step: STEPS[0]!.id,
  status: IDLE,
};

const slice = createSlice({
  name: "theaterCheck",
  initialState,
  reducers: {
    stepShown: (s, a: PayloadAction<StepId>) => ({
      ...s,
      step: a.payload,
      status: IDLE,
    }),
    statusChanged: (s, a: PayloadAction<TheaterCheckStatus>) => ({
      ...s,
      status: a.payload,
    }),
    runAdded: (s, a: PayloadAction<CheckRun>) => ({
      ...s,
      runs: [...s.runs, a.payload],
    }),
    /** Sets the answer of the newest run of the step. */
    answered(s, a: PayloadAction<{ step: MeasuredStep; answer: string }>) {
      const newest = s.runs.filter((r) => r.step === a.payload.step).at(-1);
      if (newest !== undefined) newest.answer = a.payload.answer;
    },
    saveTried: (s, a: PayloadAction<boolean>) => ({ ...s, saved: a.payload }),
  },
});

export const { stepShown, statusChanged, runAdded, answered } = slice.actions;

export const newestRun = (
  state: TheaterCheckState,
  step: StepId,
): CheckRun | undefined => state.runs.filter((r) => r.step === step).at(-1);

/** After a reload the page goes on with the first step without a result. */
function firstOpenStep(runs: readonly CheckRun[]): StepId {
  const open = STEPS.find(
    (step) =>
      step.id !== "prepare" &&
      !step.optional &&
      !runs.some((run) => run.step === step.id),
  );
  return (runs.length === 0 ? STEPS[0]! : (open ?? STEPS[0]!)).id;
}

export function createTheaterCheckStore(
  storage: Pick<Storage, "getItem" | "setItem">,
) {
  const loaded = loadRuns(storage);
  const store = configureStore({
    reducer: slice.reducer,
    preloadedState: {
      ...initialState,
      runs: loaded,
      step: firstOpenStep(loaded),
    },
  });
  let { runs } = store.getState();
  store.subscribe(() => {
    const now = store.getState().runs;
    if (now === runs) return;
    runs = now;
    store.dispatch(slice.actions.saveTried(saveRuns(storage, runs)));
  });
  return store;
}
