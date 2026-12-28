/**
 * What the unfinished-zips sheet's buttons do: load the cards, match picked
 * zips read-only against browser copies (folder or multi-file pick), free
 * the browser copies whose zip is complete after each finished scan, on
 * the `matched-zip` proof of a fresh read of the zip, complete a
 * recording's zip into the file on the phone (or a new file), "Complete
 * all" as a queue of single picks, and accept a loss. Every attempt ends
 * in the store as a decided card or an open card with one sentence of
 * what happened; a cancel or a failure never changes the zip on the phone.
 *
 * @see unfinished-sheet-actions.ts.md
 */

import { classifyPickerRejection } from 'gps-plus-slam-app-framework/storage/picker-errors';
import type {
  PickerWindow,
  SavePickerWindow,
  WritableFileHandle,
} from 'gps-plus-slam-app-framework/storage/save-target';
import {
  ZIP_FILE_TYPE,
  type ZipExportContributor,
} from 'gps-plus-slam-app-framework/storage/zip-export';
import { recordingStartOf } from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import { freeStorageBytes } from 'gps-plus-slam-app-framework/utils/free-storage';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  cardSettled,
  cardStatsFound,
  cardZipMatched,
  cardZipRechecked,
  dialogClosed,
  dialogOpened,
  autoFreeEnded,
  autoFreeStarted,
  autoFreeStopped,
  busyPickRefused,
  lossStarted,
  matchScanFinished,
  matchScanNoticed,
  matchScanProgressed,
  matchScanStarted,
  queueStarted,
  queueStopped,
  isBusy,
  selectShownCards,
  selectUnfinishedSheet,
  sheetClosed,
  spaceChecked,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  writeProgressed,
  writeStarted,
  type CardNotice,
  type CardZipMatch,
  type UnfinishedCard,
  type UnfinishedSheetState,
} from '../state/unfinished-sheet-slice';
import {
  selectRecordingCounter,
  type RecordingCounterState,
} from '../state/recording-counter';
import type { SessionFolderRef } from '../storage/session-folders';
import type {
  CompleteOutcome,
  CompleteTarget,
  CompleteZipRequest,
} from './complete-zip';
import {
  collectZipSourcesFromDirectory,
  matchPickedZips,
  zipSourcesFromPickedFiles,
  type MatchCandidateSession,
  type PickedZipSource,
  type ZipMatchOutcome,
} from './match-picked-zips';
import { PROGRESS_INTERVAL_MS, throttleProgress } from './progress-throttle';
import type { ZipToCompare } from './rewritten-zip';
import type {
  ReleaseOutcome,
  ReleaseProof,
  UnfinishedRecordings,
} from './unfinished-recordings';

const log = createLogger('UnfinishedSheet');

/** A card's match read again before a free: still complete, what its card
 *  shows instead (with the outcome when a zip could be compared), or
 *  unread: the read was cut off by its deadline (`cutOff`) or threw before
 *  an answer, so nothing new is known about the zip. */
type Recheck =
  | {
      kind: 'complete';
      outcome: Extract<ZipMatchOutcome, { status: 'complete' }>;
    }
  | {
      kind: 'changed';
      match: CardZipMatch;
      outcome?: ZipMatchOutcome;
    }
  | { kind: 'unread'; cutOff: boolean };

/**
 * How long a load may run before the sheet shows its retry. The load lists
 * the recording folders and reads one small list file, so a load this slow
 * hangs; without the limit a storage call that never answers would leave
 * Enter AR on "Checking for incomplete zips..." with no way on.
 */
export const LOAD_TIMEOUT_MS = 15_000;

/**
 * How long a completion waits for the kept file handle. It comes from
 * IndexedDB, which can stall (a blocked upgrade, a busy disk); the handle
 * only saves a pick and feeds the carry-over, so after this long the
 * completion goes on without it. Short, because the save dialog must open
 * while the tap still counts as a user action.
 */
export const RECALL_TIMEOUT_MS = 1_500;

/**
 * How long a read of a matched zip before a free may go without progress.
 * A read is one zip directory and the browser copy's file list, and it
 * reports progress at each step and every 25 browser files, so this long
 * without a step means a stalled file (a cloud copy, a removed card). Each
 * card's read has its own deadline: a cut-off card frees nothing and opens
 * again, instead of staying `deleting` with every button off, and the
 * cards after it are still read. A stalled folder then costs this long
 * per card, which the free's progress line shows.
 */
export const RECHECK_TIMEOUT_MS = 20_000;

/** The sentence every cancel and failure ends with. */
export const ZIP_UNCHANGED =
  'The zip on your phone is unchanged, no worse than before.';

/** The state every reader of the sheet needs: its slice, and the recording
 *  counter that `refresh` and the view's per-recording reset follow. */
export interface UnfinishedSheetStoreState {
  readonly unfinishedSheet: UnfinishedSheetState;
  readonly recordingCounter: RecordingCounterState;
}

/**
 * The store the sheet's actions and its view (`wireUnfinishedSheet`) share;
 * `S` widens the state for a reader that needs more (the view adds the
 * screen). A store without the slice or the counter is refused where it is
 * handed over, rather than read as the initial state at the first draw or
 * load.
 */
export interface UnfinishedSheetStore<
  S extends UnfinishedSheetStoreState = UnfinishedSheetStoreState,
> {
  dispatch(action: { type: string }): unknown;
  getState(): S;
  subscribe(listener: () => void): () => void;
}

/** A recording's folders, as a completion needs them. */
interface OpenedRecording {
  readonly session: FileSystemDirectoryHandle;
  /** The scenario folder (its `refPoints/`); null for the flat layout. */
  readonly scenario: FileSystemDirectoryHandle | null;
}

/** Window picker surface needed by the sheet: single/multi file open,
 *  read-only directory pick, and save dialog. */
interface SheetPickerWindow extends SavePickerWindow {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
  showOpenFilePicker?: (options: {
    types: { description: string; accept: Record<string, string[]> }[];
    multiple: boolean;
  }) => Promise<WritableFileHandle[]>;
}

