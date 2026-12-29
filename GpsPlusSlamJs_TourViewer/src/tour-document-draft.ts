/**
 * What a page's draft writes when the tour document changes (D30): the
 * writes follow the STATE, not the gesture - each id whose standing
 * against the written file changed is written as the edits' own writes
 * would (`draft-actions.ts`'s order: a record before its tombstone goes),
 * and the settings record when it changed. One rule for an edit, a delete,
 * an undo, a redo and a restore alike, run by a listener after the
 * reducer (never from `store.subscribe`). Pure but for the draft's writes.
 *
 * @see tour-document-draft.ts.md
 */

import { parseGeoPose } from "gps-plus-slam-app-framework/ar/qr/geo-pose";
import {
  createEmptyTourManifest,
  parseTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { TOUR_ID_PATTERN } from "gps-plus-slam-app-framework/ar/tour-archive";
import { tourBlockAssetIds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import {
  hostedObjects,
  type HostedObjects,
  objectContentKey,
} from "./authoring-draft.js";
import type { DraftObjectWrites } from "./draft-actions.js";
import type { BroughtFile } from "./draft-persistence.js";
import type { EditEntry } from "./object-edits.js";
import { DETAIL_FIELDS, type TourDetailFields } from "./tour-details-form.js";
import {
  createdStationFrames,
  documentFrames,
  documentObjects,
  filesToOpen,
  framesOf,
  levelsNotHosted,
  objectAssetsHeld,
  type LevelText,
  recordedFrames,
  recordedOrder,
  type StationFrame,
  type StationPose,
  stationsGoneSinceOpen,
  type TourDocumentState,
  storyItemIds,
} from "./tour-document.js";
import { sameJson } from "./same-json.js";
import type { TourCharacter } from "gps-plus-slam-app-framework/ar/tour-characters";
import {
  parseRecordedCharacters,
  restoredCharacters,
  withCharacters,
} from "./declared-characters.js";

/** The tour-level settings a draft keeps: the setting, and the details
 *  once they were set or restored (`editor/editor-draft.ts` THE
 *  SETTINGS). */
export interface TourSettingsRecord {
  readonly needsNoGps: boolean;
  readonly details?: TourDetailFields;
  /** Every station's pose, once a frame was moved or restored here: a
   *  reload puts the moved stations back with their items (D17; the r875
   *  milestone review #1 - the objects alone came back at the moved spots
   *  inside unmoved stations). */
  readonly stations?: readonly StationPose[];
  /** The whole frames of the stations this page created
   *  (`createdStationFrames`): the objects' records name them, so a reload
   *  puts them back before the objects (`restored`). Absent when none. */
  readonly createdStations?: readonly StationFrame[];
  /** Once a station was edited beyond its pose here (a title, a radius, a
   *  description, a card image; added, deleted, reordered or copied:
   *  `framesRecorded`), the stations this page edited beyond their pose or
   *  added, whole (`recordedFrames`; empty when none). Absent: no opinion
   *  about them. */
  readonly frames?: readonly StationFrame[];
  /** The stations' order, recorded with `frames` only when a restore
   *  would not give it by itself (`recordedOrder`). */
  readonly order?: readonly string[];
  /** The stations of the opened or written tour the document no longer
   *  carries, recorded with `frames`; absent when none. */
  readonly deletedStations?: readonly string[];
  /** The stations the next write carries that were added by hand here
   *  (`handMade`): they keep themselves though untitled and empty.
   *  Recorded with `frames`; absent when none. */
  readonly handMadeStations?: readonly string[];
  /** The tour's declared characters, whole, once one was declared,
   *  removed or restored here (`charactersRecorded`). Absent: no opinion
   *  about them. */
  readonly characters?: readonly TourCharacter[];
}

/** The settings record's file in a draft namespace, on both pages
 *  (defined beside the meta whose rejection can name it). */
export { SETTINGS_KEY } from "./draft-persistence.js";

/** What both pages tell an author when a stored record, or a station in
 *  it, did not read (`parseSettingsRecord`'s `onLost`). */
export const DRAFT_PART_UNREAD =
  "Part of this tour's saved draft could not be read and was left out.";

/** The ids of `wanted`'s stations whose pose differs from the one
 *  `against` gives them; none without an opinion, and none for a station
 *  `against` does not carry (nothing a restore could move). */
export function changedStations(
  wanted: readonly StationPose[] | undefined,
  against: readonly StationPose[] | undefined,
): string[] {
  if (wanted === undefined) return [];
  const poses = new Map((against ?? []).map((p) => [p.id, p.geo]));
  return wanted
    .filter((p) => {
      const there = poses.get(p.id);
      return there !== undefined && !sameJson(there, p.geo);
    })
    .map((p) => p.id);
}

/** A stored record's station poses: undefined when absent, null when they
 *  do not read (each an id and a geo pose the format accepts). */
function parseStations(value: unknown): StationPose[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const poses: StationPose[] = [];
  for (const item of value as unknown[]) {
    if (item === null || typeof item !== "object") return null;
    const { id, geo } = item as Record<string, unknown>;
    if (typeof id !== "string") return null;
    try {
      poses.push({
        id,
        geo: parseGeoPose(geo, {
          path: "stations.geo",
          fail: (message) => {
            throw new Error(message);
          },
        }),
      });
    } catch {
      return null;
    }
  }
  return poses;
}

/** A stored record's frames (its created stations, or every station),
 * each read on its own as the format reads a station
 * (`parseTourManifest`, without items): undefined when absent; of two
 * under one id the first is kept. A frame that does not read is lost (the
 * objects naming it are seated by the station rule as they come back). A
 * frame naming an asset or a character reads only against `against`, which
 * declares them (the characters: the record's own, where it has them);
 * without `against`, such a frame is lost. `onLost` hears
 * each frame lost, and a list that is none. */
function parseFrames(
  value: unknown,
  against: TourManifest | undefined,
  onLost: (() => void) | undefined,
): StationFrame[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    onLost?.();
    return undefined;
  }
  const frames: StationFrame[] = [];
  for (const entry of value as unknown[]) {
    const frame = parseFrame(entry, against);
    if (frame === undefined) onLost?.();
    else if (!frames.some((f) => f.id === frame.id)) frames.push(frame);
  }
  return frames;
}

/** A stored frame's id, when it is one a station may carry. */
function idOf(entry: unknown): string | undefined {
  if (entry === null || typeof entry !== "object") return undefined;
  const id = (entry as { id?: unknown }).id;
  return typeof id === "string" && TOUR_ID_PATTERN.test(id) ? id : undefined;
}

/** The frames of a stored record that reads (`parseSettingsRecord`), as its
 *  text has them: also those the opened tour could not show. */
export function storedFrames(
  text: string,
  list: "frames" | "createdStations",
): StationFrame[] {
  const value = (JSON.parse(text) as Record<string, unknown>)[list];
  return Array.isArray(value)
    ? (value as StationFrame[]).filter((entry) => idOf(entry) !== undefined)
    : [];
}

/** One frame, read as the only station of the tour it is read `against`,
 *  so whatever its story names there resolves (the whole tour, never a
 *  picked list of its fields: a field left off that list loses every frame
 *  naming it); undefined when it does not read. Its card image is read
 *  apart: the probe holds no free blocks, so a captured photo of the
 *  station would read as gone - a well-formed id is kept, and the document
 *  shows and writes it only while it names a picture (its effective
 *  image). */
function parseFrame(
  entry: unknown,
  against: TourManifest | undefined,
): StationFrame | undefined {
  const id = idOf(entry);
  if (id === undefined) return undefined;
  try {
    const probe = parseTourManifest({
      ...(against ?? createEmptyTourManifest()),
      stations: [entry],
    });
    const frame = framesOf(probe).find((f) => f.id === id);
    const image = (entry as { image?: unknown }).image;
    if (
      frame === undefined ||
      frame.image !== undefined ||
      typeof image !== "string" ||
      !TOUR_ID_PATTERN.test(image)
    ) {
      return frame;
    }
    return { ...frame, image };
  } catch {
    return undefined;
  }
}

/** A stored record's deleted stations or order: the well-formed ids, once
 *  each; undefined when absent or not a list. */
function parseIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [
    ...new Set(
      (value as unknown[]).filter(
        (id): id is string =>
          typeof id === "string" && TOUR_ID_PATTERN.test(id),
      ),
    ),
  ];
}

