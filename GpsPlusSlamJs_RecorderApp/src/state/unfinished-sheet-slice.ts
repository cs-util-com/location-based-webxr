/**
 * The setup screen's sheet of recordings whose zip on the phone is not
 * known to be complete: one card per recording (with its read-only zip match
 * outcome), what happened to it in this page, the active or last zip matching
 * scan (`matchScan`), the "Complete all" queue, the open dialog and the
 * free-space reading. Not persisted: the list file and the OPFS folders are
 * the source, loaded again after each store reset. See
 * unfinished-sheet-slice.ts.md.
 */

import { createSlice, type Draft, type PayloadAction } from '@reduxjs/toolkit';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import {
  isPendingExport,
  type PendingExport,
} from '../storage/pending-exports';
import {
  isFolderName,
  sessionLockKey,
  type SessionFolderRef,
} from '../storage/session-folders';
import {
  PLANNED_RECORDING_MINUTES,
  RECORDING_BYTES_PER_MINUTE,
  spaceBeforeStart,
} from '../storage/storage-space';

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

/** Why a card's recording could not be compared against picked zips. */
type ZipUncomparableReason =
  'folder-unreadable' | 'no-first-action' | 'ambiguous';

const UNCOMPARABLE_REASONS: ReadonlySet<unknown> = new Set([
  'folder-unreadable',
  'no-first-action',
  'ambiguous',
]);

/** Zip identity verdict carried from the matcher into the release proof. */
type CardZipIdentity = 'empty' | 'same' | 'other' | 'unknown' | 'unreadable';

/** Result of matching a card's browser copy against picked zips on the phone. */
export type CardZipMatch =
  | {
      readonly status: 'complete';
      readonly identity: CardZipIdentity;
      readonly fileName: string;
      readonly zipBytes: number;
      readonly filesChecked: number;
      readonly filesFound: number;
      readonly endMarkerOnly?: boolean;
    }
  | {
      readonly status: 'incomplete';
      readonly identity: CardZipIdentity;
      readonly fileName: string;
      readonly zipBytes: number;
      readonly filesChecked: number;
      readonly filesFound: number;
      readonly missingImages: number;
      readonly missingOther: number;
      readonly allExistingSizesMatch?: boolean;
    }
  | { readonly status: 'none' }
  | { readonly status: 'uncomparable'; readonly reason: ZipUncomparableReason };

/** Progress and outcome of the sheet's read-only zip matching scan. */
interface MatchScanState {
  readonly running: boolean;
  readonly phase: 'reading' | 'indexing' | 'zips';
  readonly checked: number;
  readonly total: number;
  readonly sessionFilesRead: number;
  readonly unreadable: number;
  readonly cancelled: boolean;
  readonly notice: string | null;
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
  /** Outcome of matching this recording against picked zips, or null before matching. */
  readonly zipMatch: CardZipMatch | null;
  readonly phase: CardPhase;
  /** Its `deleting` or `done` is the free after a scan, not a confirmed
   *  loss or a written zip: only such a card leaves the list. */
  readonly autoFree: boolean;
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
  /** A load has finished since the store was built or last reset (until
   *  then, nothing is known). */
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
  /** Current or last read-only zip matching scan, or null before any scan. */
  readonly matchScan: MatchScanState | null;
  /** The automatic free of complete copies: 'stopping' once Stop was
   *  tapped (it ends at once; a release already started finishes first),
   *  'deferred' when a busy card held a free off (it runs once that card
   *  settles), else null. */
  readonly autoFreeStatus: 'stopping' | 'deferred' | null;
  /** A zip pick resolved while a card was busy and started no scan; shown
   *  until no card is busy, so its sentence never outlives what held it. */
  readonly pickRefusedBusy: boolean;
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
  matchScan: null,
  autoFreeStatus: null,
  pickRefusedBusy: false,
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
    zipMatch: null,
    phase: 'open',
    autoFree: false,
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
    else {
      next.push({
        ...c,
        stats: known.stats,
        zipMatch: known.zipMatch,
        notice: known.notice,
      });
    }
  }
  for (const c of old.values()) if (c.phase !== 'open') next.push(c);
  return next;
}

/** A match against a zip's files (`complete` or `incomplete`). */
type CardFileMatch = Extract<
  CardZipMatch,
  { status: 'complete' | 'incomplete' }
>;

function isFileMatch(match: CardZipMatch | null): match is CardFileMatch {
  return (
    match !== null &&
    (match.status === 'complete' || match.status === 'incomplete')
  );
}

