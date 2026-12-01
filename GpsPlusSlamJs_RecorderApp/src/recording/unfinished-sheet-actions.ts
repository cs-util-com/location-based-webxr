/**
 * What the unfinished-zips sheet's buttons do: load the cards, complete a
 * recording's zip into the file on the phone (or a new file), "Complete
 * all" as a queue of single picks, and accept a loss. Every attempt ends
 * in the store as a decided card or an open card with one sentence of
 * what happened; a cancel or a failure never changes the zip on the phone.
 *
 * @see unfinished-sheet-actions.ts.md
 */

import type {
  PickerWindow,
  SavePickerWindow,
  WritableFileHandle,
} from 'gps-plus-slam-app-framework/storage/save-target';
import type { ZipExportContributor } from 'gps-plus-slam-app-framework/storage/zip-export';
import { recordingStartOf } from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  cardSettled,
  cardStatsFound,
  dialogClosed,
  dialogOpened,
  isUndecided,
  lossStarted,
  queueStarted,
  queueStopped,
  selectUnfinishedSheet,
  sheetClosed,
  spaceChecked,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  writeProgressed,
  writeStarted,
  type CardNotice,
  type UnfinishedCard,
  type UnfinishedSheetState,
} from '../state/unfinished-sheet-slice';
import type { SessionFolderRef } from '../storage/session-folders';
import { spaceBeforeStart } from '../storage/storage-space';
import type {
  CompleteOutcome,
  CompleteTarget,
  CompleteZipRequest,
} from './complete-zip';
import { throttleProgress } from './progress-throttle';
import type {
  ReleaseOutcome,
  ReleaseProof,
  UnfinishedRecordings,
} from './unfinished-recordings';

const log = createLogger('UnfinishedSheet');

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

/** The sentence every cancel and failure ends with. */
export const ZIP_UNCHANGED =
  'The zip on your phone is unchanged, no worse than before.';

interface SheetStore {
  dispatch(action: { type: string }): unknown;
  getState(): unknown;
}

/** A recording's folders, as a completion needs them. */
interface OpenedRecording {
  readonly session: FileSystemDirectoryHandle;
  /** The scenario folder (its `refPoints/`); null for the flat layout. */
  readonly scenario: FileSystemDirectoryHandle | null;
}

export interface UnfinishedSheetDeps {
  readonly getStore: () => SheetStore;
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
  /** The file handle kept at Start, by the card's `sessionLockKey`, or
   *  null. Never rejects. */
  readonly recallHandle: (key: string) => Promise<WritableFileHandle | null>;
  readonly estimate: () => Promise<StorageEstimate | undefined>;
  readonly win: PickerWindow & SavePickerWindow;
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
  closeDialog(): void;
  /** "Continue to setup", once every card is decided. */
  close(): void;
}

/** The folder a card stands for, without its screen state. */
function refOf(card: UnfinishedCard): SessionFolderRef {
  return { scenarioName: card.scenarioName, sessionName: card.sessionName };
}