export interface UnfinishedSheetDeps {
  readonly getStore: () => UnfinishedSheetStore;
  readonly load: () => Promise<UnfinishedRecordings>;
  readonly release: (
    ref: SessionFolderRef,
    proof: ReleaseProof
  ) => Promise<ReleaseOutcome>;
  readonly complete: (
    target: CompleteTarget,
    request: CompleteZipRequest
  ) => Promise<CompleteOutcome>;
  /** The recording's folders, or null when it cannot be opened. */
  readonly openRecording: (
    ref: SessionFolderRef
  ) => Promise<OpenedRecording | null>;
  /** Make a killed recording's folder whole before its zip is built (the
   *  missing `session.json`, the empty files). Rejects when it cannot. */
  readonly prepare: (
    session: FileSystemDirectoryHandle,
    ref: SessionFolderRef
  ) => Promise<void>;
  /** What a recording's folder holds. Rejects when it cannot be read. */
  readonly countFolder: (
    folder: FileSystemDirectoryHandle
  ) => Promise<{ images: number; bytes: number }>;
  /** The zip sections a recording's own sync wrote from outside its folder. */
  readonly contributors: (
    opened: OpenedRecording,
    ref: SessionFolderRef
  ) => readonly ZipExportContributor[];
  /** What only the recording's zip had, when it was kept in the browser
   *  before that zip was written to again. Never rejects. */
  readonly recallZipOnly: (
    ref: SessionFolderRef
  ) => Promise<readonly ZipExportContributor[]>;
  /** The file handle kept at Start, by the card's `sessionLockKey`, or
   *  null. Never rejects. */
  readonly recallHandle: (key: string) => Promise<WritableFileHandle | null>;
  readonly estimate: () => Promise<StorageEstimate | undefined>;
  readonly win: PickerWindow & SavePickerWindow & SheetPickerWindow;
}

export interface UnfinishedSheetActions {
  /** Load the cards, then count them and check the space. Never rejects. */
  refresh(): Promise<void>;
  /** Write the card's zip into `target`; call it in the click. */
  complete(key: string, target: CompleteTarget): Promise<void>;
  /** Start "Complete all": the guide of the first card opens. */
  completeAll(): void;
  /** Open the guide that names the file to pick. */
  openGuide(key: string): void;
  /** Leave the guide (and "Complete all"). */
  closeGuide(): void;
  /** Ask to confirm the loss of these cards (all open ones when empty). */
  askLoss(keys: readonly string[]): void;
  /** The confirmed loss: delete the browser copies. Never rejects. */
  confirmLoss(): Promise<void>;
  /** Pick a folder (read-only), match its zips against open cards, and
   *  once the scan finished, free the browser copies whose zip is
   *  complete. Never rejects. */
  matchFolder(): Promise<void>;
  /** As `matchFolder`, for multiple picked zip files. */
  matchFiles(): Promise<void>;
  /** Stop an active zip matching scan (a stopped scan frees nothing). */
  cancelMatch(): void;
  /** Stop the free of complete copies at once: a zip read in progress is
   *  cut short and frees nothing, a release already started finishes, and
   *  the cards not freed wait for the next finished scan. */
  stopFree(): void;
  closeDialog(): void;
  /** "Continue to setup", once every card is decided. */
  close(): void;
}

/** The folder a card stands for, without its screen state. */
function refOf(card: UnfinishedCard): SessionFolderRef {
  return { scenarioName: card.scenarioName, sessionName: card.sessionName };
}

function zipNameOf(card: UnfinishedCard): string {
  if (
    card.zipMatch &&
    (card.zipMatch.status === 'complete' ||
      card.zipMatch.status === 'incomplete')
  ) {
    return card.zipMatch.fileName;
  }
  return card.fileName ?? `${card.sessionName}.zip`;
}

/**
 * The name the save dialog suggests for a new file: never the old zip's own
 * name, because a dialog that lets the user overwrite it truncates the old
 * zip before the carry-over reads it.
 */
function newFileNameOf(card: UnfinishedCard): string {
  return `${zipNameOf(card).replace(/\.zip$/i, '')}-complete.zip`;
}

const REFUSAL_TEXT: Record<string, string> = {
  unproven: 'the write could not be confirmed',
  grown: 'the recording gained files after the zip was built',
  'no-metadata': 'the recording has no session.json',
  locked: 'another tab is recording into it',
  recording: 'this page is recording into it',
  'storage-failed': 'the browser storage refused',
};

/** What a release cut short after its mark leaves: the repair at the next
 *  load (`loadUnfinished`) deletes the rest of the browser copy. */
const REST_REMOVED_LATER =
  'Part of the browser copy may already be removed; the rest is removed the next time the recorder checks for incomplete zips.';

/** The notice of a complete zip whose browser copy the release kept;
 *  `retry` says how to try again. */
function keptText(
  card: UnfinishedCard,
  fileName: string,
  reason: string,
  retry = 'Try again.'
): string {
  if (reason === 'no-metadata' && recordingStartOf(card.sessionName) === null) {
    // The repair rebuilds session.json from the folder name's start time;
    // without one no attempt can ever succeed.
    return `The zip is written to ${fileName}, but without a session.json: the folder name holds no start time to rebuild one from, so trying again cannot help. Keep the zip, and use Accept loss to delete the browser copy.`;
  }
  switch (reason) {
    case 'zip-differs':
      return `${fileName} does not hold the recording exactly as this browser does, so the browser copy was kept. Save as a new file, and keep ${fileName} until then.`;
    case 'zip-only-unreadable':
      return `${fileName} holds the recording, but the QR, point and log files of its first zip can no longer be read from this browser and may be missing from it. The browser copy was kept: keep every zip of this recording, then use Accept loss to delete the copy.`;
    case 'not-compared':
      return `${fileName} was not compared with the browser copy to its end, so that copy was kept. ${retry}`;
  }
  return `The zip is complete in ${fileName}, but the browser copy was kept: ${REFUSAL_TEXT[reason] ?? reason}. ${retry}`;
}

/** The card's notice for an attempt that wrote nothing. */
function nothingWritten(
  outcome: Exclude<CompleteOutcome, { kind: 'written' }>,
  target: CompleteTarget,
  card: UnfinishedCard
): CardNotice {
  switch (outcome.kind) {
    case 'cancelled':
      return {
        kind: 'warn',
        text:
          target === 'same-file'
            ? `The file picker was closed without a file, so nothing was written. ${ZIP_UNCHANGED}`
            : `The save dialog was closed, so nothing was saved. ${ZIP_UNCHANGED}`,
      };
    case 'unavailable':
      return {
        kind: 'warn',
        text: `This browser cannot open a file picker, so nothing was written. ${ZIP_UNCHANGED}`,
      };
    case 'wrong-file':
      return {
        kind: 'warn',
        text: `${outcome.fileName} holds another recording's zip, so nothing was written. ${ZIP_UNCHANGED} Pick ${zipNameOf(card)}.`,
      };
    case 'unknown-identity':
      return {
        kind: 'warn',
        text: `The recorder cannot tell whether ${outcome.fileName} is this recording's own zip, so nothing was written. ${ZIP_UNCHANGED} Save as a new file, or accept the loss.`,
        noRetry: true,
      };
    case 'unreadable-file':
      return {
        kind: 'warn',
        text: `${outcome.fileName} does not read as a zip, so nothing was written. ${ZIP_UNCHANGED} Try again, or save as a new file.`,
      };
    case 'failed':
      return {
        kind: 'err',
        text: `Writing failed: ${outcome.message}. ${ZIP_UNCHANGED} The recording is still in browser storage.`,
      };
  }
}

