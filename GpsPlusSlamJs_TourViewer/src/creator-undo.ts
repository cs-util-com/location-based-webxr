/**
 * The persistent Undo of the creator's AR action strip: one chip that takes
 * back the tour document's last step when that step is one the page offered
 * - a delete, a Move to the ring, an item's edit in the AR sheet, or a settle
 * that changed a stored code automatically together with the stations and
 * objects it moved (one step).
 *
 * The callers OFFER a step right after taking it (`object-editing.ts` at a
 * delete and a move, `ar-edit/ar-edit-commands.ts` at an item's edit,
 * `creator-settle.ts` at a settle's commit); the offer
 * stands while the document stays where that step left it (the same open,
 * the same revision, every code the step set still at that text), because
 * the document's undo takes back its LAST step. Single level: a tap takes
 * the offered step back and offers nothing further; a refused tap keeps it.
 *
 * @see creator-undo.ts.md
 */

import type { CreatorDocument } from "./creator-document.js";
import { FINISH_RUNS_WAIT } from "./finish-status.js";
import {
  NOT_BACKED_UP,
  SAVED_AT_NEXT_FINISH,
  type WrittenOutcome,
} from "./object-editing.js";
import type { SettleUndoneLog } from "./tour-authoring-actions.js";
import {
  codeSavedText,
  documentCodes,
  documentObjects,
  nextStep,
  type TourDocumentState,
} from "./tour-document.js";

/** The chip with nothing to take back. */
export const UNDO_IDLE = "Undo";
/** The chip while a tap's draft writes run (the async-UI rule). */
export const UNDO_BUSY = "Undoing…";

/** A step the strip can take back. */
export interface UndoOffer {
  /** What a tap takes back, in words: `delete "Gate"`, "the code's
   *  improvement". The chip reads "Undo: " and this. */
  readonly target: string;
  /** Only the visit it was taken in can take it back (a Move, a delete of
   *  an item placed or moved in that visit: what its undo puts back is still
   *  to be settled, which only that visit does); the visit's end lets it go.
   *  Absent: it outlives the visit. */
  readonly ofVisit?: true;
  /** Take it back: the document's undo with what follows it (the scene,
   *  the log, the note naming what was undone). Settles once the draft
   *  writes it caused did (true: all landed); null when nothing was taken
   *  back - refused, which the run says in words itself. `written`: a
   *  Finish wrote the tour since the offer, so the saved zip has the step
   *  (`SAVED_AT_NEXT_FINISH`). */
  run(written: boolean): Promise<boolean> | null;
  /** Told once when the offer goes and nobody took it (a later step,
   *  another offer, a withdrawal, its visit's end, a tour's close): what its undo needed
   *  can go too. */
  dropped?(): void;
}

/** The chip's text: what a tap takes back, "Undo" with nothing, and
 *  "Undoing…" while a tap's writes run. */
export function undoChipText(target: string | null, busy: boolean): string {
  if (busy) return UNDO_BUSY;
  return target === null ? UNDO_IDLE : `Undo: ${target}`;
}

/** How a settle changed one code's saved text: an automatic improvement
 *  (`replace`) or an automatic move to the poster's new spot; null for a
 *  code the settle only re-minted from this visit's own measurement, or
 *  re-applied after a failed Finish. (A code-spot move back is written
 *  before the settle's step, so it is outside the history.) */
export type SettleCodeChange = "improvement" | "move" | null;

/**
 * What the strip's Undo names a settle's step by, from the codes whose
 * saved text the step changed (each with how): one automatic change by
 * its kind, several by their count (a re-minted code is not counted). Null - no offer - when no automatic change is
 * among them: the undo is the one of an automatic code change, and a
 * settle that only refined this visit's own measurement has nothing a
 * creator would recognise as a thing to take back.
 */
export function settleUndoTarget(
  changes: readonly SettleCodeChange[],
): string | null {
  // Only the automatic changes count: a re-minted code beside them is the
  // measurement refined, not a thing the creator would take back.
  const automatic = changes.filter((c) => c !== null);
  if (automatic.length === 0) return null;
  if (automatic.length === 1) {
    return automatic[0] === "move"
      ? "the code's move"
      : "the code's improvement";
  }
  return `the ${String(automatic.length)} codes' new positions`;
}

/** What an undo from `before` to `after` put back: the codes whose saved
 *  text changed, the station frames and the objects that moved (each at
 *  its geo after). */
