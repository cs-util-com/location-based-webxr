/**
 * The setup screen's sheet of recordings whose zip on the phone is not
 * known to be complete: one card per recording, what happened to it in
 * this page, the "Complete all" queue, the open dialog and the space
 * warning. Not persisted: the list file and the OPFS folders are the
 * source, loaded into each store. See unfinished-sheet-slice.ts.md.
 */

import { createSlice, type Draft, type PayloadAction } from '@reduxjs/toolkit';
import {
  isPendingExport,
  type PendingExport,
} from '../storage/pending-exports';
import {
  isFolderName,
  sessionLockKey,
  type SessionFolderRef,
} from '../storage/session-folders';
import { spaceBeforeStart } from '../storage/storage-space';

/** Where a card stands. `done` and `lost` are decisions: they no longer
 *  block, and stay on the sheet until it is closed. `writing` and
 *  `deleting` are an attempt in progress (its zip, or its accepted loss). */
type CardPhase = 'open' | 'writing' | 'deleting' | 'done' | 'lost';

type NoticeKind = 'warn' | 'err' | 'ok' | 'gone';

/** The last thing that happened to a card, in one sentence. */
export interface CardNotice {
  readonly kind: NoticeKind;
  readonly text: string;
  /** When true, picking the same zip again cannot succeed, so the card
   *  offers only saving a new file and accepting the loss. */
  readonly noRetry?: boolean;
}

export interface UnfinishedCard extends SessionFolderRef {
  /** `sessionLockKey` of the recording: unique across scenarios. */
  readonly key: string;
  /** False for a folder found without a list entry: status unknown. */
  readonly listed: boolean;
  /** The list entry's time (the end once stopped), or the start its folder
   *  name carries; null when neither is known. */
  readonly recordedAt: number | null;
  /** The name of the zip picked at Start, when known. */
  readonly fileName: string | null;
  /** What the browser copy holds, once counted (names come first). */
  readonly stats: { readonly images: number; readonly bytes: number } | null;
  readonly phase: CardPhase;
  readonly notice: CardNotice | null;
  /** How far the zip being written is; only while `writing`. */
  readonly progress: {
    readonly filesDone: number;
    readonly filesTotal: number;
  } | null;
}

type SheetDialog =
  /** Names the file to pick before the picker opens. */
  | { readonly kind: 'guide'; readonly key: string }
  /** Asks to confirm a loss, for one card or several. */
  | { readonly kind: 'loss'; readonly keys: readonly string[] };

export interface UnfinishedSheetState {
  /** A load has finished in this store (until then, nothing is known). */
  readonly loaded: boolean;
  /** The last load failed: nothing is known, which is not "nothing". */
  readonly loadFailed: boolean;
  /** A load is running (the retry shows it). */
  readonly checking: boolean;
  /** The last load failed after one that had failed already. */
  readonly failedAgain: boolean;
  readonly cards: readonly UnfinishedCard[];
  /** "Complete all": the cards still to do, in order; null when idle. */
  readonly queue: readonly string[] | null;
  /** "Complete all" stopped, at this card or (null) when its guide was
   *  left; shown until the next action. */
  readonly queueStop: { readonly at: string | null } | null;
  readonly dialog: SheetDialog | null;
  /** Free storage bytes from the last estimate, or null when nothing is known. */
  readonly freeBytes: number | null;
}

const initialState: UnfinishedSheetState = {
  loaded: false,
  loadFailed: false,
  checking: false,
  failedAgain: false,
  cards: [],
  queue: null,
  queueStop: null,
  dialog: null,
  freeBytes: null,
};

/** A recording folder found without a list entry. */
interface UnlistedFound extends SessionFolderRef {
  readonly recordedAt: number | null;
}

const isCount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

function isUnlisted(value: unknown): value is UnlistedFound {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isFolderName(v.sessionName) &&
    (v.scenarioName === '' || isFolderName(v.scenarioName)) &&
    (v.recordedAt === null ||
      (typeof v.recordedAt === 'number' && Number.isFinite(v.recordedAt)))
  );
}

function card(
  ref: SessionFolderRef,
  listed: boolean,
  recordedAt: number | null,
  fileName: string | null
): UnfinishedCard {
  return {
    key: sessionLockKey(ref),
    scenarioName: ref.scenarioName,
    sessionName: ref.sessionName,
    listed,
    recordedAt,
    fileName,
    stats: null,
    phase: 'open',
    notice: null,
    progress: null,
  };
}

/** Whether a card still needs a decision. */
export function isUndecided(c: UnfinishedCard): boolean {
  return c.phase === 'open' || c.phase === 'writing' || c.phase === 'deleting';
}

/** Whether an attempt runs on a card (one at a time on the sheet). */
export function isBusy(c: UnfinishedCard): boolean {
  return c.phase === 'writing' || c.phase === 'deleting';
}

