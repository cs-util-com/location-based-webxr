/**
 * The desktop editor's open tour and its edits (M6 E2a): the shared rules
 * of the phone's object list (`object-edits.ts`) over the tour the page
 * opened, and a Save built by the phone's own Finish rules
 * (`finish-rebuild.ts`). Page-free: the page shows `model()`, calls the
 * edits, and downloads what `save()` returns.
 *
 * @see editor-session.ts.md
 */

import {
  isStory,
  isTourBlockChild,
  isTourFolder,
  isTourStoryBlock,
  tourChildPlace,
  tourStationChildIds,
  tourStationStoryBlocks,
  tourStories,
  TOUR_FOLDER_MAX_SCALE,
  TOUR_FOLDER_MIN_SCALE,
  type TourChoice,
  type TourFolder,
  type TourQuizEntry,
  type TourStory,
  type TourStoryBlock,
  type TourStoryChild,
} from "gps-plus-slam-app-framework/ar/tour-story";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { decomposeTourFolderPath } from "gps-plus-slam-app-framework/ar/tour-folder-pose";
import { localPoseOf } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import type {
  TourAsset,
  TourAssetKind,
  TourManifest,
  TourNarration,
  TourObject,
  TourPicture,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  TOUR_MEDIA_EXTENSIONS,
  tourMediaTypeOf,
} from "gps-plus-slam-app-framework/ar/tour-media";
import {
  TOUR_TIMING_MAX_BYTES,
  tourTimingEntryName,
} from "gps-plus-slam-app-framework/ar/tour-timing";
import { TOUR_ITEM_MAX_OFFSET_M } from "gps-plus-slam-app-framework/ar/tour-items";
import {
  TOUR_NARRATION_MAX_DURATION_MS,
  TOUR_FREE_BLOCK_VIEWS,
  tourSeenFromViewpoint,
  type TourPictureViewpoint,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  TOUR_PICTURE_MAX_DISTANCE_M,
  TOUR_PICTURE_MAX_HFOV_DEG,
  TOUR_PICTURE_MIN_DISTANCE_M,
  TOUR_PICTURE_MIN_HFOV_DEG,
} from "gps-plus-slam-app-framework/ar/tour-kinds";
import { posedEntryOf } from "../placement/placeables.js";
import { mintViewpoint, viewpointAt } from "./picture-viewpoint.js";
import {
  TOUR_DESCRIPTION_MAX_CHARS,
  TOUR_TITLE_MAX_CHARS,
  tourCoverEntry,
} from "gps-plus-slam-app-framework/ar/tour-details";
import {
  buildDebugBundle,
  type DebugBundleBuilt,
  type DebugBundleTour,
} from "../debug-bundle.js";
import { scanEntryNames } from "../tour-read-set.js";
import type { DraftObjectWrites } from "../draft-actions.js";
import type { TourSession } from "../tour-session.js";
import { DETAIL_FIELDS, type DetailsForm } from "../tour-details-form.js";
import { type HeldEdit, isHeldEdit } from "../draft-edit-gate.js";
import {
  canStep,
  changeCount,
  childMoveChange,
  coverImageIds,
  characterRefusal,
  characterRemoveRefusal,
  detailsChange,
  documentFrames,
  documentObjects,
  effectiveDetails,
  fileUseCount,
  fileUsesOf,
  isCapturedPhoto,
  isDocumentEdit,
  manifestNow,
  manifestToWrite,
  objectAssetsHeld,
  objectFits,
  nextStep,
  picturesNeeded,
  folderChains,
  pinTextChange,
  selectTourDocument,
  stationDeleteRefusal,
  stationEditChange,
  stationEditsBetween,
  tourDocumentActions,
  tourDocumentReducer,
  unsavedEntries,
  type FileUses,
  type StationEdit,
  type StationStoryAdvanceEdit,
  type TourDocumentState,
} from "../tour-document.js";
import { fileUseOf } from "../file-uses.js";
import type { ChildMoveTo } from "../station-children-moves.js";
import { newObjectId } from "../content-placement.js";
import { folderName } from "./folder-commands.js";
import {
  MOVE_REFUSALS,
  NO_SUCH_STORY,
  pasteScaleRefusal,
} from "./clipboard.js";
import type { TourCharacter } from "gps-plus-slam-app-framework/ar/tour-characters";
import {
  characterChanges,
  characterDeclareRefusal,
  characterImageIds,
} from "../declared-characters.js";
import {
  STATION_RADIUS_MAX_M,
  STATION_RADIUS_MIN_M,
} from "../station-geometry.js";
import { followDocument } from "../tour-document-draft.js";
import { restoreWithSettings } from "../settings-record-offer.js";
import { blockFileKind, withBlockFile } from "../block-file.js";
import { sameJson } from "../same-json.js";
import { newTourId } from "../tour-file-key.js";
import {
  createTourSaves,
  dispatchThunk,
  type SavedTour,
  TOUR_REPLACED,
} from "../tour-document-save.js";
import { createTourViewerStore } from "../tour-viewer-session.js";
import type { DetailsOutcome } from "./details-dialog.js";
import type { EditorTourSettings } from "./editor-draft.js";
import {
  blockFieldEdit,
  blockFields,
  storyBlockFields,
} from "./block-fields.js";
import { kindWithArticle, type TextAddKind } from "../kinds/edit-kinds.js";
import { objectOwnText, objectTitle } from "../object-describe.js";
import { applyModelEdit, type ModelEdit } from "./model-edits.js";
import { buildEditorModel, type EditorModel } from "./editor-model.js";
import { STATION_LOCKED } from "./editor-view.js";
import { checkNoGps, type NoGpsCheck } from "./no-gps-check.js";
import { readZipBlobEntry, zipBlobEntryNames } from "../zip-blob.js";
import { truncated } from "../truncated.js";
import {
  readTourFile,
  TOUR_FILE_LIMITS,
  type TourFileContext,
} from "./tour-files.js";
import {
  ASSET_OPTIMIZERS,
  optimizerShrinks,
  type OptimizerHost,
  type OptimizerTable,
} from "./asset-shelf/asset-optimizers.js";
import {
  createAssetShelf,
  type AssetShelf,
} from "./asset-shelf/asset-shelf.js";
import {
  assetShelfActions,
  assetShelfReducer,
  type ShelfDetail,
} from "./asset-shelf/asset-shelf-slice.js";
import {
  createOptimizerHost,
  spawnOptimizerWorker,
} from "./asset-shelf/optimizer-client.js";
import {
  createModelImportHost,
  createModelImportRunner,
  type ModelImportRunner,
} from "./model-convert/model-import-runner.js";
import { newStory, withoutStoryChild } from "../tour-story-edit.js";
import { folderRefusalLine } from "../tour-folder-edit.js";
import {
  blockPlacement,
  writesBlockNumber,
  type ExtentSpec,
} from "../placement/placement-rows.js";
import { freeStorySpot, newCharacterEntry, newStoryEntry } from "./new-pin.js";
import { newStoryStep, type StepKind } from "./story-step-edits.js";
import { normalVoiceCredit } from "../voice-credit.js";

/** One of the tour's objects as it stands, with this page's entry. */
type AuthoringObject = ReturnType<typeof documentObjects>[number];

/** Said for an undo or a redo asked for while a save runs: the save's end
 *  decides what the file carries, so the step waits (W2). */
const SAVE_RUNNING = "A save is running - undo or redo once it has finished.";

/** Said when an undo would bring back a photo a save already took out of
 *  the file, and its picture could not be kept. */
const PICTURE_GONE =
  "This photo's picture is no longer at hand, so its delete cannot be undone here.";

/** Said for a file the shelf no longer holds (deleted meanwhile). */
const NOT_ON_SHELF = "That file is no longer on the shelf.";
/** Said when the file picked to replace a file is that file itself. */
const SAME_FILE = "That is the same file: nothing changes.";

/** Why the file of `uses` cannot be deleted or replaced here; null when
 *  it can be. A long text showing a picture inside its words names it
 *  there, and only its text can take it out; a character declaration is
 *  not edited here, and his pictures stay exactly as drawn. */
function fileUseRefusal(
  uses: FileUses,
  doing: "deleted" | "replaced",
): string | null {
  const character = uses.characters[0];
  if (character !== undefined) {
    return `The character "${character}" is drawn with this file, so it cannot be ${doing} here: a character's pictures stay exactly as drawn.`;
  }
  const text = uses.inline[0];
  if (text !== undefined && doing === "deleted") {
    return `"${objectTitle(text)}" shows this picture inside its text. Take it out of the text first.`;
  }
  return null;
}

/** "3 items", "1 other": a count with its noun. */
function counted(n: number, noun: string): string {
  return `${String(n)} ${noun}${n === 1 ? "" : "s"}`;
}

/** What the delete of a file used by `uses` does, in plain words: the
 *  items made of it go, the others (a narration, a poster, a voice, a
 *  station's card) only lose it, and the tour's cover of it is taken
 *  off. */
function fileDeleteWords(uses: FileUses): string {
  const own = uses.own.length;
  const others = uses.mentions.length + uses.cards.length;
  const parts: string[] = [];
  if (own > 0) parts.push(`Deletes ${counted(own, "item")}`);
  if (others > 0) {
    parts.push(
      own > 0
        ? `removes it from ${counted(others, "other")}`
        : `Removes it from ${counted(others, "place")}`,
    );
  }
  if (uses.cover) {
    parts.push(
      parts.length > 0
        ? "takes it off as the tour's cover"
        : "Takes it off as the tour's cover",
    );
  }
  return parts.length === 0 ? "Deletes the file." : `${parts.join(", ")}.`;
}

/** What the delete of the character `character` does (the shelf's entry
 *  holding his files): he goes, with the pictures he is drawn with. */
function characterDeleteWords(character: TourCharacter): string {
  const n = characterImageIds([character]).length;
  return n === 1
    ? "Deletes the character and its picture."
    : `Deletes the character and its ${String(n)} pictures.`;
}

/** An object as the undo's words name it: its text, shortened, or what
 *  it is. */
function objectName(object: TourObject): string {
  const label = (objectOwnText(object) ?? "").trim();
  if (label === "") {
    return kindWithArticle(object.kind);
  }
  return `"${truncated(label, 40)}"`;
}

/** The outcome of an undo or a redo: the step taken (in words), nothing
 *  to take, or a refusal in words. */
type UndoOutcome =
  | { readonly kind: "undone" | "redone"; readonly what: string }
  | { readonly kind: "nothing" }
  | EditorRefusal;

/** The name of a new story among `stories`: "New story", or "New story
 *  n" with the least n from 2 no story has. */
function newStoryTitle(stories: readonly { readonly title: string }[]): string {
  const taken = new Set(stories.map((s) => s.title));
  let title = "New story";
  for (let n = 2; taken.has(title); n += 1) title = `New story ${String(n)}`;
  return title;
}

/** A copy's file name ("Save a copy…"): the tour's, with " copy" before
 *  its `.zip` (any case), so the copy is never taken for the tour's own
 *  file. */
export function copyFileName(name: string): string {
  return beforeZip(name, " copy");
}

/** The name the save dialog suggests for a tour opened from a link or the
 *  sample: `name` with `-YYYY-MM-DD-HHMMSS` (`now`, local time) before
 *  its `.zip` (any case), so reopening the same link never suggests the
 *  file that holds the edited tour - Enter, then Replace, would write the
 *  original over it. Two opens in the same local second still share a
 *  name (so do two in the hour a daylight-saving change repeats). */
export function datedFileName(name: string, now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return beforeZip(name, `-${day}-${time}`);
}

/** The stamp `datedFileName` puts before a name's `.zip` (or at its end),
 *  and the ` (1)` a browser adds to a download whose name was taken. */
const DATE_STAMP = /-\d{4}-\d{2}-\d{2}-\d{6}(?: \(\d+\))?(\.zip)?$/i;

/** The inverse of `datedFileName`: `name` without its
 *  `-YYYY-MM-DD-HHMMSS` stamp (and a browser's ` (1)` after it) before
 *  the `.zip` (any case) or at its end; any other name as it is. A stamp
 *  the creator typed is taken off too: the name is only offered as a
 *  guess ("or whatever the file at your link is called"). Done names the
 *  hosted file by it when the tour was not opened from its link in this
 *  session (the dated save reopened, a draft restored after a reload). */
export function undatedFileName(name: string): string {
  return name.replace(DATE_STAMP, (_stamp, zip?: string) => zip ?? "");
}

/** `name` with `insert` before its `.zip` ending (any case), else at its
 *  end: a ".zip" that is not the end is part of the name. */
function beforeZip(name: string, insert: string): string {
  const at = /\.zip$/i.test(name) ? name.length - 4 : name.length;
  return `${name.slice(0, at)}${insert}${name.slice(at)}`;
}

export interface EditorSave {
  readonly blob: Blob;
  /** The opened file's name, made safe to save (the Finish's rule). */
  readonly filename: string;
  /** Entries visitors never read that the save left out. */
  readonly scanLeftOut: readonly string[];
  /** The manifest the zip carries (the draft's `written` versions, M6
   *  E2c). */
  readonly written: TourManifest;
  /** The bytes it wrote for each asset, by id: the draft spends a file it
   *  holds only when these are its bytes (`landed`). */
  readonly wrote: ReadonlyMap<string, Blob>;
}

/** Said when "Move the debug data out" finds no walk in the newest
 *  bytes. */
const NO_WALK = "This tour carries no walk recording to move out.";

/**
 * A built move of the walk out of the tour (W2, D19): the debug bundle
 * (`debug-bundle.ts`, M2 of the debug-captures plan: the whole recording
 * of the newest bytes, byte for byte, under its own paths, with the
 * identity and the note naming the tour) and the tour without the walk,
 * with the pending edits. Nothing of the
 * session changes until `commit()`: the page writes the walk's zip first,
 * then the tour, and commits only when both landed - a commit before that
 * would let the next save rebuild from walk-free bytes the creator never
 * received. The page holds every save while a move runs.
 */
interface WalkMove {
  readonly kind: "ready";
  readonly walk: { readonly blob: Blob; readonly filename: string };
  readonly save: EditorSave;
  /** No other save landed since the move was built: asked before the
   *  tour is written, so a stale move writes nothing (the M4b milestone
   *  review #2: the page's second click may come after an autosave). */
  current(): boolean;
  /** Make the walk-free tour the session's newest bytes, as a landed save
   *  does; throws when another save landed since the move was built.
   *  `inPlace`: the tour was written over the opened file (D33). */
  commit(inPlace?: boolean): void;
}

/** Said for an id the tour no longer carries (a restore or a save took
 *  it away while its card was open, M6 E2c review #11). */
export const NOT_IN_TOUR = "That note is no longer in this tour.";

/** Said for a placement of an id the tour already carries. */
const ALREADY_IN_TOUR = "That note is already in this tour.";

/** Said for a move of a station the tour does not carry. */
const NO_SUCH_STATION = "That station is no longer in this tour.";

/** Whether `object` at its new spot fits the station it would stand in:
 *  `joinStation`, the creator's answer, or its own. */
function fitsAnswer(
  state: TourDocumentState,
  object: TourObject,
  joinStation: string | undefined,
): boolean {
  return objectFits(
    state,
    joinStation === undefined ? object : { ...object, station: joinStation },
  );
}

/** Said for a move further from the note's station than a tour can carry
 *  (`TOUR_ITEM_MAX_OFFSET_M` per axis): the format would refuse the tour,
 *  so every later save would fail with the parser's own words. A note
 *  stays in its station however far it is moved (`tour-content.ts`). */
export const TOO_FAR_FROM_STATION = `It cannot go that far: a note must stay within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station.`;

/** An edit, move or delete of an id the tour no longer carries, said in
 *  words (`NOT_IN_TOUR`) by all three alike (PR #622 bot finding C). */
interface EditorRefusal {
  readonly kind: "refused";
  readonly reason: string;
}

/** An edit that waits for the draft question (`draft-edit-gate.ts`):
 *  `landed` gives what it made once it is in the tour, or null when it
 *  never got there (dropped, or refused by the tour as it was by then). */
export interface EditorHeld<T> {
  readonly kind: "held";
  readonly landed: Promise<T | null>;
}

/** What a move of station items made (`moveChildren`). */
interface EditorMoved {
  readonly kind: "moved";
  readonly answers: number;
  readonly floored: boolean;
}

/** What `pasteStories` made: the copies' story ids, in order. */
interface EditorPastedStories {
  readonly kind: "pasted";
  readonly stories: readonly string[];
}

/** What `pasteStations` made: the copies' station ids, in order. */
interface EditorPastedStations {
  readonly kind: "pasted";
  readonly stations: readonly string[];
}

/** A paste made: its copies' ids, notes and folders, in the plan's order. */
interface EditorPasted {
  readonly kind: "pasted";
  readonly objects: readonly string[];
  readonly folders: readonly string[];
}

/** What a draft offers back (`editor-draft.ts`). */
interface EditorRestore {
  readonly objects: readonly TourObject[];
  readonly deleted: readonly string[];
  /** The tour-level settings, when the draft holds a change of them. */
  readonly settings?: EditorTourSettings;
  /** The ids among `objects` the tour does not carry that are copies made
   *  here: put back (an object of any other id the tour lacks is skipped). */
  readonly made?: readonly string[];
  /** The pictures of offered photos the opened file lacks (copies made
   *  here): a photo among them without its picture is not put back. */
  readonly pictures?: ReadonlyMap<string, Blob>;
  /** The files brought in there, with their bytes: listed again first,
   *  so the objects naming them come back (one naming a file held
   *  nowhere does not). One the written tour lists is a smaller file for
   *  that asset: put back as a swap (`assetOptimized`), after the rest. */
  readonly files?: readonly {
    readonly asset: TourAsset;
    readonly blob: Blob;
    /** A smaller file's: the record it replaced, with its bytes when the
     *  draft kept them. On the shelf as made smaller, that original
     *  offered. */
    readonly original?: { readonly asset: TourAsset; readonly blob?: Blob };
    /** A file brought in whose original the creator chose ("use the
     *  original"): on the shelf as that choice left it, not queued. */
    readonly originalChosen?: true;
    /** A smaller file's level of detail (a made model's): its slider
     *  offered again. */
    readonly detail?: ShelfDetail;
  }[];
}

/** The editor's own slices an editor session's store must hold, passed as
 *  the page's slices (`createTourViewerStore`'s `pageReducers`), so the
 *  phone's store never names them: the asset shelf's plain data. */
export const EDITOR_SESSION_SLICES = { assetShelf: assetShelfReducer };

/** A store an editor session runs on: the tour viewer's, with
 *  `EDITOR_SESSION_SLICES`. */
export type EditorSessionStore = ReturnType<
  typeof createTourViewerStore<typeof EDITOR_SESSION_SLICES>
>;

/** A smaller file for an asset (`swapAsset`): its bytes, its path
 *  (`content/<id>.<ext>`) and, for an image, its new size in pixels. */
interface AssetSwap {
  readonly blob: Blob;
  readonly path: string;
  readonly width?: number;
  readonly height?: number;
  /** The creator's "use the original": the draft remembers it, so a
   *  reload does not queue the file to be made smaller again. */
  readonly originalChosen?: true;
  /** A made model's level of detail: the draft keeps it with the file,
   *  so a reload offers the slider again. */
  readonly detail?: ShelfDetail;
}

/** A smaller file now stands in for the asset's (`swapAsset`).
 *  `backedUp` false: the draft could not keep it (the page says so). */
interface EditorSwapped {
  readonly kind: "swapped";
  readonly backedUp: boolean;
}

/** How `addFile` brings a file in. `asMade`: the file's image data stays
 *  byte for byte as given (its metadata is taken out, as for every
 *  picture) - never put on the asset shelf (whose optimizers re-encode),
 *  and judged by the caps as it is, never by what an optimizer would make
 *  of it. A character's pictures come in so: his four poses are cut by
 *  position, and a re-encoded sheet is no longer the one he was made as. */
