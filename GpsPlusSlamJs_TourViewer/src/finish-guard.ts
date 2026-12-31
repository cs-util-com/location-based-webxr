/**
 * The creator's save cannot be forgotten (UI round 1, U2; owner decision
 * 2026-10-06: one big tapped Save, and a warning before leaving unsaved).
 * Pure rules over what the page knows; `creator-setup.ts` renders them and
 * `main.ts` / `archive-open.ts` ask `leaveNeedsConfirm` before the page or
 * the tour goes away.
 *
 * @see finish-guard.ts.md
 */

export interface FinishGuardInput {
  /** An AR session is running. */
  readonly sessionLive: boolean;
  /** This device can run AR (a phone); false on a desktop. */
  readonly arAvailable: boolean;
  /** Objects placed, edited or moved since the last Finish. */
  readonly placedCount: number;
  /** Objects deleted since the last Finish. */
  readonly deletedCount: number;
  /** The tour's own fields (its name, a station's frame) changed since the
   *  last Finish. */
  readonly tourChanged: boolean;
  /** Codes measured or improved that no Finish has written yet (the code
   *  book's `toWrite`, code book plan M4c-1). */
  readonly codeCount: number;
  /** The last Finish's rebuilt file, and whether a save delivered it. */
  readonly rebuilt: { readonly delivered: boolean } | null;
  /** The draft backs changes up on this device (false once a backup write
   *  failed or no store could open, while one is on its way, or no tour is
   *  open, or its manifest has not settled, or its draft is still opening). */
  readonly draftPersists: boolean;
  /** The last Finish failed (its retry must stay reachable). */
  readonly finishFailed: boolean;
  /** An edit waits for the draft question (`draft-edit-gate.ts`): held in
   *  memory only, in no backup and no tour file. */
  readonly editWaits: boolean;
  /** A text typed in AR stands in its field and nowhere else: refused in the
   *  sheet (`creator-ar-edit.ts` `holdsText`) or not saved in the form of a
   *  new item (`creator-placement.ts` `holdsText`). */
  readonly textWaits: boolean;
}

const FINISH = "Finish - rebuild the zip";
const FINISH_UNSAVED = "Finish and save your changes";

const LEAVE_WITH_BACKUP =
  "The updated tour file is not saved yet. Leave anyway? Your changes stay on this phone, and you can finish and save them later.";
const LEAVE_WITHOUT_BACKUP =
  "Your changes are not saved anywhere yet, and this device holds no backup copy of them. Leave anyway and lose them?";
const LEAVE_EDIT_WAITS =
  "Your last change waits for your answer about the unsaved work and is not kept anywhere yet. Leave anyway and lose it?";
const LEAVE_TEXT_WAITS =
  "A text you typed in AR is not saved. Leave anyway and lose it?";

/** The question before the page or the tour goes away: it promises the
 *  phone keeps the work only while the draft backs it up (U2 milestone
 *  review #3). */
export function leaveQuestion(input: FinishGuardInput): string {
  // No backup at all: the plain question covers what waits too.
  if (!input.draftPersists) return LEAVE_WITHOUT_BACKUP;
  if (input.editWaits) return LEAVE_EDIT_WAITS;
  return input.textWaits ? LEAVE_TEXT_WAITS : LEAVE_WITH_BACKUP;
}

export function changedSinceFinish(input: FinishGuardInput): boolean {
  return (
    input.placedCount > 0 ||
    input.deletedCount > 0 ||
    input.tourChanged ||
    input.codeCount > 0
  );
}

/** Work that has not reached a saved tour file. */
export function unsavedWork(input: FinishGuardInput): boolean {
  return (
    changedSinceFinish(input) ||
    (input.rebuilt !== null && !input.rebuilt.delivered)
  );
}

/** Finish's label: after AR with changes not finished (the back gesture
 *  ends a session without a Finish), it leads with saving them. */
export function finishButtonText(input: FinishGuardInput): string {
  return !input.sessionLive && changedSinceFinish(input)
    ? FINISH_UNSAVED
    : FINISH;
}

/** On a phone, Finish steps aside while the rebuilt file waits for its
 *  save, so the save is the page's one primary action; a desktop keeps it
 *  (editing on the page and finishing again is its flow). */
export function hideFinishForResult(input: FinishGuardInput): boolean {
  return (
    input.arAvailable &&
    !input.finishFailed &&
    !input.sessionLive &&
    !changedSinceFinish(input) &&
    input.rebuilt !== null &&
    !input.rebuilt.delivered
  );
}

/** Leaving (the page, or for another tour) asks first while a rebuilt
 *  file was not saved, and - when no backup holds them - while there are
 *  unfinished changes at all (U2 milestone review #3). With the draft, the
 *  changes are offered again, so they never ask. */
export function leaveNeedsConfirm(input: FinishGuardInput): boolean {
  if (input.editWaits || input.textWaits) return true;
  if (input.rebuilt !== null && !input.rebuilt.delivered) return true;
  return !input.draftPersists && unsavedWork(input);
}
