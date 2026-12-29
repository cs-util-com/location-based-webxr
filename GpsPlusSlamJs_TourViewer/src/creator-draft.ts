/**
 * The creator's on-device draft (code book refactor plan M2, split out of
 * `creator-setup.ts` unchanged): the crash-safe copy of a tour's authoring
 * work - its namespace, the ordered writes, the rejections, the offer and
 * its three answers, and the move prompt's remembered answers that every
 * meta write re-states.
 *
 * @see creator-draft.ts.md
 */

import { qrLevelIdFromEntryName } from "gps-plus-slam-app-framework/ar/qr/qr-level-archive";
import { AUTHOR_DEFAULT_SIZE_M } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { readSideM, writeSideM } from "./printed-side.js";
import {
  createEmptyTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourBlockAssetIds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import {
  draftDeletionsNotYetHosted,
  draftHasUnhostedLevel,
  draftIsSpent,
  draftLevels,
  draftKeyForTour,
  draftObjectsNotYetHosted,
  draftLeftOut,
  draftObjectsPublished,
  hostedObjects,
  manifestAsRead,
  mergeBases,
  restoredText,
  restoreOfferText,
  withBaseKey,
  withoutOlderAway,
  WRITTEN_AWAY,
  type DraftBase,
} from "./authoring-draft.js";
import {
  type LeftOut,
  leftOutCounts,
  leftOutLine,
  type LeftOutKind,
  NOTHING_LEFT_OUT,
  withoutLeftOut,
} from "./left-out.js";
import {
  CODES_REJECTED,
  META_KEY,
  objectKey,
  photoKey,
  copyDraftEntry,
  deletedKey,
  fileKey,
  draftRecordOf,
  metaRejectedIds,
  NO_CODES,
  readDraft,
  readDraftCodes,
  readSettingsText,
  rejectedIdsOf,
  removeDraftEntry,
  draftEntryOf,
  SETTINGS_REJECTED,
  storedMeta,
  noteDraftBuilt,
  noteDraftHosted,
  writeDraftCodes,
  writeDraftLiveRecord,
  writeDraftMeta,
  discardOlderFormatDraft,
  isOlderVersionDraft,
  writeDraftFile,
  writeDraftVisit,
  type BroughtFile,
  type DraftCodes,
  type DraftMeta,
} from "./draft-persistence.js";
import type { CreatorCodes } from "./creator-codes.js";
import {
  DRAFT_BEING_READ,
  DRAFT_DELETING,
  DRAFT_EDIT_NOT_APPLIED,
  DRAFT_EDIT_WAITS as EDIT_WAITS,
  DRAFT_EDIT_WAITS_IN_AR as EDIT_WAITS_IN_AR,
  draftEditsMakeAgain,
} from "./draft-edit-gate.js";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";
import { isTourContentKey } from "./tour-file-key.js";
import {
  forgetStoryCopies,
  offerableObject,
  DRAFT_PART_UNREAD,
  parseSettingsRecord,
  SETTINGS_KEY,
  type TourCodesRecord,
  type TourSettingsRecord,
} from "./tour-document-draft.js";
import {
  addsStations,
  changesSettings,
  heldAgainst,
  joinedParts,
  movedIds,
  restoreWithSettings,
  settingsChangeCount,
  settingsChanges,
  settingsOf,
  settingsParts,
} from "./settings-record-offer.js";
import {
  type KeptSettings,
  markedSaved,
  settingsApart,
  settingsText,
} from "./settings-record-kept.js";
import {
  selectDraftOffer,
  selectDraftUndecided,
  selectEditWaitsForRead,
  tourDraftActions,
  type TourDraftState,
} from "./tour-draft-slice.js";
import type { TourSession } from "./tour-session.js";
import type { TourViewerSession } from "./tour-viewer-session.js";
import type { VisitLog, VisitLogEntry } from "./visit-log.js";
import type { Wizard } from "./wizard.js";

/** The elements the draft reads and owns: the printed-size field (written
 *  to the meta, restored from it) and the offer in step 4. */
export interface CreatorDraftDom {
  sizeInput: HTMLInputElement;
  draftOffer: HTMLElement;
  draftOfferText: HTMLElement;
  draftRestore: HTMLButtonElement;
  draftDismiss: HTMLButtonElement;
  draftDiscard: HTMLButtonElement;
}

export interface CreatorDraft {
  /** A tour opened and its manifest settled: open its draft namespace,
   *  then offer what is not hosted yet, sweep a spent draft, or start one. */
  present(tourUrl: string): void;
  /** A tour closed: its offer, namespace, rejections and answers go. */
  reset(): void;
  /** The start of AR, answered at once (WebXR starts only inside the
   *  tap's own user activation, so the start never waits): true once the
   *  open tour's draft is decided or there is none. False, with a note,
   *  while its read runs (`DRAFT_BEING_READ`), while "Delete it" runs
   *  (`DRAFT_DELETE_RUNS`) or while it is undecided (the offer shows again
   *  with `DRAFT_DECIDE_BEFORE_AR`): in AR the offer is out of sight, and
   *  an edit there would wait for it. */
  readyForAr(): boolean;
  /** Rewrite the open tour's meta (tour, printed size, rejections). True
   *  with no tour open: nothing to write. */
  saveMeta(): Promise<boolean>;
  /** Write the draft's codes record (`tour-document-draft.ts`, plan M3b:
   *  the code in hand and the codes the hosted zip does not hold yet), the
   *  waiting draft's codes re-stated after it. True
   *  with no tour's draft open yet (`present` writes them then). */
  saveCodes(codes: TourCodesRecord): Promise<boolean>;
  /** Record one AR visit's log entry, in memory and in the draft. */
  recordVisit(entry: VisitLogEntry): void;
  /** One awaited write of an object's record, with its base (M6 E2p):
   *  the object list's edits, moves and undos. */
  writeObject(object: TourObject, blob?: Blob): Promise<boolean>;
  /** A Finish wrote `written`: what it holds of the objects `ids` - every
   *  one this page had an entry or a deletion of as it landed, an entry
   *  changed again while the file was built among them - is this device's own
   *  work, whether or not the creator uploads the file. One it lacks although
   *  a file had it was deleted or moved into a story here, not elsewhere
   *  (`WRITTEN_AWAY`). */
  finished(ids: readonly string[], written: TourManifest): void;
  /**
   * The creator said a Finish's file was uploaded (follow-up F19):
   * `written` is the tour.json of THAT file, captured when the question
   * was asked - never a later Finish's that was not
   * saved. Every object a Finish of this load wrote gets its version in
   * `written` as SEEN hosted, so a delete made elsewhere afterwards is
   * honoured rather than offered back - also of one that an older Finish of
   * this device left out (`withoutOlderAway`). Whether every note landed; true
   * with nothing to note.
   */
  uploaded(written: TourManifest): Promise<boolean>;
  /** One awaited write for object `id` (the object list's actions). False,
   *  with nothing written, while the draft holds a version of it that did not
   *  read when the tour was opened; so is `writeObject`. */
  write(
    id: string,
    write: (store: DraftFileStore) => Promise<boolean>,
  ): Promise<boolean>;
  /** Remove object `id`'s draft files, after any write queued for it; not
   *  a version that did not read when the tour was opened. */
  forgetObject(id: string): Promise<void>;
  /** Delete what the draft keeps of one kind without offering it over this
   *  file (`leftOutLine`), and nothing else. Whether that landed. */
  deleteKept(kind: LeftOutKind): Promise<boolean>;
  /** Keep files brought into the open tour, before an item names them.
   *  False, said once, when one did not land: it is written again before the
   *  next record that names it. Null when the tour closed meanwhile: nothing
   *  of them is left in its draft, and nothing comes into the next one's. */
  saveFiles(files: readonly BroughtFile[]): Promise<boolean | null>;
  /** Write the tour document's settings record (`tour-document-draft.ts`,
   *  whole: the setting, the details once set, the stations and the
   *  characters once changed).
   *  True with no tour's draft open yet (nothing of the document can have
   *  changed before it: every edit waits from `present` on). */
  saveSettings(settings: TourSettingsRecord): Promise<boolean>;
  /** Whether the last settings write of the open tour did not land. */
  settingsUnsaved(): boolean;
  /**
   * The draft follows `tourUrl` (debug-captures plan, Q-I): the file a
   * Finish saved of a tour opened from a file opens under another key once
   * its save wrote the tour's own id. Every file of the namespace is copied
   * there and the meta re-stated under it; the writes go there from now
   * on. The old namespace keeps what it holds - a saved file is not known
   * to be put anywhere ("NOT cleared here" in `creator-finish.ts`), so the
   * opened file opened again still offers what it did. True once the
   * draft is under `tourUrl` (or none is open); false when a copy did not
   * land.
   */
  follow(tourUrl: string): Promise<boolean>;
  /**
   * `tourUrl` was refused as an older format: its draft has nothing left
   * to be restored into, so its namespace is emptied, the meta first (a
   * reload midway finds no draft). After any write queued for its meta.
   * True when a draft was there (its meta); false for none, or for a
   * device that keeps no drafts. Never rejects. Never the open tour's: a
   * refused tour never opens its draft.
   */
  forgetRefused(tourUrl: string): Promise<boolean>;
  /** Say, once, that this device keeps no backup copy; `again`: also when it
   *  was said before. */
  warnNoBackup(again?: boolean): void;
  /** The work this page holds is backed up on this device: a tour's draft
   *  has opened and taken the work made before it (`present` ran to its
   *  end for the open tour), every write asked for has ended, and none
   *  failed. False with no tour open, before its manifest settled (no draft
   *  is presented), while its draft is still opening, while a write or a
   *  move of a draft is on its way (a stalled one included, and one of a
   *  tour closed since: closing the tab loses it), and once the creator was
   *  told no backup is kept - in each, unstored work may be waiting in
   *  memory. */
  persists(): boolean;
}

/**
 * What the HOSTED zip currently stores for `levelId`, or null.
 *
 * The CONTENT, not just the presence of the id: a level's id is a hash of
 * the printed TEXT, so re-measuring the same poster writes a new
 * measurement under the same id. "The zip has a level with this id" is
 * therefore not evidence that it has THIS measurement, and deleting a
 * draft on that basis would throw away a re-measure - the most expensive
 * thing a creator does.
 */
export async function hostedLevelJson(
  session: TourSession | null,
  levelId: string,
): Promise<string | null> {
  if (session === null) return null;
  const entry = session.entries.find(
    (e) => qrLevelIdFromEntryName(e.filename) === levelId,
  );
  if (entry === undefined) return null;
  try {
    // Under the text cap, like every JSON the session reads: a level file
    // is text on the JS heap.
    return await session.loadEntryText(entry.filename);
  } catch {
    // Unreadable is not proof of anything, and the safe direction is to
    // KEEP the draft.
    return null;
  }
}

/** What one open knows of its draft folder. Each write names the open it
 *  is for and reads this when it runs, so a write still queued when the
 *  tour closes (or another opens) carries its own tour's. */
interface DraftOpen {
  /** The tour as opened, and as this open saved it last. */
  readonly opened: TourManifest | null;
  saved: TourManifest | null;
  /** The stored draft's codes while nobody decided on them: from the
   *  open's read until Restore brings in those it offered or a rejection of
   *  the draft lands, and those of the folder the draft moved into. A write
   *  of the codes meanwhile (a measurement, a settle)
   *  re-states them after the page's own, or the draft's measured code
   *  would be gone from disk at the next read. The codes are no edits of
   *  the tour document, so the draft question's gate does not hold them
   *  (`draft-edit-gate.ts`). */
  codes: DraftCodes;
  /** The entries that may hold work nobody was offered. The whole records
   *  (`SETTINGS_REJECTED`, `CODES_REJECTED`): this open has not read them,
   *  or the draft moved into a folder that had its own. An object: a file of
   *  it did not read. A write replaces such an entry only after it looked. */
  readonly unread: Set<string>;
  /** The codes this open knew when its draft moved to another folder: of a
   *  code among them, that folder's own version is the older one. */
  carried: DraftCodes["levels"];
  /** While the draft as a whole has not read - its meta or its list failed,
   *  so nobody can say which objects it holds - the objects this open wrote:
   *  any other that has a file may be work nobody was offered. Null once it
   *  read, when `unread` names them. */
  written: Set<string> | null;
  /** The entries the opened file neither has nor lets the page offer, and the
   *  files they are made of: no answer about the offer removes them. */
  readonly kept: Set<string>;
  /** The kept items the page tells of, by the reason (`leftOutLine`). One
   *  changed here since is this open's own work and leaves the list. */
  leftOut: LeftOut;
  /** The parts of the settings record that this open kept without offering
   *  them: every settings write carries them on. */
  keptSettings: KeptSettings | null;
  /** The printed size the field showed when the tour was opened. */
  readonly shownSizeM: number;
  /** Somebody stated a size since: it was typed, or the field was seen to
   *  hold another one than `shownSizeM`. The first one again is then as much
   *  their word as any. */
  sizeStated: boolean;
}

const newOpen = (
  shownSizeM: number,
  opened: TourManifest | null = null,
): DraftOpen => ({
  opened,
  saved: null,
  shownSizeM,
  sizeStated: false,
  codes: NO_CODES,
  carried: [],
  unread: new Set([SETTINGS_REJECTED, CODES_REJECTED]),
  kept: new Set(),
  leftOut: NOTHING_LEFT_OUT,
  keptSettings: null,
  written: new Set(),
});

/** `record` with the waiting draft's codes `stored` after its own: the
 *  record's hand first, else the stored one; a code the record holds
 *  under the same id is newer and wins. */
function withStoredCodes(record: DraftCodes, stored: DraftCodes): DraftCodes {
  const ids = new Set(record.levels.map((l) => l.id));
  return {
    level: record.level ?? stored.level,
    levels: [...record.levels, ...stored.levels.filter((l) => !ids.has(l.id))],
  };
}

/** `codes` without those `offered` names. */
function withoutCodes(
  codes: DraftCodes,
  offered: DraftCodes["levels"],
): DraftCodes {
  const ids = new Set(offered.map((l) => l.id));
  return {
    level: codes.level !== null && ids.has(codes.level.id) ? null : codes.level,
    levels: codes.levels.filter((l) => !ids.has(l.id)),
  };
}

const holdsCodes = (codes: DraftCodes): boolean =>
  codes.level !== null || codes.levels.length > 0;

/** `tour` with `files` among its assets: what a recorded frame may name. */
function withFiles(
  tour: TourManifest | null,
  files: readonly BroughtFile[],
): TourManifest | null {
  if (tour === null || files.length === 0) return tour;
  const listed = new Set(tour.assets.map((a) => a.id));
  const more = files.map((f) => f.asset).filter((a) => !listed.has(a.id));
  return { ...tour, assets: [...tour.assets, ...more] };
}

/** The draft's files that the opened tour does not hold (`listed`: the ids of
 *  its assets). A poster nobody chose: it comes back with its video, or with
 *  one of the draft's `objects` that shows it. */
function filesToOffer(
  files: readonly BroughtFile[],
  listed: ReadonlySet<string>,
  objects: readonly TourObject[],
): readonly BroughtFile[] {
  const missing = files.filter((f) => !listed.has(f.asset.id));
  const posters = new Set(files.flatMap((f) => f.posterId ?? []));
  const wanted = new Set([
    ...missing.flatMap((f) => f.posterId ?? []),
    ...objects.flatMap((o) => tourBlockAssetIds(o)),
  ]);
  return missing.filter(
    ({ asset }) => !posters.has(asset.id) || wanted.has(asset.id),
  );
}

/** The ids of those of `files` that `objects` or the `text` of a settings
 *  record name, and of the posters of the videos among them. */
function filesNamed(
  files: readonly BroughtFile[],
  objects: readonly TourObject[],
  text: string,
): ReadonlySet<string> {
  const names = new Set(objects.flatMap((o) => tourBlockAssetIds(o)));
  const named = files.filter(
    ({ asset: { id } }) => names.has(id) || text.includes(JSON.stringify(id)),
  );
  return new Set(
    named.flatMap((f) => [f.asset.id, ...(f.posterId ? [f.posterId] : [])]),
  );
}

/** How many of `files` neither an item among `objects` names nor a video
 *  among the files has as its poster. */
function looseFiles(
  files: readonly BroughtFile[],
  objects: readonly TourObject[],
): number {
  const used = new Set([
    ...objects.flatMap((o) => tourBlockAssetIds(o)),
    ...files.flatMap((f) => f.posterId ?? []),
  ]);
  return files.filter((f) => !used.has(f.asset.id)).length;
}

/** The entries that are one record for the whole draft. */
const WHOLE_RECORDS: readonly string[] = [SETTINGS_REJECTED, CODES_REJECTED];

/** Said once this device keeps no copy of the work. */
const NO_BACKUP_COPY =
  "This device is not saving a backup copy - finish and download before closing the page.";

/** Said when AR is asked for while the draft is undecided. */
export const DRAFT_DECIDE_BEFORE_AR =
  "Choose Restore or Delete it for the unsaved work first - AR starts after that.";

/** Said when AR is asked for while "Delete it" runs. */
export const DRAFT_DELETE_RUNS =
  "The unsaved work is being deleted - AR can start once that is done.";

/** The note in AR while a draft is offered and nothing waits. */
const OFFER_IN_AR =
  "Unsaved work for this tour is on this device - restore it after leaving AR.";

export function wireCreatorDraft(deps: {
  ctx: TourViewerSession;
  dom: CreatorDraftDom;
  /** Opens a tour's draft namespace, or resolves undefined where there is
   *  no persistence (no OPFS, blocked site data, a quota wall). */
  openDraftStore: (key: string) => Promise<DraftFileStore | undefined>;
  /** The page-side visit log (`creator-setup.ts` owns it). */
  visitLog: VisitLog;
  /** The codes: written to the codes record, restored from it. */
  codes: Pick<
    CreatorCodes,
    "inHand" | "restoreInHand" | "restoreLevels" | "notHosted"
  >;
  wizard: Pick<Wizard, "revealStep">;
  sessionLive: () => boolean;
  /** Render the placed objects (a restore brings some back). */
  syncPreviews: () => void;
  /** Re-render the creator readout (a note changed). */
  render: () => void;
}): CreatorDraft {
  const { ctx, dom } = deps;
  /** This tour's draft store, once a tour is open. */
  let draftStore: DraftFileStore | undefined;
  /** The creator-facing url of the open tour, for later draft writes. */
  let draftTourUrl: string | null = null;
  /**
   * ONE QUEUE PER DRAFT FOLDER: every read, write, claim, rejection and
   * sweep of a folder is one task here, so each sees the disk as the tasks
   * issued before it left it and none runs between another's steps. What
   * the folder rejects is therefore read from its meta in the task that
   * needs it and never kept in memory, where a copy could be older than the
   * disk or belong to another folder.
   *
   * Keyed by the NAMESPACE KEY, not by the raw url: `draftKeyForTour`
   * trims, so two urls that differ only in surrounding whitespace share one
   * directory (the paste paths trim before opening, the `?qr=` boot passes
   * the decoded payload untouched).
   *
   * A task never waits for one issued after it, so the queue cannot lock
   * itself. A stalled write holds back its own folder only: its later
   * writes, and the read of the same tour opened again.
   */
  const folders = createKeyedChain();
  function inFolder<T>(tourUrl: string, task: () => Promise<T>): Promise<T> {
    return folders.run(draftKeyForTour(tourUrl), task);
  }
  /** How many moves of a draft (`follow`) copy or wait to: the queue counts
   *  only the tasks of a folder. */
  let moving = 0;
  /** The open tour's (`DraftOpen`); each open and each teardown makes a new
   *  one. */
  let held = newOpen(printedSizeM());
  /** The open tour's `present`, run to its end. */
  let presenting: Promise<void> = Promise.resolve();
  /** What a draft is offering, until the creator answers: kept while the
   *  question is put off ("Not now"), so an edit can ask it again. The
   *  page's side table of the offer (its records and photo bytes); the
   *  question's status, words and progress are the store's `tourDraft`
   *  (`tour-draft-slice.ts`), shared with the desktop editor. */
  let offered: {
    objects: readonly TourObject[];
    /** EVERY id the READ saw on disk - not just the unhosted ones the
     *  offer shows, and not just the ones that parsed. Rejecting a draft
     *  deletes what was there: objects the hosted zip already carries
     *  (filtered out of the offer but still files), and records `readDraft`
     *  refused - an older version's shape, or a photo whose bytes never
     *  landed. `clear` used to sweep those and nothing else does now. */
    storedIds: readonly string[];
    photos: ReadonlyMap<string, Blob>;
    /** The measured level and the size it was measured at - the other
     *  half of a lost walk, and what makes Finish reachable again. */
    level: { id: string; json: string } | null;
    /** Every code of the draft (M4c-1), `level` among them. */
    levels: readonly { id: string; json: string }[];
    sizeM: number;
    /** The deletions the hosted zip still carries (tombstones, plan
     *  §3.4, M4). */
    deleted: readonly string[];
    /** How `objects` splits into new placements and changes of objects
     *  the hosted zip carries, and the deletions counted on their own -
     *  the offer's and the restore's words. An id a recorded frame moves
     *  is counted with that frame's change, never here. */
    counts: { placed: number; changed: number; deleted: number };
    /** The draft's AR visits (M3b), for the summary after Finish. */
    visits: readonly VisitLogEntry[];
    /** The files brought in that the opened tour does not hold, and how many
     *  of them no offered item uses. */
    files: readonly BroughtFile[];
    loose: number;
    /** The settings record offered beside the objects (the tour's
     *  details, its stations - poses, frames, order, created and deleted
     *  ones - and its characters), or none: put back by the same rule as
     *  the desktop's (`settings-record-offer.ts`), the frames before the
     *  objects so each item's record lands in its own station. */
    settings: TourSettingsRecord | undefined;
  } | null = null;
  /** The draft question's gate (`draft-edit-gate.ts`): every edit of the
   *  tour document waits from `present` until the draft is decided. */
  const gate = ctx.store.draftGate;
  /** The store's draft question as it stands. */
  const question = (): TourDraftState => ctx.store.getState().tourDraft;
  /** The question `present` started (its `generation`): what this
   *  page's answers name, so one of a tour gone changes nothing. */
  let asked = -1;
  /** "Delete it"'s own label, put back when it is no longer in progress. */
  const discardLabel = dom.draftDiscard.textContent;
  /** The question the offer was drawn from last. */
  let drawnFrom: TourDraftState | null = null;
  /** The offer from the store (`selectDraftOffer`): its words - with the
   *  waiting line while an edit waits - and "Delete it"'s progress, which
   *  turns every answer off (async-ui-feedback). Every dispatch reaches
   *  it; it draws only when the question moved. */
  function drawOffer(): void {
    const now = question();
    if (now === drawnFrom) return;
    drawnFrom = now;
    const shown =
      now.generation === asked ? selectDraftOffer(ctx.store.getState()) : null;
    dom.draftOffer.hidden = shown === null;
    if (shown !== null) {
      dom.draftOfferText.textContent = shown.waits
        ? `${shown.text} ${EDIT_WAITS}`
        : shown.text;
    }
    const deleting = shown?.deleting === true;
    dom.draftDiscard.textContent = deleting ? DRAFT_DELETING : discardLabel;
    dom.draftRestore.disabled = deleting;
    dom.draftDismiss.disabled = deleting;
    dom.draftDiscard.disabled = deleting;
  }
  ctx.store.subscribe(drawOffer);
  /** Said once, not per placement: a creator mid-walk cannot act on it. */
  let warnedAboutPersistence = false;
  /** Whether the settings record on disk is behind the document: the last
   *  settings write of this open did not land, or `follow` failed to bring
   *  the draft along within this open. A folder's writes settle in the
   *  order issued and a move holds the later ones, so the last to settle
   *  decides; one of an earlier open sets nothing (`presentEpoch`). */
  let settingsUnsaved = false;
  /** The files whose write to the open tour's draft did not land, by id. */
  const filesNotKept = new Map<string, BroughtFile>();
  /** The open tour's draft took the page's earlier work. Until then that
   *  work waits in memory. */
  let caughtUp = false;
  /** Moves on every `reset` (a tour's teardown). A teardown that runs
   *  inside the same open (a late integrity failure removes the tour
   *  without a new open) leaves `ctx.openGeneration` where it was, so
   *  {@link openEnded} compares this too. */
  let presentEpoch = 0;
  /** For a continuation of the open there is now: whether it has ended. */
  function openEnded(): () => boolean {
    const generation = ctx.openGeneration;
    const epoch = presentEpoch;
    return () => generation !== ctx.openGeneration || epoch !== presentEpoch;
  }

  /** Say once that the walk is not being backed up. A creator mid-session
   *  cannot act on it more often than that, and repeating it would push
   *  the measuring readout off the line. A refused write often surfaces
   *  after the tap that caused it already said its outcome (a Restore's
   *  "make it again" for an edit it dropped): that line stays, the
   *  warning after it, so the creator learns both. Only the "being read"
   *  status gives way, as it did before. */
  function noteNoPersistence(again = false): void {
    if (warnedAboutPersistence && !again) return;
    warnedAboutPersistence = true;
    const standing =
      ctx.placementNote === DRAFT_BEING_READ ? null : ctx.placementNote;
    if (standing?.includes(NO_BACKUP_COPY) === true) return;
    ctx.placementNote = [standing, NO_BACKUP_COPY]
      .filter((line) => line !== null && line !== "")
      .join(" ");
    deps.render();
  }

  /** `write`'s outcome; one that did not land is said. */
  async function said(write: Promise<boolean>): Promise<boolean> {
    const ok = await write;
    if (!ok) noteNoPersistence();
    return ok;
  }

  /** The tour as it was OPENED: a Finish advances the
   *  tour document to what this page wrote, which is not what is hosted
   *  until the creator uploads it. Every hosted comparison of `present`
   *  uses it. The document keeps it (`opened()`), so the
   *  draft holds no copy of its own. */
  const openedTour = (): TourManifest | null => ctx.tourDocument.opened();
  /** The lines about what the draft keeps without offering it, for the open. */
  let leftOutNote: string | null = null;
  /** The line saying part of the draft did not read, for the open. */
  let unreadNote: string | null = null;
  /** The objects this load's Finishes wrote (F19): what a yes to "did you
   *  upload it?" can be about. */
  const finishedIds = new Set<string>();
  /** The objects this open wrote a record of. One can stand without an entry
   *  of its own as a Finish lands: a moved station carries it. */
  const recordedIds = new Set<string>();
  /** This load's Finishes by number, and per object the last without it. */
  let finishes = 0;
  const finishOf = new WeakMap<TourManifest, number>();
  const awayIn = new Map<string, number>();
  /** The versions the opened draft had noted, this load's Finishes wrote
   *  and its uploads noted, per id. Every record written gets them: a
   *  forget removes the record WITH its base, and a note that does not land
   *  takes the base away. Without them a reopen would call this device's own
   *  saved work "replaced by a newer one". */
  const knownBases = new Map<string, DraftBase>();

  function rememberKey(id: string, list: keyof DraftBase, key: string) {
    const noted = withBaseKey(undefined, list, key);
    knownBases.set(id, mergeBases(knownBases.get(id), noted) ?? noted);
  }

  /** The opened tour's version of an object, recorded as seen with each
   *  draft write of it (M6 E2p); none for an object it does not carry.
   *  Taken when the write is QUEUED: a queued write can run after another
   *  open (`reset`, `present`), whose tour is not the one edited. */
  function seenKey(id: string): string | undefined {
    return hostedObjects(openedTour()).key(id);
  }

  /**
   * Record one AR visit's log (M3b) in memory and in the draft, the way a
   * placement is recorded: fire-and-forget, and before the tour's draft is open it is written when it opens.
   */
  function recordVisit(entry: VisitLogEntry): void {
    deps.visitLog.record(entry);
    const store = draftStore;
    const tourUrl = draftTourUrl;
    if (store === undefined || tourUrl === null) {
      if (draftTourUrl !== null) noteNoPersistence();
      return;
    }
    writeVisit(store, tourUrl, entry);
  }

  /** The settings record's write. Every edit of the document waits while a
   *  draft is undecided, so a record written is always decided work. One
   *  on disk that this open did not read (`DraftOpen.unread`) is not
   *  replaced: a record holds the whole of the settings, so the two cannot
   *  be merged, and the older one is offered at the next open. The write
   *  then reads as not landed. */
  function writeSettings(
    store: DraftFileStore,
    tourUrl: string,
    record: TourSettingsRecord,
    open: DraftOpen,
  ): Promise<boolean> {
    return writeEntry(store, tourUrl, SETTINGS_REJECTED, async (s) => {
      if (
        open.unread.has(SETTINGS_REJECTED) &&
        (await readSettingsText(s)) !== undefined
      ) {
        return false;
      }
      const wrote = await putSettings(s, record, open);
      if (wrote) open.unread.delete(SETTINGS_REJECTED);
      return wrote;
    });
  }

  /** The settings of a task: `record` (null: none of the page's) with what
   *  this open keeps of the older one. */
  async function putSettings(
    store: DraftFileStore,
    record: TourSettingsRecord | null,
    open: DraftOpen,
  ): Promise<boolean> {
    const text = settingsText(
      record,
      open.keptSettings,
      open.opened,
      open.saved,
    );
    return text === undefined || (await store.put(SETTINGS_KEY, text));
  }

  /** The codes record's write: `codes`, with the waiting draft's
   *  (`DraftOpen.codes`) re-stated as they stand when it RUNS. Codes on
   *  disk that this open did not read are read first; while they cannot be,
   *  nothing is written. They are kept as well, but for the older version of
   *  a code the draft moved with (`DraftOpen.carried`, as in `moveCodes`). A
   *  version whose read failed at the open is no such one: nobody was offered
   *  it, so it is there again once the page no longer keeps that code. */
  function writeCodes(
    store: DraftFileStore,
    tourUrl: string,
    codes: DraftCodes,
    open: DraftOpen,
  ): Promise<boolean> {
    return writeEntry(store, tourUrl, CODES_REJECTED, (s) =>
      putCodes(s, codes, open),
    );
  }

  /** `writeCodes` within its task. */
  async function putCodes(
    store: DraftFileStore,
    codes: DraftCodes,
    open: DraftOpen,
  ): Promise<boolean> {
    if (open.unread.has(CODES_REJECTED)) {
      const stored = withoutCodes(await readDraftCodes(store), open.carried);
      open.codes = withStoredCodes(open.codes, stored);
      open.unread.delete(CODES_REJECTED);
    }
    return writeDraftCodes(store, withStoredCodes(codes, open.codes));
  }

  /** The settings record noted as saved when `written` holds it whole: only
   *  then may a later open of a file that has it already drop it. One not
   *  noted stays, which costs its space alone. */
  function noteSettingsSaved(
    store: DraftFileStore,
    tourUrl: string,
    written: TourManifest,
  ): void {
    const open = held;
    open.saved = written;
    void inFolder(tourUrl, async () => {
      if (open.unread.has(SETTINGS_REJECTED) || open.keptSettings !== null) {
        return;
      }
      const text = await readSettingsText(store);
      const record = parseSettingsRecord(text, written);
      if (text === undefined || record === undefined) return;
      const marked = markedSaved(text, record, written);
      if (marked !== undefined) await store.put(SETTINGS_KEY, marked);
    }).catch(() => undefined);
  }

  /** This page's codes as they stand (`codesRecord`'s, read through the
   *  codes facade). */
  function pageCodes(): DraftCodes {
    return { level: deps.codes.inHand(), levels: deps.codes.notHosted() };
  }

  /** This page holds a code the draft keeps. */
  function hasPageCodes(): boolean {
    return holdsCodes(pageCodes());
  }

  function writeVisit(
    store: DraftFileStore,
    tourUrl: string,
    entry: VisitLogEntry,
  ): void {
    void said(
      writeEntry(store, tourUrl, entry.visitId, (s) =>
        writeDraftVisit(s, entry),
      ),
    );
  }

  /**
   * Write something FOR entry `id` - an object's record and bytes, or its
   * tombstone, a visit, or a whole record - only once the meta no longer
   * rejects it. One task of the folder's queue.
   *
   * THE META OUTRANKS AN ENTRY'S FILES (`readDraft`), so a change to an id
   * the meta rejects - a published tour reopened and its spent draft swept,
   * or "Delete it" - was hidden by the next read and swept by the next
   * open: the edit lost, or the deleted object back at the next Finish. A
   * change made now is newer than that rejection, so the id is CLAIMED
   * first, in this order, each step awaited:
   *   1. the rejected files are removed - once the meta stops rejecting
   *      the id, a stale file of the rejected draft must not be there to
   *      come back if the tab dies before step 3;
   *   2. the meta is rewritten without the id;
   *   3. the change is written.
   * A crash between any two steps leaves either the rejection or nothing
   * for the id, never the rejected draft's version. A meta that cannot be
   * read or written still lets the change be written - it is newer than
   * anything on disk - and reports false, so the creator hears it is not
   * backed up.
   *
   * The rewrite keeps the stored url and size. A folder without a meta is
   * no draft (`readDraft`), so a missing one is written, with the size the
   * field held when the write was ISSUED: the tour may have closed since,
   * and the field be another one's by now.
   */
  function writeEntry(
    store: DraftFileStore,
    tourUrl: string,
    id: string,
    write: (store: DraftFileStore) => Promise<boolean>,
  ): Promise<boolean> {
    const fresh = { tourUrl, sizeM: printedSizeM() };
    return inFolder(tourUrl, async () => {
      const claimed = await claim(store, id, fresh).catch(() => false);
      const wrote = await write(store);
      return claimed && wrote;
    }).catch(() => false);
  }

  /**
   * Write `files` for the open tour as one task, so a tour that closes
   * meanwhile finds none of them half way: what was written goes before
   * anything else reads the folder, the same tour opened again included.
   */
  function saveFiles(files: readonly BroughtFile[]): Promise<boolean | null> {
    const store = draftStore;
    const tourUrl = draftTourUrl;
    if (tourUrl === null) return Promise.resolve(true);
    if (store === undefined) {
      noteNoPersistence();
      return Promise.resolve(false);
    }
    const ended = openEnded();
    const fresh = { tourUrl, sizeM: printedSizeM() };
    return inFolder(tourUrl, async () => {
      const had = await store.keys().catch(() => null);
      let kept = true;
      for (const file of files) {
        if (ended()) break;
        if (!(await keepFile(store, file, fresh, ended))) kept = false;
      }
      if (!ended()) return kept;
      for (const { asset } of files) {
        // A folder that cannot be listed may have held it before.
        if (had !== null && !had.includes(fileKey(asset.id)))
          await removeDraftEntry(store, asset.id);
      }
      return null;
    })
      .catch(() => (ended() ? null : false))
      .then((kept) => {
        if (kept === false) noteNoPersistence();
        return kept;
      });
  }

  /** One brought file's write within a task of the folder; one that does not
   *  land is remembered for the next record that names it. `ended`: the open
   *  it is for has. */
  async function keepFile(
    store: DraftFileStore,
    file: BroughtFile,
    fresh: DraftMeta,
    ended: () => boolean,
  ): Promise<boolean> {
    const { id } = file.asset;
    const claimed = await claim(store, id, fresh).catch(() => false);
    const wrote = await writeDraftFile(store, file).catch(() => false);
    const kept = claimed && wrote;
    if (!ended()) {
      if (kept) filesNotKept.delete(id);
      else filesNotKept.set(id, file);
    }
    return kept;
  }

  /**
   * What goes before `object`'s record, within the record's task: each file
   * it names that found no room is written again. Whether the record may
   * follow: not while a file it needs is in neither the draft nor the tour
   * file last written, or the next open could only leave it out.
   */
  function filesFirst(
    object: TourObject,
  ): (store: DraftFileStore) => Promise<boolean> {
    const refused = tourBlockAssetIds(object).flatMap(
      (id) => filesNotKept.get(id) ?? [],
    );
    if (refused.length === 0) return () => Promise.resolve(true);
    const inFile = new Set(
      ctx.tourDocument.state().written?.assets.map((a) => a.id),
    );
    const needed = tourBlockAssetIds(object, true).filter(
      (n) => !inFile.has(n),
    );
    const ended = openEnded();
    const fresh = { tourUrl: draftTourUrl ?? "", sizeM: printedSizeM() };
    return async (store) => {
      let ok = true;
      for (const file of refused) {
        // Another record's task may have written it by now.
        if (!ended() && !filesNotKept.has(file.asset.id)) continue;
        const kept = await keepFile(store, file, fresh, ended);
        if (!kept && needed.includes(file.asset.id)) ok = false;
      }
      return ok;
    };
  }

  /** Steps 1 and 2 of `writeEntry`: whether there is a meta (`fresh` where
   *  there was none) and it does not reject `id`. */
  async function claim(
    store: DraftFileStore,
    id: string,
    fresh: DraftMeta,
  ): Promise<boolean> {
    const before = await storedMeta(store);
    if (before === undefined) return writeDraftMeta(store, fresh);
    if (!rejectedIdsOf(before.rejected).includes(id)) return true;
    await removeDraftEntry(store, id);
    // Read again: another tab may have rejected or claimed something while
    // the files went, and this write must not undo it.
    const meta = (await storedMeta(store)) ?? fresh;
    return writeDraftMeta(store, {
      tourUrl: meta.tourUrl,
      sizeM: meta.sizeM,
      rejected: rejectedIdsOf(meta.rejected).filter((r) => r !== id),
    });
  }

  /**
   * Remove the files of what the meta rejects (a discard, a spent draft, an
   * unfinished earlier sweep), one task of the folder's queue. The meta is
   * asked when it runs: a change made since the rejection claimed its id,
   * and the file on disk is that change now.
   */
  function sweepRejected(store: DraftFileStore, tourUrl: string): void {
    void inFolder(tourUrl, async () => {
      for (const id of await metaRejectedIds(store)) {
        // Asked again for each: another tab may have claimed it meanwhile.
        if (!(await metaRejectedIds(store)).includes(id)) continue;
        await removeDraftEntry(store, id);
      }
    }).catch(() => undefined);
  }

  /** `ids` minus this page's visits (a visit settled again has a file of an
   *  earlier write): a rejection must not take them. No object of
   *  this page's can be among `ids`: every edit waits while a draft is
   *  undecided. */
  function notLive(ids: readonly string[]): string[] {
    const visits = new Set(deps.visitLog.ids());
    return ids.filter((id) => !visits.has(id));
  }

  /**
   * One draft write for the object list's actions (authoring plan
   * 2026-09-28-0953 §3.4, M4), AWAITED: the row shows its in-progress state
   * until this settles and then says whether the change reached the draft.
   * Before the tour's draft namespace exists there is nothing to write yet
   * and nothing failed, so that reads as landed: placing waits for the
   * tour's settle, which presents its draft in the same step
   * (`archive-open.ts`), and an edit made while the draft is read waits
   * for it (`draft-edit-gate.ts`).
   */
  function draftWrite(
    id: string,
    write: (store: DraftFileStore) => Promise<boolean>,
  ): Promise<boolean> {
    const store = draftStore;
    const tourUrl = draftTourUrl;
    if (tourUrl === null) return Promise.resolve(true);
    if (store === undefined) {
      noteNoPersistence();
      return Promise.resolve(false);
    }
    return writeEntry(store, tourUrl, id, write);
  }

  /**
   * `draftWrite` for what replaces or removes object `id`'s record. A record
   * this open did not read is not written over (`DraftOpen`): the page shows
   * the file's version of the object, so a change made to that one says
   * nothing about the older one, which is offered at the next open. The write
   * then reads as not landed, as a settings write does.
   */
  function objectWrite(
    id: string,
    write: (store: DraftFileStore) => Promise<boolean>,
  ): Promise<boolean> {
    const open = held;
    return draftWrite(id, async (s) => {
      if (await holdsUnread(s, id, open)) return false;
      noLongerKept(open, id);
      return write(s);
    });
  }

  /** The creator changed the kept item `id` here: what is written for it from
   *  now on is this open's own work. */
  function noLongerKept(open: DraftOpen, id: string): void {
    if (!open.kept.delete(id)) return;
    open.leftOut = withoutLeftOut(open.leftOut, id);
    tellLeftOut(open);
  }

  /** The store's count of what `open` keeps, while it is the open one. */
  function tellLeftOut(open: DraftOpen): void {
    if (open !== held) return;
    ctx.store.dispatch(
      tourDraftActions.keptCounted({ kept: leftOutCounts(open.leftOut) }),
    );
  }

  /**
   * Delete the kept items of one kind, and nothing else; whether that landed.
   * As a rejection (`rejectDraft`): the meta that names them is the commit
   * point, their files go after it. Which they are is asked in the task: one
   * changed here since is this open's own work.
   */
  async function deleteKept(kind: LeftOutKind): Promise<boolean> {
    const store = draftStore;
    const tourUrl = draftTourUrl;
    const open = held;
    if (store === undefined || tourUrl === null) return false;
    let gone: readonly string[] = [];
    const landed = await recordMeta(
      store,
      tourUrl,
      keepsDraftSize(open),
      (rejected) => {
        gone = open.leftOut[kind];
        return [...new Set([...rejected, ...gone])];
      },
      () => {
        for (const id of gone) {
          open.kept.delete(id);
          open.unread.delete(id);
        }
        open.leftOut = { ...open.leftOut, [kind]: [] };
      },
    );
    if (landed) sweepRejected(store, tourUrl);
    return landed;
  }

  /** Whether object `id` has a file this open did not read; once it has none,
   *  what is written next is this open's own. Asked as a task of the folder,
   *  after a claim: a rejected file is no work. */
  async function holdsUnread(
    store: DraftFileStore,
    id: string,
    open: DraftOpen,
  ): Promise<boolean> {
    const known = open.written === null || open.written.has(id);
    if (known && !open.unread.has(id)) return false;
    const files = [objectKey(id), photoKey(id), deletedKey(id)];
    if ((await store.keys()).some((key) => files.includes(key))) return true;
    open.unread.delete(id);
    open.written?.add(id);
    return false;
  }

  /** The printed size as the FIELD states it, not `ctx.activeSizeM`: that is
   *  only assigned at AR entry, so before the first session it still holds
   *  the previous tour's value. */
  function printedSizeM(): number {
    const sizeM = readSideM(dom.sizeInput);
    return Number.isFinite(sizeM) && sizeM > 0 ? sizeM : AUTHOR_DEFAULT_SIZE_M;
  }

  /** Whether the draft's own size outranks the field's: the field holds none
   *  at the moment (emptied, half typed), or the draft holds work nobody
   *  decided on and nobody stated a size since the open
   *  (`DraftOpen.sizeStated`), so the field shows the page's default or
   *  another tour's size. A Restore writes the draft's size into the field,
   *  and poses solved with another would be scaled. Codes that were kept
   *  without being offered (`open.codes`) do not count: each states its own
   *  size, and what the page measures beside them was solved with the field's.
   *  Asked while the field is still `open`'s tour's. */
  function keepsDraftSize(open: DraftOpen): boolean {
    if (Number.isNaN(readSideM(dom.sizeInput))) return true;
    // A measured size the creator took is set without an input event.
    if (printedSizeM() !== open.shownSizeM) open.sizeStated = true;
    const undecided =
      gate.holding() || open.unread.size > 0 || open.written !== null;
    return undecided && !open.sizeStated;
  }

  dom.sizeInput.addEventListener("input", () => {
    held.sizeStated = true;
  });

  /**
   * Record the open tour, the printed size and the rejections (the codes
   * have a record of their own, `writeCodes`). The size is the field's NOW,
   * or the stored one where `keepSize` says so and there is one; the
   * rejections are the stored meta's when the write runs, `change`
   * applied: every meta write re-states them, or a rejected draft whose
   * files are still on disk would come back. A meta that cannot be read is
   * left alone and the write reads as not landed. `landed` runs before any
   * later task of the folder. A `keepSize` that depends on the folder is
   * asked in the task, before `change`.
   *
   * @param tourUrl the CREATOR-FACING url, which is what the store is keyed
   *   by. `ctx.session.archive.url` is normalised - for a Drive tour it is
   *   the proxy route - so writing that here would make the field disagree
   *   with the key and with its own documentation.
   */
  function recordMeta(
    store: DraftFileStore,
    tourUrl: string,
    keepSize: boolean | ((rejected: readonly string[]) => Promise<boolean>),
    change: (rejected: readonly string[]) => readonly string[] = (r) => r,
    landed: () => void = () => undefined,
  ): Promise<boolean> {
    const fieldM = printedSizeM();
    return inFolder(tourUrl, async () => {
      const before = await storedMeta(store);
      const old = rejectedIdsOf(before?.rejected);
      const keeps =
        typeof keepSize === "boolean" ? keepSize : await keepSize(old);
      const rejected = change(old);
      const sizeM = (keeps ? before?.sizeM : undefined) ?? fieldM;
      const wrote = await writeDraftMeta(store, { tourUrl, sizeM, rejected });
      if (wrote) landed();
      return wrote;
    }).catch(() => false);
  }

  /** Whether the folder holds an entry this open did not read, but for those
   *  `rejected`: a mark can name a whole record that a move might have found
   *  and that is not there. A folder that cannot be listed may hold one. */
  async function stillUnread(
    store: DraftFileStore,
    open: DraftOpen,
    rejected: readonly string[],
  ): Promise<boolean> {
    if (open.unread.size + open.kept.size === 0) return false;
    const keys = await store.keys().catch(() => null);
    return (
      keys === null ||
      keys.some((key) => {
        const id = draftEntryOf(key);
        return (
          id !== undefined &&
          (open.unread.has(id) || open.kept.has(id)) &&
          !rejected.includes(id)
        );
      })
    );
  }

  /**
   * Reject the draft's entries `ids` ("Delete it", or a spent draft) and the
   * codes `offeredCodes` with them; whether that landed.
   *
   * THE META WRITE IS THE COMMIT POINT. It carries the rejected ids, so the
   * next read refuses them whether or not their files are still there, and
   * the deletes after it are housekeeping. Nothing is removed BEFORE it
   * lands, so a reload during it sees the draft as it was, and one that
   * does not land leaves the draft as it was.
   *
   * ONLY WHAT WAS OFFERED. What the opened file could not show stays
   * (`open.kept`), and of the settings record what it kept: the record is then
   * rewritten with that alone, behind the commit as the codes are below. An
   * entry in `open.unread` - an object, a visit or
   * a whole record that did not read, or a whole record a move may have found
   * in the saved file's folder - is not rejected and stays unread; codes that
   * `offeredCodes` lacks stay in `open.codes`. Both are asked for when the
   * commit RUNS, behind a move still under way.
   *
   * The codes record is rejected while no other code is in it. This page's
   * codes, or ones that were not offered, are beside the draft's in the one
   * record, so it is rewritten with those alone instead (a rejection would
   * lose them in a crash before that rewrite). A crash in between offers the
   * deleted draft's codes again, beside them: visible, never lost.
   *
   * THE STORED SIZE stays with what stays: the next open offers it with the
   * size the meta states, and by then the field may show the page's default
   * (`keepsDraftSize`, asked at the tap, while the field is this tour's).
   *
   * Everything written from here on lands after the commit and claims what
   * it needs, so the sweep leaves it alone.
   */
  function rejectDraft(
    store: DraftFileStore,
    tourUrl: string,
    open: DraftOpen,
    ids: readonly string[],
    offeredCodes: DraftCodes,
  ): Promise<boolean> {
    const codes = pageCodes();
    const fresh = { tourUrl, sizeM: printedSizeM() };
    const named = [
      ...offeredCodes.levels,
      ...(offeredCodes.level === null ? [] : [offeredCodes.level]),
    ];
    const keepsSize = keepsDraftSize(open);
    const leavesWork = async (rejected: readonly string[]): Promise<boolean> =>
      holdsCodes(withoutCodes(open.codes, named)) ||
      (await stillUnread(store, open, rejected));
    let keepsCodes = false;
    const rejects = (): string[] => {
      keepsCodes =
        holdsCodes(codes) || holdsCodes(withoutCodes(open.codes, named));
      return [...ids, ...(keepsCodes ? [] : [CODES_REJECTED])].filter(
        (id) =>
          !open.unread.has(id) &&
          !open.kept.has(id) &&
          !(id === SETTINGS_REJECTED && open.keptSettings !== null),
      );
    };
    const committed = recordMeta(
      store,
      tourUrl,
      async (rejected) => keepsSize && (await leavesWork(rejected)),
      (rejected) => [...new Set([...rejected, ...rejects()])],
      () => {
        open.codes = withoutCodes(open.codes, named);
        // The deleted versions did not go along with a move any more: the
        // one a folder holds of such a code was not offered. Compared by
        // version, since the page can have measured the code again before.
        open.carried = open.carried.filter(
          (l) => !named.some((n) => n.id === l.id && n.json === l.json),
        );
      },
    );
    const restSettings =
      ids.includes(SETTINGS_REJECTED) && open.keptSettings !== null;
    void said(
      inFolder(tourUrl, async () => {
        if (!(await committed)) return true;
        const settings =
          !restSettings ||
          open.unread.has(SETTINGS_REJECTED) ||
          (await putSettings(store, null, open));
        const rest =
          !keepsCodes ||
          ((await claim(store, CODES_REJECTED, fresh)) &&
            (await putCodes(store, codes, open)));
        return settings && rest;
      }).catch(() => false),
    );
    void committed.then((landed) => {
      if (landed) sweepRejected(store, tourUrl);
    });
    return committed;
  }

  async function follow(tourUrl: string): Promise<boolean> {
    const ended = openEnded();
    const there = (): boolean =>
      draftTourUrl !== null &&
      draftKeyForTour(draftTourUrl) === draftKeyForTour(tourUrl);
    // The open's own work on the old folder (its read, a spent draft's
    // rejection) names that folder: it ends before the draft moves.
    await presenting;
    const from = draftStore;
    const fromUrl = draftTourUrl;
    if (ended()) return there();
    if (from === undefined || fromUrl === null || there()) return true;
    const to = await deps.openDraftStore(draftKeyForTour(tourUrl));
    if (to === undefined) return false;
    // What the old meta rejects is not copied. While nobody can say what
    // that is, the draft stays. Only whether it reads is asked here (the
    // copy reads it again), so this waits for no write still running.
    const readable = await storedMeta(from).then(
      () => true,
      () => false,
    );
    if (!readable) return false;
    // Another tour opened, or the draft moved meanwhile: not this move's -
    // unless it moved where this one was going (a second quick Finish of
    // the same file), which is the draft where it belongs.
    if (ended() || draftStore !== from) return there();
    // Synchronously: every write issued from here on lands in the new one.
    draftStore = to;
    draftTourUrl = tourUrl;
    const open = held;
    // Now, while the field is this tour's: by the end of the copy it may be
    // another one's.
    const fresh = { tourUrl, sizeM: printedSizeM() };
    const keepSize = keepsDraftSize(open);
    const carried = withStoredCodes(pageCodes(), open.codes).levels;
    // Alone in the queue: the writes of both folders issued before land
    // first, and one issued from here on waits for the copy, so the old copy
    // of a file never lands over it.
    moving += 1;
    const copied = await folders
      .exclusive(() => copyDraft(from, to, fresh, keepSize, open, carried))
      .catch(() => false);
    moving -= 1;
    if (!copied && !ended()) settingsUnsaved = true;
    return copied;
  }

  /**
   * Copy the draft in `from` over the one in `to`, `meta` last; whether all
   * of it landed. `to` may hold a draft of its own (the saved file was
   * opened before): an entry both have becomes the moved one, whatever `to`
   * said about it, but the codes, which are kept from both (`moveCodes`).
   * The rest of it stays as it was - its rejections, and the whole records
   * only it has, which this open never read. An entry
   * that cannot be read or written stays as it was in `to` too, its
   * rejection included (`copyDraftEntry`): `from` has the other version.
   */
  async function copyDraft(
    from: DraftFileStore,
    to: DraftFileStore,
    fresh: DraftMeta,
    keepSize: boolean,
    open: DraftOpen,
    carried: DraftOpen["carried"],
  ): Promise<boolean> {
    // Before anything is awaited: the page writes to `to` already, and its
    // settings and codes there are `to`'s own, which nobody was offered,
    // until this draft's have landed over them. A copy that breaks off
    // leaves them marked.
    const known = WHOLE_RECORDS.filter((id) => !open.unread.has(id));
    for (const id of known) open.unread.add(id);
    // Not where this open never read its own draft's codes: a version of them
    // nobody was offered would pass for the other folder's older one.
    if (known.includes(CODES_REJECTED)) open.carried = carried;
    const old = await storedMeta(from);
    const gone = new Set(rejectedIdsOf(old?.rejected));
    const rejectedThere = await metaRejectedIds(to);
    const files = await from.keys();
    const ids = new Set(files.flatMap((key) => draftRecordOf(key) ?? []));
    const moved = new Set<string>();
    let ok = true;
    for (const id of ids) {
      if (gone.has(id)) continue;
      const landed =
        id === CODES_REJECTED
          ? await moveCodes(from, to, files, open).catch(() => false)
          : await copyDraftEntry(from, to, id, files);
      if (landed) moved.add(id);
      else ok = false;
    }
    for (const id of known) if (moved.has(id)) open.unread.delete(id);
    const stated = await writeDraftMeta(to, {
      ...fresh,
      sizeM: (keepSize ? old?.sizeM : undefined) ?? fresh.sizeM,
      rejected: rejectedThere.filter((id) => !moved.has(id)),
    });
    return stated && ok;
  }

  /**
   * The codes' part of `copyDraft`: `to`'s own codes stay beside the moved
   * ones, in the one record all of them share. Nobody was offered them in this
   * visit, so they join the codes every later write re-states
   * (`DraftOpen.codes`), and the next open offers them. A code both have is
   * the moved one, the version the creator worked with; `to`'s is older and is
   * not re-stated, or it would be back once the page no longer keeps that code.
   * Codes in `to` that cannot be read are not replaced: this rejects.
   */
  async function moveCodes(
    from: DraftFileStore,
    to: DraftFileStore,
    files: readonly string[],
    open: DraftOpen,
  ): Promise<boolean> {
    const there = await readDraftCodes(to);
    if (there.level === null && there.levels.length === 0) {
      return copyDraftEntry(from, to, CODES_REJECTED, files);
    }
    const mine = await readDraftCodes(from);
    if (!(await writeDraftCodes(to, withStoredCodes(mine, there)))) {
      return false;
    }
    open.codes = withStoredCodes(open.codes, withoutCodes(there, mine.levels));
    return true;
  }

  function forgetRefused(tourUrl: string): Promise<boolean> {
    // A content key may be another tour's on the same recording.
    if (isTourContentKey(tourUrl)) return Promise.resolve(false);
    return inFolder(tourUrl, async () => {
      const store = await deps.openDraftStore(draftKeyForTour(tourUrl));
      if (store === undefined) return false;
      const keys = await store.keys();
      if (keys.length === 0) return false;
      // Only a draft proved to be an older version's: the same tour's
      // current copy shares this key.
      if (!(await isOlderVersionDraft(store))) return false;
      await store.clear(META_KEY);
      return keys.includes(META_KEY);
    }).catch(() => false);
  }

  function forgetObject(id: string): Promise<void> {
    const store = draftStore;
    const tourUrl = draftTourUrl;
    if (store === undefined || tourUrl === null) return Promise.resolve();
    const open = held;
    // Queued: a placement's write still in flight lands first, and this
    // removal after it. A record this open did not read is not the one
    // forgotten: it stays (`objectWrite`).
    return inFolder(tourUrl, async () => {
      if (open.kept.has(id)) return;
      if (await holdsUnread(store, id, open).catch(() => true)) return;
      await removeDraftEntry(store, id);
    });
  }

  /** Put a restored draft's objects and deletions back into the tour
   *  document, as one step (see the restore below). Every edit waited for
   *  this answer (`draft-edit-gate.ts`), so the document holds nothing of
   *  this open's yet and the whole draft comes back. What it put back: what
   *  the restore's note may claim. */
  function restoreWork(waiting: NonNullable<typeof offered>): {
    placed: number;
    changed: number;
    deleted: number;
  } {
    const { objects, deleted } = waiting;
    // The deletions come back as the tombstones they are; the record's
    // frames come before the objects, whose records stand in them.
    const { work } = restoreWithSettings(
      ctx.tourDocument.state(),
      { objects, deleted, assets: waiting.files.map((f) => f.asset) },
      waiting.settings,
    );
    ctx.tourDocument.restore(
      {
        ...work,
        pictures: new Map(
          objects.flatMap((o) => {
            const blob = waiting.photos.get(o.id);
            return blob === undefined ? [] : [[o.id, blob] as const];
          }),
        ),
        files: waiting.files,
      },
      "the restored draft",
    );
    forgetStoryCopies({ forgetObject }, objects, ctx.tourDocument.state());
    return {
      placed: waiting.counts.placed,
      changed: waiting.counts.changed,
      deleted: waiting.counts.deleted,
    };
  }

  /** The offer shows (a put-off one again): drawn from the store, with
   *  what the page says around it. */
  function showOffer(): void {
    ctx.store.dispatch(tourDraftActions.reshown({ generation: asked }));
    const waits = question().editsWaiting > 0;
    // The offer is outside the AR overlay, so a creator whose scan opened
    // the tour mid-session would not see it and would place the same
    // content again - or would not know why a tap placed nothing.
    if (deps.sessionLive()) {
      // With the lines about what is kept, which this note must not hide.
      ctx.placementNote = [
        waits ? EDIT_WAITS_IN_AR : OFFER_IN_AR,
        ...(leftOutNote === null ? [] : [leftOutNote]),
        ...(unreadNote === null ? [] : [unreadNote]),
      ].join(" ");
      deps.render();
    }
    // The offer lives inside step 4, which is usually COLLAPSED when a
    // tour opens (the wizard lands on the remembered step, or step 2).
    // Un-hiding an element inside a closed disclosure is zero pixels and
    // no signal, so the step is revealed - without collapsing whatever the
    // creator was reading.
    deps.wizard.revealStep("measure");
  }

  /** The gate's question (`DraftEditGate.hold`): an edit waits (its
   *  count is in the store already). Before the offer is ready (the draft
   *  still reading) a note says so, and the offer's words say it once it
   *  shows. */
  function askAboutEdit(): void {
    if (selectDraftUndecided(ctx.store.getState())) {
      showOffer();
      return;
    }
    if (!selectEditWaitsForRead(ctx.store.getState())) return;
    ctx.placementNote = DRAFT_BEING_READ;
    deps.render();
  }

  /** The draft is decided (Restore, or a landed "Delete it"): the offer
   *  goes and the edits still waiting land, in the order they were made
   *  (none after a Restore, which dropped them first). */
  function decided(): void {
    offered = null;
    released();
  }

  /** The edits that waited land: drawn and read out, as each one's own
   *  placement would have done had it not waited (its own preview sync
   *  ran while it was held, and drew nothing). Every way a wait ends comes
   *  here. The sync guards against a dead scene, so it is safe outside a
   *  session too. */
  function released(): void {
    gate.release();
    deps.syncPreviews();
    deps.render();
  }

  /** This page's question waits for an answer, and "Delete it" is not
   *  running: an answer may start. */
  function answerable(): boolean {
    const now = question();
    return (
      now.generation === asked &&
      selectDraftUndecided(ctx.store.getState()) &&
      !now.deleting
    );
  }

  dom.draftRestore.addEventListener("click", () => {
    const waiting = offered;
    if (waiting === null || !answerable()) return;
    // Decided: the codes offered become this page's below
    // (`restoreLevels`). One the offer did not name - its read had failed
    // and a later write found it, or a move did - is still the draft's alone.
    // In the queue: a write of the codes issued before names the draft's
    // only through this field.
    const open = held;
    const tourUrl = draftTourUrl;
    if (tourUrl !== null) {
      void inFolder(tourUrl, () => {
        open.codes = withoutCodes(open.codes, waiting.levels);
        return Promise.resolve();
      });
    }
    // An edit that waited was built from the document before the draft
    // came back: replayed after it, it would write its old values over the
    // draft's. Dropped before anything is put back, and the note says so.
    const dropped = gate.drop();
    ctx.store.dispatch(tourDraftActions.restored({ generation: asked }));
    // Into the SAME document a live placement changes, so the finish needs
    // no second path: it writes these into the manifest exactly as it
    // writes anything else (an edit of a hosted object replaces it by id),
    // and the photo bytes as content entries. The document's listener
    // writes them to the draft again (the same records: harmless).
    const restored = restoreWork(waiting);
    // And the visits it measured (M3b): the summary after Finish combines
    // them with this page's. Counted before: one the log already holds
    // (this page's own) does not come back.
    const known = new Set(deps.visitLog.ids());
    const visitsBack = waiting.visits.filter(
      (v) => !known.has(v.visitId),
    ).length;
    deps.visitLog.restore(waiting.visits);
    // The measured level comes back too, and it is what unlocks Finish
    // without walking to the poster again. Only when the session has not
    // already measured one: a live measurement is newer than a draft.
    // Every code it kept (M4c-1), in the draft's order: saved, so the next
    // Finish writes them; live work on a code is newer and wins.
    deps.codes.restoreLevels(waiting.levels);
    const levelBack =
      waiting.level !== null && deps.codes.restoreInHand(waiting.level);
    // And the printed size, which the page rewrites from the framework
    // default on every load - so without this a re-entry would solve
    // against that default for a poster printed at another size.
    if (Number.isFinite(waiting.sizeM) && waiting.sizeM > 0) {
      writeSideM(dom.sizeInput, waiting.sizeM);
      ctx.activeSizeM = waiting.sizeM;
    }
    // The draft is the document's now; new edits land on it. Drawn by
    // `decided`, or the readout says "5 items placed" over an empty
    // scene and the creator places them again - new ids, real duplicates
    // at the same spot in the published zip.
    decided();
    // What was put back, not what was offered: a code measured here kept
    // its place, and a visit already held stayed.
    const back = restoredText(restored.placed, levelBack, {
      changed: restored.changed,
      deleted: restored.deleted,
      visits: visitsBack,
      files: waiting.loose,
    });
    ctx.placementNote =
      dropped > 0 ? `${back} ${draftEditsMakeAgain(dropped)}` : back;
    deps.render();
  });

  dom.draftDismiss.addEventListener("click", () => {
    if (!answerable()) return;
    // Declining is NOT deleting: a mis-tap must not become the loss this
    // whole feature exists to prevent. The draft stays undecided: it is
    // offered again next time, and the next edit asks again. An edit that
    // waited is dropped - it was made over a draft nobody decided on - and
    // the creator is told.
    ctx.store.dispatch(tourDraftActions.declined({ generation: asked }));
    if (gate.drop() > 0) {
      ctx.placementNote = DRAFT_EDIT_NOT_APPLIED;
      deps.render();
    }
  });

  dom.draftDiscard.addEventListener("click", () => {
    const waiting = offered;
    const store = draftStore;
    // Assigned together with `draftStore` and cleared with it, so the url
    // is never missing while a store is there.
    const tourUrl = draftTourUrl;
    if (waiting === null || !answerable()) return;
    if (store === undefined || tourUrl === null) return;
    // In progress (async-ui-feedback): the offer stays, its buttons off,
    // until the commit says how it went. Edits keep waiting meanwhile.
    const deleting = asked;
    ctx.store.dispatch(
      tourDraftActions.deleteStarted({ generation: deleting }),
    );
    // The one way a creator can throw a draft away deliberately - and the
    // escape hatch for a draft that would otherwise be offered forever.
    //
    // DELETE WHAT WAS REJECTED, and nothing else: the ids come from the
    // offer, which is what `readDraft` returned (minus this page's visits,
    // `notLive`, and what did not read, `rejectDraft`), so nothing this
    // session wrote is ever a candidate for deletion and nothing has to be
    // put back. The settings record goes with the draft: every edit waited,
    // so nothing of this page's is in it. Named whether or not a record is
    // on disk; the next open prunes an entry once no file is left. One nobody
    // was offered stays (`rejectDraft`).
    void rejectDraft(
      store,
      tourUrl,
      held,
      [...notLive(waiting.storedIds), SETTINGS_REJECTED],
      waiting,
    ).then((landed) => {
      // Still this question's answer: the tour may have closed since. A
      // Finish that moved the draft meanwhile asked nothing new.
      const answers = question().generation === deleting;
      ctx.store.dispatch(
        tourDraftActions.deleteEnded({ generation: deleting, landed }),
      );
      if (landed) {
        if (answers) decided();
        return;
      }
      // ITS OWN NOTE, AND UNGATED: a tap the creator made deserves an
      // answer about that tap, every time it fails. The question stays on
      // screen and the waiting edits keep waiting: the draft is still
      // undecided.
      ctx.placementNote =
        "Could not delete the saved draft - it is still there, and will be offered again next time.";
      deps.render();
    });
  });

  function present(tourUrl: string): void {
    // EVERY continuation below re-checks this. Without it, tour A's draft
    // resumes after the creator has opened tour B and then: writes B's
    // placements into A's namespace, offers A's objects for B's zip, and
    // deletes whichever namespace `draftStore` happens to point at. All
    // three are the data loss this milestone exists to prevent, and the
    // open path already guards every other continuation this way.
    const stale = openEnded();
    // The tour as opened (M6 E2p): every hosted comparison below uses it,
    // never a manifest a Finish advanced meanwhile (the continuation is
    // this open's: `stale`).
    const opened = openedTour();
    leftOutNote = null;
    unreadNote = null;
    // This open's own: its writes read it, whatever opens after it.
    const open = newOpen(printedSizeM(), opened);
    held = open;
    caughtUp = false;
    // Every edit of the tour document waits from here until this open's
    // draft is decided (`draft-edit-gate.ts`): no edit lands on a draft
    // nobody chose between. With nothing to offer the gate lets them
    // through at the end below.
    ctx.store.dispatch(tourDraftActions.readStarted());
    asked = question().generation;
    const thisQuestion = asked;
    gate.hold(askAboutEdit);
    presenting = (async (): Promise<boolean> => {
      const store = await deps.openDraftStore(draftKeyForTour(tourUrl));
      if (stale()) return false;
      draftStore = store;
      draftTourUrl = tourUrl;
      if (store === undefined) {
        // No persistence at all - a browser without OPFS, blocked site
        // data, a quota wall. The creator must hear it ONCE, here: this
        // is the path where they are least protected and least likely to
        // notice, because no write ever fails to tell them so.
        noteNoPersistence();
        return false;
      }
      // The whole draft in one task: every write issued before it has
      // landed, and one issued from here on (a code, a visit) runs after
      // it.
      const lost: string[] = [];
      const { stored, storedSettings, settingsRead } = await inFolder(
        tourUrl,
        async () => {
          await discardOlderFormatDraft(store);
          // First: one that does not read offers nothing, so both records
          // stay in `unread` and no write replaces them unseen.
          const draft = await readDraft(store);
          // The codes of the SAME read as the offer's: read a second time,
          // they could read now where the first failed, and count as offered.
          // A folder that holds no draft offers nothing, but may hold codes.
          const codes =
            draft === undefined
              ? await readDraftCodes(store).catch(() => undefined)
              : draft.unread.includes(CODES_REJECTED)
                ? undefined
                : {
                    level: draft.draft.level,
                    levels: draftLevels(draft.draft),
                  };
          if (codes !== undefined) {
            open.codes = codes;
            open.unread.delete(CODES_REJECTED);
          }
          open.written = null;
          for (const id of draft?.unread ?? []) open.unread.add(id);
          let settings: TourSettingsRecord | undefined;
          let text: string | undefined;
          try {
            text = await readSettingsText(store);
            settings = parseSettingsRecord(
              text,
              withFiles(opened, draft?.files ?? []) ?? undefined,
              (what) => lost.push(what),
            );
            open.unread.delete(SETTINGS_REJECTED);
          } catch {
            // Costs itself: what did not read stays in `unread`.
          }
          return {
            stored: draft,
            storedSettings: settings,
            settingsRead: text,
          };
        },
      );
      if (stale()) return false;
      // The creator is told, never left to find it gone. (A captured photo
      // whose bytes are missing is dropped by the read: its restore would
      // name a content entry the zip lacks.)
      if (
        lost.length > 0 ||
        open.unread.size > 0 ||
        (stored?.bytesUnread ?? 0) > 0
      ) {
        notePartUnread();
      }
      // The meta, stamped by this version (`writeDraftMeta`), once per
      // open: from here on the draft is this version's work, whatever its
      // object records. A deletion writes a tombstone and no meta, and a
      // restore or a code writes none either, so without this a draft of
      // older records plus such work read as an older version's
      // (`isOlderVersionDraft`), and refusing an older copy of the same
      // tour cleared it. With no draft yet it records what is already
      // known, so a crash before the first placement still leaves the tour
      // and the printed size behind; one that did not land is made up for
      // by the first write (`claim`). It drops the rejected ids the read saw no
      // file of, which keeps the list from growing.
      const swept = new Set(stored?.rejectedOnDisk ?? []);
      for (const id of stored?.rejectedIds ?? []) swept.delete(id);
      void recordMeta(store, tourUrl, keepsDraftSize(open), (rejected) =>
        rejected.filter((id) => !swept.has(id)),
      );
      // Deletes that did not finish last time: safe to repeat, because
      // removing a key that is not there is not a failure.
      sweepRejected(store, tourUrl);
      // This page's visits (M3b), made before the draft opened: the
      // draft keeps them, and a visit is no edit of the document (the
      // edits made meanwhile waited, and land once the draft is decided).
      for (const entry of deps.visitLog.entries()) {
        writeVisit(store, tourUrl, entry);
      }
      // A code measured before this open is newer than the draft's and
      // would otherwise live only in memory; a measurement after the open
      // is written the same way, by the document's listener.
      if (hasPageCodes()) {
        void writeCodes(store, tourUrl, pageCodes(), open);
      }
      // From here a slow hosted comparison below leaves this page's work
      // backed up: its edits wait for the gate, which lets them through
      // into this store.
      caughtUp = true;
      if (stored === undefined) return false;
      const hosted = hostedObjects(opened);
      const tour = opened ?? createEmptyTourManifest();
      const notHosted = draftObjectsNotYetHosted(stored.draft, opened);
      // A file the opened tour lists is in its zip.
      const listed = new Set(tour.assets.map((a) => a.id));
      const out = draftLeftOut(stored.draft, opened);
      const missing = filesToOffer(stored.files, listed, notHosted);
      // An item made of a file that neither has is not offered: a newer file
      // of the tour may hold it, so its record stays, as one that did not
      // read does, and the creator is told.
      const heldFiles = new Set([...listed, ...missing.map((f) => f.asset.id)]);
      const fileless = new Set<string>();
      let cut = false;
      const waiting = notHosted.flatMap((object) => {
        const kept = offerableObject(object, opened, heldFiles);
        if (kept === null) fileless.add(object.id);
        else if (kept !== object) cut = true;
        return kept ?? [];
      });
      // Whether something did not read: asked before the items without their
      // file join, which did.
      const allRead = open.unread.size === 0;
      for (const id of fileless) open.unread.add(id);
      const keptItems = new Set([
        ...out.gone,
        ...out.changed,
        ...out.quiet,
        ...fileless,
      ]);
      for (const id of keptItems) open.kept.add(id);
      if (cut) notePartUnread();
      // Those the opened file holds in a version newer than this device's own
      // file without them: a later file that lacks one was made elsewhere.
      const backInFile = new Set<string>();
      for (const [id, base] of stored.draft.bases ?? []) {
        const known = mergeBases(knownBases.get(id), base) ?? base;
        const key = hosted.key(id);
        const now = key === undefined ? known : withoutOlderAway(known, key);
        if (now !== known) backInFile.add(id);
        knownBases.set(id, now);
      }
      const waitingDeletions = draftDeletionsNotYetHosted(stored.draft, opened);
      // The settings record by the desktop's rule: offered when it changes
      // anything the opened tour holds, or holds a station the draft's
      // objects name that the tour lacks - work like any other, so the
      // draft is not spent while it waits. The phone never edits the "no
      // GPS" setting, so a record's copy of it is no change: the tour's
      // own stands (an older copy would undo a change made elsewhere).
      const file = settingsOf(tour);
      const whole =
        storedSettings === undefined
          ? undefined
          : { ...storedSettings, needsNoGps: file.needsNoGps };
      const heldRecords = stored.draft.objects.filter((o) =>
        keptItems.has(o.id),
      );
      const apart =
        whole === undefined
          ? undefined
          : settingsApart(
              settingsRead,
              whole,
              tour,
              new Set(
                [...tour.assets, ...stored.files.map((f) => f.asset)].map(
                  (a) => a.id,
                ),
              ),
              new Set(heldRecords.map((o) => o.station)),
            );
      open.keptSettings = apart?.kept ?? null;
      // The files of what is kept stay with it. The list behind "Add" offers
      // none that nothing else needs.
      const keptFiles = filesNamed(
        stored.files,
        heldRecords,
        JSON.stringify(open.keptSettings),
      );
      for (const id of keptFiles) open.kept.add(id);
      const needed = filesNamed(missing, waiting, "");
      const files = missing.filter(
        ({ asset: { id } }) => needed.has(id) || !keptFiles.has(id),
      );
      open.leftOut = {
        gone: out.gone,
        changed: out.changed,
        fileless: [...fileless],
        stations: apart?.stations ?? [],
      };
      tellLeftOut(open);
      const lines = leftOutCounts(open.leftOut).map(({ kind, count }) =>
        leftOutLine(kind, count),
      );
      leftOutNote = lines.length === 0 ? null : lines.join(" ");
      if (leftOutNote !== null) {
        ctx.placementNote = [unreadNote, leftOutNote]
          .filter((line) => line !== null)
          .join(" ");
        deps.render();
        // The lines stand in this step, with their buttons: as the offer.
        deps.wizard.revealStep("measure");
      }
      const record =
        apart === undefined ? undefined : heldAgainst(apart.offered, tour);
      const waitingSettings =
        record !== undefined &&
        (changesSettings(record, file) ||
          (waiting.length > 0 && addsStations(record, file)))
          ? record
          : undefined;
      // What the hosted zip stores for each of the draft's codes (M4c-1):
      // the content, read one by one like the one level was.
      const hostedTexts = new Map<string, string | null>();
      for (const level of draftLevels(stored.draft)) {
        hostedTexts.set(level.id, await hostedLevelJson(ctx.session, level.id));
      }
      const hostedLevel = (id: string): string | null =>
        hostedTexts.get(id) ?? null;
      if (stale()) return false;
      const shown = {
        ...stored.draft,
        objects: stored.draft.objects.filter((o) => !fileless.has(o.id)),
      };
      if (
        waitingSettings === undefined &&
        files.length === 0 &&
        draftIsSpent(shown, opened, hostedLevel, stored.visits.length)
      ) {
        // SPENT: the hosted zip carries every object AND the measurement,
        // and the draft holds no AR visit (the zip never carries those).
        // That is the only proof the content reached the file the world
        // sees, and the only thing that deletes a draft. A file that did
        // not read proves nothing: the draft stays as it is, for an open
        // that reads it.
        if (!allRead) return false;
        // Rejected like a discarded one: exactly what `readDraft` returned
        // (`storedIds`, not `draft.objects`: a record this read refused
        // still has files, and nothing else reclaims them), and nothing of
        // this session's. The settings record is spent too: the opened tour
        // carries its poses; what it cannot show is kept (`keptSettings`), a
        // station that did not read among it.
        const landed = await rejectDraft(
          store,
          tourUrl,
          open,
          [...notLive(stored.storedIds), SETTINGS_REJECTED],
          { level: stored.draft.level, levels: draftLevels(stored.draft) },
        );
        if (!landed && !stale()) noteNoPersistence();
        return false;
      }
      // The draft stays: records the hosted zip already carries get their
      // base now (M6 E2p), so a later delete elsewhere is not undone. Not
      // on the spent path above, which must leave the files alone when its
      // commit is refused.
      // The hosted key, which a stored copy reads back as.
      for (const { id } of draftObjectsPublished(stored.draft, opened)) {
        backInFile.add(id);
      }
      // Not a change back to an older version: seen now, that version would
      // pass for the newest one, and the change for a saved one.
      for (const id of keptItems) backInFile.delete(id);
      void inFolder(tourUrl, async () => {
        for (const id of backInFile) {
          const key = hosted.key(id);
          if (key !== undefined) await noteDraftHosted(store, id, key);
        }
      }).catch(() => undefined);
      const hasLevel = draftHasUnhostedLevel(stored.draft, hostedLevel);
      // New placements, and changes of objects the hosted zip carries.
      // An item a recorded frame moves between a story and the free items
      // is part of that frame's change, counted there (as on the desktop).
      const moved = movedIds(waitingSettings, tour);
      const edits = waiting.filter(
        (o) => hosted.key(o.id) !== undefined && !moved.has(o.id),
      ).length;
      const newOnes = waiting.filter(
        (o) => hosted.key(o.id) === undefined && !moved.has(o.id),
      ).length;
      // The setting is never the phone's (read as the tour's above), so
      // it is never a change here: no count, and no part, whose name the
      // phone has none for (`settingsParts` gets "").
      const recordChanges =
        waitingSettings === undefined
          ? undefined
          : { ...settingsChanges(waitingSettings, tour), noGps: false };
      const counts = {
        placed: newOnes,
        changed:
          edits +
          (recordChanges === undefined
            ? 0
            : settingsChangeCount(recordChanges)),
        deleted: waitingDeletions.filter((id) => !moved.has(id)).length,
      };
      const loose = looseFiles(files, waiting);
      offered = {
        objects: waiting,
        storedIds: stored.storedIds,
        photos: stored.photos,
        // ALWAYS handed back when the draft has one, even if the hosted
        // zip already stores the same measurement: the finish refuses to
        // run without a code in hand, so withholding it would leave a
        // creator with restorable objects and no way to publish them.
        // `hasLevel` only decides the WORDS and whether the draft counts
        // as spent.
        level: stored.draft.level,
        levels: draftLevels(stored.draft),
        sizeM: stored.draft.sizeM,
        deleted: waitingDeletions,
        counts,
        visits: stored.visits,
        files,
        loose,
        settings: waitingSettings,
      };
      // The record's parts named as the desktop names them.
      const parts =
        recordChanges === undefined ? [] : settingsParts(recordChanges, "");
      const words = restoreOfferText(counts.placed, hasLevel, {
        changed: counts.changed,
        deleted: counts.deleted,
        visits: stored.visits.length,
        files: loose,
      });
      ctx.store.dispatch(
        tourDraftActions.found({
          generation: thisQuestion,
          text:
            parts.length > 0
              ? `${words} Changed: ${joinedParts(parts)}.`
              : words,
        }),
      );
      showOffer();
      return true;
    })().then(
      (offers) => {
        // A stale open's end says nothing about the open tour: its gate
        // ended with it (`opened`, `closed`, `reset`).
        if (stale()) {
          // A teardown's read: nothing reads now unless a newer open does.
          if (question().status !== "reading") clearBeingRead();
          return;
        }
        // Nothing to decide: the edits that waited land, into this store,
        // and a note that the page was reading goes.
        if (offers) return;
        ctx.store.dispatch(
          tourDraftActions.noneFound({ generation: thisQuestion }),
        );
        clearBeingRead();
        released();
      },
      () => {
        if (stale()) {
          if (question().status !== "reading") clearBeingRead();
          return;
        }
        ctx.store.dispatch(
          tourDraftActions.noneFound({ generation: thisQuestion }),
        );
        // A read that threw offers nothing: the waiting edits must not be
        // stranded behind a question nobody can see, nor the note that
        // said it was reading stand.
        clearBeingRead();
        // No store: the open of it threw, and no draft was found to read.
        if (draftStore !== undefined) notePartUnread();
        released();
      },
    );
  }

  /** Say that part of the draft did not read, for the open. */
  function notePartUnread(): void {
    unreadNote = DRAFT_PART_UNREAD;
    ctx.placementNote = unreadNote;
    deps.render();
  }

  /** The note that a draft is being read goes (its read ended). */
  function clearBeingRead(): void {
    if (ctx.placementNote !== DRAFT_BEING_READ) return;
    ctx.placementNote = null;
    deps.render();
  }

  function readyForAr(): boolean {
    const now = question();
    const note =
      now.generation !== asked
        ? null
        : now.status === "reading"
          ? DRAFT_BEING_READ
          : now.deleting
            ? DRAFT_DELETE_RUNS
            : selectDraftUndecided(ctx.store.getState())
              ? DRAFT_DECIDE_BEFORE_AR
              : null;
    if (note === null) return true;
    if (note === DRAFT_DECIDE_BEFORE_AR) showOffer();
    ctx.placementNote = note;
    deps.render();
    return false;
  }

  return {
    present,
    forgetRefused,
    readyForAr,
    reset: () => {
      leftOutNote = null;
      unreadNote = null;
      held = newOpen(printedSizeM());
      caughtUp = false;
      // A continuation of the closing tour's `present` ends here.
      presentEpoch += 1;
      // And its question: what waited for it is dropped with the tour.
      gate.drop();
      gate.release();
      ctx.store.dispatch(tourDraftActions.questionEnded());
      finishedIds.clear();
      recordedIds.clear();
      awayIn.clear();
      knownBases.clear();
      offered = null;
      filesNotKept.clear();
      draftStore = undefined;
      draftTourUrl = null;
      settingsUnsaved = false;
    },
    saveMeta: () =>
      draftTourUrl === null
        ? Promise.resolve(true)
        : draftStore === undefined
          ? Promise.resolve(false)
          : recordMeta(draftStore, draftTourUrl, keepsDraftSize(held)),
    saveCodes: (codes) => {
      const store = draftStore;
      const tourUrl = draftTourUrl;
      // No draft namespace yet: `present` writes them when it opens.
      if (tourUrl === null) return Promise.resolve(true);
      if (store === undefined) {
        noteNoPersistence();
        return Promise.resolve(false);
      }
      return said(writeCodes(store, tourUrl, codes, held));
    },
    recordVisit,
    saveFiles,
    // The document's writes (`draftObjectWrites`).
    write: objectWrite,
    writeObject: (object, blob) => {
      const seen = seenKey(object.id);
      const known = knownBases.get(object.id);
      recordedIds.add(object.id);
      const files = filesFirst(object);
      return objectWrite(
        object.id,
        async (s) =>
          (await files(s)) &&
          writeDraftLiveRecord(s, object, blob, seen, known),
      );
    },
    finished: (ids, written) => {
      for (const id of [...ids, ...recordedIds]) finishedIds.add(id);
      const store = draftStore;
      const tourUrl = draftTourUrl;
      if (store === undefined || tourUrl === null) return;
      // As a reader of the written file sees it.
      const read = hostedObjects(manifestAsRead(written));
      finishes += 1;
      finishOf.set(written, finishes);
      noteSettingsSaved(store, tourUrl, manifestAsRead(written));
      // Those of earlier Finishes too: the file may have them elsewhere now.
      for (const id of finishedIds) {
        // One that no file had yet (placed while this one was built) did not
        // leave it: noted so, a deletion elsewhere would never count for it.
        const had = knownBases.has(id) || seenKey(id) !== undefined;
        const key = read.key(id) ?? (had ? WRITTEN_AWAY : undefined);
        if (key === undefined) continue;
        if (key === WRITTEN_AWAY) awayIn.set(id, finishes);
        rememberKey(id, "written", key);
        // Said only when an older base stays: the finished file would call an
        // edit made during the Finish replaced. No base is never superseded.
        void said(
          writeEntry(store, tourUrl, id, (s) => noteDraftBuilt(s, id, key)),
        );
      }
    },
    uploaded: async (written) => {
      // No draft here (no persistence, or no tour's namespace yet): there
      // is nothing a later open could offer back, so nothing to note and
      // nothing failed - never "could not note it", asked again on every
      // Save again.
      if (draftStore === undefined || draftTourUrl === null) return true;
      // The file asked about: an earlier Finish's objects are in it too, in
      // the version the creator just said is hosted (a later Finish carries
      // them on); an object absent from it is not noted. As a reader of
      // that file sees them.
      const read = hostedObjects(manifestAsRead(written));
      const notes = [...finishedIds].flatMap((id) => {
        const key = read.key(id);
        if (key === undefined) return [];
        const newer = (finishOf.get(written) ?? 0) > (awayIn.get(id) ?? 0);
        const known = knownBases.get(id);
        if (known !== undefined) {
          knownBases.set(id, withoutOlderAway(known, key, newer));
        }
        rememberKey(id, "seen", key);
        return [draftWrite(id, (s) => noteDraftHosted(s, id, key, newer))];
      });
      return (await Promise.all(notes)).every(Boolean);
    },
    forgetObject,
    deleteKept,
    follow,
    warnNoBackup: noteNoPersistence,
    persists: () =>
      caughtUp &&
      !warnedAboutPersistence &&
      moving === 0 &&
      folders.pendingKeys() === 0,
    saveSettings: (settings) => {
      const store = draftStore;
      const tourUrl = draftTourUrl;
      // No draft namespace yet: nothing of the document can have changed
      // (every edit waits from `present` on, and the document's listener
      // writes the record once one lands) - nothing failed.
      if (tourUrl === null) return Promise.resolve(true);
      if (store === undefined) {
        noteNoPersistence();
        return Promise.resolve(false);
      }
      const open = presentEpoch;
      return said(writeSettings(store, tourUrl, settings, held)).then((ok) => {
        // Only for the open that issued it: the same tour opened again is
        // another open.
        if (open === presentEpoch) settingsUnsaved = !ok;
        return ok;
      });
    },
    settingsUnsaved: () => settingsUnsaved,
  };
}