function wentBack(
  before: TourDocumentState,
  after: TourDocumentState,
): Pick<SettleUndoneLog, "levelIds" | "stations" | "objects"> {
  const savedBefore = new Map(
    documentCodes(before).map((c) => [c.levelId, c.saved]),
  );
  const framesBefore = new Map(
    before.stations.map((s) => [s.id, JSON.stringify(s.geo)]),
  );
  const objectsBefore = new Map(
    documentObjects(before).map((o) => [
      o.object.id,
      JSON.stringify(o.object.geo),
    ]),
  );
  return {
    levelIds: documentCodes(after).flatMap((c) =>
      savedBefore.has(c.levelId) && savedBefore.get(c.levelId) !== c.saved
        ? [c.levelId]
        : [],
    ),
    stations: after.stations.flatMap((s) =>
      framesBefore.has(s.id) && framesBefore.get(s.id) !== JSON.stringify(s.geo)
        ? [{ id: s.id, geo: s.geo }]
        : [],
    ),
    objects: documentObjects(after).flatMap(({ object }) =>
      objectsBefore.has(object.id) &&
      objectsBefore.get(object.id) !== JSON.stringify(object.geo)
        ? [{ id: object.id, geo: object.geo }]
        : [],
    ),
  };
}

/** What an undo of a settle says it put back: the codes it took back, or
 *  - none of them (one changed since) - only the stations and objects. */
function settleUndoneSentence(target: string, codes: number): string {
  if (codes === 0) {
    return `Undone: ${target} - the stations and objects it moved are back, but the code changed since and keeps its newer position.`;
  }
  return codes > 1
    ? `Undone: ${target} - the codes and everything that moved with them are back where they were.`
    : `Undone: ${target} - the code and everything that moved with it are back where they were.`;
}

/** Added when the step had corrected the visit's own items too: a creator
 *  who meant the code learns that they lost their correction. */
const ITEMS_UNCORRECTED =
  "The items placed, moved or turned in that visit lost their correction too: they are as you left them.";

/**
 * The strip's tap on a settle's step: the document's undo,
 * which takes back the codes' texts with the stations and objects the
 * settle moved in ONE step (the hand letting go of the codes it took back
 * is `creator-codes.ts`'s listener). Logged (`tourAuthoring/settleUndone`),
 * then `changed` brings the scene and the readout along, and `sayWritten`
 * names what was undone once its draft writes settled - what actually went back,
 * that the visit's own items stand uncorrected again when they do,
 * and that the next Finish saves it when a Finish already wrote the
 * change. Null when the document refused (a Finish rebuilds) or had
 * nothing to take back - said in words for a refusal.
 */
export function undoSettle(deps: {
  readonly tour: Pick<CreatorDocument, "state" | "undo">;
  /** What the strip named the step (`settleUndoTarget`). */
  readonly target: string;
  /** The visit the tap is made in. */
  readonly visit: number;
  /** The visit whose settle took the step (its `settled` action's). */
  readonly settledVisit: number;
  /** The items placed, moved or turned in that visit, which the step
   *  corrected. */
  readonly settledItems: readonly string[];
  /** A Finish wrote the tour since the settle: the zip has the change. */
  readonly written: boolean;
  log(payload: SettleUndoneLog): void;
  changed(): void;
  /** Says a refusal. */
  say(text: string): void;
  /** Says the outcome once the draft writes ended
   *  (`ObjectEditing.announceWritten`). */
  sayWritten(
    writes: Promise<boolean>,
    outcome: (ok: boolean) => WrittenOutcome,
  ): Promise<boolean>;
}): Promise<boolean> | null {
  const { tour, target } = deps;
  const before = tour.state();
  const undone = tour.undo();
  if (undone.kind === "nothing") return null;
  if (undone.kind === "refused") {
    deps.say(
      undone.reason === "saving"
        ? FINISH_RUNS_WAIT
        : "That could not be undone: a photo it brings back is no longer on this device.",
    );
    return null;
  }
  const back = wentBack(before, tour.state());
  deps.log({
    arVisitIndex: deps.visit,
    settledVisitIndex: deps.settledVisit,
    atMs: Date.now(),
    what: target,
    ...back,
  });
  deps.changed();
  const uncorrected = back.objects.some((o) =>
    deps.settledItems.includes(o.id),
  );
  return deps.sayWritten(undone.backedUp, (ok) => ({
    text: [
      ok
        ? settleUndoneSentence(target, back.levelIds.length)
        : `Undone: ${target}, but ${NOT_BACKED_UP}`,
      ...(uncorrected ? [ITEMS_UNCORRECTED] : []),
      ...(deps.written ? [SAVED_AT_NEXT_FINISH] : []),
    ].join(" "),
    failed: !ok,
  }));
}