/** What a verified write left on the phone, and which zips to keep. It
 *  does not depend on whether the browser copy's delete finished. */
function writtenZipText(
  card: UnfinishedCard,
  outcome: Extract<CompleteOutcome, { kind: 'written' }>,
  target: CompleteTarget
): string {
  const { fileName } = outcome;
  if (target === 'same-file' && fileName === card.fileName) {
    const images = card.stats ? `, with all ${card.stats.images} images` : '';
    return `Zip complete: ${fileName}${images}.`;
  }
  if (!outcome.carriedOver && fileName === card.fileName) {
    // The new file was saved over the old zip: the write truncated it
    // before anything could be carried, so there is nothing to keep.
    return `Complete zip saved as ${fileName}, over the old ${fileName}: its QR, point and log files are gone.`;
  }
  if (!outcome.carriedOver) {
    // Written from the browser copy alone: the QR images, the point
    // export and the session log are only in the old zip.
    // Without a known name there may be no old zip at all (a status-unknown
    // recording), so the advice is conditional.
    return card.fileName === null
      ? `Complete zip saved as ${fileName}. If you still have the old zip, keep it too: it holds the QR, point and log files the new one lacks.`
      : `Complete zip saved as ${fileName}. Keep both: the old ${card.fileName} also holds the QR, point and log files the new one lacks.`;
  }
  const beside =
    card.fileName !== null && card.fileName !== fileName
      ? ` The incomplete ${card.fileName} is still next to it: copy the new one off the phone.`
      : '';
  return `Complete zip saved as ${fileName}.${beside}`;
}

function freedMatchNotice(match: {
  readonly fileName: string;
  readonly endMarkerOnly?: boolean;
}): string {
  return match.endMarkerOnly
    ? `Browser copy freed: ${match.fileName} holds the recording (only the end marker was missing).`
    : `Browser copy freed: every file is in ${match.fileName}.`;
}

/** The deadline of one card's read before a free: it runs only while the
 *  read runs and restarts at each progress step. */
interface ReadDeadline {
  readonly signal: AbortSignal;
  /** Starts the clock again (at the read's start and at each step). */
  readonly renew: () => void;
  /** Stops the clock (the read answered; a release may take its time). */
  readonly stop: () => void;
  /** Ends the read now (Stop was tapped). */
  readonly abort: () => void;
}

function readDeadline(): ReadDeadline {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => clearTimeout(timer);
  return {
    signal: controller.signal,
    renew: () => {
      stop();
      if (controller.signal.aborted) return;
      timer = setTimeout(() => controller.abort(), RECHECK_TIMEOUT_MS);
    },
    stop,
    abort: () => {
      stop();
      controller.abort();
    },
  };
}

/** The zip a release may have to compare, within `deadline` for each file. */
function shown(
  file: () => Promise<File>,
  deadline: ReadDeadline
): ZipToCompare {
  return { file, signal: deadline.signal, onStep: deadline.renew };
}

function proofOf(
  outcome: Extract<CompleteOutcome, { kind: 'written' }>,
  deadline: ReadDeadline
): ReleaseProof {
  return {
    kind: 'verified-write',
    bytes: outcome.bytes,
    sizeReadBack: outcome.sizeReadBack,
    filesInZip: outcome.filesInZip,
    zip: shown(() => outcome.handle.getFile(), deadline),
  };
}