/** A stored record's details: undefined when absent, null when they do
 *  not read (a known field that is not a string). */
function parseDetails(value: unknown): TourDetailFields | undefined | null {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const details: Partial<Record<(typeof DETAIL_FIELDS)[number], string>> = {};
  for (const field of DETAIL_FIELDS) {
    const text = record[field];
    if (text === undefined) continue;
    if (typeof text !== "string") return null;
    details[field] = text;
  }
  return details;
}

/** A stored settings record (`SETTINGS_KEY`'s text); undefined for
 *  anything that does not read (a record that does not read costs
 *  itself, never the objects beside it). `against`: the tour it is read
 *  for (the one opened), whose assets a recorded frame's story may name, and
 *  its characters where the record has none (`parseFrames`). A frame list or a
 *  deleted list that does not read costs only itself. `onLost` hears what
 *  did not read: the `record` once, or each `frame`; never when there is
 *  no record. A page tells the author (`DRAFT_PART_UNREAD`). */
export function parseSettingsRecord(
  text: string | undefined,
  against?: TourManifest,
  onLost?: (what: "record" | "frame") => void,
): TourSettingsRecord | undefined {
  if (text === undefined) return undefined;
  const lostFrame = onLost === undefined ? undefined : () => onLost("frame");
  const read = readSettingsRecord(text, against, lostFrame);
  if (read === undefined) onLost?.("record");
  return read;
}