function isBetterCardMatch(
  next: CardZipMatch,
  current: CardZipMatch | null
): boolean {
  if (!isFileMatch(next)) return false;
  if (!isFileMatch(current)) return true;
  if ((next.status === 'complete') !== (current.status === 'complete')) {
    return next.status === 'complete';
  }
  return next.filesFound >= current.filesFound;
}

/** What a zip read again before a free may leave on its card: never
 *  `complete`, which the free acts on instead. */
function isRecheckedMatch(match: CardZipMatch | undefined): boolean {
  if (match?.status === 'incomplete' || match?.status === 'none') return true;
  return (
    match?.status === 'uncomparable' && UNCOMPARABLE_REASONS.has(match.reason)
  );
}

interface ScanProgressPayload {
  phase?: 'indexing' | 'zips';
  checked: number;
  total: number;
  sessionFilesRead?: number;
}

/** The payload as validated counts, or null when any count is invalid. A
 *  missing `sessionFilesRead` keeps `filesBefore`. */
function validScanProgress(
  p: ScanProgressPayload | undefined,
  filesBefore: number
): Required<ScanProgressPayload> | null {
  if (!p || !isCount(p.checked) || !isCount(p.total) || p.checked > p.total) {
    return null;
  }
  const files =
    p.sessionFilesRead === undefined ? filesBefore : p.sessionFilesRead;
  if (!isCount(files)) return null;
  return {
    phase: p.phase ?? 'zips',
    checked: p.checked,
    total: p.total,
    sessionFilesRead: files,
  };
}

/** Whether `next` moves the scan forward: never back into indexing once
 *  zips are checked, and never backwards within a phase. */
function isScanForward(
  scan: MatchScanState,
  next: Required<ScanProgressPayload>
): boolean {
  if (next.phase !== scan.phase) {
    return !(scan.phase === 'zips' && next.phase === 'indexing');
  }
  if (next.checked !== scan.checked) return next.checked > scan.checked;
  return next.sessionFilesRead >= scan.sessionFilesRead;
}

/** The reason `uncomparable` holds for `key`, or null for none or an unknown one. */
function uncomparableReasonOf(
  uncomparable: Readonly<Record<string, ZipUncomparableReason>>,
  key: string
): ZipUncomparableReason | null {
  if (!Object.prototype.hasOwnProperty.call(uncomparable, key)) return null;
  const reason: unknown = uncomparable[key];
  return UNCOMPARABLE_REASONS.has(reason)
    ? (reason as ZipUncomparableReason)
    : null;
}

/** The file match `matches` holds for `key`, or null for none or a value
 *  that is no file match. */
function scanMatchOf(
  matches: Readonly<Record<string, CardZipMatch>>,
  key: string
): CardZipMatch | null {
  if (!Object.prototype.hasOwnProperty.call(matches, key)) return null;
  const match = matches[key] ?? null;
  return isFileMatch(match) ? match : null;
}

/** After a finished scan: open cards found `'ambiguous'` lose any earlier
 *  match. With the scan's `matches`, every compared open card takes this
 *  scan's best match, or `none`, also when an earlier scan found a better
 *  one: the zip it found may have been deleted or replaced by an older copy
 *  since, and a kept "complete" would let the free act on evidence that no
 *  longer holds. Without them, remaining open cards without a file match
 *  become `uncomparable` with their reason or `none` when they were compared. */
function stampUnmatchedCards(
  cards: Draft<UnfinishedCard>[],
  comparedKeys: readonly string[] = [],
  uncomparable: Readonly<Record<string, ZipUncomparableReason>> = {},
  matches?: Readonly<Record<string, CardZipMatch>>
): void {
  const compared = new Set(comparedKeys);
  for (const c of cards) {
    if (c.phase !== 'open') continue;
    const reason = uncomparableReasonOf(uncomparable, c.key);
    if (reason === 'ambiguous') {
      c.zipMatch = { status: 'uncomparable', reason };
    } else if (matches !== undefined && compared.has(c.key)) {
      c.zipMatch = scanMatchOf(matches, c.key) ?? { status: 'none' };
    } else {
      stampWithoutScanMatch(c, reason, compared.has(c.key));
    }
  }
}

/** A card the scan's matches do not settle keeps a file match; otherwise
 *  it becomes `uncomparable` with its reason, or `none` when compared. */
function stampWithoutScanMatch(
  c: Draft<UnfinishedCard>,
  reason: ZipUncomparableReason | null,
  compared: boolean
): void {
  if (isFileMatch(c.zipMatch)) return;
  if (reason !== null) c.zipMatch = { status: 'uncomparable', reason };
  else if (compared) c.zipMatch = { status: 'none' };
}

