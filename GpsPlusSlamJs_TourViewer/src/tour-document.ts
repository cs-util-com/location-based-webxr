/**
 * The tour as the creator edits it (D29-D31, the shared state foundation):
 * ONE Redux slice for the open tour's document, shared by every page that
 * edits a tour - the desktop editor today, the phone's creator next. It
 * holds the tour as opened and as last written, the edits not yet written
 * (objects placed, edited, moved or deleted; station frames moved), the
 * tour-level settings and details, an undo history over the WHOLE document
 * and the save status. Its reducers are the shared pure rules
 * (`object-edits.ts`, `finish-rebuild.ts`, `tour-content.ts`); what a write
 * carries is `finishedManifest`, the Finish's own rule, so a selector and a
 * rebuild can never disagree. Blobs (a photo's picture) are never state:
 * the page keeps them in a side table keyed by id.
 *
 * It also holds the tour's codes (`codes`, debug-captures plan M3a): the
 * code book (`code-book.ts`, whose rules only its reducers apply) and the
 * hosted level texts it is judged against, held per open.
 *
 * @see tour-document.ts.md
 */

import {
  isStory,
  isTourFolder,
  type TourFolder,
  tourChildPlace,
  tourStationChildIds,
  tourStationStoryBlocks,
  tourStories,
  TOUR_FOLDER_MAX_SCALE,
  TOUR_FOLDER_MIN_SCALE,
  TOUR_FOLDER_TITLE_RULE,
  tourStoryChildrenBlocks,
  TOUR_STORY_TITLE_RULE,
  type TourChoice,
  type TourQuizEntry,
  type TourStory,
  type TourStoryBlock,
  type TourStepAdvance,
  type TourStationChild,
  type TourStoryChild,
} from "gps-plus-slam-app-framework/ar/tour-story";
import {
  newStory,
  withoutStory,
  withoutStoryChild,
  withStory,
  withStoryChild,
  withStoryStep,
  withStoryTitle,
} from "./tour-story-edit.js";
import {
  createAction,
  createSlice,
  current,
  isAnyOf,
  type Draft,
  type PayloadAction,
} from "@reduxjs/toolkit";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import { TOUR_ID_PATTERN } from "gps-plus-slam-app-framework/ar/tour-archive";
import {
  checkTourDescription,
  checkTourTitle,
  TOUR_TITLE_MAX_CHARS,
  tourImageIds,
} from "gps-plus-slam-app-framework/ar/tour-details";
import {
  checkTourBlockText,
  TOUR_BLOCK_TEXT_RULES,
  TOUR_BLOCK_VIEWS,
  tourTextCount,
  type TourBlock,
  type TourNarration,
  type TourTextRule,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  composedTourFolderScale,
  composeTourFolderPath,
  decomposeTourFolderPath,
} from "gps-plus-slam-app-framework/ar/tour-folder-pose";
import {
  parseTourLocalPose,
  TOUR_ITEM_MAX_OFFSET_M,
  type TourLocalPose,
} from "gps-plus-slam-app-framework/ar/tour-items";
import { tourBlockAssetIds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import { tourMediaTypeOf } from "gps-plus-slam-app-framework/ar/tour-media";
import type {
  TourAsset,
  TourManifest,
  TourObject,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourTimingEntryName } from "gps-plus-slam-app-framework/ar/tour-timing";
import {
  itemGeoPose,
  localPoseOf,
  tourFreeBlocks,
  tourObjects,
} from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { hostedObjects, objectContentKey } from "./authoring-draft.js";
import { facingRotation } from "./character-views.js";
import {
  afterFinish,
  codesInFile,
  codesNotHosted,
  codesToWrite,
  liveText,
  withDraft,
  withHand,
  withHosted,
  withMeasurement,
  withoutMeasurement,
  withReference,
  withSaved,
  type CodeBook,
  type LevelText,
  type TourCode,
} from "./code-book.js";
import { newObjectId } from "./content-placement.js";
import {
  blockPlacement,
  writesBlockNumber,
} from "./placement/placement-rows.js";
import {
  itemScale,
  keepsHeight,
  posedInGround,
  resizedInGround,
  withGround,
  type HeightEdit,
} from "./placement/item-ground.js";
import { finishedManifest, pendingAfterRebuild } from "./finish-rebuild.js";
import { stationHolding, type StationPoint } from "./station-assign.js";
import {
  duplicateItemGeo,
  eastOf,
  duplicateStationGeo,
  isStationRadius,
  preloadRadiusM,
  rigidlyMoved,
} from "./station-geometry.js";
import {
  authoringObjects,
  deleteObject,
  pinTextEdit,
  upsertPlaced,
  type AuthoringObject,
  type EditEntry,
} from "./object-edits.js";
import {
  checkDetailsForm,
  DETAIL_FIELDS,
  detailsOf,
  withDetails,
  type DetailsForm,
  type TourDetailFields,
} from "./tour-details-form.js";
import {
  automaticStationFrame,
  folderChainOf,
  folderChains,
  frameChildren,
  imageAssetIds,
  isCapturedPhoto,
  keepsItself,
  objectAssetIds,
  ownedAssetIds,
  stepAssetIds,
  stepRequiredAssetIds,
  withWrittenBlocks,
} from "./tour-content.js";
import { sameJson } from "./same-json.js";
import { stationPointsOf, withPointsInWorld } from "./station-points.js";
import { normalVoiceCredit } from "./voice-credit.js";
import { blockFileKind, withBlockFile } from "./block-file.js";
import {
  fileIdsOf,
  fileUseOf,
  withFileSwitched,
  withoutFields,
} from "./file-uses.js";
import {
  folderTitle,
  withFolder,
  withFolderAdded,
  withFolderAfter,
  withoutFolder,
  type FolderRefusal,
} from "./tour-folder-edit.js";
import type { TourCharacter } from "gps-plus-slam-app-framework/ar/tour-characters";
import {
  characterChanges,
  characterDeclareRefusal,
  characterImageIds,
  restoredCharacters,
  withCharacters,
} from "./declared-characters.js";
import {
  movedChild,
  movedToStation,
  type ChildMoveRefusal,
  type ChildMoveTo,
} from "./station-children-moves.js";
import type { CodeMeasurement } from "./visit-settle.js";

export type { LevelText } from "./code-book.js";
/** The world view's readers (`tour-content.ts`), for the pages: which
 *  pictures are captured photos and own their image asset, and the folders
 *  around a child. Read-only; the rules stay behind the document. */
export {
  folderChainOf,
  folderChains,
  isCapturedPhoto,
  ownedAssetIds,
} from "./tour-content.js";

/** A station as the document edits it: its pose (D17), its own fields and
 *  its story - its steps and the blocks they show (`blocks` holds those
 *  only). Its free blocks are objects (the world view, `objects`), and
 *  stay with the written tour. */
export type StationFrame = TourStation;

/** A station's pose: what a draft keeps of a frame moved here (D17), so
 *  a reload puts the station back with its items (the r875 milestone
 *  review #1). */
export interface StationPose {
  readonly id: string;
  readonly geo: QrGeoPose;
}

/** The tour as an undo step finds it: the station frames, the objects in
 *  the world, the setting and the details. A step goes BACK to such a
 *  state, whatever was saved since: what differs from the written file is
 *  pending again. */
export interface TourDocumentView {
  readonly stations: readonly StationFrame[];
  readonly objects: readonly TourObject[];
  readonly needsNoGps: boolean;
  readonly details: TourDetailFields;
  /** The written stations deleted at this step (`deletedStations`);
   *  absent for none. */
  readonly deletedStations?: readonly string[];
  /** The read-along texts at this step (`timings`), by entry; absent
   *  for none set. */
  readonly timings?: Readonly<Record<string, string | null>>;
  /** The tour's declared characters at this step; absent for none. */
  readonly characters?: readonly TourCharacter[];
}

/** A code's saved text a step sets (plan M3b): `to`, while the code still
 *  holds `from` - the codes take no step of their own, so a code changed
 *  since is newer work than the step, and the step leaves it. */
interface StepCode {
  readonly id: string;
  readonly from: string | null;
  readonly to: string | null;
}

/** One step of the history: the view to go back (or forward) to, and the
 *  edit in words ("the move of "Fountain""); `codes`, the saved texts it
 *  sets (a settle's improved codes, plan M3b, Q-D). */
interface TourHistoryStep {
  readonly view: TourDocumentView;
  readonly what: string;
  readonly codes?: readonly StepCode[];
}

/** One change of a settle (`settleApplied`, plan M3b), in the settle's own
 *  order - the station rule reads the frames as they stand when an object
 *  moves: a station's frame moved, its items rigidly with it (as
 *  `stationMoved`), or an object moved in its station (as `moved`). */
export type SettleChange =
  | {
      readonly kind: "station";
      readonly stationId: string;
      readonly geo: QrGeoPose;
    }
  | {
      readonly kind: "object";
      readonly object: TourObject;
    };

/** Who holds a page's one save slot: an explicit Save, the autosave, a
 *  step of the walk's move, "Save a copy…" (a second file, never the
 *  tour's own: it takes neither a due resave nor the last error on), or
 *  "open": the fetched bytes of a tour from a link or the sample written
 *  into the file its open asked for (the document is not written, so it
 *  takes neither on either; r955 review #3). */
export type TourSaveHolder = "explicit" | "auto" | "walk" | "copy" | "open";

/** How far the slot holder's save has come, for its progress line: the
 *  opened file being read (its size in bytes), then its entries rebuilt. */
export type TourSaveProgress =
  | { readonly kind: "reading"; readonly bytes: number }
  | {
      readonly kind: "rebuilding";
      readonly done: number;
      readonly total: number;
    };

/** The save status (what used to be a page's module-scope save flags). */
export interface TourSaveStatus {
  /** idle; saving (the page's save slot is held, or a rebuild is queued
   *  or runs); error (the last save failed, `error` says why). */
  readonly status: "idle" | "saving" | "error";
  readonly error: string | null;
  /** Who holds the page's save slot; null while nobody does. */
  readonly by: TourSaveHolder | null;
  /** Rebuilds queued or running, one after another: an undo waits for
   *  them (the step is measured against the file they write). */
  readonly rebuilds: number;
  /** An explicit Save was asked for while the autosave ran: it runs next. */
  readonly queued: boolean;
  /** The slot holder's progress (the phone's Finish reports it); null
   *  while nobody holds the slot, and reset by each claim. */
  readonly progress: TourSaveProgress | null;
  /** The phone's Done was tapped while a code was being measured: its
   *  Finish starts once the measurement lands. Not `queued` (a Save
   *  behind the autosave). Like the slot it is the page's: kept across
   *  `opened` and `closed`; the page clears it when the measurement
   *  lands and when the visit ends. It never changes `status`. */
  readonly finishWaits: boolean;
  /** A save of this tour was built: the next rebuild starts from the
   *  page's own copy, whatever happens to the opened file. */
  readonly built: boolean;
  /** Where the last save arrived (in place, or downloaded), under which
   *  name; null while nothing was saved. */
  readonly delivered: {
    readonly inPlace: boolean;
    readonly name: string;
  } | null;
  /** The opened file is above the autosave cap: saved when Save is
   *  pressed. */
  readonly largeTour: boolean;
  /** The opened file no longer reads and nothing was built: Save cannot
   *  work here. */
  readonly cannotSave: boolean;
  /** Where the file last written IN PLACE stands in the history (D33): the
   *  `position` of the view it holds; `elsewhere` once a new edit dropped
   *  that view (it was undone, and is no longer on the history); null
   *  while no in-place write of this open arrived, and after a download.
   *  Named only once the write ARRIVED (`saveDelivered`): a write that was
   *  refused or failed leaves the view the disk still holds. */
  readonly inPlaceAt: number | "elsewhere" | null;
  /** The view the last in-place build holds, named when it was built
   *  (`saved`) until its write arrives (it then becomes `inPlaceAt`) or
   *  the next build replaces it. It outlives a write that failed: "tap
   *  Save again" re-delivers that same build, and its arrival names it. A
   *  step taken while a save holds the slot is measured against it as well
   *  as against `inPlaceAt` (the disk holds one of the two once the write
   *  ends); with the slot free the disk holds `inPlaceAt`, and it counts
   *  for nothing. */
  readonly inPlaceWriting: number | "elsewhere" | null;
  /** The ids of the files (assets) the tour last written IN PLACE holds,
   *  named once that write arrived (`saveDelivered`); null while none of
   *  this open did (a reload then opens the opened file). A download
   *  leaves it: the file on disk stays what it was. */
  readonly inPlaceAssets: readonly string[] | null;
  /** The ids of the files the in-place build named by `inPlaceWriting`
   *  holds, until its write arrives (they then become `inPlaceAssets`). */
  readonly writingAssets: readonly string[] | null;
  /** An undo or a redo crossed the in-place file (`stepCrossesInPlaceSave`)
   *  and no save was claimed since: the page writes the file again as soon
   *  as no save runs (D33). */
  readonly resave: boolean;
}

export interface TourDocumentState {
  /** Counts the opens: a page's late answer (a save of a tour closed
   *  meanwhile) checks it before it lands anything. */
  readonly generation: number;
  /** The tour as opened; null before any open. */
  readonly opened: TourManifest | null;
  /** The tour as last written (the opened one until a save landed). */
  readonly written: TourManifest | null;
  /** What the saves before the last one wrote, oldest first: files the creator
   *  has beside the opened one (a download leaves them all, and the newest may
   *  never be handed over), so a draft is measured against them too
   *  (`filesToOpen`). Emptied once a write in place arrived. */
  readonly writtenBefore: readonly TourManifest[];
  /** The station frames as they stand (the written ones, moved). */
  readonly stations: readonly StationFrame[];
  /** Objects placed, edited or moved and not yet in the written file -
   *  by content: one edited back to the file's own is no change. */
  readonly placed: readonly EditEntry[];
  /** Ids of the written file's objects deleted and not yet written. */
  readonly deleted: readonly string[];
  readonly needsNoGps: boolean;
  /** The details as set; the cover is shown and written only while its
   *  image is in the tour (`effectiveDetails`). */
  readonly details: TourDetailFields;
  /** The draft's settings record carries the details (once they were set
   *  or restored here: an untouched record has no opinion about them). */
  readonly detailsRecorded: boolean;
  /** The draft's settings record carries the station poses (once a frame
   *  was moved or restored here). */
  readonly stationsRecorded: boolean;
  /** The draft's settings record carries the stations WHOLE - every frame
   *  in its order, and the deleted ones (once a station was edited,
   *  added, deleted, reordered or duplicated here, or restored so). */
  readonly framesRecorded: boolean;
  /** Written stations a station's delete removed: they no longer follow
   *  the frames (`withFrames`), though a bare one would. Kept until a
   *  write leaves them out. */
  readonly deletedStations: readonly string[];
  /** The stations the creator added by hand since the open ("+" and "New
   *  station here", `stationAdded`): each keeps itself as a title would
   *  (`keptBare`, `withoutEmptied`), so an untitled one with nothing in it
   *  is written and comes back from a draft. Only grows while the tour is
   *  open (an id whose frame an undo took away keeps nothing); no step of
   *  the history, gone with the tour. */
  readonly handMade: readonly string[];
  readonly past: readonly TourHistoryStep[];
  readonly future: readonly TourHistoryStep[];
  /** Counts every edit, undo and redo. */
  readonly revision: number;
  /** Where the document stands in its history: 0 at the open, + 1 for an
   *  edit or a redo, - 1 for an undo. Absolute - the history's bound drops
   *  old steps, never renumbers them - so a save names the view it wrote
   *  (`save.inPlaceAt`). */
  readonly position: number;
  readonly save: TourSaveStatus;
  /** The phone's "New station here" is armed: the next placed item
   *  starts its own station.
   *  An authoring flag of the page, not of the tour - no edit, no undo
   *  step, no draft write; gone with the tour (`opened`, `closed`). */
  readonly newStationArmed: boolean;
  /**
   * The read-along texts this page set since the open (a narration's
   * `timing/<blockId>.json`), by entry: the entry's JSON text, or null
   * for none. An entry not listed holds what the written file holds. An
   * entry is listed, with the text the file held, the first time an edit
   * changes it - in every step of the history too, so an undo across a
   * save brings that text back (`narrationEdited`).
   */
  readonly timings: Readonly<Record<string, string | null>>;
  /** What the file last written holds for each entry of `timings`
   *  (null: none). */
  readonly timingsWritten: Readonly<Record<string, string | null>>;
  /** The files (assets) brought in here - a voice, a model, a picture -
   *  each once, by its content hash (`assetsAdded`): listed with the
   *  tour's assets (`manifestNow`), where a write keeps the ones an item,
   *  a narration or a step of the history names (`withReferencedAssets`).
   *  Only grows while the tour is open, except that a smaller file
   *  replaces its asset's record under the same id (`assetOptimized`),
   *  also for an asset the written file lists. Their bytes are the page's
   *  (its files table) and the draft's. */
  readonly addedAssets: readonly TourAsset[];
  /** How often each asset's file was replaced (`assetOptimized`), by
   *  asset id: a preview showing the asset keys its cache on this, since
   *  the id stays when the bytes change. No history step. */
  readonly assetSwaps: Readonly<Record<string, number>>;
  /** The swap count (`assetSwaps`) whose bytes the written file holds, by
   *  asset id (absent: the bytes no swap replaced): a save writes an
   *  asset's file again while the two differ, also at the same path (a
   *  picture made smaller as the same format, or the original put back).
   *  Set by `saved` from the save's snapshot. No history step. */
  readonly swapsWritten: Readonly<Record<string, number>>;
  /** The tour's codes and the hosted texts they are judged against
   *  (debug-captures plan M3a): no history step and no draft write, and
   *  not reset by `opened` or `closed` - the levels and `tour.json` are
   *  read concurrently, so either may land first. Their own actions write
   *  them; the book goes at a tour's close (`codesForgotten`). */
  readonly codes: DocumentCodes;
  /** The tour's declared characters as they stand (the written ones,
   *  with those declared or removed here). */
  readonly characters: readonly TourCharacter[];
  /** The draft's settings record carries the characters (once one was
   *  declared, removed or restored here). */
  readonly charactersRecorded: boolean;
}

/** How many steps are kept: enough for a working session, bounded. */
export const TOUR_HISTORY_LIMIT = 200;

const IDLE: TourSaveStatus = {
  status: "idle",
  error: null,
  by: null,
  rebuilds: 0,
  queued: false,
  progress: null,
  finishWaits: false,
  built: false,
  delivered: null,
  largeTour: false,
  cannotSave: false,
  inPlaceAt: null,
  inPlaceWriting: null,
  inPlaceAssets: null,
  writingAssets: null,
  resave: false,
};

/** `save` with `next` applied and its status following: saving while the
 *  slot is held or a rebuild runs, else error while one is said, else idle. */
function saveWith(
  save: TourSaveStatus,
  next: Partial<TourSaveStatus>,
): TourSaveStatus {
  const merged = { ...save, ...next };
  const status =
    merged.by !== null || merged.rebuilds > 0
      ? "saving"
      : merged.error === null
        ? "idle"
        : "error";
  return { ...merged, status };
}

// --- the codes (debug-captures plan M3a) -----------------------------------

/** One parsed level of the open tour, by id. */
interface ParsedLevel {
  readonly id: string;
  readonly level: QrLevel;
}

/** The open tour's level files as its zip holds them, for one open. */
interface HostedLevels {
  /** The open they belong to (the page's open counter): an answer of an
   *  older open is dropped, a newer open's replaces them. */
  readonly session: number;
  /** Each level's file text by id, in the zip's order, parseable or not;
   *  null until they arrived, and after their read failed. */
  readonly texts: readonly LevelText[] | null;
  /** The levels that parsed, in the zip's order (plan M3b): the viewer's
   *  level source, the numbering's order and the hosted poses the codes
   *  read; null until they arrived. Their own action (`levelsParsed`): the
   *  parse and the texts are two answers of one read. */
  readonly parsed: readonly ParsedLevel[] | null;
  /** Their read failed: they never come for this open. Every saved code
   *  then counts as one to write and one the draft keeps (there is no
   *  hosted text to compare with). */
  readonly unreadable: boolean;
}

/** The codes of the tour the creator edits (`code-book.ts`'s book) and the
 *  hosted texts they are judged against. */
interface DocumentCodes {
  /** Every code this page took, in the order it took them: its saved
   *  text, its hosted text from the first Finish on, its measurement in
   *  this page, and what this page's last Finish wrote. */
  readonly book: readonly TourCode[];
  readonly hosted: HostedLevels;
}

const NO_HOSTED: Omit<HostedLevels, "session"> = {
  texts: null,
  parsed: null,
  unreadable: false,
};

const NO_CODES: DocumentCodes = {
  book: [],
  hosted: { session: 0, ...NO_HOSTED },
};

/** The book as a map, one per array (the state is immutable, so a book
 *  array is built into a map once however often it is read). */
const bookMaps = new WeakMap<readonly TourCode[], CodeBook>();
function bookOf(codes: DocumentCodes): CodeBook {
  let book = bookMaps.get(codes.book);
  if (book === undefined) {
    book = new Map(codes.book.map((c) => [c.levelId, c]));
    bookMaps.set(codes.book, book);
  }
  return book;
}

const hostedMaps = new WeakMap<
  readonly LevelText[],
  ReadonlyMap<string, string>
>();

/** The open tour's level texts by id as they arrived; null before they
 *  arrived and when their read failed. The same map until they change. */
export function hostedLevelTexts(
  state: TourDocumentState,
): ReadonlyMap<string, string> | null {
  const texts = state.codes.hosted.texts;
  if (texts === null) return null;
  let map = hostedMaps.get(texts);
  if (map === undefined) {
    map = new Map(texts.map((l) => [l.id, l.json]));
    hostedMaps.set(texts, map);
  }
  return map;
}

const parsedMaps = new WeakMap<
  readonly ParsedLevel[],
  ReadonlyMap<string, QrLevel>
>();

/** The open tour's parsed levels by id, in the zip's order; null before
 *  they arrived. The same map until they change. */
export function hostedLevels(
  state: TourDocumentState,
): ReadonlyMap<string, QrLevel> | null {
  const parsed = state.codes.hosted.parsed;
  if (parsed === null) return null;
  let map = parsedMaps.get(parsed);
  if (map === undefined) {
    map = new Map(parsed.map((l) => [l.id, l.level]));
    parsedMaps.set(parsed, map);
  }
  return map;
}

/** The open tour's levels could not be read: they never come. */
export function hostedLevelsUnreadable(state: TourDocumentState): boolean {
  return state.codes.hosted.unreadable;
}

/** Every code this page took, in the order it took them. */
export function documentCodes(state: TourDocumentState): readonly TourCode[] {
  return state.codes.book;
}

/** The book's saved level text for `levelId` (what the next Finish
 *  writes); null when the book does not hold the code. */
export function codeSavedText(
  state: TourDocumentState,
  levelId: string,
): string | null {
  return bookOf(state.codes).get(levelId)?.saved ?? null;
}

/** The code's saved text when this page changed it live (`liveText`),
 *  judged against the hosted texts as they stand; null otherwise. */
export function codeLiveText(
  state: TourDocumentState,
  levelId: string,
): string | null {
  return liveText(
    bookOf(state.codes),
    levelId,
    hostedLevelTexts(state) ?? undefined,
  );
}

/** The book with the hosted texts filled in (the Finish's baseline). */
function withHostedTexts(state: TourDocumentState): CodeBook {
  return withHosted(bookOf(state.codes), hostedLevelTexts(state) ?? new Map());
}

/** The codes a Finish writes now: every code whose saved text differs from
 *  what the zip it rebuilds from holds (the last Finish's text, else the
 *  hosted one), in the order they were taken. */
export function levelsToWrite(state: TourDocumentState): LevelText[] {
  return codesToWrite(withHostedTexts(state));
}

/** The codes the draft keeps: every code whose saved text the HOSTED zip
 *  does not hold yet, a Finish's among them. */
export function levelsNotHosted(state: TourDocumentState): LevelText[] {
  return codesNotHosted(withHostedTexts(state));
}

/** What the newest file holds for each code (the last Finish's text, else
 *  the hosted one), by id. */
export function levelsInFile(
  state: TourDocumentState,
): ReadonlyMap<string, string> {
  return codesInFile(withHostedTexts(state));
}

/** `before` with the codes' book changed to `book`, the code in hand's
 *  text winning for its own code (`withHand`). */
function withBook(
  before: TourDocumentState,
  book: CodeBook,
  hand: LevelText | null,
): TourDocumentState {
  return {
    ...before,
    codes: { ...before.codes, book: [...withHand(book, hand).values()] },
  };
}

/** `before` with the hosted levels of `session` changed by `change`,
 *  unless they are an older open's: a newer open starts from none, the
 *  same open keeps what `change` does not name. */
function withHostedLevels(
  before: TourDocumentState,
  session: number,
  change: Partial<Omit<HostedLevels, "session">>,
): TourDocumentState {
  const was = before.codes.hosted;
  if (session < was.session) return before;
  const base = session === was.session ? was : { ...NO_HOSTED, session };
  return {
    ...before,
    codes: { ...before.codes, hosted: { ...base, ...change, session } },
  };
}

export const initialTourDocumentState: TourDocumentState = {
  generation: 0,
  opened: null,
  written: null,
  writtenBefore: [],
  stations: [],
  placed: [],
  deleted: [],
  needsNoGps: false,
  details: {},
  detailsRecorded: false,
  stationsRecorded: false,
  framesRecorded: false,
  deletedStations: [],
  handMade: [],
  past: [],
  future: [],
  revision: 0,
  position: 0,
  save: IDLE,
  newStationArmed: false,
  timings: {},
  timingsWritten: {},
  addedAssets: [],
  assetSwaps: {},
  swapsWritten: {},
  codes: NO_CODES,
  characters: [],
  charactersRecorded: false,
};

// --- the pure rules ---------------------------------------------------------

/** A manifest's stations without their free blocks (`StationFrame`): each
 *  keeps its stories and its plain folders, a folder with its pose, its
 *  title and its own folders but none of its blocks (`frameChildren`). */
export function framesOf(manifest: TourManifest): StationFrame[] {
  return manifest.stations.map((station) => ({
    ...station,
    children: frameChildren(station),
  }));
}

/** The frames of the stations a reload would not find in its file: those the
 *  page created (the station rule, "New station here"), and one a save dropped
 *  that an undo brought back. The document's frames that one of
 *  `filesToOpen` lacks. What a draft keeps whole, so a reload
 *  brings a pin's station back with it. */
export function createdStationFrames(state: TourDocumentState): StationFrame[] {
  const files = filesToOpen(state).map(
    (m) => new Set(m.stations.map((s) => s.id)),
  );
  return state.stations.filter((f) => files.some((ids) => !ids.has(f.id)));
}

/** Every station the next write carries, whole and in its order, as the
 *  document holds it (a card image whose picture is gone included: it
 *  comes back with the picture): what a draft's record is cut from once
 *  the stations were edited beyond a pose (`recordedFrames`,
 *  `recordedOrder`). */
export function documentFrames(state: TourDocumentState): StationFrame[] {
  const base = manifestNow(state);
  if (base === null) return [];
  const carried = new Set(base.stations.map((s) => s.id));
  return allFrames(state).filter((f) => carried.has(f.id));
}

/** The ids of every entry in a story of the document's stations. */
export function storyItemIds(
  state: Pick<TourDocumentState, "stations">,
): Set<string> {
  return new Set(
    state.stations.flatMap((frame) =>
      tourStories(frame).flatMap((story) => story.children.map((c) => c.id)),
    ),
  );
}

/** Whether two frames are alike in every field but their pose, whatever
 *  order a writer built their keys in (`sameJson`): no edit beyond a move
 *  tells them apart. */
export function sameBeyondPose(a: StationFrame, b: StationFrame): boolean {
  return sameJson({ ...a, geo: null }, { ...b, geo: null });
}

/** The tours a draft may be read against on a reload: the one opened here (a
 *  download leaves it on disk), and every one written since, the last at the
 *  end. */
export function filesToOpen(state: TourDocumentState): TourManifest[] {
  return [state.opened, ...state.writtenBefore, state.written].filter(
    (m) => m !== null,
  );
}

/**
 * The frames a draft records once the stations were edited beyond a pose
 * (`framesRecorded`): those of `documentFrames` that one of `filesToOpen`
 * lacks (added or copied here), or carries otherwise beyond its pose (edited
 * here). A frame alike in all is no edit of this page's, so a restore over a
 * file changed elsewhere keeps that file's version of it - and a pose is the poses' record's to bring back (`stationsRecorded`).
 */
export function recordedFrames(state: TourDocumentState): StationFrame[] {
  const files = filesToOpen(state).map(
    (m) => new Map(framesOf(m).map((f) => [f.id, f])),
  );
  return documentFrames(state).filter((frame) =>
    files.some((file) => {
      const there = file.get(frame.id);
      return there === undefined || !sameBeyondPose(frame, there);
    }),
  );
}

/**
 * The stations' order a draft records with the frames: every id of
 * `documentFrames` in its order, when a restore without it would order them
 * otherwise over one of `filesToOpen` - that tour's stations in their order,
 * then the ones it lacks in the document's - and undefined when it would not
 * (a delete or an edit alone orders nothing).
 */
export function recordedOrder(state: TourDocumentState): string[] | undefined {
  const ids = documentFrames(state).map((f) => f.id);
  const kept = new Set(ids);
  const needed = filesToOpen(state).some((file) => {
    const fileIds = file.stations.map((s) => s.id);
    const inFile = new Set(fileIds);
    const unordered = [
      ...fileIds.filter((id) => kept.has(id)),
      ...ids.filter((id) => !inFile.has(id)),
    ];
    return unordered.some((id, i) => id !== ids[i]);
  });
  return needed ? ids : undefined;
}

/**
 * The stations of any of `filesToOpen` that the next write no longer
 * carries: deleted here, or dropped - except one a write dropped
 * as an emptied automatic station (bare, no `keepsItself`, holding items
 * in every file that carries it, and no station's delete pending for it):
 * it follows its items, as it does while the document holds their deletes
 * unwritten, so it is no station deleted.
 */
export function stationsGoneSinceOpen(state: TourDocumentState): string[] {
  const carried = new Set(
    (manifestNow(state)?.stations ?? []).map((s) => s.id),
  );
  const listed = new Set<string>();
  for (const file of filesToOpen(state)) {
    // Read once a station is missing: every edit asks, and mostly none is.
    let imageAssets: ReadonlySet<string> | undefined;
    for (const station of file.stations) {
      if (carried.has(station.id)) continue;
      if (
        state.deletedStations.includes(station.id) ||
        tourFreeBlocks(station).length === 0 ||
        keepsItself(station, (imageAssets ??= imageAssetIds(file)))
      ) {
        listed.add(station.id);
      }
    }
  }
  return [...listed];
}

/**
 * `written` with the document's station frames: each frame carries the
 * written items of its station (none for a station the file lacks); a
 * frame the file lacks is kept only while an edit names it (a station a
 * placement started, or an undo brought back an object whose emptied
 * station a save dropped - it comes back where it stood), it carries the
 * creator's own work (`keepsItself`: a station added or duplicated here),
 * or it is one of `keptBare` (`bareEmptyStations` of the tour as opened:
 * a station with nothing of its own and no items, whose delete a save
 * wrote, comes back with an undo of that delete; or one added by hand,
 * `handMade`). A written station no frame names follows unless a
 * station's delete removed it (`deletedStations`): a bare one always (an
 * automatic one a save added after the step went back, or one its items
 * left: its items keep their home, and a write prunes it once they are
 * gone), one that keeps itself (or was added by hand) only while an
 * object of the document still stands in it - so one added, saved and
 * undone is gone rather than kept by its own title. A card keeps a
 * station when it names one of `keptBare.images` (`freeImageAssets`, as
 * `withoutEmptied` reads them), else the written tour's free images.
 */
function withFrames(
  written: TourManifest,
  frames: readonly StationFrame[],
  placed: readonly EditEntry[],
  deleted: readonly string[] = [],
  deletedStations: readonly string[] = [],
  keptBare: KeptStations = NONE_KEPT,
): TourManifest {
  const byId = new Map(written.stations.map((s) => [s.id, s]));
  const named = new Set(placed.map((p) => p.object.station));
  const listed = new Set([...frames.map((f) => f.id), ...deletedStations]);
  const gone = new Set(deleted);
  const movedTo = new Map(placed.map((p) => [p.object.id, p.object.station]));
  /** An object of the document stands in `station`: an entry names it, or
   *  one of its written items is neither deleted nor put elsewhere. */
  const inUse = (station: TourStation): boolean =>
    named.has(station.id) ||
    tourFreeBlocks(station).some(
      (block) =>
        !gone.has(block.id) &&
        (movedTo.get(block.id) ?? station.id) === station.id,
    );
  const imageAssets = keptBare.images ?? imageAssetIds(written);
  return {
    ...written,
    stations: [
      ...frames.flatMap((frame) => {
        const own = byId.get(frame.id);
        if (
          own === undefined &&
          !named.has(frame.id) &&
          !keepsItself(frame, imageAssets) &&
          !keptBare.bare.has(frame.id) &&
          !keptBare.handMade.has(frame.id)
        ) {
          return [];
        }
        // The frame's stories and folders, the written free blocks in the
        // folders that held them (following a folder the frame moved), the
        // rest after them: the order every write puts a station's
        // children in (`withTourContent`).
        return [
          {
            ...frame,
            children:
              own === undefined
                ? frame.children
                : withWrittenBlocks(frame, own),
          },
        ];
      }),
      ...written.stations.filter(
        (s) =>
          !listed.has(s.id) &&
          (inUse(s) ||
            !(keepsItself(s, imageAssets) || keptBare.handMade.has(s.id))),
      ),
    ],
  };
}

/** The stations of `manifest` with nothing of their own and no items:
 *  nothing else keeps one in the frames once a write left it out. */
function bareEmptyStations(manifest: TourManifest | null): Set<string> {
  if (manifest === null) return new Set();
  const imageAssets = imageAssetIds(manifest);
  return new Set(
    manifest.stations
      .filter(
        (s) => tourFreeBlocks(s).length === 0 && !keepsItself(s, imageAssets),
      )
      .map((s) => s.id),
  );
}

/** The stations `withFrames` keeps though nothing names them: the bare
 *  empty ones of the tour as opened (`bareEmptyStations`), and those added
 *  by hand here (`handMade`), which keep themselves as a title would; and
 *  `images`, the images a card keeps its station by (`freeImageAssets`:
 *  files brought in too), else the written tour's. */
interface KeptStations {
  readonly bare: ReadonlySet<string>;
  readonly handMade: ReadonlySet<string>;
  readonly images?: ReadonlySet<string>;
}

const NONE_KEPT: KeptStations = { bare: new Set(), handMade: new Set() };

function keptStationsOf(state: TourDocumentState): KeptStations {
  return {
    bare: bareEmptyStations(state.opened),
    handMade: new Set(state.handMade),
    images: new Set(freeImageAssets(state).map((a) => a.id)),
  };
}

/** `manifest` with the "needs no GPS" flag set, or without the field:
 *  false is never written (`tour-manifest.ts`). */
function withNeedsNoGps(manifest: TourManifest, on: boolean): TourManifest {
  if (on) return { ...manifest, needsNoGps: true };
  const off = { ...manifest };
  delete off.needsNoGps;
  return off;
}

/** The written tour with the document's frames: the frame of reference the
 *  objects stand in now. */
function framed(state: TourDocumentState): TourManifest | null {
  return state.written === null
    ? null
    : withFrames(
        state.written,
        state.stations,
        state.placed,
        state.deleted,
        state.deletedStations,
        keptStationsOf(state),
      );
}

/** The tour's objects now, each with this page's entry for it. `hosted`
 *  is whether the written FILE holds the object, not the framed tour: one
 *  moved out of a station that was then deleted is still in the file (in
 *  the station's written items), so its delete needs a tombstone - the
 *  draft and the rebuild know a delete by its tombstone alone. A picture
 *  made from a file carries its file's record as the tour holds it NOW
 *  (`withCurrentImage`). The same state answers with the same array
 *  (`objectLists`). */
export function documentObjects(
  state: TourDocumentState,
): readonly AuthoringObject[] {
  let objects = objectLists.get(state);
  if (objects === undefined) {
    objects = computeObjects(state);
    objectLists.set(state, objects);
  }
  return objects;
}

/** Each state's objects, computed once: a state never changes, and in AR
 *  they are asked for several times in every frame. */
const objectLists = new WeakMap<
  TourDocumentState,
  readonly AuthoringObject[]
>();

function computeObjects(state: TourDocumentState): AuthoringObject[] {
  const base = framed(state);
  if (base === null || state.written === null) return [];
  const inFile = new Set(tourObjects(state.written).map((o) => o.id));
  const records = new Map(
    [...state.written.assets, ...state.addedAssets].map((a) => [a.id, a]),
  );
  return authoringObjects(tourObjects(base), state.placed, state.deleted).map(
    (o) => {
      const object = withCurrentImage(o.object, records);
      const found = object === o.object ? o : { ...o, object };
      return found.hosted || !inFile.has(found.object.id)
        ? found
        : { ...found, hosted: true };
    },
  );
}

/** `object` with, for a picture made from a file (no captured photo), the
 *  record `records` holds for its image: the inline copy an edit took
 *  goes stale once the shelf swaps the file for a smaller one
 *  (`assetOptimized` replaces the record, not the copies). */
function withCurrentImage(
  object: TourObject,
  records: ReadonlyMap<string, TourAsset>,
): TourObject {
  // A captured photo (`isCapturedPhoto`: its image is its own id) holds
  // its picture under its id, never a record of the tour.
  if (object.kind !== "picture" || object.image === object.id) return object;
  const record = records.get(object.image);
  return record === undefined || sameJson(record, object.imageAsset)
    ? object
    : { ...object, imageAsset: record };
}

/** The details as shown and written: a cover whose image is gone (a
 *  deleted photo) is none, and comes back with an undo of the delete. */
export function effectiveDetails(state: TourDocumentState): TourDetailFields {
  const { details } = state;
  if (details.cover === undefined) return details;
  if (coverImageIds(state).has(details.cover)) return details;
  const { cover: _gone, ...rest } = details;
  return rest;
}

/** The images the tour may show as its cover: its photos as they stand
 *  with the edits, and its image assets that are no captured photo's own
 *  (`imageAssetIds`). A deleted photo's own asset is still listed in the
 *  file written last, and must not keep it a cover. A picture brought in
 *  here (`addedAssets`) may be one as well: the shelf keeps it while
 *  nothing else uses it, and its "Replace everywhere" of a cover-only
 *  file puts one there. */
export function coverImageIds(state: TourDocumentState): Set<string> {
  return tourImageIds({
    objects: documentObjects(state).map((o) => o.object),
    assets: freeImageAssets(state),
  });
}

/** The image assets a cover or a station's card may show besides the
 *  pictures: the written tour's that are no captured photo's own
 *  (`imageAssetIds`), and the pictures brought in here (`addedAssets`)
 *  that are none either. One list for both, so a file "Replace
 *  everywhere" puts on a cover or a card is kept on either. */
export function freeImageAssets(state: TourDocumentState): TourAsset[] {
  const written = state.written;
  const free = written === null ? new Set<string>() : imageAssetIds(written);
  const owned = written === null ? new Set<string>() : ownedAssetIds(written);
  return [
    ...(written?.assets ?? []).filter((a) => free.has(a.id)),
    ...state.addedAssets.filter((a) => a.kind === "image" && !owned.has(a.id)),
  ];
}

/** What a details form would change, by the format's rules
 *  (`checkDetailsForm`, as both pages check it): the details to dispatch
 *  (`detailsChanged`), nothing, or why not in plain words. */
export function detailsChange(
  state: TourDocumentState,
  form: DetailsForm,
):
  | { readonly kind: "changed"; readonly details: TourDetailFields }
  | { readonly kind: "unchanged" }
  | { readonly kind: "refused"; readonly reason: string } {
  const was = effectiveDetails(state);
  const checked = checkDetailsForm(form, coverImageIds(state), was);
  if (!checked.ok) return { kind: "refused", reason: checked.reason };
  if (DETAIL_FIELDS.every((f) => checked.details[f] === was[f])) {
    return { kind: "unchanged" };
  }
  return { kind: "changed", details: checked.details };
}

/** What a pin's new text would change, by the rule both pages share
 *  (`pinTextEdit`: trimmed, never empty): the object to dispatch
 *  (`edited`), nothing (the same text, or not a pin), why not in plain
 *  words, or `missing` for an id the tour does not carry. */
export function pinTextChange(
  state: TourDocumentState,
  id: string,
  text: string,
):
  | { readonly kind: "edited"; readonly after: TourObject }
  | { readonly kind: "unchanged" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "missing" } {
  const found = documentObjects(state).find((o) => o.object.id === id);
  if (found === undefined) return { kind: "missing" };
  return pinTextEdit(found.object, text);
}

/** The changes of the tour's own fields not written yet - its station
 *  frames, its setting, its details: `changeCount` less the objects'. */
export function tourFieldChanges(state: TourDocumentState): number {
  return (
    changeCount(state) -
    unsavedEntries(state).length -
    state.deleted.length -
    timingChanges(state)
  );
}

/** The read-along texts set here that the written file does not hold,
 *  each counted once for its long text - and not at all while that text
 *  is itself pending (its narration changed with it). */
export function timingChanges(state: TourDocumentState): number {
  const entries = Object.entries(state.timings);
  if (entries.length === 0) return 0;
  const unsaved = new Set(unsavedEntries(state).map((p) => p.object.id));
  const named = new Map<string, string>();
  for (const { object } of documentObjects(state)) {
    if (object.kind === "longText" && object.narration?.timing !== undefined) {
      named.set(object.narration.timing, object.id);
    }
  }
  return entries.filter(([entry, text]) => {
    const id = named.get(entry);
    return (
      text !== null &&
      id !== undefined &&
      !unsaved.has(id) &&
      text !== state.timingsWritten[entry]
    );
  }).length;
}

/** The manifest the next write starts from: the written tour with the
 *  frames, the setting and the details (`rebuildFinishedTour`'s
 *  `manifest`); null before any open. */
export function manifestNow(state: TourDocumentState): TourManifest | null {
  const base = framed(state);
  if (base === null) return null;
  return withCharacters(
    withDetails(
      withNeedsNoGps(
        withAdded(withEffectiveImages(state, base), state.addedAssets),
        state.needsNoGps,
      ),
      effectiveDetails(state),
    ),
    state.characters,
  );
}

/** `manifest` with the files brought in here: those it does not list
 *  yet are appended, and one it lists under another record (a smaller
 *  file under the same id, `assetOptimized`) replaces that record. A
 *  write drops each one nothing names (`withReferencedAssets`). */
function withAdded(
  manifest: TourManifest,
  assets: readonly TourAsset[],
): TourManifest {
  if (assets.length === 0) return manifest;
  const byId = new Map(assets.map((a) => [a.id, a]));
  let replaced = false;
  const kept = manifest.assets.map((a) => {
    const now = byId.get(a.id);
    if (now === undefined) return a;
    byId.delete(a.id);
    if (sameJson(now, a)) return a;
    replaced = true;
    return now;
  });
  const added = [...byId.values()];
  return added.length === 0 && !replaced
    ? manifest
    : { ...manifest, assets: [...kept, ...added] };
}

/** The images each station's card may show now, by station id: the image
 *  of a picture of that station as the document holds it, or a free image
 *  asset (`freeImageAssets`, as the cover may). The tour's objects are
 *  read once, however many stations are asked. */
function stationImages(
  state: TourDocumentState,
): (stationId: string) => ReadonlySet<string> {
  const assets = new Set(freeImageAssets(state).map((a) => a.id));
  const byStation = new Map<string, Set<string>>();
  for (const { object } of documentObjects(state)) {
    if (object.kind !== "picture" || object.station === undefined) continue;
    const ids = byStation.get(object.station) ?? new Set(assets);
    ids.add(object.image);
    byStation.set(object.station, ids);
  }
  return (stationId) => byStation.get(stationId) ?? assets;
}

/** `manifest` with each station's card image as shown and written: one
 *  whose picture is gone (a deleted or moved photo) is none, and comes
 *  back with an undo, as the cover does (`effectiveDetails`). Without it
 *  the written tour the document holds kept an image the file left out. */
function withEffectiveImages(
  state: TourDocumentState,
  manifest: TourManifest,
): TourManifest {
  if (!manifest.stations.some((s) => s.image !== undefined)) return manifest;
  const imagesOf = stationImages(state);
  return {
    ...manifest,
    stations: manifest.stations.map((station) =>
      station.image === undefined || imagesOf(station.id).has(station.image)
        ? station
        : withoutField(station, "image"),
    ),
  };
}

/** `value` without its optional field `key`. */
function withoutField<T extends object, K extends keyof T>(
  value: T,
  key: K,
): T {
  const copy = { ...value };
  delete copy[key];
  return copy;
}

/**
 * The assets the undo and redo steps' views name - their stations' steps
 * and card images, their objects and their covers: a write keeps them
 * (`keepAssets`), so a step back across a save finds them. Without it a
 * cover image no step uses was dropped (with its file) by the save after a
 * cover change, and the undo of that change had no image to show. Kept
 * until the history no longer names them (a new edit drops the redo steps,
 * the bound the oldest).
 */
export function historyAssetIds(state: TourDocumentState): Set<string> {
  const ids = new Set<string>();
  for (const { view } of [...state.past, ...state.future]) {
    for (const frame of view.stations) {
      for (const id of stepAssetIds(frame)) ids.add(id);
      if (frame.image !== undefined) ids.add(frame.image);
    }
    for (const object of view.objects) {
      for (const id of objectAssetIds(object)) ids.add(id);
    }
    if (view.details.cover !== undefined) ids.add(view.details.cover);
    for (const id of characterImageIds(view.characters ?? [])) ids.add(id);
  }
  return ids;
}

/**
 * The assets the undo and redo steps' STORY BLOCKS name (`stepAssetIds`),
 * a part of `historyAssetIds`: a write keeps them even where they are a
 * captured photo's own (`keepStoryAssets` of `finishedManifest`), as a
 * photo moved into a story that was then deleted comes back with an undo
 * inside that story, needing its file. A cover or card image naming a
 * deleted photo does not keep its image (it goes with the photo).
 */
export function historyStoryAssetIds(state: TourDocumentState): Set<string> {
  const ids = new Set<string>();
  for (const { view } of [...state.past, ...state.future]) {
    for (const frame of view.stations) {
      for (const id of stepAssetIds(frame)) ids.add(id);
    }
  }
  return ids;
}

/**
 * The read-along entries (`timing/<blockId>.json`, relative to the
 * tour's folder) the undo and redo steps' long texts name, story or free:
 * a write keeps them (`keepEntries`), as `historyAssetIds` keeps assets,
 * so an undo of a narration's removal across a save finds its timing.
 */
export function historyTimingEntries(state: TourDocumentState): Set<string> {
  const names = new Set<string>();
  const add = (block: TourBlock | TourObject): void => {
    if (block.kind === "longText" && block.narration?.timing !== undefined) {
      names.add(block.narration.timing);
    }
  };
  for (const { view } of [...state.past, ...state.future]) {
    for (const frame of view.stations) {
      tourStationStoryBlocks(frame).forEach(add);
    }
    view.objects.forEach(add);
  }
  return names;
}

/** Each state's manifest to write, computed once: a state never changes
 *  (the reducer makes a new one for every change), and a drag in the
 *  tree asks for it on every hover. Callers read it, never change it. */
const writtenManifests = new WeakMap<TourDocumentState, TourManifest | null>();

/** The manifest a write carries now (the Finish's rule,
 *  `finishedManifest`): what a save would write, without the zip - the
 *  same manifest (the r875 milestone review #7). The stations are the
 *  document's as they are: a write assigns nothing. The same state
 *  answers with the same object (`writtenManifests`). */
export function manifestToWrite(state: TourDocumentState): TourManifest | null {
  if (writtenManifests.has(state)) return writtenManifests.get(state) ?? null;
  const manifest = computeManifestToWrite(state);
  writtenManifests.set(state, manifest);
  return manifest;
}

function computeManifestToWrite(state: TourDocumentState): TourManifest | null {
  const base = manifestNow(state);
  if (base === null) return null;
  return finishedManifest({
    manifest: base,
    placed: state.placed,
    deleted: state.deleted,
    keepAssets: historyAssetIds(state),
    keepStoryAssets: historyStoryAssetIds(state),
  });
}

/** The entries whose content the written file does not carry yet, read
 *  through the document's frames (`contentAt`): a note the file holds at
 *  its spot under a frame that moved since is pending. */
export function unsavedEntries(state: TourDocumentState): EditEntry[] {
  if (state.written === null) return [];
  // The frames the entries name, kept even where the file lacks them: an
  // object put into a station the file lacks, at the very spot it had,
  // is no content the file holds.
  const hosted = hostedObjects(
    withFrames(
      state.written,
      state.stations,
      state.placed,
      state.deleted,
      state.deletedStations,
      keptStationsOf(state),
    ),
  );
  return state.placed.filter((p) => !hosted.holds(p.object));
}

// --- the rules the reducers keep -----------------------------------------
// A dispatch that breaks one changes nothing; a page says why in its own
// words by asking the same guard first.

/** Whether `geo` fits the frame of the station `stationId` names, as the
 *  format bounds it (`TOUR_ITEM_MAX_OFFSET_M` per axis); false for a
 *  station the document does not carry - no object may name one (every
 *  object belongs to one of the document's stations). Module-private: a
 *  page asks `objectFits` or `canPlace`. */
function fitsStation(
  geo: TourObject["geo"],
  stationId: string,
  stations: readonly StationFrame[],
): boolean {
  const station = stations.find((s) => s.id === stationId);
  if (station === undefined) return false;
  return localPoseOf(geo, station.geo).position.every(
    (v) => Math.abs(v) <= TOUR_ITEM_MAX_OFFSET_M,
  );
}

/** Whether `object` fits its station's frame - its own, or, without one,
 *  the station the document's object of that id stands in. An object no
 *  station holds yet (a new one naming none) fits: the station rule seats
 *  it (`placed`). One naming a station the document lacks does not. In
 *  a folder of its station its pose is stored relative to that folder,
 *  so it must fit the same bound there too. */
export function objectFits(
  state: TourDocumentState,
  object: TourObject,
): boolean {
  const home =
    object.station ??
    documentObjects(state).find((o) => o.object.id === object.id)?.object
      .station;
  if (home === undefined) return true;
  if (!fitsStation(object.geo, home, state.stations)) return false;
  const frame = frameOf(state, home);
  const chain =
    frame === undefined ? [] : folderChainOf(object, folderChains(frame));
  if (frame === undefined || chain.length === 0) return true;
  return withinFolderBound(
    decomposeTourFolderPath(chain, localPoseOf(object.geo, frame.geo)).position,
  );
}

/** What a placement hands the station rule, or a move its explicit way
 *  out ("Move to a new station"): the id a station the
 *  rule starts gets - minted outside the reducer (by the caller, or the
 *  action's `prepare`), so the reducer stays pure - and, for "New station
 *  here", that the object starts its own station even within another's
 *  radius. */
interface Seating {
  readonly newStationId: string;
  readonly newStation?: boolean;
  /** With `newStation`, on a move: the new station right after the one
   *  the object leaves (in its place when that one goes), not at the
   *  tour's end. */
  readonly afterHome?: boolean;
}

/** `frames` with `back` (one frame) where it stood in `file`: before the
 *  first of them the file lists after it, or that the file does not list
 *  (a station made since, which a reload puts after the file's own), else
 *  after them all. */
function atFilePlace(
  frames: readonly StationFrame[],
  back: readonly StationFrame[],
  file: readonly { readonly id: string }[],
): StationFrame[] {
  const ids = file.map((s) => s.id);
  const at = ids.indexOf(back[0]?.id ?? "");
  const later = new Set(at < 0 ? [] : ids.slice(at + 1));
  const i =
    at < 0
      ? -1
      : frames.findIndex((f) => later.has(f.id) || !ids.includes(f.id));
  return i < 0
    ? [...frames, ...back]
    : [...frames.slice(0, i), ...back, ...frames.slice(i)];
}

/**
 * The station rule (everything belongs to a station): `object`
 * (naming no station) joins the nearest station of the document whose OWN
 * found radius holds it (`stationHolding`: inclusive, a tie to the earlier
 * station) and whose frame can carry it (`fitsStation`: a found radius
 * has no upper bound, the format's reach does), or starts a new automatic one anchored where it stands
 * (`automaticStationFrame`, 25 m / 50 m) under `seating.newStationId`;
 * "New station here" starts one in any case. The stations read are
 * `manifestNow`'s - the tour as the next write starts from it. Null when
 * the id is taken (two stations under one id would merge their items) or
 * no tour is open.
 */
function seatByRule(
  state: TourDocumentState,
  object: TourObject,
  seating: Seating,
): { object: TourObject; stations: readonly StationFrame[] } | null {
  const base = manifestNow(state);
  if (base === null) return null;
  if (seating.newStation !== true) {
    const frames = framesOf(base);
    const holder = stationHolding(
      base.stations.filter((s) => fitsStation(object.geo, s.id, frames)),
      object.geo,
    );
    if (holder !== null) {
      // A station the file carries that the document dropped since (it
      // emptied after it was written) comes back with the object: every
      // object names one of the document's frames. It comes back where it
      // stood in the file, as a reload from the draft puts it.
      const written = base.stations.find((s) => s.id === holder);
      const known = state.stations.some((f) => f.id === holder);
      return {
        object: { ...object, station: holder },
        stations:
          known || written === undefined
            ? state.stations
            : atFilePlace(
                state.stations,
                framesOf({ ...base, stations: [written] }),
                state.written?.stations ?? [],
              ),
      };
    }
  }
  const id = seating.newStationId;
  if (base.stations.some((s) => s.id === id)) return null;
  return {
    object: { ...object, station: id },
    stations: [...state.stations, automaticStationFrame(id, object.geo)],
  };
}

/**
 * `state`'s frames without those of `candidates` that are now EMPTY
 * AUTOMATIC stations: no object of the document names them, and nothing
 * else keeps them - nothing of their own (a title, story steps, a
 * description, a card image naming an image asset: `keepsItself`), and
 * not added by hand (`handMade`). Such a station existed only for its
 * elements; left behind, a visitor's guide would still lead to it. The
 * same array when nothing goes.
 */
function withoutEmptied(
  state: TourDocumentState,
  candidates: Iterable<string | undefined>,
): readonly StationFrame[] {
  const ids = new Set([...candidates].filter((id) => id !== undefined));
  if (ids.size === 0) return state.stations;
  const named = new Set(documentObjects(state).map((o) => o.object.station));
  const imageAssets = new Set(freeImageAssets(state).map((a) => a.id));
  const handMade = new Set(state.handMade);
  const gone = (frame: StationFrame): boolean =>
    ids.has(frame.id) &&
    !named.has(frame.id) &&
    !keepsItself(frame, imageAssets) &&
    !handMade.has(frame.id);
  return state.stations.some(gone)
    ? state.stations.filter((f) => !gone(f))
    : state.stations;
}

/** Why `object` may not be placed, or null when it may: an id the tour
 *  deleted (its tombstone would hide the placement, and leave a station
 *  started for it empty), an id the tour carries, or a spot its station
 *  cannot carry. */
export function placeRefusal(
  state: TourDocumentState,
  object: TourObject,
): "deleted" | "exists" | "too-far" | null {
  if (state.deleted.includes(object.id)) return "deleted";
  if (documentObjects(state).some((o) => o.object.id === object.id)) {
    return "exists";
  }
  return objectFits(state, object) ? null : "too-far";
}

/** Whether `object` may be placed (`placeRefusal` names none). */
export function canPlace(
  state: TourDocumentState,
  object: TourObject,
): boolean {
  return placeRefusal(state, object) === null;
}

/** Whether an undo or a redo may run: not while a rebuild is queued or
 *  runs - the step is measured against the file it writes. */
export function canStep(state: TourDocumentState): boolean {
  return state.save.rebuilds === 0;
}

/** The same frame: every field but the items alike, whatever order a
 *  writer built their keys in (`sameJson`). */
function sameFrame(a: StationFrame, b: StationFrame | undefined): boolean {
  return b !== undefined && sameJson(a, b);
}

/** Changes not yet written, counted as a page shows them: each object
 *  edited, placed or deleted, each station frame changed (moved, renamed,
 *  ...), each station added that no object's placement accounts for, each
 *  empty station deleted (one holding items is counted by their deletes),
 *  one for a new order of the stations, the setting, and each detail
 *  field; an item moved between a story and the free items counts once,
 *  as its station's frame. The frames are compared as the next write
 *  carries them (`manifestNow`). */
export function changeCount(state: TourDocumentState): number {
  const written = state.written;
  const base = manifestNow(state);
  if (written === null || base === null) return 0;
  const writtenFrames = new Map(framesOf(written).map((f) => [f.id, f]));
  const nowFrames = framesOf(base);
  const nowIds = new Set(nowFrames.map((f) => f.id));
  const named = new Set(documentObjects(state).map((o) => o.object.station));
  const reframed = nowFrames.filter(
    (f) => writtenFrames.has(f.id) && !sameFrame(f, writtenFrames.get(f.id)),
  );
  const changed = reframed.length;
  // An item moved between a story and the free items (`childMoved`) is
  // one change: its station's frame, counted above - not its object
  // record, or its tombstone, as well. Such an item is a story entry of
  // that frame on one side of the move.
  const moved = new Set(
    reframed.flatMap((f) => {
      const was = writtenFrames.get(f.id);
      return [
        ...tourStationChildIds(f),
        ...(was === undefined ? [] : tourStationChildIds(was)),
      ];
    }),
  );
  const added = nowFrames.filter(
    (f) => !writtenFrames.has(f.id) && !named.has(f.id),
  ).length;
  const removed = written.stations.filter(
    (s) => !nowIds.has(s.id) && tourFreeBlocks(s).length === 0,
  ).length;
  const now = effectiveDetails(state);
  const details = DETAIL_FIELDS.filter((f) => now[f] !== written[f]).length;
  return (
    unsavedEntries(state).filter((e) => !moved.has(e.object.id)).length +
    state.deleted.filter((id) => !moved.has(id)).length +
    changed +
    added +
    removed +
    // The document's own frames only: a written station no frame names
    // follows at the end (`withFrames`), which is no new order.
    (sameOrder(state.stations, written.stations) ? 0 : 1) +
    (state.needsNoGps !== (written.needsNoGps === true) ? 1 : 0) +
    details +
    timingChanges(state) +
    characterChanges(written.characters ?? [], state.characters)
  );
}

/** How many changes of the stations beyond their poses lead from `before`
 *  to `after`, counted as `changeCount` counts them: each frame both carry
 *  that differs in more than its pose, each station `after` adds that no
 *  object accounts for, each one it drops that held no object, and one
 *  for a new order. What a restore says it brought back. */
export function stationEditsBetween(
  before: TourDocumentState,
  after: TourDocumentState,
): number {
  const was = new Map(documentFrames(before).map((f) => [f.id, f]));
  const now = documentFrames(after);
  const nowIds = new Set(now.map((f) => f.id));
  const namedAfter = new Set(
    documentObjects(after).map((o) => o.object.station),
  );
  const namedBefore = new Set(
    documentObjects(before).map((o) => o.object.station),
  );
  const reworked = now.filter((f) => {
    const other = was.get(f.id);
    return other !== undefined && !sameBeyondPose(f, other);
  }).length;
  const added = now.filter(
    (f) => !was.has(f.id) && !namedAfter.has(f.id),
  ).length;
  const removed = [...was.keys()].filter(
    (id) => !nowIds.has(id) && !namedBefore.has(id),
  ).length;
  // The order of the document's own frames, as `changeCount` reads it: a
  // written station no frame names follows at the end, which is no new
  // order.
  const reordered = !sameOrder(after.stations, before.stations);
  return reworked + added + removed + (reordered ? 1 : 0);
}

/** Whether the stations both lists carry stand in the same order. */
function sameOrder(
  a: readonly { readonly id: string }[],
  b: readonly { readonly id: string }[],
): boolean {
  const inA = new Set(a.map((s) => s.id));
  const inB = new Set(b.map((s) => s.id));
  const sharedB = b.filter((s) => inA.has(s.id));
  return a
    .filter((s) => inB.has(s.id))
    .every((s, i) => s.id === sharedB[i]?.id);
}

/** The document as an undo step keeps it. */
export function viewOf(state: TourDocumentState): TourDocumentView {
  return {
    stations: state.stations,
    objects: documentObjects(state).map((o) => o.object),
    needsNoGps: state.needsNoGps,
    details: state.details,
    ...(state.deletedStations.length === 0
      ? {}
      : { deletedStations: state.deletedStations }),
    ...(Object.keys(state.timings).length === 0
      ? {}
      : { timings: state.timings }),
    ...(state.characters.length === 0 ? {} : { characters: state.characters }),
  };
}

/**
 * What the document holds at `view`, measured against the written file:
 * the objects the file does not hold as they are become entries, the
 * file's objects the view lacks become deletions. "As they are" is read
 * through the VIEW's frames, as `documentObjects` reads it: an item the
 * file holds at a local pose under a frame the view moves elsewhere
 * stands elsewhere, so it needs an entry (a save under a moved frame,
 * then an undo of the move). The view's objects ride along as entries,
 * so a station only one of them names (one the rule started) is in that
 * reading: without it, an object the view seats there would match the
 * file's copy in its old station and leave its own station empty.
 * `keptBare` as `withFrames` reads it.
 */
function contentAt(
  written: TourManifest,
  view: TourDocumentView,
  keptBare: KeptStations,
): { placed: EditEntry[]; deleted: string[] } {
  const kept = new Set(view.objects.map((o) => o.id));
  const deleted = tourObjects(written)
    .filter((o) => !kept.has(o.id))
    .map((o) => o.id);
  const hosted = hostedObjects(
    withFrames(
      written,
      view.stations,
      view.objects.map((object) => ({ object })),
      deleted,
      view.deletedStations,
      keptBare,
    ),
  );
  return {
    placed: view.objects
      .filter((o) => !hosted.holds(o))
      .map((object) => ({ object })),
    deleted,
  };
}

/** The photos a step to `view` brings back that the written file has no
 *  picture for: the page must hold each one's picture, or the step is
 *  refused. Only a captured photo (`isCapturedPhoto`): a picture made from
 *  a file names an asset the tour keeps with the edits. */
export function picturesNeeded(
  state: TourDocumentState,
  view: TourDocumentView,
): string[] {
  if (state.written === null) return [];
  const hosted = hostedObjects(state.written);
  return contentAt(state.written, view, keptStationsOf(state))
    .placed.filter(
      (p) => isCapturedPhoto(p.object) && hosted.key(p.object.id) === undefined,
    )
    .map((p) => p.object.id);
}

/** The step an undo (or a redo) goes to; undefined when there is none. */
export function nextStep(
  state: TourDocumentState,
  which: "undo" | "redo",
): TourHistoryStep | undefined {
  return (which === "undo" ? state.past : state.future).at(-1);
}

// --- the slice --------------------------------------------------------------

/** A plain copy of a reducer's (Immer) draft: the pure rules compute
 *  from it, and the reducer returns their result. */
function plain(state: Draft<TourDocumentState>): TourDocumentState {
  return current(state);
}

/** `state` after an edit made from `before`: one step to undo, nothing
 *  left to redo. */
function edited(
  before: TourDocumentState,
  next: Partial<TourDocumentState>,
  what: string,
): TourDocumentState {
  const past = [...before.past, { view: viewOf(before), what }];
  if (past.length > TOUR_HISTORY_LIMIT) past.shift();
  // The in-place file's view (or the one being written) was undone, and
  // the redo that led back to it is dropped now: no view on the history is
  // that file's any more.
  const dropped = (
    at: number | "elsewhere" | null,
  ): number | "elsewhere" | null =>
    typeof at === "number" && at > before.position ? "elsewhere" : at;
  const inPlaceAt = dropped(before.save.inPlaceAt);
  const inPlaceWriting = dropped(before.save.inPlaceWriting);
  return {
    ...before,
    ...next,
    past,
    future: [],
    revision: before.revision + 1,
    position: before.position + 1,
    save:
      inPlaceAt === before.save.inPlaceAt &&
      inPlaceWriting === before.save.inPlaceWriting
        ? before.save
        : saveWith(before.save, { inPlaceAt, inPlaceWriting }),
  };
}

/**
 * Whether a step (undo or redo) from `state` crosses the file last written
 * in place (D33): it undoes an edit that file holds (the file's view is at
 * or past the document's position), or redoes one that file lacks (the
 * file's view is at or before it). With the file's view off the history
 * (`elsewhere`) every step crosses: the file differs from the document on
 * a step it cannot name. False with no in-place save, or no step to take.
 * Positions, not times: a redo of an edit made after the file was written,
 * and undone since, crosses it too - the redo takes the document away from
 * what the file holds. While a save holds the slot, the view an in-place
 * write of it holds counts as well (`inPlaceWriting`): the disk holds one
 * of the two once it ends.
 */
function stepCrossesInPlaceSave(
  state: TourDocumentState,
  which: "undo" | "redo",
): boolean {
  if (nextStep(state, which) === undefined) return false;
  const crosses = (at: number | "elsewhere" | null): boolean =>
    at !== null &&
    (at === "elsewhere" ||
      (which === "undo" ? at >= state.position : at <= state.position));
  return (
    crosses(state.save.inPlaceAt) ||
    (state.save.by !== null && crosses(state.save.inPlaceWriting))
  );
}

/** Whether a frame both lists carry differs between them: a station
 *  MOVED. A station the rule started or dropped is no move - the
 *  objects it holds are the record of it. */
function framesMoved(
  a: readonly StationFrame[],
  b: readonly StationFrame[],
): boolean {
  const byId = new Map(b.map((f) => [f.id, f]));
  return a.some((f) => {
    const other = byId.get(f.id);
    return other !== undefined && !sameJson(f, other);
  });
}

/** The document moved to `view` (an undo or a redo step). */
function goTo(
  state: TourDocumentState,
  view: TourDocumentView,
): TourDocumentState {
  if (state.written === null) return state;
  const detailsMoved = DETAIL_FIELDS.some(
    (f) => view.details[f] !== state.details[f],
  );
  const stationsMoved = framesMoved(view.stations, state.stations);
  const framesChanged = framesEdited(view.stations, state.stations);
  const characters = view.characters ?? [];
  const charactersMoved = !sameJson(characters, state.characters);
  return {
    ...state,
    ...contentAt(state.written, view, keptStationsOf(state)),
    stations: view.stations,
    deletedStations: view.deletedStations ?? [],
    timings: view.timings ?? {},
    needsNoGps: view.needsNoGps,
    details: view.details,
    detailsRecorded: state.detailsRecorded || detailsMoved,
    stationsRecorded: state.stationsRecorded || stationsMoved,
    framesRecorded: state.framesRecorded || framesChanged,
    characters,
    charactersRecorded: state.charactersRecorded || charactersMoved,
  };
}

/** Whether the frames `a` and `b` differ beyond a pose and beyond a
 *  station added or dropped (each set `framesRecorded` when it was made):
 *  a frame both carry differs in anything but its pose, or the shared ones
 *  stand in another order. A step across such a change is recorded whole
 *  (`framesRecorded`), as the edit was. */
function framesEdited(
  a: readonly StationFrame[],
  b: readonly StationFrame[],
): boolean {
  if (!sameOrder(a, b)) return true;
  const byId = new Map(b.map((f) => [f.id, f]));
  return a.some((f) => {
    const other = byId.get(f.id);
    return other !== undefined && !sameBeyondPose(f, other);
  });
}

/** `state` with each of `codes` at its `to` text where it still holds its
 *  `from` one, and the codes that moved. */
function codesAt(
  state: TourDocumentState,
  codes: readonly StepCode[],
): { readonly state: TourDocumentState; readonly moved: StepCode[] } {
  const book = new Map(bookOf(state.codes));
  const moved: StepCode[] = [];
  for (const code of codes) {
    const now = book.get(code.id);
    if (now === undefined || now.saved !== code.from) continue;
    book.set(code.id, { ...now, saved: code.to });
    moved.push(code);
  }
  if (moved.length === 0) return { state, moved };
  return {
    state: { ...state, codes: { ...state.codes, book: [...book.values()] } },
    moved,
  };
}

/** The step back to `state` from a step named `what`: its view, and the
 *  codes the step moved, set again to the texts they had. */
function wayBack(
  state: TourDocumentState,
  what: string,
  moved: readonly StepCode[],
): TourHistoryStep {
  const view = viewOf(state);
  if (moved.length === 0) return { view, what };
  return {
    view,
    what,
    codes: moved.map((c) => ({ id: c.id, from: c.to, to: c.from })),
  };
}

/** A step from one end of the history to the other. */
function step(
  state: TourDocumentState,
  which: "undo" | "redo",
): TourDocumentState {
  const target = nextStep(state, which);
  if (target === undefined || state.written === null) return state;
  const crosses = stepCrossesInPlaceSave(state, which);
  const codes = codesAt(goTo(state, target.view), target.codes ?? []);
  const here = wayBack(state, target.what, codes.moved);
  const moved = codes.state;
  const from = which === "undo" ? state.past : state.future;
  const to = which === "undo" ? state.future : state.past;
  const rest = from.slice(0, -1);
  const kept = [...to, here];
  return {
    ...moved,
    past: which === "undo" ? rest : kept,
    future: which === "undo" ? kept : rest,
    revision: state.revision + 1,
    position: state.position + (which === "undo" ? -1 : 1),
    save: crosses ? saveWith(state.save, { resave: true }) : state.save,
  };
}

/** What a draft's offer puts back, already checked by the page's rules
 *  (`editor-session.ts` `restore`): each applied as an edit would be. */
export interface TourRestore {
  readonly objects: readonly TourObject[];
  readonly deleted: readonly string[];
  readonly needsNoGps?: boolean;
  readonly details?: TourDetailFields;
  /** Station poses: each frame of that id moves there (D17), before the
   *  objects - whose spots the moved frames carry - are put back. */
  readonly stations?: readonly StationPose[];
  /** Whole frames of stations a page created that the document lacks (a
   *  draft keeps them, so a reload brings a pin's station back with it):
   *  added after the poses, before the objects. */
  readonly createdStations?: readonly StationFrame[];
  /** The stations a draft recorded edited beyond their pose, or added
   *  (`recordedFrames`): each replaces the document's frame of its id at
   *  the document's pose (a pose is `stations`' to move), or is added
   *  whole, after the poses; one whose steps name an asset the written
   *  tour lacks is skipped. */
  readonly frames?: readonly StationFrame[];
  /** The stations' order a draft recorded (`recordedOrder`): the stations
   *  it names follow it, the others after them in their own order. */
  readonly order?: readonly string[];
  /** Stations the draft deleted: each goes once the objects are back,
   *  unless an object still names it. */
  readonly deletedStations?: readonly string[];
  /** Stations the draft's page added by hand (`handMade`): they keep
   *  themselves here too, before the frames and objects come back. */
  readonly handMadeStations?: readonly string[];
  /** The objects were made in ANOTHER document (work carried into a tour
   *  just opened): the station each named is not this tour's, so each is
   *  seated afresh by the station rule against the opened tour's
   *  stations. */
  readonly rerun?: boolean;
  /** The files a draft kept (`addedAssets` there): listed again before
   *  the frames and objects naming them come back. */
  readonly assets?: readonly TourAsset[];
  /** The tour's characters a draft recorded: they replace the document's,
   *  each whose files the tour does not hold left out. */
  readonly characters?: readonly TourCharacter[];
}

/**
 * A restore's station deletions and order (`restored`, after the objects
 * are back): each deleted station no object names goes, and the stations
 * follow the recorded order, the others after them.
 */
function restoredStations(
  state: TourDocumentState,
  work: Pick<TourRestore, "frames" | "order" | "deletedStations">,
): TourDocumentState {
  if (state.written === null) return state;
  if (!recordsStations(work)) return state;
  const named = new Set(documentObjects(state).map((o) => o.object.station));
  const gone = new Set(
    (work.deletedStations ?? []).filter((id) => !named.has(id)),
  );
  let frames = allFrames(state).filter((f) => !gone.has(f.id));
  const writtenIds = new Set(state.written.stations.map((s) => s.id));
  const deletedStations = [
    ...state.deletedStations,
    ...[...gone].filter(
      (id) => writtenIds.has(id) && !state.deletedStations.includes(id),
    ),
  ];
  if (work.order !== undefined) {
    const order = new Map(work.order.map((id, i) => [id, i]));
    const rank = (f: StationFrame): number =>
      order.get(f.id) ?? Number.POSITIVE_INFINITY;
    // A stable sort: the frames the record does not name keep their order.
    frames = frames
      .map((f, i) => ({ f, i }))
      .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
      .map(({ f }) => f);
  }
  return { ...state, stations: frames, deletedStations };
}

/** Whether a restore carries a record of the stations beyond their poses
 *  (frames, an order or deletions): the document records them on. */
function recordsStations(
  work: Pick<TourRestore, "frames" | "order" | "deletedStations">,
): boolean {
  return (
    work.frames !== undefined ||
    work.order !== undefined ||
    work.deletedStations !== undefined
  );
}

/** `TourRestore` as the reducer reads it: with one minted id per object,
 *  for a station the rule may start for it (`prepare` mints them). */
interface TourRestorePayload extends TourRestore {
  readonly what: string;
  readonly newStationIds: readonly string[];
}

/** A placement as the reducer reads it (`Seating` minted by `prepare`). */
interface PlacedPayload extends Seating {
  readonly object: TourObject;
  readonly what: string;
  /** A move only: the station the creator agreed it changes to. */
  readonly joinStation?: string;
}

/** What a page dispatches for a placement or a move: the id is minted
 *  for it when absent. */
interface SeatingInput {
  readonly object: TourObject;
  readonly what: string;
  readonly newStationId?: string;
  readonly newStation?: boolean;
  readonly afterHome?: boolean;
  readonly joinStation?: string;
}

/** `input` with a station id minted for the rule when it carries none
 *  (`newObjectId`: outside the reducer, so the reducer stays pure). */
function prepareSeating(input: SeatingInput): { payload: PlacedPayload } {
  return {
    payload: {
      ...input,
      newStationId: input.newStationId ?? newObjectId(),
    },
  };
}

/** The written save that landed: the manifest the zip carries, the
 *  deletions it applied, and the frames it started from. */
interface TourSaved {
  readonly generation: number;
  readonly written: TourManifest;
  readonly appliedDeletions: readonly string[];
  readonly stationsAtStart: readonly StationFrame[];
  /** The write goes over the opened file (the desktop's in place), and
   *  holds the view at this history `position` (the save's snapshot's).
   *  Absent for a download and for the phone's Finish. */
  readonly inPlaceAt?: number;
  /** The read-along texts the write holds, by entry (null: none), for
   *  the entries of `timings` it started from. */
  readonly timings?: Readonly<Record<string, string | null>>;
  /** The swap counts (`assetSwaps`) the write started from: the asset
   *  bytes it holds are those swaps' (`swapsWritten`). */
  readonly swaps?: Readonly<Record<string, number>>;
}

/** Two progress values say the same. */
function sameProgress(
  a: TourSaveProgress | null,
  b: TourSaveProgress,
): boolean {
  if (a === null) return false;
  if (a.kind === "reading") return b.kind === "reading" && a.bytes === b.bytes;
  return b.kind === "rebuilding" && a.done === b.done && a.total === b.total;
}

/** A fresh save status that keeps who holds the page's save slot (with
 *  that holder's progress, and a Done waiting for a measurement): the
 *  slot is the page's, and a save of the tour before lets it go itself
 *  once it sees the tour gone - until then the next tour waits, as the
 *  page's own flag made it wait before the store held it. */
function slotKept(save: TourSaveStatus): TourSaveStatus {
  return saveWith(IDLE, {
    by: save.by,
    progress: save.progress,
    finishWaits: save.finishWaits,
  });
}

/**
 * A new version of an object (or a new one): one entry per id, with the
 * station frames `stations` (the one a placement or a move started), and
 * then without the station it left if that is now an empty automatic one
 * (`withoutEmptied`) - all one step.
 */
function putObject(
  before: TourDocumentState,
  object: TourObject,
  what: string,
  stations: readonly StationFrame[] = before.stations,
  left?: string,
): TourDocumentState {
  if (before.written === null) return before;
  // A pending object put again unchanged (an AR settle re-poses every
  // object of a visit) is no step: it would withdraw a delete's Undo.
  const pending = before.placed.find((p) => p.object.id === object.id);
  if (
    pending !== undefined &&
    stations === before.stations &&
    objectContentKey(pending.object) === objectContentKey(object)
  ) {
    return before;
  }
  const placed = upsertPlaced(before.placed, { object });
  return edited(
    before,
    {
      placed,
      stations: withoutEmptied({ ...before, placed, stations }, [left]),
    },
    what,
  );
}

/** What `narrationEdited` carries. */
export interface NarrationEditPayload {
  /** The long text with its narration as it is to be. */
  readonly object: TourObject;
  /** Its read-along entry's new text (null: none) and, read by the page,
   *  what the written file holds there now (null: none) - the text an
   *  undo to a step before this page first set it brings back. */
  readonly timing?: {
    readonly entry: string;
    readonly text: string | null;
    readonly previous: string | null;
  };
  readonly what: string;
}

/** Whether every file `object` needs is among `held` (asset ids): a
 *  record naming one held nowhere would make every save fail. A captured
 *  photo's own picture comes with its record. */
export function objectAssetsHeld(
  object: TourObject,
  held: ReadonlySet<string>,
): boolean {
  return (
    isCapturedPhoto(object) ||
    tourBlockAssetIds(object, true).every((id) => held.has(id))
  );
}

/** Whether `path` is one the format takes for asset `id` of `kind`:
 *  `content/<id>.<ext>`, of an allowlisted extension of that kind. */
function assetPathFits(
  id: string,
  path: string,
  kind: TourAsset["kind"],
): boolean {
  const dot = path.lastIndexOf(".");
  const ext = path.slice(dot + 1);
  return (
    dot >= 0 &&
    path === `content/${id}.${ext}` &&
    tourMediaTypeOf(ext)?.kind === kind
  );
}

/**
 * `assets` among `before`'s added ones (`assetsAdded`, a restore): each
 * once, none the written tour lists. Null when one is no asset the
 * format takes - a path other than `content/<id>.<ext>` of an
 * allowlisted extension of its kind - since the next save would fail.
 */
function withAddedAssets(
  before: TourDocumentState,
  assets: readonly TourAsset[],
): readonly TourAsset[] | null {
  const held = new Set(
    [...(before.written?.assets ?? []), ...before.addedAssets].map((a) => a.id),
  );
  const added: TourAsset[] = [];
  for (const asset of assets) {
    if (!assetPathFits(asset.id, asset.path, asset.kind)) return null;
    if (held.has(asset.id)) continue;
    held.add(asset.id);
    added.push(asset);
  }
  return added.length === 0
    ? before.addedAssets
    : [...before.addedAssets, ...added];
}

/** Files brought in (`assetsAdded`): listed, no step - the edit that
 *  names one is the step, and an undo of it leaves the file listed for a
 *  redo (a write drops what nothing names). */
function assetsAdd(
  before: TourDocumentState,
  assets: readonly TourAsset[],
): TourDocumentState {
  if (before.written === null) return before;
  const addedAssets = withAddedAssets(before, assets);
  return addedAssets === null || addedAssets === before.addedAssets
    ? before
    : { ...before, addedAssets };
}

// --- the characters --------------------------------------------------------

/** The image files the tour holds now: the written file's and those
 *  brought in here. */
function heldImageIds(state: TourDocumentState): Set<string> {
  return new Set(
    [...(state.written?.assets ?? []), ...state.addedAssets]
      .filter((a) => a.kind === "image")
      .map((a) => a.id),
  );
}

/** Why the document would not declare `character` now, in words; null
 *  when it would. Nothing is declared before an open. */
export function characterRefusal(
  state: TourDocumentState,
  character: TourCharacter,
): string | null {
  if (state.written === null) return "No tour is open.";
  return characterDeclareRefusal(
    state.characters,
    character,
    heldImageIds(state),
  );
}

/** How many items name the character `id`: a story's character block,
 *  or a character standing free. */
function itemsNaming(state: TourDocumentState, id: string): number {
  const names = (block: object): boolean =>
    (block as { readonly character?: unknown }).character === id;
  return (
    documentFrames(state).flatMap((f) =>
      tourStationStoryBlocks(f).filter(names),
    ).length + documentObjects(state).filter((o) => names(o.object)).length
  );
}

/** Why the document would not remove the character `id`, in words; null
 *  when it would. A character an item still names stays: the format
 *  refuses a reference to a character the tour does not declare. */
export function characterRemoveRefusal(
  state: TourDocumentState,
  id: string,
): string | null {
  const character = state.characters.find((c) => c.id === id);
  if (state.written === null || character === undefined) {
    return "That character is no longer in this tour.";
  }
  const naming = itemsNaming(state, id);
  if (naming === 0) return null;
  return naming === 1
    ? `${character.name} still speaks in one item. Remove that item first.`
    : `${character.name} still speaks in ${String(naming)} items. Remove them first.`;
}

/** `character` declared (`characterDeclared`), as one step; nothing when
 *  `characterRefusal` names a reason. */
function characterDeclare(
  before: TourDocumentState,
  payload: { readonly character: TourCharacter; readonly what: string },
): TourDocumentState {
  if (characterRefusal(before, payload.character) !== null) return before;
  return edited(
    before,
    {
      characters: [...before.characters, payload.character],
      charactersRecorded: true,
    },
    payload.what,
  );
}

/** The character `id` removed (`characterRemoved`), as one step; nothing
 *  when `characterRemoveRefusal` names a reason. Its files stay listed
 *  for an undo; a write drops what nothing names. */
function characterRemove(
  before: TourDocumentState,
  payload: { readonly id: string; readonly what: string },
): TourDocumentState {
  if (characterRemoveRefusal(before, payload.id) !== null) return before;
  return edited(
    before,
    {
      characters: before.characters.filter((c) => c.id !== payload.id),
      charactersRecorded: true,
    },
    payload.what,
  );
}

/** A smaller file in place of an asset's (`assetOptimized`). */
export interface AssetOptimizedPayload {
  /** The asset's id; it stays, so no item naming it changes. */
  readonly id: string;
  /** The new file's path, `content/<id>.<ext>` of the asset's kind. */
  readonly path: string;
  /** An image's new size in pixels; without it the old size stays. */
  readonly width?: number;
  readonly height?: number;
}

function isPixelCount(n: number | undefined): boolean {
  return n === undefined || (Number.isInteger(n) && n > 0);
}

/** A smaller file replaces an asset's under the same id: its record
 *  (path, an image's size) changes in `addedAssets` - added there for an
 *  asset only the written file lists - and `assetSwaps` counts it, also
 *  when the record stays the same (new bytes under the same path: the next
 *  save writes them, `swapsWritten`). No
 *  step: an undo takes back edits, not the file's encoding. Unchanged for
 *  an id the tour does not hold, a path the format would refuse, or a size
 *  that is no positive whole number, since every later save would fail. */
function assetOptimize(
  before: TourDocumentState,
  { id, path, width, height }: AssetOptimizedPayload,
): TourDocumentState {
  if (before.written === null) return before;
  const old =
    before.addedAssets.find((a) => a.id === id) ??
    before.written.assets.find((a) => a.id === id);
  if (old === undefined || !assetPathFits(id, path, old.kind)) return before;
  if (!isPixelCount(width) || !isPixelCount(height)) return before;
  const size =
    old.kind === "image" && width !== undefined && height !== undefined
      ? { width, height }
      : old.width !== undefined && old.height !== undefined
        ? { width: old.width, height: old.height }
        : {};
  const now: TourAsset = { id, path, kind: old.kind, ...size };
  const listed = before.addedAssets.some((a) => a.id === id);
  return {
    ...before,
    addedAssets: listed
      ? before.addedAssets.map((a) => (a.id === id ? now : a))
      : [...before.addedAssets, now],
    assetSwaps: {
      ...before.assetSwaps,
      [id]: (before.assetSwaps[id] ?? 0) + 1,
    },
  };
}

/** Whether asset `id`'s bytes as the tour holds them now are not the
 *  written file's yet: brought in or replaced here (`addedAssets`), and the
 *  written file lists it at another path or holds the bytes of another
 *  swap (`swapsWritten`). What the next save writes for it. */
export function assetBytesPending(
  state: TourDocumentState,
  id: string,
): boolean {
  const now = state.addedAssets.find((a) => a.id === id);
  if (now === undefined) return false;
  const was = state.written?.assets.find((a) => a.id === id);
  return (
    was?.path !== now.path ||
    (state.assetSwaps[id] ?? 0) !== (state.swapsWritten[id] ?? 0)
  );
}

/** `swapsWritten` after a write of `written` from a snapshot whose swap
 *  counts were `swaps`: each asset it lists holds that snapshot's bytes. */
function swapsWrittenAfter(
  before: TourDocumentState,
  written: TourManifest,
  swaps: Readonly<Record<string, number>> | undefined,
): Readonly<Record<string, number>> {
  if (swaps === undefined) return before.swapsWritten;
  const next: Record<string, number> = { ...before.swapsWritten };
  for (const { id } of written.assets) {
    const count = swaps[id];
    if (count === undefined) delete next[id];
    else next[id] = count;
  }
  return next;
}

/** `state` with the read-along entry `entry` listed at `previous` (what
 *  the written file holds) in `timings`, `timingsWritten` and every step
 *  of the history that does not list it yet. */
function withTimingListed(
  state: TourDocumentState,
  entry: string,
  previous: string | null,
): TourDocumentState {
  const listed = (at: TourHistoryStep): TourHistoryStep =>
    at.view.timings !== undefined && Object.hasOwn(at.view.timings, entry)
      ? at
      : {
          ...at,
          view: {
            ...at.view,
            timings: { ...at.view.timings, [entry]: previous },
          },
        };
  return {
    ...state,
    timings: { ...state.timings, [entry]: previous },
    timingsWritten: { ...state.timingsWritten, [entry]: previous },
    past: state.past.map(listed),
    future: state.future.map(listed),
  };
}

/** Whether a narration's synthetic mark is true or false and its credit,
 *  when it has one, is in the form the editor stores (`normalVoiceCredit`):
 *  never blank, within the format's cap; and its `words`, when present,
 *  is "sign" (the box is the field's absence). */
function speakerFieldsHold(narration: TourNarration): boolean {
  const { synthetic, voiceCredit, words } = narration as {
    readonly synthetic: unknown;
    readonly voiceCredit?: unknown;
    readonly words?: unknown;
  };
  if (typeof synthetic !== "boolean") return false;
  if (words !== undefined && words !== "sign") return false;
  return (
    voiceCredit === undefined ||
    (typeof voiceCredit === "string" &&
      normalVoiceCredit(voiceCredit) === voiceCredit)
  );
}

/**
 * A free long text's narration changed (`narrationEdited`), as one step:
 * its voice (a file the tour holds or one brought in first,
 * `assetsAdded`), whether it names its read-along entry, and that entry's
 * text. Refused, changing nothing: for anything but a free long text of
 * the document, a change of anything but its narration, a voice the tour
 * does not hold, a synthetic mark that is not true or false, a credit
 * that is blank, over the format's cap or not in its stored form
 * (`voice-credit.ts`), a `words` other than "sign" or absent, a read-along entry other than its own
 * (`timing/<id>.json`), a text where the narration names no entry or none
 * where it does, and a change that changes nothing.
 */
function narrationEdit(
  before: TourDocumentState,
  payload: NarrationEditPayload,
): TourDocumentState {
  const written = before.written;
  if (written === null) return before;
  const { object, timing } = payload;
  const was = documentObjects(before).find(
    (o) => o.object.id === object.id,
  )?.object;
  if (was?.kind !== "longText" || object.kind !== "longText") return before;
  if (!sameJson({ ...was, narration: null }, { ...object, narration: null })) {
    return before;
  }
  const narration = object.narration;
  const audio = [...written.assets, ...before.addedAssets].find(
    (a) => a.id === narration?.audio,
  );
  if (narration !== undefined && audio?.kind !== "audio") return before;
  if (narration !== undefined && !speakerFieldsHold(narration)) return before;
  let entry: string;
  try {
    entry = tourTimingEntryName(object.id);
  } catch {
    return before;
  }
  if (narration?.timing !== undefined && narration.timing !== entry) {
    return before;
  }
  let base = before;
  let timings = before.timings;
  if (timing !== undefined) {
    if (timing.entry !== entry) return before;
    if ((timing.text === null) !== (narration?.timing === undefined)) {
      return before;
    }
    if (!Object.hasOwn(before.timings, entry)) {
      base = withTimingListed(before, entry, timing.previous);
    }
    timings = { ...base.timings, [entry]: timing.text };
  }
  if (sameJson(was, object) && timings[entry] === base.timings[entry]) {
    return before;
  }
  return edited(
    base,
    { placed: upsertPlaced(base.placed, { object }), timings },
    payload.what,
  );
}

/** `object` naming no station: what the station rule seats. */
function unseated(object: TourObject): TourObject {
  const { station: _station, ...rest } = object;
  return rest;
}

/** `object` in the station `station`: a change of station leaves its
 *  folders (a folder belongs to its station), as `childMove` does, and
 *  keeps where a viewpoint or an aim point of it is in the world
 *  (`stations`: the frames, the new one included). */
function seatedIn(
  object: TourObject,
  station: string,
  stations: readonly StationFrame[],
): TourObject {
  if (object.station === station) return object;
  const geoOf = (id: string | undefined) =>
    stations.find((s) => s.id === id)?.geo;
  const from = geoOf(object.station);
  const to = geoOf(station);
  const seated = { ...withoutField(object, "folder"), station };
  return from === undefined || to === undefined
    ? seated
    : withPointsInWorld(seated, from, to);
}

/** The station the document's object `id` stands in, if any. */
function homeOf(state: TourDocumentState, id: string): string | undefined {
  return documentObjects(state).find((o) => o.object.id === id)?.object.station;
}

/** A landed write's frames with the stations started while it ran, each where
 *  the document has it: one may stand between two that the write holds. */
function withStarted(
  written: readonly StationFrame[],
  stations: readonly StationFrame[],
  started: readonly StationFrame[],
): readonly StationFrame[] {
  if (started.length === 0) return written;
  const byId = new Map(written.map((f) => [f.id, f]));
  const here = new Set(stations.map((f) => f.id));
  const isStarted = new Set(started);
  return [
    ...stations.flatMap((f) =>
      isStarted.has(f) ? [f] : [byId.get(f.id) ?? []].flat(),
    ),
    ...written.filter((f) => !here.has(f.id)),
  ];
}

/** `stationMoved`'s rule: the frame of `stationId` at `geo`, its items
 *  rigidly with it, as one step; `before` for a station it lacks. `byHand`:
 *  raised, they come out of the ground (`posedInGround`); a settle corrects
 *  the ground's height with theirs. */
function stationMove(
  before: TourDocumentState,
  stationId: string,
  geo: QrGeoPose,
  what: string,
  byHand = false,
): TourDocumentState {
  const frame = before.stations.find((s) => s.id === stationId);
  if (frame === undefined) return before;
  const stations = manifestToWrite(before)?.stations ?? [];
  let placed = before.placed;
  for (const { object } of documentObjects(before)) {
    if (object.station !== stationId) continue;
    const at = itemGeoPose(localPoseOf(object.geo, frame.geo), geo);
    const moved = byHand
      ? posedInGround(object, at, itemScale(stations, object))
      : { ...object, geo: at };
    placed = upsertPlaced(placed, { object: moved });
  }
  return edited(
    before,
    {
      placed,
      stations: before.stations.map((s) =>
        s.id === stationId ? { ...s, geo } : s,
      ),
      stationsRecorded: true,
    },
    what,
  );
}

/** A move's rule without "Move to a new station": the object at its new
 *  spot in its station, or in `joinStation` (an answered change of
 *  station, `move-question.ts`) - never another. A spot that station
 *  cannot carry (`objectFits`), or a `joinStation` the tour lacks, changes
 *  nothing, as does an unknown id. */
function objectKept(
  before: TourDocumentState,
  object: TourObject,
  what: string,
  joinStation?: string,
): TourDocumentState {
  const home = homeOf(before, object.id);
  if (home === undefined) return before;
  const station = joinStation ?? home;
  const kept = seatedIn({ ...object, station: home }, station, before.stations);
  if (!objectFits(before, kept)) return before;
  return station === home
    ? putObject(before, kept, what)
    : putObject(before, kept, what, before.stations, home);
}

/** `moved`'s rule: `objectKept`, or with `newStation` a station of its
 *  own, as one step; `before` for an unknown id. */
function objectMove(
  before: TourDocumentState,
  {
    object,
    what,
    newStationId,
    newStation,
    afterHome,
    joinStation,
  }: PlacedPayload,
): TourDocumentState {
  if (newStation !== true) return objectKept(before, object, what, joinStation);
  const home = homeOf(before, object.id);
  if (home === undefined) return before;
  const started = seatByRule(before, unseated(object), {
    newStationId,
    newStation,
  });
  if (started === null) return before;
  const { stations } = started;
  // A station of its own: the item changes to it as to any other.
  const moved = seatedIn({ ...object, station: home }, newStationId, stations);
  if (afterHome !== true) {
    return putObject(before, moved, what, stations, home);
  }
  // The rule appends the new frame; it moves to right after the home.
  const made = stations.filter((f) => !before.stations.includes(f));
  const others = stations.filter((f) => before.stations.includes(f));
  const at = others.findIndex((f) => f.id === home) + 1;
  const next = putObject(
    before,
    moved,
    what,
    [...others.slice(0, at), ...made, ...others.slice(at)],
    home,
  );
  // An order a reload would not give by itself: the draft records it.
  return next === before ? before : { ...next, framesRecorded: true };
}

// --- the stations as the creator edits them ---------------------------------

/** A station's own fields as an editor sets them: a field left out stays;
 *  a blank title or description, or a null one, removes it; a null image
 *  removes the card image. The found radius sets the preload radius with
 *  it (`preloadRadiusM`). */
export interface StationEdit {
  readonly title?: string | null;
  readonly foundRadiusM?: number;
  readonly description?: string | null;
  readonly image?: string | null;
  /** A character of the station's story, set in the station's inspector. */
  readonly character?: StationCharacterEdit;
  /** A text of a block the station's story shows, typed in the station's
   *  inspector. */
  readonly storyText?: StationStoryTextEdit;
  /** How the story block `block` moves on: on a tap, or by itself after
   *  `afterS` seconds. */
  readonly storyAdvance?: StationStoryAdvanceEdit;
  /** The file of a block the station's story shows, replaced. */
  readonly storyFile?: StationStoryFileEdit;
  /** A choice or quiz of the station's story, written whole: its words,
   *  its answers and where each leads (`withStoryStep`). */
  readonly storyStep?: TourChoice | TourQuizEntry;
  /** Where a block of the station's story stands, in the station's frame
   *  (its disc moved it in 3D). */
  readonly storyPose?: StationStoryPoseEdit;
}

/** The story block `block` standing at `pose` in its station's frame
 *  from now on: a pose the format reads (`parseTourLocalPose`). */
export interface StationStoryPoseEdit {
  readonly block: string;
  readonly pose: TourLocalPose;
}

/** The story block `block` made from the file `asset` (an asset the tour
 *  lists, of the block's own file kind) from now on; a video's poster
 *  becomes `poster` (an image asset), or goes when none is given. */
export interface StationStoryFileEdit {
  readonly block: string;
  readonly asset: string;
  readonly poster?: string;
}

/** How a story block that is no character moves on. A character has his
 *  own (`StationCharacterEdit`), since only he can wait for his line. */
export interface StationStoryAdvanceEdit {
  readonly block: string;
  readonly advance: Extract<TourStepAdvance, { mode: "tap" | "auto" }>;
}

/** One text field (`field`, a key of the format's `TOUR_BLOCK_TEXT_RULES`
 *  for the block's kind) of the story block `block`, set to `value`:
 *  trimmed at its ends, its lines kept; a blank value removes an optional
 *  text. */
export interface StationStoryTextEdit {
  readonly block: string;
  readonly field: string;
  readonly value: string;
}

/** A story character's settings: his `view` (one of the format's views
 *  of a character), how the steps showing him move on (`advance`), the
 *  heading he faces at rest (`facingDeg`, degrees clockwise from the
 *  station's own north - true north only while the station is not
 *  turned, since he turns with it); a field left out stays. */
export interface StationCharacterEdit {
  readonly block: string;
  readonly view?: string;
  readonly advance?: "tap" | "lineEnd";
  readonly facingDeg?: number;
}

/** What `stationEditChange` finds: the frame to dispatch, nothing, why
 *  not (the field), or `missing` for a station the document lacks. */
export type StationEditChange =
  | { readonly kind: "edited"; readonly frame: StationFrame }
  | { readonly kind: "unchanged" }
  | {
      readonly kind: "refused";
      readonly reason:
        | "title"
        | "radius"
        | "description"
        | "image"
        | "character"
        | "storyText"
        | "storyAdvance"
        | "storyFile"
        | "storyStep"
        | "storyPose";
    }
  | { readonly kind: "missing" };

/** `frame` with its text field `key` set from `value` by `check` (the
 *  format's own rule: trimmed, bounded); a blank or null value removes
 *  it; undefined leaves it. Null when `check` refuses it. */
function withText(
  frame: StationFrame,
  key: "title" | "description",
  value: string | null | undefined,
  check: typeof checkTourTitle,
): StationFrame | null {
  if (value === undefined) return frame;
  if (value === null || value.trim() === "") return withoutField(frame, key);
  const checked = check(value);
  return checked.ok ? { ...frame, [key]: checked.value } : null;
}

/** Whether `edit`'s view is one of a character's and its advance a tap
 *  or the line's end (either left out fits). */
function characterEditFits(edit: StationCharacterEdit): boolean {
  const views: readonly string[] = TOUR_BLOCK_VIEWS.character;
  const advances: readonly string[] = ["tap", "lineEnd"];
  return (
    (edit.view === undefined || views.includes(edit.view)) &&
    (edit.advance === undefined || advances.includes(edit.advance))
  );
}

/** `frame` with `block` in the place of its story block of that id. */
function withStoryBlock(
  frame: StationFrame,
  block: TourStoryBlock,
): StationFrame {
  return {
    ...frame,
    children: frame.children.map((child) =>
      isStory(child)
        ? {
            ...child,
            children: child.children.map((c) =>
              c.id === block.id ? block : c,
            ),
          }
        : child,
    ),
  };
}

/** `frame` with its story character `edit.block` set by `edit`; null
 *  when the block is no character of it, the view is none of a
 *  character's, the advance is neither a tap nor the line's end, or the
 *  facing is no number. */
function withCharacter(
  frame: StationFrame,
  edit: StationCharacterEdit,
): StationFrame | null {
  const block = tourStationStoryBlocks(frame).find((b) => b.id === edit.block);
  if (block?.kind !== "character" || !characterEditFits(edit)) return null;
  let rotation = block.pose.rotation;
  if (edit.facingDeg !== undefined) {
    const turned = facingRotation(edit.facingDeg);
    if (turned === null) return null;
    rotation = turned;
  }
  const advance = edit.advance;
  const character = {
    ...block,
    ...(edit.view === undefined ? {} : { view: edit.view }),
    ...(advance === undefined ? {} : { advance: { mode: advance } }),
    pose: { ...block.pose, rotation },
  } as typeof block;
  return withStoryBlock(frame, character);
}

/** `frame` with the text `edit.field` of its story block `edit.block`
 *  set (`StationStoryTextEdit`); null when the block is none its story
 *  shows, the kind has no such text, the text breaks its cap or empties a
 *  text the block needs, or it is a declared character's name (the
 *  declaration's, written over on every read). */
function withStoryText(
  frame: StationFrame,
  edit: StationStoryTextEdit,
): StationFrame | null {
  const block = tourStationStoryBlocks(frame).find((b) => b.id === edit.block);
  if (block === undefined) return null;
  const rules = TOUR_BLOCK_TEXT_RULES[block.kind] as Readonly<
    Record<string, TourTextRule | undefined>
  >;
  const rule = Object.hasOwn(rules, edit.field) ? rules[edit.field] : undefined;
  if (rule === undefined) return null;
  if (
    block.kind === "character" &&
    block.character !== undefined &&
    edit.field === "name"
  ) {
    return null;
  }
  const text = edit.value.trim();
  const next = { ...(block as unknown as Record<string, unknown>) };
  if (text === "") {
    if (rule.required) return null;
    delete next[edit.field];
  } else {
    if (!checkTourBlockText(rule, text).ok) return null;
    next[edit.field] = text;
  }
  return withStoryBlock(frame, next as unknown as TourStoryBlock);
}

/** `frame` with its story block `edit.block` standing at `edit.pose`;
 *  null when the block is none of its stories', or the pose is none the
 *  format reads (beyond its reach from the station, or not a rotation). */
function withStoryPose(
  frame: StationFrame,
  edit: StationStoryPoseEdit,
): StationFrame | null {
  const block = tourStationStoryBlocks(frame).find((b) => b.id === edit.block);
  if (block === undefined) return null;
  const pose = readPose(edit.pose);
  return pose === null ? null : withStoryBlock(frame, { ...block, pose });
}

/** `frame` with its story block `edit.block` moving on as `edit` says;
 *  null when the block is none of its stories', or the wait is no number
 *  of seconds above 0. */
function withStoryAdvance(
  frame: StationFrame,
  edit: StationStoryAdvanceEdit,
): StationFrame | null {
  const block = tourStationStoryBlocks(frame).find((b) => b.id === edit.block);
  if (block === undefined) return null;
  const { advance } = edit;
  if (
    advance.mode === "auto" &&
    !(Number.isFinite(advance.afterS) && advance.afterS > 0)
  ) {
    return null;
  }
  return withStoryBlock(frame, { ...block, advance });
}

/** `frame` with its story block `edit.block` made from the file
 *  `edit.asset` (`StationStoryFileEdit`); null when the block is none its
 *  story shows or is made of words, or an asset is not one the tour lists
 *  of the kind it stands for. */
function withStoryFile(
  state: TourDocumentState,
  frame: StationFrame,
  edit: StationStoryFileEdit,
): StationFrame | null {
  const block = tourStationStoryBlocks(frame).find((b) => b.id === edit.block);
  if (block === undefined) return null;
  const kind = blockFileKind(block);
  const listed = [...(state.written?.assets ?? []), ...state.addedAssets];
  const isKind = (id: string, k: string) =>
    listed.some((a) => a.id === id && a.kind === k);
  if (kind === null || !isKind(edit.asset, kind)) return null;
  if (edit.poster !== undefined && !isKind(edit.poster, "image")) return null;
  const filed = withBlockFile(block, edit.asset, edit.poster);
  return filed === null ? null : withStoryBlock(frame, filed);
}

/**
 * What `edit` would make of the station `stationId`, by the format's rules
 * (both a page and the reducer ask it): a title of at most 80 characters
 * (`checkTourTitle`), a found radius from 2 m to 300 m (`isStationRadius`)
 * with the preload radius twice it, a description of at most 2000
 * (`checkTourDescription`), a card image naming a photo of THIS station or
 * an image asset of the tour (`stationImages`), a story character set by
 * `withCharacter`, a story block's text set by `withStoryText`, a
 * story's choice or quiz written whole by `withStoryStep`, a story
 * block's pose set by `withStoryPose`.
 */
export function stationEditChange(
  state: TourDocumentState,
  stationId: string,
  edit: StationEdit,
): StationEditChange {
  const frame = allFrames(state).find((s) => s.id === stationId);
  if (frame === undefined) return { kind: "missing" };
  const titled = withText(frame, "title", edit.title, checkTourTitle);
  if (titled === null) return { kind: "refused", reason: "title" };
  const described = withText(
    titled,
    "description",
    edit.description,
    checkTourDescription,
  );
  if (described === null) return { kind: "refused", reason: "description" };
  let next = described;
  if (edit.foundRadiusM !== undefined) {
    if (!isStationRadius(edit.foundRadiusM)) {
      return { kind: "refused", reason: "radius" };
    }
    next = {
      ...next,
      foundRadiusM: edit.foundRadiusM,
      activateRadiusM: preloadRadiusM(edit.foundRadiusM),
    };
  }
  if (edit.image === null) {
    next = withoutField(next, "image");
  } else if (edit.image !== undefined) {
    if (!stationImages(state)(stationId).has(edit.image)) {
      return { kind: "refused", reason: "image" };
    }
    next = { ...next, image: edit.image };
  }
  if (edit.character !== undefined) {
    const characterSet = withCharacter(next, edit.character);
    if (characterSet === null) return { kind: "refused", reason: "character" };
    next = characterSet;
  }
  if (edit.storyText !== undefined) {
    const texted = withStoryText(next, edit.storyText);
    if (texted === null) return { kind: "refused", reason: "storyText" };
    next = texted;
  }
  if (edit.storyAdvance !== undefined) {
    const moved = withStoryAdvance(next, edit.storyAdvance);
    if (moved === null) return { kind: "refused", reason: "storyAdvance" };
    next = moved;
  }
  if (edit.storyFile !== undefined) {
    const filed = withStoryFile(state, next, edit.storyFile);
    if (filed === null) return { kind: "refused", reason: "storyFile" };
    next = filed;
  }
  if (edit.storyStep !== undefined) {
    const stepped = withStoryStep(next, edit.storyStep);
    if (stepped === null) return { kind: "refused", reason: "storyStep" };
    next = stepped;
  }
  if (edit.storyPose !== undefined) {
    const posed = withStoryPose(next, edit.storyPose);
    if (posed === null) return { kind: "refused", reason: "storyPose" };
    next = posed;
  }
  return sameJson(next, frame)
    ? { kind: "unchanged" }
    : { kind: "edited", frame: next };
}

/** Why the station `stationId` may not be deleted, or null when it may:
 *  the tour does not carry it (as the next write would), or it is the
 *  tour's last station (a tour has at least one). */
export function stationDeleteRefusal(
  state: TourDocumentState,
  stationId: string,
): "missing" | "last" | null {
  const stations = manifestNow(state)?.stations ?? [];
  if (!stations.some((s) => s.id === stationId)) return "missing";
  return stations.length === 1 ? "last" : null;
}

/** Whether `id` may name a new station: a well-formed id no station of the
 *  document, the written or the opened tour carries (a deleted station's
 *  id comes back with an undo). */
function freeStationId(state: TourDocumentState, id: string): boolean {
  return (
    TOUR_ID_PATTERN.test(id) &&
    ![
      ...state.stations,
      ...(state.written?.stations ?? []),
      ...(state.opened?.stations ?? []),
    ].some((s) => s.id === id)
  );
}

/** Whether `id` may name a new item: a well-formed id that no object of
 *  the document, no deleted one, no written item, no story block and no
 *  asset carries (a new captured photo's own asset takes its id). */
function freeObjectId(state: TourDocumentState, id: string): boolean {
  if (!TOUR_ID_PATTERN.test(id) || state.deleted.includes(id)) return false;
  const written = state.written;
  return ![
    ...documentObjects(state).map((o) => o.object.id),
    ...(written === null ? [] : tourObjects(written).map((o) => o.id)),
    ...allFrames(state).flatMap((s) => tourStationChildIds(s)),
    ...(written?.assets ?? []).map((a) => a.id),
  ].includes(id);
}

/** Whether `at` is a point on the globe: finite, latitude within +-90,
 *  longitude within +-180. */
function isGlobePoint(at: StationPoint): boolean {
  return (
    Number.isFinite(at.lat) &&
    Number.isFinite(at.lon) &&
    Number.isFinite(at.alt) &&
    Math.abs(at.lat) <= 90 &&
    Math.abs(at.lon) <= 180
  );
}

/** Every frame the next write carries, in its order (written stations no
 *  frame names included), then the document's frames it does not carry:
 *  what a station's delete or a reorder works on. */
function allFrames(state: TourDocumentState): StationFrame[] {
  const base = framed(state);
  if (base === null) return [...state.stations];
  const listed = new Set(base.stations.map((s) => s.id));
  const own = new Map(state.stations.map((f) => [f.id, f]));
  return [
    ...framesOf(base).map((f) => own.get(f.id) ?? f),
    ...state.stations.filter((f) => !listed.has(f.id)),
  ];
}

/** `allFrames` as an edit of the stations lists them back as the
 *  document's frames: without a written station no frame lists and
 *  nothing stands in any more (an emptied automatic one, which the next
 *  write leaves out). Listed back as a frame it would order the items
 *  moved out of it ahead of their new station's own, which a reload from
 *  the draft does not - whichever edit listed it: a reorder, a delete, a
 *  copy or an edit of another station. `editedId` is the station an edit
 *  works on, listed whatever it holds. */
function framesToList(
  state: TourDocumentState,
  ...editedIds: (string | undefined)[]
): StationFrame[] {
  const own = new Set(state.stations.map((f) => f.id));
  const named = new Set(documentObjects(state).map((o) => o.object.station));
  const wanted = new Set(editedIds);
  return allFrames(state).filter(
    (f) => own.has(f.id) || named.has(f.id) || wanted.has(f.id),
  );
}

/** The frames a station edit of `stationId` replaces: the document's own
 *  when they name it, else the frames an edit lists back with it
 *  (`framesToList`: a written station no frame names, which follows its
 *  items until a write prunes it, is edited as it is shown; another
 *  emptied one stays unlisted). */
function framesHolding(
  state: TourDocumentState,
  ...stationIds: string[]
): readonly StationFrame[] {
  return stationIds.every((id) => state.stations.some((s) => s.id === id))
    ? state.stations
    : framesToList(state, ...stationIds);
}

/** What a copy's title adds to the original's. */
const COPY_MARK = " copy";

/** A copy's title: `title` and the mark, `title` shortened to fit the
 *  title's bound `max` (a station's `TOUR_TITLE_MAX_CHARS` unless
 *  told; counted as the field counts it, in code points). */
function copyTitle(title: string, max = TOUR_TITLE_MAX_CHARS): string {
  const room = max - [...COPY_MARK].length;
  const chars = [...title];
  const kept =
    chars.length <= room ? title : chars.slice(0, room).join("").trimEnd();
  return `${kept}${COPY_MARK}`;
}

/** The title a station without one is shown by: its place in the tour. */
function shownTitle(state: TourDocumentState, frame: StationFrame): string {
  if (frame.title !== undefined) return frame.title;
  const at = (manifestNow(state)?.stations ?? []).findIndex(
    (s) => s.id === frame.id,
  );
  return `Station ${String(at + 1)}`;
}

/** `text` marked as a copy, when the mark fits under `max` characters
 *  (`tourTextCount`); else `text` as it is, which a save still takes. */
function copyText(text: string, max: number): string {
  const marked = `${text} copy`;
  return tourTextCount(marked) <= max ? marked : text;
}

/** A long text under a new id keeps its voice but not its read-along: the
 *  timing entry is named by the block's own id (`timing/<blockId>.json`),
 *  so the format refuses a copy naming the original's, and every save of
 *  the tour would throw. */
function copiedNarration<T extends { readonly narration?: TourNarration }>(
  text: T,
): T {
  if (text.narration?.timing === undefined) return text;
  const { timing: _timing, ...narration } = text.narration;
  return { ...text, narration };
}

/** `object` as a new item `newId` at `geo` in `station`: made now
 *  (`createdAtIso`), a captured photo under its own image asset (the new
 *  id, `content/<id>.` its extension), its text marked as a copy where
 *  the mark fits (a pin's caption, a picture's caption, a model's
 *  title). A photo's record among `assets` (`addedAssets`: a smaller
 *  file, `assetOptimized`) is the one copied, not its inline one. */
function copiedObject(
  object: TourObject,
  copy: {
    readonly id: string;
    readonly createdAtIso: string;
    readonly geo: QrGeoPose;
    readonly station: string;
  },
  assets?: readonly TourAsset[],
): TourObject {
  const base = {
    ...object,
    id: copy.id,
    createdAtIso: copy.createdAtIso,
    geo: copy.geo,
    station: copy.station,
  };
  const rules = TOUR_BLOCK_TEXT_RULES;
  switch (base.kind) {
    case "video":
    case "audio":
    case "character":
      return base;
    case "shortText":
      return {
        ...base,
        caption: copyText(base.caption, rules.shortText.caption.max),
      };
    case "model":
      return base.title === undefined
        ? base
        : { ...base, title: copyText(base.title, rules.model.title.max) };
    case "longText":
      return copiedNarration({
        ...base,
        title: copyText(base.title, rules.longText.title.max),
      });
    case "picture": {
      const marked =
        base.caption === undefined
          ? base
          : {
              ...base,
              caption: copyText(base.caption, rules.picture.caption.max),
            };
      // A picture naming an asset of the tour's shares it; a captured
      // photo's own file is copied under the new id.
      if (object.kind !== "picture" || object.image !== object.id) {
        return marked;
      }
      // The record the tour holds now: after a swap (`assetOptimized`) the
      // inline one still names the old file, whose bytes are gone.
      const record =
        assets?.find((a) => a.id === object.id) ?? marked.imageAsset;
      const ext = /\.([a-z0-9]{1,5})$/.exec(record.path)?.[1] ?? "jpg";
      return {
        ...marked,
        image: copy.id,
        imageAsset: {
          ...record,
          id: copy.id,
          path: `content/${copy.id}.${ext}`,
        },
      };
    }
  }
}

/**
 * A station's frame replaced (`stationEdited`), as one step. An edit that
 * leaves an emptied station with nothing of its own - its radius, a title
 * set and then cleared - does not list it (`withoutEmptied`): the next
 * write leaves it out and a reload from the draft does not list it, so the
 * live document must not either. Such an edit of a station the frames do
 * not list changes nothing.
 */
function stationEdit(
  before: TourDocumentState,
  payload: { stationId: string; edit: StationEdit; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const { stationId } = payload;
  const change = stationEditChange(before, stationId, payload.edit);
  if (change.kind !== "edited") return before;
  return frameReplaced(before, change.frame, payload.what);
}

/** The frame of `frame.id` replaced by it, as one step: what a station's
 *  edit and each story edit come to. */
function frameReplaced(
  before: TourDocumentState,
  frame: StationFrame,
  what: string,
): TourDocumentState {
  const stationId = frame.id;
  const frames = framesHolding(before, stationId).map((s) =>
    s.id === stationId ? frame : s,
  );
  const stations = withoutEmptied({ ...before, stations: frames }, [stationId]);
  const listed = (list: readonly StationFrame[]) =>
    list.some((s) => s.id === stationId);
  if (!listed(stations) && !listed(before.stations)) return before;
  return edited(
    before,
    {
      stations,
      framesRecorded: true,
    },
    what,
  );
}

/** The frame that holds the story `id`, or the story child `id`. */
function frameOfStory(
  state: TourDocumentState,
  id: string,
): StationFrame | undefined {
  return allFrames(state).find((f) =>
    tourStories(f).some(
      (s) => s.id === id || s.children.some((c) => c.id === id),
    ),
  );
}

/** A story added at the end of the stories of `stationId`
 *  (`storyAdded`), as one step. */
function storyAdd(
  before: TourDocumentState,
  payload: { stationId: string; id: string; title: string; what: string },
): TourDocumentState {
  if (before.written === null || !freeObjectId(before, payload.id)) {
    return before;
  }
  const frame = allFrames(before).find((f) => f.id === payload.stationId);
  const story = newStory(payload.id, payload.title);
  if (frame === undefined || story === null) return before;
  return frameReplaced(before, withStory(frame, story), payload.what);
}

/** What `storyDuplicated` carries: the new ids are minted outside the
 *  reducer. */
interface StoryDuplicatePayload {
  readonly story: string;
  /** A new id for the story and for EVERY child it holds, by its old id
   *  (child ids are unique across the tour). */
  readonly newIds: Readonly<Record<string, string>>;
  /** The station the copy goes into (a Paste); the story's own when
   *  absent (a Duplicate). */
  readonly toStationId?: string;
  /** The story the copy follows there; for a Paste without one, after
   *  the station's last story (`withStory`). A Duplicate follows itself. */
  readonly after?: string;
  readonly what: string;
}

/** A story copied right after itself in its station (`storyDuplicated`),
 *  or into the station and after the story a Paste names, as one step:
 *  titled "... copy" (shortened to fit), every child under its new id,
 *  its choices' jumps going to the copies. */
function storyDuplicate(
  before: TourDocumentState,
  payload: StoryDuplicatePayload,
): TourDocumentState {
  if (before.written === null) return before;
  const frame = frameOfStory(before, payload.story);
  const story =
    frame === undefined
      ? undefined
      : tourStories(frame).find((s) => s.id === payload.story);
  const into =
    payload.toStationId === undefined
      ? frame
      : allFrames(before).find((f) => f.id === payload.toStationId);
  if (frame === undefined || story === undefined || into === undefined) {
    return before;
  }
  const minted = [story.id, ...story.children.map((c) => c.id)].map(
    (id) => payload.newIds[id],
  );
  if (
    minted.some((id) => id === undefined || !freeObjectId(before, id)) ||
    new Set(minted).size !== minted.length
  ) {
    return before;
  }
  const copy = copiedStory(story, (id) => payload.newIds[id] ?? id);
  const titled: TourStory = {
    ...copy,
    title: copyTitle(story.title, TOUR_STORY_TITLE_RULE.max),
  };
  const after = payload.toStationId === undefined ? story.id : payload.after;
  return frameReplaced(before, withStory(into, titled, after), payload.what);
}

/** Copied stories pasted (`storiesPasted`), each by `storyDuplicate`
 *  into its station: ONE step; none when any copy cannot be made. */
function storiesPaste(
  before: TourDocumentState,
  payload: {
    readonly copies: readonly Omit<StoryDuplicatePayload, "what">[];
    readonly what: string;
  },
): TourDocumentState {
  const { what } = payload;
  return foldedSteps(
    before,
    payload.copies,
    (state, copy) => storyDuplicate(state, { ...copy, what }),
    what,
  );
}

/** A story's title set (`storyRenamed`), as one step. */
function storyRename(
  before: TourDocumentState,
  payload: { story: string; title: string; what: string },
): TourDocumentState {
  const frame = frameOfStory(before, payload.story);
  if (before.written === null || frame === undefined) return before;
  const next = withStoryTitle(frame, payload.story, payload.title);
  if (next === null || sameJson(next, frame)) return before;
  return frameReplaced(before, next, payload.what);
}

/** A story taken out with its children (`storyDeleted`), as one step. */
function storyDelete(
  before: TourDocumentState,
  payload: { story: string; what: string },
): TourDocumentState {
  const frame = frameOfStory(before, payload.story);
  if (before.written === null || frame === undefined) return before;
  const next = withoutStory(frame, payload.story);
  return next === null ? before : frameReplaced(before, next, payload.what);
}

/** A child in a story, at its end or before the child at `at`
 *  (`storyChildAdded`), as one step. */
function storyChildAdd(
  before: TourDocumentState,
  payload: {
    story: string;
    child: TourStoryChild;
    what: string;
    at?: number | undefined;
  },
): TourDocumentState {
  const frame = frameOfStory(before, payload.story);
  if (
    before.written === null ||
    frame === undefined ||
    !freeObjectId(before, payload.child.id)
  ) {
    return before;
  }
  const next = withStoryChild(frame, payload.story, payload.child, payload.at);
  return next === null ? before : frameReplaced(before, next, payload.what);
}

/** A child taken out of its story, the `goto`s naming it gone with it
 *  (`storyChildDeleted`), as one step. */
function storyChildDelete(
  before: TourDocumentState,
  payload: { child: string; what: string },
): TourDocumentState {
  const frame = frameOfStory(before, payload.child);
  if (before.written === null || frame === undefined) return before;
  const out = withoutStoryChild(frame, payload.child);
  return out === null ? before : frameReplaced(before, out.frame, payload.what);
}

/** What the file `assetId` is to the tour as it stands (`fileUsesOf`):
 *  the items made of it, the items that only mention it, the long texts
 *  showing it inside their words, the stations whose card image it is,
 *  the names of the tour's characters drawn with it (his figure or his
 *  pose sheet) and whether it is the tour's cover. Items are free blocks
 *  and the blocks stories show. */
export interface FileUses {
  readonly own: readonly (TourObject | TourBlock)[];
  readonly mentions: readonly (TourObject | TourBlock)[];
  readonly inline: readonly (TourObject | TourBlock)[];
  readonly cards: readonly string[];
  readonly characters: readonly string[];
  /** The tour's cover as shown and written (`effectiveDetails`). */
  readonly cover: boolean;
}

/** A file nothing uses. */
const NO_FILE_USES: FileUses = {
  own: [],
  mentions: [],
  inline: [],
  cards: [],
  characters: [],
  cover: false,
};

interface FileUsesDraft {
  own: (TourObject | TourBlock)[];
  mentions: (TourObject | TourBlock)[];
  inline: (TourObject | TourBlock)[];
  cards: string[];
  characters: string[];
  cover: boolean;
}

/**
 * Where the tour as it stands uses each file, by its id, each block
 * classed by how it uses it (`file-uses.ts`): THE one walk of "which
 * places use a file". The shelf's count of a file's uses ("Used in N"),
 * its list of them, the delete of a file in use (what it says, what it
 * refuses on: a long text showing it, a character drawn with it), its
 * "Replace everywhere" and the keep rule of a character's sheets all read
 * it. A file nothing uses is not listed.
 */
export function fileUsesAll(
  state: TourDocumentState,
): ReadonlyMap<string, FileUses> {
  const all = new Map<string, FileUsesDraft>();
  const of = (id: string): FileUsesDraft => {
    let uses = all.get(id);
    if (uses === undefined) {
      uses = {
        own: [],
        mentions: [],
        inline: [],
        cards: [],
        characters: [],
        cover: false,
      };
      all.set(id, uses);
    }
    return uses;
  };
  const sort = (block: TourObject | TourBlock): void => {
    for (const id of fileIdsOf(block)) {
      const use = fileUseOf(block, id);
      if (use === null) continue;
      const uses = of(id);
      if (use.kind === "own") uses.own.push(block);
      else if (use.kind === "mention") uses.mentions.push(block);
      else uses.inline.push(block);
    }
  };
  for (const found of documentObjects(state)) sort(found.object);
  // A card counts as the save writes it (`withEffectiveImages`).
  const imagesOf = stationImages(state);
  for (const frame of allFrames(state)) {
    for (const story of tourStories(frame)) {
      tourStoryChildrenBlocks(story.children).forEach(sort);
    }
    if (frame.image !== undefined && imagesOf(frame.id).has(frame.image)) {
      of(frame.image).cards.push(frame.id);
    }
  }
  // The characters as they stand: one declared here protects his
  // pictures before a save writes him.
  for (const character of state.characters) {
    for (const id of new Set([character.image, character.frames])) {
      if (id !== undefined) of(id).characters.push(character.name);
    }
  }
  const cover = effectiveDetails(state).cover;
  if (cover !== undefined) of(cover).cover = true;
  return all;
}

/** Where the tour as it stands uses the file `assetId` (`fileUsesAll`). */
export function fileUsesOf(
  state: TourDocumentState,
  assetId: string,
): FileUses {
  return fileUsesAll(state).get(assetId) ?? NO_FILE_USES;
}

/** Where the files of `character` (his figure and his pose sheet) are
 *  used, from the walk `all` (`fileUsesAll`), as one: each place once,
 *  and his own declaration not among them (another character drawn with
 *  one of his files is). The shelf's one entry per character counts and
 *  lists these. */
export function characterFileUses(
  all: ReadonlyMap<string, FileUses>,
  character: TourCharacter,
): FileUses {
  const ids = new Set([character.image, character.frames]);
  const merged = [...ids].flatMap((id) => {
    const uses = id === undefined ? undefined : all.get(id);
    return uses === undefined ? [] : [uses];
  });
  const once = <T>(pick: (uses: FileUses) => readonly T[]): T[] => [
    ...new Set(merged.flatMap(pick)),
  ];
  // His own name once per file is his declaration; a second one is
  // another character of the same name.
  const others = merged.flatMap((uses) => {
    const names = [...uses.characters];
    const own = names.indexOf(character.name);
    if (own >= 0) names.splice(own, 1);
    return names;
  });
  return {
    own: once((u) => u.own),
    mentions: once((u) => u.mentions),
    inline: once((u) => u.inline),
    cards: once((u) => u.cards),
    characters: [...new Set(others)],
    cover: merged.some((u) => u.cover),
  };
}

/** How many places `uses` counts: each block, station card and character
 *  once, and the cover. The shelf card's "Used in N" and what its
 *  "Replace everywhere" switches. */
export function fileUseCount(uses: FileUses): number {
  return (
    uses.own.length +
    uses.mentions.length +
    uses.inline.length +
    uses.cards.length +
    uses.characters.length +
    (uses.cover ? 1 : 0)
  );
}

/**
 * Every use of the file `assetId` taken out (`fileUsesDeleted`, the
 * shelf's delete of a file in use), by how each block uses it
 * (`fileUsesOf`): the free items and story entries MADE of it deleted,
 * the optional fields of those that only mention it dropped (a long
 * text's narration, a video's poster, a character's voice), a station's
 * card image of it cleared, the tour's cover of it taken off - one step,
 * so an undo brings them all back. A station a delete empties goes too when it is an automatic one
 * (`withoutEmptied`). Refused - unchanged - while a long text shows it
 * inside its words or a character of the tour is drawn with it; nothing
 * using it changes nothing.
 */
function fileUsesDelete(
  before: TourDocumentState,
  payload: { assetId: string; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const { assetId } = payload;
  const uses = fileUsesOf(before, assetId);
  if (uses.inline.length > 0 || uses.characters.length > 0) return before;
  let lists = { placed: [...before.placed], deleted: [...before.deleted] };
  const left: (string | undefined)[] = [];
  for (const found of documentObjects(before)) {
    const use = fileUseOf(found.object, assetId);
    if (use?.kind === "own") {
      lists = deleteObject(lists, found);
      left.push(found.object.station);
    } else if (use?.kind === "mention") {
      const object = withoutFields(found.object, use.fields);
      const station = object.station ?? homeOf(before, object.id);
      lists = {
        ...lists,
        placed: upsertPlaced(lists.placed, {
          object: station === undefined ? object : { ...object, station },
        }),
      };
    }
  }
  const mentioned = uses.mentions.length > 0;
  const frames = new Map<string, StationFrame>();
  for (const frame of allFrames(before)) {
    let next = frame;
    for (const story of tourStories(frame)) {
      for (const child of tourStoryChildrenBlocks(story.children)) {
        const use = fileUseOf(child, assetId);
        if (use?.kind === "own") {
          next = withoutStoryChild(next, child.id)?.frame ?? next;
        } else if (use?.kind === "mention") {
          next = withStoryBlock(next, withoutFields(child, use.fields));
        }
      }
    }
    if (next.image === assetId) next = withoutField(next, "image");
    if (next !== frame) frames.set(frame.id, next);
  }
  if (left.length === 0 && !mentioned && frames.size === 0 && !uses.cover) {
    return before;
  }
  return filesEdited(before, lists, frames, left, payload.what, {
    ...(uses.cover ? { details: withoutField(before.details, "cover") } : {}),
  });
}

/** One step of a file's edit across the tour (`fileUsesDelete`,
 *  `fileReplace`): the object lists `lists`, the station frames `frames`
 *  changed (by id), the stations `left` by a deleted item - an
 *  automatic one emptied goes (`withoutEmptied`) - and the tour's
 *  `details` when its cover changed. */
function filesEdited(
  before: TourDocumentState,
  lists: Pick<TourDocumentState, "placed" | "deleted">,
  frames: ReadonlyMap<string, StationFrame>,
  left: readonly (string | undefined)[],
  what: string,
  { details }: { readonly details?: TourDetailFields } = {},
): TourDocumentState {
  const listed =
    frames.size === 0
      ? before.stations
      : framesHolding(before, ...frames.keys()).map(
          (s) => frames.get(s.id) ?? s,
        );
  const after = { ...before, ...lists, stations: listed };
  const stations = withoutEmptied(after, [...left, ...frames.keys()]);
  return edited(
    before,
    {
      ...lists,
      stations,
      ...(frames.size === 0 ? {} : { framesRecorded: true }),
      ...(details === undefined ? {} : { details, detailsRecorded: true }),
    },
    what,
  );
}

/** What `fileReplaced` carries: the file `from` every use switches from,
 *  the file `to` it switches to, and for a video the poster made for
 *  `to` (an image the tour lists). */
export interface FileReplacedPayload {
  readonly from: string;
  readonly to: string;
  readonly poster?: string;
  readonly what: string;
}

/**
 * Every use of the file `from` switched to the file `to` (`fileReplaced`,
 * the shelf's "Replace everywhere"): the items made of it, the fields
 * that mention it (a narration, a poster, a voice), the pictures a long
 * text shows inside its words, a station's card image and the tour's
 * cover - one step, so an undo brings the old file back everywhere. A
 * free picture's inline record becomes the new file's. A video made of
 * `from` takes `poster`, or none, as one item's file change does
 * (`withBlockFile`): its old poster was a still of the old video.
 * Unchanged for a `to` the tour does not list or of another kind than
 * `from`, a `poster` that is no image the tour lists, for `from`
 * itself, for a file a character of the tour is drawn with, and when
 * nothing uses `from`.
 */
function fileReplace(
  before: TourDocumentState,
  { from, to, poster, what }: FileReplacedPayload,
): TourDocumentState {
  if (before.written === null || from === to) return before;
  const listed = [...before.addedAssets, ...before.written.assets];
  const old = listed.find((a) => a.id === from);
  const next = listed.find((a) => a.id === to);
  if (old === undefined || next === undefined || old.kind !== next.kind) {
    return before;
  }
  if (
    poster !== undefined &&
    !listed.some((a) => a.id === poster && a.kind === "image")
  ) {
    return before;
  }
  const uses = fileUsesOf(before, from);
  // A character declaration is not edited here: his file stays.
  if (uses.characters.length > 0) return before;
  /** `block` switched; a video made of `from` with the new poster. */
  const switchedOf = <B extends TourObject | TourBlock>(block: B): B | null => {
    const switched = withFileSwitched(block, from, to);
    if (switched === null || block.kind !== "video") return switched;
    return fileUseOf(block, from)?.kind === "own"
      ? (withBlockFile(switched, to, poster) ?? switched)
      : switched;
  };
  let placed = [...before.placed];
  let objectsSwitched = false;
  for (const found of documentObjects(before)) {
    const switched = switchedOf(found.object);
    if (switched === null) continue;
    objectsSwitched = true;
    const filed =
      switched.kind === "picture" && switched.image === to
        ? { ...switched, imageAsset: next }
        : switched;
    const station = filed.station ?? homeOf(before, filed.id);
    placed = upsertPlaced(placed, {
      object: station === undefined ? filed : { ...filed, station },
    });
  }
  const frames = new Map<string, StationFrame>();
  for (const frame of allFrames(before)) {
    let switchedFrame = frame;
    for (const story of tourStories(frame)) {
      for (const child of tourStoryChildrenBlocks(story.children)) {
        const switched = switchedOf(child);
        if (switched !== null)
          switchedFrame = withStoryBlock(switchedFrame, switched);
      }
    }
    if (switchedFrame.image === from)
      switchedFrame = { ...switchedFrame, image: to };
    if (switchedFrame !== frame) frames.set(frame.id, switchedFrame);
  }
  if (!objectsSwitched && frames.size === 0 && !uses.cover) return before;
  return filesEdited(
    before,
    { placed, deleted: before.deleted },
    frames,
    [],
    what,
    uses.cover ? { details: { ...before.details, cover: to } } : {},
  );
}

/** Whether the tour a reload opens holds every file `block` names: the
 *  one last written in place once that write arrived (`inPlaceAssets`: a
 *  write still running, or one that failed, does not count, and a
 *  download after it leaves it on disk), else the one opened here. */
function filesOnDisk(
  state: TourDocumentState,
  block: { readonly kind?: unknown },
): boolean {
  const held = new Set(
    state.save.inPlaceAssets ?? (state.opened?.assets ?? []).map((a) => a.id),
  );
  return tourBlockAssetIds(block).every((a) => held.has(a));
}

/** Whether `id` is a free item naming a file the tour a reload opens does
 *  not hold yet (`filesOnDisk`): it cannot go into a story until a save
 *  in place, or an open of the saved file, puts that file there - the
 *  move's `unsaved` refusal, which the tree's drag and the inspector ask
 *  before they offer a story. */
export function freeItemUnsaved(state: TourDocumentState, id: string): boolean {
  const manifest = manifestToWrite(state);
  const place = manifest === null ? null : tourChildPlace(manifest, id);
  if (place === null || place.story !== undefined) return false;
  const block = tourFreeBlocks(place.station).find((b) => b.id === id);
  return block !== undefined && !filesOnDisk(state, block);
}

/** What a move of the station item `id` (`childMoved`) would do, by the
 *  move rule (`station-children-moves.ts`) over the station as the next
 *  write carries it: the station after it, how many answers lost their
 *  jump and whether the item took its kind's world floor; nothing; or why
 *  not. One refusal more than the rule's: `unsaved`, a free item naming a
 *  file the tour a reload opens does not hold yet (`freeItemUnsaved`: a
 *  photo taken here, a file brought in, until a save in place). A
 *  story's entries are drafted in the station's frame, which a reload
 *  reads against that tour's files, so that frame would be lost. */
export function childMoveChange(
  state: TourDocumentState,
  id: string,
  to: ChildMoveTo,
):
  | {
      readonly kind: "moved";
      readonly stations: readonly TourStation[];
      readonly answers: number;
      readonly floored: boolean;
    }
  | { readonly kind: "unchanged" }
  | {
      readonly kind: "refused";
      readonly reason: Exclude<ChildMoveRefusal, "unchanged"> | "unsaved";
    } {
  const manifest = manifestToWrite(state);
  const place = manifest === null ? null : tourChildPlace(manifest, id);
  if (place === null) return { kind: "refused", reason: "missing" };
  if (to.place === "station") {
    // Onto another station: a free item there stays an object record, a
    // story stays in the frames, so a file a reload lacks loses nothing.
    const target = manifest?.stations.find((s) => s.id === to.station);
    if (target === undefined) return { kind: "refused", reason: "missing" };
    const across = movedToStation(place.station, target, id);
    if ("refused" in across) {
      return across.refused === "unchanged"
        ? { kind: "unchanged" }
        : { kind: "refused", reason: across.refused };
    }
    return {
      kind: "moved",
      stations: [across.from, across.to],
      answers: across.answers,
      floored: across.floored,
    };
  }
  const out = movedChild(place.station, id, to);
  if ("refused" in out) {
    return out.refused === "unchanged"
      ? { kind: "unchanged" }
      : { kind: "refused", reason: out.refused };
  }
  const leaving =
    place.story === undefined
      ? tourFreeBlocks(place.station).find((b) => b.id === id)
      : undefined;
  if (leaving !== undefined && !filesOnDisk(state, leaving)) {
    return { kind: "refused", reason: "unsaved" };
  }
  return {
    kind: "moved",
    stations: [out.station],
    answers: out.answers,
    floored: out.floored,
  };
}

/** `apply` applied to each of `items` over the state the one before left,
 *  folded into ONE step named `what` (a Paste of several things);
 *  `before` for an empty list and when any step changes nothing. */
function foldedSteps<T>(
  before: TourDocumentState,
  items: readonly T[],
  apply: (state: TourDocumentState, item: T) => TourDocumentState,
  what: string,
): TourDocumentState {
  // Checked through unknown: narrowing `items` itself would widen it to any.
  const list: unknown = items;
  if (!Array.isArray(list) || items.length === 0) return before;
  let after = before;
  for (const item of items) {
    const next = apply(after, item);
    if (next === after) return before;
    after = next;
  }
  return items.length === 1 ? after : edited(before, after, what);
}

/** Station items moved, each by `childMove` (`childrenMoved`, a Paste of
 *  a cut): ONE step; `before` when any move is refused. */
function childrenMove(
  before: TourDocumentState,
  payload: {
    readonly moves: readonly {
      readonly id: string;
      readonly to: ChildMoveTo;
    }[];
    readonly what: string;
  },
): TourDocumentState {
  const { what } = payload;
  return foldedSteps(
    before,
    payload.moves,
    (state, { id, to }) => childMove(state, { id, to, what }),
    what,
  );
}

/** A station item moved (`childMoved`), as one step: the station's frame
 *  takes its stories as the move leaves them; a free item leaving is
 *  deleted as an object (a tombstone for one the file holds), and one
 *  arriving is put as an object at the world place its pose in the
 *  station gives (a tombstone of its id withdrawn). */
function childMove(
  before: TourDocumentState,
  payload: { id: string; to: ChildMoveTo; what: string },
): TourDocumentState {
  const { id } = payload;
  const change = childMoveChange(before, id, payload.to);
  if (before.written === null || change.kind !== "moved") return before;
  const { stations } = change;
  const all = allFrames(before);
  const next = new Map<string, StationFrame>();
  for (const station of stations) {
    const frame = all.find((f) => f.id === station.id);
    if (frame === undefined) return before;
    next.set(frame.id, { ...frame, children: frameChildren(station) });
  }
  // The station whose free items hold the item after the move, if any.
  const holder = stations.find((s) =>
    tourFreeBlocks(s).some((b) => b.id === id),
  );
  const found = documentObjects(before).find((o) => o.object.id === id);
  let lists = { placed: [...before.placed], deleted: [...before.deleted] };
  if (found !== undefined && holder === undefined) {
    lists = deleteObject(lists, found);
  } else if (holder !== undefined) {
    const [at] = tourObjects({
      stations: [
        {
          ...holder,
          children: tourFreeBlocks(holder).filter((b) => b.id === id),
        },
      ],
      assets: manifestNow(before)?.assets ?? [],
    });
    if (at === undefined) return before;
    // A free item that stays free (onto another station) keeps its own
    // record, its new station and place aside (and what it keeps in the
    // station's frame, `station-points.ts`); one arriving from a story
    // is read from its block.
    // The folders it stands in are the ones it arrives in (none: a move
    // puts an item at a station's top).
    const object =
      found === undefined
        ? at
        : ({
            ...withoutField(found.object, "folder"),
            geo: at.geo,
            ...stationPointsOf(at),
            ...(at.station === undefined ? {} : { station: at.station }),
            ...(at.folder === undefined ? {} : { folder: at.folder }),
          } as TourObject);
    lists = {
      placed: upsertPlaced(lists.placed, { object }),
      deleted: lists.deleted.filter((d) => d !== id),
    };
  }
  const ids = [...next.keys()];
  const frames = framesHolding(before, ...ids).map((s) => next.get(s.id) ?? s);
  const placed = lists.placed;
  // The station an item left may be an automatic one it emptied.
  const left = ids.length > 1 ? ids[0] : undefined;
  return edited(
    before,
    {
      placed,
      deleted: lists.deleted,
      stations: withoutEmptied(
        { ...before, placed, deleted: lists.deleted, stations: frames },
        [left],
      ),
      framesRecorded: true,
    },
    payload.what,
  );
}

/** A station added at `at` (`stationAdded`), as one step: untitled (named
 *  by its place in the tour) and made by hand (`handMade`). */
function stationAdd(
  before: TourDocumentState,
  payload: { at: StationPoint; stationId: string; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  if (!isGlobePoint(payload.at) || !freeStationId(before, payload.stationId)) {
    return before;
  }
  const frame: StationFrame = automaticStationFrame(
    payload.stationId,
    payload.at,
  );
  return edited(
    before,
    {
      stations: [...before.stations, frame],
      handMade: [...before.handMade, payload.stationId],
      framesRecorded: true,
    },
    payload.what,
  );
}

/** A station deleted with its items (`stationDeleted`), as one step. */
function stationDelete(
  before: TourDocumentState,
  payload: { stationId: string; what: string },
): TourDocumentState {
  const { stationId } = payload;
  if (before.written === null) return before;
  if (stationDeleteRefusal(before, stationId) !== null) return before;
  let next = before;
  for (const found of documentObjects(before)) {
    if (found.object.station !== stationId) continue;
    const gone = deleteObject(next, found);
    next = { ...next, placed: gone.placed, deleted: gone.deleted };
  }
  const written = before.written.stations.some((s) => s.id === stationId);
  return edited(
    before,
    {
      placed: next.placed,
      deleted: next.deleted,
      stations: framesToList(before).filter((f) => f.id !== stationId),
      ...(written
        ? { deletedStations: [...before.deletedStations, stationId] }
        : {}),
      framesRecorded: true,
    },
    payload.what,
  );
}

/** The stations in a new order (`stationsReordered`), as one step. */
function stationsReorder(
  before: TourDocumentState,
  payload: { order: readonly string[]; what: string },
): TourDocumentState {
  const base = manifestNow(before);
  if (base === null) return before;
  const ids = base.stations.map((s) => s.id);
  const { order } = payload;
  if (
    order.length !== ids.length ||
    new Set(order).size !== order.length ||
    !order.every((id) => ids.includes(id)) ||
    order.every((id, i) => id === ids[i])
  ) {
    return before;
  }
  const frames = framesToList(before);
  const byId = new Map(frames.map((f) => [f.id, f]));
  const listed = new Set(order);
  return edited(
    before,
    {
      stations: [
        ...order.flatMap((id) => {
          const frame = byId.get(id);
          return frame === undefined ? [] : [frame];
        }),
        ...frames.filter((f) => !listed.has(f.id)),
      ],
      framesRecorded: true,
    },
    payload.what,
  );
}

/** A frame's plain folder (`folderSkeleton`: its folders, no blocks)
 *  under the new ids `renamed` gives it and its folders. */
function copiedFolder(
  folder: TourFolder,
  renamed: (id: string) => string,
): TourFolder {
  return {
    ...folder,
    id: renamed(folder.id),
    children: folder.children
      .filter(isTourFolder)
      .map((f) => copiedFolder(f, renamed)),
  };
}

/** `story` under the new ids `renamed` gives it and its children, its
 *  choices' gotos with them. */
function copiedStory(
  story: TourStory,
  renamed: (id: string) => string,
): TourStory {
  return {
    ...story,
    id: renamed(story.id),
    children: story.children.map((child): TourStoryChild => {
      const id = renamed(child.id);
      if (child.kind === "longText") return copiedNarration({ ...child, id });
      if (child.kind !== "choice") return { ...child, id };
      const options = child.options.map((option) =>
        option.goto === undefined
          ? option
          : { ...option, goto: renamed(option.goto) },
      );
      return { ...child, id, options };
    }),
  };
}

/** What `stationDuplicated` carries: the new ids are minted outside the
 *  reducer, the items' by the page (it copies their pictures first). */
interface StationDuplicatePayload {
  readonly stationId: string;
  readonly newStationId: string;
  /** A new id for EVERY child of the station, by its old id: its items,
   *  its stories and what they hold (child ids are unique across the
   *  tour). */
  readonly newItemIds: Readonly<Record<string, string>>;
  readonly createdAtIso: string;
  /** Where the copy stands; beside `after` when absent
   *  (`duplicateStationGeo`). */
  readonly geo?: QrGeoPose;
  /** The station the copy follows in the tour's order and stands beside
   *  (a Paste); the original when absent (a Duplicate). */
  readonly after?: string;
  readonly what: string;
}

/** A station copied beside itself with its items (`stationDuplicated`),
 *  as one step. */
function stationDuplicate(
  before: TourDocumentState,
  payload: StationDuplicatePayload,
): TourDocumentState {
  if (before.written === null) return before;
  // The copy follows its original. An original the frames do not list
  // back (`framesToList`: an emptied automatic station, which the next
  // write leaves out) stays unlisted, and the copy takes its place:
  // listed back it would order the items moved out of it ahead of their
  // new station's own, which a reload from the draft does not.
  const all = allFrames(before);
  const frame = all.find((s) => s.id === payload.stationId);
  const anchor =
    payload.after === undefined
      ? frame
      : all.find((s) => s.id === payload.after);
  const frames = before.stations.some((s) => s.id === payload.stationId)
    ? before.stations
    : framesToList(before);
  if (
    frame === undefined ||
    anchor === undefined ||
    !freeStationId(before, payload.newStationId)
  ) {
    return before;
  }
  const items = documentObjects(before)
    .map((o) => o.object)
    .filter((o) => o.station === frame.id);
  const newIds = items.map((o) => payload.newItemIds[o.id]);
  const storyIds = tourStationChildIds(frame).map(
    (id) => payload.newItemIds[id],
  );
  const minted = [...newIds, ...storyIds];
  if (
    minted.some((id) => id === undefined || !freeObjectId(before, id)) ||
    new Set(minted).size !== minted.length
  ) {
    return before;
  }
  const renamed = (id: string): string => payload.newItemIds[id] ?? id;
  const geo = payload.geo ?? duplicateStationGeo(anchor);
  if (!isGlobePoint(geo)) return before;
  // A card image of a free image asset (`freeImageAssets`) stays valid on
  // the copy; one of the station's own photo names a photo it does not hold.
  const keepsImage =
    frame.image !== undefined &&
    freeImageAssets(before).some((a) => a.id === frame.image);
  const copy: StationFrame = {
    ...(keepsImage ? frame : withoutField(frame, "image")),
    id: payload.newStationId,
    geo,
    title: copyTitle(shownTitle(before, frame)),
    // Its stories and plain folders copied under their new ids; its items
    // follow below, each into its folder's copy.
    children: frame.children.flatMap((child): TourStationChild[] => {
      if (isStory(child)) return [copiedStory(child, renamed)];
      return isTourFolder(child) ? [copiedFolder(child, renamed)] : [];
    }),
  };
  let placed = before.placed;
  for (const [i, item] of items.entries()) {
    const id = newIds[i];
    if (id === undefined) return before;
    const copied = copiedObject(
      item,
      {
        id,
        createdAtIso: payload.createdAtIso,
        geo: rigidlyMoved(item.geo, frame.geo, geo),
        station: copy.id,
      },
      before.addedAssets,
    );
    placed = upsertPlaced(placed, {
      object:
        item.folder === undefined
          ? copied
          : { ...copied, folder: item.folder.map(renamed) },
    });
  }
  const listed = new Set(frames.map((f) => f.id));
  const at = listed.has(anchor.id)
    ? frames.findIndex((f) => f.id === anchor.id) + 1
    : all.slice(0, all.indexOf(anchor)).filter((f) => listed.has(f.id)).length;
  return edited(
    before,
    {
      placed,
      stations: [...frames.slice(0, at), copy, ...frames.slice(at)],
      framesRecorded: true,
    },
    payload.what,
  );
}

/** Copied stations pasted (`stationsPasted`), each by `stationDuplicate`
 *  after its `after`: ONE step; none when any copy cannot be made. */
function stationsPaste(
  before: TourDocumentState,
  payload: {
    readonly copies: readonly Omit<StationDuplicatePayload, "what">[];
    readonly what: string;
  },
): TourDocumentState {
  const { what } = payload;
  return foldedSteps(
    before,
    payload.copies,
    (state, copy) => stationDuplicate(state, { ...copy, what }),
    what,
  );
}

/** An item copied beside itself in its station (`objectDuplicated`). */
function objectDuplicate(
  before: TourDocumentState,
  payload: {
    id: string;
    newId: string;
    createdAtIso: string;
    geo?: QrGeoPose;
    what: string;
  },
): TourDocumentState {
  const found = documentObjects(before).find((o) => o.object.id === payload.id);
  const station = found?.object.station;
  if (found === undefined || station === undefined) return before;
  if (!freeObjectId(before, payload.newId)) return before;
  const copy = copiedObject(
    found.object,
    {
      id: payload.newId,
      createdAtIso: payload.createdAtIso,
      geo: payload.geo ?? duplicateItemGeo(found.object.geo),
      station,
    },
    before.addedAssets,
  );
  if (!objectFits(before, copy)) return before;
  return putObject(before, copy, payload.what);
}

/** Items set to the given altitudes (`itemsGrounded`), as one step. They stand
 *  on the ground then, so none keeps one it was pushed into; one whose height
 *  was typed keeps or leaves it as in any move by hand (`posedInGround`). */
function itemsGround(
  before: TourDocumentState,
  payload: {
    items: readonly HeightEdit[];
    what: string;
  },
): TourDocumentState {
  if (before.written === null) return before;
  const objects = new Map(
    documentObjects(before).map((o) => [o.object.id, o.object]),
  );
  const stations = () => manifestToWrite(before)?.stations ?? [];
  let placed = before.placed;
  for (const item of payload.items) {
    const { id, alt } = item;
    const object = objects.get(id);
    if (object === undefined || !Number.isFinite(alt)) return before;
    if (keepsHeight(object, item)) continue;
    const geo = { ...object.geo, alt };
    const at =
      item.byHand === true
        ? posedInGround(object, geo, itemScale(stations(), object))
        : withGround({ ...object, geo }, null);
    if (!objectFits(before, at)) return before;
    placed = upsertPlaced(placed, { object: at });
  }
  if (placed === before.placed) return before;
  return edited(before, { placed }, payload.what);
}

/** What `folderMoved` carries: a plain folder's new pose in its holder
 *  (its station, or the folder around it). */
interface FolderMovePayload {
  readonly stationId: string;
  readonly folderId: string;
  readonly pose: TourLocalPose;
  readonly what: string;
}

/** A local pose as the format reads it (`parseTourLocalPose`: offsets
 *  within the sanity bound, a unit rotation), or null. */
function readPose(pose: TourLocalPose): TourLocalPose | null {
  try {
    return parseTourLocalPose(pose, "pose", (message) => {
      throw new Error(message);
    });
  } catch {
    return null;
  }
}

/** What `folderScaled` carries: a plain folder's new scale. */
interface FolderScalePayload {
  readonly stationId: string;
  readonly folderId: string;
  readonly scale: number;
  readonly what: string;
}

/**
 * A plain folder moved to `pose` in its holder (`folderMoved`), as one
 * step: its items move rigidly with it, so each keeps its pose in the
 * folder (`folderReframe`). `before` for a pose the format would refuse
 * or an unchanged pose.
 */
function folderMove(
  before: TourDocumentState,
  payload: FolderMovePayload,
): TourDocumentState {
  const pose = readPose(payload.pose);
  if (pose === null) return before;
  return folderReframe(
    before,
    payload,
    (old) => (sameJson(old.pose ?? null, pose) ? null : { ...old, pose }),
    true,
  );
}

/**
 * A plain folder given the scale `scale` (`folderScaled`), as one step:
 * its whole group grows about its origin, so each item keeps its pose in
 * the folder and stands, and is drawn, that much further out and larger
 * (`folderReframe`). A scale of 1 is written as none. `before` for a
 * scale out of the format's bounds or an unchanged one.
 */
function folderScale(
  before: TourDocumentState,
  payload: FolderScalePayload,
): TourDocumentState {
  const { scale } = payload;
  if (!(scale >= TOUR_FOLDER_MIN_SCALE && scale <= TOUR_FOLDER_MAX_SCALE)) {
    return before;
  }
  return folderReframe(before, payload, (old) => {
    if ((old.scale ?? 1) === scale) return null;
    const { scale: _was, ...rest } = old;
    return scale === 1 ? rest : { ...rest, scale };
  });
}

/** What `folderPivotCentred` carries: the plain folder whose pivot goes
 *  to its items' centre. */
interface FolderPivotPayload {
  readonly stationId: string;
  readonly folderId: string;
  readonly what: string;
}

/** A folder's pose when it writes none: at its holder's origin, unturned. */
const NO_FOLDER_POSE: TourLocalPose = {
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};

/** Where a plain folder's pivot goes to stand at its items' centre, with
 *  what moving it there needs; null for a station or folder the tour
 *  lacks, a folder with no items, or a centre the format would refuse. */
function centredPivot(
  before: TourDocumentState,
  payload: Pick<FolderPivotPayload, "stationId" | "folderId">,
) {
  if (before.written === null) return null;
  const frame = before.stations.find((s) => s.id === payload.stationId);
  if (frame === undefined) return null;
  const chain = folderChains(frame).get(payload.folderId);
  const old = chain?.at(-1);
  if (chain === undefined || old === undefined) return null;
  const members = documentObjects(before)
    .map(({ object }) => object)
    .filter(
      (object) =>
        object.station === frame.id &&
        object.folder?.includes(payload.folderId) === true,
    );
  if (members.length === 0) return null;
  const was = old.pose ?? NO_FOLDER_POSE;
  // The centroid in the frame holding the folder (its station, or the
  // folder around it).
  const centre = decomposeTourFolderPath(chain.slice(0, -1), {
    position: groupCentre(members, frame),
    rotation: [0, 0, 0, 1],
  }).position;
  const pose = readPose({
    ...was,
    position: [centre[0] ?? 0, was.position[1] ?? 0, centre[2] ?? 0],
  });
  if (pose === null) return null;
  return { frame, old, members, was, pose };
}

/** Whether a plain folder's pivot stands at its items' centre already,
 *  so that `folderPivotCentred` is no step for that reason and not for
 *  another (a centre the format would refuse). */
export function folderPivotIsCentred(
  state: TourDocumentState,
  stationId: string,
  folderId: string,
): boolean {
  const target = centredPivot(state, { stationId, folderId });
  return target !== null && sameJson(target.pose.position, target.was.position);
}

/**
 * A plain folder's pivot moved to the centre of the items it holds (at
 * any depth), on the ground plane of its holder: its north and east go
 * to their centroid, its height, heading and scale stay
 * (`folderPivotCentred`), as one step. Unlike a move, nothing else moves:
 * every item it holds is written where it stands, and each folder
 * directly inside it gets the pose that keeps it where it stood. `before`
 * for a station or folder it lacks, a folder with no items, a pivot
 * already there, or a pose the format would refuse.
 */
function folderPivotCentre(
  before: TourDocumentState,
  payload: FolderPivotPayload,
): TourDocumentState {
  const target = centredPivot(before, payload);
  if (target === null) return before;
  const { frame, old, members, was, pose } = target;
  if (sameJson(pose.position, was.position)) return before;
  const pivoted: TourFolder = { ...old, pose };
  const children: TourFolder["children"][number][] = [];
  for (const child of old.children) {
    if (!isTourFolder(child)) {
      children.push(child);
      continue;
    }
    // Where it stood in the folder's holder, put back in the moved folder.
    const kept = readPose(
      decomposeTourFolderPath(
        [pivoted],
        composeTourFolderPath([old], child.pose ?? NO_FOLDER_POSE),
      ),
    );
    if (kept === null) return before;
    children.push({ ...child, pose: kept });
  }
  const moved: StationFrame = {
    ...frame,
    children: withFolder(frame.children, payload.folderId, () => ({
      ...pivoted,
      children,
    })),
  };
  const nextChains = folderChains(moved);
  let placed = before.placed;
  for (const object of members) {
    const inFolder = decomposeTourFolderPath(
      folderChainOf(object, nextChains),
      localPoseOf(object.geo, frame.geo),
    );
    if (!withinFolderBound(inFolder.position)) return before;
    // Written where it stands: a written item would otherwise follow the
    // folder's new pivot.
    placed = upsertPlaced(placed, { object });
  }
  return edited(
    before,
    {
      placed,
      stations: before.stations.map((s) => (s.id === frame.id ? moved : s)),
      framesRecorded: true,
    },
    payload.what,
  );
}

/**
 * A plain folder of `payload`'s station changed by `change` (its pose or
 * its scale; null: no change), as one step: its items keep their poses in
 * it. Its written items follow by themselves (a frame's folder holds
 * their poses in it, `withWrittenBlocks`); those this page holds an entry
 * for are moved with it, each through the old and the new folders.
 * `byHand`: raised, they come out of the ground (`posedInGround`), and one
 * whose depth that changes gets an entry, for no frame holds a depth.
 * `before` for a station or folder it lacks, no change, or a change that
 * would take any of its items beyond its station's bound.
 */
function folderReframe(
  before: TourDocumentState,
  payload: {
    readonly stationId: string;
    readonly folderId: string;
    readonly what: string;
  },
  change: (old: TourFolder) => TourFolder | null,
  byHand = false,
): TourDocumentState {
  if (before.written === null) return before;
  const frame = before.stations.find((s) => s.id === payload.stationId);
  if (frame === undefined) return before;
  const chains = folderChains(frame);
  const old = chains.get(payload.folderId)?.at(-1);
  if (old === undefined) return before;
  const next = change(old);
  if (next === null) return before;
  const moved: StationFrame = {
    ...frame,
    children: withFolder(frame.children, payload.folderId, () => next),
  };
  const nextChains = folderChains(moved);
  const pending = new Set(before.placed.map((p) => p.object.id));
  const stations = manifestToWrite(before)?.stations ?? [];
  let placed = before.placed;
  for (const { object } of documentObjects(before)) {
    if (
      object.station !== frame.id ||
      object.folder?.includes(payload.folderId) !== true
    ) {
      continue;
    }
    const inStation = localPoseOf(object.geo, frame.geo);
    const local = composeTourFolderPath(
      folderChainOf(object, nextChains),
      decomposeTourFolderPath(folderChainOf(object, chains), inStation),
    );
    const geo = itemGeoPose(local, frame.geo);
    const carried = byHand
      ? posedInGround(object, geo, itemScale(stations, object))
      : { ...object, geo };
    if (!fitsStation(carried.geo, frame.id, [moved])) return before;
    if (pending.has(object.id) || carried.groundM !== object.groundM)
      placed = upsertPlaced(placed, { object: carried });
  }
  return edited(
    before,
    {
      placed,
      stations: before.stations.map((s) => (s.id === frame.id ? moved : s)),
      framesRecorded: true,
    },
    payload.what,
  );
}

/** A station's frame `frame` with its folder tree changed, and the
 *  objects `lists` holds, as one step; `before` when `frame`'s station
 *  is not one the document lists. */
function foldersEdited(
  before: TourDocumentState,
  frame: StationFrame,
  lists: { placed: readonly EditEntry[]; deleted: readonly string[] },
  what: string,
): TourDocumentState {
  const frames = framesHolding(before, frame.id).map((s) =>
    s.id === frame.id ? frame : s,
  );
  if (!frames.some((s) => s.id === frame.id)) return before;
  const placed = [...lists.placed];
  const deleted = [...lists.deleted];
  return edited(
    before,
    {
      placed,
      deleted,
      stations: withoutEmptied(
        { ...before, placed, deleted, stations: frames },
        [frame.id],
      ),
      framesRecorded: true,
    },
    what,
  );
}

/** The frame of `stationId` as the document has it (listed or not). */
function frameOf(
  state: TourDocumentState,
  stationId: string,
): StationFrame | undefined {
  return allFrames(state).find((f) => f.id === stationId);
}

/** `object` naming the folders `path` (outermost first), or none. */
function inFolders(object: TourObject, path: readonly string[]): TourObject {
  const rest = withoutField(object, "folder");
  return path.length === 0 ? rest : { ...rest, folder: [...path] };
}

/** Whether a pose in a folder at `position` is within the format's
 *  bound of an item in its holder (`TOUR_ITEM_MAX_OFFSET_M` per axis). */
function withinFolderBound(position: readonly number[]): boolean {
  return position.every((v) => Math.abs(v) <= TOUR_ITEM_MAX_OFFSET_M);
}

/** The centroid of `objects` in `frame`, where a new folder of them
 *  stands (`folderGroup`). */
function groupCentre(
  objects: readonly TourObject[],
  frame: StationFrame,
): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  for (const object of objects) {
    const at = localPoseOf(object.geo, frame.geo).position;
    for (const i of [0, 1, 2] as const) sum[i] += at[i];
  }
  const n = Math.max(1, objects.length);
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

/**
 * Why the items `ids` cannot be grouped in a new folder (`folderGrouped`),
 * or null when they can: they must be items of one station (a story, an
 * unknown id or a second station is `notHere`), none may stand in a
 * folder already - the editor groups one level deep (`oneLevel`) - and
 * each must stand within the format's bound of the new folder at their
 * centroid (`tooFar`).
 */
export function groupRefusal(
  state: TourDocumentState,
  ids: readonly string[],
): FolderRefusal | null {
  const objects = new Map(
    documentObjects(state).map((o) => [o.object.id, o.object]),
  );
  const found = ids.map((id) => objects.get(id));
  if (found.length === 0 || new Set(ids).size !== ids.length) return "notHere";
  const stations = new Set(found.map((o) => o?.station));
  if (found.includes(undefined) || stations.size !== 1) return "notHere";
  if (found.some((o) => o?.folder !== undefined)) return "oneLevel";
  const items = found.filter((o): o is TourObject => o !== undefined);
  const stationId = items[0]?.station;
  const frame = stationId === undefined ? undefined : frameOf(state, stationId);
  if (frame === undefined) return "notHere";
  const centre = groupCentre(items, frame);
  const far = items.some((o) => {
    const at = localPoseOf(o.geo, frame.geo).position;
    return !withinFolderBound(at.map((v, i) => v - (centre[i] ?? 0)));
  });
  return far ? "tooFar" : null;
}

/**
 * Why the items `ids` cannot move into the plain folder `folderId` of
 * their station, or out of their folders (`folderId` null)
 * (`objectsFoldered`), or null when they can: an unknown item, or a
 * folder its station lacks, is `notHere`; a pose in the folder past the
 * format's bound is `tooFar`. An item already there is no refusal (the
 * move leaves it).
 */
export function objectsFolderRefusal(
  state: TourDocumentState,
  ids: readonly string[],
  folderId: string | null,
): FolderRefusal | null {
  const objects = new Map(
    documentObjects(state).map((o) => [o.object.id, o.object]),
  );
  for (const id of ids) {
    const object = objects.get(id);
    const frame =
      object?.station === undefined
        ? undefined
        : frameOf(state, object.station);
    if (object === undefined || frame === undefined) return "notHere";
    const chain = folderId === null ? [] : folderChains(frame).get(folderId);
    if (chain === undefined) return "notHere";
    const local = decomposeTourFolderPath(
      chain,
      localPoseOf(object.geo, frame.geo),
    );
    if (!withinFolderBound(local.position)) return "tooFar";
  }
  return null;
}

/**
 * Why the plain folder `folderId` of the station `stationId` cannot be
 * taken apart (`folderUngrouped`), or null when it can: a folder the
 * station lacks is `gone`; a folder or an item it lifts into its holder
 * past the format's bound there is `tooFar` (each pose within the bound
 * in the removed folder can sum past it in the holder, with nested
 * folders a file may carry).
 */
export function ungroupRefusal(
  state: TourDocumentState,
  stationId: string,
  folderId: string,
): FolderRefusal | null {
  const frame = frameOf(state, stationId);
  if (frame === undefined || !folderChains(frame).has(folderId)) {
    return "gone";
  }
  const lifted = withoutFolder(frame.children, folderId, true);
  const chains = folderChains({ children: lifted });
  for (const chain of chains.values()) {
    const pose = chain.at(-1)?.pose;
    if (pose !== undefined && !withinFolderBound(pose.position)) {
      return "tooFar";
    }
  }
  for (const { object } of documentObjects(state)) {
    if (object.station !== frame.id || !object.folder?.includes(folderId)) {
      continue;
    }
    const kept = inFolders(
      object,
      object.folder.filter((id) => id !== folderId),
    );
    const local = decomposeTourFolderPath(
      folderChainOf(kept, chains),
      localPoseOf(object.geo, frame.geo),
    );
    if (!withinFolderBound(local.position)) return "tooFar";
  }
  return null;
}

/**
 * Why dropping `dragged` onto `onto` (the tree's drag) is not possible, or
 * null when the folder actions take it: a story never goes into a folder,
 * a folder never into a story, into itself or a folder inside it, nor
 * into another folder (one level deep), and an item only into a folder
 * of its own station.
 */
export function folderDropRefusal(
  state: TourDocumentState,
  dragged: { readonly kind: "item" | "folder" | "story"; readonly id: string },
  onto: { readonly kind: "folder" | "story" | "station"; readonly id: string },
): FolderRefusal | null {
  if (dragged.kind === "story") {
    return onto.kind === "folder" ? "storyIntoFolder" : null;
  }
  if (onto.kind === "story") {
    return dragged.kind === "folder" ? "folderIntoStory" : null;
  }
  if (dragged.kind === "folder") {
    if (onto.kind !== "folder") return null;
    const frame = allFrames(state).find((f) => folderChains(f).has(dragged.id));
    const chain = frame && folderChains(frame).get(onto.id);
    if (chain?.some((f) => f.id === dragged.id) === true) {
      return "folderIntoItself";
    }
    return "oneLevel";
  }
  if (onto.kind !== "folder") return null;
  const item = documentObjects(state).find((o) => o.object.id === dragged.id);
  const frame =
    item?.object.station === undefined
      ? undefined
      : frameOf(state, item.object.station);
  return frame !== undefined && folderChains(frame).has(onto.id)
    ? null
    : "notHere";
}

/** What `folderGrouped` carries: the new folder's id is minted outside
 *  the reducer. */
interface FolderGroupPayload {
  readonly folderId: string;
  readonly title: string;
  readonly ids: readonly string[];
  readonly what: string;
}

/**
 * Items of one station grouped in a new plain folder (`folderGrouped`),
 * as one step: the folder stands at their centroid, turned like the
 * station (yaw 0), titled by the creator, and every item keeps its place
 * in the world. Refused (`groupRefusal`, a taken id, a title the format
 * refuses): the same state.
 */
function folderGroup(
  before: TourDocumentState,
  payload: FolderGroupPayload,
): TourDocumentState {
  if (before.written === null) return before;
  const title = folderTitle(payload.title);
  if (
    title === null ||
    !freeObjectId(before, payload.folderId) ||
    groupRefusal(before, payload.ids) !== null
  ) {
    return before;
  }
  const objects = documentObjects(before)
    .map((o) => o.object)
    .filter((o) => payload.ids.includes(o.id));
  const stationId = objects[0]?.station;
  const frame =
    stationId === undefined ? undefined : frameOf(before, stationId);
  if (frame === undefined) return before;
  const folder: TourFolder = {
    id: payload.folderId,
    kind: "folder",
    title,
    pose: { position: groupCentre(objects, frame), rotation: [0, 0, 0, 1] },
    children: [],
  };
  let placed = before.placed;
  for (const object of objects) {
    placed = upsertPlaced(placed, {
      object: inFolders(object, [payload.folderId]),
    });
  }
  return foldersEdited(
    before,
    { ...frame, children: withFolderAdded(frame.children, folder) },
    { placed, deleted: before.deleted },
    payload.what,
  );
}

/** A plain folder of a station, as the folder actions name it. */
interface FolderAt {
  readonly stationId: string;
  readonly folderId: string;
}

/**
 * Plain folders taken apart (`folderUngrouped`: the tree's picked folders
 * together), as ONE step: each one's items and its own folders go to its
 * holder (the station, or the folder around it), each kept where it
 * stands in the world, in the order given. No folder, a folder named
 * twice, or any one the chain refuses (`ungroupOne`): the same state -
 * all of them or none.
 */
function folderUngroup(
  before: TourDocumentState,
  payload: { folders: readonly FolderAt[]; what: string },
): TourDocumentState {
  const { folders, what } = payload;
  const ids = folders.map((f) => f.folderId);
  if (ids.length === 0 || new Set(ids).size !== ids.length) return before;
  let after = before;
  for (const folder of folders) {
    const next = ungroupOne(after, { ...folder, what });
    if (next === after) return before;
    after = next;
  }
  if (folders.length === 1) return after;
  return edited(
    before,
    {
      placed: after.placed,
      deleted: after.deleted,
      stations: after.stations,
      framesRecorded: true,
    },
    what,
  );
}

/**
 * One plain folder taken apart, as one step: its items and its own
 * folders go to its holder (the station, or the folder around it), each
 * kept where it stands in the world. An unknown station or folder, or one
 * `ungroupRefusal` refuses (a pose lifted past the format's bound): the
 * same state.
 */
function ungroupOne(
  before: TourDocumentState,
  payload: FolderAt & { readonly what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const frame = frameOf(before, payload.stationId);
  if (
    frame === undefined ||
    ungroupRefusal(before, payload.stationId, payload.folderId) !== null
  ) {
    return before;
  }
  let placed = before.placed;
  for (const { object } of documentObjects(before)) {
    if (
      object.station !== frame.id ||
      !object.folder?.includes(payload.folderId)
    ) {
      continue;
    }
    placed = upsertPlaced(placed, {
      object: inFolders(
        object,
        object.folder.filter((id) => id !== payload.folderId),
      ),
    });
  }
  return foldersEdited(
    before,
    {
      ...frame,
      children: withoutFolder(frame.children, payload.folderId, true),
    },
    { placed, deleted: before.deleted },
    payload.what,
  );
}

/**
 * Items moved into the plain folder `folderId` of their station, or out
 * of their folders to the station's top (`folderId` null)
 * (`objectsFoldered`), as one step: each keeps its place in the world,
 * and takes the pose in its new folder that puts it there. Refused (the
 * same state): an unknown item, a folder its station lacks, a pose in the
 * folder past the format's bound, or no item that changes folder.
 */
function objectsFolder(
  before: TourDocumentState,
  payload: { ids: readonly string[]; folderId: string | null; what: string },
): TourDocumentState {
  if (
    before.written === null ||
    objectsFolderRefusal(before, payload.ids, payload.folderId) !== null
  ) {
    return before;
  }
  const objects = new Map(
    documentObjects(before).map((o) => [o.object.id, o.object]),
  );
  let placed = before.placed;
  for (const id of payload.ids) {
    const object = objects.get(id);
    const frame =
      object?.station === undefined
        ? undefined
        : frameOf(before, object.station);
    if (object === undefined || frame === undefined) return before;
    const chain =
      payload.folderId === null
        ? []
        : folderChains(frame).get(payload.folderId);
    if (chain === undefined) return before;
    const path = chain.map((f) => f.id);
    if (sameJson(object.folder ?? [], path)) continue;
    placed = upsertPlaced(placed, { object: inFolders(object, path) });
  }
  if (placed === before.placed) return before;
  return edited(before, { placed }, payload.what);
}

/** A plain folder's title changed (`folderRenamed`), as one step; the
 *  same state for an unknown folder, a title the format refuses or the
 *  same title. */
function folderRename(
  before: TourDocumentState,
  payload: { stationId: string; folderId: string; title: string; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const frame = frameOf(before, payload.stationId);
  const title = folderTitle(payload.title);
  const folder = frame && folderChains(frame).get(payload.folderId)?.at(-1);
  if (frame === undefined || folder === undefined || title === null) {
    return before;
  }
  if (folder.title === title) return before;
  return foldersEdited(
    before,
    {
      ...frame,
      children: withFolder(frame.children, payload.folderId, (f) => ({
        ...f,
        title,
      })),
    },
    { placed: before.placed, deleted: before.deleted },
    payload.what,
  );
}

/**
 * A plain folder at the top of its station put at `index` among the
 * station's top-level plain folders (`folderReordered`, the tree's drag
 * of a folder row), as one step; nothing moves in the world. The same
 * state for an unknown station or folder, a folder inside another, an
 * index that is no whole number from 0 to the last folder, or its own
 * place.
 */
function folderReorder(
  before: TourDocumentState,
  payload: { stationId: string; folderId: string; index: number; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const frame = frameOf(before, payload.stationId);
  if (frame === undefined) return before;
  const folders = frame.children.filter(isTourFolder);
  const from = folders.findIndex((f) => f.id === payload.folderId);
  const { index } = payload;
  const moving = folders[from];
  if (
    moving === undefined ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= folders.length ||
    index === from
  ) {
    return before;
  }
  const order = folders.filter((f) => f !== moving);
  order.splice(index, 0, moving);
  let next = 0;
  const children = frame.children.map((child) =>
    isTourFolder(child) ? (order[next++] ?? child) : child,
  );
  return foldersEdited(
    before,
    { ...frame, children },
    { placed: before.placed, deleted: before.deleted },
    payload.what,
  );
}

/** A plain folder deleted with everything in it (`folderDeleted`), as
 *  one step: its items (a written one gets a tombstone) and its own
 *  folders. The page asks first. An unknown station or folder: the same
 *  state. */
function folderDelete(
  before: TourDocumentState,
  payload: { stationId: string; folderId: string; what: string },
): TourDocumentState {
  if (before.written === null) return before;
  const frame = frameOf(before, payload.stationId);
  if (frame === undefined || !folderChains(frame).has(payload.folderId)) {
    return before;
  }
  let lists: { placed: EditEntry[]; deleted: string[] } = {
    placed: [...before.placed],
    deleted: [...before.deleted],
  };
  for (const found of documentObjects(before)) {
    if (
      found.object.station === frame.id &&
      found.object.folder?.includes(payload.folderId) === true
    ) {
      lists = deleteObject(lists, found);
    }
  }
  return foldersEdited(
    before,
    {
      ...frame,
      children: withoutFolder(frame.children, payload.folderId, false),
    },
    lists,
    payload.what,
  );
}

/** What `folderDuplicated` carries: the new ids are minted outside the
 *  reducer, by the page (it copies the pictures of the folder's photos
 *  under them first). */
interface FolderDuplicatePayload extends FolderAt {
  /** A new id for the folder, for every folder inside it and for every
   *  item it holds at any depth, by its old id (ids are unique across the
   *  tour). */
  readonly newIds: Readonly<Record<string, string>>;
  readonly createdAtIso: string;
  readonly what: string;
}

/** The ids of `folder` and of every folder inside it, outermost first. */
function folderIdsIn(folder: TourFolder): string[] {
  return [
    folder.id,
    ...folder.children.filter(isTourFolder).flatMap(folderIdsIn),
  ];
}

/**
 * A plain folder copied beside itself with everything it holds
 * (`folderDuplicated`), as one step: the copy follows its original in
 * its holder, titled as a copy, its origin standing
 * `ITEM_DUPLICATE_OFFSET_M` east of the original's (where an item's copy
 * stands), turned and scaled as it is; the folders inside it and its
 * items are copied under their new ids, each item standing in the copy
 * as its original stands in the folder (`copiedObject`: a photo under its
 * own new asset). The same state for an unknown station or folder, a
 * missing, taken or repeated new id, an origin the format would refuse,
 * and a copy whose item would stand past its station's bound.
 */
function folderDuplicate(
  before: TourDocumentState,
  payload: FolderDuplicatePayload,
  shiftM = 0,
): TourDocumentState {
  const source = folderCopySource(before, payload);
  if (source === null) return before;
  const { frame, chain, old, renamed } = source;
  // The copy's origin: the original's, in the world, moved east as an
  // item's copy is; back in the copy's holder (the original's), turned as
  // the original is.
  const holders = chain.slice(0, -1);
  const was = old.pose ?? NO_FOLDER_POSE;
  const origin = itemGeoPose(composeTourFolderPath(holders, was), frame.geo);
  const pose = readPose({
    ...was,
    position: decomposeTourFolderPath(
      holders,
      localPoseOf(eastOf(duplicateItemGeo(origin), shiftM), frame.geo),
    ).position,
  });
  if (pose === null) return before;
  const copy = folderCopyOf(old, pose, renamed);
  return withFolderCopy(
    before,
    source,
    {
      ...frame,
      children: withFolderAfter(frame.children, payload.folderId, copy),
    },
    (held) => held.map(renamed),
    payload,
  );
}

/** What copying the plain folder `payload` names needs: its station's
 *  frame, its chain of folders (outermost first, it last), the items it
 *  holds at any depth, and the renaming of it, its folders and its items
 *  under the new ids. Null for an unwritten tour, an unknown station or
 *  folder, and a missing, taken or repeated new id. */
interface FolderCopySource {
  readonly frame: StationFrame;
  readonly chain: readonly TourFolder[];
  readonly old: TourFolder;
  readonly items: readonly TourObject[];
  readonly renamed: (id: string) => string;
}

function folderCopySource(
  before: TourDocumentState,
  payload: FolderDuplicatePayload,
): FolderCopySource | null {
  if (before.written === null) return null;
  const frame = frameOf(before, payload.stationId);
  const chain = frame && folderChains(frame).get(payload.folderId);
  const old = chain?.at(-1);
  if (frame === undefined || chain === undefined || old === undefined) {
    return null;
  }
  const items = documentObjects(before)
    .map((o) => o.object)
    .filter(
      (o) =>
        o.station === frame.id && o.folder?.includes(payload.folderId) === true,
    );
  const copied = [...folderIdsIn(old), ...items.map((o) => o.id)];
  const minted = copied.map((id) => payload.newIds[id]);
  if (
    minted.some((id) => id === undefined || !freeObjectId(before, id)) ||
    new Set(minted).size !== minted.length
  ) {
    return null;
  }
  // Only the copied folders and items are renamed: a new id offered for
  // anything else (a folder above the copied one) is ignored, so no copy
  // names a folder the tour lacks.
  const copiedSet = new Set(copied);
  const renamed = (id: string): string =>
    copiedSet.has(id) ? (payload.newIds[id] ?? id) : id;
  return { frame, chain, old, items, renamed };
}

/** The copy of the plain folder `old` at `pose`, under the new ids
 *  `renamed` gives, titled as a copy (an untitled one stays untitled). */
function folderCopyOf(
  old: TourFolder,
  pose: TourLocalPose,
  renamed: (id: string) => string,
): TourFolder {
  return {
    ...copiedFolder(old, renamed),
    pose,
    ...(old.title === undefined
      ? {}
      : { title: copyTitle(old.title, TOUR_FOLDER_TITLE_RULE.max) }),
  };
}

/** The folder copy written: the frame `next` (the station that takes the
 *  copy, with it among its folders) and a copy of each of the source's
 *  items in it, under its new id, in the folders `pathOf` gives its own,
 *  standing in its folder as its original stands in its own
 *  (`copiedObject`: a photo under its own new asset); one step. The same
 *  state when a copy would stand past its station's bound. */
function withFolderCopy(
  before: TourDocumentState,
  source: FolderCopySource,
  next: StationFrame,
  pathOf: (held: readonly string[]) => string[],
  payload: { readonly createdAtIso: string; readonly what: string },
): TourDocumentState {
  const { frame, items, renamed } = source;
  const chains = folderChains(frame);
  const nextChains = folderChains(next);
  let placed = before.placed;
  for (const item of items) {
    const path = pathOf(item.folder ?? []);
    const inFolder = decomposeTourFolderPath(
      folderChainOf(item, chains),
      localPoseOf(item.geo, frame.geo),
    );
    const geo = itemGeoPose(
      composeTourFolderPath(
        folderChainOf({ ...item, folder: path }, nextChains),
        inFolder,
      ),
      next.geo,
    );
    if (!fitsStation(geo, next.id, [next])) return before;
    const object = copiedObject(
      item,
      {
        id: renamed(item.id),
        createdAtIso: payload.createdAtIso,
        geo,
        station: next.id,
      },
      before.addedAssets,
    );
    placed = upsertPlaced(placed, { object: { ...object, folder: path } });
  }
  return foldersEdited(
    before,
    next,
    { placed, deleted: before.deleted },
    payload.what,
  );
}

/** One item of the clipboard pasted into the station `toStationId`
 *  (`clipboardPaste`): into its own station, the copy Duplicate makes
 *  (beside itself, in its folder); into another one, a copy standing
 *  there as the original stands in its own station (its pose in the
 *  station's frame kept, a rigid move, so it fits the format's bound
 *  there as it fits it here), out of any folder; either moved `shiftM`
 *  further east. The same state for an unknown item or station, an entry
 *  of a story, a taken new id, and a copy past its station's bound. */
function objectPasteInto(
  before: TourDocumentState,
  payload: {
    readonly id: string;
    readonly newId: string;
    readonly toStationId: string;
    readonly shiftM: number;
    readonly createdAtIso: string;
    readonly what: string;
  },
): TourDocumentState {
  const found = documentObjects(before).find((o) => o.object.id === payload.id);
  const from = found?.object.station;
  if (found === undefined || from === undefined) return before;
  // A story's entry is the story's: it is copied with its story only.
  const manifest = manifestNow(before);
  if (
    manifest === null ||
    tourChildPlace(manifest, payload.id)?.story !== undefined
  ) {
    return before;
  }
  if (from === payload.toStationId) {
    return objectDuplicate(before, {
      ...payload,
      geo: eastOf(duplicateItemGeo(found.object.geo), payload.shiftM),
    });
  }
  const source = frameOf(before, from);
  const target = frameOf(before, payload.toStationId);
  if (source === undefined || target === undefined) return before;
  if (!freeObjectId(before, payload.newId)) return before;
  // Its folders draw it at their scale; out of them it would change size.
  const scale = composedTourFolderScale(
    folderChainOf(found.object, folderChains(source)),
  );
  if (Math.abs(scale - 1) > SCALE_EPSILON) return before;
  const copy = inFolders(
    copiedObject(
      found.object,
      {
        id: payload.newId,
        createdAtIso: payload.createdAtIso,
        geo: eastOf(
          rigidlyMoved(found.object.geo, source.geo, target.geo),
          payload.shiftM,
        ),
        station: target.id,
      },
      before.addedAssets,
    ),
    [],
  );
  if (!objectFits(before, copy)) return before;
  return putObject(before, copy, payload.what);
}

/** One plain folder of the clipboard pasted into the station
 *  `toStationId` (`clipboardPaste`): into its own station, the copy
 *  Duplicate makes (`folderDuplicate`); into another one, a copy after
 *  that station's own children, standing there as the original stands in
 *  its station (its pose in the station's frame kept, nested or not),
 *  everything it holds copied as `withFolderCopy` copies it; either
 *  moved `shiftM` further east. The same state where `folderCopySource`
 *  refuses, for an unknown target, and for a pose the format would
 *  refuse. */
function folderPasteInto(
  before: TourDocumentState,
  payload: FolderDuplicatePayload & {
    readonly toStationId: string;
    readonly shiftM: number;
  },
): TourDocumentState {
  if (payload.toStationId === payload.stationId) {
    return folderDuplicate(before, payload, payload.shiftM);
  }
  const source = folderCopySource(before, payload);
  const target = frameOf(before, payload.toStationId);
  if (source === null || target === undefined) return before;
  const { chain, old, renamed } = source;
  const kept = composeTourFolderPath(
    chain.slice(0, -1),
    old.pose ?? NO_FOLDER_POSE,
  );
  const pose = readPose({
    ...kept,
    position: localPoseOf(
      eastOf(itemGeoPose(kept, target.geo), payload.shiftM),
      target.geo,
    ).position,
  });
  // Out of the folders around it, it takes their scale as its own, so
  // what it holds keeps its place and size.
  const scale = pastedFolderScale(chain);
  if (pose === null || scale === null) return before;
  const { scale: _scale, ...unscaled } = folderCopyOf(old, pose, renamed);
  const copy: TourFolder = scale === 1 ? unscaled : { ...unscaled, scale };
  return withFolderCopy(
    before,
    source,
    { ...target, children: [...target.children, copy] },
    // Its folders from the copied one inward: the ones around it stay.
    (held) => held.slice(held.indexOf(payload.folderId)).map(renamed),
    payload,
  );
}

/** How far a composed folder scale may sit from 1 or the format's bounds
 *  and still count as on them: the product of the scales rounds. */
const SCALE_EPSILON = 1e-9;

/** The scale a folder at the end of `chain` takes when it is pasted out
 *  of the folders around it: the product of the chain's scales (1 exactly
 *  when that rounds to 1), clamped onto the format's bounds when it
 *  rounds just past one; null when it lies past them. */
function pastedFolderScale(chain: readonly TourFolder[]): number | null {
  const scale = composedTourFolderScale(chain);
  if (Math.abs(scale - 1) <= SCALE_EPSILON) return 1;
  if (
    scale < TOUR_FOLDER_MIN_SCALE - SCALE_EPSILON ||
    scale > TOUR_FOLDER_MAX_SCALE + SCALE_EPSILON
  ) {
    return null;
  }
  return Math.min(
    TOUR_FOLDER_MAX_SCALE,
    Math.max(TOUR_FOLDER_MIN_SCALE, scale),
  );
}

/** What `clipboardPasted` carries: the station pasted into, and the
 *  clipboard's items and plain folders with the new ids minted outside
 *  the reducer, by the page (it copies their photos' pictures under them
 *  first); `shiftM`, how much further east than a first paste the copies
 *  stand (m, none: 0), which the page raises for each repeated paste of
 *  the same clipboard into the same station. */
export interface ClipboardPastePayload {
  readonly toStationId: string;
  readonly shiftM?: number;
  readonly objects: readonly { readonly id: string; readonly newId: string }[];
  readonly folders: readonly (FolderAt & {
    readonly newIds: Readonly<Record<string, string>>;
  })[];
  readonly createdAtIso: string;
  readonly what: string;
}

/**
 * The clipboard's items and plain folders pasted into one station
 * (`clipboardPasted`), as ONE undo step however many there are: each
 * copied as `objectPasteInto` and `folderPasteInto` copy it, the items
 * first, each in the order given, each moved `shiftM` east. All or
 * nothing: the same state when there is nothing to paste, when an item
 * or a folder is named twice, for a shift that is not a finite distance
 * of 0 or more, and when any one copy is refused.
 */
function clipboardPaste(
  before: TourDocumentState,
  payload: ClipboardPastePayload,
): TourDocumentState {
  const { toStationId, createdAtIso, what } = payload;
  const shiftM = payload.shiftM ?? 0;
  if (!Number.isFinite(shiftM) || shiftM < 0) return before;
  const named = [
    ...payload.objects.map((o) => o.id),
    ...payload.folders.map((f) => f.folderId),
  ];
  if (named.length === 0 || new Set(named).size !== named.length) {
    return before;
  }
  let after = before;
  for (const object of payload.objects) {
    const next = objectPasteInto(after, {
      ...object,
      toStationId,
      shiftM,
      createdAtIso,
      what,
    });
    if (next === after) return before;
    after = next;
  }
  for (const folder of payload.folders) {
    const next = folderPasteInto(after, {
      ...folder,
      toStationId,
      shiftM,
      createdAtIso,
      what,
    });
    if (next === after) return before;
    after = next;
  }
  // The copies' steps folded into one, taken from `before`.
  return named.length === 1 ? after : edited(before, after, what);
}

/** A block's size set (`blockNumberSet`): the field its placement row's
 *  `size` or `scale` extent names, within the row's bounds. */
function numberSet(
  before: TourDocumentState,
  payload: { id: string; field: string; value: number; what: string },
): TourDocumentState {
  const { field, value } = payload;
  const object = documentObjects(before).find(
    (o) => o.object.id === payload.id,
  )?.object;
  const spec =
    object === undefined
      ? undefined
      : blockPlacement(object.kind, object.view)?.extent;
  if (
    object === undefined ||
    spec === undefined ||
    !writesBlockNumber(spec) ||
    spec.field !== field ||
    !(value >= spec.min && value <= spec.max)
  ) {
    return before;
  }
  const was = (object as unknown as Record<string, unknown>)[field];
  if (was === value) return before;
  const by = typeof was === "number" ? value / was : 1;
  const sized = resizedInGround({ ...object, [field]: value }, by);
  return putObject(before, sized, payload.what);
}

/** What a settle hands the document (`settleApplied`). */
interface SettleApplied {
  readonly changes: readonly SettleChange[];
  /** The codes it re-minted or improved, saved in this order. */
  readonly codes: readonly LevelText[];
  /** The code in hand after them (its text wins, `withHand`). */
  readonly hand: LevelText | null;
  readonly what: string;
  /** What the settle would have made with the codes it changed by itself
   *  kept where they stood: the state an undo of the settle leads to, as a
   *  step of its own before the settle's. Absent: the state before it. */
  readonly kept?: SettleKept;
}

/** A settle with every stored code kept: its moves, and the codes it
 *  refined from the visit's own measurements. */
export interface SettleKept {
  readonly changes: readonly SettleChange[];
  readonly codes: readonly LevelText[];
}

/** A settle's changes and codes as ONE step, or as two with `kept`: first
 *  what the settle makes with the codes kept, then the rest. Both are made
 *  from `before`, so the document ends the same to the last digit. */
function applySettle(
  before: TourDocumentState,
  { kept, ...settle }: SettleApplied,
): TourDocumentState {
  if (before.written === null) return before;
  const first =
    kept === undefined
      ? before
      : settleStep(before, before, { ...kept, hand: null, what: settle.what });
  return settleStep(first, before, settle);
}

/** The step from `from` to what a settle makes of `before`: each change
 *  by its own rule in order, then the codes saved, the hand's text
 *  winning; the step keeps the text each code has in `from`, so its undo
 *  puts it back. `from` when nothing moves and no saved text changes. */
function settleStep(
  from: TourDocumentState,
  before: TourDocumentState,
  { changes, codes, hand, what }: SettleApplied,
): TourDocumentState {
  let moved = before;
  for (const change of changes) {
    moved =
      change.kind === "station"
        ? stationMove(moved, change.stationId, change.geo, what)
        : objectKept(moved, change.object, what);
  }
  let book = bookOf(before.codes);
  for (const level of codes) book = withSaved(book, level);
  const coded = withBook(before, book, hand).codes;
  // Undone: each code back from its new text to the one it had.
  const was = bookOf(from.codes);
  const stepCodes = coded.book.flatMap((code): StepCode[] => {
    const earlier = was.get(code.levelId)?.saved ?? null;
    return code.saved === earlier
      ? []
      : [{ id: code.levelId, from: code.saved, to: earlier }];
  });
  if (moved === before && stepCodes.length === 0) return from;
  const after = edited(
    from,
    {
      placed: moved.placed,
      stations: moved.stations,
      stationsRecorded: moved.stationsRecorded,
      codes: coded,
    },
    what,
  );
  if (stepCodes.length === 0) return after;
  const past = [...after.past];
  const last = past.pop();
  if (last !== undefined) past.push({ ...last, codes: stepCodes });
  return { ...after, past };
}

/** A free long text's narration changed - its voice, whether it names
 *  its read-along entry, that entry's text - as one step
 *  (`narrationEdit`). An action of its own, beside the slice's: one more
 *  case reducer there makes the slice's type too long for the compiler
 *  to write out (TS7056). */
const narrationEdited = createAction<NarrationEditPayload>(
  "tourDocument/narrationEdited",
);

/** Files brought into the tour, before the edit that names them
 *  (`assetsAdd`); beside the slice's actions for the same reason. */
const assetsAdded = createAction<{ readonly assets: readonly TourAsset[] }>(
  "tourDocument/assetsAdded",
);

/** A smaller file in place of an asset's (`assetOptimize`); beside the
 *  slice's actions for the same reason. */
const assetOptimized = createAction<AssetOptimizedPayload>(
  "tourDocument/assetOptimized",
);

/** A plain folder moved with its items (`folderMove`); beside the
 *  slice's actions for the same reason. */
const folderMoved = createAction<FolderMovePayload>("tourDocument/folderMoved");

/** A plain folder scaled with its items (`folderScale`); beside the
 *  slice's actions for the same reason. */
const folderScaled = createAction<FolderScalePayload>(
  "tourDocument/folderScaled",
);

/** A plain folder's pivot put at its items' centre, nothing moving
 *  (`folderPivotCentre`); beside the slice's actions for the same reason. */
const folderPivotCentred = createAction<FolderPivotPayload>(
  "tourDocument/folderPivotCentred",
);

/** Items grouped in a new folder (`folderGroup`); beside the slice's
 *  actions for the same reason. */
const folderGrouped = createAction<FolderGroupPayload>(
  "tourDocument/folderGrouped",
);

/** Folders taken apart, all in one step (`folderUngroup`). */
const folderUngrouped = createAction<{
  folders: readonly FolderAt[];
  what: string;
}>("tourDocument/folderUngrouped");

/** The clipboard pasted into a station (`clipboardPaste`); made now
 *  unless told. */
const clipboardPasted = createAction(
  "tourDocument/clipboardPasted",
  (
    input: Omit<ClipboardPastePayload, "createdAtIso"> & {
      readonly createdAtIso?: string;
    },
  ): { payload: ClipboardPastePayload } => ({
    payload: {
      ...input,
      createdAtIso: input.createdAtIso ?? new Date().toISOString(),
    },
  }),
);

/** A folder copied beside itself with what it holds (`folderDuplicate`);
 *  made now unless told. */
const folderDuplicated = createAction(
  "tourDocument/folderDuplicated",
  (
    input: Omit<FolderDuplicatePayload, "createdAtIso"> & {
      readonly createdAtIso?: string;
    },
  ): { payload: FolderDuplicatePayload } => ({
    payload: {
      ...input,
      createdAtIso: input.createdAtIso ?? new Date().toISOString(),
    },
  }),
);

/** Items moved into or out of a folder (`objectsFolder`). */
const objectsFoldered = createAction<{
  ids: readonly string[];
  folderId: string | null;
  what: string;
}>("tourDocument/objectsFoldered");

/** A folder renamed (`folderRename`). */
const folderRenamed = createAction<{
  stationId: string;
  folderId: string;
  title: string;
  what: string;
}>("tourDocument/folderRenamed");

/** A folder put elsewhere among its station's folders (`folderReorder`). */
const folderReordered = createAction<{
  stationId: string;
  folderId: string;
  index: number;
  what: string;
}>("tourDocument/folderReordered");

/** A folder deleted with its content (`folderDelete`). */
const folderDeleted = createAction<{
  stationId: string;
  folderId: string;
  what: string;
}>("tourDocument/folderDeleted");
/** A character declared for the tour (`characterDeclare`); beside the
 *  slice's actions for the same reason. */
const characterDeclared = createAction<{
  readonly character: TourCharacter;
  readonly what: string;
}>("tourDocument/characterDeclared");

/** A declared character taken out of the tour (`characterRemove`). */
const characterRemoved = createAction<{
  readonly id: string;
  readonly what: string;
}>("tourDocument/characterRemoved");

const tourDocumentSlice = createSlice({
  name: "tourDocument",
  initialState: initialTourDocumentState,
  reducers: {
    /** A tour opened: everything before it is gone. A tour without an id
     *  of its own takes `newTourId` (debug-captures plan, Q-I): minted here once, by the page that opens it (a reducer draws
     *  no random numbers), so every write carries it and a file saved from
     *  this tour is known by it (`tour-file-key.ts`). `opened` stays the
     *  file's tour as read (the draft's hosted comparisons read it). */
    opened(
      state,
      action: PayloadAction<{ manifest: TourManifest; newTourId?: string }>,
    ) {
      const { manifest, newTourId } = action.payload;
      // `opened` stays the file's tour as read; the writes start from
      // `written`, which carries the id.
      const written =
        manifest.tourId === undefined && newTourId !== undefined
          ? { ...manifest, tourId: newTourId }
          : manifest;
      return {
        ...initialTourDocumentState,
        generation: state.generation + 1,
        save: slotKept(state.save),
        codes: plain(state).codes,
        opened: manifest,
        written,
        stations: framesOf(manifest),
        needsNoGps: manifest.needsNoGps === true,
        details: detailsOf(manifest),
        characters: manifest.characters ?? [],
      };
    },
    /** A new object (placed in AR, or on the map): not for an id the
     *  tour carries, nor naming a station the document lacks or beyond its
     *  reach (`canPlace`). One naming no station is seated by the station
     *  rule (`seatByRule`): the station that holds it, or a new one
     *  anchored at it under the payload's `newStationId` - always one
     *  under "New station here" (`newStation`). */
    placed: {
      reducer(state, action: PayloadAction<PlacedPayload>) {
        const before = plain(state);
        const { object, what } = action.payload;
        if (!canPlace(before, object)) return before;
        if (
          action.payload.newStation !== true &&
          object.station !== undefined
        ) {
          return putObject(before, object, what);
        }
        const seated = seatByRule(before, unseated(object), action.payload);
        if (seated === null) return before;
        return putObject(before, seated.object, what, seated.stations);
      },
      prepare: prepareSeating,
    },
    /** A pin's text edited (`objectFits`): it keeps its station. One
     *  naming no station, of an id the document lacks, changes nothing: it
     *  would be an object in no station. */
    edited(state, action: PayloadAction<{ object: TourObject; what: string }>) {
      const before = plain(state);
      const { object, what } = action.payload;
      if (!objectFits(before, object)) return before;
      const station = object.station ?? homeOf(before, object.id);
      if (station === undefined) return before;
      return putObject(before, { ...object, station }, what);
    },
    /** An object moved (on the map, in the 3D view, or in AR). It keeps
     *  its station wherever it stands, in or out of the circle, and never
     *  starts one by itself (`objectKept`): with `joinStation`, the
     *  creator's answer, it changes to that station, and the station it
     *  left goes when that leaves it an empty automatic one. A spot its
     *  station cannot carry (the format's bound) changes nothing. With
     *  `newStation` ("Move to a new station") it starts its own station,
     *  and with `afterHome` too that station stands right after the one
     *  it left (in its place when that one goes), its order recorded for
     *  the draft. An unknown id changes nothing. */
    moved: {
      reducer(state, action: PayloadAction<PlacedPayload>) {
        return objectMove(plain(state), action.payload);
      },
      prepare: prepareSeating,
    },
    /** An object deleted: its entry goes, a written one gets a tombstone;
     *  the station it leaves goes too when that leaves it an empty
     *  automatic one (`withoutEmptied`) - in the same step, so an undo
     *  brings both back. */
    deleted(state, action: PayloadAction<{ id: string; what: string }>) {
      const before = plain(state);
      const found = documentObjects(before).find(
        (o) => o.object.id === action.payload.id,
      );
      if (found === undefined) return before;
      const gone = deleteObject(before, found);
      const after = { ...before, placed: gone.placed, deleted: gone.deleted };
      return edited(
        before,
        {
          placed: gone.placed,
          deleted: gone.deleted,
          stations: withoutEmptied(after, [found.object.station]),
        },
        action.payload.what,
      );
    },
    /** A station's frame moved (D17): its items move rigidly with it, each
     *  an edit at the spot the moved frame gives it. */
    stationMoved(
      state,
      action: PayloadAction<{
        stationId: string;
        geo: QrGeoPose;
        what: string;
        byHand?: boolean;
      }>,
    ) {
      const { stationId, geo, what, byHand } = action.payload;
      return stationMove(plain(state), stationId, geo, what, byHand);
    },
    /** A station's title, found radius (the preload radius twice it),
     *  description or card image set, by the format's rules
     *  (`stationEditChange`): one step; a refused or unchanged edit, or an
     *  unknown station, changes nothing. */
    stationEdited(
      state,
      action: PayloadAction<{
        stationId: string;
        edit: StationEdit;
        what: string;
      }>,
    ) {
      return stationEdit(plain(state), action.payload);
    },
    /** A new empty story at the end of a station's stories. Its id is
     *  minted outside the reducer; a taken id, a refused title or an
     *  unknown station changes nothing. */
    storyAdded(
      state,
      action: PayloadAction<{
        stationId: string;
        id: string;
        title: string;
        what: string;
      }>,
    ) {
      return storyAdd(plain(state), action.payload);
    },
    /** A story's title: one step; a refused or unchanged title, or an
     *  unknown story, changes nothing. */
    storyRenamed(
      state,
      action: PayloadAction<{ story: string; title: string; what: string }>,
    ) {
      return storyRename(plain(state), action.payload);
    },
    /** A story copied right after itself, titled "... copy", its
     *  children under the new ids the page gives and its choices' jumps
     *  going to the copies: one step. An unknown story, a taken id or a
     *  child without a new id changes nothing. */
    storyDuplicated(state, action: PayloadAction<StoryDuplicatePayload>) {
      return storyDuplicate(plain(state), action.payload);
    },
    /** Copied stories pasted, each into its station after the story it
     *  names (else after that station's last story): ONE step; a copy
     *  that cannot be made makes none. */
    storiesPasted(
      state,
      action: PayloadAction<{
        copies: readonly Omit<StoryDuplicatePayload, "what">[];
        what: string;
      }>,
    ) {
      return storiesPaste(plain(state), action.payload);
    },
    /** A story deleted with its children: one step. */
    storyDeleted(
      state,
      action: PayloadAction<{ story: string; what: string }>,
    ) {
      return storyDelete(plain(state), action.payload);
    },
    /** A child at the end of a story, or before its child at `at`: one
     *  step; its id is minted outside the reducer, and a taken id changes
     *  nothing. */
    storyChildAdded(
      state,
      action: PayloadAction<{
        story: string;
        child: TourStoryChild;
        what: string;
        at?: number | undefined;
      }>,
    ) {
      return storyChildAdd(plain(state), action.payload);
    },
    /** A story's child deleted, the answers that named it going on to the
     *  next child: one step. */
    storyChildDeleted(
      state,
      action: PayloadAction<{ child: string; what: string }>,
    ) {
      return storyChildDelete(plain(state), action.payload);
    },
    /** Every use of a file taken out with it (`fileUsesDelete`): one
     *  step; a file nothing uses changes nothing. */
    fileUsesDeleted(
      state,
      action: PayloadAction<{ assetId: string; what: string }>,
    ) {
      return fileUsesDelete(plain(state), action.payload);
    },
    /** Every use of a file switched to another of its kind
     *  (`fileReplace`): one step; refused - unchanged - for a file of
     *  another kind, and when nothing uses it. */
    fileReplaced(state, action: PayloadAction<FileReplacedPayload>) {
      return fileReplace(plain(state), action.payload);
    },
    /** A station item moved (`childMoveChange`): one step; a refused
     *  move changes nothing. */
    childMoved(
      state,
      action: PayloadAction<{ id: string; to: ChildMoveTo; what: string }>,
    ) {
      return childMove(plain(state), action.payload);
    },
    /** Station items moved (`childrenMove`, a Paste of a cut): ONE step
     *  for the lot; a refused move refuses the lot. */
    childrenMoved(
      state,
      action: PayloadAction<{
        moves: readonly { id: string; to: ChildMoveTo }[];
        what: string;
      }>,
    ) {
      return childrenMove(plain(state), action.payload);
    },
    /** A station added at `at`, untitled (the tree names it by its
     *  number), with the automatic radii and nothing in it: it keeps
     *  itself as added by hand (`handMade`). Its id is minted outside the
     *  reducer; a taken id or a point off the globe changes nothing. */
    stationAdded: {
      reducer(
        state,
        action: PayloadAction<{
          at: StationPoint;
          stationId: string;
          what: string;
        }>,
      ) {
        return stationAdd(plain(state), action.payload);
      },
      prepare(input: { at: StationPoint; what: string; stationId?: string }) {
        return {
          payload: { ...input, stationId: input.stationId ?? newObjectId() },
        };
      },
    },
    /** A station deleted with its items: one step. Not the tour's last
     *  station, nor one it lacks (`stationDeleteRefusal`). */
    stationDeleted(
      state,
      action: PayloadAction<{ stationId: string; what: string }>,
    ) {
      return stationDelete(plain(state), action.payload);
    },
    /** The stations in `order`, which must name each of them once: one
     *  step; the same order changes nothing. */
    stationsReordered(
      state,
      action: PayloadAction<{ order: readonly string[]; what: string }>,
    ) {
      return stationsReorder(plain(state), action.payload);
    },
    /** Copied stations pasted, each after the station it names and
     *  beside it, under the new ids the page gives: ONE step; a copy that
     *  cannot be made makes none. */
    stationsPasted(
      state,
      action: PayloadAction<{
        copies: readonly Omit<StationDuplicatePayload, "what">[];
        what: string;
      }>,
    ) {
      return stationsPaste(plain(state), action.payload);
    },
    /** A station copied beside itself (`duplicateStationGeo`) right after
     *  it, titled "... copy" (shortened to fit), a card image of its own
     *  photo dropped (one of an image asset kept), its steps kept and
     *  its items copied rigidly under the new ids the page gives:
     *  one step. A taken id, or an item without a new id, changes nothing. */
    stationDuplicated: {
      reducer(state, action: PayloadAction<StationDuplicatePayload>) {
        return stationDuplicate(plain(state), action.payload);
      },
      prepare(
        input: Omit<
          StationDuplicatePayload,
          "newStationId" | "createdAtIso"
        > & {
          readonly newStationId?: string;
          readonly createdAtIso?: string;
        },
      ): { payload: StationDuplicatePayload } {
        return {
          payload: {
            ...input,
            newStationId: input.newStationId ?? newObjectId(),
            createdAtIso: input.createdAtIso ?? new Date().toISOString(),
          },
        };
      },
    },
    /** An item copied 1.5 m east of itself in its own station, its label
     *  marked as a copy: one step. A taken id, or a spot the station cannot
     *  carry, changes nothing. */
    objectDuplicated: {
      reducer(
        state,
        action: PayloadAction<{
          id: string;
          newId: string;
          createdAtIso: string;
          geo?: QrGeoPose;
          what: string;
        }>,
      ) {
        return objectDuplicate(plain(state), action.payload);
      },
      prepare(input: {
        id: string;
        what: string;
        newId?: string;
        createdAtIso?: string;
        geo?: QrGeoPose;
      }) {
        return {
          payload: {
            ...input,
            newId: input.newId ?? newObjectId(),
            createdAtIso: input.createdAtIso ?? new Date().toISOString(),
          },
        };
      },
    },
    /** Items put at the given altitudes (on the ground the page measured),
     *  each in its station: ONE step for all of them. An unknown id, an
     *  altitude that is no number or beyond a station's reach refuses the
     *  whole; altitudes they already have change nothing. */
    itemsGrounded(
      state,
      action: PayloadAction<{
        items: readonly HeightEdit[];
        what: string;
      }>,
    ) {
      return itemsGround(plain(state), action.payload);
    },
    /** A block's size set - the field its placement row's `size` or
     *  `scale` extent names (a model's largest side, 0.05 m to 500 m; a
     *  picture's width, 0.05 m to 50 m; a ground arrow's scale, 1 to 40):
     *  one step. Not for another field, a block whose row
     *  has no size, an unknown id, or a value out of the row's bounds. */
    blockNumberSet(
      state,
      action: PayloadAction<{
        id: string;
        field: string;
        value: number;
        what: string;
      }>,
    ) {
      return numberSet(plain(state), action.payload);
    },
    /** A settle: its station and object moves in its own order and the
     *  codes it re-minted, as ONE step - its undo takes them all back, each
     *  code's earlier text included, or leads to `kept` (`applySettle`). The
     *  hand is named after the codes, as every code action names it. */
    settleApplied(state, action: PayloadAction<SettleApplied>) {
      return applySettle(plain(state), action.payload);
    },
    /** The setting turned on or off; nothing before an open (an undo
     *  could never take the step back: a step needs a written file). */
    settingsChanged(
      state,
      action: PayloadAction<{ needsNoGps: boolean; what: string }>,
    ) {
      const before = plain(state);
      if (before.written === null) return before;
      if (action.payload.needsNoGps === before.needsNoGps) return before;
      return edited(
        before,
        {
          needsNoGps: action.payload.needsNoGps,
        },
        action.payload.what,
      );
    },
    /** The details replaced, as checked (`checkDetailsForm`), and with
     *  them the "needs no GPS" setting where it is given (Tour details
     *  applies both: one step); nothing before an open, as for the
     *  setting. */
    detailsChanged(
      state,
      action: PayloadAction<{
        details: TourDetailFields;
        needsNoGps?: boolean;
        what: string;
      }>,
    ) {
      const before = plain(state);
      if (before.written === null) return before;
      const { needsNoGps } = action.payload;
      const setting =
        needsNoGps !== undefined && needsNoGps !== before.needsNoGps;
      return edited(
        before,
        {
          details: action.payload.details,
          ...(setting ? { needsNoGps } : {}),
          detailsRecorded: true,
        },
        action.payload.what,
      );
    },
    /** One step back - not while a save runs (`canStep`). */
    undone(state) {
      const before = plain(state);
      return canStep(before) ? step(before, "undo") : before;
    },
    redone(state) {
      const before = plain(state);
      return canStep(before) ? step(before, "redo") : before;
    },
    /** A draft's work put back: one step to undo. The frames first (the
     *  poses, then the created stations the document lacks), then each
     *  object: in its own station when the document carries it and it
     *  fits there, else seated by the station rule under its minted id (a
     *  station a draft no longer has, or work carried into another tour,
     *  `rerun`); then the deletions. A station this leaves an empty
     *  automatic one goes (`withoutEmptied`). */
    restored: {
      reducer(state, action: PayloadAction<TourRestorePayload>) {
        const plainBefore = plain(state);
        if (plainBefore.written === null) return plainBefore;
        const work = action.payload;
        const poses = new Map((work.stations ?? []).map((p) => [p.id, p.geo]));
        let posed = plainBefore.stations.map((s) => {
          const geo = poses.get(s.id);
          return geo === undefined ? s : { ...s, geo };
        });
        // The files the draft kept, listed first: what follows may name
        // them. A list the format would refuse lists none of them.
        const addedAssets =
          withAddedAssets(plainBefore, work.assets ?? []) ??
          plainBefore.addedAssets;
        const heldAssets = new Set(
          [...plainBefore.written.assets, ...addedAssets].map((a) => a.id),
        );
        // A frame whose story needs an asset the tour lacks is left out:
        // the format refuses it, so every later save would fail. A picture
        // a long text body names is not needed (its alt text is read).
        const fits = (frame: StationFrame): boolean =>
          stepRequiredAssetIds(frame).every((id) => heldAssets.has(id));
        // An object likewise (a model whose file nothing holds); a
        // captured photo's own picture comes with its record.
        const objectHeld = (object: TourObject): boolean =>
          objectAssetsHeld(object, heldAssets);
        const recorded = (work.frames ?? []).filter(fits);
        const replaced = new Map(recorded.map((f) => [f.id, f]));
        // A recorded frame the document carries is an edit beyond its pose:
        // it takes the document's pose (the file's, or the draft's poses'
        // record above), never the one the frame was recorded at.
        posed = [
          ...posed.map((s) => {
            const frame = replaced.get(s.id);
            return frame === undefined ? s : { ...frame, geo: s.geo };
          }),
          ...recorded.filter((f) => !posed.some((s) => s.id === f.id)),
        ];
        const known = new Set(posed.map((f) => f.id));
        const created: StationFrame[] = [];
        for (const frame of work.createdStations ?? []) {
          if (known.has(frame.id) || !fits(frame)) continue;
          known.add(frame.id);
          created.push(frame);
        }
        // Stations the draft's page added by hand keep themselves here as
        // there (before anything below asks whether one emptied).
        const handMade = [
          ...plainBefore.handMade,
          ...(work.handMadeStations ?? []).filter(
            (id) => known.has(id) && !plainBefore.handMade.includes(id),
          ),
        ];
        let next: TourDocumentState = {
          ...plainBefore,
          stations: [...posed, ...created],
          handMade,
        };
        /** Stations an object or a delete may have left empty. */
        const left: (string | undefined)[] = created.map((f) => f.id);
        for (const [i, given] of work.objects.entries()) {
          // The deletion of its id would hide it (as for a placement,
          // `canPlace`), and a station started for it would stand empty.
          if (next.deleted.includes(given.id) || !objectHeld(given)) continue;
          const home = homeOf(next, given.id);
          left.push(home);
          const named = work.rerun === true ? undefined : given.station;
          const own = named ?? (work.rerun === true ? undefined : home);
          const object =
            own === undefined ? unseated(given) : { ...given, station: own };
          const newStationId = work.newStationIds[i];
          const seated =
            own !== undefined && objectFits(next, object)
              ? { object, stations: next.stations }
              : newStationId === undefined
                ? null
                : seatByRule(next, unseated(given), { newStationId });
          if (seated === null) continue;
          next = {
            ...next,
            stations: seated.stations,
            placed: upsertPlaced(next.placed, { object: seated.object }),
          };
        }
        const dropFree = (ids: Iterable<string>): void => {
          for (const id of ids) {
            const found = documentObjects(next).find((o) => o.object.id === id);
            if (found === undefined) continue;
            left.push(found.object.station);
            const gone = deleteObject(next, found);
            next = { ...next, placed: gone.placed, deleted: gone.deleted };
          }
        };
        dropFree(work.deleted);
        next = restoredStations(next, work);
        // A tab closed while an item moved into or out of a story can leave
        // it in both places, and no file holds an id twice: the story keeps
        // it, the free one goes like a deletion of the draft. Asked once the
        // deleted stations are gone: a story of theirs keeps nothing.
        dropFree(storyItemIds(next));
        return edited(
          plainBefore,
          {
            placed: next.placed,
            deleted: next.deleted,
            deletedStations: next.deletedStations,
            stations: withoutEmptied(next, left),
            handMade,
            addedAssets,
            ...(work.stations === undefined ? {} : { stationsRecorded: true }),
            ...(recordsStations(work) ? { framesRecorded: true } : {}),
            ...(work.needsNoGps === undefined
              ? {}
              : { needsNoGps: work.needsNoGps }),
            ...(work.details === undefined
              ? {}
              : { details: work.details, detailsRecorded: true }),
            ...(work.characters === undefined
              ? {}
              : {
                  characters: restoredCharacters(work.characters, heldAssets),
                  charactersRecorded: true,
                }),
          },
          work.what,
        );
      },
      prepare(
        input: TourRestore & {
          readonly what: string;
          readonly newStationIds?: readonly string[];
        },
      ): { payload: TourRestorePayload } {
        return {
          payload: {
            ...input,
            newStationIds:
              input.newStationIds ?? input.objects.map(() => newObjectId()),
          },
        };
      },
    },
    /** A rebuild was queued: undo and redo wait until it ends. */
    saveStarted(state, action: PayloadAction<{ generation: number }>) {
      const before = plain(state);
      if (action.payload.generation !== before.generation) return before;
      return {
        ...before,
        save: saveWith(before.save, { rebuilds: before.save.rebuilds + 1 }),
      };
    },
    /** A write landed: its manifest is the written file now, and what it
     *  carries is no longer pending (edits made while it ran stay). Its
     *  frames become the document's unless one moved while it ran. Ignored
     *  for a tour opened since the write began. */
    saved(state, action: PayloadAction<TourSaved>) {
      const before = plain(state);
      const { written, appliedDeletions, stationsAtStart, generation } =
        action.payload;
      if (generation !== before.generation) return before;
      // A station started while the write ran (a pin placed meanwhile) is
      // not a moved frame: the write lacks it, and it stays the
      // document's beside the written ones - or its pin would name nothing.
      const atStart = new Set(stationsAtStart.map((f) => f.id));
      const startedSince = before.stations.filter((f) => !atStart.has(f.id));
      const unmoved = sameJson(
        before.stations.filter((f) => atStart.has(f.id)),
        stationsAtStart,
      );
      // A frame moved (or dropped) while the write ran stays the
      // document's: what the file holds is read through it, as
      // `documentObjects` will read it.
      const pending = pendingAfterRebuild(
        before,
        unmoved
          ? written
          : withFrames(
              written,
              before.stations,
              before.placed,
              [],
              before.deletedStations,
              keptStationsOf(before),
            ),
        appliedDeletions,
      );
      // An item the write holds free and the document does not left while it
      // ran, into a story or for good. No file had it then, so nothing noted
      // its deletion: it is one from now on, as for any item of the file.
      const free = new Set(documentObjects(before).map((o) => o.object.id));
      const left = tourObjects(written)
        .map((o) => o.id)
        .filter((id) => !free.has(id) && !pending.deleted.includes(id));
      // The opened tour is kept as `opened`; the first save's `written` before
      // it is that same tour with an id.
      const { written: was } = before;
      const kept = was === null || was.stations === before.opened?.stations;
      return {
        ...before,
        written,
        writtenBefore: kept
          ? before.writtenBefore
          : [...before.writtenBefore, was],
        placed: pending.placed,
        deleted: [...pending.deleted, ...left],
        // A station the write left out is gone for good; one deleted while
        // it ran is still to be left out.
        deletedStations: before.deletedStations.filter((id) =>
          written.stations.some((s) => s.id === id),
        ),
        stations: unmoved
          ? withStarted(framesOf(written), before.stations, startedSince)
          : before.stations,
        swapsWritten: swapsWrittenAfter(before, written, action.payload.swaps),
        timingsWritten:
          action.payload.timings === undefined
            ? before.timingsWritten
            : { ...before.timingsWritten, ...action.payload.timings },
        // An in-place write names its view and its files once it arrives
        // (`saveDelivered`); a download names no in-place view, and the
        // files on disk stay what the last write in place left there.
        save: saveWith(
          before.save,
          action.payload.inPlaceAt === undefined
            ? { inPlaceAt: null, inPlaceWriting: null, writingAssets: null }
            : {
                inPlaceWriting: action.payload.inPlaceAt,
                writingAssets: written.assets.map((a) => a.id),
              },
        ),
      };
    },
    /** A queued rebuild ended, landed or not (`error`: why it failed). */
    saveEnded(
      state,
      action: PayloadAction<{ generation: number; error?: string }>,
    ) {
      const before = plain(state);
      if (action.payload.generation !== before.generation) return before;
      return {
        ...before,
        save: saveWith(before.save, {
          rebuilds: Math.max(0, before.save.rebuilds - 1),
          error: action.payload.error ?? null,
        }),
      };
    },
    /** A page took its one save slot (a save, a step of the walk's move,
     *  or a copy). */
    saveClaimed(state, action: PayloadAction<{ by: TourSaveHolder }>) {
      const before = plain(state);
      const { by } = action.payload;
      return {
        ...before,
        // A save claimed after a step writes the document as it stands
        // then, or says why it could not: the resave is taken on (D33). A
        // copy writes another file: the tour's own stays due, and the last
        // save's error stays said.
        save: saveWith(
          before.save,
          by === "copy" || by === "open"
            ? { by, progress: null }
            : { by, progress: null, error: null, resave: false },
        ),
      };
    },
    /** The page let its save slot go; `error` says why the save failed.
     *  An in-place write that has not arrived by then never did: the disk
     *  keeps the view it held (`inPlaceAt`), and the build's view stays
     *  named (`inPlaceWriting`) for a retry that re-delivers it. */
    saveReleased(state, action: PayloadAction<{ error?: string }>) {
      const before = plain(state);
      return {
        ...before,
        save: saveWith(before.save, {
          by: null,
          progress: null,
          ...(action.payload.error === undefined
            ? {}
            : { error: action.payload.error }),
        }),
      };
    },
    /** The slot holder's save came this far (the phone's Finish). Ignored
     *  while nobody holds the slot, and for the value already held. */
    saveProgressed(
      state,
      action: PayloadAction<{ progress: TourSaveProgress }>,
    ) {
      const before = plain(state);
      const { progress } = action.payload;
      if (
        before.save.by === null ||
        sameProgress(before.save.progress, progress)
      ) {
        return before;
      }
      return { ...before, save: saveWith(before.save, { progress }) };
    },
    /** The phone's Done waits for the code being measured (or no longer). */
    finishWaitsChanged(state, action: PayloadAction<{ waits: boolean }>) {
      const before = plain(state);
      if (before.save.finishWaits === action.payload.waits) return before;
      return {
        ...before,
        save: saveWith(before.save, { finishWaits: action.payload.waits }),
      };
    },
    /** An explicit Save waits for the autosave that runs (or no longer). */
    saveQueued(state, action: PayloadAction<{ queued: boolean }>) {
      const before = plain(state);
      return {
        ...before,
        save: saveWith(before.save, { queued: action.payload.queued }),
      };
    },
    /** A save of this tour was built. */
    saveBuilt(state) {
      const before = plain(state);
      return { ...before, save: saveWith(before.save, { built: true }) };
    },
    /** A save arrived: in place or as a download, under `name`. */
    saveDelivered(
      state,
      action: PayloadAction<{ inPlace: boolean; name: string }>,
    ) {
      const before = plain(state);
      return {
        ...before,
        writtenBefore: action.payload.inPlace ? [] : before.writtenBefore,
        save: saveWith(before.save, {
          delivered: action.payload,
          error: null,
          // The in-place write arrived: the disk holds its view and its
          // files now.
          ...(action.payload.inPlace && before.save.inPlaceWriting !== null
            ? {
                inPlaceAt: before.save.inPlaceWriting,
                inPlaceWriting: null,
                inPlaceAssets: before.save.writingAssets,
                writingAssets: null,
              }
            : {}),
        }),
      };
    },
    /** What the opened file allows: too large to save by itself, or no
     *  longer readable. */
    saveLimited(
      state,
      action: PayloadAction<{ largeTour?: boolean; cannotSave?: boolean }>,
    ) {
      const before = plain(state);
      return {
        ...before,
        save: saveWith(before.save, {
          ...(action.payload.largeTour === undefined
            ? {}
            : { largeTour: action.payload.largeTour }),
          ...(action.payload.cannotSave === undefined
            ? {}
            : { cannotSave: action.payload.cannotSave }),
        }),
      };
    },
    /** "New station here" armed or disarmed (D8): no edit of the tour. */
    newStationArmed(state, action: PayloadAction<{ armed: boolean }>) {
      const before = plain(state);
      if (before.newStationArmed === action.payload.armed) return before;
      return { ...before, newStationArmed: action.payload.armed };
    },
    /** The tour closed without another opening (a late integrity
     *  failure): nothing of it stays, and its sessions' late answers land
     *  nowhere. */
    closed(state) {
      return {
        ...initialTourDocumentState,
        generation: state.generation + 1,
        save: slotKept(state.save),
        codes: plain(state).codes,
      };
    },
    // --- the codes (debug-captures plan M3a) -------------------------------
    // No history step, no draft write, and not reset by `opened` or
    // `closed`: the hosted levels are held per open (`levelsArrived`), and
    // the book goes at a tour's close (`codesForgotten`). Each change of the
    // book names the code in hand after it (`hand`), whose text wins for
    // its own code (`withHand`); `creatorCodes` takes the hand from the same
    // action.
    /** `level` taken in hand with its measurement (null: a stored
     *  reference, saved and taken as one); no level: the hand empties, and
     *  the book is as it was. */
    codeTaken(
      state,
      action: PayloadAction<{
        level: LevelText | null;
        measurement: CodeMeasurement | null;
      }>,
    ) {
      const before = plain(state);
      const { level, measurement } = action.payload;
      if (level === null) return before;
      const book = bookOf(before.codes);
      return withBook(
        before,
        measurement === null
          ? withReference(withSaved(book, level), level.id)
          : withMeasurement(book, level, measurement),
        level,
      );
    },
    /** A restored draft's level taken into the empty hand, at the text the
     *  page gives (its live text where it has one, `codeLiveText`). */
    codeTakenFromDraft(state, action: PayloadAction<{ level: LevelText }>) {
      const before = plain(state);
      const { level } = action.payload;
      return withBook(
        before,
        withReference(withSaved(bookOf(before.codes), level), level.id),
        level,
      );
    },
    /** Nothing in hand (a new print size): the code it held (`levelId`) is
     *  measured again, so its measurement goes and its saved text falls
     *  back to the zip's. */
    codeLetGo(state, action: PayloadAction<{ levelId: string | null }>) {
      const before = plain(state);
      const { levelId } = action.payload;
      if (levelId === null) return before;
      return withBook(
        before,
        withoutMeasurement(bookOf(before.codes), levelId),
        null,
      );
    },
    /** A code not in hand measured again: its measurement is dropped and
     *  its saved text falls back to the zip's. */
    codeMeasurementDropped(
      state,
      action: PayloadAction<{ levelId: string; hand: LevelText | null }>,
    ) {
      const before = plain(state);
      const { levelId, hand } = action.payload;
      return withBook(
        before,
        withoutMeasurement(bookOf(before.codes), levelId),
        hand,
      );
    },
    /** A code re-minted by the settle: saved; `hand` takes it only if it
     *  already held that code. */
    codeSaved(
      state,
      action: PayloadAction<{ level: LevelText; hand: LevelText | null }>,
    ) {
      const before = plain(state);
      const { level, hand } = action.payload;
      return withBook(before, withSaved(bookOf(before.codes), level), hand);
    },
    /** A restored draft's codes, saved and taken as references; a code
     *  changed live in this page keeps its live text (`withDraft`, judged
     *  against the hosted texts as they stand). */
    codesRestored(
      state,
      action: PayloadAction<{
        levels: readonly LevelText[];
        hand: LevelText | null;
      }>,
    ) {
      const before = plain(state);
      const { levels, hand } = action.payload;
      return withBook(
        before,
        withDraft(
          bookOf(before.codes),
          levels,
          hostedLevelTexts(before) ?? undefined,
        ),
        hand,
      );
    },
    /** A Finish wrote `written`: the hosted texts enter the book, and each
     *  written text is what the next Finish builds on. */
    codesFinished(
      state,
      action: PayloadAction<{
        written: readonly LevelText[];
        hand: LevelText | null;
      }>,
    ) {
      const before = plain(state);
      const { written, hand } = action.payload;
      return withBook(
        before,
        afterFinish(withHostedTexts(before), written),
        hand,
      );
    },
    /** The hand lets go of `levelIds` (an undo took their saved texts
     *  back): the book is as it is; `creatorCodes` empties a hand that
     *  holds one of them. */
    handReleased(
      state,
      _action: PayloadAction<{ levelIds: readonly string[] }>,
    ) {
      return plain(state);
    },
    /** A tour closed: its book goes (the hosted levels are the open's,
     *  `levelsCleared`). */
    codesForgotten(state) {
      const before = plain(state);
      if (before.codes.book.length === 0) return before;
      return { ...before, codes: { ...before.codes, book: [] } };
    },
    /** The open `session`'s level files arrived (`TourSession.levelTexts`):
     *  in either order with `opened`, and dropped for an older open. */
    levelsArrived(
      state,
      action: PayloadAction<{ session: number; texts: readonly LevelText[] }>,
    ) {
      const { session, texts } = action.payload;
      return withHostedLevels(plain(state), session, {
        texts,
        unreadable: false,
      });
    },
    /** The open `session`'s level files could not be read: they never
     *  come. */
    levelsUnreadable(state, action: PayloadAction<{ session: number }>) {
      return withHostedLevels(plain(state), action.payload.session, {
        texts: null,
        unreadable: true,
      });
    },
    /** A tour closed, and `session` opens next: no level texts yet (a
     *  newer open has no parsed levels either). */
    levelsCleared(state, action: PayloadAction<{ session: number }>) {
      return withHostedLevels(plain(state), action.payload.session, {
        texts: null,
        unreadable: false,
      });
    },
    /** The open `session`'s levels as they parsed, in the zip's order
     *  (null: none, the tour closing); dropped for an older open. */
    levelsParsed(
      state,
      action: PayloadAction<{
        session: number;
        levels: readonly ParsedLevel[] | null;
      }>,
    ) {
      const { session, levels } = action.payload;
      return withHostedLevels(plain(state), session, { parsed: levels });
    },
  },
  extraReducers: (builder) => {
    builder.addCase(narrationEdited, (state, action) =>
      narrationEdit(plain(state), action.payload),
    );
    builder.addCase(assetsAdded, (state, action) =>
      assetsAdd(plain(state), action.payload.assets),
    );
    builder.addCase(assetOptimized, (state, action) =>
      assetOptimize(plain(state), action.payload),
    );
    builder.addCase(folderMoved, (state, action) =>
      folderMove(plain(state), action.payload),
    );
    builder.addCase(folderScaled, (state, action) =>
      folderScale(plain(state), action.payload),
    );
    builder.addCase(folderPivotCentred, (state, action) =>
      folderPivotCentre(plain(state), action.payload),
    );
    builder.addCase(folderGrouped, (state, action) =>
      folderGroup(plain(state), action.payload),
    );
    builder.addCase(folderUngrouped, (state, action) =>
      folderUngroup(plain(state), action.payload),
    );
    builder.addCase(objectsFoldered, (state, action) =>
      objectsFolder(plain(state), action.payload),
    );
    builder.addCase(folderRenamed, (state, action) =>
      folderRename(plain(state), action.payload),
    );
    builder.addCase(folderDeleted, (state, action) =>
      folderDelete(plain(state), action.payload),
    );
    builder.addCase(folderDuplicated, (state, action) =>
      folderDuplicate(plain(state), action.payload),
    );
    builder.addCase(clipboardPasted, (state, action) =>
      clipboardPaste(plain(state), action.payload),
    );
    builder.addCase(folderReordered, (state, action) =>
      folderReorder(plain(state), action.payload),
    );
    builder.addCase(characterDeclared, (state, action) =>
      characterDeclare(plain(state), action.payload),
    );
    builder.addCase(characterRemoved, (state, action) =>
      characterRemove(plain(state), action.payload),
    );
  },
});

/** The slice's actions, as a namespace: `tourDocumentActions.placed`
 *  (the phone's `tourAuthoring` slice has an `objectPlaced` of its own). */
export const tourDocumentActions = {
  ...tourDocumentSlice.actions,
  narrationEdited,
  assetsAdded,
  assetOptimized,
  folderMoved,
  folderScaled,
  folderPivotCentred,
  folderGrouped,
  folderUngrouped,
  objectsFoldered,
  folderRenamed,
  folderDeleted,
  folderDuplicated,
  clipboardPasted,
  folderReordered,
  characterDeclared,
  characterRemoved,
};

export const tourDocumentReducer = tourDocumentSlice.reducer;

/** Whether `action` changes what the document holds (not its file):
 *  the actions a page's draft follows. A landed save is not one - it
 *  takes entries off the pending list, which a draft must not read as
 *  forgotten work. */
export const isDocumentEdit = isAnyOf(
  tourDocumentActions.placed,
  tourDocumentActions.edited,
  tourDocumentActions.moved,
  tourDocumentActions.deleted,
  tourDocumentActions.stationMoved,
  tourDocumentActions.stationEdited,
  tourDocumentActions.storyAdded,
  tourDocumentActions.storyRenamed,
  tourDocumentActions.storyDeleted,
  tourDocumentActions.storyDuplicated,
  tourDocumentActions.storiesPasted,
  tourDocumentActions.storyChildAdded,
  tourDocumentActions.storyChildDeleted,
  tourDocumentActions.fileUsesDeleted,
  tourDocumentActions.fileReplaced,
  tourDocumentActions.childMoved,
  tourDocumentActions.childrenMoved,
  tourDocumentActions.stationAdded,
  tourDocumentActions.stationDeleted,
  tourDocumentActions.stationsReordered,
  tourDocumentActions.stationDuplicated,
  tourDocumentActions.stationsPasted,
  tourDocumentActions.objectDuplicated,
  tourDocumentActions.itemsGrounded,
  tourDocumentActions.blockNumberSet,
  tourDocumentActions.settleApplied,
  tourDocumentActions.narrationEdited,
  tourDocumentActions.folderMoved,
  tourDocumentActions.folderScaled,
  tourDocumentActions.folderPivotCentred,
  tourDocumentActions.folderGrouped,
  tourDocumentActions.folderUngrouped,
  tourDocumentActions.objectsFoldered,
  tourDocumentActions.folderRenamed,
  tourDocumentActions.folderDeleted,
  tourDocumentActions.folderDuplicated,
  tourDocumentActions.clipboardPasted,
  tourDocumentActions.folderReordered,
  tourDocumentActions.settingsChanged,
  tourDocumentActions.detailsChanged,
  tourDocumentActions.characterDeclared,
  tourDocumentActions.characterRemoved,
  tourDocumentActions.undone,
  tourDocumentActions.redone,
  tourDocumentActions.restored,
);

/** Whether `action` changes the codes a draft keeps (plan M3b): the
 *  book's saved texts or the code in hand. Not a tour's close
 *  (`codesForgotten`): the closed tour's codes stay in its draft. */
export const isCodeChange = isAnyOf(
  tourDocumentActions.codeTaken,
  tourDocumentActions.codeTakenFromDraft,
  tourDocumentActions.codeLetGo,
  tourDocumentActions.codeMeasurementDropped,
  tourDocumentActions.codeSaved,
  tourDocumentActions.codesRestored,
  tourDocumentActions.codesFinished,
  tourDocumentActions.handReleased,
);

/** The slice inside a store's state. */
export function selectTourDocument(root: {
  readonly tourDocument: TourDocumentState;
}): TourDocumentState {
  return root.tourDocument;
}