/** `against` declaring the record's own `characters` instead of its own: a
 *  frame may name one declared since. As a restore takes them
 *  (`restoredCharacters`): one whose picture the tour lacks is left out, or the
 *  format would refuse the tour and with it every frame. */
function tourWith(
  characters: readonly TourCharacter[],
  against: TourManifest = createEmptyTourManifest(),
): TourManifest {
  const images = against.assets.filter((a) => a.kind === "image");
  const held = new Set(images.map((a) => a.id));
  return withCharacters(against, restoredCharacters(characters, held));
}

function readSettingsRecord(
  text: string,
  against: TourManifest | undefined,
  lostFrame: (() => void) | undefined,
): TourSettingsRecord | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    const { needsNoGps } = record;
    const details = parseDetails(record["details"]);
    const stations = parseStations(record["stations"]);
    if (typeof needsNoGps !== "boolean" || details === null) return undefined;
    if (stations === null) return undefined;
    const characters = parseRecordedCharacters(record["characters"]);
    const tour =
      characters === undefined ? against : tourWith(characters, against);
    const created = parseFrames(record["createdStations"], tour, lostFrame);
    const frames = parseFrames(record["frames"], tour, lostFrame);
    const order = parseIds(record["order"]);
    const deletedStations = parseIds(record["deletedStations"]);
    const handMade = parseIds(record["handMadeStations"]);
    return {
      needsNoGps,
      ...(details === undefined ? {} : { details }),
      ...(stations === undefined ? {} : { stations }),
      ...(created === undefined || created.length === 0
        ? {}
        : { createdStations: created }),
      ...(frames === undefined ? {} : { frames }),
      ...(order === undefined || order.length === 0 ? {} : { order }),
      ...(deletedStations === undefined || deletedStations.length === 0
        ? {}
        : { deletedStations }),
      ...(handMade === undefined || handMade.length === 0
        ? {}
        : { handMadeStations: handMade }),
      ...(characters === undefined ? {} : { characters }),
    };
  } catch {
    return undefined;
  }
}

/** A settings record as a draft stores it: the record as it is, its
 *  frames already in the tour file's shape (the step's `action` is the
 *  file's own key), which `parseSettingsRecord` reads as the format reads
 *  a station. */
export function settingsRecordText<
  R extends Pick<
    TourSettingsRecord,
    "needsNoGps" | "createdStations" | "frames"
  >,
>(record: R): string {
  return JSON.stringify(record);
}

/** The codes a draft keeps (plan M3b): the code in hand, and every code
 *  whose saved text the hosted zip does not hold yet (`levelsNotHosted`),
 *  the hand's among them. */
export interface TourCodesRecord {
  readonly level: LevelText | null;
  readonly levels: readonly LevelText[];
}

/** The codes record as the document holds it now, with `hand` in hand. */
function codesRecord(
  state: TourDocumentState,
  hand: LevelText | null,
): TourCodesRecord {
  return { level: hand, levels: levelsNotHosted(state) };
}

/** Where a page backs its edits up: the objects' writes the pages share,
 *  the settings record, and the codes record (a page that measures codes:
 *  the phone's). */
