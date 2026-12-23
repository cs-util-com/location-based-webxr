/**
 * The work of the open tour that is not in its file yet, and what the page
 * does about it (pure): save it, ask before leaving, or let a save wait.
 *
 * @see unsaved-work.ts.md
 */

/** What is under way on the page. */
export interface OpenWork {
  /** A save runs. */
  readonly saving: boolean;
  /** A save built a file that has not arrived anywhere. */
  readonly undelivered: boolean;
  /** Changes of the tour since its last save. */
  readonly changes: number;
  /** An edit waits for the draft question: work not yet applied. */
  readonly waiting: boolean;
  /** A field is being typed in: in no tour and no draft yet. */
  readonly typing: boolean;
  /** A text stands in its field that the tour did not take. */
  readonly keptText: boolean;
  /** A delete's Undo is still offered. */
  readonly undoOffered: boolean;
  /** An item is being moved, turned or sized in the 3D view. */
  readonly gesture: boolean;
}

/** Whether a save has something to put into the file. */
export function toSave(work: OpenWork): boolean {
  return (
    work.saving ||
    work.undelivered ||
    work.changes > 0 ||
    work.waiting ||
    work.typing
  );
}

/** Whether leaving the page or the tour would lose something. */
export function leavingLoses(work: OpenWork): boolean {
  return toSave(work) || work.keptText;
}

/** Whether a save must not cut in now. Never for a text the tour did not
 *  take: no save can end that. */
export function holdsSave(work: OpenWork): boolean {
  return work.undoOffered || work.gesture || work.typing;
}