function zipNameOf(card: UnfinishedCard): string {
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

/** The notice of a written zip whose browser copy the release kept. */
function keptText(
  card: UnfinishedCard,
  fileName: string,
  reason: string
): string {
  if (reason === 'no-metadata' && recordingStartOf(card.sessionName) === null) {
    // The repair rebuilds session.json from the folder name's start time;
    // without one no attempt can ever succeed.
    return `The zip is written to ${fileName}, but without a session.json: the folder name holds no start time to rebuild one from, so trying again cannot help. Keep the zip, and use Accept loss to delete the browser copy.`;
  }
  return `The zip is complete in ${fileName}, but the browser copy was kept: ${REFUSAL_TEXT[reason] ?? reason}. Try again.`;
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

/** The card's notice once its zip is complete and its browser copy gone. */
function completedText(
  card: UnfinishedCard,
  outcome: Extract<CompleteOutcome, { kind: 'written' }>,
  target: CompleteTarget
): string {
  const { fileName } = outcome;
  if (target === 'same-file' && fileName === card.fileName) {
    const images = card.stats ? `, with all ${card.stats.images} images` : '';
    return `Zip complete: ${fileName}${images}. Browser copy deleted.`;
  }
  if (!outcome.carriedOver && fileName === card.fileName) {
    // The new file was saved over the old zip: the write truncated it
    // before anything could be carried, so there is nothing to keep.
    return `Complete zip saved as ${fileName}, over the old ${fileName}: its QR, point and log files are gone. Browser copy deleted.`;
  }
  if (!outcome.carriedOver) {
    // Written from the browser copy alone: the QR images, the point
    // export and the session log are only in the old zip.
    // Without a known name there may be no old zip at all (a status-unknown
    // recording), so the advice is conditional.
    return card.fileName === null
      ? `Complete zip saved as ${fileName}. If you still have the old zip, keep it too: it holds the QR, point and log files the new one lacks. Browser copy deleted.`
      : `Complete zip saved as ${fileName}. Keep both: the old ${card.fileName} also holds the QR, point and log files the new one lacks. Browser copy deleted.`;
  }
  const beside =
    card.fileName !== null && card.fileName !== fileName
      ? ` The incomplete ${card.fileName} is still next to it: copy the new one off the phone.`
      : '';
  return `Complete zip saved as ${fileName}.${beside} Browser copy deleted.`;
}

function proofOf(
  outcome: Extract<CompleteOutcome, { kind: 'written' }>
): ReleaseProof {
  return {
    kind: 'verified-write',
    bytes: outcome.bytes,
    sizeReadBack: outcome.sizeReadBack,
    filesInZip: outcome.filesInZip,
  };
}

export function createUnfinishedSheetActions(
  deps: UnfinishedSheetDeps
): UnfinishedSheetActions {
  const state = (): UnfinishedSheetState =>
    selectUnfinishedSheet(
      deps.getStore().getState() as Parameters<typeof selectUnfinishedSheet>[0]
    );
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

  async function checkSpace(): Promise<void> {
    try {
      // Only the zips still to be rewritten: a completed or lost card's
      // size no longer needs room.
      const sizes = state()
        .cards.filter(isUndecided)
        .map((c) => c.stats?.bytes ?? 0);
      const estimate = await deps.estimate();
      deps.getStore().dispatch(spaceChecked(spaceBeforeStart(estimate, sizes)));
    } catch (err) {
      log.warn('Could not check the free space:', err);
    }
  }

  async function refresh(): Promise<void> {
    const store = deps.getStore();
    store.dispatch(unfinishedLoadStarted());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), LOAD_TIMEOUT_MS);
    });
    try {
      const found = await Promise.race([deps.load(), timeout]);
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
    const released = await deps.release(refOf(card), proofOf(outcome));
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
    store.dispatch(
      cardSettled({
        key: card.key,
        phase: 'done',
        notice: {
          kind: 'ok',
          text: completedText(card, outcome, target),
        },
      })
    );
    continueQueue();
    // Its zip no longer needs room: the warning before Start may lift.
    await checkSpace();
  }

  async function complete(key: string, target: CompleteTarget): Promise<void> {
    const card = cardOf(key);
    if (card === undefined || card.phase !== 'open') return;
    const store = deps.getStore();
    store.dispatch(writeStarted(key));
    if (cardOf(key)?.phase !== 'writing') return;
    try {
      // Both at once: the picker must open while the click still counts.
      const [opened, storedHandle] = await Promise.all([
        deps.openRecording(refOf(card)),
        recallOf(card),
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
    // room for the next, larger one on a nearly full phone.
    const open = state()
      .cards.filter((c) => c.phase === 'open')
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
  }

  function askLoss(keys: readonly string[]): void {
    const chosen =
      keys.length > 0
        ? keys
        : state()
            .cards.filter((c) => c.phase === 'open')
            .map((c) => c.key);
    deps.getStore().dispatch(dialogOpened({ kind: 'loss', keys: chosen }));
  }

  async function confirmLoss(): Promise<void> {
    const dialog = state().dialog;
    if (dialog?.kind !== 'loss') return;
    const store = deps.getStore();
    // Every card shows "Deleting..." until its release answers, and the
    // dialog is gone, so a second tap cannot confirm twice.
    store.dispatch(lossStarted(dialog.keys));
    store.dispatch(queueStopped());
    for (const key of dialog.keys) {
      const card = cardOf(key);
      if (card === undefined || card.phase !== 'deleting') continue;
      const released = await deps.release(refOf(card), {
        kind: 'accepted-loss',
        confirmed: true,
      });
      store.dispatch(
        released.kind === 'released'
          ? cardSettled({
              key,
              phase: 'lost',
              notice: {
                kind: 'gone',
                text: `Loss accepted. The browser copy is deleted; the zip on your phone stays as it was${card.listed ? ', incomplete' : ''}.`,
              },
            })
          : cardSettled({
              key,
              phase: 'open',
              notice: {
                kind: 'err',
                text: `The browser copy could not be deleted: ${REFUSAL_TEXT[released.reason] ?? released.reason}. Nothing was lost; try again.`,
              },
            })
      );
    }
    await checkSpace();
  }

  return {
    refresh,
    complete,
    completeAll,
    openGuide,
    closeGuide,
    askLoss,
    confirmLoss,
    closeDialog: () => deps.getStore().dispatch(dialogClosed()),
    close: () => deps.getStore().dispatch(sheetClosed()),
  };
}
