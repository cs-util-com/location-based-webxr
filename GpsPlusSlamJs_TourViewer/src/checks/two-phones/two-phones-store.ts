/**
 * The state of `two-phones-check.html`: the results so far, the step on
 * screen, how far the pairing is and what the page is doing. The results
 * are also kept in the browser's storage, because the person has to stop
 * Chrome in the middle of the check.
 *
 * Sidecar: `two-phones-store.ts.md`.
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";

import type { Failure, PageStorage } from "../step-page";
import {
  loadResults,
  saveResults,
  type Preparation,
  type Results,
  type Round,
  type Setup,
} from "./check-results";
import type { StepId } from "./check-steps";

export interface PageStatus {
  readonly text: string;
  readonly state: "idle" | "busy" | "done" | "error";
  /** A count ran to its end; a link lost afterwards leaves this standing. */
  readonly countDone?: true;
}

/** What the connect step shows; what became of the link is in its round. */
export interface Pairing {
  readonly phase: "idle" | "making" | "show" | "scan" | "waiting" | "over";
  /** This phone's code while it is shown. */
  readonly code: string | null;
}

export interface TwoPhonesState extends Results {
  /** `false` when the browser refused to keep them beyond this visit. */
  readonly saved: boolean;
  readonly step: StepId;
  /** `busy` while something is measured; nothing else can start then. */
  readonly status: PageStatus;
  readonly setup: Setup;
  readonly pairing: Pairing;
  /** The round whose link this page holds; gone after a reload. */
  readonly liveId: string | null;
}

const IDLE: PageStatus = { text: "", state: "idle" };
const NO_PAIRING: Pairing = { phase: "idle", code: null };

const initialState: TwoPhonesState = {
  preparations: [],
  rounds: [],
  failures: [],
  saved: true,
  step: "ready",
  status: IDLE,
  setup: { role: null, network: null, change: "none" },
  pairing: NO_PAIRING,
  liveId: null,
};

const slice = createSlice({
  name: "twoPhonesCheck",
  initialState,
  reducers: {
    stepShown: (s, a: PayloadAction<StepId>) => ({
      ...s,
      step: a.payload,
      status: IDLE,
    }),
    statusChanged: (s, a: PayloadAction<PageStatus>) => ({
      ...s,
      status: a.payload,
    }),
    setupChanged: (s, a: PayloadAction<Partial<Setup>>) => ({
      ...s,
      setup: { ...s.setup, ...a.payload },
    }),
    prepared: (s, a: PayloadAction<Preparation>) => ({
      ...s,
      preparations: [...s.preparations, a.payload],
    }),
    pairingChanged: (s, a: PayloadAction<Pairing>) => ({
      ...s,
      pairing: a.payload,
    }),
    roundBegun: (s, a: PayloadAction<Round>) => ({
      ...s,
      rounds: [...s.rounds, a.payload],
      liveId: a.payload.id,
      pairing: { phase: "making" as const, code: null },
    }),
    roundReplaced: (s, a: PayloadAction<Round>) => ({
      ...s,
      rounds: s.rounds.map((r) => (r.id === a.payload.id ? a.payload : r)),
    }),
    failureAdded: (s, a: PayloadAction<Failure>) => ({
      ...s,
      failures: [...s.failures, a.payload],
    }),
    saveTried: (s, a: PayloadAction<boolean>) => ({ ...s, saved: a.payload }),
  },
});

export const {
  stepShown,
  statusChanged,
  setupChanged,
  prepared,
  pairingChanged,
  roundBegun,
  roundReplaced,
  failureAdded,
} = slice.actions;

export const liveRound = (s: TwoPhonesState): Round | undefined =>
  s.rounds.find((r) => r.id === s.liveId);

/** After a reload the page goes on where Chrome was stopped. */
function firstStep({ preparations, rounds }: Results): StepId {
  if (rounds.length > 0) return "connect";
  return preparations.length > 0 ? "setup" : "ready";
}

export function createTwoPhonesStore(storage: PageStorage) {
  const loaded = loadResults(storage);
  const store = configureStore({
    reducer: slice.reducer,
    preloadedState: {
      ...initialState,
      ...loaded,
      step: firstStep(loaded),
      setup: loaded.rounds.at(-1)?.setup ?? initialState.setup,
    },
  });
  let kept = store.getState();
  store.subscribe(() => {
    const now = store.getState();
    if (
      now.rounds === kept.rounds &&
      now.preparations === kept.preparations &&
      now.failures === kept.failures
    ) {
      return;
    }
    kept = now;
    store.dispatch(slice.actions.saveTried(saveResults(storage, now)));
  });
  return store;
}

export type TwoPhonesStore = ReturnType<typeof createTwoPhonesStore>;