function find(
  state: Draft<UnfinishedSheetState>,
  key: unknown
): Draft<UnfinishedCard> | undefined {
  return state.cards.find((c) => c.key === key);
}

const SETTLED: ReadonlySet<unknown> = new Set(['open', 'done', 'lost']);

/** The cards a load found, invalid and released ones dropped. */
function foundCards(
  entries: readonly unknown[],
  unlisted: readonly unknown[]
): UnfinishedCard[] {
  return [
    ...entries
      .filter(isPendingExport)
      .filter((e) => e.released !== true)
      .map((e) => card(e, true, e.recordedAt, e.fileName ?? null)),
    ...unlisted
      .filter(isUnlisted)
      .map((u) => card(u, false, u.recordedAt, null)),
  ];
}

/**
 * The found cards, one per key, merged with the ones on screen: a known
 * card keeps its counts and notice, a writing card is kept as it is, and a
 * decided or writing card the load no longer finds stays.
 */
function mergedCards(
  current: readonly UnfinishedCard[],
  fresh: readonly UnfinishedCard[]
): UnfinishedCard[] {
  const old = new Map(current.map((c) => [c.key, c]));
  const next: UnfinishedCard[] = [];
  for (const c of fresh) {
    if (next.some((n) => n.key === c.key)) continue;
    const known = old.get(c.key);
    old.delete(c.key);
    if (known === undefined) next.push(c);
    else if (isBusy(known)) next.push(known);
    else next.push({ ...c, stats: known.stats, notice: known.notice });
  }
  for (const c of old.values()) if (c.phase !== 'open') next.push(c);
  return next;
}

const unfinishedSheetSlice = createSlice({
  name: 'unfinishedSheet',
  initialState,
  reducers: {
    /**
     * A load finished: its entries and unlisted folders become the cards.
     * A card this page already knows keeps its counts and its notice; a
     * decided card stays until the sheet is closed, and a writing card is
     * never replaced (its write is still running).
     */
    unfinishedLoaded(
      state,
      action: PayloadAction<{
        readonly entries: readonly PendingExport[];
        readonly unlisted: readonly UnlistedFound[];
      }>
    ) {
      const { entries, unlisted } = action.payload ?? {};
      if (!Array.isArray(entries) || !Array.isArray(unlisted)) return;
      const next = mergedCards(state.cards, foundCards(entries, unlisted));
      state.cards = next;
      state.loaded = true;
      state.loadFailed = false;
      state.checking = false;
      state.failedAgain = false;
      const queue = state.queue?.filter((k) =>
        next.some((n) => n.key === k && isUndecided(n))
      );
      state.queue = queue && queue.length > 0 ? queue : null;
    },
    /** A load started. */
    unfinishedLoadStarted(state) {
      state.checking = true;
    },
    /** The load failed (or did not answer in time); the cards on screen
     *  stay, but may not be all. */
    unfinishedLoadFailed(state) {
      state.failedAgain = state.loadFailed;
      state.loadFailed = true;
      state.checking = false;
    },
    /** A card's browser copy was counted. */
    cardStatsFound(
      state,
      action: PayloadAction<{ key: string; images: number; bytes: number }>
    ) {
      const { key, images, bytes } = action.payload ?? {};
      const c = find(state, key);
      if (!c || !isCount(images) || !isCount(bytes)) return;
      c.stats = { images, bytes };
    },
    /** A write started on an open card; one write at a time. */
    writeStarted(state, action: PayloadAction<string>) {
      const c = find(state, action.payload);
      if (!c || c.phase !== 'open') return;
      if (state.cards.some(isBusy)) return;
      c.phase = 'writing';
      c.notice = null;
      c.progress = null;
      state.dialog = null;
      state.queueStop = null;
    },
    /** The confirmed loss of these open cards started: each shows that
     *  its browser copy is being deleted, and nothing else can start. */
    lossStarted(state, action: PayloadAction<readonly string[]>) {
      if (state.cards.some(isBusy)) return;
      for (const key of action.payload ?? []) {
        const c = find(state, key);
        if (!c || c.phase !== 'open') continue;
        c.phase = 'deleting';
        c.notice = null;
      }
      state.dialog = null;
      state.queueStop = null;
    },
    /** The write moved on: the writing card only, never backwards. */
    writeProgressed(
      state,
      action: PayloadAction<{
        key: string;
        filesDone: number;
        filesTotal: number;
      }>
    ) {
      const { key, filesDone, filesTotal } = action.payload ?? {};
      const c = find(state, key);
      if (!c || c.phase !== 'writing') return;
      if (!isCount(filesDone) || !isCount(filesTotal)) return;
      if (filesDone > filesTotal) return;
      if (c.progress && filesDone < c.progress.filesDone) return;
      c.progress = { filesDone, filesTotal };
    },
    /**
     * A card's attempt ended. `done` and `lost` decide it; `open` keeps it
     * with the notice. The queue moves past a decided card and stops at a
     * card that stays open.
     */
    cardSettled(
      state,
      action: PayloadAction<{
        key: string;
        phase: 'open' | 'done' | 'lost';
        notice: CardNotice;
      }>
    ) {
      const { key, phase, notice } = action.payload ?? {};
      const c = find(state, key);
      if (!c || !isUndecided(c) || !SETTLED.has(phase)) return;
      c.phase = phase;
      c.notice = notice;
      c.progress = null;
      if (state.queue === null) return;
      const rest = state.queue.filter((k) => k !== key);
      if (phase === 'open') state.queueStop = { at: c.key };
      state.queue = phase === 'open' || rest.length === 0 ? null : rest;
    },
    /** "Complete all": the open cards, in the given order. */
    queueStarted(state, action: PayloadAction<readonly string[]>) {
      const keys = (action.payload ?? []).filter((k) => {
        const c = find(state, k);
        return c !== undefined && c.phase === 'open';
      });
      state.queue = keys.length > 0 ? [...new Set(keys)] : null;
      state.queueStop = null;
    },
    /** The queue was left before its next pick. */
    queueStopped(state) {
      if (state.queue === null) return;
      state.queueStop = { at: null };
      state.queue = null;
    },
    /** Open a dialog for open cards only; none while an attempt runs. */
    dialogOpened(state, action: PayloadAction<SheetDialog>) {
      const d = action.payload;
      if (state.cards.some(isBusy)) return;
      const open = (k: string) => find(state, k)?.phase === 'open';
      if (d?.kind === 'guide' && open(d.key)) {
        state.dialog = { kind: 'guide', key: d.key };
      } else if (
        d?.kind === 'loss' &&
        d.keys.length > 0 &&
        d.keys.every(open)
      ) {
        state.dialog = { kind: 'loss', keys: [...d.keys] };
      }
    },
    dialogClosed(state) {
      state.dialog = null;
    },
    /** Free storage bytes from the latest estimate (null when unavailable). */
    spaceChecked(state, action: PayloadAction<number | null>) {
      const free = action.payload;
      state.freeBytes = isCount(free) ? free : null;
    },
    /** "Continue to setup": the decided cards leave the sheet. */
    sheetClosed(state) {
      if (state.cards.some(isUndecided)) return;
      state.cards = [];
      state.queueStop = null;
    },
  },
});