function startDeleting(
  state: Draft<UnfinishedSheetState>,
  keys: readonly string[],
  accept: (card: Draft<UnfinishedCard>) => boolean
): void {
  if (state.cards.some(isBusy)) return;
  for (const key of keys) {
    const c = find(state, key);
    if (!c || c.phase !== 'open' || !accept(c)) continue;
    c.phase = 'deleting';
    c.autoFree = false;
    c.notice = null;
  }
  state.dialog = null;
  state.queueStop = null;
}

/**
 * Whether a zip scan runs. Its cards' matches are only ever upgraded until
 * it finishes, so a "complete" may rest on a zip replaced by an older copy
 * since: nothing is freed on them meanwhile.
 */
function isMatchScanRunning(state: UnfinishedSheetState): boolean {
  return state.matchScan?.running === true;
}

function validatedLossDialog(
  state: Draft<UnfinishedSheetState>,
  keys: readonly string[]
): Draft<SheetDialog> | null {
  if (keys.length === 0) return null;
  const ok = (k: string) => find(state, k)?.phase === 'open';
  return keys.every(ok) ? { kind: 'loss', keys: [...keys] } : null;
}

/** An open card matched as complete: one the free after a scan takes. */
function isOpenComplete(c: UnfinishedCard): boolean {
  return c.phase === 'open' && c.zipMatch?.status === 'complete';
}

/** Whether `c` is a complete copy the sheet frees by itself: one the free
 *  is taking or took, or an open one whose zip holds every file and whose
 *  last free did not fail (that failure is shown on its card, so it is
 *  listed again until the next free). A confirmed loss is never one. */
function isFreedByItself(c: UnfinishedCard): boolean {
  if (c.phase === 'deleting' || c.phase === 'done') return c.autoFree;
  const failed = c.notice?.kind === 'warn' || c.notice?.kind === 'err';
  return isOpenComplete(c) && !failed;
}

/** Marks the open complete cards among these keys as freed by themselves
 *  and returns their keys. */
function markFreeing(
  state: Draft<UnfinishedSheetState>,
  keys: readonly string[]
): Set<string> {
  const freeing = new Set<string>();
  for (const key of keys) {
    const c = find(state, key);
    if (c === undefined || !isOpenComplete(c)) continue;
    c.phase = 'deleting';
    c.autoFree = true;
    c.notice = null;
    freeing.add(key);
  }
  return freeing;
}

/** Whether a free would have a card to free among these keys. */
function namesOpenComplete(
  state: Draft<UnfinishedSheetState>,
  keys: readonly string[] | undefined
): boolean {
  return (keys ?? []).some((key) => {
    const c = find(state, key);
    return c !== undefined && isOpenComplete(c);
  });
}