export interface TourDocumentDraft extends DraftObjectWrites {
  /** `after`: as for the objects' writes. */
  saveSettings(
    settings: TourSettingsRecord,
    after?: Promise<unknown>,
  ): Promise<boolean>;
  /** Whether the last settings write of the open tour did not land: the
   *  next edit then writes the record again, changed or not (absent:
   *  never). */
  settingsUnsaved?(): boolean;
  saveCodes?(codes: TourCodesRecord): Promise<boolean>;
  /** Whether the draft holds a file brought in (absent: every one). */
  holdsFile?(id: string): boolean;
  /** Keep files brought in, before anything names them; whether they landed,
   *  null when the tour closed meanwhile and nothing of them stayed (absent:
   *  the page's draft is handed its files another way). */
  saveFiles?(files: readonly BroughtFile[]): Promise<boolean | null>;
}

/** The settings record as the document holds it now. */
export function settingsRecord(state: TourDocumentState): TourSettingsRecord {
  const created = createdStationFrames(state);
  const gone = state.framesRecorded ? stationsGoneSinceOpen(state) : [];
  const order = state.framesRecorded ? recordedOrder(state) : undefined;
  const carried = new Set(documentFrames(state).map((f) => f.id));
  const handMade = state.handMade.filter((id) => carried.has(id));
  return {
    needsNoGps: state.needsNoGps,
    ...(state.detailsRecorded ? { details: state.details } : {}),
    ...(state.stationsRecorded
      ? { stations: state.stations.map(({ id, geo }) => ({ id, geo })) }
      : {}),
    ...(created.length === 0 ? {} : { createdStations: created }),
    ...(state.framesRecorded ? { frames: recordedFrames(state) } : {}),
    ...(order === undefined ? {} : { order }),
    ...(gone.length === 0 ? {} : { deletedStations: gone }),
    ...(handMade.length === 0 ? {} : { handMadeStations: handMade }),
    ...(state.charactersRecorded ? { characters: state.characters } : {}),
  };
}

/** Where an id stands against the written file. */
type Standing = EditEntry | "deleted" | null;

function standing(state: TourDocumentState, id: string): Standing {
  if (state.deleted.includes(id)) return "deleted";
  return state.placed.find((p) => p.object.id === id) ?? null;
}

/** Whether the files a reload may open hold an id, or an object as it is. */
interface Holders {
  /** The file last written holds an object of that id. */
  written(id: string): boolean;
  /** One of the files does. */
  some(id: string): boolean;
  /** Every one holds `object` with this content, where it stands. */
  every(object: TourObject): boolean;
}

/** Each file's objects, read once: a file that was written never changes. */
const fileObjects = new WeakMap<TourManifest, HostedObjects>();
function objectsIn(file: TourManifest): HostedObjects {
  let read = fileObjects.get(file);
  if (read === undefined) {
    read = hostedObjects(file);
    fileObjects.set(file, read);
  }
  return read;
}

/** `state`'s files, each read when first asked: most steps ask none. The
 *  opened file counts while it is on disk: until a write in place arrived. */
function holdersOf(state: TourDocumentState): Holders {
  let read: readonly HostedObjects[] | undefined;
  const files = (): readonly HostedObjects[] =>
    (read ??= filesToOpen(state)
      .filter((m) => state.save.inPlaceAssets === null || m !== state.opened)
      .map(objectsIn));
  return {
    written: (id) => files().at(-1)?.key(id) !== undefined,
    some: (id) => files().some((f) => f.key(id) !== undefined),
    every: (object) => files().every((f) => f.holds(object)),
  };
}

/**
 * `object` as a draft can keep it, or null when it cannot keep it at all.
 * A draft keeps the records and the files brought in (`addedAssets`,
 * written before the records naming them), never a timing's text: a
 * reload offering a record naming a file the tour lacks would fail every
 * save, so the restore leaves such a record out whole. A file brought in
 * whose write did not land (`holdsFile` false) is held nowhere either.
 * So a record naming what only this page holds is drafted otherwise:
 * - a long text keeps its words with the narration the written file gives
 *   it (none when it has none);
 * - any other kind (a model, a video, a picture of a file) is drafted as
 *   the written file has it, or - written nowhere - not at all.
 */