export const {
  unfinishedLoaded,
  unfinishedLoadStarted,
  unfinishedLoadFailed,
  cardStatsFound,
  writeStarted,
  lossStarted,
  writeProgressed,
  cardSettled,
  queueStarted,
  queueStopped,
  dialogOpened,
  dialogClosed,
  spaceChecked,
  sheetClosed,
} = unfinishedSheetSlice.actions;
export const unfinishedSheetReducer = unfinishedSheetSlice.reducer;

/** The slice, or its initial state when a store does not carry it. */
export function selectUnfinishedSheet(state: {
  unfinishedSheet?: UnfinishedSheetState;
}): UnfinishedSheetState {
  return state.unfinishedSheet ?? initialState;
}

/**
 * Whether the next recording must wait: a card still needs a decision, or
 * nothing is known yet (no load finished, or the last one failed). Fails
 * closed: not knowing blocks.
 */
export function selectStartBlocked(state: UnfinishedSheetState): boolean {
  return selectStartBlock(state) !== null;
}

/** Why the next recording waits: `checking` until the first load answers,
 *  `undecided` while a card needs a decision or the load failed; null
 *  when it may start. */
export type StartBlock = 'checking' | 'undecided' | null;

export function selectStartBlock(state: UnfinishedSheetState): StartBlock {
  if (state.loadFailed || state.cards.some(isUndecided)) return 'undecided';
  return state.loaded ? null : 'checking';
}

/** Space shortfall computed from one state snapshot so the needed figure
 *  and whether it includes a zip rewrite never come from different moments. */
export interface SheetSpaceShortfall {
  readonly freeBytes: number;
  readonly neededBytes: number;
  readonly includesRewrite: boolean;
}

export function selectSpaceShortfall(
  state: UnfinishedSheetState
): SheetSpaceShortfall | null {
  if (state.freeBytes === null) return null;
  const sizes = state.cards.filter(isUndecided).map((c) => c.stats?.bytes ?? 0);
  const shortfall = spaceBeforeStart(
    { quota: state.freeBytes, usage: 0 },
    sizes
  );
  if (shortfall === null) return null;
  return { ...shortfall, includesRewrite: sizes.some((s) => s > 0) };
}