function validatedDialog(
  state: Draft<UnfinishedSheetState>,
  d: SheetDialog
): Draft<SheetDialog> | null {
  if (state.cards.some(isBusy)) return null;
  if (d?.kind === 'guide') {
    return find(state, d.key)?.phase === 'open'
      ? { kind: 'guide', key: d.key }
      : null;
  }
  if (d?.kind === 'loss') return validatedLossDialog(state, d.keys);
  return null;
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
    /** A write started on an open card; one write at a time. Clears any prior
     *  zip match because the write's prepare step can change the folder. */
    writeStarted(state, action: PayloadAction<string>) {
      const c = find(state, action.payload);
      if (!c || c.phase !== 'open') return;
      if (state.cards.some(isBusy)) return;
      c.phase = 'writing';
      c.autoFree = false;
      c.zipMatch = null;
      c.notice = null;
      c.progress = null;
      state.dialog = null;
      state.queueStop = null;
    },
    /** The confirmed loss of these open cards started: each shows that
     *  its browser copy is being deleted, and nothing else can start. */
    lossStarted(state, action: PayloadAction<readonly string[]>) {
      startDeleting(state, action.payload ?? [], () => true);
    },
    /** A finished scan frees the open cards whose zips are complete: each
     *  is `deleting` until its zip, read again, answers. Refused while a
     *  scan runs (`isMatchScanRunning`) or another attempt is busy. A
     *  dialog about a card now being freed closes; any other stays. */
    autoFreeStarted(state, action: PayloadAction<readonly string[]>) {
      if (isMatchScanRunning(state)) {
        state.autoFreeStatus = null;
        return;
      }
      if (state.cards.some(isBusy)) {
        // Deferred only while a complete card is held off: a mark left
        // with nothing to free would name a hold that no longer exists.
        state.autoFreeStatus = namesOpenComplete(state, action.payload)
          ? 'deferred'
          : null;
        return;
      }
      state.autoFreeStatus = null;
      const freeing = markFreeing(state, action.payload ?? []);
      const d = state.dialog;
      const names = d === null ? [] : d.kind === 'guide' ? [d.key] : d.keys;
      if (names.some((k) => freeing.has(k))) state.dialog = null;
    },
    /** Stop was tapped: the free ends at once; a release already started
     *  finishes. */
    autoFreeStopped(state) {
      if (state.cards.some((c) => c.phase === 'deleting' && c.autoFree)) {
        state.autoFreeStatus = 'stopping';
      }
    },
    /** The free ended (all done or stopped): a card still `deleting` (not
     *  reached, or its read cut short by Stop) goes back to waiting for the
     *  next finished scan. */
    autoFreeEnded(state) {
      for (const c of state.cards) {
        if (c.phase !== 'deleting' || !c.autoFree) continue;
        c.phase = 'open';
        c.notice = null;
      }
      if (state.autoFreeStatus === 'stopping') state.autoFreeStatus = null;
      if (!state.cards.some(isBusy)) state.pickRefusedBusy = false;
    },
    /** A zip pick resolved while a card was busy: no scan was started. */
    busyPickRefused(state) {
      if (state.cards.some(isBusy)) state.pickRefusedBusy = true;
    },
    /** Read-only matching of picked zips started. */
    matchScanStarted(state, action: PayloadAction<number>) {
      const total = isCount(action.payload) ? action.payload : 0;
      state.matchScan = {
        running: true,
        phase: total > 0 ? 'indexing' : 'reading',
        checked: 0,
        total,
        sessionFilesRead: 0,
        unreadable: 0,
        cancelled: false,
        notice: null,
      };
    },
    /** Read-only zip matching moved forward (monotonic within each phase). */
    matchScanProgressed(state, action: PayloadAction<ScanProgressPayload>) {
      const scan = state.matchScan;
      if (!scan?.running) return;
      const next = validScanProgress(action.payload, scan.sessionFilesRead);
      if (next === null || !isScanForward(scan, next)) return;
      Object.assign(scan, next);
    },
    /** A picked zip matched an open card, shown while the scan runs. Never
     *  downgrades; a match of equal evidence replaces the earlier one, so a
     *  rescan refreshes the size. The finished scan then sets the card to
     *  that scan's best match, worse ones included (`matchScanFinished`). */
    cardZipMatched(
      state,
      action: PayloadAction<{ key: string; match: CardZipMatch }>
    ) {
      const { key, match } = action.payload ?? {};
      const c = find(state, key);
      if (!c || c.phase !== 'open' || !match) return;
      if (isBetterCardMatch(match, c.zipMatch)) c.zipMatch = match;
    },
    /** Free read a deleting card's zip again and found it no longer holds
     *  every file, or could not compare the browser copy: nothing was
     *  deleted, and the card is open again with that result as its match
     *  and the notice. A payload it cannot take still opens the card (with
     *  `none` and a plain notice), so the card never stays `deleting`. */
    cardZipRechecked(
      state,
      action: PayloadAction<{
        key: string;
        match: CardZipMatch;
        notice: CardNotice;
      }>
    ) {
      const { key, match, notice } = action.payload ?? {};
      const c = find(state, key);
      if (!c || c.phase !== 'deleting') return;
      c.phase = 'open';
      c.zipMatch = isRecheckedMatch(match) ? match : { status: 'none' };
      c.notice =
        typeof notice?.text === 'string'
          ? notice
          : { kind: 'warn', text: 'Nothing was freed. Pick the zip again.' };
    },
    /** A pick failed while a scan runs: show why, and keep the scan
     *  running, since settling it would end its guard on Free. Without a
     *  running scan nothing changes. */
    matchScanNoticed(state, action: PayloadAction<string>) {
      if (state.matchScan?.running !== true) return;
      if (typeof action.payload !== 'string') return;
      state.matchScan.notice = action.payload;
    },
    /** Read-only zip matching settled (finished or cancelled). */
    matchScanFinished(
      state,
      action: PayloadAction<{
        checked: number;
        total: number;
        unreadable: number;
        cancelled: boolean;
        notice: string | null;
        comparedKeys?: readonly string[];
        uncomparable?: Readonly<Record<string, ZipUncomparableReason>>;
        /** This scan's best match per compared recording; with it, a
         *  finished scan replaces each compared card's match. */
        matches?: Readonly<Record<string, CardZipMatch>>;
      }>
    ) {
      const p = action.payload;
      if (
        !p ||
        !isCount(p.checked) ||
        !isCount(p.total) ||
        !isCount(p.unreadable)
      ) {
        return;
      }
      state.matchScan = {
        running: false,
        phase: 'zips',
        checked: p.checked,
        total: p.total,
        sessionFilesRead: state.matchScan?.sessionFilesRead ?? 0,
        unreadable: p.unreadable,
        cancelled: Boolean(p.cancelled),
        notice: p.notice,
      };
      if (!p.cancelled) {
        stampUnmatchedCards(
          state.cards,
          p.comparedKeys,
          p.uncomparable,
          p.matches
        );
      }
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
      if (!state.cards.some(isBusy)) state.pickRefusedBusy = false;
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
      const next = validatedDialog(state, action.payload);
      if (next !== null) state.dialog = next;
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
      state.matchScan = null;
      state.autoFreeStatus = null;
      state.pickRefusedBusy = false;
    },
  },
  extraReducers: (builder) => {
    // The store reset keeps the cards but makes the list unknown again, as
    // a new store's was: a recording may have left an unfinished zip since
    // the last load, so Start stays blocked until the next load answers.
    builder.addCase(resetSlamAppState, (state) => {
      state.loaded = false;
    });
  },
});