interface AddFileOptions {
  readonly asMade?: boolean;
}

/** A file brought into the tour (`addFile`): its asset - the one the tour
 *  held already for the same bytes, or a new one - and a video's minted
 *  poster. `backedUp` false: the draft could not keep it (the page says
 *  so); the tour holds it all the same until it closes. */
interface EditorFileAdded {
  readonly kind: "added";
  readonly asset: TourAsset;
  readonly poster?: TourAsset;
  readonly backedUp: boolean;
}

/** Said for a station's edit the format refuses, by the field. */
const STATION_REFUSALS: Readonly<
  Record<
    | "title"
    | "radius"
    | "description"
    | "image"
    | "character"
    | "storyText"
    | "storyAdvance"
    | "storyFile"
    | "storyStep"
    | "storyPose",
    string
  >
> = {
  storyPose: `It cannot go that far: a story's entry must stay within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station.`,
  storyFile:
    "That file cannot stand in for that block's own: it is no file of its kind in this tour.",
  title: `A station's name can be at most ${String(TOUR_TITLE_MAX_CHARS)} characters long.`,
  radius: `A station's radius must be from ${String(STATION_RADIUS_MIN_M)} m to ${String(STATION_RADIUS_MAX_M)} m.`,
  description: `A station's description can be at most ${String(TOUR_DESCRIPTION_MAX_CHARS)} characters long.`,
  image:
    "A station's picture must be a photo of that station or an image of this tour.",
  character:
    "A character of the station's story takes one of a character's views, moves on by a tap or when his line ends, and faces a heading in degrees.",
  storyText:
    "That text of a block of the station's story is not one the tour can carry.",
  storyAdvance:
    "A block of a story moves on by a tap, or by itself after a number of seconds above 0.",
  storyStep:
    "A choice needs a question and at least two answers with words, each leading to a step of its story or to its end; a quiz needs a question, points of 0 or more and a right answer of its own.",
};

/** Said for a story's title the format refuses. */
const STORY_TITLE = "A story needs a name of at most 80 characters.";

/** A character the add asked for went (an undo, a remove) meanwhile. */
const NO_SUCH_CHARACTER =
  "That character is no longer in this tour - nothing was added.";

/** What the document calls a story's child: a block by its text, a choice
 *  by its prompt, a quiz by its question. */
function storyChildName(child: TourStoryChild): string {
  if (isTourStoryBlock(child)) return objectTitle(child);
  return child.kind === "choice" ? child.prompt : child.question;
}

/** Said for a free item whose file the tour on disk does not hold yet,
 *  naming its kind ("an audio", "a 3D model"). */
function unsavedRefusal(manifest: TourManifest, id: string): string {
  const place = tourChildPlace(manifest, id);
  const item =
    place === null || place.path.length > 0
      ? undefined
      : place.station.children[place.index];
  const what =
    item === undefined || !isTourBlockChild(item)
      ? "an item"
      : kindWithArticle(item.kind);
  return `Save the tour first: ${what} added here can go into a story once the tour's file holds it.`;
}

/** What the history calls the station's item or story `id`: a story by
 *  its title, a story's child as its delete does, a free item by the one
 *  rule (`objectTitle`). */
export function childCalled(manifest: TourManifest, id: string): string {
  const place = tourChildPlace(manifest, id);
  if (place === null) return "the item";
  if (place.story !== undefined) {
    const entry = place.story.children[place.index];
    return entry === undefined ? "the item" : storyChildName(entry);
  }
  const free =
    place.path.length > 0 ? undefined : place.station.children[place.index];
  if (free === undefined) return "the item";
  if (isStory(free)) return free.title;
  return isTourBlockChild(free) ? objectTitle(free) : "the item";
}

/** Said for a delete of the tour's last station. */
const LAST_STATION =
  "A tour needs at least one station, so its last station cannot be deleted.";

/** Said for a station placed where no map has a spot. */
const NOT_ON_MAP = "That spot is not on the map.";

/** Whether a pose is a spot on the map: finite numbers, latitude and
 *  longitude in range, and a heading or rotation (where it has one) of
 *  finite numbers. */
function onMap(geo: QrGeoPose): boolean {
  return (
    [geo.lat, geo.lon, geo.alt].every(Number.isFinite) &&
    Math.abs(geo.lat) <= 90 &&
    Math.abs(geo.lon) <= 180 &&
    (geo.headingDeg === undefined || Number.isFinite(geo.headingDeg)) &&
    (geo.rotation === undefined || geo.rotation.every(Number.isFinite))
  );
}

/** Said for a new order that does not name every station once. */
const NOT_AN_ORDER = "The new order must name every station of the tour once.";

/** Said for a narration asked of anything but a long text. */
const NOT_A_LONG_TEXT = "Only a long text can be read aloud.";

/** Said for a voice file of a type a tour cannot carry. */
const NOT_A_VOICE = `That file is not a sound file a tour can carry (${TOUR_MEDIA_EXTENSIONS.filter(
  (ext) => tourMediaTypeOf(ext)?.kind === "audio",
).join(", ")}).`;

/** Said for a timing without a voice to time. */
const NO_VOICE =
  "Add the voice first: a timing says when the voice reads each word.";

/** Said for a synthetic mark or a credit without a voice to describe. */
const NO_VOICE_TO_DESCRIBE =
  "Add the voice first: the synthetic mark and the credit describe it.";

/** Said for the words row without a voice. */
const NO_VOICE_FOR_WORDS =
  "Add the voice first: the words show while the voice plays.";

/** Said for words put on the sign of a text that is not a reading sign. */
const WORDS_ONLY_ON_A_SIGN =
  "Only a reading sign can show the words on the sign.";

/** Said when the tour's timing for a text cannot be read. */
const TIMING_UNREAD =
  "The tour's timing for this text could not be read, so it cannot be changed here.";

/** Said for a timing text over the format's cap. */
const TIMING_TOO_LARGE = `That timing is too large for a tour (over ${String(TOUR_TIMING_MAX_BYTES / 1_000_000)} MB).`;

/** A long text's narration as the inspector reads it (`narration`). */
export interface NarrationFacts {
  readonly kind: "narration";
  readonly hasVoice: boolean;
  /** The voice's asset id (null: no voice): what names one recording,
   *  so a page can tell the voice now held from one an undo replaced. */
  readonly audioId: string | null;
  /** The voice's length, when known. */
  readonly durationMs: number | null;
  /** The text of its read-along entry; null: it names none, or the entry
   *  could not be read (`timingUnread`). */
  readonly timingText: string | null;
  /** The entry is named but could not be read. */
  readonly timingUnread: boolean;
  /** The voice is marked synthetic (false without a voice). */
  readonly synthetic: boolean;
  /** Who speaks it, as stored ("": no credit). */
  readonly voiceCredit: string;
  /** Where the words show while the voice plays: "sign", the creator
   *  put them on the reading sign; null, in the box (the default). */
  readonly words: "sign" | null;
  /** The text's stored view: the words row is only for `reading`. */
  readonly view: string;
}

/** A change of a long text's narration (`editNarration`). */
export type NarrationChange =
  /** A voice file brought in: the narration's audio from now on (a timing
   *  it names is kept: the section says when it no longer fits). */
  | {
      readonly kind: "voice";
      readonly file: Blob;
      readonly fileName: string;
      readonly durationMs?: number;
    }
  /** The narration taken off, its timing with it. */
  | { readonly kind: "removeVoice" }
  /** The timing taken off, the voice kept. */
  | { readonly kind: "removeTiming" }
  /** The read-along entry's new text (a `TourTiming`, compact JSON). */
  | { readonly kind: "timing"; readonly text: string }
  /** Whether the voice is a synthetic one. */
  | { readonly kind: "synthetic"; readonly synthetic: boolean }
  /** Who speaks it, as typed: stored by `normalVoiceCredit` (trimmed,
   *  single-spaced, capped; empty takes the credit off). */
  | { readonly kind: "voiceCredit"; readonly text: string }
  /** Where the words show while the voice plays: on the reading sign, or
   *  (null) in the box at the bottom, the field's absence. */
  | { readonly kind: "words"; readonly value: "sign" | null };

/** Said for a size given to a block whose row has none. */
const NO_EXTENT = "This item has no size to set.";

/** Said for a plain folder the tour no longer carries. */
const NO_SUCH_FOLDER = "That folder is no longer in this tour.";

/** Said for a folder's scale out of the format's bounds. */
const FOLDER_SCALE_RANGE = `Its scale must be from ${String(TOUR_FOLDER_MIN_SCALE)} to ${String(TOUR_FOLDER_MAX_SCALE)} times.`;

/** Said for a folder's move or scale that would take one of its items
 *  beyond its station's reach. */
const FOLDER_TOO_FAR = `It cannot go that far: everything in a folder must stay within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station.`;
const NOT_A_MODEL_EDIT = "Only a 3D model has notes, sections and views.";

/** Said for a file given to an item made of words. */
const NOT_MADE_OF_A_FILE = "That item is not made from a file.";

/** Said for a poster given to anything but a free video. */
const NOT_A_FREE_VIDEO = "Only a video standing at a station takes a poster.";

/** Said for a file of another kind than the item is made from. */
const NOT_ITS_KIND = "That file is not of the kind this item is made from.";

/** Said for a view a block's kind does not have. */
const NOT_ITS_VIEW = "This block cannot be shown that way.";
/** Said when a model's view is asked of the block path. */
const MODEL_VIEW_ELSEWHERE = "A 3D model's view is set in its own fields.";
/** Said when a tag is asked of a block that is no picture. */
const ONLY_A_PICTURE_TAG = "Only a picture has a tag.";

const ONLY_A_PICTURE_VIEWPOINT = "Only a picture or a video has a viewpoint.";
const NO_VIEWPOINT = "This picture has no viewpoint to move yet.";

const NOT_A_VIEWPOINT = `A viewpoint needs a place within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station, a turn, a lens of ${String(TOUR_PICTURE_MIN_HFOV_DEG)} to ${String(TOUR_PICTURE_MAX_HFOV_DEG)} degrees and a depth of ${String(TOUR_PICTURE_MIN_DISTANCE_M)} to ${String(TOUR_PICTURE_MAX_DISTANCE_M)} m.`;

/** Whether the format keeps `vp`: finite numbers, a place within its
 *  offset bound on each axis, a turn of some length, its lens and depth
 *  in their bounds. */
function keptViewpoint(vp: TourPictureViewpoint): boolean {
  const numbers = [...vp.position, ...vp.rotation, vp.hfovDeg, vp.distanceM];
  return (
    vp.position.length === 3 &&
    vp.rotation.length === 4 &&
    numbers.every(Number.isFinite) &&
    vp.position.every((v) => Math.abs(v) <= TOUR_ITEM_MAX_OFFSET_M) &&
    Math.hypot(...vp.rotation) > 1e-6 &&
    vp.hfovDeg >= TOUR_PICTURE_MIN_HFOV_DEG &&
    vp.hfovDeg <= TOUR_PICTURE_MAX_HFOV_DEG &&
    vp.distanceM >= TOUR_PICTURE_MIN_DISTANCE_M &&
    vp.distanceM <= TOUR_PICTURE_MAX_DISTANCE_M
  );
}

/** Said for a size out of its row's bounds. */
function extentRange(spec: ExtentSpec): string {
  return `Its ${spec.label.toLowerCase()} must be from ${String(spec.min)} m to ${String(spec.max)} m.`;
}

/** Said when a photo's picture cannot be read for its copy. */
const PICTURE_UNREAD =
  "This photo's picture could not be read, so it cannot be copied.";

/** Said for heights that cannot be set: no number, or beyond what the
 *  item's station can carry. */
const HEIGHT_REFUSED = `That height cannot be set: an item must stay within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station.`;

/** Said when an edit could not be applied (the tour changed under it). */
const NOT_APPLIED = "That change could not be made to the tour as it is now.";

/** Said when a smaller file cannot replace an asset's: the tour does not
 *  hold the asset, or the new file is not one the format takes for it. */
const SWAP_REFUSED =
  "That smaller file could not replace the one in the tour: the tour no longer holds that file, or the new file is not of its kind.";

/** A swap whose record waited for the draft question and was dropped. */
const SWAP_DROPPED =
  "The smaller file was not applied: it was made before the answer about the unsaved changes.";

/** A station as the undo's words name it. */
function stationName(frame: { readonly title?: string }): string {
  return frame.title === undefined ? "a station" : `"${frame.title}"`;
}

/** Where the session backs its edits up: the objects' writes the phone
 *  shares (`draft-actions.ts`), and the tour's settings (QR-first M1b-2)
 *  with its details (W2). */
export interface EditorSessionDraft extends DraftObjectWrites {
  saveSettings(settings: EditorTourSettings): Promise<boolean>;
  /** Whether the last settings write did not land (absent: never). */
  settingsUnsaved?(): boolean;
  /** A file brought in, with its bytes: written before the record that
   *  names it; whether it landed. */
  saveAsset(asset: TourAsset, blob: Blob): Promise<boolean>;
  /** A smaller file for an asset (its new record), under the same id:
   *  written before the table and the document take it; whether it
   *  landed. `blob` undefined: back to what stands without one (the file
   *  on disk's bytes for its asset). `detail`: a made model's level of
   *  detail, kept with the smaller file. */
  swapAsset(
    asset: TourAsset,
    blob: Blob | undefined,
    originalChosen?: boolean,
    detail?: ShelfDetail,
  ): Promise<boolean>;
}

/** One image a tour may show as its cover (W2): a placed photo, or an
 *  image the tour carries as a content asset. */
interface CoverChoice {
  readonly id: string;
  /** Its entry in the zip (`content/<id>.jpg`). */
  readonly image: string;
}