export interface CreatorUndoDom {
  /** The chip (`#setup-undo`). */
  readonly button: Pick<
    HTMLButtonElement,
    "disabled" | "hidden" | "addEventListener"
  >;
  /** Its text (the chip's label span; the icon stays). */
  readonly label: Pick<HTMLElement, "textContent">;
}

export interface CreatorUndo {
  /** A step was just taken: offer it while the document stays where it
   *  left it. Replaces any earlier offer. */
  offer(offer: UndoOffer): void;
  /** What a tap would take back now, or null. */
  target(): string | null;
  /** Bring the chip in line (the readout's render calls it). */
  render(): void;
  /** `offer` no longer stands (a failed Finish forgot its settle): it
   *  goes, if it is the one offered; any other offer stays. */
  withdraw(offer: UndoOffer): void;
  /** The visit ended: an offer that is only that visit's goes. */
  endVisit(): void;
  /** A tour closed: the offer goes. */
  reset(): void;
}

/** An offer, with where the document stood as it was made. */
interface Offered {
  readonly generation: number;
  readonly revision: number;
  readonly offer: UndoOffer;
  /** The Finishes so far: one more by the tap means the zip has it. */
  readonly finishes: number;
}

export function wireCreatorUndo(deps: {
  /** The page's tour document: where it stands in its history. */
  readonly tour: Pick<CreatorDocument, "state">;
  readonly dom: CreatorUndoDom;
  /** A Finish rebuilds the zip: the document refuses an undo meanwhile
   *  (`canStep`), so the chip is disabled. */
  locked(): boolean;
  /** Object mode: the strip's other chips are away, and the chip shows
   *  only while it has something to take back or runs. */
  aside(): boolean;
  /** Finishes that wrote the tour since it opened. */
  finishesWritten(): number;
}): CreatorUndo {
  const { tour, dom } = deps;
  let offered: Offered | null = null;
  /** A tap's draft writes are running. */
  let busy = false;
  /** What was offered as the finger went down on the chip; undefined
   *  without a press (a key). */
  let pressed: Offered | null | undefined;

  /** The offer goes, untaken. */
  function letGo(): void {
    const gone = offered;
    offered = null;
    gone?.offer.dropped?.();
  }

  /** The offer, while the document stands where its step left it: the
   *  same open, the same revision, and every code the step set still at
   *  that text - a code changes without a step of its own (the code-spot
   *  rule's confirmation), and the document's undo then leaves it. */
  function current(): UndoOffer | null {
    if (offered === null) return null;
    const state = tour.state();
    const codesMoved = (nextStep(state, "undo")?.codes ?? []).some(
      (c) => codeSavedText(state, c.id) !== c.from,
    );
    if (
      offered.generation !== state.generation ||
      offered.revision !== state.revision ||
      codesMoved
    ) {
      letGo();
      return null;
    }
    return offered.offer;
  }

  function render(): void {
    const offer = current();
    const text = undoChipText(offer?.target ?? null, busy);
    if (dom.label.textContent !== text) dom.label.textContent = text;
    const disabled = busy || offer === null || deps.locked();
    if (dom.button.disabled !== disabled) dom.button.disabled = disabled;
    const hidden = deps.aside() && offer === null && !busy;
    if (dom.button.hidden !== hidden) dom.button.hidden = hidden;
  }

  dom.button.addEventListener("pointerdown", () => {
    pressed = offered;
  });
  dom.button.addEventListener("click", () => {
    // The press left a field, whose text became a newer step: the chip named
    // another one, so its new name is read first.
    const another = pressed !== undefined && pressed !== offered;
    pressed = undefined;
    if (another || busy || deps.locked()) return;
    // Checked again at the tap: a change that rendered nothing may have
    // landed since the chip was drawn.
    const standing = offered;
    const offer = current();
    offered = null;
    if (standing === null || offer === null) {
      render();
      return;
    }
    const writes = offer.run(deps.finishesWritten() > standing.finishes);
    if (writes === null) {
      // Refused (said in the note): the chip stays as it was.
      offered = standing;
      render();
      return;
    }
    busy = true;
    render();
    void writes
      .catch(() => false)
      .finally(() => {
        busy = false;
        render();
      });
  });

  return {
    offer(offer) {
      letGo();
      const { generation, revision } = tour.state();
      const finishes = deps.finishesWritten();
      offered = { generation, revision, offer, finishes };
      render();
    },
    target: () => current()?.target ?? null,
    render,
    withdraw(offer) {
      if (offered?.offer !== offer) return;
      letGo();
      render();
    },
    endVisit() {
      if (offered?.offer.ofVisit !== true) return;
      letGo();
      render();
    },
    reset() {
      letGo();
      render();
    },
  };
}