export function draftableObject(
  object: TourObject,
  state: TourDocumentState,
  holdsFile: (id: string) => boolean = () => true,
): TourObject | null {
  const assets = new Set([
    ...(state.written?.assets ?? []).map((a) => a.id),
    ...state.addedAssets.map((a) => a.id).filter(holdsFile),
  ]);
  const timing =
    object.kind === "longText" ? object.narration?.timing : undefined;
  const timingHeld =
    timing === undefined ||
    !Object.hasOwn(state.timingsWritten, timing) ||
    state.timingsWritten[timing] !== null;
  if (objectAssetsHeld(object, assets) && timingHeld) return object;
  const fallback =
    object.kind === "longText"
      ? withFiledNarration(object, state.written)
      : withWrittenAssets(
          object,
          writtenObject(state.written, object.id),
          assets,
        );
  return fallback !== null && objectAssetsHeld(fallback, assets)
    ? fallback
    : null;
}

/**
 * `object` with each field naming a file held nowhere (`held`) put back as
 * `written` has it, every other edit kept (taking the whole record back
 * would lose a size or a move). `written` whole when a
 * field cannot be put back (the written record is of another kind or lacks
 * the field); null when nothing is written.
 */
function withWrittenAssets(
  object: TourObject,
  written: TourObject | undefined,
  held: ReadonlySet<string>,
): TourObject | null {
  if (written === undefined) return null;
  if (written.kind !== object.kind) return written;
  const unheld = new Set(
    tourBlockAssetIds(object, true).filter((id) => !held.has(id)),
  );
  const from = written as unknown as Readonly<Record<string, unknown>>;
  const kept: Record<string, unknown> = { ...object };
  for (const [key, value] of Object.entries(object)) {
    if (!unheld.has(namedFile(value) ?? "")) continue;
    if (!Object.hasOwn(from, key)) return written;
    kept[key] = from[key];
  }
  return kept as unknown as TourObject;
}

/**
 * The file a top-level field of an object names: a string field names it
 * by id, an inline asset (a picture's `imageAsset`, whose id is its
 * `image`) by its `id` - so the two of a pair are put back together.
 * Nested references are not read: no kind has one yet.
 */
