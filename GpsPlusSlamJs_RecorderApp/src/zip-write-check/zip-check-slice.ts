/**
 * State of the zip write check: the test file, the write that is under way
 * or was cut, and the rounds so far. The reducers hold the counting rules.
 *
 * @see zip-check-slice.ts.md
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from '@reduxjs/toolkit';
import type { ExpectedEntry } from './zip-check-blocks';
import type { Verdict } from './zip-check-verdict';

export const ROUNDS = 5;
export const DEFAULT_MB = 200;
export const MAX_MB = 2000;
/** A write shorter than this is over before a hand can close the browser. */
const SHORT_WRITE_MS = 5000;
/** The same for its last part alone, which has its own cue. */
const SHORT_SWAP_MS = 3000;
/** Below this the last part is a rename, which no file size makes longer. */
const RENAME_MS = 300;

/** Part 1 copies the old file, part 2 adds the new entry, part 3 puts the
 *  copy in the old file's place. */
export type WritePart = 1 | 2 | 3;

interface TestFile {
  readonly mb: number;
  readonly bytes: number;
  readonly entries: readonly ExpectedEntry[];
  /** How long part 3 of the last finished write took. */
  readonly swapMs: number;
  /** How long the last finished "Add" took; null before one finished. */
  readonly writeMs: number | null;
  /** The person went on with this size, so no larger one is offered. */
  readonly sizeKept: boolean;
}

interface PendingWrite {
  readonly entry: ExpectedEntry;
  readonly part: WritePart;
  /** How long the write had run when it was last noted. */
  readonly seenMs: number;
  /** Set when the write ended with an error: then no round counts. */
  readonly failure: string | null;
}

export interface Round {
  readonly verdict: Verdict;
  readonly part: WritePart;
  readonly seenMs: number;
  readonly mb: number;
}

export interface ZipCheckState {
  /** What runs now. Never restored: a new page runs nothing. */
  readonly busy: {
    readonly kind: 'make' | 'write' | 'check';
    readonly done: number;
    readonly total: number;
  } | null;
  /** A line for the person. Never restored. */
  readonly message: string | null;
  readonly file: TestFile | null;
  readonly write: PendingWrite | null;
  /** Writes begun so far: numbers the added entries. */
  readonly writes: number;
  readonly rounds: readonly Round[];
  /** The result on screen until "Next round". */
  readonly shown: {
    readonly verdict: Verdict;
    readonly counted: boolean;
  } | null;
}

export const initialZipCheckState: ZipCheckState = {
  busy: null,
  message: null,
  file: null,
  write: null,
  writes: 0,
  rounds: [],
  shown: null,
};

