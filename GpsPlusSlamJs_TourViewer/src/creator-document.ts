/**
 * The tour document as the phone's creator page holds it: a handle over
 * the shared `tourDocument` slice (`tour-document.ts`) - the one copy of
 * the tour both pages edit - with what the slice must never hold kept
 * beside it in side tables keyed by object id: a photo's picture (a Blob)
 * and where an object was placed in AR (its odometry pose in one visit).
 * Every change goes through the slice's actions after its own guards
 * (`canPlace`, `objectFits`, `canStep`); the draft follows the document
 * from a listener (`followDocument`), never from the gesture.
 *
 * @see creator-document.ts.md
 */

import {
  isAnyOf,
  type TypedStartListening,
  type UnknownAction,
} from "@reduxjs/toolkit";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import {
  createEmptyTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { isHeldEdit } from "./draft-edit-gate.js";
import type { BroughtFile } from "./draft-persistence.js";
import {
  canPlace,
  canStep,
  documentObjects,
  isCodeChange,
  isDocumentEdit,
  manifestNow,
  nextStep,
  objectFits,
  picturesNeeded,
  selectTourDocument,
  stationEditChange,
  detailsChange,
  effectiveDetails,
  tourDocumentActions,
  tourDocumentReducer,
  tourFieldChanges,
  TOUR_HISTORY_LIMIT,
  type LevelText,
  type SettleChange,
  type SettleKept,
  type StationEdit,
  type TourDocumentState,
  type TourRestore,
  type TourSaveProgress,
} from "./tour-document.js";
import {
  draftableObject,
  followDocument,
  followSave,
  type TourDocumentDraft,
} from "./tour-document-draft.js";
import { newObjectId } from "./content-placement.js";
import { newTourId } from "./tour-file-key.js";
import type { VisitPlacement } from "./visit-settle.js";

/**
 * Where a station a visit started is anchored in that visit's odometry:
 * the AR placement of the item it was started for (the station's anchor
 * stands where that item stood), and the item's id, whose moment the
 * anchor settles at. The settle re-poses such a station together with its
 * visit's objects, so it stays anchored at its first item.
 */
interface StationPlacement extends Pick<VisitPlacement, "visit" | "local"> {
  readonly item: string;
}

/** One of this page's entries: the object as the document holds it, with
 *  its picture and its AR placement from the side tables. */
interface PlacedEntry {
  readonly object: TourObject;
  readonly blob?: Blob;
  /** Where it was placed in AR, kept for the settle. Absent for an object
   *  that came back from a draft: it has only its geo. */
  readonly placement?: VisitPlacement;
}

/** One object of the tour as the creator sees it now (the document's
 *  `documentObjects`), its entry joined with the side tables. */
export type CreatorObject = Omit<
  ReturnType<typeof documentObjects>[number],
  "placed"
> & { readonly placed: PlacedEntry | null };

/** A change the document took: `backedUp` settles once every draft write
 *  it caused settled - true when all landed, or when no draft follows. */
export interface DocumentChange {
  readonly backedUp: Promise<boolean>;
  /** The change waits for the answer to the draft question
   *  (`draft-edit-gate.ts`): it is not in the document yet, lands once
   *  Restore or "Delete it" let it through, and is dropped when the
   *  question is put off. `backedUp` then settles after its landing (true
   *  for a dropped one: nothing of it was left unsaved). */
  readonly held?: true;
  /** A held change's end: true once it landed, false when it was
   *  dropped. Absent for a change the document took at once. */
  readonly landed?: Promise<boolean>;
}

/** A placement the document took: `object` as the document holds it, and
 *  `ownStation` whether it started its own station, as its caller asked
 *  ("New station here", D8: then `object` names that station). */
type PlacedChange = DocumentChange & {
  readonly object: TourObject;
  readonly ownStation: boolean;
};

/** The AR placement a move took the place of (none: the item had none). */
interface ReplacedPlacement {
  readonly id: string;
  readonly replaced: VisitPlacement | undefined;
}

/** What an undo did, or why it did not. */
type DocumentUndo =
  | ({ readonly kind: "undone"; readonly what: string } & DocumentChange)
  | { readonly kind: "nothing" }
  | { readonly kind: "refused"; readonly reason: "saving" | "picture-gone" };

/** What a rename did, or why it did not (in plain words). */
type DocumentRename =
  | ({ readonly kind: "renamed" } & DocumentChange)
  | { readonly kind: "unchanged" }
  | { readonly kind: "refused"; readonly reason: string };

/**
 * A settle's changes, collected before they reach the document and then
 * taken as ONE change with the codes the settle re-minted: one undo takes
 * the whole settle back (or leads to its `kept` state, a step of its own
 * before it), and the draft follows it in one write round (still several
 * writes: the records, the settings, the codes - not one atomic backup).
 * The settle reads the document through it as its changes so far leave
 * it - the station rule reads the frames as they stand when an object
 * moves - and nothing reaches the store before `commit`. Synchronous: the
 * settle runs in one go, and nothing else edits the document meanwhile.
 */
export interface SettleBatch {
  /** The document as the changes so far leave it. */
  state(): TourDocumentState;
  /** The tour's objects as the changes so far leave them, each with this
   *  page's entry (as {@link CreatorDocument.objects}). */
  objects(): CreatorObject[];
  /** A station's frame moved (D17), its items rigidly with it; false for a
   *  station the document does not carry. */
  moveStation(stationId: string, geo: QrGeoPose): boolean;
  /** An object moved, its AR placement kept (`moved`); false for an id
   *  the document lacks. */
  move(object: TourObject): boolean;
  /** The changes so far, in order. */
  readonly changes: readonly SettleChange[];
  /** The changes and the settle's codes (`levels` saved, the hand after
   *  them) as one step named `what`; null when it took none (nothing
   *  moved and no code's text changed), and for a batch committed
   *  already. With `kept` an undo of it leads there, not to the state
   *  before (`settleApplied`): still one change, one round of writes. */
  commit(
    codes: {
      readonly levels: readonly LevelText[];
      readonly hand: LevelText | null;
      readonly kept?: SettleKept | undefined;
    },
    what: string,
  ): DocumentChange | null;
}

/** The store's state as the document's listeners read it: the document,
 *  and the page's code in hand where the store holds one (`creatorCodes`,
 *  the codes record the draft follows). */
interface CreatorDocumentRoot {
  tourDocument: TourDocumentState;
  creatorCodes?: { readonly hand: LevelText | null };
}

/** The store the document lives in (`createTourViewerStore`). */
export interface CreatorDocumentStore {
  getState(): { readonly tourDocument: TourDocumentState };
  dispatch(action: UnknownAction): unknown;
  readonly listenToDocument: TypedStartListening<CreatorDocumentRoot>;
}

export interface CreatorDocument {
  /** The slice as it stands. */
  state(): TourDocumentState;
  /** The open tour's manifest as it stands (its station frames moved, its
   *  setting and details applied: `manifestNow`); null while no tour file
   *  is open - none, or one without `tour.json` - and nothing was written
   *  yet. The same object until the document changes. */
  manifest(): TourManifest | null;
  /** The tour file as it was OPENED - not what a Finish wrote since, nor
   *  this page's changes; null while no tour file is open. */
  opened(): TourManifest | null;
  /** This page's entries (placed, edited or moved, not yet pruned by a
   *  write), in order. The same array until the document or a side table
   *  changes. */
  entries(): readonly PlacedEntry[];
  /** Ids of the written file's objects deleted and not yet written. */
  deleted(): readonly string[];
  /** The tour's objects now, each with this page's entry. */
  objects(): CreatorObject[];
  /** A photo's picture from the side table. */
  pictureOf(id: string): Blob | undefined;
  /** The AR anchors of the document's stations that an object with an AR
   *  placement started (a placement or a move): by station
   *  id, only stations the document has now. A station started without an
   *  AR placement (a draft's, a hosted one) has none. Gone with the tour,
   *  and for a station a write carried (as its items' placements are). */
  stationPlacements(): ReadonlyMap<string, StationPlacement>;
  /** Keep a photo's picture, read from the opened file (a deleted photo's,
   *  for an undo after a write took it out; a moved one's, for the draft).
   *  A record of this page that went to the draft without it is saved
   *  again: true once that write landed, false when there was no record to
   *  save or it did not land. */
  keepPicture(id: string, blob: Blob): Promise<boolean>;
  /**
   * Files brought into the tour: their bytes kept, handed to the draft, and
   * then listed with the tour's assets, so nothing names one the draft was
   * not asked to keep first. No step of its own: the item that names one is.
   * False when the draft could not keep one (it is in the tour all the
   * same); null when the tour closed meanwhile, nothing of them kept.
   */
  addFiles(files: readonly BroughtFile[]): Promise<boolean | null>;
  /** What a file brought in was called, and a video's poster; undefined for
   *  a file the opened tour came with. */
  broughtFile(id: string): Pick<BroughtFile, "name" | "posterId"> | undefined;
  /** The bytes this page has of the tour's file at `path` (`content/...`):
   *  those of one brought in here, which the opened zip does not hold. */
  bytesAt(path: string): Blob | undefined;
  /** A tour's manifest settled (null: the tour has no `tour.json`): the
   *  document opens it; anything of another tour is gone. */
  open(manifest: TourManifest | null): void;
  /** The tour closed: back to no tour, its work and side tables gone. */
  close(): void;
  /** A new object (a tap in AR): null when refused (`canPlace`). The
   *  station rule seats one naming no station (`placed`): the station
   *  holding it, or a new one anchored at it; with `ownStation` ("New
   *  station here") always a new one, even within another's radius.
   *  The result's `object` names its station. The arm is the CALLER's to take and give back:
   *  it decides when an item took it (a photo at its shutter tap, not when
   *  its encode lands), so this never reads or changes it. */
  place(
    object: TourObject,
    extras: {
      readonly blob?: Blob;
      readonly placement?: VisitPlacement;
      readonly ownStation?: boolean;
    },
    what: string,
  ): PlacedChange | null;
  /** "New station here" is armed (D8): the next placement starts its own
   *  station. */
  newStationArmed(): boolean;
  /** Arm or disarm "New station here": no edit of the tour (no undo step,
   *  no draft write). */
  armNewStation(armed: boolean): void;
  /** A pin's text changed (`objectFits`); its placement is kept. */
  edit(object: TourObject, what: string): DocumentChange | null;
  /** A station's own fields changed (its name, radius, texts, picture, or a
   *  text of its story), checked by the format's rules
   *  (`stationEditChange`): one step. Null, nothing changed, for a station
   *  the document lacks, an edit the format refuses and one that changes
   *  nothing; `stationEditChange` says which. */
  editStation(
    stationId: string,
    edit: StationEdit,
    what: string,
  ): DocumentChange | null;
  /** An object moved: it keeps its station, in or out of the circle, or
   *  changes to `joinStation`, the creator's answer (`moved`). `placement`
   *  replaces its AR placement when given (a move in AR), else it is kept
   *  (a settle's re-pose). Null, nothing kept, for an id the document
   *  lacks and a spot that station cannot carry. */
  move(
    object: TourObject,
    what: string,
    placement?: VisitPlacement,
    joinStation?: string,
  ): DocumentChange | null;
  /** An object deleted; null for an id the tour does not carry. */
  remove(id: string, what: string): DocumentChange | null;
  /** A station's frame moved (D17), its items rigidly with it; null for a
   *  station the document does not carry. */
  moveStation(
    stationId: string,
    geo: QrGeoPose,
    what: string,
  ): DocumentChange | null;
  /** A settle's changes, taken as one change at its `commit`. */
  settleBatch(): SettleBatch;
  /** The tour's name (the phone's one detail, plan W2), checked as the
   *  desktop's details form checks it (`detailsChange`: at most 80
   *  characters, counted as a reader counts them; an empty name removes
   *  the title); its other details are kept. */
  rename(name: string): DocumentRename;
  /** The tour's own fields (its name, its station frames, its setting)
   *  changed since the last write: work for a Finish though no object
   *  changed. */
  tourChanged(): boolean;
  /** A draft's work put back, already filtered by the page's rules, with
   *  its photos' pictures: one step. */
  restore(
    work: TourRestore & {
      readonly pictures: ReadonlyMap<string, Blob>;
      /** The files the draft kept: listed before what names them. */
      readonly files?: readonly BroughtFile[];
    },
    what: string,
  ): DocumentChange;
  /** One step back, unless a write runs (`canStep`) or a photo it brings
   *  back has no picture here (`picturesNeeded`). The step of a move in AR
   *  puts back the AR placement the move replaced, or none. */
  undo(): DocumentUndo;
  /** Whether `change` (a placement, a move in AR, a delete, a settle, or an edit of an
   *  item or a station) is the step an {@link undo} takes back now: it landed as a step of the
   *  open tour, and nothing changed the tour since. */
  isLastStep(change: DocumentChange): boolean;
  /** Run `settle`, the late settle of an item that landed after its visit:
   *  the step it takes, if any, is no change of the creator's
   *  ({@link isLastChange}). */
  settleLate(settle: () => void): void;
  /** Whether `change` is the creator's last one: the last step
   *  ({@link isLastStep}), or followed by nothing but late settles. For
   *  words alone: an {@link undo} takes back the late settle. */
  isLastChange(change: DocumentChange): boolean;
  /** Whether `change` (as for {@link isLastStep}) is a step of the open
   *  tour that no {@link undo} took back: whoever says how its backup ended
   *  asks first. Never for an edit that waited for the draft question. */
  stands(change: DocumentChange): boolean;
  /** Counts every edit, undo and redo (`TourDocumentState.revision`). */
  revision(): number;
  /** A save of the open tour landed `written` in the document
   *  (`saved`, dispatched by the save, `tour-document-save.ts`): the AR
   *  placements of the entries it took out go with them (not those of what
   *  still waits for the draft question: no file has it), and the station
   *  anchors of the stations it carried. */
  saveLanded(written: TourManifest): void;
  /** The Finish takes the page's save slot: it runs, and the last
   *  Finish's failure is put away (`finish-status.ts` reads it). */
  finishClaimed(): void;
  /** How far the running Finish has come; a repeat of the value held is
   *  dropped by the reducer. */
  finishProgressed(progress: TourSaveProgress): void;
  /** The Finish lets the slot go; `error` is its failure, said until the
   *  next Finish starts or the tour closes. */
  finishReleased(error?: string): void;
  /** Done waits for the code being measured (or no longer). */
  finishWaits(waits: boolean): void;
  /** The draft follows the document from now on: each edit's writes,
   *  issued by a listener after the reducer. One draft per page. */
  follow(draft: TourDocumentDraft): void;
}

export function createCreatorDocument(
  store: CreatorDocumentStore,
): CreatorDocument {
  /** The document with no tour open: the slice takes edits only into an
   *  open document, and the creator may place before any tour opens (the
   *  scan-to-open plan §9 #5) - so "no tour" is this empty one, told apart
   *  by identity. */
  const noTour = createEmptyTourManifest();
  /** Photos' pictures and AR placements, by object id: never state. A file
   *  brought in has its bytes here by its asset's id, as a save asks for
   *  either. */
  const pictures = new Map<string, Blob>();
  const brought = new Map<string, Pick<BroughtFile, "name" | "posterId">>();
  const placements = new Map<string, VisitPlacement>();
  const stationAnchors = new Map<string, StationPlacement>();
  /** Bumped when a side table changes: the entries are joined again. */
  let sideVersion = 0;
  /** The draft writes the dispatch under way issued, while one is
   *  collected (the listener runs inside the dispatch). */
  let collecting: Promise<boolean>[] | null = null;
  /** The draft writes of each held edit, by its action: its landing is a
   *  dispatch of the gate's, outside `change`. */
  const heldWrites = new Map<UnknownAction, Promise<boolean>[]>();
  /** Each held change's landing (`HeldEdit.landed`). */
  const landings = new WeakMap<
    DocumentChange,
    Promise<{ readonly before: unknown } | null>
  >();
  /** The steps {@link noteStep} noted that are still in the history, by
   *  the position each ended at, with what a move in AR replaced: `undo`
   *  puts that back. */
  const stepAt = new Map<
    number,
    { readonly taken: DocumentChange; readonly move?: ReplacedPlacement }
  >();
  /** The changes an undo took back. */
  const takenBack = new WeakSet<DocumentChange>();
  /** Per object with moves in AR that wait for the draft question: the
   *  placement the document's own pose has, and how many wait. */
  const waitingMoves = new Map<
    string,
    { landed: VisitPlacement | undefined; waiting: number }
  >();
  /** Where the document stood once a change had landed as a step. */
  const steps = new WeakMap<
    DocumentChange,
    { readonly generation: number; readonly revision: number }
  >();

  /** The late settles that ended at the revision `end`, nothing between
   *  them, and the revision they followed. */
  let settledLate: { readonly after: number; readonly end: number } | null =
    null;

  store.dispatch(tourDocumentActions.opened({ manifest: noTour }));

  function state(): TourDocumentState {
    return selectTourDocument(store.getState());
  }

  /** Dispatch `action`, collecting the draft writes it causes. */
  function change(action: UnknownAction): DocumentChange {
    const writes: Promise<boolean>[] = [];
    const outer = collecting;
    collecting = writes;
    let out: unknown;
    try {
      out = store.dispatch(action);
    } finally {
      collecting = outer;
    }
    const all = (): Promise<boolean> =>
      Promise.all(writes).then((done) => done.every(Boolean));
    if (!isHeldEdit(out)) return { backedUp: all() };
    heldWrites.set(action, writes);
    const taken: DocumentChange = {
      held: true,
      landed: out.landed.then((landed) => landed !== null),
      backedUp: out.landed.then((landed) => {
        heldWrites.delete(action);
        return landed === null ? true : all();
      }),
    };
    landings.set(taken, out.landed);
    return taken;
  }

  /** Run `then` with the document as it stood just before a held change
   *  landed; never for one dropped. */
  function heldLanding(
    taken: DocumentChange,
    then: (before: TourDocumentState) => void,
  ): Promise<void> {
    const landing = landings.get(taken);
    if (landing === undefined) return Promise.resolve();
    return landing.then((landed) => {
      if (landed !== null) {
        then(selectTourDocument(landed.before as CreatorDocumentRoot));
      }
    });
  }

  /** Note the step `action` took, `before` it now or at its landing. */
  function noteTaken(
    taken: DocumentChange,
    before: TourDocumentState,
    action: UnknownAction,
  ): DocumentChange {
    if (taken.held !== true) noteStep(taken, before, state());
    // Noted before whoever waits for `landed` hears of it.
    void heldLanding(taken, (landedBefore) => {
      noteStep(taken, landedBefore, tourDocumentReducer(landedBefore, action));
    });
    return taken;
  }

  /** The objects of `s`, each joined with the side tables. */
  function objectsOf(s: TourDocumentState): CreatorObject[] {
    return documentObjects(s).map((o) => ({
      ...o,
      placed: o.placed === null ? null : join(o.placed.object),
    }));
  }

  function join(object: TourObject): PlacedEntry {
    const blob = pictures.get(object.id);
    const placement = placements.get(object.id);
    return {
      object,
      ...(blob === undefined ? {} : { blob }),
      ...(placement === undefined ? {} : { placement }),
    };
  }

  let manifestMemo: {
    readonly key: readonly unknown[];
    readonly value: TourManifest | null;
  } | null = null;
  function manifest(): TourManifest | null {
    const s = state();
    if (s.written === null || s.written === noTour) return null;
    // Every field `manifestNow` reads: the tombstones too, though today
    // each reducer that changes them also replaces `placed`.
    const key = [
      s.written,
      s.stations,
      s.placed,
      s.deleted,
      s.needsNoGps,
      s.details,
    ];
    if (manifestMemo?.key.every((k, i) => k === key[i]) !== true) {
      manifestMemo = { key, value: manifestNow(s) };
    }
    return manifestMemo.value;
  }

  let entriesMemo: {
    readonly placed: TourDocumentState["placed"];
    readonly version: number;
    readonly value: readonly PlacedEntry[];
  } | null = null;
  function entries(): readonly PlacedEntry[] {
    const { placed } = state();
    if (entriesMemo?.placed !== placed || entriesMemo.version !== sideVersion) {
      entriesMemo = {
        placed,
        version: sideVersion,
        value: placed.map((p) => join(p.object)),
      };
    }
    return entriesMemo.value;
  }

  function setPlacement(id: string, placement: VisitPlacement): void {
    placements.set(id, placement);
    sideVersion += 1;
  }

  function putPlacement(id: string, was: VisitPlacement | undefined): void {
    if (was === undefined) placements.delete(id);
    else placements.set(id, was);
    sideVersion += 1;
  }

  /** `change` took the document from `before` to `after`: remember it as a
   *  step (not when it changed nothing), and what a move in AR replaced. */
  function noteStep(
    taken: DocumentChange,
    before: TourDocumentState,
    after: TourDocumentState,
    move?: ReplacedPlacement,
  ): void {
    if (after.revision === before.revision) return;
    const { generation, revision, position } = after;
    steps.set(taken, { generation, revision });
    stepAt.set(position, { taken, ...(move === undefined ? {} : { move }) });
    for (const at of stepAt.keys()) {
      if (at <= position - TOUR_HISTORY_LIMIT) stepAt.delete(at);
    }
  }

  /**
   * Follow a move in AR that waits for the draft question; `replaced` is
   * the placement it took the place of. Landed, it is a step like any
   * other. Dropped, the document keeps the old pose, so the last placement
   * that landed comes back - not `replaced`, which another waiting move may
   * have set - or the settle would re-pose the object from a spot the
   * document never took.
   */
  function followHeldMove(
    moved: DocumentChange,
    action: UnknownAction,
    id: string,
    placement: VisitPlacement,
    replaced: VisitPlacement | undefined,
  ): void {
    const waits = waitingMoves.get(id) ?? { landed: replaced, waiting: 0 };
    waits.waiting += 1;
    waitingMoves.set(id, waits);
    void landings.get(moved)?.then((landed) => {
      // Another tour opened meanwhile: its side tables are its own.
      if (waitingMoves.get(id) !== waits) return;
      waits.waiting -= 1;
      if (waits.waiting === 0) waitingMoves.delete(id);
      if (landed === null) {
        if (placements.get(id) === placement) putPlacement(id, waits.landed);
        return;
      }
      const before = selectTourDocument(landed.before as CreatorDocumentRoot);
      noteStep(moved, before, tourDocumentReducer(before, action), {
        id,
        replaced: waits.landed,
      });
      waits.landed = placement;
    });
  }

  function setPicture(id: string, blob: Blob): void {
    pictures.set(id, blob);
    sideVersion += 1;
  }

  /** The draft that follows the document, once it has one. */
  let following: TourDocumentDraft | null = null;

  /** The record of `id` saved again as it stands now, and whether it was:
   *  not for an object that is no record of this page, nor without a
   *  draft. */
  function savedAgain(id: string): Promise<boolean> {
    const s = state();
    const entry = s.placed.find((p) => p.object.id === id);
    const draft = following;
    if (entry === undefined || draft === null) return Promise.resolve(false);
    const kept = draftableObject(entry.object, s);
    return kept === null
      ? Promise.resolve(false)
      : draft.saveObject(kept, pictures.get(id)).catch(() => false);
  }

  /** A station id the document does not use, for a station a placement
   *  or a move may start (the slice refuses a taken one). */
  function freshStationId(s: TourDocumentState): string {
    const used = new Set([
      ...s.stations.map((f) => f.id),
      ...(s.written?.stations.map((f) => f.id) ?? []),
      ...s.placed.flatMap((p) =>
        p.object.station === undefined ? [] : [p.object.station],
      ),
    ]);
    let id = newObjectId();
    while (used.has(id)) id = newObjectId();
    return id;
  }

  /**
   * Anchor each station that the change from `before` started at the AR
   * placement of the first of `ids` (in order) now in it: the object it
   * was started for. An object without an AR placement anchors nothing.
   */
  function anchorStarted(
    before: TourDocumentState,
    ids: readonly string[],
  ): void {
    const known = new Set(before.stations.map((s) => s.id));
    const now = new Map(
      documentObjects(state()).map((o) => [o.object.id, o.object.station]),
    );
    for (const id of ids) {
      const station = now.get(id);
      if (station === undefined || known.has(station)) continue;
      known.add(station);
      const placement = placements.get(id);
      if (placement !== undefined) {
        const { visit, local } = placement;
        stationAnchors.set(station, { visit, local, item: id });
      }
    }
  }

  function holdFile({ asset, blob, name, posterId }: BroughtFile): void {
    setPicture(asset.id, blob);
    brought.set(asset.id, {
      name,
      ...(posterId === undefined ? {} : { posterId }),
    });
  }

  function reopen(manifestToOpen: TourManifest): void {
    pictures.clear();
    brought.clear();
    placements.clear();
    stationAnchors.clear();
    stepAt.clear();
    settledLate = null;
    waitingMoves.clear();
    sideVersion += 1;
    // A tour without an id of its own is given one, once (Q-I); "no
    // tour" is none to write.
    store.dispatch(
      tourDocumentActions.opened(
        manifestToOpen === noTour
          ? { manifest: noTour }
          : { manifest: manifestToOpen, newTourId: newTourId() },
      ),
    );
  }

  return {
    state,
    manifest,
    opened: () => {
      const { opened } = state();
      return opened === noTour ? null : opened;
    },
    entries,
    deleted: () => state().deleted,
    objects: () => objectsOf(state()),
    pictureOf: (id) => pictures.get(id),
    stationPlacements: () => {
      const current = new Set(state().stations.map((s) => s.id));
      return new Map([...stationAnchors].filter(([id]) => current.has(id)));
    },
    keepPicture(id, blob) {
      setPicture(id, blob);
      return savedAgain(id);
    },
    async addFiles(files) {
      const { generation } = state();
      const kept = await (
        following?.saveFiles?.(files) ?? Promise.resolve(true)
      ).catch(() => false);
      if (kept === null || state().generation !== generation) return null;
      for (const file of files) holdFile(file);
      store.dispatch(
        tourDocumentActions.assetsAdded({ assets: files.map((f) => f.asset) }),
      );
      return kept;
    },
    broughtFile: (id) => brought.get(id),
    bytesAt(path) {
      const asset = state().addedAssets.find((a) => a.path === path);
      return asset === undefined ? undefined : pictures.get(asset.id);
    },
    open(opened) {
      // Nothing comes along: placing is locked while no tour is open
      // nor while its manifest is still loading (`creator-placement.ts`),
      // so the empty document holds no work, and
      // another tour's work was dropped at its close.
      reopen(opened ?? noTour);
    },
    close() {
      reopen(noTour);
    },
    place(given, extras, what) {
      const before = state();
      const ownStation =
        extras.ownStation === true && given.station === undefined;
      if (!canPlace(before, given)) return null;
      if (extras.blob !== undefined) setPicture(given.id, extras.blob);
      if (extras.placement !== undefined) {
        setPlacement(given.id, extras.placement);
      }
      const action = tourDocumentActions.placed({
        object: given,
        what,
        newStationId: freshStationId(before),
        ...(ownStation ? { newStation: true } : {}),
      });
      const placed = change(action);
      if (placed.held === true) {
        // Seated once it lands, from the document just before.
        void heldLanding(placed, (landedBefore) => {
          anchorStarted(landedBefore, [given.id]);
          noteStep(
            placed,
            landedBefore,
            tourDocumentReducer(landedBefore, action),
          );
        });
        // Dropped, it never lands: its bytes and AR placement go with it,
        // or they stay in memory for the rest of the tour, named by
        // nothing.
        void placed.landed?.then((landed) => {
          if (landed) return;
          pictures.delete(given.id);
          placements.delete(given.id);
          sideVersion += 1;
        });
        return Object.assign(placed, { object: given, ownStation });
      }
      anchorStarted(before, [given.id]);
      noteStep(placed, before, state());
      // The object as the station rule seated it.
      const object =
        documentObjects(state()).find((o) => o.object.id === given.id)
          ?.object ?? given;
      // The change itself, by which its step is known (`isLastStep`).
      return Object.assign(placed, { object, ownStation });
    },
    newStationArmed: () => state().newStationArmed,
    armNewStation(armed) {
      store.dispatch(tourDocumentActions.newStationArmed({ armed }));
    },
    edit(object, what) {
      const before = state();
      if (!objectFits(before, object)) return null;
      const taken = change(tourDocumentActions.edited({ object, what }));
      noteStep(taken, before, state());
      return taken;
    },
    editStation(stationId, edit, what) {
      const before = state();
      if (stationEditChange(before, stationId, edit).kind !== "edited") {
        return null;
      }
      const taken = change(
        tourDocumentActions.stationEdited({ stationId, edit, what }),
      );
      noteStep(taken, before, state());
      // The document drops an edit that leaves a station with nothing of
      // its own (one a delete emptied): no step was taken.
      return taken.held !== true && state().revision === before.revision
        ? null
        : taken;
    },
    move(object, what, placement, joinStation) {
      const before = state();
      const found = documentObjects(before).find(
        (o) => o.object.id === object.id,
      );
      if (found === undefined) return null;
      const seat = joinStation ?? found.object.station;
      if (seat === undefined) return null;
      if (!objectFits(before, { ...object, station: seat })) return null;
      const replaced = placements.get(object.id);
      if (placement !== undefined) setPlacement(object.id, placement);
      const action = tourDocumentActions.moved({
        object,
        what,
        ...(joinStation === undefined ? {} : { joinStation }),
      });
      const moved = change(action);
      if (placement === undefined) return moved;
      if (moved.held === true) {
        followHeldMove(moved, action, object.id, placement, replaced);
      } else {
        noteStep(moved, before, state(), { id: object.id, replaced });
      }
      return moved;
    },
    remove(id, what) {
      if (!documentObjects(state()).some((o) => o.object.id === id)) {
        return null;
      }
      const before = state();
      const action = tourDocumentActions.deleted({ id, what });
      return noteTaken(change(action), before, action);
    },
    moveStation(stationId, geo, what) {
      if (!state().stations.some((s) => s.id === stationId)) return null;
      return change(tourDocumentActions.stationMoved({ stationId, geo, what }));
    },
    settleBatch() {
      const start = state();
      /** The document as the changes so far leave it: each staged by the
       *  slice's own reducer, so `settleApplied`, which applies them in the
       *  same order from the same start, arrives at the same document. */
      let staged = start;
      const changes: SettleChange[] = [];
      let committed = false;
      return {
        changes,
        state: () => staged,
        objects: () => objectsOf(staged),
        moveStation(stationId, geo) {
          if (!staged.stations.some((s) => s.id === stationId)) return false;
          changes.push({ kind: "station", stationId, geo });
          staged = tourDocumentReducer(
            staged,
            tourDocumentActions.stationMoved({ stationId, geo, what: "" }),
          );
          return true;
        },
        move(object) {
          if (!documentObjects(staged).some((o) => o.object.id === object.id)) {
            return false;
          }
          changes.push({ kind: "object", object });
          staged = tourDocumentReducer(
            staged,
            tourDocumentActions.moved({ object, what: "" }),
          );
          return true;
        },
        commit({ levels, hand, kept }, what) {
          if (committed) return null;
          committed = true;
          const before = state();
          const action = tourDocumentActions.settleApplied({
            changes,
            codes: levels,
            hand,
            what,
            ...(kept === undefined ? {} : { kept }),
          });
          const taken = noteTaken(change(action), before, action);
          if (taken.held !== true && state().revision === before.revision) {
            return null;
          }
          return taken;
        },
      };
    },
    rename(name) {
      const s = state();
      const was = effectiveDetails(s);
      const proposed = detailsChange(s, {
        name,
        description: was.description ?? "",
        cover: was.cover ?? null,
        contact: was.contact ?? "",
      });
      if (proposed.kind !== "changed") return proposed;
      return {
        kind: "renamed",
        ...change(
          tourDocumentActions.detailsChanged({
            details: proposed.details,
            what: "the tour's name",
          }),
        ),
      };
    },
    tourChanged: () => tourFieldChanges(state()) > 0,
    restore(work, what) {
      const { pictures: back, files = [], ...restore } = work;
      for (const [id, blob] of back) setPicture(id, blob);
      for (const file of files) holdFile(file);
      return change(
        tourDocumentActions.restored({
          ...restore,
          ...(files.length === 0 ? {} : { assets: files.map((f) => f.asset) }),
          what,
        }),
      );
    },
    undo() {
      const s = state();
      if (!canStep(s)) return { kind: "refused", reason: "saving" };
      const step = nextStep(s, "undo");
      if (step === undefined) return { kind: "nothing" };
      if (picturesNeeded(s, step.view).some((id) => !pictures.has(id))) {
        return { kind: "refused", reason: "picture-gone" };
      }
      const noted = stepAt.get(s.position);
      if (noted !== undefined) {
        const { taken, move } = noted;
        stepAt.delete(s.position);
        takenBack.add(taken);
        if (move !== undefined) putPlacement(move.id, move.replaced);
      }
      return {
        kind: "undone",
        what: step.what,
        ...change(tourDocumentActions.undone()),
      };
    },
    isLastStep: (taken) => {
      const { generation, revision } = state();
      const at = steps.get(taken);
      return at?.generation === generation && at.revision === revision;
    },
    settleLate(settle) {
      const from = state().revision;
      settle();
      const end = state().revision;
      if (end === from) return;
      const after = settledLate?.end === from ? settledLate.after : from;
      settledLate = { after, end };
    },
    isLastChange: (taken) => {
      const { generation, revision } = state();
      const at = steps.get(taken);
      if (at?.generation !== generation) return false;
      const last = settledLate?.end === revision ? settledLate.after : revision;
      return at.revision === last;
    },
    stands: (taken) =>
      steps.get(taken)?.generation === state().generation &&
      !takenBack.has(taken),
    revision: () => state().revision,
    saveLanded(written) {
      const hosted = new Set(documentObjects(state()).map((o) => o.object.id));
      for (const { object } of state().placed) hosted.delete(object.id);
      // The file has the pose a waiting move would come back to.
      for (const [id, waits] of waitingMoves) {
        if (hosted.delete(id)) waits.landed = undefined;
      }
      for (const id of hosted) placements.delete(id);
      // A station the write carried is the file's from now on, as its
      // written items are: a later settle re-poses it no more.
      for (const station of written.stations) {
        stationAnchors.delete(station.id);
      }
      sideVersion += 1;
    },
    finishClaimed() {
      store.dispatch(tourDocumentActions.saveClaimed({ by: "explicit" }));
    },
    finishProgressed(progress) {
      store.dispatch(tourDocumentActions.saveProgressed({ progress }));
    },
    finishReleased(error) {
      store.dispatch(
        tourDocumentActions.saveReleased(error === undefined ? {} : { error }),
      );
    },
    finishWaits(waits) {
      store.dispatch(tourDocumentActions.finishWaitsChanged({ waits }));
    },
    follow(draft) {
      if (following !== null) {
        throw new Error("the document already has a draft");
      }
      following = draft;
      /** Each write the listener issues, collected for the change that
       *  caused it (`DocumentChange.backedUp`). */
      const collected =
        <A extends unknown[]>(write: (...args: A) => Promise<boolean>) =>
        (...args: A): Promise<boolean> => {
          const written = write(...args).catch(() => false);
          collecting?.push(written);
          return written;
        };
      const tracked: TourDocumentDraft = {
        saveObject: collected(draft.saveObject),
        saveDeletion: collected(draft.saveDeletion),
        forgetDeletion: collected(draft.forgetDeletion),
        forgetObject: (id) => {
          const forgotten = draft.forgetObject(id).then(
            () => true,
            () => false,
          );
          collecting?.push(forgotten);
          return forgotten.then(() => undefined);
        },
        saveSettings: collected((record) => draft.saveSettings(record)),
        settingsUnsaved: () => draft.settingsUnsaved?.() === true,
        ...(draft.saveCodes === undefined
          ? {}
          : { saveCodes: collected(draft.saveCodes.bind(draft)) }),
      };
      const handIn = (root: CreatorDocumentRoot) =>
        root.creatorCodes?.hand ?? null;
      store.listenToDocument({
        // The edits, and every change of the codes the draft keeps (their
        // record follows them, plan M3b).
        predicate: isAnyOf(
          isDocumentEdit,
          isCodeChange,
          tourDocumentActions.saved,
        ),
        effect: (action, api) => {
          // A held edit let through: its writes are its change's.
          const outer = collecting;
          collecting ??= heldWrites.get(action) ?? null;
          const before = selectTourDocument(api.getOriginalState());
          const after = selectTourDocument(api.getState());
          try {
            if (tourDocumentActions.saved.match(action)) {
              followSave(tracked, before, after);
              return;
            }
            followDocument(tracked, before, after, (id) => pictures.get(id), {
              before: handIn(api.getOriginalState()),
              after: handIn(api.getState()),
            });
          } finally {
            collecting = outer;
          }
        },
      });
    },
  };
}