export interface EditorSession {
  /** The asset shelf of this open (`asset-shelf.ts`): every file brought
   *  in is queued there to be made smaller, an opened tour's files wait
   *  for "Optimize this tour". The page closes it with the tour. */
  readonly shelf: AssetShelf;
  /** The model import of this open (`model-import-runner.ts`): a glTF
   *  or a zip dropped is converted here into a model the tour takes,
   *  shown on the shelf while it converts. The page closes it with the
   *  tour, with the shelf. */
  readonly imports: ModelImportRunner;
  /** The tour as it stands with the edits, for the rail and the map. */
  model(): EditorModel;
  /** Edits and deletions not yet in a saved file, by content: a text
   *  edited back to the tour's own is no change (E2a review #10). */
  changeCount(): number;
  /** The ids of the notes with an edit or a move not yet saved. */
  pendingIds(): string[];
  /** The name every save of this open is written under: the opened
   *  file's, made safe (the Finish's rule). The page names the walk's
   *  file after it before a save ran. */
  savedName(): string;
  /** The tour's "needs no GPS" setting as it stands with the edits
   *  (QR-first M1b-2, owner Q-QF-1). */
  needsNoGps(): boolean;
  /** Turn it on or off: one pending change while it differs from the
   *  saved file, none once it is back at the file's own value. */
  setNeedsNoGps(on: boolean): { kind: "changed" | "unchanged" };
  /** The tour's name, description, cover and contact as they stand with
   *  the edits (W2); a cover whose image is gone (a deleted photo) is
   *  none. */
  details(): DetailsForm;
  /** Change them all at once (the "Tour details" dialog): each field that
   *  differs from the saved file is one pending change, an emptied field
   *  removes the detail. Refused in plain words, changing nothing, for
   *  what the format would drop. */
  setDetails(next: DetailsForm, needsNoGps?: boolean): DetailsOutcome;
  /** The images the tour may show as its cover: its placed photos and
   *  image assets, as they stand with the edits. */
  coverChoices(): CoverChoice[];
  /** The tour's declared characters as they stand. */
  characters(): readonly TourCharacter[];
  /** A character declared for the tour under an id the tour mints (a
   *  library's own id never enters the tour): his four poses and his
   *  picture brought in as images, untouched by the asset shelf
   *  (`addFile`'s `asMade`), then one step. The same four poses declared
   *  already are refused before the picture is brought in. Refused in
   *  words, changing nothing, for a file the tour cannot carry or a
   *  declaration the document refuses (`characterRefusal`). */
  declareCharacter(input: {
    readonly name: string;
    readonly image: Blob;
    readonly frames: Blob;
  }): Promise<
    | { kind: "declared"; character: TourCharacter; backedUp: boolean }
    | EditorRefusal
  >;
  /** A declared character taken out, as one step, and his files' entry
   *  off the shelf (back with an undo or `restoreCharacter`, the shelf
   *  putting back a card the tour names again); refused in words while
   *  an item names him (`characterRemoveRefusal`). */
  removeCharacter(id: string): { kind: "removed" } | EditorRefusal;
  /** A declared character's picture, for its thumbnail; undefined when
   *  the tour does not hold it. */
  characterImage(id: string): Promise<Blob | undefined>;
  /** A character just removed declared again as he was (the Characters
   *  list's Undo): one step; refused in words where the document refuses
   *  him (`characterRefusal`: a picture the tour no longer holds, the same
   *  four poses declared again meanwhile). */
  restoreCharacter(
    character: TourCharacter,
  ): { kind: "declared" } | EditorRefusal;
  /** The declared character `characterId` as a new entry at the end of a
   *  story (`newCharacterEntry`), standing at its station's free spot
   *  (`freeStorySpot`: clear of its free items and its stories' entries)
   *  on the ground there by `groundAt` (the anchor's height where none has
   *  loaded, or none is given): one step. */
  addCharacterToStory(
    storyId: string,
    characterId: string,
    groundAt?: (place: {
      readonly lat: number;
      readonly lon: number;
    }) => number | null,
  ): { kind: "added"; id: string } | EditorRefusal;
  /** What the setting's warnings are about: the code-less stations, the
   *  stations on a code the viewer cannot use, and whether a code can
   *  place the tour (`no-gps-check.ts`). */
  noGpsCheck(): NoGpsCheck;
  editText(
    id: string,
    text: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Set one of a block's other text fields (`block-fields.ts`): of a
   *  free block (a short text's description, a picture's title, caption
   *  or alt text, a model's title, a long text's title and body) or of a
   *  block a station's story shows (`storyBlockFields`, an edit of its
   *  station): one step; a blank text removes the field; refused in
   *  words, changing nothing, over its cap, for a text the block needs
   *  emptied or for an id the tour does not carry. A free short text's
   *  caption is its pin text: it goes `editText`'s way. */
  editBlockField(
    id: string,
    field: string,
    value: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Set a free block's view, one its kind may stand free in
   *  (`TOUR_FREE_BLOCK_VIEWS`: no step shows a free block, so the format
   *  refuses a text or a picture a card): one step. Refused in words,
   *  changing nothing, for an id the tour does not carry, a model (its view
   *  is `editModel`'s) and any other view. */
  editBlockView(
    id: string,
    view: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Set a picture's or a video's viewpoint (`viewpoint`; null: a fresh
   *  one in front of it, `mintViewpoint`): one step. A switch to a view
   *  seen from a viewpoint (`editBlockView`: a picture's viewpoint views,
   *  a video's stand-here) gives one without one its first. Refused in
   *  words for an id the tour does not carry, a block that is neither and
   *  a viewpoint the format would not keep. */
  editPictureViewpoint(
    id: string,
    viewpoint: TourPictureViewpoint | null,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Move a picture's viewpoint to where its handle in the 3D view was
   *  let go (`geo`): its place, and the facing of `geo`'s heading, its
   *  pitch, lens and depth kept (`viewpointAt`): one step, as
   *  `editPictureViewpoint`. Refused in words for an id the tour does not
   *  carry, a block that is neither a picture nor a video, and one with
   *  no viewpoint. */
  moveViewpoint(
    id: string,
    geo: QrGeoPose,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Move a story's posed entry to where its disc in the 3D view was let
   *  go (`geo`), written back into its story in place: its facing kept
   *  (the disc does not turn it), one step. Refused in words for an id
   *  that is no story's entry, a spot on no map, and one beyond its
   *  station's reach. */
  moveStoryEntry(
    id: string,
    geo: QrGeoPose,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Show or hide a picture's tag (a cut-out's, `showTag`): one step;
   *  shown is the field's absence. Refused in words for an id the tour
   *  does not carry and a block that is no picture. */
  editPictureTag(
    id: string,
    shown: boolean,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Delete (undone by `undo`, also after a save wrote it: a photo's
   *  picture is kept for that). Refused, deleting nothing, for an id the
   *  tour no longer carries. */
  remove(id: string): { kind: "deleted" } | EditorRefusal;
  /** Place a new object (the phone places in AR; the 3D view's Add pin
   *  places one in the selected station): refused for an id the tour
   *  carries and for a spot further from its station than a tour can
   *  carry. */
  place(object: TourObject): { kind: "placed" } | EditorRefusal;
  /** Move a station's frame (D17): its items move rigidly with it.
   *  Refused for a station the tour does not carry, and for a locked one
   *  (`stationLocked`): position, height and heading alike. */
  moveStation(
    stationId: string,
    geo: QrGeoPose,
  ): { kind: "moved" } | EditorRefusal;
  /** Set a station's name, found radius (its preload radius twice it),
   *  description or card picture (`StationEdit`): one step; refused in
   *  words, changing nothing, for what the format would refuse. */
  editStation(
    stationId: string,
    edit: StationEdit,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Add an empty station at a point, named by its place in the tour. */
  addStation(at: {
    readonly lat: number;
    readonly lon: number;
    readonly alt: number;
  }): { kind: "added"; stationId: string } | EditorRefusal;
  /** Delete a station with its items: one step.
   *  Refused for the tour's last station. */
  deleteStation(stationId: string): { kind: "deleted" } | EditorRefusal;
  /** A new empty story "New story" after the station's stories, "New
   *  story n" with the least n from 2 while that name is taken: one step. */
  addStory(stationId: string): { kind: "added"; id: string } | EditorRefusal;
  /** A story's title: one step; refused for one the format cannot carry,
   *  `unchanged` for the same one. */
  renameStory(
    storyId: string,
    title: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** Delete a story with its children: one step; `children` says how many
   *  went, `stationGone` whether its station went with it (an untitled
   *  automatic station nothing else kept). */
  deleteStory(
    storyId: string,
  ):
    { kind: "deleted"; children: number; stationGone: boolean } | EditorRefusal;
  /** Copy a story right after itself, "... copy", with everything it
   *  holds under new ids: one step; `held` while it waits for the draft
   *  question. */
  duplicateStory(
    storyId: string,
  ):
    | { kind: "duplicated"; id: string }
    | EditorHeld<{ kind: "duplicated"; id: string }>
    | EditorRefusal;
  /** A new entry at the end of a story, or before its child at `at`
   *  (0-based): one step. */
  addToStory(
    storyId: string,
    kind: TextAddKind,
    at?: number,
  ): { kind: "added"; id: string } | EditorRefusal;
  /** A made entry at the end of a story (a file's, `new-file-item.ts`),
   *  or before its child at `at`: one step. Refused for a story the
   *  tour does not carry and for an id it carries already. */
  addEntryToStory(
    storyId: string,
    child: TourStoryChild,
    at?: number,
  ): { kind: "added"; id: string } | EditorRefusal;
  /** A new choice or quiz at the end of a story (`newStoryStep`), or
   *  before its child at `at`: one step. */
  addStepToStory(
    storyId: string,
    kind: StepKind,
    at?: number,
  ): { kind: "added"; id: string } | EditorRefusal;
  /** Delete a story's child: one step; `answers` says how many answers
   *  that led to it now go on to the next child. */
  deleteStoryChild(
    id: string,
  ): { kind: "deleted"; answers: number } | EditorRefusal;
  /** How a story's block moves on: on a tap, or by itself after `afterS`
   *  seconds. One step. */
  setStoryAdvance(
    id: string,
    advance: StationStoryAdvanceEdit["advance"],
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** A story's choice or quiz written whole (`step.id` names it): its
   *  words, its answers, where each leads. One step; refused in words for
   *  a step the format refuses. */
  setStoryStep(
    step: TourChoice | TourQuizEntry,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** An item of a station moved `to` another place in its station (a
   *  story's id for a story): one step. `answers` says how many answers
   *  that led to it now go on to the next entry, `floored` that it took
   *  its kind's view to stand in the world. Refused in words for a move
   *  the format cannot carry (`station-children-moves.ts`). */
  moveChild(
    id: string,
    to: ChildMoveTo,
  ):
    | { kind: "moved"; answers: number; floored: boolean }
    | { kind: "unchanged" }
    | EditorRefusal;
  /** Station items moved onto other places at once (a Paste of a cut):
   *  ONE step for the lot, `answers` summed and `floored` for any, as
   *  `moveChild` says them; one move refused refuses the lot, in its
   *  words. `held` while the edit waits for the draft question, as for
   *  `duplicateFolder`. */
  moveChildren(
    moves: readonly { readonly id: string; readonly to: ChildMoveTo }[],
  ):
    | EditorMoved
    | EditorHeld<EditorMoved>
    | { kind: "unchanged" }
    | EditorRefusal;
  /** Put the stations in `order` (every station once): one step.
   *  `held` while it waits for the draft question. */
  reorderStations(
    order: readonly string[],
  ):
    | { kind: "reordered" | "unchanged" }
    | EditorHeld<{ kind: "reordered" }>
    | EditorRefusal;
  /** Copy a station beside itself with its items (a photo's picture read
   *  first, and held under the copy's id): one step. Held when it waits
   *  for the draft question, as for `duplicateFolder`. */
  duplicateStation(
    stationId: string,
  ): Promise<
    | { kind: "duplicated"; stationId: string }
    | EditorHeld<{ kind: "duplicated"; stationId: string }>
    | EditorRefusal
  >;
  /** Copy an item 1.5 m beside itself in its station: one step. Held
   *  when it waits for the draft question, as for `duplicateFolder`. */
  duplicateObject(
    id: string,
  ): Promise<
    | { kind: "duplicated"; id: string }
    | EditorHeld<{ kind: "duplicated"; id: string }>
    | EditorRefusal
  >;
  /** Set items' altitudes (the ground the page measured under them): ONE
   *  step for all; refused whole for an unknown id or a height that cannot
   *  be set. */
  groundItems(
    items: readonly { readonly id: string; readonly alt: number }[],
  ): { kind: "grounded" | "unchanged" } | EditorRefusal;
  /** One of a model's own edits (`model-edits.ts`: its view, notes,
   *  sections, clip): one step. The default rule (a first note
   *  switches `placed` to `hotspots`, the last one deleted switches it
   *  back) applies only to a model placed in this session whose view the
   *  creator has not touched: a view read from the file, or chosen here
   *  (the chip already pressed included), is never overridden. Refused in words, changing nothing, for an id the
   *  tour does not carry, a block that is not a model, or what the format
   *  would refuse. */
  editModel(
    id: string,
    edit: ModelEdit,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** The narration of the free long text `id`: its voice, and its
   *  read-along text as it stands here (read from the newest bytes when
   *  this page has not set it). Refused for an id the tour does not carry
   *  and for anything but a long text. */
  narration(id: string): Promise<NarrationFacts | EditorRefusal>;
  /** Change it (`NarrationChange`): one step, undone like any other, the
   *  voice and the timing written by the next save. Refused in words,
   *  changing nothing, for an id the tour does not carry, a block that is
   *  not a long text, a file that is not a sound file, a synthetic mark or
   *  a credit without a voice, a timing without a
   *  voice or over the format's cap, and a timing whose written text
   *  could not be read first (what an undo would bring back).
   *  `notBackedUp`: the voice is in the tour, but the draft could not
   *  keep its file (the page says so). */
  editNarration(
    id: string,
    change: NarrationChange,
  ): Promise<
    | { kind: "edited" | "unchanged"; readonly notBackedUp?: true }
    | EditorRefusal
  >;
  /** Set a block's size, the number its placement row's dots change (a
   *  model's largest side, 0.05 m to 500 m; a picture's width, 0.05 m to
   *  50 m; a ground arrow's scale, 1 to 40): one step. Refused for a block whose row has no size, or a
   *  value out of the row's bounds. */
  setExtent(
    id: string,
    value: number,
  ): { kind: "resized" | "unchanged" } | EditorRefusal;
  /** Put a plain folder's origin at a whole pose (position, height and
   *  turn): its items move rigidly with it, each keeping its pose in it.
   *  One step. Refused for a folder the tour lacks, a spot on no map, and
   *  a move that takes any of its items beyond its station's reach. */
  moveFolder(
    folderId: string,
    geo: QrGeoPose,
  ): { kind: "moved" | "unchanged" } | EditorRefusal;
  /** Delete a plain folder with everything it holds, its items and the
   *  folders inside it: ONE step, which `undo` takes back (a photo's
   *  picture kept for that, as `remove` keeps it). `items`: how many
   *  items went. Refused for a folder the tour lacks. */
  deleteFolder(
    folderId: string,
  ): { kind: "deleted"; items: number } | EditorRefusal;
  /** Copy a plain folder beside itself (1.5 m east, right after it in
   *  its holder) with everything it holds, every id new (a photo's
   *  picture read first, and held under its copy's id): ONE step.
   *  Refused for a folder the tour lacks, a photo whose picture cannot be
   *  read, and a copy that would take an item beyond its station's
   *  reach. `held` while the edit waits for the draft question
   *  (`draft-edit-gate.ts`): `landed` gives the copy once it is in the
   *  tour, or null when it never got there (its pictures dropped). */
  duplicateFolder(
    folderId: string,
  ): Promise<
    | { kind: "duplicated"; folderId: string }
    | EditorHeld<{ kind: "duplicated"; folderId: string }>
    | EditorRefusal
  >;
  /** Paste copies of notes and plain folders into the station
   *  `toStationId` (`clipboard.ts`'s `pasteOf` says which): each with
   *  everything it holds and every id new, a photo's picture read first
   *  and held under its copy's id. Into a note's or folder's own station
   *  the copy Duplicate makes; into another one, standing there as the
   *  original stands in its own (a note out of any folder). ONE step for
   *  the lot. `objects` and `folders`: the copies' ids, in the plan's
   *  order. Refused for anything the tour lacks (the target station too),
   *  a picture that cannot be read, a tour that changed during that read,
   *  and a copy beyond its station's reach. `held` while the edit waits
   *  for the draft question, as for `duplicateFolder`. */
  paste(plan: {
    readonly toStationId: string;
    readonly shiftM?: number;
    readonly objects: readonly string[];
    readonly folders: readonly {
      readonly stationId: string;
      readonly folderId: string;
    }[];
  }): Promise<EditorPasted | EditorHeld<EditorPasted> | EditorRefusal>;
  /** Copies of the stations `plan.stations` with their items (each
   *  photo's picture read first, as for `duplicateStation`), after the
   *  station `plan.afterStationId` in the tour's order and beside it, in
   *  the order given: ONE step. `stations`: the copies' ids. Refused for
   *  a station the tour lacks and a picture that cannot be read; `held`
   *  while the edit waits for the draft question. */
  pasteStations(plan: {
    readonly afterStationId: string;
    readonly stations: readonly string[];
  }): Promise<
    EditorPastedStations | EditorHeld<EditorPastedStations> | EditorRefusal
  >;
  /** Copies of the stories `plan.stories` (everything in them under new
   *  ids, titled "... copy") into the station `plan.toStationId`, after
   *  the story `plan.afterStory` (null: after its last story), in the
   *  order given: ONE step. `stories`: the copies' ids. Refused for a
   *  story the tour lacks; `held` while it waits for the draft
   *  question. */
  pasteStories(plan: {
    readonly toStationId: string;
    readonly afterStory: string | null;
    readonly stories: readonly string[];
  }): EditorPastedStories | EditorHeld<EditorPastedStories> | EditorRefusal;
  /** Set a plain folder's scale (0.1 to 10 times): its whole group grows
   *  about its origin, sizes and distances alike. One step. Refused for a
   *  folder the tour lacks, a scale out of the bounds, and one that takes
   *  any of its items beyond its station's reach. */
  scaleFolder(
    folderId: string,
    value: number,
  ): { kind: "resized" | "unchanged" } | EditorRefusal;
  /** Put an item at a whole pose (position, height and turn): it keeps
   *  its station, or changes to `joinStation`; `newStation` starts a
   *  station of its own where it stands. One step. Refused for a spot its
   *  station cannot carry. */
  pose(
    id: string,
    geo: QrGeoPose,
    options?: {
      readonly newStation?: boolean;
      readonly joinStation?: string;
    },
  ): { kind: "moved" } | EditorRefusal;
  /** Give an item a station of its own where it stands, turned as it is
   *  ("Move to a new station"): one step; says the station it made. */
  moveToNewStation(
    id: string,
  ): { kind: "moved"; stationId: string } | EditorRefusal;
  /** Take back the newest edit (W2): the tour goes back to how it stood
   *  before it - an edit like any other, pending until saved and written
   *  to the draft. A note brought back after a save wrote its delete is
   *  not offered by a later open's draft, though (it places nothing new):
   *  that undo lasts this tab (M4a review #2). Refused while a save runs. */
  undo(): UndoOutcome;
  /** Take an undone edit again; a new edit drops what could be redone. */
  redo(): UndoOutcome;
  /** Counts every edit, undo and redo: a page holding an older offer
   *  (the delete toast's Undo) tells whether it is still the newest. */
  revision(): number;
  /** A photo's picture this session holds and the opened file may not (one
   *  an undo brought back after a save took it out), for the card. */
  pictureOf(id: string): Blob | undefined;
  /** Bring a file into the tour (a voice; a picture, a video, a sound or
   *  a model): read at once, so a source moved later does not matter,
   *  checked against what a tour can carry (`readTourFile`), named by its
   *  content hash - the same bytes are one file however many items use
   *  them - and kept in the session's files table and the draft before
   *  it is listed. No step of its own: the edit naming it is. Refused in
   *  words, changing nothing, for a type `kinds` does not take, a size
   *  over the caps, a file that cannot be read, a model with nothing to
   *  show. */
  addFile(
    file: Blob,
    fileName: string,
    kinds?: readonly TourAssetKind[],
    options?: AddFileOptions,
  ): Promise<EditorFileAdded | EditorRefusal>;
  /** Make the item `id` - a free block or a block a station's story
   *  shows, made from a file (`block-file.ts`) - from `file` from now on:
   *  brought in as `addFile` does, for the block's own file kind, then
   *  one step (the file itself takes none). A free picture's inline
   *  record follows its file; a video in a story takes the poster minted
   *  for the new file, or none. Refused in words, changing nothing, for
   *  an id the tour does not carry, a block made of words, and a file
   *  `addFile` refuses. */
  setItemFile(
    id: string,
    file: Blob,
    fileName: string,
  ): Promise<
    { kind: "edited" | "unchanged"; backedUp: boolean } | EditorRefusal
  >;
  /** The picture `image` (a frame of the clip, as the inspector's "Use
   *  current frame" grabs it) the free video `id`'s poster from now on:
   *  brought in as `addFile` does, then one step. Refused in words,
   *  changing nothing, for an id that is no free video and a picture
   *  `addFile` refuses. */
  setVideoPoster(
    id: string,
    image: Blob,
  ): Promise<
    { kind: "edited" | "unchanged"; backedUp: boolean } | EditorRefusal
  >;
  /** The item `id` made from the file `assetId` the tour lists already (a
   *  file on the shelf, its "Use in..."): one step, as `setItemFile` once
   *  its file is in; a video in a story takes the poster minted with it
   *  (`posterOf`), or none. Refused in
   *  words, changing nothing, for an id or a file the tour does not carry,
   *  a block made of words and a file of another kind. */
  setItemAsset(
    id: string,
    assetId: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal;
  /** A file the tour lists, by its id: brought in here or in the written
   *  tour; undefined for none. */
  assetOf(id: string): TourAsset | undefined;
  /** The poster minted with the video `assetId` this session brought in;
   *  undefined for none (another kind, an opened tour's video). */
  posterOf(assetId: string): TourAsset | undefined;
  /** The bytes of a file this session brought in, by its id (the
   *  shelf's thumbnails); undefined for one of the opened tour. */
  addedFileOf(id: string): Blob | undefined;
  /** What deleting the shelf's file `assetId` would do, in plain words
   *  (`fileDeleteWords`: "Deletes 2 items, removes it from 1 other."),
   *  or why it cannot be deleted: a long text shows it inside its words,
   *  the shelf no longer holds it. A declared character's file is his
   *  shelf entry: its delete takes him out with his files, refused while
   *  an item names him (`characterRemoveRefusal`'s words). */
  deletePlan(assetId: string): { kind: "plan"; words: string } | EditorRefusal;
  /** Delete the shelf's file `assetId` with every use of it (the shelf's
   *  delete of a file in use), as `deletePlan` says: the items made of it
   *  go, the others lose it, in one step (`fileUsesDeleted`) - an undo
   *  like any other, which brings the file's card back with its items
   *  (the shelf puts back a card whose file an item names again) - then
   *  its card. `what` names the step. Where nothing used the file any
   *  more (a confirm gone stale) no step is made and only its card goes:
   *  `undo` then puts the card back, as the plain delete's Undo does.
   *  A declared character's file takes him out as `removeCharacter`
   *  does, as one step. Refused, changing nothing, as `deletePlan`
   *  refuses. */
  deleteFileAndUses(assetId: string):
    | {
        kind: "deleted";
        what: string;
        words: string;
        undo?: () => void;
      }
    | EditorRefusal;
  /** How many places use the file `assetId` (`fileUseCount`: items,
   *  station cards, the cover): what its "Replace everywhere" switches; 0
   *  where it is not offered - nothing uses the file, or the replace
   *  would be refused whatever file is picked (a character is drawn with
   *  it). */
  replaceCount(assetId: string): number;
  /** "Replace everywhere": `file` brought in as `addFile` does, for the
   *  kind of `assetId` (it goes on the shelf like any file), then every
   *  use of `assetId` switched to it in one step (`fileReplaced`) - the
   *  items made of it, the ones mentioning it, the pictures a long text
   *  shows, a station's card, the tour's cover; a video made of it takes
   *  the new video's poster, or none. Refused in words, changing nothing in the tour, for a file the
   *  shelf does not hold, a file a character of the tour is drawn with, a
   *  file of another kind (`addFile`'s refusal), the same file, and a
   *  file nothing uses. */
  replaceFile(
    assetId: string,
    file: Blob,
    fileName: string,
  ): Promise<
    | { kind: "replaced"; what: string; items: number; backedUp: boolean }
    | EditorRefusal
  >;
  /** What the next save adds to the newest written file: the files
   *  brought in, the timing texts and the copied or restored photos'
   *  pictures it does not hold yet. */
  addedBytes(): number;
  /** What the tour weighs now: the newest written file (the opened one
   *  before a save) and the files added since - what an in-place save
   *  rewrites, so what the autosave's cap is judged by. */
  tourBytes(): number;
  /** What the next in-place save rewrites: the newest written file and
   *  only the added bytes that write keeps (a file nothing names any more
   *  is left out). What the autosave's cap is judged by. */
  nextSaveBytes(): number;
  /** A file brought in, by its entry (`content/<id>.<ext>`), until a
   *  save wrote it: what a preview shows. Resolved by the id the entry
   *  names, so the path a placed picture still names after a swap reads
   *  the smaller file. */
  contentOf(path: string): Blob | undefined;
  /** A smaller file in place of an asset's, under the same id (so no
   *  item, narration or step changes): kept in the files table and listed
   *  at its new path (`assetOptimized`, no step). The next save writes it
   *  and removes the old entry; one already running writes the original.
   *  Written to the draft first, then the table and the document in one
   *  synchronous step (the table is by id: a save between them would
   *  write the new bytes under the old path). Refused in words, changing
   *  nothing, for an id the tour does not hold, a path the format would
   *  refuse for that asset's kind, or the record the tour already lists -
   *  judged before the draft's write and again after it. */
  swapAsset(
    id: string,
    file: AssetSwap,
  ): Promise<EditorSwapped | EditorRefusal>;
  /** Put a draft's work back by the session's own rules (M6 E2c): an
   *  object the tour carries gets the draft's version, a deletion its
   *  tombstone; live work on an id wins, and an id the tour no longer
   *  carries is skipped. The settings likewise: a change made here since
   *  the open wins, and an applied one counts among `changed`. What was
   *  applied is written to the draft again; it is one step to undo. */
  restore(work: EditorRestore): { changed: number; deleted: number };
  /** Build the saved zip from the newest bytes; edits made while it runs
   *  wait for the next save. Saves run one after another: one called
   *  while another runs starts when it ends (E2a review #9). */
  save(options: {
    readonly keepScan: boolean;
    /** The page writes it over the opened file (D33's resave reads where
     *  that file stands in the history). Default: a download. */
    readonly inPlace?: boolean;
  }): Promise<EditorSave>;
  /** A copy of the tour as it stands, built from the newest bytes as a
   *  save is ("Save a copy…"), queued with the saves - but not landed:
   *  the tour's own file and its pending edits stay as they were. Rejects
   *  with `TOUR_REPLACED` once another open replaced this one. */
  saveCopy(options: { readonly keepScan: boolean }): Promise<EditorSave>;
  /** The walk recording's entries in the newest bytes (W2, D19): none
   *  once it was moved out, or when the last save left it out. */
  walkEntries(): Promise<string[]>;
  /** Build the move of the walk out (`WalkMove`), queued with the saves;
   *  refused, in words, when there is no walk. Bringing a walk back is a
   *  later feature. */
  moveWalkOut(): Promise<WalkMove | EditorRefusal>;
  /** The debug data of the OPENED file as a debug bundle (M2 of the
   *  debug-captures plan: "Save the debug data" after a save
   *  that left the walk out - the newest bytes then carry none, and the
   *  move refuses), queued with the saves; refused, in words, when the
   *  opened file carries no walk. Changes nothing of the session. */
  debugData(): Promise<DebugBundleBuilt>;
  /** The tour a debug bundle saved now names, and the one an added debug
   *  data file is compared with (`bundleMatchesTour`, M2 step 5 of the
   *  debug-captures plan): a listed tour's series, the title of the newest
   *  written file (an edit not yet saved is not the file's), the file's
   *  name. */
  debugTour(): DebugBundleTour;
}

export function createEditorSession(input: {
  readonly session: TourSession;
  /** The tour as opened (`openTourForEditing`). */
  readonly manifest: TourManifest;
  readonly levels: ReadonlyMap<string, QrLevel>;
  /** The file's name for the model's title (default: the session's). */
  readonly fileName?: string;
  /** Where every edit, move, delete and undo is backed up (M6 E2c); none
   *  in a test that does not need it. */
  readonly draft?: EditorSessionDraft;
  /** Read a photo's picture by its entry (`content/<id>.jpg`) when it is
   *  deleted, so an undo after a save can bring it back (default: the
   *  opened file's; the page reads its copy of what it last wrote). */
  readonly loadPhoto?: (image: string) => Promise<Blob>;
  /** The store holding the tour document (D29): the page's own, so its
   *  views read the same state; a fresh one when absent (tests). Opening
   *  the session opens the document in it - whatever it held is gone. It
   *  holds `EDITOR_SESSION_SLICES`. */
  readonly store?: EditorSessionStore;
  /** Whether a station's pose is locked (the page's view state): its move,
   *  turn and lift are then refused; its radius, name, delete and copy
   *  stay open. None: nothing is locked (the phone, a test). */
  readonly stationLocked?: (stationId: string) => boolean;
  /** What a file brought in is measured by (the page's model loader and
   *  video element, `readTourFile`); none: a model is taken unmeasured
   *  and a video without a poster. */
  readonly fileReaders?: Pick<
    TourFileContext,
    "measureModel" | "videoLookOf" | "limits" | "shrinks"
  >;
  /** The shelf's optimizers, one row per kind (default: this build's,
   *  `ASSET_OPTIMIZERS`); a kind with one may bring a file over the caps
   *  in (`shrinks`, unless `fileReaders` says otherwise). */
  readonly optimizers?: OptimizerTable;
  /** The Worker the optimizers hand their heavy part to (default: the
   *  module Worker, spawned on the first run that needs it). */
  readonly optimizerHost?: OptimizerHost;
  /** The Worker the model import converts in (default: its own module
   *  Worker, spawned on the first conversion, let go after each). */
  readonly importHost?: OptimizerHost;
}): EditorSession {
  const { session, levels } = input;
  const store: EditorSessionStore =
    input.store ?? createTourViewerStore(undefined, EDITOR_SESSION_SLICES);
  // A tour without an id of its own is given one, once (Q-I).
  store.dispatch(
    tourDocumentActions.opened({
      manifest: input.manifest,
      newTourId: newTourId(),
    }),
  );
  /** This session's open: a later one in the same store makes every edit
   *  here refused and every save of it land nowhere. */
  const generation = doc().generation;

  // What follows is imperative resources only (root CLAUDE.md, "App state
  // lives in the Redux store"): the files table, and the saves'
  // own (the newest bytes, the queue) in the
  // document's save (`tour-document-save.ts`), whose status is the slice's.
  /** The files table, by asset id (Blobs are never state): the files
   *  brought in here (`addedAssets`), and the pictures of photos deleted
   *  or copied here - a captured photo's id is its picture's - for an
   *  undo after a save took them out. Kept until the tour closes: an undo
   *  after a save may name any of them again. */
  const files = new Map<string, Blob>();
  /** Pictures being read: a save waits for them, so an undo right after
   *  the save that wrote a photo's delete finds its picture. */
  const pictureReads = new Set<Promise<void>>();
  const loadPhoto =
    input.loadPhoto ?? ((image: string) => session.loadContentEntry(image));
  /** The names the files brought in here had, by asset id: what a save
   *  refused for one still too large says. */
  const fileNames = new Map<string, string>();
  const limits = input.fileReaders?.limits ?? TOUR_FILE_LIMITS;
  const saves = createTourSaves({
    tour: session,
    generation,
    fileOf: (id) => files.get(id),
    picturesRead: () => Promise.all(pictureReads),
    maxFileBytes: limits.maxEntryBytes - limits.marginBytes,
    fileNameOf: (id) => fileNames.get(id),
    shrinking: (id) => {
      const phase = store.getState().assetShelf.entries[id]?.phase;
      return phase === "queued" || phase === "running";
    },
  });
  /** What the opened file weighs: its entries' sizes. */
  const openedBytes = session.entries.reduce((sum, e) => sum + e.size, 0);
  /** The saved file's name: the opened one's, made safe (the Finish's rule). */
  const savedName = saves.fileName;
  /** The name the page shows when the tour has no title. */
  const shownName = input.fileName ?? savedName;

  const draft = input.draft;
  if (draft !== undefined) {
    // The draft follows the document (`tour-document-draft.ts`), after
    // each reducer - never from `store.subscribe`.
    store.listenToDocument({
      predicate: isDocumentEdit,
      effect: (_action, api) => {
        const after = selectTourDocument(api.getState());
        if (after.generation !== generation) {
          api.unsubscribe();
          return;
        }
        followDocument(
          draft,
          selectTourDocument(api.getOriginalState()),
          after,
          (id) => files.get(id),
        );
      },
    });
  }

  function doc(): TourDocumentState {
    return selectTourDocument(store.getState());
  }

  /** The document as this session opened it; null once another open
   *  replaced it. */
  function mine(): TourDocumentState | null {
    const state = doc();
    return state.generation === generation ? state : null;
  }

  /** The document as this session reads it: the store's while this open
   *  is the newest, else as it stood when another open replaced it - a
   *  replaced session never reads another tour (the r875 milestone review
   *  #4). */
  let last = doc();
  // Kept after every change of the document while this open is the newest
  // - an edit or a save's landing that no read of the session followed
  // included - so "as it stood when replaced" is that, not the last read
  // before it. The listener middleware runs the effect synchronously
  // after the reducer, inside the dispatch, so `last` is never behind.
  store.listenToDocument({
    predicate: (_action, after, before) =>
      selectTourDocument(after) !== selectTourDocument(before),
    effect: (_action, api) => {
      const state = selectTourDocument(api.getState());
      if (state.generation === generation) last = state;
      else api.unsubscribe();
    },
  });
  function own(): TourDocumentState {
    const state = mine();
    if (state !== null) last = state;
    return last;
  }

  /** The written tour (this session's). */
  function written(): TourManifest {
    return own().written ?? input.manifest;
  }

  /** The tour as it stands, frames and settings applied. */
  function now(): TourManifest {
    return manifestNow(own()) ?? input.manifest;
  }

  const notInTour: EditorRefusal = { kind: "refused", reason: NOT_IN_TOUR };
  /** The models the default view rule may still switch (`editModel`):
   *  those placed in this session whose view the creator has not touched.
   *  Every model read from the file, restored from a draft or copied counts
   *  as the creator's choice, so a reopen never hands a saved view back to
   *  the rule. A view chosen - the chip already pressed too - takes a model
   *  out for good; an undo does not put it back. */
  const defaultViews = new Set<string>();

  /** Where the item `id` stands in its station's frame (its folders
   *  composed in); the station's anchor for one the stations lack. */
  function stationPoseOf(id: string): {
    readonly position: readonly number[];
    readonly rotation: readonly number[];
  } {
    for (const station of now().stations) {
      const place = posedEntryOf(station, id)?.place.inStation;
      if (place !== undefined && place !== null) return place;
    }
    return { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
  }

  /** Write the viewpoint `next` makes of the picture or video `id`'s
   *  (none: it has none to change) as one step, refused in words for an
   *  id the tour does not carry, a block that is neither, no viewpoint
   *  and one the format would not keep. */
  function writeViewpoint(
    id: string,
    next: (vp: TourPictureViewpoint | undefined) => TourPictureViewpoint | null,
  ): { kind: "edited" | "unchanged" } | EditorRefusal {
    const found = find(id);
    if (found === undefined) return notInTour;
    const object = found.object;
    if (object.kind !== "picture" && object.kind !== "video") {
      return { kind: "refused", reason: ONLY_A_PICTURE_VIEWPOINT };
    }
    const viewpoint = next(object.viewpoint);
    if (viewpoint === null) return { kind: "refused", reason: NO_VIEWPOINT };
    if (!keptViewpoint(viewpoint)) {
      return { kind: "refused", reason: NOT_A_VIEWPOINT };
    }
    if (sameJson(object.viewpoint ?? null, viewpoint)) {
      return { kind: "unchanged" };
    }
    const after: typeof object = { ...object, viewpoint };
    const applied = took(() =>
      store.dispatch(
        tourDocumentActions.edited({
          object: after,
          what: `the viewpoint of ${objectName(object)}`,
        }),
      ),
    );
    return applied ? { kind: "edited" } : notApplied;
  }

  /** Undefined for an id the tour no longer carries, or a tour no longer
   *  open: a page holding an older card gets a refusal, never a throw (E2c
   *  plan review #11). */
  function find(id: string): AuthoringObject | undefined {
    const state = mine();
    if (state === null) return undefined;
    return documentObjects(state).find((o) => o.object.id === id);
  }

  /** The tour's pins and photos as they stand with the edits, for what
   *  reads its images. */
  function current(): TourObject[] {
    return documentObjects(own()).map((o) => o.object);
  }

  function coverIds(state: TourDocumentState = own()): Set<string> {
    return coverImageIds(state);
  }

  /** A photo's picture: the one this session holds, else read from the
   *  page's copy of the file, failing that from this session's own last
   *  bytes - the page's copy may not read right after an in-place write.
   *  Rejects when every way fails. */
  function readPicture(object: TourPicture): Promise<Blob> {
    const held = files.get(object.id);
    if (held !== undefined) return Promise.resolve(held);
    const newest = saves.newest()?.blob;
    const entry = object.imageAsset.path;
    return loadPhoto(entry).catch((err: unknown) =>
      newest === undefined
        ? Promise.reject(err instanceof Error ? err : new Error(String(err)))
        : readZipBlobEntry(newest, `${session.manifestWrap}${entry}`),
    );
  }

  /** Keep a deleted photo's picture for an undo after a save. */
  function keepPicture(found: AuthoringObject): void {
    const object = found.object;
    if (!isCapturedPhoto(object)) return;
    const id = object.id;
    if (files.has(id)) return;
    // Read now, while the copy that carries it is at hand. A read that
    // fails every way leaves an undo after a save refused, in words.
    const read = readPicture(object)
      .then(
        (blob) => {
          files.set(id, blob);
        },
        () => undefined,
      )
      .finally(() => {
        pictureReads.delete(read);
      });
    pictureReads.add(read);
  }

  /** One step of the history (undo or redo); refused while a save runs,
   *  and when a photo it brings back has no picture. */
  function step(which: "undo" | "redo"): UndoOutcome {
    const state = mine();
    if (state === null) return notInTour;
    if (!canStep(state)) return { kind: "refused", reason: SAVE_RUNNING };
    const next = nextStep(state, which);
    if (next === undefined) return { kind: "nothing" };
    if (picturesNeeded(state, next.view).some((id) => !files.has(id))) {
      return { kind: "refused", reason: PICTURE_GONE };
    }
    store.dispatch(
      which === "undo"
        ? tourDocumentActions.undone()
        : tourDocumentActions.redone(),
    );
    return { kind: which === "undo" ? "undone" : "redone", what: next.what };
  }

  /** A free pin's text typed (`editText`, and `editBlockField`'s caption
   *  of a free pin): by the pin text's rule (`pinTextChange`), one step. */
  function editPinText(
    id: string,
    text: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal {
    const state = mine();
    if (state === null) return notInTour;
    const edit = pinTextChange(state, id, text);
    if (edit.kind === "missing") return notInTour;
    if (edit.kind !== "edited") return edit;
    store.dispatch(
      tourDocumentActions.edited({
        object: edit.after,
        what: `the text of ${objectName(edit.after)}`,
      }),
    );
    return { kind: "edited" };
  }

  /** A text of the story block `id` typed (`editBlockField`): checked by
   *  the same rule as a free block's, for its words, then written as an
   *  edit of the station whose story shows it. */
  function editStoryText(
    id: string,
    field: string,
    value: string,
  ): { kind: "edited" | "unchanged" } | EditorRefusal {
    const state = mine();
    const station = (state === null ? null : manifestNow(state))?.stations.find(
      (s) => tourStationStoryBlocks(s).some((b) => b.id === id),
    );
    const block =
      station === undefined
        ? undefined
        : tourStationStoryBlocks(station).find((b) => b.id === id);
    if (state === null || station === undefined || block === undefined) {
      return notInTour;
    }
    const spec = storyBlockFields(block).find((f) => f.name === field);
    if (spec === undefined) return { kind: "unchanged" };
    const check = blockFieldEdit(block, field, value);
    if (check.kind !== "edited") return check;
    const edit: StationEdit = { storyText: { block: id, field, value } };
    const change = stationEditChange(state, station.id, edit);
    if (change.kind === "refused") {
      return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
    }
    if (change.kind !== "edited") return { kind: "unchanged" };
    const applied = took(() =>
      store.dispatch(
        tourDocumentActions.stationEdited({
          stationId: station.id,
          edit,
          what: `the ${spec.label.toLowerCase()} of "${objectTitle(block)}"`,
        }),
      ),
    );
    return applied ? { kind: "edited" } : { kind: "unchanged" };
  }

  /** The story `id` of the tour as it stands. */
  function storyNow(
    state: TourDocumentState,
    id: string,
  ): TourStory | undefined {
    return manifestNow(state)
      ?.stations.flatMap((s) => tourStories(s))
      .find((s) => s.id === id);
  }

  /** `edit` dispatched, and whether the document took it (a reducer that
   *  refuses returns the state it had) or it waits for the draft question
   *  (`draft-edit-gate.ts`): it lands once the question is answered. */
  function took(edit: () => unknown): boolean {
    const was = doc().revision;
    const out = edit();
    return isHeldEdit(out) || doc().revision !== was;
  }

  /** A held edit's outcome (`EditorHeld`): once it lands, `made()` - what
   *  it made, or null when the document refused it then; null too when it
   *  was dropped. Either null drops the pictures held for its copies
   *  (`pictured`), which nothing in the tour names then. */
  function heldUntilLanded<T>(
    out: HeldEdit,
    pictured: readonly string[],
    made: () => T | null,
  ): EditorHeld<T> {
    return {
      kind: "held",
      landed: out.landed.then((landed) => {
        const result = landed === null || mine() === null ? null : made();
        if (result === null) for (const id of pictured) files.delete(id);
        return result;
      }),
    };
  }

  const notApplied: EditorRefusal = { kind: "refused", reason: NOT_APPLIED };

  /** Copies of the stations `stationIds` after the station `after`, each
   *  after the one before and beside it, as ONE step named `what`
   *  (`stationsPasted`): every photo's picture read first and held under
   *  its copy's id, every child under a new id. */
  async function copyStations(
    stationIds: readonly string[],
    after: string,
    what: string,
  ): Promise<
    EditorPastedStations | EditorHeld<EditorPastedStations> | EditorRefusal
  > {
    const state = mine();
    if (state === null) return notInTour;
    // Any station the next write carries, as the reducer reads it.
    const stations = manifestNow(state)?.stations ?? [];
    const frames = stationIds.map((id) => stations.find((s) => s.id === id));
    if (
      frames.length === 0 ||
      !stations.some((s) => s.id === after) ||
      frames.some((f) => f === undefined)
    ) {
      return noSuchStation;
    }
    const itemsIn = (of: TourDocumentState) =>
      documentObjects(of)
        .map((o) => o.object)
        .filter(
          (o) => o.station !== undefined && stationIds.includes(o.station),
        );
    const items = itemsIn(state);
    const read = await picturesOf(items);
    if (read === null) return { kind: "refused", reason: PICTURE_UNREAD };
    // The tour may have changed during the read: copy the stations as
    // they are now, and only while they hold exactly the items whose
    // pictures were read (a photo moved in meanwhile would be copied
    // without one).
    const asNow = mine();
    if (asNow === null) return notInTour;
    const nowStations = manifestNow(asNow)?.stations ?? [];
    const fresh = stationIds.map((id) => nowStations.find((s) => s.id === id));
    const held = itemsIn(asNow).map((o) => o.id);
    if (
      !nowStations.some((s) => s.id === after) ||
      fresh.some((f) => f === undefined) ||
      held.length !== items.length ||
      held.some((id, i) => id !== items[i]?.id)
    ) {
      return notApplied;
    }
    const createdAtIso = new Date().toISOString();
    let anchor = after;
    const copies = fresh.flatMap((frame) => {
      if (frame === undefined) return [];
      // Every child of the station gets a new id, its stories' and theirs
      // too: child ids are unique across the tour.
      const blockIds = new Set([
        ...items.filter((o) => o.station === frame.id).map((o) => o.id),
        ...tourStationChildIds(frame),
      ]);
      const copy = {
        stationId: frame.id,
        newStationId: newObjectId(),
        newItemIds: Object.fromEntries(
          [...blockIds].map((id) => [id, newObjectId()]),
        ),
        createdAtIso,
        after: anchor,
      };
      anchor = copy.newStationId;
      return [copy];
    });
    // The pictures under the copies' ids before the copies exist: the
    // draft's write of each copy carries its picture.
    const pictured: string[] = [];
    for (const [id, blob] of read) {
      for (const copy of copies) {
        const copyId = copy.newItemIds[id];
        if (copyId === undefined) continue;
        files.set(copyId, blob);
        pictured.push(copyId);
      }
    }
    const was = doc().revision;
    const out = store.dispatch(
      tourDocumentActions.stationsPasted({ copies, what }),
    );
    const made: EditorPastedStations = {
      kind: "pasted",
      stations: copies.map((c) => c.newStationId),
    };
    const [first] = made.stations;
    if (isHeldEdit(out)) {
      return heldUntilLanded(out, pictured, () =>
        manifestNow(own())?.stations.some((s) => s.id === first) === true
          ? made
          : null,
      );
    }
    if (doc().revision !== was) return made;
    for (const copyId of pictured) files.delete(copyId);
    return mine() === null ? notInTour : notApplied;
  }
  const noSuchFolder: EditorRefusal = {
    kind: "refused",
    reason: NO_SUCH_FOLDER,
  };

  /** The plain folder `folderId` of the tour as `state` writes it: its
   *  station, the chain down to it (its holders, then itself) and itself;
   *  null for one no station holds. */
  function folderOf(state: TourDocumentState, folderId: string) {
    for (const station of manifestNow(state)?.stations ?? []) {
      const chain = folderChains(station).get(folderId);
      const folder = chain?.at(-1);
      if (chain !== undefined && folder !== undefined) {
        return { station, chain, folder };
      }
    }
    return null;
  }

  /** `child` at the end of the story `storyId`, or before its child at
   *  `at`: one step. */
  function addEntryToStory(
    storyId: string,
    child: TourStoryChild,
    at?: number,
  ): { kind: "added"; id: string } | EditorRefusal {
    const state = mine();
    if (state === null) return notInTour;
    if (storyNow(state, storyId) === undefined) {
      return { kind: "refused", reason: NO_SUCH_STORY };
    }
    if (find(child.id) !== undefined) {
      return { kind: "refused", reason: ALREADY_IN_TOUR };
    }
    return took(() =>
      store.dispatch(
        tourDocumentActions.storyChildAdded({
          story: storyId,
          child,
          what: `the new entry "${storyChildName(child)}"`,
          at,
        }),
      ),
    )
      ? { kind: "added", id: child.id }
      : notApplied;
  }
  const noSuchStation: EditorRefusal = {
    kind: "refused",
    reason: NO_SUCH_STATION,
  };

  /** What the written file holds at the read-along entry `entry` (null:
   *  none): known since a save here, else read from the newest bytes.
   *  Rejects when it cannot be read or is over the format's cap. */
  async function writtenTiming(entry: string): Promise<string | null> {
    const state = own();
    if (Object.hasOwn(state.timingsWritten, entry)) {
      return state.timingsWritten[entry] ?? null;
    }
    const name = `${session.manifestWrap}${entry}`;
    const newest = saves.newest();
    if (newest === null) {
      if (!session.entries.some((e) => e.filename === name)) return null;
      return session.loadEntryText(name, TOUR_TIMING_MAX_BYTES);
    }
    if (!(await zipBlobEntryNames(newest.blob)).includes(name)) return null;
    const blob = await readZipBlobEntry(newest.blob, name);
    if (blob.size > TOUR_TIMING_MAX_BYTES) {
      throw new Error(`${entry} is over the timing cap`);
    }
    return blob.text();
  }

  /** The read-along text at `entry` as it stands here: the one set here,
   *  else the written file's. */
  function timingNow(entry: string): Promise<string | null> {
    const state = own();
    return Object.hasOwn(state.timings, entry)
      ? Promise.resolve(state.timings[entry] ?? null)
      : writtenTiming(entry);
  }

  /** The narration a change makes of `was` (undefined: none); `voice`,
   *  the asset a voice change brings in. */
  function narrationAfter(
    was: TourNarration | undefined,
    change: NarrationChange,
    voice: TourAsset | undefined,
    entry: string,
  ): TourNarration | undefined {
    const after = narrationChanged(was, change, voice, entry);
    return after === undefined ? undefined : withStoredCredit(after);
  }

  /** `narration` with its credit in the stored form: a credit an opened
   *  tour carries as written (spaces and all) is stored normalised by the
   *  first edit, since the document takes only that form. */
  function withStoredCredit(narration: TourNarration): TourNarration {
    const { voiceCredit, ...rest } = narration;
    const credit =
      voiceCredit === undefined ? undefined : normalVoiceCredit(voiceCredit);
    return credit === undefined ? rest : { ...rest, voiceCredit: credit };
  }

  /** `narrationAfter`'s change itself, before the credit is stored. */
  function narrationChanged(
    was: TourNarration | undefined,
    change: NarrationChange,
    voice: TourAsset | undefined,
    entry: string,
  ): TourNarration | undefined {
    if (change.kind === "removeVoice") return undefined;
    if (change.kind === "synthetic") {
      return was === undefined
        ? undefined
        : { ...was, synthetic: change.synthetic === true };
    }
    if (change.kind === "words") {
      if (was === undefined) return undefined;
      const { words: _old, ...kept } = was;
      return change.value === "sign" ? { ...kept, words: "sign" } : kept;
    }
    if (change.kind === "voiceCredit") {
      if (was === undefined) return undefined;
      const { voiceCredit: _old, ...kept } = was;
      const credit = normalVoiceCredit(change.text);
      return credit === undefined ? kept : { ...kept, voiceCredit: credit };
    }
    if (change.kind === "removeTiming") {
      if (was === undefined) return undefined;
      const { timing: _off, ...kept } = was;
      return kept;
    }
    if (change.kind === "timing") {
      return was === undefined ? undefined : { ...was, timing: entry };
    }
    if (voice === undefined) return was;
    // A new recording's length is its own: the old one's never carries
    // over, and one out of the format's range is left out.
    const base: Omit<TourNarration, "audio"> = was ?? { synthetic: false };
    const { durationMs: _old, ...kept } = base;
    const ms =
      change.durationMs === undefined ? NaN : Math.round(change.durationMs);
    return {
      ...kept,
      audio: voice.id,
      ...(ms >= 1 && ms <= TOUR_NARRATION_MAX_DURATION_MS
        ? { durationMs: ms }
        : {}),
    };
  }

  /** The pictures of `objects`' photos, by id; null when one cannot be
   *  read (a copy without its picture would save a broken tour). */
  async function picturesOf(
    objects: readonly TourObject[],
  ): Promise<Map<string, Blob> | null> {
    const read = new Map<string, Blob>();
    for (const object of objects) {
      if (!isCapturedPhoto(object)) continue;
      try {
        read.set(object.id, await readPicture(object));
      } catch {
        return null;
      }
    }
    return read;
  }

  /** The bytes the next save adds to the written file. */
  function addedBytes(): number {
    return saves.addedBytes(own());
  }

  function nextSaveBytes(): number {
    return (
      (saves.newest()?.blob.size ?? openedBytes) + saves.addedBytes(own(), true)
    );
  }

  function tourBytes(): number {
    return (saves.newest()?.blob.size ?? openedBytes) + addedBytes();
  }

  /** The asset the tour holds for bytes of hash `sha`: one named by it
   *  (brought in here, or written so), else - for a signed tour - one
   *  whose entry the signed list gives that hash. An unsigned tour's
   *  other assets would have to be read whole to be hashed: not looked
   *  at. */
  function knownFile(sha: string): TourAsset | undefined {
    const state = own();
    // The record brought in first: after a swap it names the new path.
    const assets = [...state.addedAssets, ...(state.written?.assets ?? [])];
    const named = assets.find((a) => a.id === sha);
    if (named !== undefined || session.integrity.kind !== "listed") {
      return named;
    }
    const listed = session.integrity.manifest.files;
    const wrap = session.manifestWrap;
    return (state.written?.assets ?? []).find(
      (a) => listed[`${wrap}${a.path}`]?.sha256 === sha,
    );
  }

  /** A swap judged by the document's own rule, with the record it makes;
   *  null when the document refuses it (or this open is replaced). */
  function judgedSwap(
    id: string,
    { path, width, height }: Omit<AssetSwap, "blob">,
  ): {
    readonly action: ReturnType<typeof tourDocumentActions.assetOptimized>;
    readonly asset: TourAsset;
  } | null {
    const before = mine();
    if (before === null) return null;
    const action = tourDocumentActions.assetOptimized({
      id,
      path,
      ...(width === undefined ? {} : { width }),
      ...(height === undefined ? {} : { height }),
    });
    const after = tourDocumentReducer(before, action);
    const asset = after.addedAssets.find((a) => a.id === id);
    return after === before || asset === undefined ? null : { action, asset };
  }

  const swapRefused: EditorRefusal = { kind: "refused", reason: SWAP_REFUSED };
  const swapDropped: EditorRefusal = { kind: "refused", reason: SWAP_DROPPED };

  /** `swapAsset`: judged first, so a refused file never reaches the draft
   *  or the table. */
  async function swapAsset(
    id: string,
    file: AssetSwap,
  ): Promise<EditorSwapped | EditorRefusal> {
    const judged = judgedSwap(id, file);
    if (judged === null) return swapRefused;
    // Without a draft the swap is taken before the first await: a save
    // started right after the call sees it.
    if (draft === undefined) {
      files.set(id, file.blob);
      store.dispatch(judged.action);
      return { kind: "swapped", backedUp: true };
    }
    const state = own();
    const was =
      state.addedAssets.find((a) => a.id === id) ??
      state.written?.assets.find((a) => a.id === id);
    const wasBlob = files.get(id);
    const backedUp = await draft.swapAsset(
      judged.asset,
      file.blob,
      file.originalChosen === true,
      file.detail,
    );
    const final = judgedSwap(id, file);
    if (final === null) {
      // The draft took what the document now refuses (this open was
      // replaced, or the asset left the tour): it gets the record that
      // stood before back, so no later open offers the refused file -
      // with the bytes held here, or none for an asset of the opened file
      // never replaced (the file on disk's stand).
      // Not when the same swap landed meanwhile: the draft agrees then.
      const listed = own().addedAssets.find((a) => a.id === id);
      const same = JSON.stringify(listed) === JSON.stringify(judged.asset);
      if (was !== undefined && !same) {
        await draft.swapAsset(was, wasBlob);
      }
      return swapRefused;
    }
    const before = files.get(id);
    files.set(id, file.blob);
    const out = store.dispatch(final.action);
    if (!isHeldEdit(out)) return { kind: "swapped", backedUp };
    // The record waits for the draft question (`draft-edit-gate.ts`): the
    // table keeps the bytes the standing record names meanwhile, and takes
    // the smaller file only once the record lands.
    putBack(id, before);
    if ((await out.landed) === null) {
      // Dropped (Restore, "Not now"): the draft gets the record that
      // stands back, so no later open offers the swap again, and the shelf
      // is told it was not applied.
      if (was !== undefined) await draft.swapAsset(was, before);
      return swapDropped;
    }
    files.set(id, file.blob);
    return { kind: "swapped", backedUp };
  }

  /** The bytes of `id` in the table back to `blob`, or none. */
  function putBack(id: string, blob: Blob | undefined): void {
    if (blob === undefined) files.delete(id);
    else files.set(id, blob);
  }

  /** The shelf's file `assetId` with its uses as they stand, or why it
   *  cannot be deleted (`fileUseRefusal`). */
  function deletePlanOf(
    assetId: string,
  ): { kind: "plan"; name: string; uses: FileUses } | EditorRefusal {
    const state = mine();
    if (state === null) return notInTour;
    const entry = store.getState().assetShelf.entries[assetId];
    if (entry === undefined) return { kind: "refused", reason: NOT_ON_SHELF };
    const uses = fileUsesOf(state, assetId);
    const refused = fileUseRefusal(uses, "deleted");
    return refused === null
      ? { kind: "plan", name: entry.name, uses }
      : { kind: "refused", reason: refused };
  }

  /** `replaceFile`: the use checked, the new file brought in for the old
   *  one's kind, then the one step switching every use. */
  async function replaceFile(
    assetId: string,
    file: Blob,
    fileName: string,
  ): Promise<
    | { kind: "replaced"; what: string; items: number; backedUp: boolean }
    | EditorRefusal
  > {
    const state = mine();
    if (state === null) return notInTour;
    const entry = store.getState().assetShelf.entries[assetId];
    const old = assetOf(assetId);
    if (entry === undefined || old === undefined) {
      return { kind: "refused", reason: NOT_ON_SHELF };
    }
    const refused = fileUseRefusal(fileUsesOf(state, assetId), "replaced");
    if (refused !== null) return { kind: "refused", reason: refused };
    const added = await addFile(file, fileName, [old.kind]);
    if (added.kind === "refused") return added;
    const after = mine();
    if (after === null) return notInTour;
    if (added.asset.id === assetId) {
      return { kind: "refused", reason: SAME_FILE };
    }
    // Read again: the tour may have changed while the file was read.
    const uses = fileUsesOf(after, assetId);
    const again = fileUseRefusal(uses, "replaced");
    if (again !== null) return { kind: "refused", reason: again };
    const what = `the replace of ${entry.name}`;
    const switched = took(() =>
      store.dispatch(
        tourDocumentActions.fileReplaced({
          from: assetId,
          to: added.asset.id,
          // A video's items take the new video's poster, or none.
          ...(added.poster === undefined ? {} : { poster: added.poster.id }),
          what,
        }),
      ),
    );
    if (!switched) return notApplied;
    return {
      kind: "replaced",
      what,
      items: fileUseCount(uses),
      backedUp: added.backedUp,
    };
  }

  /** `addFile`: read, kept in the table and the draft, then listed. */
  async function addFile(
    file: Blob,
    fileName: string,
    kinds?: readonly TourAssetKind[],
    options: AddFileOptions = {},
  ): Promise<EditorFileAdded | EditorRefusal> {
    if (mine() === null) return notInTour;
    const asMade = options.asMade === true;
    const read = await readTourFile(file, fileName, {
      tourBytes: tourBytes(),
      known: knownFile,
      ...(kinds === undefined ? {} : { kinds }),
      shrinks: asMade ? () => false : optimizerShrinks(optimizers),
      ...input.fileReaders,
    });
    if (read.kind === "refused") return read;
    if (mine() === null) return notInTour;
    const brought = [
      read,
      ...(read.poster === undefined ? [] : [read.poster]),
    ].filter((f) => f.isNew);
    let backedUp = true;
    for (const { asset, blob } of brought) {
      files.set(asset.id, blob);
      if (asset === read.asset) fileNames.set(asset.id, fileName);
      // Before the asset is listed, so before any record naming it.
      if (draft !== undefined && !(await draft.saveAsset(asset, blob))) {
        backedUp = false;
      }
    }
    if (mine() === null) return notInTour;
    if (brought.length > 0) {
      store.dispatch(
        tourDocumentActions.assetsAdded({
          assets: brought.map((f) => f.asset),
        }),
      );
    }
    // On the shelf once listed, so its swap finds the record (a minted
    // poster is small already). A file the tour holds already gets its
    // card back when it left the shelf; a second add of a card is no
    // change. A file kept as made goes there kept, never queued.
    if (asMade) {
      shelf.addAsMade(read.asset, fileName, read.blob.size, "added");
    } else {
      shelf.add(read.asset, fileName, read.blob.size, "added", {
        ...(read.poster === undefined
          ? {}
          : { posterId: read.poster.asset.id }),
        ...(read.seconds === undefined ? {} : { seconds: read.seconds }),
      });
    }
    return {
      kind: "added",
      asset: read.asset,
      ...(read.poster === undefined ? {} : { poster: read.poster.asset }),
      backedUp,
    };
  }

  /** The block `id` made from a file as it stands now: free (a world
   *  item or a free block), or in a station's story; null for none. */
  function fileBlockNow(id: string):
    | { readonly free: TourObject; readonly inStory?: undefined }
    | {
        readonly free?: undefined;
        readonly inStory: {
          readonly station: TourStation;
          readonly block: TourStoryBlock;
        };
      }
    | null {
    const free = find(id)?.object;
    if (free !== undefined) return { free };
    const state = mine();
    for (const station of (state === null ? null : manifestNow(state))
      ?.stations ?? []) {
      const block = tourStationStoryBlocks(station).find((b) => b.id === id);
      if (block !== undefined) return { inStory: { station, block } };
    }
    return null;
  }

  /** The tour's file `id`: brought in here, or in the written tour. */
  function assetOf(id: string): TourAsset | undefined {
    const state = own();
    return (
      state.addedAssets.find((a) => a.id === id) ??
      state.written?.assets.find((a) => a.id === id)
    );
  }

  /** The item `id` made from `asset` (a video in a story with `poster`,
   *  or none): the one edit naming it, as `setItemFile` and
   *  `setItemAsset` share it. */
  function applyItemFile(
    id: string,
    asset: TourAsset,
    poster?: TourAsset,
  ): { kind: "edited" | "unchanged" } | EditorRefusal {
    const found = fileBlockNow(id);
    if (found === null) return notInTour;
    const kind = blockFileKind(found.free ?? found.inStory.block);
    if (kind === null) return { kind: "refused", reason: NOT_MADE_OF_A_FILE };
    if (asset.kind !== kind) return { kind: "refused", reason: NOT_ITS_KIND };
    if (found.free !== undefined) {
      const filed = withBlockFile(found.free, asset.id);
      if (filed === null) return notInTour;
      const after =
        filed.kind === "picture" ? { ...filed, imageAsset: asset } : filed;
      if (sameJson(after, found.free)) return { kind: "unchanged" };
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.edited({
            object: after,
            what: `the file of ${objectName(found.free)}`,
          }),
        ),
      );
      return applied ? { kind: "edited" } : notApplied;
    }
    const { station, block } = found.inStory;
    const edit: StationEdit = {
      storyFile: {
        block: id,
        asset: asset.id,
        ...(poster === undefined ? {} : { poster: poster.id }),
      },
    };
    const state = mine();
    if (state === null) return notInTour;
    const change = stationEditChange(state, station.id, edit);
    if (change.kind === "missing") return notInTour;
    if (change.kind === "refused") {
      return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
    }
    if (change.kind === "unchanged") return { kind: "unchanged" };
    const applied = took(() =>
      store.dispatch(
        tourDocumentActions.stationEdited({
          stationId: station.id,
          edit,
          what: `the file of "${objectTitle(block)}"`,
        }),
      ),
    );
    return applied ? { kind: "edited" } : notApplied;
  }

  /** `setItemFile`: the block's file kind read, the file brought in for
   *  it, then the one edit naming it. */
  async function setItemFile(
    id: string,
    file: Blob,
    fileName: string,
  ): Promise<
    { kind: "edited" | "unchanged"; backedUp: boolean } | EditorRefusal
  > {
    const before = fileBlockNow(id);
    if (before === null) return notInTour;
    const kind = blockFileKind(before.free ?? before.inStory.block);
    if (kind === null) return { kind: "refused", reason: NOT_MADE_OF_A_FILE };
    const added = await addFile(file, fileName, [kind]);
    if (added.kind === "refused") return added;
    const set = applyItemFile(id, added.asset, added.poster);
    return set.kind === "refused" ? set : { ...set, backedUp: added.backedUp };
  }

  /** `setVideoPoster`: the picture brought in, then the one edit naming
   *  it on the video as it is after the wait. */
  async function setVideoPoster(
    id: string,
    image: Blob,
  ): Promise<
    { kind: "edited" | "unchanged"; backedUp: boolean } | EditorRefusal
  > {
    const freeVideo = () => {
      const free = fileBlockNow(id)?.free;
      return free?.kind === "video" ? free : null;
    };
    const before = freeVideo();
    if (before === null) return { kind: "refused", reason: NOT_A_FREE_VIDEO };
    const fileName = `${objectTitle(before)} poster.jpg`;
    const added = await addFile(image, fileName, ["image"]);
    if (added.kind === "refused") return added;
    const videoNow = freeVideo();
    if (videoNow === null) return notInTour;
    const after = { ...videoNow, poster: added.asset.id };
    if (sameJson(after, videoNow)) {
      return { kind: "unchanged", backedUp: added.backedUp };
    }
    const applied = took(() =>
      store.dispatch(
        tourDocumentActions.edited({
          object: after,
          what: `the poster of ${objectName(videoNow)}`,
        }),
      ),
    );
    return applied ? { kind: "edited", backedUp: added.backedUp } : notApplied;
  }

  const optimizers = input.optimizers ?? ASSET_OPTIMIZERS;
  const shelf = createAssetShelf({
    store,
    optimizers,
    host: input.optimizerHost ?? createOptimizerHost(spawnOptimizerWorker),
    maxFileBytes: limits.maxEntryBytes - limits.marginBytes,
    bytesOf: async (id) => {
      const held = files.get(id);
      if (held !== undefined) return held;
      const record = own().written?.assets.find((a) => a.id === id);
      return record === undefined
        ? undefined
        : session.loadContentEntry(record.path);
    },
    recordOf: (id) => {
      const state = own();
      return (
        state.addedAssets.find((a) => a.id === id) ??
        state.written?.assets.find((a) => a.id === id)
      );
    },
    swap: (id, file) => swapAsset(id, file),
  });
  const imports = createModelImportRunner({
    store,
    host: input.importHost ?? createModelImportHost(),
  });
  /** The files kept as made (`AddFileOptions`): the declared characters'
   *  pictures. On the shelf kept, never queued, however they came in. */
  const keptAsMade = (): Set<string> =>
    new Set(characterImageIds(own().characters));
  /** The declared character drawn with the file `assetId` (his figure or
   *  his pose sheet): on the shelf, his files are his one entry. */
  const characterOfFile = (
    state: TourDocumentState,
    assetId: string,
  ): TourCharacter | undefined =>
    state.characters.find((c) => characterImageIds([c]).includes(assetId));
  /** `character` out of the tour as the one step `what`, and his files'
   *  cards off the shelf; the shelf puts a card back once the tour names
   *  its file again (an undo, `restoreCharacter`). False when the
   *  document refused. */
  function takeCharacterOut(character: TourCharacter, what: string): boolean {
    const out = took(() =>
      store.dispatch(
        tourDocumentActions.characterRemoved({ id: character.id, what }),
      ),
    );
    if (!out) return false;
    for (const id of characterImageIds([character])) shelf.remove(id);
    return true;
  }

  // The opened tour's files wait on the shelf for "Optimize this tour".
  store.dispatch(assetShelfActions.cleared());
  {
    const wrap = session.manifestWrap;
    const sizes = new Map(session.entries.map((e) => [e.filename, e.size]));
    const asMade = keptAsMade();
    for (const asset of own().written?.assets ?? []) {
      const bytes = sizes.get(`${wrap}${asset.path}`) ?? 0;
      if (asMade.has(asset.id)) {
        shelf.addAsMade(asset, asset.path, bytes, "opened");
      } else shelf.add(asset, asset.path, bytes, "opened");
    }
  }

  return {
    shelf,
    imports,
    addFile,
    setItemFile,
    setVideoPoster,
    setItemAsset: (id, assetId) => {
      const asset = assetOf(assetId);
      if (asset === undefined) return notInTour;
      // A video takes the poster minted with it, when the shelf knows one.
      const posterId = store.getState().assetShelf.entries[assetId]?.posterId;
      const poster = posterId === undefined ? undefined : assetOf(posterId);
      return applyItemFile(id, asset, poster);
    },
    posterOf: (assetId) => {
      const posterId = store.getState().assetShelf.entries[assetId]?.posterId;
      return posterId === undefined ? undefined : assetOf(posterId);
    },
    deletePlan(assetId) {
      const state = mine();
      const character =
        state === null ? undefined : characterOfFile(state, assetId);
      if (state !== null && character !== undefined) {
        const reason = characterRemoveRefusal(state, character.id);
        return reason === null
          ? { kind: "plan", words: characterDeleteWords(character) }
          : { kind: "refused", reason };
      }
      const planned = deletePlanOf(assetId);
      return planned.kind === "refused"
        ? planned
        : { kind: "plan", words: fileDeleteWords(planned.uses) };
    },
    deleteFileAndUses(assetId) {
      const held = mine();
      const character =
        held === null ? undefined : characterOfFile(held, assetId);
      if (held !== null && character !== undefined) {
        const reason = characterRemoveRefusal(held, character.id);
        if (reason !== null) return { kind: "refused", reason };
        const what = `the delete of ${character.name}`;
        return takeCharacterOut(character, what)
          ? { kind: "deleted", what, words: characterDeleteWords(character) }
          : notApplied;
      }
      const planned = deletePlanOf(assetId);
      if (planned.kind === "refused") return planned;
      const state = mine();
      if (state === null) return notInTour;
      // A captured photo made of the file: its picture kept for an undo
      // after a save took it out of the file.
      for (const found of documentObjects(state)) {
        if (fileUseOf(found.object, assetId)?.kind === "own") {
          keepPicture(found);
        }
      }
      const what = `the delete of ${planned.name}`;
      if (
        fileUseCount(planned.uses) > 0 &&
        !took(() =>
          store.dispatch(
            tourDocumentActions.fileUsesDeleted({ assetId, what }),
          ),
        )
      ) {
        return notApplied;
      }
      const undo = shelf.remove(assetId);
      const words = fileDeleteWords(planned.uses);
      // With no step made, the card's own Undo is the only way back.
      return fileUseCount(planned.uses) === 0 && undo !== null
        ? { kind: "deleted", what, words, undo }
        : { kind: "deleted", what, words };
    },
    replaceCount: (assetId) => {
      const state = mine();
      if (state === null) return 0;
      const uses = fileUsesOf(state, assetId);
      // Offered only where it will not be refused after the picker.
      return fileUseRefusal(uses, "replaced") === null ? fileUseCount(uses) : 0;
    },
    replaceFile,
    addedFileOf: (id) =>
      own().addedAssets.some((a) => a.id === id) ? files.get(id) : undefined,
    assetOf,
    swapAsset,
    addedBytes,
    tourBytes,
    nextSaveBytes,
    contentOf(path) {
      // By the id the entry names (`content/<id>.<ext>`): a placed
      // picture's inline record keeps the path it had before a swap.
      const id = /^content\/([^/]+)\.[a-z0-9]+$/.exec(path)?.[1];
      const asset = own().addedAssets.find((a) => a.id === id);
      return asset === undefined ? undefined : files.get(asset.id);
    },
    model() {
      return buildEditorModel({
        manifest: now(),
        objects: current(),
        levels,
        fileName: shownName,
      });
    },
    changeCount() {
      return changeCount(own());
    },
    pendingIds() {
      return unsavedEntries(own()).map((p) => p.object.id);
    },
    savedName() {
      return savedName;
    },
    needsNoGps() {
      return own().needsNoGps;
    },
    setNeedsNoGps(on) {
      const state = mine();
      if (state === null || on === state.needsNoGps) {
        return { kind: "unchanged" };
      }
      store.dispatch(
        tourDocumentActions.settingsChanged({
          needsNoGps: on,
          what: 'the "needs no GPS" setting',
        }),
      );
      return { kind: "changed" };
    },
    details() {
      const shown = effectiveDetails(own());
      return {
        name: shown.title ?? "",
        description: shown.description ?? "",
        cover: shown.cover ?? null,
        contact: shown.contact ?? "",
      };
    },
    setDetails(next, needsNoGps) {
      const state = mine();
      if (state === null) return notInTour;
      const change = detailsChange(state, next);
      if (change.kind === "refused") return change;
      const setting =
        needsNoGps !== undefined && needsNoGps !== state.needsNoGps
          ? { needsNoGps }
          : {};
      if (change.kind === "changed") {
        // The details and the setting as one step: one Apply, one undo.
        store.dispatch(
          tourDocumentActions.detailsChanged({
            details: change.details,
            ...setting,
            what: "the tour details",
          }),
        );
        return { kind: "changed" };
      }
      if (setting.needsNoGps === undefined) return change;
      store.dispatch(
        tourDocumentActions.settingsChanged({
          needsNoGps: setting.needsNoGps,
          what: 'the "needs no GPS" setting',
        }),
      );
      return { kind: "changed" };
    },
    characters() {
      return own().characters;
    },
    async declareCharacter({ name, image, frames }) {
      if (mine() === null) return notInTour;
      const id = newObjectId();
      // The name and the cap first, its picture standing in as held: a
      // declaration the document refuses brings no file in.
      const early = characterDeclareRefusal(
        own().characters,
        { id, name, image: id },
        new Set([id]),
      );
      if (early !== null) return { kind: "refused", reason: early };
      const asMade = { asMade: true } as const;
      // The four poses first: the same ones declared already are the same
      // file, so a second add is refused before the picture comes in.
      const sheet = await addFile(
        frames,
        `${name} poses.png`,
        ["image"],
        asMade,
      );
      if (sheet.kind === "refused") return sheet;
      const twice = characterDeclareRefusal(
        own().characters,
        { id, name, image: sheet.asset.id, frames: sheet.asset.id },
        new Set([sheet.asset.id]),
      );
      if (twice !== null && /already/.test(twice)) {
        return { kind: "refused", reason: twice };
      }
      const picture = await addFile(image, `${name}.png`, ["image"], asMade);
      if (picture.kind === "refused") return picture;
      const character: TourCharacter = {
        id,
        name,
        image: picture.asset.id,
        frames: sheet.asset.id,
      };
      const reason = characterRefusal(own(), character);
      if (reason !== null) return { kind: "refused", reason };
      store.dispatch(
        tourDocumentActions.characterDeclared({
          character,
          what: `adding ${name}`,
        }),
      );
      return {
        kind: "declared",
        character,
        backedUp: picture.backedUp && sheet.backedUp,
      };
    },
    removeCharacter(id) {
      if (mine() === null) return notInTour;
      const reason = characterRemoveRefusal(own(), id);
      if (reason !== null) return { kind: "refused", reason };
      const character = own().characters.find((c) => c.id === id);
      if (character === undefined) return notApplied;
      return takeCharacterOut(character, `removing ${character.name}`)
        ? { kind: "removed" }
        : notApplied;
    },
    restoreCharacter(character) {
      if (mine() === null) return notInTour;
      const reason = characterRefusal(own(), character);
      if (reason !== null) return { kind: "refused", reason };
      store.dispatch(
        tourDocumentActions.characterDeclared({
          character,
          what: `adding ${character.name} again`,
        }),
      );
      return { kind: "declared" };
    },
    addCharacterToStory(storyId, characterId, groundAt = () => null) {
      const state = mine();
      if (state === null) return notInTour;
      const story = storyNow(state, storyId);
      if (story === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      const character = own().characters.find((c) => c.id === characterId);
      if (character === undefined) {
        return { kind: "refused", reason: NO_SUCH_CHARACTER };
      }
      // The tour as the next write has it: its free items placed here
      // since the last save take their spots too.
      const station = manifestToWrite(state)?.stations.find((s) =>
        tourStories(s).some((t) => t.id === storyId),
      );
      const child = newCharacterEntry(
        character,
        newObjectId(),
        station === undefined
          ? { northM: 0, eastM: 0 }
          : freeStorySpot(station, groundAt),
      );
      return took(() =>
        store.dispatch(
          tourDocumentActions.storyChildAdded({
            story: storyId,
            child,
            what: `the new entry "${storyChildName(child)}"`,
          }),
        ),
      )
        ? { kind: "added", id: child.id }
        : notApplied;
    },
    async characterImage(id) {
      const character = own().characters.find((c) => c.id === id);
      if (character === undefined) return undefined;
      const held = files.get(character.image);
      if (held !== undefined) return held;
      const record = own().written?.assets.find(
        (a) => a.id === character.image,
      );
      return record === undefined
        ? undefined
        : session.loadContentEntry(record.path);
    },
    coverChoices() {
      // The assets as they stand, files brought in here too: the same the
      // cover may name (`coverImageIds`), or the picker would check none.
      const tour = { objects: current(), assets: now().assets };
      return [...coverIds()].flatMap((id) => {
        const image = tourCoverEntry({ ...tour, cover: id });
        return image === null ? [] : [{ id, image }];
      });
    },
    noGpsCheck() {
      return checkNoGps({ stations: now().stations, levels });
    },
    editText: editPinText,
    editBlockField(id, field, value) {
      const found = find(id);
      if (found === undefined) return editStoryText(id, field, value);
      // A free pin's caption is its text: one rule and one undo wording,
      // whichever field asks for it.
      if (found.object.kind === "shortText" && field === "caption") {
        return editPinText(id, value);
      }
      const edit = blockFieldEdit(found.object, field, value);
      if (edit.kind !== "edited") return edit;
      const label =
        blockFields(found.object).find((f) => f.name === field)?.label ?? field;
      store.dispatch(
        tourDocumentActions.edited({
          object: edit.after,
          what: `the ${label.toLowerCase()} of ${objectName(edit.after)}`,
        }),
      );
      return { kind: "edited" };
    },
    editBlockView(id, view) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const object = found.object;
      if (object.kind === "model") {
        return { kind: "refused", reason: MODEL_VIEW_ELSEWHERE };
      }
      const views: readonly string[] = TOUR_FREE_BLOCK_VIEWS[object.kind];
      if (!views.includes(view)) {
        return { kind: "refused", reason: NOT_ITS_VIEW };
      }
      if (object.view === view) return { kind: "unchanged" };
      // A picture or a video switched to a view seen from a viewpoint
      // gets its first one, standing in front of it, so the view shows at
      // once.
      const minted =
        (object.kind === "picture" || object.kind === "video") &&
        tourSeenFromViewpoint(object.kind, view) &&
        object.viewpoint === undefined
          ? { viewpoint: mintViewpoint(stationPoseOf(id)) }
          : {};
      const after = { ...object, view, ...minted } as typeof object;
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.edited({
            object: after,
            what: `the view of ${objectName(object)}`,
          }),
        ),
      );
      return applied ? { kind: "edited" } : notApplied;
    },
    editPictureViewpoint(id, viewpoint) {
      return writeViewpoint(
        id,
        () => viewpoint ?? mintViewpoint(stationPoseOf(id)),
      );
    },
    moveViewpoint(id, geo) {
      const station = now().stations.find((s) => posedEntryOf(s, id) !== null);
      return writeViewpoint(id, (vp) =>
        vp === undefined || station === undefined
          ? null
          : viewpointAt(vp, localPoseOf(geo, station.geo)),
      );
    },
    moveStoryEntry(id, geo) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (state === null || manifest === null) return notInTour;
      const place = tourChildPlace(manifest, id);
      const block =
        place?.story === undefined
          ? undefined
          : tourStationStoryBlocks(place.station).find((b) => b.id === id);
      if (place === null || block === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      if (!onMap(geo)) return { kind: "refused", reason: NOT_ON_MAP };
      const at = localPoseOf(geo, place.station.geo);
      const edit: StationEdit = {
        storyPose: {
          block: id,
          pose: { position: at.position, rotation: block.pose.rotation },
        },
      };
      const change = stationEditChange(state, place.station.id, edit);
      if (change.kind === "refused") {
        return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
      }
      if (change.kind !== "edited") return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.stationEdited({
            stationId: place.station.id,
            edit,
            what: `the move of "${storyChildName(block)}"`,
          }),
        ),
      )
        ? { kind: "edited" }
        : notApplied;
    },
    editPictureTag(id, shown) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const object = found.object;
      if (object.kind !== "picture") {
        return { kind: "refused", reason: ONLY_A_PICTURE_TAG };
      }
      if ((object.showTag !== false) === shown) return { kind: "unchanged" };
      const { showTag: _was, ...rest } = object;
      const after: typeof object = shown ? rest : { ...rest, showTag: false };
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.edited({
            object: after,
            what: `the tag of ${objectName(object)}`,
          }),
        ),
      );
      return applied ? { kind: "edited" } : notApplied;
    },
    place(object) {
      const state = mine();
      if (state === null) return notInTour;
      if (find(object.id) !== undefined) {
        return { kind: "refused", reason: ALREADY_IN_TOUR };
      }
      if (!objectFits(state, object)) {
        return { kind: "refused", reason: TOO_FAR_FROM_STATION };
      }
      store.dispatch(
        tourDocumentActions.placed({
          object,
          what: `the placement of ${objectName(object)}`,
        }),
      );
      if (object.kind === "model") defaultViews.add(object.id);
      return { kind: "placed" };
    },
    moveStation(stationId, geo) {
      const state = mine();
      const station = state?.stations.find((s) => s.id === stationId);
      if (station === undefined) {
        return { kind: "refused", reason: NO_SUCH_STATION };
      }
      // Every move, turn and lift of a station comes through here: the
      // lock holds whatever asked (a drag, a key, a later control).
      if (input.stationLocked?.(stationId) === true) {
        return { kind: "refused", reason: STATION_LOCKED };
      }
      if (!onMap(geo)) return { kind: "refused", reason: NOT_ON_MAP };
      store.dispatch(
        tourDocumentActions.stationMoved({
          stationId,
          geo,
          what: `the move of ${station.title === undefined ? "a station" : `"${station.title}"`}`,
        }),
      );
      return { kind: "moved" };
    },
    editStation(stationId, edit) {
      const state = mine();
      if (state === null) return notInTour;
      const change = stationEditChange(state, stationId, edit);
      if (change.kind === "missing") return noSuchStation;
      if (change.kind === "refused") {
        return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
      }
      if (change.kind === "unchanged") return change;
      const frame = manifestNow(state)?.stations.find(
        (s) => s.id === stationId,
      );
      // The document may drop the edit (a station a delete emptied, left
      // with nothing of its own): no step was taken, so none is said.
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.stationEdited({
            stationId,
            edit,
            what: `the change of ${stationName(frame ?? {})}`,
          }),
        ),
      );
      return applied ? { kind: "edited" } : { kind: "unchanged" };
    },
    addStation(at) {
      if (mine() === null) return notInTour;
      const stationId = newObjectId();
      return took(() =>
        store.dispatch(
          tourDocumentActions.stationAdded({
            at,
            stationId,
            what: "the new station",
          }),
        ),
      )
        ? { kind: "added", stationId }
        : { kind: "refused", reason: NOT_ON_MAP };
    },
    deleteStation(stationId) {
      const state = mine();
      if (state === null) return notInTour;
      const refusal = stationDeleteRefusal(state, stationId);
      if (refusal === "missing") return noSuchStation;
      if (refusal === "last") return { kind: "refused", reason: LAST_STATION };
      for (const found of documentObjects(state)) {
        if (found.object.station === stationId) keepPicture(found);
      }
      const frame = manifestNow(state)?.stations.find(
        (s) => s.id === stationId,
      );
      return took(() =>
        store.dispatch(
          tourDocumentActions.stationDeleted({
            stationId,
            what: `the delete of ${stationName(frame ?? {})}`,
          }),
        ),
      )
        ? { kind: "deleted" }
        : notApplied;
    },
    addStory(stationId) {
      const state = mine();
      if (state === null) return notInTour;
      const station = manifestNow(state)?.stations.find(
        (s) => s.id === stationId,
      );
      if (station === undefined) return noSuchStation;
      const id = newObjectId();
      const title = newStoryTitle(tourStories(station));
      return took(() =>
        store.dispatch(
          tourDocumentActions.storyAdded({
            stationId,
            id,
            title,
            what: `the new story "${title}"`,
          }),
        ),
      )
        ? { kind: "added", id }
        : notApplied;
    },
    renameStory(storyId, title) {
      const state = mine();
      if (state === null) return notInTour;
      const story = storyNow(state, storyId);
      if (story === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      const made = newStory(storyId, title);
      if (made === null) return { kind: "refused", reason: STORY_TITLE };
      if (made.title === story.title) return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.storyRenamed({
            story: storyId,
            title,
            what: `the name of the story "${story.title}"`,
          }),
        ),
      )
        ? { kind: "edited" }
        : notApplied;
    },
    duplicateStory(storyId) {
      const state = mine();
      if (state === null) return notInTour;
      const story = storyNow(state, storyId);
      if (story === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      // The story and every child get a new id: child ids are unique
      // across the tour.
      const newIds = Object.fromEntries(
        [story.id, ...story.children.map((c) => c.id)].map((id) => [
          id,
          newObjectId(),
        ]),
      );
      const id = newIds[story.id] as string;
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.storyDuplicated({
          story: storyId,
          newIds,
          what: `the copy of the story "${story.title}"`,
        }),
      );
      const made = { kind: "duplicated", id } as const;
      if (isHeldEdit(out)) {
        return heldUntilLanded(out, [], () =>
          storyNow(own(), id) === undefined ? null : made,
        );
      }
      return doc().revision !== was ? made : notApplied;
    },
    deleteStory(storyId) {
      const state = mine();
      if (state === null) return notInTour;
      const story = storyNow(state, storyId);
      if (story === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      const stationId = manifestNow(state)?.stations.find((s) =>
        tourStories(s).some((t) => t.id === storyId),
      )?.id;
      const stationGone = (): boolean => {
        const after = mine();
        return (
          after !== null &&
          !(manifestNow(after)?.stations ?? []).some((s) => s.id === stationId)
        );
      };
      return took(() =>
        store.dispatch(
          tourDocumentActions.storyDeleted({
            story: storyId,
            what: `the delete of the story "${story.title}"`,
          }),
        ),
      )
        ? {
            kind: "deleted",
            children: story.children.length,
            stationGone: stationGone(),
          }
        : notApplied;
    },
    addToStory(storyId, kind, at) {
      const state = mine();
      if (state === null) return notInTour;
      const station = manifestNow(state)?.stations.find((s) =>
        tourStories(s).some((story) => story.id === storyId),
      );
      const story = storyNow(state, storyId);
      if (story === undefined || station === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      return addEntryToStory(
        storyId,
        newStoryEntry(station, story, kind, newObjectId()),
        at,
      );
    },
    addEntryToStory,
    addStepToStory(storyId, kind, at) {
      return addEntryToStory(storyId, newStoryStep(kind, newObjectId()), at);
    },
    deleteStoryChild(id) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (manifest === null) return notInTour;
      const place = tourChildPlace(manifest, id);
      const child =
        place?.story === undefined
          ? undefined
          : place.story.children[place.index];
      const out =
        place === null || child === undefined
          ? null
          : withoutStoryChild(place.station, id);
      if (out === null || child === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      return took(() =>
        store.dispatch(
          tourDocumentActions.storyChildDeleted({
            child: id,
            what: `the delete of "${storyChildName(child)}"`,
          }),
        ),
      )
        ? { kind: "deleted", answers: out.answers }
        : notApplied;
    },
    setStoryAdvance(id, advance) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (state === null || manifest === null) return notInTour;
      const place = tourChildPlace(manifest, id);
      if (place === null) return { kind: "refused", reason: NO_SUCH_STORY };
      const edit: StationEdit = { storyAdvance: { block: id, advance } };
      const change = stationEditChange(state, place.station.id, edit);
      if (change.kind === "refused") {
        return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
      }
      if (change.kind !== "edited") return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.stationEdited({
            stationId: place.station.id,
            edit,
            what: "how an entry moves on",
          }),
        ),
      )
        ? { kind: "edited" }
        : notApplied;
    },
    setStoryStep(next) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (state === null || manifest === null) return notInTour;
      const place = tourChildPlace(manifest, next.id);
      if (place?.story === undefined) {
        return { kind: "refused", reason: NO_SUCH_STORY };
      }
      const edit: StationEdit = { storyStep: next };
      const change = stationEditChange(state, place.station.id, edit);
      if (change.kind === "refused") {
        return { kind: "refused", reason: STATION_REFUSALS[change.reason] };
      }
      if (change.kind !== "edited") return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.stationEdited({
            stationId: place.station.id,
            edit,
            what: `the edit of "${storyChildName(next)}"`,
          }),
        ),
      )
        ? { kind: "edited" }
        : notApplied;
    },
    moveChild(id, to) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (state === null || manifest === null) return notInTour;
      const change = childMoveChange(state, id, to);
      if (change.kind === "unchanged") return change;
      // The items as the next write carries them: a free item placed here
      // is an object record, not in the frames alone.
      const items = manifestToWrite(state) ?? manifest;
      if (change.kind === "refused") {
        return {
          kind: "refused",
          reason:
            change.reason === "unsaved"
              ? unsavedRefusal(items, id)
              : MOVE_REFUSALS[change.reason],
        };
      }
      const name = childCalled(items, id);
      return took(() =>
        store.dispatch(
          tourDocumentActions.childMoved({
            id,
            to,
            what: `the move of "${name}"`,
          }),
        ),
      )
        ? { kind: "moved", answers: change.answers, floored: change.floored }
        : notApplied;
    },
    moveChildren(moves) {
      const state = mine();
      const manifest = state === null ? null : manifestNow(state);
      if (state === null || manifest === null) return notInTour;
      const [only] = moves;
      if (only === undefined) return { kind: "unchanged" };
      const items = manifestToWrite(state) ?? manifest;
      let answers = 0;
      let floored = false;
      // Each move as the tour is now: the moves of a cut name different
      // items, and the reducer checks each again over the one before.
      for (const { id, to } of moves) {
        const change = childMoveChange(state, id, to);
        if (change.kind === "unchanged") return change;
        if (change.kind === "refused") {
          return {
            kind: "refused",
            reason:
              change.reason === "unsaved"
                ? unsavedRefusal(items, id)
                : MOVE_REFUSALS[change.reason],
          };
        }
        answers += change.answers;
        floored ||= change.floored;
      }
      const what =
        moves.length === 1
          ? `the move of "${childCalled(items, only.id)}"`
          : `the move of ${String(moves.length)} items`;
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.childrenMoved({ moves, what }),
      );
      const made: EditorMoved = { kind: "moved", answers, floored };
      if (isHeldEdit(out)) {
        // Landed where asked: each item onto its station.
        return heldUntilLanded(out, [], () => {
          const landed = manifestToWrite(own());
          return moves.every(
            ({ id, to }) =>
              to.place !== "station" ||
              (landed !== null &&
                tourChildPlace(landed, id)?.station.id === to.station),
          )
            ? made
            : null;
        });
      }
      return doc().revision !== was ? made : notApplied;
    },
    reorderStations(order) {
      const state = mine();
      if (state === null) return notInTour;
      const ids = (manifestNow(state)?.stations ?? []).map((s) => s.id);
      if (
        order.length === ids.length &&
        order.every((id, i) => id === ids[i])
      ) {
        return { kind: "unchanged" };
      }
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.stationsReordered({
          order,
          what: "the order of the stations",
        }),
      );
      const made = { kind: "reordered" as const };
      if (isHeldEdit(out)) {
        return heldUntilLanded(out, [], () => {
          const stationOrder = (manifestNow(own())?.stations ?? []).map(
            (s) => s.id,
          );
          return stationOrder.length === order.length &&
            stationOrder.every((id, i) => id === order[i])
            ? made
            : null;
        });
      }
      return doc().revision !== was
        ? made
        : { kind: "refused", reason: NOT_AN_ORDER };
    },
    async duplicateStation(stationId) {
      const frame = manifestNow(doc())?.stations.find(
        (s) => s.id === stationId,
      );
      if (frame === undefined)
        return mine() === null ? notInTour : noSuchStation;
      const outcome = await copyStations(
        [stationId],
        stationId,
        `the copy of ${stationName(frame)}`,
      );
      const duplicated = (made: EditorPastedStations) => ({
        kind: "duplicated" as const,
        stationId: made.stations[0] ?? "",
      });
      if (outcome.kind === "pasted") return duplicated(outcome);
      if (outcome.kind === "held") {
        return {
          kind: "held",
          landed: outcome.landed.then((made) =>
            made === null ? null : duplicated(made),
          ),
        };
      }
      return outcome;
    },
    pasteStations(plan) {
      const frames = plan.stations.map((id) =>
        manifestNow(doc())?.stations.find((s) => s.id === id),
      );
      const [only] = frames;
      return copyStations(
        plan.stations,
        plan.afterStationId,
        frames.length === 1 && only !== undefined
          ? `the paste of ${stationName(only)}`
          : `the paste of ${String(frames.length)} stations`,
      );
    },
    pasteStories(plan) {
      const state = mine();
      if (state === null) return notInTour;
      let after = plan.afterStory ?? undefined;
      const copies: {
        story: string;
        newIds: Record<string, string>;
        toStationId: string;
        after?: string;
      }[] = [];
      const titles: string[] = [];
      for (const storyId of plan.stories) {
        const story = storyNow(state, storyId);
        if (story === undefined) {
          return { kind: "refused", reason: NO_SUCH_STORY };
        }
        // The story and every child get a new id: child ids are unique
        // across the tour.
        const newIds = Object.fromEntries(
          [story.id, ...story.children.map((c) => c.id)].map((id) => [
            id,
            newObjectId(),
          ]),
        );
        copies.push({
          story: storyId,
          newIds,
          toStationId: plan.toStationId,
          ...(after === undefined ? {} : { after }),
        });
        titles.push(story.title);
        // The next copy follows this one, so they keep the order given.
        after = newIds[storyId];
      }
      const stories = copies.map((c) => c.newIds[c.story] ?? "");
      const [title] = titles;
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.storiesPasted({
          copies,
          what:
            titles.length === 1 && title !== undefined
              ? `the paste of the story "${title}"`
              : `the paste of ${String(titles.length)} stories`,
        }),
      );
      const made: EditorPastedStories = { kind: "pasted", stories };
      if (isHeldEdit(out)) {
        return heldUntilLanded(out, [], () =>
          stories.every((id) => storyNow(own(), id) !== undefined)
            ? made
            : null,
        );
      }
      return doc().revision !== was ? made : notApplied;
    },
    async duplicateObject(id) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const read = await picturesOf([found.object]);
      if (read === null) return { kind: "refused", reason: PICTURE_UNREAD };
      // The tour may have changed during the read: copy only an item
      // still in it.
      if (mine() === null || find(id) === undefined) return notInTour;
      const newId = newObjectId();
      const blob = read.get(id);
      if (blob !== undefined) files.set(newId, blob);
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.objectDuplicated({
          id,
          newId,
          what: `the copy of ${objectName(found.object)}`,
        }),
      );
      const made = { kind: "duplicated" as const, id: newId };
      if (isHeldEdit(out)) {
        return heldUntilLanded(out, blob === undefined ? [] : [newId], () =>
          find(newId) === undefined ? null : made,
        );
      }
      if (doc().revision !== was) return made;
      files.delete(newId);
      return find(id) === undefined
        ? notInTour
        : { kind: "refused", reason: TOO_FAR_FROM_STATION };
    },
    groundItems(items) {
      const state = mine();
      if (state === null) return notInTour;
      if (items.some(({ id }) => find(id) === undefined)) return notInTour;
      if (items.every(({ id, alt }) => find(id)?.object.geo.alt === alt)) {
        return { kind: "unchanged" };
      }
      return took(() =>
        store.dispatch(
          tourDocumentActions.itemsGrounded({
            items,
            what:
              items.length === 1
                ? "the height of an item"
                : `the heights of ${String(items.length)} items`,
          }),
        ),
      )
        ? { kind: "grounded" }
        : { kind: "refused", reason: HEIGHT_REFUSED };
    },
    editModel(id, edit) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const object = found.object;
      if (object.kind !== "model") {
        return { kind: "refused", reason: NOT_A_MODEL_EDIT };
      }
      const outcome = applyModelEdit(object, edit, !defaultViews.has(id));
      // A view clicked is the creator's choice even when it is the one the
      // model has ("unchanged"); a refused one is no choice.
      if (edit.kind === "view" && outcome.kind !== "refused") {
        defaultViews.delete(id);
      }
      if (outcome.kind !== "edited") return outcome;
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.edited({
            object: outcome.after,
            what: `${outcome.what} of ${objectName(object)}`,
          }),
        ),
      );
      return applied ? { kind: "edited" } : notApplied;
    },
    async narration(id) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const object = found.object;
      if (object.kind !== "longText") {
        return { kind: "refused", reason: NOT_A_LONG_TEXT };
      }
      const narration = object.narration;
      const facts = {
        kind: "narration" as const,
        hasVoice: narration !== undefined,
        audioId: narration?.audio ?? null,
        durationMs: narration?.durationMs ?? null,
        synthetic: narration?.synthetic === true,
        voiceCredit: narration?.voiceCredit ?? "",
        words: narration?.words === "sign" ? ("sign" as const) : null,
        view: object.view,
      };
      if (narration?.timing === undefined) {
        return { ...facts, timingText: null, timingUnread: false };
      }
      try {
        const text = await timingNow(narration.timing);
        return { ...facts, timingText: text, timingUnread: false };
      } catch {
        return { ...facts, timingText: null, timingUnread: true };
      }
    },
    async editNarration(id, change) {
      const found = find(id);
      if (found === undefined) return notInTour;
      if (found.object.kind !== "longText") {
        return { kind: "refused", reason: NOT_A_LONG_TEXT };
      }
      let entry: string;
      try {
        entry = tourTimingEntryName(id);
      } catch {
        return notApplied;
      }
      let voice: TourAsset | undefined;
      let backedUp = true;
      if (change.kind === "voice") {
        const dot = change.fileName.lastIndexOf(".");
        const ext = dot < 0 ? "" : change.fileName.slice(dot + 1).toLowerCase();
        if (tourMediaTypeOf(ext)?.kind !== "audio") {
          return { kind: "refused", reason: NOT_A_VOICE };
        }
        const added = await addFile(change.file, change.fileName, ["audio"]);
        if (added.kind === "refused") return added;
        voice = added.asset;
        backedUp = added.backedUp;
      }
      if (change.kind === "timing") {
        if (found.object.narration === undefined) {
          return { kind: "refused", reason: NO_VOICE };
        }
        if (
          new TextEncoder().encode(change.text).length > TOUR_TIMING_MAX_BYTES
        ) {
          return { kind: "refused", reason: TIMING_TOO_LARGE };
        }
      }
      // What the written file holds at the entry, read before the page
      // first changes it: what an undo to a step before that brings back.
      const touchesTiming =
        change.kind === "timing" ||
        ((change.kind === "removeVoice" || change.kind === "removeTiming") &&
          found.object.narration?.timing !== undefined);
      let previous: string | null = null;
      if (touchesTiming && !Object.hasOwn(own().timings, entry)) {
        try {
          previous = await writtenTiming(entry);
        } catch {
          return { kind: "refused", reason: TIMING_UNREAD };
        }
      }
      // The text as it stands now: an edit may have landed while reading.
      const latest = find(id)?.object;
      if (latest?.kind !== "longText") return notInTour;
      const was = latest.narration;
      if (change.kind === "timing" && was === undefined) {
        return { kind: "refused", reason: NO_VOICE };
      }
      if (
        (change.kind === "synthetic" || change.kind === "voiceCredit") &&
        was === undefined
      ) {
        return { kind: "refused", reason: NO_VOICE_TO_DESCRIBE };
      }
      if (change.kind === "words") {
        if (was === undefined) {
          return { kind: "refused", reason: NO_VOICE_FOR_WORDS };
        }
        if (change.value === "sign" && latest.view !== "reading") {
          return { kind: "refused", reason: WORDS_ONLY_ON_A_SIGN };
        }
      }
      if (change.kind === "removeVoice" && was === undefined) {
        return { kind: "unchanged" };
      }
      if (change.kind === "removeTiming" && was?.timing === undefined) {
        return { kind: "unchanged" };
      }
      // The same recording again (one file by its content): no change.
      if (voice !== undefined && voice.id === was?.audio) {
        return { kind: "unchanged" };
      }
      const narration = narrationAfter(was, change, voice, entry);
      // The same mark, credit or words place again: no change, said as none.
      if (
        (change.kind === "synthetic" ||
          change.kind === "voiceCredit" ||
          change.kind === "words") &&
        sameJson(narration, was)
      ) {
        return { kind: "unchanged" };
      }
      const { narration: _was, ...rest } = latest;
      const what =
        change.kind === "voice"
          ? `the voice of ${objectName(latest)}`
          : change.kind === "removeVoice"
            ? `the removal of the voice of ${objectName(latest)}`
            : change.kind === "removeTiming"
              ? `the removal of the timing of ${objectName(latest)}`
              : change.kind === "synthetic"
                ? `the synthetic voice mark of ${objectName(latest)}`
                : change.kind === "voiceCredit"
                  ? `the voice credit of ${objectName(latest)}`
                  : change.kind === "words"
                    ? `where the words of ${objectName(latest)} show`
                    : `the timing of ${objectName(latest)}`;
      const applied = took(() =>
        store.dispatch(
          tourDocumentActions.narrationEdited({
            object: narration === undefined ? rest : { ...rest, narration },
            ...(touchesTiming
              ? {
                  timing: {
                    entry,
                    text: change.kind === "timing" ? change.text : null,
                    previous,
                  },
                }
              : {}),
            what,
          }),
        ),
      );
      if (applied) {
        return backedUp
          ? { kind: "edited" }
          : { kind: "edited", notBackedUp: true };
      }
      return change.kind === "timing" ? { kind: "unchanged" } : notApplied;
    },
    setExtent(id, value) {
      const found = find(id);
      if (found === undefined) return notInTour;
      const object = found.object;
      const spec = blockPlacement(object.kind, object.view)?.extent;
      if (spec === undefined || !writesBlockNumber(spec)) {
        return { kind: "refused", reason: NO_EXTENT };
      }
      if (!(value >= spec.min && value <= spec.max)) {
        return { kind: "refused", reason: extentRange(spec) };
      }
      const held: unknown = (object as unknown as Record<string, unknown>)[
        spec.field
      ];
      if (held === value) return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.blockNumberSet({
            id,
            field: spec.field,
            value,
            what: `the ${spec.label.toLowerCase()} of ${objectName(object)}`,
          }),
        ),
      )
        ? { kind: "resized" }
        : notApplied;
    },
    moveFolder(folderId, geo) {
      const state = mine();
      if (state === null) return notInTour;
      const found = folderOf(state, folderId);
      if (found === null) return noSuchFolder;
      if (!onMap(geo)) return { kind: "refused", reason: NOT_ON_MAP };
      const { station, chain, folder } = found;
      const pose = decomposeTourFolderPath(
        chain.slice(0, -1),
        localPoseOf(geo, station.geo),
      );
      if (JSON.stringify(pose) === JSON.stringify(folder.pose ?? null)) {
        return { kind: "unchanged" };
      }
      return took(() =>
        store.dispatch(
          tourDocumentActions.folderMoved({
            stationId: station.id,
            folderId,
            pose,
            what: `the move of ${folderName(folder)}`,
          }),
        ),
      )
        ? { kind: "moved" }
        : { kind: "refused", reason: FOLDER_TOO_FAR };
    },
    deleteFolder(folderId) {
      const state = mine();
      if (state === null) return notInTour;
      const found = folderOf(state, folderId);
      if (found === null) return noSuchFolder;
      const held = documentObjects(state).filter(
        (o) => o.object.folder?.includes(folderId) === true,
      );
      for (const item of held) keepPicture(item);
      return took(() =>
        store.dispatch(
          tourDocumentActions.folderDeleted({
            stationId: found.station.id,
            folderId,
            what: `the delete of "${folderName(found.folder)}"`,
          }),
        ),
      )
        ? { kind: "deleted", items: held.length }
        : notApplied;
    },
    async duplicateFolder(folderId) {
      const state = mine();
      if (state === null) return notInTour;
      const found = folderOf(state, folderId);
      if (found === null) return noSuchFolder;
      const itemsIn = (of: TourDocumentState) =>
        documentObjects(of)
          .map((o) => o.object)
          .filter((o) => o.folder?.includes(folderId) === true);
      const items = itemsIn(state);
      const read = await picturesOf(items);
      if (read === null) return { kind: "refused", reason: PICTURE_UNREAD };
      // The tour may have changed during the read: copy the folder as it
      // is now, and only while it holds exactly the items whose pictures
      // were read (a photo added meanwhile would be copied without one).
      const after = mine();
      if (after === null) return notInTour;
      const fresh = folderOf(after, folderId);
      if (fresh === null) return noSuchFolder;
      const held = itemsIn(after).map((o) => o.id);
      if (
        held.length !== items.length ||
        held.some((id, i) => id !== items[i]?.id)
      ) {
        return notApplied;
      }
      // Every folder inside it and every item it holds gets a new id too:
      // ids are unique across the tour.
      const folderIds = (folder: TourFolder): string[] => [
        folder.id,
        ...folder.children.filter(isTourFolder).flatMap(folderIds),
      ];
      const newIds = Object.fromEntries(
        [...folderIds(fresh.folder), ...held].map((id) => [id, newObjectId()]),
      );
      // The pictures under the copies' ids before the copies exist: the
      // draft's write of each copy carries its picture.
      for (const [id, blob] of read) {
        const copyId = newIds[id];
        if (copyId !== undefined) files.set(copyId, blob);
      }
      const copyId = newIds[folderId];
      const pictured = items.flatMap((o) => newIds[o.id] ?? []);
      if (copyId !== undefined) {
        const was = doc().revision;
        const out = store.dispatch(
          tourDocumentActions.folderDuplicated({
            stationId: fresh.station.id,
            folderId,
            newIds,
            what: `the copy of "${folderName(fresh.folder)}"`,
          }),
        );
        const made = { kind: "duplicated" as const, folderId: copyId };
        if (isHeldEdit(out)) {
          return heldUntilLanded(out, pictured, () =>
            folderOf(own(), copyId) === null ? null : made,
          );
        }
        if (doc().revision !== was) return made;
      }
      for (const id of pictured) files.delete(id);
      if (mine() === null) return notInTour;
      return folderOf(own(), folderId) === null
        ? noSuchFolder
        : { kind: "refused", reason: FOLDER_TOO_FAR };
    },
    async paste(plan) {
      const state = mine();
      if (state === null) return notInTour;
      // What is copied, as the tour is: the notes, and each folder's
      // items at any depth.
      const sourcesIn = (of: TourDocumentState) => {
        const objects = documentObjects(of).map((o) => o.object);
        return [
          ...plan.objects.map((id) => objects.filter((o) => o.id === id)),
          ...plan.folders.map(({ folderId }) =>
            objects.filter((o) => o.folder?.includes(folderId) === true),
          ),
        ].flat();
      };
      const hasTarget = (of: TourDocumentState) =>
        documentFrames(of).some((f) => f.id === plan.toStationId);
      if (
        !hasTarget(state) ||
        plan.objects.some((id) => find(id) === undefined) ||
        plan.folders.some((f) => folderOf(state, f.folderId) === null)
      ) {
        return notApplied;
      }
      const items = sourcesIn(state);
      const read = await picturesOf(items);
      if (read === null) return { kind: "refused", reason: PICTURE_UNREAD };
      // The tour may have changed during the read: paste only while what
      // is copied is exactly what was read (a photo added meanwhile would
      // be copied without its picture).
      const after = mine();
      if (after === null) return notInTour;
      const held = sourcesIn(after).map((o) => o.id);
      const fresh = plan.folders.map((f) => folderOf(after, f.folderId));
      if (
        !hasTarget(after) ||
        held.length !== items.length ||
        held.some((id, i) => id !== items[i]?.id) ||
        fresh.some((f) => f === null)
      ) {
        return notApplied;
      }
      const objects = plan.objects.map((id) => ({ id, newId: newObjectId() }));
      const folderIds = (folder: TourFolder): string[] => [
        folder.id,
        ...folder.children.filter(isTourFolder).flatMap(folderIds),
      ];
      const folders = plan.folders.map(({ stationId, folderId }, i) => {
        const inIt = documentObjects(after)
          .map((o) => o.object)
          .filter((o) => o.folder?.includes(folderId) === true)
          .map((o) => o.id);
        const folder = fresh[i]?.folder;
        return {
          stationId,
          folderId,
          newIds: Object.fromEntries(
            [...(folder === undefined ? [] : folderIds(folder)), ...inIt].map(
              (id) => [id, newObjectId()],
            ),
          ),
        };
      });
      // A copy's new id by its original's, for the pictures.
      const copies = new Map<string, string>([
        ...objects.map((o) => [o.id, o.newId] as const),
        ...folders.flatMap((f) => Object.entries(f.newIds)),
      ]);
      const pictured: string[] = [];
      for (const [id, blob] of read) {
        const copyId = copies.get(id);
        if (copyId === undefined) continue;
        files.set(copyId, blob);
        pictured.push(copyId);
      }
      const names = [
        ...plan.objects.flatMap((id) => {
          const found = find(id);
          return found === undefined ? [] : [objectName(found.object)];
        }),
        ...fresh.flatMap((f) =>
          f === null ? [] : [`"${folderName(f.folder)}"`],
        ),
      ];
      const what =
        names.length === 1
          ? `the copy of ${names[0] ?? ""}`
          : `the paste of ${String(names.length)} copies`;
      const was = doc().revision;
      const out = store.dispatch(
        tourDocumentActions.clipboardPasted({
          toStationId: plan.toStationId,
          shiftM: plan.shiftM ?? 0,
          objects,
          folders,
          what,
        }),
      );
      const made: EditorPasted = {
        kind: "pasted",
        objects: objects.map((o) => o.newId),
        folders: folders.map((f) => f.newIds[f.folderId] ?? f.folderId),
      };
      if (isHeldEdit(out)) {
        return heldUntilLanded(out, pictured, () =>
          made.objects.every((id) => find(id) !== undefined) &&
          made.folders.every((id) => folderOf(own(), id) !== null)
            ? made
            : null,
        );
      }
      if (doc().revision !== was) return made;
      for (const id of pictured) files.delete(id);
      const asNow = mine();
      if (asNow === null) return notInTour;
      // A folder resized during the read is refused for its size, not for
      // a distance: said as what it is.
      return {
        kind: "refused",
        reason:
          pasteScaleRefusal(asNow, plan) ??
          (folders.length > 0 ? FOLDER_TOO_FAR : TOO_FAR_FROM_STATION),
      };
    },
    scaleFolder(folderId, value) {
      const state = mine();
      if (state === null) return notInTour;
      const found = folderOf(state, folderId);
      if (found === null) return noSuchFolder;
      if (!(value >= TOUR_FOLDER_MIN_SCALE && value <= TOUR_FOLDER_MAX_SCALE)) {
        return { kind: "refused", reason: FOLDER_SCALE_RANGE };
      }
      const { station, folder } = found;
      if ((folder.scale ?? 1) === value) return { kind: "unchanged" };
      return took(() =>
        store.dispatch(
          tourDocumentActions.folderScaled({
            stationId: station.id,
            folderId,
            scale: value,
            what: `the scale of ${folderName(folder)}`,
          }),
        ),
      )
        ? { kind: "resized" }
        : { kind: "refused", reason: FOLDER_TOO_FAR };
    },
    pose(id, geo, options = {}) {
      const found = find(id);
      if (found === undefined) return notInTour;
      if (
        ![geo.lat, geo.lon, geo.alt].every(Number.isFinite) ||
        Math.abs(geo.lat) > 90 ||
        Math.abs(geo.lon) > 180
      ) {
        return { kind: "refused", reason: NOT_ON_MAP };
      }
      const { newStation, joinStation } = options;
      const object = { ...found.object, geo };
      if (newStation !== true && !fitsAnswer(own(), object, joinStation)) {
        return { kind: "refused", reason: TOO_FAR_FROM_STATION };
      }
      store.dispatch(
        tourDocumentActions.moved({
          object,
          ...(newStation === true ? { newStation: true } : {}),
          ...(joinStation === undefined ? {} : { joinStation }),
          what: `the move of ${objectName(found.object)}`,
        }),
      );
      return { kind: "moved" };
    },
    moveToNewStation(id) {
      const found = find(id);
      if (found === undefined) return notInTour;
      // A folder's item stays in its station, as the tree's drag says.
      if (found.object.folder !== undefined) {
        return {
          kind: "refused",
          reason: folderRefusalLine("staysInStation"),
        };
      }
      // Where it stands and as it is turned: only its station changes.
      store.dispatch(
        tourDocumentActions.moved({
          object: found.object,
          newStation: true,
          // Right after the station it leaves, not at the tour's end.
          afterHome: true,
          what: `the move of ${objectName(found.object)} to a new station`,
        }),
      );
      const stationId = find(id)?.object.station;
      return stationId === undefined || stationId === found.object.station
        ? notApplied
        : { kind: "moved", stationId };
    },
    remove(id) {
      const found = find(id);
      if (found === undefined) return notInTour;
      keepPicture(found);
      store.dispatch(
        tourDocumentActions.deleted({
          id,
          what: `the delete of ${objectName(found.object)}`,
        }),
      );
      return { kind: "deleted" };
    },
    undo() {
      return step("undo");
    },
    redo() {
      return step("redo");
    },
    revision() {
      return own().revision;
    },
    pictureOf(id) {
      return unsavedEntries(own()).some((p) => p.object.id === id)
        ? files.get(id)
        : undefined;
    },
    restore(work) {
      const state = mine();
      if (state === null) return { changed: 0, deleted: 0 };
      // Every edit waited for this answer (`draft-edit-gate.ts`): the
      // document holds no work of this open's, so the whole draft comes
      // back, and the edits that waited land on it afterwards.
      const settings = work.settings;
      // An object its station cannot carry (the station is gone, or an
      // older draft) is seated by the rule as the restore puts it back
      // (`restored`), never skipped. One the tour
      // does not carry is skipped unless the offer names it a copy made
      // here: that is put back with its picture (a photo without one is
      // not).
      const offeredPicture = (object: TourObject): Blob | undefined =>
        work.pictures?.get(object.id) ?? files.get(object.id);
      // The files the offer brings, and the objects naming files held
      // nowhere left out (the restore's own rule, `objectAssetsHeld`).
      // A file the written tour lists already is a smaller file for that
      // asset: a swap, put back after the rest.
      const writtenIds = new Set(written().assets.map((a) => a.id));
      const offeredSwaps = (work.files ?? []).filter((f) =>
        writtenIds.has(f.asset.id),
      );
      const offeredFiles = (work.files ?? []).filter(
        (f) => !writtenIds.has(f.asset.id),
      );
      const assets = offeredFiles.map((f) => f.asset);
      const heldIds = new Set(
        [...written().assets, ...state.addedAssets, ...assets].map((a) => a.id),
      );
      const held = (object: TourObject): boolean =>
        objectAssetsHeld(object, heldIds);
      const madeIds = new Set(work.made ?? []);
      const made = work.objects.filter(
        (object) =>
          madeIds.has(object.id) &&
          find(object.id) === undefined &&
          held(object) &&
          (!isCapturedPhoto(object) || offeredPicture(object) !== undefined),
      );
      const objects = [
        ...work.objects.filter(
          (object) => find(object.id) !== undefined && held(object),
        ),
        ...made,
      ];
      const deleted = work.deleted.filter((id) => find(id) !== undefined);
      // The settings record's part, by the rule both pages share
      // (`settings-record-offer.ts`).
      const { work: restore, withObjects } = restoreWithSettings(
        state,
        { objects, deleted, assets },
        settings,
      );
      const details = restore.details;
      const was = effectiveDetails(withObjects);
      const detailFields =
        details === undefined
          ? 0
          : DETAIL_FIELDS.filter((f) => details[f] !== was[f]).length;
      const changed =
        objects.length +
        (restore.stations?.length ?? 0) +
        stationEditsBetween(state, withObjects) +
        (restore.needsNoGps === undefined ? 0 : 1) +
        detailFields +
        characterChanges(state.characters, withObjects.characters);
      if (changed + deleted.length > 0) {
        // The copies' pictures first: the draft's write of each restored
        // copy carries its picture, and a save needs it.
        for (const object of made) {
          const blob = offeredPicture(object);
          if (blob !== undefined) files.set(object.id, blob);
        }
        // The files before the records naming them, likewise.
        for (const { asset, blob } of offeredFiles) files.set(asset.id, blob);
        store.dispatch(
          tourDocumentActions.restored({
            ...restore,
            what: "the restored changes",
          }),
        );
      }
      // Each by the document's own rule, as `swapAsset` judges it; the
      // draft holds it already.
      let swapped = 0;
      const onShelf: (typeof offeredSwaps)[number][] = [];
      for (const file of offeredSwaps) {
        const judged = judgedSwap(file.asset.id, file.asset);
        if (judged === null) continue;
        files.set(file.asset.id, file.blob);
        store.dispatch(judged.action);
        onShelf.push(file);
        swapped += 1;
      }
      // The shelf as the draft left it: a reload dropped the runner's
      // queue, so a file brought in is queued again (an over-cap one would
      // refuse every save for good otherwise), and one made smaller there
      // stands optimized, its original offered.
      const listedNow = new Set(own().addedAssets.map((a) => a.id));
      for (const file of [...offeredFiles, ...onShelf]) {
        if (listedNow.has(file.asset.id)) shelveRestored(file);
      }
      return { changed: changed + swapped, deleted: deleted.length };
    },
    save(options) {
      // The document's save (`tour-document-save.ts`): a thunk, queued with
      // the moves of the walk.
      return dispatchThunk(store, saves.save(options)).then(saveOf);
    },
    saveCopy(options) {
      return dispatchThunk(
        store,
        saves.queued(async () => {
          if (mine() === null) throw new Error(TOUR_REPLACED);
          const snap = dispatchThunk(store, saves.snapshot());
          await saves.picturesRead();
          const copy = saveOf({
            ...(await saves.rebuild(snap, options.keepScan)),
            wrote: snap.wrote,
          });
          return { ...copy, filename: copyFileName(copy.filename) };
        }),
      );
    },
    async walkEntries() {
      return scanEntryNames(
        await newestNames(),
        written(),
        session.manifestWrap,
      );
    },
    moveWalkOut() {
      return dispatchThunk(store, saves.queued(buildWalkMove));
    },
    debugTour() {
      // Compared by the id the opened file itself carries: the one its
      // open minted is in no file until a save writes it, and a bundle
      // naming that id was saved from such a copy, which the names still
      // match (a reopened original would otherwise call it another's).
      return debugTourOf(written(), input.manifest.tourId);
    },
    debugData() {
      return dispatchThunk(
        store,
        saves.queued(async (): Promise<DebugBundleBuilt> => {
          if (mine() === null)
            return { kind: "refused", reason: TOUR_REPLACED };
          // The opened file is untrusted: read under the session's budget.
          return buildDebugBundle(
            await session.readWholeArchive(),
            debugTourOf(written(), written().tourId),
            { budget: session.budget },
          );
        }),
      );
    },
  };

  /** The newest bytes' entry names: the last save's, else the opened
   *  file's. */
  async function newestNames(): Promise<string[]> {
    const newest = saves.newest();
    return newest === null
      ? session.entries.map((e) => e.filename)
      : zipBlobEntryNames(newest.blob);
  }

  function saveOf(finished: SavedTour): EditorSave {
    return {
      blob: finished.blob,
      filename: savedName,
      scanLeftOut: finished.scanLeftOut,
      written: finished.written,
      wrote: finished.wrote,
    };
  }

  /** A file a restore put back, on the shelf (`restore`): a plain one
   *  brought in is queued as a new one is, unless the creator chose its
   *  original there (kept as that choice left it); a smaller file stands optimized
   *  - unless its record is its original's and it is no smaller (the
   *  original put back there) - with that original offered while its
   *  bytes can be read: the draft's, or the opened file's own entry. */
  function shelveRestored(
    file: NonNullable<EditorRestore["files"]>[number],
  ): void {
    const { asset, blob, original } = file;
    if (keptAsMade().has(asset.id)) {
      shelf.addAsMade(asset, asset.path, blob.size, "added");
      return;
    }
    if (original === undefined) {
      if (file.originalChosen === true) {
        shelf.originalKept(asset, asset.path, blob.size);
      } else shelf.add(asset, asset.path, blob.size, "added");
      return;
    }
    const wrap = session.manifestWrap;
    const onDisk = input.manifest.assets.find((a) => a.id === asset.id);
    const fromDisk =
      onDisk !== undefined && onDisk.path === original.asset.path;
    const originalBytes =
      original.blob?.size ??
      (fromDisk
        ? session.entries.find((e) => e.filename === `${wrap}${onDisk.path}`)
            ?.size
        : undefined) ??
      blob.size;
    if (asset.path === original.asset.path && blob.size >= originalBytes) {
      return;
    }
    const kept = original.blob;
    const load =
      kept !== undefined
        ? () => Promise.resolve<Blob | undefined>(kept)
        : fromDisk
          ? () =>
              session
                .loadContentEntry(original.asset.path)
                .catch(() => undefined)
          : undefined;
    shelf.restored(
      asset,
      asset.path,
      { originalBytes, optimizedBytes: blob.size },
      load === undefined ? undefined : { asset: original.asset, load },
      file.detail,
    );
  }

  /** The tour a debug bundle names (`debug-bundle.json`): a listed
   *  tour's series, `tourId`, the title the tour carries now and the
   *  file's name. */
  function debugTourOf(
    manifest: TourManifest,
    tourId: string | undefined,
  ): DebugBundleTour {
    return {
      seriesId:
        session.integrity.kind === "listed"
          ? session.integrity.manifest.seriesId
          : null,
      ...(tourId === undefined ? {} : { tourId }),
      title: manifest.title,
      fileName: savedName,
    };
  }

  /** The move of the walk out (D19), built from the newest bytes. */
  async function buildWalkMove(): Promise<WalkMove | EditorRefusal> {
    if (mine() === null) return { kind: "refused", reason: TOUR_REPLACED };
    const snap = dispatchThunk(store, saves.snapshot());
    const base = saves.newest();
    const wrap = session.manifestWrap;
    const names = await newestNames();
    if (scanEntryNames(names, snap.manifest, wrap).length === 0) {
      return { kind: "refused", reason: NO_WALK };
    }
    // The rebuild below replaces the bytes a picture may be read from.
    await saves.picturesRead();
    // The debug bundle is the whole recording (the M4b milestone review
    // #8), so it is a complete recording on its own, and names the tour it
    // came from (one format for both pages, M2 of the debug-captures plan).
    const source = base === null ? await session.readWholeArchive() : base.blob;
    const bundle = await buildDebugBundle(
      source,
      debugTourOf(snap.manifest, snap.manifest.tourId),
      {
        // The opened file is untrusted: read under the session's budget, as
        // the rebuild below reads it (K0 milestone review R1).
        ...(base === null ? { budget: session.budget } : {}),
      },
    );
    if (bundle.kind === "refused") {
      return { kind: "refused", reason: bundle.reason };
    }
    // From the same bytes, read once (review #11).
    const finished = await saves.rebuild(
      snap,
      false,
      base === null ? source : undefined,
    );
    return {
      kind: "ready",
      walk: { blob: bundle.blob, filename: bundle.filename },
      save: saveOf({ ...finished, wrote: snap.wrote }),
      current: () => saves.newest() === base,
      commit(inPlace) {
        if (saves.newest() !== base) {
          throw new Error(
            "another save landed while the walk was moved out - move it again",
          );
        }
        dispatchThunk(store, saves.land(finished, snap, inPlace));
      },
    };
  }
}