function namedFile(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return undefined;
  const id = (value as { readonly id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

/** The object of `id` as `file` holds it, if it does. */
function writtenObject(
  file: TourManifest | null,
  id: string,
): TourObject | undefined {
  return file === null ? undefined : tourObjects(file).find((o) => o.id === id);
}

/** `object` with the narration `file` gives it in place of its own (none
 *  when the file gives none): a long text whose narration names what is
 *  held nowhere keeps its words. Any other object is returned as it is. */
function withFiledNarration(
  object: TourObject,
  file: TourManifest | null,
): TourObject {
  if (object.kind !== "longText" || object.narration === undefined) {
    return object;
  }
  const filed =
    file === null
      ? undefined
      : tourObjects(file).find((o) => o.id === object.id);
  const { narration: _unheld, ...rest } = object;
  return filed?.kind === "longText" && filed.narration !== undefined
    ? { ...rest, narration: filed.narration }
    : rest;
}

/** A draft's `object` as it can be offered over `file`, when only the files
 *  `held` are there: a restore of a record that names another one would make
 *  every save fail. A long text whose voice is gone keeps its words
 *  (`withFiledNarration`); any other such record is none (null), and the page
 *  says that a part was left out (`DRAFT_PART_UNREAD`). */
export function offerableObject(
  object: TourObject,
  file: TourManifest | null,
  held: ReadonlySet<string>,
): TourObject | null {
  if (objectAssetsHeld(object, held)) return object;
  const kept = withFiledNarration(object, file);
  return kept !== object && objectAssetsHeld(kept, held) ? kept : null;
}

/** Where an id stands against every file a reload may open: as `standing`, but
 *  an object that stands as the last written file has it, and not as another
 *  one does, is an entry still. An undo across a save leaves one: a download is
 *  not in place, so the older file opened again needs the record. */
function standingOnDisk(
  state: TourDocumentState,
  holds: Holders,
  id: string,
): Standing {
  const stands = standing(state, id);
  if (stands !== null) return stands;
  const object = documentObjects(state).find((o) => o.object.id === id)?.object;
  return object === undefined || holds.every(object) ? null : { object };
}

/** The items a step moved, or changed the place of, without an entry of
 *  their own: those of a station whose frame it changed. A save took their
 *  entries off the list, their records are in the draft, and an undo of the
 *  station's move moves them with it. */
function carriedIds(
  before: TourDocumentState,
  after: TourDocumentState,
): Set<string> {
  const frames = new Map(before.stations.map((f) => [f.id, f]));
  const changed = new Set(
    after.stations
      .filter((f) => frames.get(f.id) !== f && !sameJson(frames.get(f.id), f))
      .map((f) => f.id),
  );
  if (changed.size === 0) return new Set();
  return new Set(
    documentObjects(after)
      .map((o) => o.object)
      .filter(
        (o) =>
          o.station !== undefined &&
          changed.has(o.station) &&
          standing(before, o.id) === null &&
          standing(after, o.id) === null,
      )
      .map((o) => o.id),
  );
}

/** One id's draft writes for a change from `was` to `now`, each issued
 *  now; `kept` gives an object as the draft can keep it
 *  (`draftableObject`), `after` is what they wait for. `leftStory`: it stood in
 *  a story before, so a deletion noted for its free place may have been left
 *  out (`followSave`) and is noted again. */
function followId(
  draft: TourDocumentDraft,
  id: string,
  was: Standing,
  now: Standing,
  pictureOf: (id: string) => Blob | undefined,
  holds: Holders,
  kept: (object: TourObject) => TourObject | null,
  after: Promise<unknown> | undefined,
  leftStory: boolean,
): Promise<unknown>[] {
  if (now === "deleted") {
    return was === "deleted" && !leftStory
      ? []
      : [draft.saveDeletion(id, after)];
  }
  if (now === null) {
    if (was === null) return [];
    // Gone, and the written file lacks it, while another file holds it: a
    // delete a save wrote, taken again (a redo after the undo across that
    // save). A reload opens a file that may still hold it (a download is not
    // in place), so the draft keeps the delete - as its tombstone, not a
    // forgotten record.
    if (was !== "deleted" && !holds.written(id) && holds.some(id)) {
      return [draft.saveDeletion(id, after)];
    }
    const forgotten = draft.forgetObject(id, after);
    // Back as the file has it: a record the disk kept when it refused the
    // deletion (from an earlier move of its station) goes with the
    // tombstone. That removal reports nothing, so the tombstone's own is
    // asked too.
    return was === "deleted"
      ? [forgotten, draft.forgetDeletion(id, after)]
      : [forgotten];
  }
  const same =
    was !== null &&
    was !== "deleted" &&
    objectContentKey(was.object) === objectContentKey(now.object);
  // A record the draft cannot keep (`draftableObject` null) is not
  // written: the draft keeps what it had for the id.
  const keep = same ? null : kept(now.object);
  return [
    ...(keep === null ? [] : [draft.saveObject(keep, pictureOf(id), after)]),
    // An object back that the written file lacks may be a delete a save
    // already wrote (and took out of the document's deletions, not the
    // draft's tombstone): an undo across that save. Its tombstone goes too,
    // after the record, or a later restore deletes it again.
    ...(was === "deleted" || (was === null && !holds.written(id))
      ? [draft.forgetDeletion(id, after)]
      : []),
  ];
}

/** Whether a step back shows a station that the document lacked: the draft's
 *  record lacks it too, and with it the pose the creator gave it. Of the
 *  steps forward only the redo of a Restore brings one: its settings stay
 *  last, and a crash leaves that station to the station rule. */
function stationCameBack(
  before: TourDocumentState,
  after: TourDocumentState,
): boolean {
  if (after.position >= before.position) return false;
  const had = new Set(before.stations.map((s) => s.id));
  return after.stations.some((s) => !had.has(s.id));
}

/**
 * The draft follows the document from `before` to `after`: every write is
 * issued now, in order (each resolves on its own; the draft says its own
 * failures). Nothing is written across an open (`generation`): the new
 * tour's draft is not the old one's. The codes record follows too when
 * the draft keeps one and `hands` names the code in hand before and after
 * (the hand is the page's, not the document's).
 *
 * The order is what a tab closed between two writes leaves. An item in a
 * story stands in the settings record alone, a free one in its own, so the
 * place it moves to is written before the one it leaves: the items that
 * leave a story, then the settings, then the items that enter one. An item
 * in both places is one the restore puts right (`restored`); one in neither
 * is lost. A station that comes back needs its pose before its items. In
 * every other step the settings are last.
 */
export function followDocument(
  draft: TourDocumentDraft,
  before: TourDocumentState,
  after: TourDocumentState,
  pictureOf: (id: string) => Blob | undefined,
  hands?: {
    readonly before: LevelText | null;
    readonly after: LevelText | null;
  },
): void {
  if (before.generation !== after.generation) return;
  const carried = carriedIds(before, after);
  const ids = [
    ...new Set([
      ...before.placed.map((p) => p.object.id),
      ...before.deleted,
      ...after.placed.map((p) => p.object.id),
      ...after.deleted,
      ...carried,
    ]),
  ];
  const holds = holdersOf(after);
  const told = storyItemIds(before);
  const telling = storyItemIds(after);
  const leaves = (id: string): boolean => told.has(id) && !telling.has(id);
  const follow = (
    some: readonly string[],
    waitFor?: Promise<unknown>,
  ): Promise<unknown>[] =>
    some.flatMap((id) =>
      followId(
        draft,
        id,
        carried.has(id)
          ? standingOnDisk(before, holds, id)
          : standing(before, id),
        standingOnDisk(after, holds, id),
        pictureOf,
        holds,
        (object) =>
          draftableObject(
            object,
            after,
            (asset) => draft.holdsFile?.(asset) ?? true,
          ),
        waitFor,
        leaves(id),
      ),
    );
  const left = follow(ids.filter(leaves));
  const rest = ids.filter((id) => !leaves(id));
  const now = settingsRecord(after);
  // A record whose last write did not land is written again by the next
  // edit, or a station a refused write held stays missing on disk while
  // later objects name it.
  const due =
    !sameJson(settingsRecord(before), now) ||
    draft.settingsUnsaved?.() === true;
  const saveSettings = (): Promise<unknown> | undefined =>
    due ? draft.saveSettings(now, Promise.allSettled(left)) : undefined;
  if (
    stationCameBack(before, after) ||
    [...telling].some((id) => !told.has(id))
  ) {
    void follow(rest, saveSettings());
  } else {
    void follow(rest);
    void saveSettings();
  }
  if (draft.saveCodes === undefined || hands === undefined) return;
  const codesWere = codesRecord(before, hands.before);
  const codesNow = codesRecord(after, hands.after);
  if (!sameJson(codesWere, codesNow)) void draft.saveCodes(codesNow);
}

/**
 * The draft follows a save that landed (`before` and `after` the document's
 * `saved`). The file it wrote is one more a reload may open, and what the draft
 * holds was measured without it: a step made while the save built, or the
 * steps it wrote, may stand in the older file and not in this one. So the
 * settings record is written again when it reads otherwise against the new
 * file, and each deletion the landing noted (an item that left while the file
 * holding it was built) gets its tombstone. The entries the landing takes off
 * the pending list are no forgotten work: their records stay.
 *
 * The settings come first: an item that moved into a story has its tombstone
 * for the free one, never without the record that has it in the story. When
 * that record did not land the tombstone is left out: the file's free item is
 * then all there is of it. Once the settings land with a later step the item is
 * in both places, which a restore puts right (`restored`), and its tombstone is
 * written when it leaves the story.
 */
export function followSave(
  draft: TourDocumentDraft,
  before: TourDocumentState,
  after: TourDocumentState,
): void {
  // A save of a tour opened before this one changed nothing.
  if (before === after) return;
  const now = settingsRecord(after);
  const were = new Set(before.deleted);
  const gone = after.deleted.filter((id) => !were.has(id));
  const told = storyItemIds(after);
  // Written for an item in a story also when it reads the same: the write that
  // first had it there may still be on its way, and be refused.
  const written =
    !sameJson(settingsRecord(before), now) ||
    draft.settingsUnsaved?.() === true ||
    gone.some((id) => told.has(id))
      ? draft.saveSettings(now)
      : undefined;
  for (const id of gone) {
    void draft.saveDeletion(id, written, told.has(id) ? written : undefined);
  }
}

/** After a restore of `offered`, their records of items the restored tour
 *  holds in a story go (`restored`): each would be offered again, and come
 *  back as a free item once the creator deletes it from the story. One with
 *  a tombstone keeps it: that hides the file's free one, and its writing
 *  took the record away. */
export function forgetStoryCopies(
  draft: Pick<DraftObjectWrites, "forgetObject">,
  offered: readonly TourObject[],
  restored: TourDocumentState,
): void {
  const inStories = storyItemIds(restored);
  for (const { id } of offered) {
    if (inStories.has(id) && !restored.deleted.includes(id)) {
      void draft.forgetObject(id);
    }
  }
}