export const {
  unfinishedLoaded,
  unfinishedLoadStarted,
  unfinishedLoadFailed,
  cardStatsFound,
  writeStarted,
  lossStarted,
  autoFreeStarted,
  autoFreeStopped,
  autoFreeEnded,
  busyPickRefused,
  matchScanStarted,
  matchScanProgressed,
  cardZipMatched,
  matchScanFinished,
  matchScanNoticed,
  cardZipRechecked,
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

/** The cards the sheet lists: every card but the complete copies it frees
 *  by itself (open, being freed, or freed). */
export function selectShownCards(
  state: UnfinishedSheetState
): readonly UnfinishedCard[] {
  return state.cards.filter((c) => !isFreedByItself(c));
}

/** The listed cards that still need a decision: what the title counts. */
export function selectCardsToDecide(
  state: UnfinishedSheetState
): readonly UnfinishedCard[] {
  return selectShownCards(state).filter(isUndecided);
}

/** Why a zip pick started no scan, worded by what runs now (no "tap Stop"
 *  once Stop was tapped), or null when no pick was refused or nothing is
 *  busy any more. */
export function selectBusyPickNotice(
  state: UnfinishedSheetState
): string | null {
  if (!state.pickRefusedBusy || !state.cards.some(isBusy)) return null;
  if (selectAutoFree(state).left === 0) {
    return 'A zip is still being written or a browser copy deleted, so no scan was started. Pick again once that is done.';
  }
  const stop = state.autoFreeStatus === 'stopping' ? '' : ', or tap Stop';
  return `Complete copies are still being freed, so no scan was started. Pick again once that is done${stop}.`;
}

/** The automatic free of complete copies: how many are still being freed,
 *  how many were freed, and how many wait for the next finished scan (a
 *  stopped scan frees nothing). */
export function selectAutoFree(state: UnfinishedSheetState): {
  readonly left: number;
  readonly freed: number;
  readonly waiting: number;
} {
  const own = state.cards.filter(isFreedByItself);
  return {
    left: own.filter((c) => c.phase === 'deleting').length,
    freed: own.filter((c) => c.phase === 'done').length,
    waiting: own.filter((c) => c.phase === 'open').length,
  };
}

/** Space shortfall computed from one state snapshot so the needed figure
 *  and whether it includes a zip rewrite never come from different moments. */
interface SheetSpaceShortfall {
  readonly freeBytes: number;
  readonly neededBytes: number;
  readonly includesRewrite: boolean;
}

export function selectSpaceShortfall(
  state: UnfinishedSheetState
): SheetSpaceShortfall | null {
  if (state.freeBytes === null) return null;
  const rewrites = state.cards
    .filter((c) => isUndecided(c) && c.zipMatch?.status !== 'complete')
    .map((c) => {
      const browserBytes = c.stats?.bytes ?? 0;
      return c.zipMatch?.status === 'incomplete'
        ? {
            browserBytes,
            oldZipBytes: c.zipMatch.zipBytes,
            mode:
              c.zipMatch.allExistingSizesMatch === true
                ? ('append' as const)
                : ('rewrite' as const),
          }
        : browserBytes;
    });
  const shortfall = spaceBeforeStart(
    { quota: state.freeBytes, usage: 0 },
    rewrites
  );
  if (shortfall === null) return null;
  const includesRewrite =
    shortfall.neededBytes >
    RECORDING_BYTES_PER_MINUTE * PLANNED_RECORDING_MINUTES;
  return { ...shortfall, includesRewrite };
}