const slice = createSlice({
  name: 'zipWriteCheck',
  initialState: initialZipCheckState,
  reducers: {
    restored: (_state, { payload }: PayloadAction<ZipCheckState>) => ({
      ...payload,
      busy: null,
      message: null,
    }),
    said: (state, { payload }: PayloadAction<string>): ZipCheckState => ({
      ...state,
      busy: null,
      message: payload,
    }),
    makeStarted: (
      state,
      { payload: mb }: PayloadAction<number>
    ): ZipCheckState => ({
      ...state,
      busy: { kind: 'make', done: 0, total: mb },
      message: null,
      file: null,
      write: null,
      shown: null,
    }),
    makeFinished: (
      state,
      {
        payload,
      }: PayloadAction<Pick<TestFile, 'mb' | 'bytes' | 'entries' | 'swapMs'>>
    ): ZipCheckState => ({
      ...state,
      busy: null,
      file: { ...payload, writeMs: null, sizeKept: false },
    }),
    progressed: (
      state,
      { payload: done }: PayloadAction<{ done: number; total: number }>
    ): ZipCheckState =>
      state.busy === null
        ? state
        : { ...state, busy: { ...state.busy, ...done } },
    writeStarted: (
      state,
      { payload: entry }: PayloadAction<ExpectedEntry>
    ): ZipCheckState => ({
      ...state,
      busy: { kind: 'write', done: 0, total: 3 },
      message: null,
      file: state.file && { ...state.file, sizeKept: true },
      write: { entry, part: 1, seenMs: 0, failure: null },
      writes: state.writes + 1,
    }),
    writeSeen: (
      state,
      { payload }: PayloadAction<{ part: WritePart; seenMs: number }>
    ): ZipCheckState =>
      state.write === null
        ? state
        : { ...state, write: { ...state.write, ...payload } },
    writeFinished: (
      state,
      {
        payload,
      }: PayloadAction<{ bytes: number; writeMs: number; swapMs: number }>
    ): ZipCheckState => {
      if (state.write === null || state.file === null) return state;
      return {
        ...state,
        busy: null,
        file: {
          ...state.file,
          ...payload,
          entries: [...state.file.entries, state.write.entry],
          sizeKept: false,
        },
        write: null,
        message: `The write was over after ${seconds(payload.writeMs)}, before Chrome was closed. This one does not count.`,
      };
    },
    writeFailed: (
      state,
      { payload: failure }: PayloadAction<string>
    ): ZipCheckState => ({
      ...state,
      busy: null,
      write: state.write && { ...state.write, failure },
      message: `The write stopped with an error, so this one does not count. ${failure}`,
    }),
    checkStarted: (state): ZipCheckState => ({
      ...state,
      busy: { kind: 'check', done: 0, total: 1 },
      message: null,
    }),
    checked: (
      state,
      { payload: verdict }: PayloadAction<Verdict>
    ): ZipCheckState => {
      const { file, write } = state;
      if (file === null || write === null) return state;
      const counted = write.failure === null;
      const { part, seenMs } = write;
      return {
        ...state,
        busy: null,
        message: null,
        write: null,
        file: fileAfter(file, write.entry, verdict),
        rounds: counted
          ? [...state.rounds, { verdict, part, seenMs, mb: file.mb }]
          : state.rounds,
        shown: { verdict, counted },
      };
    },
    nextRound: (state): ZipCheckState =>
      isOver(state) ? state : { ...state, shown: null, message: null },
    startedAgain: () => initialZipCheckState,
  },
});

/** What the next round starts from: a broken or lost file is made anew. */
function fileAfter(
  file: TestFile,
  added: ExpectedEntry,
  verdict: Verdict
): TestFile | null {
  if (verdict.kind === 'old-whole') return file;
  if (verdict.kind !== 'new-whole') return null;
  return {
    ...file,
    bytes: verdict.bytes,
    entries: [...file.entries, added],
  };
}

export const zipCheckActions = slice.actions;

export function createZipCheckStore() {
  return configureStore({ reducer: slice.reducer });
}
export type ZipCheckStore = ReturnType<typeof createZipCheckStore>;

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export const isOver = (state: Pick<ZipCheckState, 'rounds'>): boolean =>
  state.rounds.length >= ROUNDS;

export type Step = 'make' | 'add' | 'check' | 'result';

export function selectStep(state: ZipCheckState): Step {
  if (state.shown !== null) return 'result';
  if (state.write !== null) return 'check';
  return state.file === null ? 'make' : 'add';
}

/** Whether this round is to be cut in part 3. Every second round and the
 *  last, but only when part 3 is known to be long enough to be hit. */
export function selectWaitForSwap(state: ZipCheckState): boolean {
  const round = state.rounds.length + 1;
  return (
    (round % 2 === 0 || round === ROUNDS) &&
    (state.file?.swapMs ?? 0) >= SHORT_SWAP_MS
  );
}

/** A larger size to offer when the write is too short to be hit by hand,
 *  else null. */
export function selectLargerMb(state: ZipCheckState): number | null {
  const { file } = state;
  if (file === null || file.sizeKept) return null;
  let factor = 1;
  if (file.writeMs !== null && file.writeMs < SHORT_WRITE_MS) {
    factor = (1.6 * SHORT_WRITE_MS) / Math.max(file.writeMs, 1);
  }
  if (file.swapMs > RENAME_MS && file.swapMs < SHORT_SWAP_MS) {
    factor = Math.max(factor, (1.6 * SHORT_SWAP_MS) / file.swapMs);
  }
  if (factor === 1) return null;
  const larger = Math.min(MAX_MB, Math.ceil((file.mb * factor) / 100) * 100);
  return larger > file.mb ? larger : null;
}