export function createUnfinishedSheetActions(
  deps: UnfinishedSheetDeps
): UnfinishedSheetActions {
  const state = (): UnfinishedSheetState =>
    selectUnfinishedSheet(deps.getStore().getState());
  const cardOf = (key: string) => state().cards.find((c) => c.key === key);
  /** The kept file handles, recalled when the guide opens, so the click
   *  that follows reaches the picker without waiting on IndexedDB (the
   *  browser's user activation for the picker is short). A read still
   *  running is reused; each use waits on it at most its own
   *  `RECALL_TIMEOUT_MS`, so a read that never settles holds no attempt. */
  const recalled = new Map<string, WritableFileHandle | null>();
  const reading = new Map<string, Promise<WritableFileHandle | null>>();
  const readOf = (key: string): Promise<WritableFileHandle | null> => {
    const running = reading.get(key);
    if (running !== undefined) return running;
    const read = deps
      .recallHandle(key)
      .then((handle) => {
        recalled.set(key, handle);
        return handle;
      })
      .finally(() => reading.delete(key));
    reading.set(key, read);
    return read;
  };
  const recallOf = (
    card: UnfinishedCard
  ): Promise<WritableFileHandle | null> => {
    if (recalled.has(card.key)) {
      return Promise.resolve(recalled.get(card.key) ?? null);
    }
    const read = readOf(card.key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        log.warn(`The kept zip handle of ${card.key} did not come in time`);
        resolve(null);
      }, RECALL_TIMEOUT_MS);
    });
    return Promise.race([read, late]).finally(() => clearTimeout(timer));
  };

  /** The zip each card's match was read from: the free reads it again before
   *  it deletes, and its writable handle (from a multi-file pick only,
   *  never from a picked directory) is used first when completing a
   *  matched incomplete card. */
  const matchedZips = new Map<string, PickedZipSource>();
  const matchedHandleOf = (key: string) =>
    matchedZips.get(key)?.writableHandle ?? null;
  let activeMatchAbort: AbortController | null = null;
  let matchRunId = 0;
  /** Cards whose last read before a free was cut off by its deadline: the
   *  next free reads them after the others, so a card that always stalls
   *  costs its own wait last. */
  const cutOffKeys = new Set<string>();
  /** The deadline of the zip read the free runs now, which Stop ends. */
  let activeRead: ReadDeadline | null = null;

  function toCardMatch(outcome: ZipMatchOutcome): CardZipMatch {
    if (outcome.status === 'complete') {
      return {
        status: 'complete',
        identity: outcome.identity,
        fileName: outcome.fileName,
        zipBytes: outcome.zipBytes,
        filesChecked: outcome.filesChecked,
        filesFound: outcome.filesFound,
        ...(outcome.endMarkerOnly ? { endMarkerOnly: true } : {}),
      };
    }
    return {
      status: 'incomplete',
      identity: outcome.identity,
      fileName: outcome.fileName,
      zipBytes: outcome.zipBytes,
      filesChecked: outcome.filesChecked,
      filesFound: outcome.filesFound,
      missingImages: outcome.missingImages,
      missingOther: outcome.missingOther,
      allExistingSizesMatch: outcome.allExistingSizesMatch,
    };
  }

  function isStrictlyBetterMatch(
    outcome: ZipMatchOutcome,
    prev: CardZipMatch | null
  ): boolean {
    if (
      prev === null ||
      prev.status === 'none' ||
      prev.status === 'uncomparable'
    ) {
      return true;
    }
    if (outcome.status === 'complete') {
      return (
        prev.status !== 'complete' ||
        (prev.endMarkerOnly === true && outcome.endMarkerOnly !== true)
      );
    }
    if (prev.status === 'complete') return false;
    return outcome.filesFound > prev.filesFound;
  }

  function recordCardMatch(key: string, outcome: ZipMatchOutcome): void {
    const prev = cardOf(key)?.zipMatch ?? null;
    if (
      outcome.writableHandle === null &&
      matchedHandleOf(key) !== null &&
      !isStrictlyBetterMatch(outcome, prev)
    ) {
      return;
    }
    deps
      .getStore()
      .dispatch(cardZipMatched({ key, match: toCardMatch(outcome) }));
    if ((cardOf(key)?.zipMatch ?? null) !== prev) {
      matchedZips.set(key, outcome.source);
    }
  }

  /** A finished scan sets each compared card to this scan's best match
   *  (worse ones included), so the kept zip follows that match. */
  function syncZipsToScan(
    comparedKeys: Iterable<string>,
    matches: ReadonlyMap<string, ZipMatchOutcome>
  ): void {
    for (const key of comparedKeys) {
      const source = matches.get(key)?.source;
      if (source !== undefined) matchedZips.set(key, source);
      else matchedZips.delete(key);
    }
  }

  /** A card's recording as the matcher opens it. */
  function candidateOf(card: UnfinishedCard): MatchCandidateSession {
    return {
      key: card.key,
      openSession: async () =>
        (await deps.openRecording(refOf(card)))?.session ?? null,
    };
  }

  /**
   * The card's match read again from the zip it came from, by the
   * matcher's own rules (the end-marker-only rule included): one zip
   * directory read under the matcher's caps. Anything but a complete
   * match, also a zip that cannot be read or a card without a kept zip,
   * comes back as the match its card shows instead. The deadline runs only
   * during the read and restarts at each progress step, so it cuts off a
   * stall, not a large recording read slowly; a read still running when it
   * passes is dropped and counts as unread.
   */
  async function recheckMatch(
    card: UnfinishedCard,
    deadline: ReadDeadline
  ): Promise<Recheck> {
    const zip = matchedZips.get(card.key);
    if (zip === undefined)
      return { kind: 'changed', match: { status: 'none' } };
    deadline.renew();
    try {
      const result = await matchPickedZips([candidateOf(card)], [zip], {
        signal: deadline.signal,
        onProgress: deadline.renew,
      });
      if (result.cancelled) {
        log.warn(`Reading the zip of ${card.key} again timed out`);
        return { kind: 'unread', cutOff: true };
      }
      const outcome = result.matches.get(card.key);
      if (outcome?.status === 'complete') return { kind: 'complete', outcome };
      if (outcome !== undefined) {
        return { kind: 'changed', match: toCardMatch(outcome), outcome };
      }
      const reason = result.uncomparable.get(card.key);
      return {
        kind: 'changed',
        match:
          reason === undefined
            ? { status: 'none' }
            : { status: 'uncomparable', reason },
      };
    } catch (err) {
      log.warn(`Reading the zip of ${card.key} again failed:`, err);
      return { kind: 'unread', cutOff: deadline.signal.aborted };
    } finally {
      deadline.stop();
    }
  }

  /** Why a free was not confirmed, in one line: the zip lost files, the
   *  browser copy gained some (more files to check than at the match), or
   *  the browser copy could not be read. */
  function changedText(
    card: UnfinishedCard,
    recheck: Extract<Recheck, { kind: 'changed' }>
  ): string {
    const before = card.zipMatch;
    const name = zipNameOf(card);
    if (recheck.match.status === 'uncomparable') {
      return 'The browser copy could not be read, so nothing was freed. Try again.';
    }
    if (
      before?.status === 'complete' &&
      recheck.outcome !== undefined &&
      recheck.outcome.filesChecked > before.filesChecked
    ) {
      return `The recording gained files after ${name} was checked, so nothing was freed. Complete the zip to add them.`;
    }
    return `${name} changed since it was checked, so nothing was freed. Pick the zip again to check it.`;
  }

  /** A free the zip read again did not confirm: the card stays open with
   *  the new result as its match, and nothing is deleted. */
  function keepChanged(
    card: UnfinishedCard,
    recheck: Extract<Recheck, { kind: 'changed' }>
  ): void {
    if (recheck.outcome !== undefined) {
      matchedZips.set(card.key, recheck.outcome.source);
    } else {
      matchedZips.delete(card.key);
    }
    const text = changedText(card, recheck);
    deps.getStore().dispatch(
      cardZipRechecked({
        key: card.key,
        match: recheck.match,
        notice: { kind: 'warn', text },
      })
    );
  }

  /** A free whose zip read did not answer: nothing is deleted, and the
   *  card is open again with its match and kept zip as they were, since
   *  nothing new is known; the free after the next finished scan reads the
   *  zip again first. */
  function keepUnread(card: UnfinishedCard, cutOff: boolean): void {
    const why = cutOff ? 'was not read in time' : 'could not be read';
    deps.getStore().dispatch(
      cardSettled({
        key: card.key,
        phase: 'open',
        notice: {
          kind: 'warn',
          text: `${zipNameOf(card)} ${why}, so nothing was freed. It is read again after the next scan.`,
        },
      })
    );
  }

  function cancelMatch(): void {
    activeMatchAbort?.abort();
    activeMatchAbort = null;
  }

  function matchSummaryNotice(
    checked: number,
    total: number,
    unreadable: number,
    cancelled: boolean,
    comparedKeys: ReadonlySet<string>,
    uncomparable: ReadonlyMap<string, unknown>,
    matches: ReadonlyMap<string, ZipMatchOutcome>
  ): string {
    if (cancelled) {
      return `Stopped after checking ${checked} of ${total} zip${total === 1 ? '' : 's'}.`;
    }
    if (total === 0) return 'No .zip files were found there.';
    const cards = state().cards.filter((c) => c.phase === 'open');
    const isAmbiguous = (key: string) => uncomparable.get(key) === 'ambiguous';
    // A compared card shows this scan's match once the scan is finished.
    const statusOf = (c: UnfinishedCard) =>
      comparedKeys.has(c.key)
        ? (matches.get(c.key)?.status ?? 'none')
        : c.zipMatch?.status;
    const completeCount = cards.filter(
      (c) => !isAmbiguous(c.key) && statusOf(c) === 'complete'
    ).length;
    const incompleteCount = cards.filter(
      (c) => !isAmbiguous(c.key) && statusOf(c) === 'incomplete'
    ).length;
    const noneCount = cards.filter(
      (c) =>
        comparedKeys.has(c.key) &&
        statusOf(c) !== 'complete' &&
        statusOf(c) !== 'incomplete'
    ).length;
    const uncomparableCount = cards.filter(
      (c) =>
        uncomparable.has(c.key) &&
        (isAmbiguous(c.key) ||
          (statusOf(c) !== 'complete' && statusOf(c) !== 'incomplete'))
    ).length;
    const uncomparablePart =
      uncomparableCount > 0
        ? `, ${uncomparableCount} could not be compared`
        : '';
    const skipped =
      unreadable > 0
        ? ` (${unreadable} unreadable file${unreadable === 1 ? '' : 's'} skipped)`
        : '';
    return `Checked ${checked} zip${checked === 1 ? '' : 's'}: ${completeCount} complete, ${incompleteCount} missing files, ${noneCount} not found${uncomparablePart}${skipped}.`;
  }

  async function runMatch(
    sources: readonly PickedZipSource[],
    controller: AbortController,
    runId: number
  ): Promise<void> {
    const store = deps.getStore();
    store.dispatch(matchScanStarted(sources.length));
    const candidates = state()
      .cards.filter((c) => c.phase === 'open')
      .map((card) => ({
        key: card.key,
        openSession: async () =>
          (await deps.openRecording(refOf(card)))?.session ?? null,
      }));
    let lastProgressAt = -Infinity;
    let lastPhase: 'indexing' | 'zips' | null = null;
    try {
      const result = await matchPickedZips(candidates, sources, {
        signal: controller.signal,
        onProgress: (p) => {
          if (runId !== matchRunId || controller.signal.aborted) return;
          const now = Date.now();
          const phaseChanged = p.phase !== lastPhase;
          const done = p.checked >= p.total;
          if (
            !phaseChanged &&
            !done &&
            now - lastProgressAt < PROGRESS_INTERVAL_MS
          ) {
            return;
          }
          lastProgressAt = now;
          lastPhase = p.phase;
          store.dispatch(
            matchScanProgressed({
              phase: p.phase,
              checked: p.checked,
              total: p.total,
              sessionFilesRead: p.sessionFilesRead,
            })
          );
        },
        onMatch: (key, outcome) => {
          if (runId !== matchRunId || controller.signal.aborted) return;
          recordCardMatch(key, outcome);
        },
      });
      if (activeMatchAbort === controller) activeMatchAbort = null;
      if (runId !== matchRunId) return;
      if (!result.cancelled) {
        syncZipsToScan(result.comparedKeys, result.matches);
      }
      store.dispatch(
        matchScanFinished({
          checked: result.checked,
          total: result.total,
          unreadable: result.unreadable,
          cancelled: result.cancelled,
          comparedKeys: [...result.comparedKeys],
          uncomparable: Object.fromEntries(result.uncomparable),
          matches: Object.fromEntries(
            [...result.matches].map(([key, outcome]) => [
              key,
              toCardMatch(outcome),
            ])
          ),
          notice: matchSummaryNotice(
            result.checked,
            result.total,
            result.unreadable,
            result.cancelled,
            result.comparedKeys,
            result.uncomparable,
            result.matches
          ),
        })
      );
      await checkSpace();
      // A stopped scan frees nothing; a newer scan frees after itself.
      if (!result.cancelled && runId === matchRunId) await freeComplete();
    } catch (err) {
      log.warn('Matching picked zips failed:', err);
      if (activeMatchAbort === controller) activeMatchAbort = null;
      if (runId !== matchRunId) return;
      store.dispatch(
        matchScanFinished({
          checked: 0,
          total: sources.length,
          unreadable: 0,
          cancelled: true,
          notice: 'Matching zips failed. No files were changed.',
        })
      );
    }
  }

  /** Shows why a pick could not start a scan. A scan in flight only gets
   *  the notice: settling it here would end its guard on Free while it
   *  still reads zips. `activeMatchAbort` is null once a scan is cancelled,
   *  so a cancelled scan still unwinding is settled here; its late matches
   *  are dropped by the abort checks, so it can change no card. */
  function reportPickProblem(notice: string): void {
    if (activeMatchAbort !== null) {
      deps.getStore().dispatch(matchScanNoticed(notice));
      return;
    }
    deps.getStore().dispatch(
      matchScanFinished({
        checked: 0,
        total: 0,
        unreadable: 0,
        cancelled: false,
        notice,
      })
    );
  }

  async function matchFolder(): Promise<void> {
    const picker = deps.win.showDirectoryPicker;
    const store = deps.getStore();
    if (typeof picker !== 'function') {
      reportPickProblem(
        'This browser cannot pick a folder. Try "Pick zip files" instead.'
      );
      return;
    }
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await picker.call(deps.win, { mode: 'read' });
    } catch (err) {
      if (classifyPickerRejection(err) === 'cancelled') return;
      log.warn('Picking a zip folder failed:', err);
      reportPickProblem(
        'Could not open that folder. Try a subfolder or use "Pick zip files".'
      );
      return;
    }
    if (refusedWhileBusy()) return;
    cancelMatch();
    const controller = new AbortController();
    const runId = ++matchRunId;
    activeMatchAbort = controller;
    store.dispatch(matchScanStarted(0));
    let sources: PickedZipSource[];
    try {
      sources = await collectZipSourcesFromDirectory(dir, controller.signal);
    } catch (err) {
      log.warn('Reading picked zip folder failed:', err);
      if (activeMatchAbort === controller) activeMatchAbort = null;
      if (runId !== matchRunId) return;
      store.dispatch(
        matchScanFinished({
          checked: 0,
          total: 0,
          unreadable: 0,
          cancelled: false,
          notice:
            'Could not read that folder. Try a subfolder or use "Pick zip files".',
        })
      );
      return;
    }
    if (runId !== matchRunId) return;
    await runMatch(sources, controller, runId);
  }

  async function matchFiles(): Promise<void> {
    const picker = deps.win.showOpenFilePicker;
    if (typeof picker !== 'function') {
      reportPickProblem('This browser cannot open a multi-file picker.');
      return;
    }
    let handles: WritableFileHandle[];
    try {
      handles = await picker.call(deps.win, {
        multiple: true,
        types: [
          {
            description: ZIP_FILE_TYPE.description,
            accept: { [ZIP_FILE_TYPE.mimeType]: [ZIP_FILE_TYPE.extension] },
          },
        ],
      });
    } catch (err) {
      if (classifyPickerRejection(err) === 'cancelled') return;
      log.warn('Picking zip files failed:', err);
      reportPickProblem('Could not open those zip files.');
      return;
    }
    if (handles.length === 0) return;
    if (refusedWhileBusy()) return;
    cancelMatch();
    const controller = new AbortController();
    const runId = ++matchRunId;
    activeMatchAbort = controller;
    await runMatch(zipSourcesFromPickedFiles(handles), controller, runId);
  }

  /** Whether a pick that resolved now must start no scan: the pick
   *  buttons are disabled while a card is busy, but a picker opened before
   *  can still resolve then, and a scan must not run beside a write or a
   *  free (it could change what they read). The sheet then says why
   *  (`selectBusyPickNotice`) until no card is busy; the last scan's result
   *  stays as it was. */
  function refusedWhileBusy(): boolean {
    if (!state().cards.some(isBusy)) return false;
    deps.getStore().dispatch(busyPickRefused());
    return true;
  }

  /**
   * After a finished scan: frees every open card whose zip is complete, one
   * at a time, each only on a fresh read of its zip. Cards whose last read
   * was cut off go last. Nothing starts while a scan runs; a free held off
   * by a busy card is marked deferred by the slice and runs once that card
   * settles (`freeIfDeferred`). Stop ends it at once (a release already
   * started finishes), and the cards it did not free go back to waiting.
   */
  async function freeComplete(): Promise<void> {
    const completeKeys = state()
      .cards.filter(
        (c) => c.phase === 'open' && c.zipMatch?.status === 'complete'
      )
      .map((c) => c.key);
    const keys = [
      ...completeKeys.filter((k) => !cutOffKeys.has(k)),
      ...completeKeys.filter((k) => cutOffKeys.has(k)),
    ];
    // Dispatched with no key too: the slice then clears a deferred mark
    // whose complete cards are gone.
    const store = deps.getStore();
    store.dispatch(autoFreeStarted(keys));
    const started = state().cards.some(
      (c) => c.phase === 'deleting' && c.autoFree
    );
    if (!started) return;
    try {
      await freeEach(keys);
    } finally {
      store.dispatch(autoFreeEnded());
    }
    await checkSpace();
  }

  /** Runs a free a busy card held off, once no card is busy and no
   *  "Complete all" waits for its next pick. Never rejects. */
  async function freeIfDeferred(): Promise<void> {
    const current = state();
    if (
      current.autoFreeStatus !== 'deferred' ||
      current.queue !== null ||
      current.cards.some(isBusy)
    ) {
      return;
    }
    try {
      await freeComplete();
    } catch (err) {
      log.error('Freeing complete copies failed:', err);
    }
  }

  /** A card this free still has to read and release. */
  function isBeingFreed(
    card: UnfinishedCard | undefined
  ): card is UnfinishedCard {
    return card?.phase === 'deleting' && card.zipMatch?.status === 'complete';
  }

  const isStopping = () => state().autoFreeStatus === 'stopping';

  /** The zip may have been replaced or deleted since it was matched: only a
   *  match read again just now frees the browser copy. Each card gets its
   *  own deadline (recheckMatch stops it), which Stop can end at once: the
   *  read is read-only, and a card is freed only on a read that ran to its
   *  end. */
  async function readAgain(card: UnfinishedCard): Promise<Recheck> {
    const deadline = readDeadline();
    activeRead = deadline;
    try {
      return await recheckMatch(card, deadline);
    } finally {
      activeRead = null;
    }
  }

  async function freeEach(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      // Stop ends the free here, between cards: a release already started
      // has finished.
      if (isStopping()) break;
      const card = cardOf(key);
      if (!isBeingFreed(card)) continue;
      const recheck = await readAgain(card);
      // Stop cut this read short: it frees nothing and says nothing; the
      // card waits for the next free with the cards not reached.
      if (recheck.kind === 'unread' && isStopping()) break;
      if (recheck.kind === 'unread' && recheck.cutOff) cutOffKeys.add(key);
      else cutOffKeys.delete(key);
      if (recheck.kind === 'unread') keepUnread(card, recheck.cutOff);
      else if (recheck.kind === 'changed') keepChanged(card, recheck);
      else await freeMatched(card, recheck.outcome);
    }
  }

  /** Releases a card whose zip, read again just now, still holds every
   *  file, with the proof of that fresh read. `releaseUnfinished` never
   *  rejects, so the catch guards a release dep that breaks that contract:
   *  such a throw may have deleted part of the browser copy already, so
   *  that card stays open with its own warning, and the free goes on with
   *  the next card. */
  async function freeMatched(
    card: UnfinishedCard,
    outcome: Extract<ZipMatchOutcome, { status: 'complete' }>
  ): Promise<void> {
    let released: ReleaseOutcome;
    // Stop ends the comparison a release may begin with; the delete itself
    // hears of no stop.
    const deadline = readDeadline();
    activeRead = deadline;
    try {
      released = await deps.release(refOf(card), {
        kind: 'matched-zip',
        zip: shown(() => outcome.source.getFile(), deadline),
        identity: outcome.identity,
        filesChecked: outcome.filesChecked,
        filesFound: outcome.filesFound,
        ...(outcome.endMarkerOnly ? { endMarkerOnly: true } : {}),
      });
    } catch (err) {
      log.error(`Freeing the browser copy of ${card.key} failed:`, err);
      deps.getStore().dispatch(
        cardSettled({
          key: card.key,
          phase: 'open',
          notice: {
            kind: 'warn',
            text: `Freeing the browser copy failed, so it may be partly removed. ${outcome.fileName} is complete: keep it. The rest is freed after the next scan or with Accept loss.`,
          },
        })
      );
      return;
    } finally {
      deadline.stop();
      activeRead = null;
    }
    // Cut short by Stop: the card waits for the next free without a word.
    const unread =
      released.kind === 'refused' && released.reason === 'not-compared';
    if (unread && isStopping()) return;
    // A release cut short after its mark is committed: the card counts as
    // freed and offers no action on a browser copy that is partly gone.
    deps.getStore().dispatch(
      released.kind !== 'refused'
        ? cardSettled({
            key: card.key,
            phase: 'done',
            notice:
              released.kind === 'released'
                ? { kind: 'ok', text: freedMatchNotice(outcome) }
                : {
                    kind: 'warn',
                    text: `The zip is complete in ${outcome.fileName}. ${REST_REMOVED_LATER}`,
                  },
          })
        : cardSettled({
            key: card.key,
            phase: 'open',
            notice: {
              kind: 'warn',
              text: keptText(
                card,
                outcome.fileName,
                released.reason,
                'It is tried again after the next scan.'
              ),
            },
          })
    );
  }

  async function countCards(): Promise<void> {
    for (const card of state().cards) {
      if (card.stats !== null) continue;
      try {
        const opened = await deps.openRecording(refOf(card));
        if (opened === null) continue;
        const stats = await deps.countFolder(opened.session);
        deps.getStore().dispatch(cardStatsFound({ key: card.key, ...stats }));
      } catch (err) {
        log.warn(`Could not count ${card.key}:`, err);
      }
    }
  }

  /** How many loads `refresh` started; the newest one's answer decides. */
  let loadsStarted = 0;

  async function checkSpace(): Promise<void> {
    try {
      const estimate = await deps.estimate();
      deps.getStore().dispatch(spaceChecked(freeStorageBytes(estimate)));
    } catch (err) {
      log.warn('Could not check the free space:', err);
    }
  }

  async function refresh(): Promise<void> {
    const store = deps.getStore();
    const resets = (): number => selectRecordingCounter(store.getState());
    // Only the newest load decides. The reset at a new recording makes the
    // list unknown again (that recording may leave an incomplete zip), so
    // an answer read before it counts for nothing; and of two overlapping
    // loads (a refused Start reloads while the setup screen's load runs)
    // the older read the list first, so its answer must not overwrite the
    // newer one's, nor bring back a card decided in between.
    const before = resets();
    const load = ++loadsStarted;
    const stale = (): boolean => {
      if (resets() !== before) {
        log.info(
          'Dropped a load of the unfinished recordings from before a reset'
        );
        return true;
      }
      if (load !== loadsStarted) {
        log.info(
          'Dropped a load of the unfinished recordings: a newer one runs'
        );
        return true;
      }
      return false;
    };
    store.dispatch(unfinishedLoadStarted());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), LOAD_TIMEOUT_MS);
    });
    try {
      const found = await Promise.race([deps.load(), timeout]);
      if (stale()) return;
      if (found === 'timeout') {
        log.warn(
          `Loading the unfinished recordings took over ${LOAD_TIMEOUT_MS} ms`
        );
        store.dispatch(unfinishedLoadFailed());
        return;
      }
      store.dispatch(unfinishedLoaded(found));
      if (found.unlisted.length > 0) {
        log.info(
          `${found.unlisted.length} recording(s) with status unknown (no list entry)`
        );
      }
    } catch (err) {
      if (stale()) return;
      log.warn('Could not load the unfinished recordings:', err);
      store.dispatch(unfinishedLoadFailed());
      return;
    } finally {
      clearTimeout(timer);
    }
    await countCards();
    await checkSpace();
  }

  /** The next card of "Complete all", whose guide opens. */
  function continueQueue(): void {
    const next = state().queue?.[0];
    if (next !== undefined) openGuide(next);
  }

  async function settleWritten(
    card: UnfinishedCard,
    outcome: Extract<CompleteOutcome, { kind: 'written' }>,
    target: CompleteTarget
  ): Promise<void> {
    const store = deps.getStore();
    if (!outcome.verified) {
      store.dispatch(
        cardSettled({
          key: card.key,
          phase: 'open',
          notice: {
            kind: 'err',
            text: `${outcome.fileName} was written, but reading it back did not match. The recording is still in browser storage: try again, or save as a new file.`,
          },
        })
      );
      return;
    }
    let released: ReleaseOutcome;
    const deadline = readDeadline();
    try {
      released = await deps.release(refOf(card), proofOf(outcome, deadline));
    } catch (err) {
      // `releaseUnfinished` never rejects: this guards a release dep that
      // breaks that contract. The zip is written and verified, so the
      // write's "unchanged" failure line would be false; the advice about
      // the zips on the phone ("Keep both", "saved over the old zip") holds
      // however the release ended.
      log.error(`Freeing the browser copy of ${card.key} failed:`, err);
      store.dispatch(
        cardSettled({
          key: card.key,
          phase: 'open',
          notice: {
            kind: 'warn',
            text: `${writtenZipText(card, outcome, target)} Freeing the browser copy failed, so it may be partly removed: keep ${outcome.fileName}, and use Accept loss to delete the rest.`,
          },
        })
      );
      return;
    } finally {
      deadline.stop();
    }
    if (released.kind === 'refused') {
      store.dispatch(
        cardSettled({
          key: card.key,
          phase: 'open',
          notice: {
            kind: 'warn',
            text: keptText(card, outcome.fileName, released.reason),
          },
        })
      );
      return;
    }
    // A release cut short after its mark is committed: the card is decided
    // and offers no action on a browser copy that is partly gone.
    const zipText = writtenZipText(card, outcome, target);
    store.dispatch(
      cardSettled({
        key: card.key,
        phase: 'done',
        notice:
          released.kind === 'released'
            ? { kind: 'ok', text: `${zipText} Browser copy deleted.` }
            : { kind: 'warn', text: `${zipText} ${REST_REMOVED_LATER}` },
      })
    );
    continueQueue();
    // Its zip no longer needs room: the warning before Start may lift.
    await checkSpace();
  }

  function handleForComplete(
    card: UnfinishedCard
  ): Promise<WritableFileHandle | null> {
    const matched = matchedHandleOf(card.key);
    return matched !== null ? Promise.resolve(matched) : recallOf(card);
  }

  async function complete(key: string, target: CompleteTarget): Promise<void> {
    await completeCard(key, target);
    await freeIfDeferred();
  }

  async function completeCard(
    key: string,
    target: CompleteTarget
  ): Promise<void> {
    const card = cardOf(key);
    if (card === undefined || card.phase !== 'open') return;
    cancelMatch();
    const store = deps.getStore();
    store.dispatch(writeStarted(key));
    if (cardOf(key)?.phase !== 'writing') return;
    try {
      // All at once: the picker must open while the click still counts.
      const [opened, storedHandle, zipOnly] = await Promise.all([
        deps.openRecording(refOf(card)),
        handleForComplete(card),
        deps.recallZipOnly(refOf(card)),
      ]);
      if (opened === null) {
        store.dispatch(
          cardSettled({
            key,
            phase: 'open',
            notice: {
              kind: 'err',
              text: `The browser copy could not be opened, so nothing was written. ${ZIP_UNCHANGED}`,
            },
          })
        );
        // Most often the folder is gone (released by Stop a moment ago):
        // a fresh load drops a card it no longer finds.
        await refresh();
        return;
      }
      const report = throttleProgress((p) =>
        store.dispatch(
          writeProgressed({
            key,
            filesDone: p.filesDone,
            filesTotal: p.filesTotal,
          })
        )
      );
      const outcome = await deps.complete(target, {
        sessionHandle: opened.session,
        // A new file still reads the kept zip, for its carry-over.
        storedHandle,
        suggestedName:
          target === 'new-file' ? newFileNameOf(card) : zipNameOf(card),
        contributors: deps.contributors(opened, refOf(card)),
        zipOnly,
        prepare: () => deps.prepare(opened.session, refOf(card)),
        onProgress: report,
        win: deps.win,
      });
      if (outcome.kind === 'written') {
        await settleWritten(card, outcome, target);
      } else {
        store.dispatch(
          cardSettled({
            key,
            phase: 'open',
            notice: nothingWritten(outcome, target, card),
          })
        );
      }
    } catch (err) {
      log.error(`Completing ${key} failed:`, err);
      store.dispatch(
        cardSettled({
          key,
          phase: 'open',
          notice: {
            kind: 'err',
            text: `Writing failed. ${ZIP_UNCHANGED} The recording is still in browser storage.`,
          },
        })
      );
    }
  }

  function completeAll(): void {
    // Smallest first: each finished zip frees its browser copy, which makes
    // room for the next, larger one on a nearly full phone. Skip cards whose
    // zip is already matched complete.
    const open = state()
      .cards.filter(
        (c) => c.phase === 'open' && c.zipMatch?.status !== 'complete'
      )
      .sort(
        (a, b) => (a.stats?.bytes ?? Infinity) - (b.stats?.bytes ?? Infinity)
      );
    deps.getStore().dispatch(queueStarted(open.map((c) => c.key)));
    continueQueue();
  }

  function openGuide(key: string): void {
    const card = cardOf(key);
    if (card !== undefined) {
      void recallOf(card).catch((err) => {
        log.warn(`Pre-reading the kept zip handle of ${card.key} failed:`, err);
      });
    }
    deps.getStore().dispatch(dialogOpened({ kind: 'guide', key }));
  }

  function closeGuide(): void {
    deps.getStore().dispatch(dialogClosed());
    deps.getStore().dispatch(queueStopped());
    void freeIfDeferred();
  }

  function askLoss(keys: readonly string[]): void {
    // "All" is all the sheet lists: a complete copy is freed by itself.
    const chosen =
      keys.length > 0
        ? keys
        : selectShownCards(state())
            .filter((c) => c.phase === 'open')
            .map((c) => c.key);
    deps.getStore().dispatch(dialogOpened({ kind: 'loss', keys: chosen }));
  }

  /** How a confirmed loss of `card` ended. `releaseUnfinished` never
   *  rejects: the catch guards a release dep that breaks that contract, so
   *  the card opens again instead of staying `deleting` with every button
   *  off. */
  async function lossSettled(
    card: UnfinishedCard
  ): Promise<Parameters<typeof cardSettled>[0]> {
    const key = card.key;
    const asItWas = `as it was${card.listed ? ', incomplete' : ''}`;
    let released: ReleaseOutcome;
    try {
      released = await deps.release(refOf(card), {
        kind: 'accepted-loss',
        confirmed: true,
      });
    } catch (err) {
      log.error(`Deleting the browser copy of ${key} failed:`, err);
      return {
        key,
        phase: 'open',
        notice: {
          kind: 'err',
          text: 'Deleting the browser copy failed, so it may be partly removed. Try again.',
        },
      };
    }
    if (released.kind === 'released') {
      return {
        key,
        phase: 'lost',
        notice: {
          kind: 'gone',
          text: `Loss accepted. The browser copy is deleted; the zip on your phone stays ${asItWas}.`,
        },
      };
    }
    if (released.kind === 'interrupted') {
      return {
        key,
        phase: 'lost',
        notice: {
          kind: 'gone',
          text: `Loss accepted. ${REST_REMOVED_LATER} The zip on your phone stays ${asItWas}.`,
        },
      };
    }
    return {
      key,
      phase: 'open',
      notice: {
        kind: 'err',
        text: `The browser copy could not be deleted: ${REFUSAL_TEXT[released.reason] ?? released.reason}. Nothing was lost; try again.`,
      },
    };
  }

  async function confirmLoss(): Promise<void> {
    const dialog = state().dialog;
    if (dialog?.kind !== 'loss') return;
    cancelMatch();
    const store = deps.getStore();
    // Every card shows "Deleting..." until its release answers, and the
    // dialog is gone, so a second tap cannot confirm twice.
    store.dispatch(lossStarted(dialog.keys));
    store.dispatch(queueStopped());
    for (const key of dialog.keys) {
      const card = cardOf(key);
      if (card === undefined || card.phase !== 'deleting') continue;
      store.dispatch(cardSettled(await lossSettled(card)));
    }
    await checkSpace();
    await freeIfDeferred();
  }

  return {
    refresh,
    complete,
    completeAll,
    openGuide,
    closeGuide,
    askLoss,
    confirmLoss,
    matchFolder,
    matchFiles,
    cancelMatch,
    stopFree: () => {
      deps.getStore().dispatch(autoFreeStopped());
      if (isStopping()) activeRead?.abort();
    },
    closeDialog: () => deps.getStore().dispatch(dialogClosed()),
    close: () => {
      matchedZips.clear();
      deps.getStore().dispatch(sheetClosed());
    },
  };
}
