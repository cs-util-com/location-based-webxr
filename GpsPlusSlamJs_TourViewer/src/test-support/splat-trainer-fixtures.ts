/**
 * Test-only: a splat trainer page store at a given point of a run, with
 * the plan, census and judgements the slice, property and page tests share.
 */
import { configureStore } from "@reduxjs/toolkit";

import {
  MEMORY_RAN_OUT,
  type WindowJudgement,
} from "../splat-trainer/trainer-adapter.js";
import {
  currentWindow,
  initialTrainerPageState,
  trainerPageActions as A,
  trainerPageReducer,
  type TrainerPageState,
} from "../splat-trainer/trainer-page-slice.js";
import type { NewStretch } from "../splat-trainer/trainer-page-slice.js";
import type { PlannedWindow } from "../splat-trainer/window-plan.js";
import {
  TRAINER_DEFAULTS,
  type TrainerSettings,
} from "../splat-trainer/trainer-defaults.js";

/** The page's settings with pieces so short that a test's walk, which takes
 *  long to build, has several. */
export const SHORT_PIECES: TrainerSettings = {
  ...TRAINER_DEFAULTS,
  windowM: 30,
  overlapFraction: 0.25,
};

/** `stepGain`: how many times the first version's steps a sharper one gets. */
export const plan = (
  n: number,
  stepGain = 2.5,
): (PlannedWindow & NewStretch)[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `w${i}`,
    index: i,
    fromM: i * 30,
    toM: (i + 1) * 30,
    frames: 5,
    stepGain,
    holdouts: 1,
    window: {
      segment: 0,
      core: [0, 1, 2, 3, 4].map((f) => i * 5 + f),
      train: [0, 1, 2, 3].map((f) => i * 5 + f),
      holdouts: [i * 5 + 4],
      tooFewHoldouts: true,
      tooFewFrames: true,
    },
  }));

export const CENSUS = {
  frames: 40,
  skippedFrames: 0,
  otherSizeFrames: 0,
  pathM: 234,
  medianSpacingM: 6,
  frameWidth: 640,
  frameHeight: 480,
  depthSamples: 40,
};

export const judged = (
  verdict: WindowJudgement["verdict"],
): WindowJudgement => ({
  verdict,
  reasons: verdict === "good" ? [] : ["photos far apart"],
  say: "A sentence.",
});

export function storeAt(
  n = 4,
  trainer: TrainerPageState["trainer"] = "practice",
  stepGain?: number,
  linesUp = false,
) {
  const store = configureStore({
    reducer: trainerPageReducer,
    preloadedState: initialTrainerPageState(trainer, linesUp),
  });
  store.dispatch(A.probeFinished("ready"));
  store.dispatch(A.readingStarted({ id: "r1", name: "walk.zip" }));
  store.dispatch(
    A.readFinished({
      id: "r1",
      census: CENSUS,
      line: [],
      windows: plan(n, stepGain),
    }),
  );
  return store;
}

type Store = ReturnType<typeof storeAt>;

/** On the judge's side of the bars for each verdict. */
const HELD_OUT_DB = { good: 23, weak: 18, poor: 12 } as const;

/** Ends the stretch that trains without a splat: out of memory, unless `over`
 *  has a judgement of its own. */
export function failCurrent(
  store: Store,
  over: Partial<Parameters<typeof A.windowFinished>[0]> = {},
) {
  const cur = currentWindow(store.getState());
  if (cur === undefined) throw new Error("nothing is training");
  store.dispatch(
    A.windowFinished({
      id: cur.id,
      attempt: cur.attempt,
      outcome: "failed",
      metrics: null,
      judgement: MEMORY_RAN_OUT,
      trainingS: 20,
      ...(over.judgement === undefined ? { memoryRanOut: true } : {}),
      ...over,
    }),
  );
}

export function finishCurrent(
  store: Store,
  verdict: WindowJudgement["verdict"] = "good",
) {
  const cur = currentWindow(store.getState());
  if (cur === undefined) throw new Error("nothing is training");
  store.dispatch(
    A.windowFinished({
      id: cur.id,
      attempt: cur.attempt,
      outcome: "finished",
      metrics: {
        atCameraDb: 29,
        heldOutDb: HELD_OUT_DB[verdict],
        photosUsed: cur.frames,
      },
      judgement: judged(verdict),
      trainingS: 60,
    }),
  );
}

/** A store whose run is done, every stretch good. */
export function sharperStoreAt(
  n: number,
  stepGain?: number,
  linesUp?: boolean,
) {
  const store = storeAt(n, "practice", stepGain, linesUp);
  store.dispatch(A.trainingStarted());
  for (let i = 0; i < n; i++) finishCurrent(store);
  return store;
}

type SharperEnd = Parameters<typeof A.sharperFinished>[0];

/** Ends the sharper version that trains, well unless `over` says otherwise. */
export function finishSharper(store: Store, over: Partial<SharperEnd> = {}) {
  const { current, run } = store.getState().sharpen;
  store.dispatch(
    A.sharperFinished({
      id: current ?? "w0",
      run,
      outcome: "finished",
      metrics: { atCameraDb: 29.4, heldOutDb: 23.3, photosUsed: 5 },
      judgement: judged("good"),
      trainingS: 150,
      ...over,
    }),
  );
}
