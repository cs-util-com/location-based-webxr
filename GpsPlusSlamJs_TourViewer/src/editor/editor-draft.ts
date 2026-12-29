/**
 * The desktop editor's draft: the edits since the opened file,
 * kept in this browser so a closed tab, a crash or a file that can no
 * longer be read does not lose them. The phone's records and rules
 * (`draft-persistence.ts`, `authoring-draft.ts`) under the editor's own
 * namespace, one tab at a time (a Web Lock on the draft key), and the
 * offer the next open of the same tour makes.
 *
 * WHAT THE DRAFT HOLDS, AND WHEN IT CLEARS. Every
 * edit, until a file is opened that has it. A save that arrived - in place or
 * as a download - marks what its file carries with its id (`draft-saves.ts`),
 * an open of a file that names the save removes what is marked so, and only
 * "Delete it" clears besides. An open offers what its file does not carry,
 * and another file of the tour still finds all of it. Of a download the page
 * knows only that the browser took it (Firefox and Safari always say so).
 * What the file holds in another version
 * is offered as a change, also when that version was made elsewhere since:
 * the creator decides.
 *
 * THE KEY. The namespace is `editor:<file key>`
 * (`tour-file-key.ts`), never the phone's namespace for the same file. It
 * moves only with a save that arrived, to the key of the bytes
 * written (computed in the save path); the switch is synchronous, so every
 * later write goes to the new namespace, and the old one keeps what it holds
 * for the opened file opened again. The draft key is also the Web Lock's: only the
 * tab holding it writes, and any other tab says it keeps no backup.
 *
 * THE SETTINGS. The tour-level settings the editor changes
 * - "needs no GPS" and the tour's
 * details (name, description, cover, contact) - are ONE record (`settings`) beside the
 * objects', by the same rules: kept while a file of this visit does not carry
 * it, offered by a later open whose file does not carry it, carried along by
 * a key move, and thrown away by "Delete it"
 * (no edit is taken before the answer). While a save is on its way they are
 * measured against its file too: a setting turned back meanwhile differs from
 * that one. The value last set here is kept, and the keep is decided again when
 * a save was built and when it arrived. The offer NAMES the setting and its value, and the
 * creator decides. Not covered, named: Restore of an offered setting can
 * undo a colleague's newer change of it when the creator does not notice
 * the named value.
 *
 * Files brought in (a voice, a picture, a model). Each is written as
 * `asset:<id>` with the list of them (`assets`) BEFORE the record naming
 * it, so a reload never offers a record whose file is lost; a record that
 * names a file held nowhere is not offered (said: `unreadDraft`). Marked in
 * the list once a save wrote them, carried by a key move until then, gone
 * with the offer on "Delete it" unless brought in again since the open.
 *
 * @see editor-draft.ts.md
 */

import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { AUTHOR_DEFAULT_SIZE_M } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type {
  TourAsset,
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourBlockAssetIds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import {
  draftDeletionsNotYetHosted,
  draftObjectsNotYetHosted,
  hostedObjects,
  manifestAsRead,
  restoreOfferText,
} from "../authoring-draft.js";
import type { DraftObjectWrites } from "../draft-actions.js";
import {
  readDraft,
  readsAsAsset,
  removeDraftDeletion,
  removeDraftObject,
  writeDraftDeletion,
  writeDraftLiveRecord,
  writeDraftMeta,
  readSettingsText,
  SETTINGS_REJECTED,
} from "../draft-persistence.js";
import {
  dropSaved,
  isSavedIn,
  markDraftEntry,
  markedIn,
  type SaveMark,
} from "../draft-saves.js";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";
import type { EditorLock } from "./save-target.js";
import {
  type ShelfDetail,
  shelfDetailOf,
} from "./asset-shelf/asset-shelf-slice.js";
import { storyItemIds } from "../tour-document.js";
import { sameJson } from "../same-json.js";
import {
  SETTINGS_KEY,
  type TourSettingsRecord,
  offerableObject,
} from "../tour-document-draft.js";
import {
  addsStations,
  carriesSettings,
  changedDetails,
  changesSettings,
  frameChangeCount,
  joinedParts,
  movedIds,
  type SettingsChanges,
  settingsChangeCount,
  settingsChanges,
  settingsOf,
  settingsParts,
} from "../settings-record-offer.js";
import {
  coverChosen,
  offerDeleted,
  openSettings,
  type OpenedSettings,
  settingsText,
  withShown,
} from "../unoffered-settings.js";

/** The tour-level settings the editor changes: what the
 *  draft's settings record holds (`TourSettingsRecord`). */
export type EditorTourSettings = TourSettingsRecord;

/** Two records alike but for their mark (null is "no record"). */
function sameRecord(
  a: EditorTourSettings | null,
  b: EditorTourSettings | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (a.needsNoGps !== b.needsNoGps) return false;
  if ((a.details === undefined) !== (b.details === undefined)) return false;
  const stationsAlike = (
    [
      "stations",
      "createdStations",
      "frames",
      "order",
      "deletedStations",
      "handMadeStations",
      "characters",
    ] as const
  ).every((key) => sameJson(a[key], b[key]));
  return stationsAlike && changedDetails(a.details, b.details).length === 0;
}

/** The setting's name as the page shows it (`edit.html`). */
const NO_GPS_LABEL = '"This tour needs no GPS"';

/** How the offer names its settings part: the setting, the details, or
 *  both (`restoredLine`). */
const NO_GPS_WHAT = `this tour's "needs no GPS" setting`;
const DETAILS_WHAT = "this tour's details";
const BOTH_WHAT = "this tour's settings";
const STATIONS_WHAT = "this tour's station positions";
const FRAMES_WHAT = "this tour's stations";
const CHARACTERS_WHAT = "this tour's characters";

/**
 * The offer's words (`restoreOfferText`), and - when it holds settings -
 * which and to what (the details by
 * field): Restore then never puts a value back the creator did not see
 * named. Each changed detail counts as one change, as the session counts
 * it.
 */
function offerText(
  notes: number,
  deleted: number,
  settings: EditorTourSettings | undefined,
  manifest: TourManifest,
): string {
  const changes = namedChanges(settings, manifest);
  const counted = restoreOfferText(0, false, {
    changed: notes + (changes === null ? 0 : settingsChangeCount(changes)),
    deleted,
  });
  if (settings === undefined || changes === null) return counted;
  const noGps = `${NO_GPS_LABEL} turned ${settings.needsNoGps ? "on" : "off"}`;
  // The setting alone is named with its value; anything beside it is
  // named part by part.
  if (settingsParts(changes, noGps).length === 1 && changes.noGps) {
    return notes + deleted === 0
      ? `${counted} It is ${noGps}.`
      : `${counted} One of the changes is ${noGps}.`;
  }
  return `${counted} Changed: ${joinedParts(settingsParts(changes, noGps))}.`;
}

/** What an offered record changes that the offer names; null without a
 *  record, or for one holding only stations the page created (not a
 *  change of their own). */
function namedChanges(
  settings: EditorTourSettings | undefined,
  manifest: TourManifest,
): SettingsChanges | null {
  if (settings === undefined) return null;
  const changes = settingsChanges(settings, manifest);
  return settingsChangeCount(changes) === 0 ? null : changes;
}

/** `settingsWhat` of an offer that holds `settings`; undefined when it
 *  names nothing (only stations the page created). */
function settingsWhatOf(
  settings: EditorTourSettings,
  manifest: TourManifest,
): string | undefined {
  const changes = settingsChanges(settings, manifest);
  const frames = frameChangeCount(changes.frames) > 0;
  const kinds = [
    changes.noGps,
    changes.details.length > 0,
    changes.stations.length > 0 || frames,
    changes.characters > 0,
  ].filter(Boolean).length;
  if (kinds > 1) return BOTH_WHAT;
  if (changes.characters > 0) return CHARACTERS_WHAT;
  if (changes.details.length > 0) return DETAILS_WHAT;
  if (frames) return FRAMES_WHAT;
  if (changes.stations.length > 0) return STATIONS_WHAT;
  return changes.noGps ? NO_GPS_WHAT : undefined;
}

/**
 * Said once an offer was restored: what came back, or - when nothing did - why,
 * in the offer's own terms.
 */
export function restoredLine(
  count: number,
  offer: Pick<
    EditorDraftOffer,
    "objects" | "deleted" | "settings" | "settingsWhat"
  >,
): string {
  if (count > 0) {
    const back =
      count === 1
        ? "1 earlier change is"
        : `${String(count)} earlier changes are`;
    return `${back} back - not saved yet.`;
  }
  const what = offer.settings === undefined ? undefined : offer.settingsWhat;
  if (what === undefined) {
    return "Nothing was restored: the notes those changes were for are edited here already.";
  }
  if (offer.objects.length + offer.deleted.length === 0) {
    return `Nothing was restored: ${what} ${what === NO_GPS_WHAT ? "is" : "are"} changed here already.`;
  }
  const part =
    what === NO_GPS_WHAT
      ? "the setting"
      : what === DETAILS_WHAT
        ? "the details"
        : what === STATIONS_WHAT
          ? "the station positions"
          : what === FRAMES_WHAT
            ? "the stations"
            : what === CHARACTERS_WHAT
              ? "the characters"
              : "the settings";
  return `Nothing was restored: the notes and ${part} those changes were for are changed here already.`;
}

/** Every editor draft's namespace starts with this; the phone's never do
 *  (a link, or a file key, `tour-file-key.ts`). */
const EDITOR_DRAFT_PREFIX = "editor:";

/** A file brought in: its bytes under `asset:<id>`, the list of them
 *  under `assets`. */
const ASSET_PREFIX = "asset:";
const ASSETS_KEY = "assets";

/** A file the draft holds, with its bytes. After a smaller file replaced
 *  it (`swapAsset`), `original` is the record it replaced, with that
 *  record's bytes while this draft keeps them (a file brought in; an asset
 *  of the file on disk has its original there, so none). The two records
 *  may share a path (a smaller file of the same format, or the original
 *  handed back for an asset of the file on disk): the bytes tell them
 *  apart, never the path. */
interface DraftFile extends SaveMark {
  readonly asset: TourAsset;
  readonly blob: Blob;
  readonly original?: { readonly asset: TourAsset; readonly blob?: Blob };
  /** A plain file the creator set back from its smaller file ("use the
   *  original"): a reload puts it on the shelf as that choice left it,
   *  never queued to be made smaller again. */
  readonly originalChosen?: true;
  /** A smaller file's level of detail (a made model's, as the shelf
   *  handed it over): a reload offers the slider again. */
  readonly detail?: ShelfDetail;
}

/** Where `file`'s own bytes are kept: `asset:<id>` for a plain file,
 *  `asset:<id>.<ext>` for a smaller one, so the original's bytes stay
 *  readable under `asset:<id>` until a save that wrote the new file
 *  landed. */
function bytesKey(file: DraftFile): string {
  const { id, path } = file.asset;
  if (file.original === undefined) return `${ASSET_PREFIX}${id}`;
  return `${ASSET_PREFIX}${id}.${path.slice(path.lastIndexOf(".") + 1)}`;
}

/** Every key `file` uses: its own bytes, and its original's when kept. */
function keysOf(file: DraftFile): string[] {
  const own = bytesKey(file);
  return file.original?.blob === undefined
    ? [own]
    : [own, `${ASSET_PREFIX}${file.asset.id}`];
}

/** `file` as the `assets` list names it: a plain record, or one with the
 *  record it replaced and whether its bytes are kept. */
function listItem(file: DraftFile): unknown {
  const { savedIn } = file;
  const item = savedIn === undefined ? file.asset : { ...file.asset, savedIn };
  if (file.original === undefined) {
    return file.originalChosen === true
      ? { ...item, originalChosen: true }
      : item;
  }
  return {
    ...item,
    original: file.original.asset,
    originalKept: file.original.blob !== undefined,
    ...(file.detail === undefined ? {} : { detail: file.detail }),
  };
}

/** One entry of the `assets` list as read. */
interface ListedFile extends SaveMark {
  readonly asset: TourAsset;
  readonly original?: TourAsset;
  readonly originalKept: boolean;
  readonly originalChosen?: true;
  readonly detail?: ShelfDetail;
}

/** The `assets` list as written, each record one the format takes, and a
 *  replaced record of the same id; null when it does not read. A smaller
 *  file's level of detail that does not read is dropped (its slider is
 *  then not offered), the file kept. */
function assetListOf(text: string | undefined): ListedFile[] | null {
  if (text === undefined) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const listed: ListedFile[] = [];
  for (const item of data as unknown[]) {
    if (!readsAsAsset(item)) return null;
    const {
      original,
      originalKept,
      originalChosen,
      detail,
      savedIn,
      ...asset
    } = item as TourAsset & {
      readonly savedIn?: unknown;
      readonly original?: unknown;
      readonly originalKept?: unknown;
      readonly originalChosen?: unknown;
      readonly detail?: unknown;
    };
    const mark = typeof savedIn === "string" ? { savedIn } : {};
    if (original === undefined && originalKept === undefined) {
      if (originalChosen !== undefined && originalChosen !== true) return null;
      listed.push({
        asset,
        ...mark,
        originalKept: false,
        ...(originalChosen === true ? { originalChosen: true as const } : {}),
      });
      continue;
    }
    if (
      originalChosen !== undefined ||
      !readsAsAsset(original) ||
      original.id !== asset.id ||
      typeof originalKept !== "boolean"
    ) {
      return null;
    }
    const kept = shelfDetailOf(detail);
    listed.push({
      asset,
      ...mark,
      original,
      originalKept,
      ...(kept === undefined ? {} : { detail: kept }),
    });
  }
  return listed;
}

/** The editor's draft namespace (and Web Lock key) for a file key. */
export function editorDraftKey(fileKey: string): string {
  return `${EDITOR_DRAFT_PREFIX}${fileKey}`;
}

/** Why this page keeps no backup copy: no storage (or a write that did
 *  not land), or another tab holds this tour's draft. */
export type NoBackupReason = "storage" | "other-tab";

export interface EditorDraftDeps {
  /** Open a draft namespace (`draft-store-root.ts`); undefined without
   *  persistence. */
  readonly openStore: (key: string) => Promise<DraftFileStore | undefined>;
  /** Hold the draft key for this tab (`holdEditorDraftLock`). */
  readonly holdLock: (key: string) => Promise<EditorLock>;
  /** Said once per opened tour: this page keeps no backup copy. */
  readonly noBackup: (reason: NoBackupReason) => void;
  /** Part of the opened tour's draft did not read. */
  readonly unreadDraft?: () => void;
  /** Writes started (true) or all settled (false): the page's readiness
   *  mark. */
  readonly onWriting?: (writing: boolean) => void;
}

/** What an earlier visit left, offered back. */
export interface EditorDraftOffer {
  /** Edited or moved objects the opened file carries in another version. */
  readonly objects: readonly TourObject[];
  /** Deleted ids the opened file still carries. */
  readonly deleted: readonly string[];
  /** The tour's settings, when the opened file does not carry the draft's. */
  readonly settings?: EditorTourSettings;
  /** The ids among `objects` the opened file lacks: copies made here,
   *  which a restore puts back though the tour does not carry them. */
  readonly made?: readonly string[];
  /** The pictures of the offered photos the opened file lacks (a copy
   *  made here), by id: a restore holds them for the save. */
  readonly pictures?: ReadonlyMap<string, Blob>;
  /** The files brought in there, with their bytes: a restore
   *  lists them again before the records naming them. */
  readonly files?: readonly DraftFile[];
  /** How the offer's settings part is named in plain words ("this tour's
   *  details"), present with `settings` unless they name nothing - a
   *  record holding only stations the page created (`restoredLine`). */
  readonly settingsWhat?: string;
  /** The offer's words: changes and deletions named apart
   *  (`restoreOfferText`); a changed setting, and each changed detail, is
   *  a change. */
  readonly text: string;
}

interface EditorDraftOpened {
  /** Null when there is nothing to offer. */
  readonly offer: EditorDraftOffer | null;
  /** This tab backs the edits up (it holds the draft, storage answered). */
  readonly backedUp: boolean;
}

/** The settings record's write. */
interface DraftSettingsWrites {
  /** The tour's settings as they stand now: kept while the file does not
   *  carry them, the record removed once it does. */
  saveSettings(
    settings: EditorTourSettings,
    after?: Promise<unknown>,
  ): Promise<boolean>;
  /** Whether the last settings write of the open tour did not land. */
  settingsUnsaved(): boolean;
}

/** The writes and a save's two notes for one opened tour: once that tour closes
 *  or another opens, each is dropped, so a late write or save of the old tour
 *  never lands in the new tour's namespace or moves its key. */
export interface EditorTourDraft
  extends DraftObjectWrites, DraftSettingsWrites, DraftFileWrites {
  /** A save was built and is on its way: until it arrives the settings are
   *  measured against it too. */
  built(written: TourManifest): void;
  /** A save of `written` arrived, in place or as a download, whose bytes
   *  have `fileKey`: what it carries is marked, and the draft follows the key.
   *  `wrote`: the bytes it wrote for each asset (`EditorSave.wrote`); a smaller file
   *  is spent only by a write of its own bytes, a plain file also by its
   *  path when the write wrote none for it. */
  landed(
    written: TourManifest,
    fileKey: string,
    wrote?: ReadonlyMap<string, Blob>,
  ): void;
}

/** The files' write. */
interface DraftFileWrites {
  /** A file brought in, with its bytes: written with the list before the
   *  record naming it; whether it landed. */
  saveAsset(asset: TourAsset, blob: Blob): Promise<boolean>;
  /** Whether a file brought in is held here: false once its write did not
   *  land, so no record names it (`draftableObject`). */
  holdsFile(id: string): boolean;
  /** A smaller file for an asset held here or by the file on disk, under
   *  the same id (`asset`: its new record): its bytes under a key of their
   *  own, then the list, then the keys only the previous entry used, so a
   *  crash between any two writes leaves every listed record with the
   *  bytes of its own path. Back to the original's record with the
   *  original's own bytes (the same Blob), the original stands again as a
   *  plain file; any other bytes are kept as a smaller file, also at the
   *  original's path - for an asset of the file on disk the bytes handed
   *  back are kept, since a save still running may land other bytes over
   *  that file. `blob` undefined: what stands without a smaller file (the
   *  file on disk's bytes: nothing held). False when it did not land, or
   *  for an id held nowhere. `originalChosen`: the creator's "use the
   *  original" - a file brought in that stands as its plain original
   *  again remembers it (`DraftFile.originalChosen`). `detail`: a made
   *  model's level of detail, kept with a smaller file
   *  (`DraftFile.detail`). */
  swapAsset(
    asset: TourAsset,
    blob: Blob | undefined,
    originalChosen?: boolean,
    detail?: ShelfDetail,
  ): Promise<boolean>;
  /** Whether the draft keeps the bytes a smaller file replaced ("use the
   *  original"): until a save that wrote the smaller file landed. */
  holdsOriginal(id: string): boolean;
}

export interface EditorDraft
  extends DraftObjectWrites, DraftSettingsWrites, DraftFileWrites {
  /** The writes, and a save's notes, for the tour open NOW: the session is
   *  given the writes, the page's save path the notes. */
  writes(): EditorTourDraft;
  /** A tour opened: hold its draft, read it, and say what to offer. Awaited before the tour shows. `entryInFile`
   *  gives the size and CRC-32 of an entry (by its path in the tour's
   *  folder) the opened file holds: a file the file lists at its path is
   *  the file's own only when both agree with the draft's bytes (a save
   *  by download wrote it), since neither the path nor the size says which
   *  bytes are there. Without it a smaller file is always kept, and so is
   *  any file whose entry names no CRC-32. */
  open(
    fileKey: string,
    manifest: TourManifest,
    entryInFile?: (
      path: string,
    ) => { readonly size: number; readonly crc32?: number } | undefined,
  ): Promise<EditorDraftOpened>;
  /** The offer was restored (the session wrote what it applied). */
  restored(): void;
  /** "Delete it": the whole offer goes; false when the rejection did not
   *  land (the offer stands, whole). */
  discard(): Promise<boolean>;
  /** Whether this tab backs the open tour's edits up. */
  backsUp(): boolean;
  /** The tour closed: the hold goes, after the queued writes. */
  close(): void;
  /** After a `close()`: resolves once the browser has let the lock go.
   *  Never rejects. */
  letGo(): Promise<void>;
  /** Every queued write settled. */
  idle(): Promise<void>;
}

/** The draft with the save notes `writes()` binds to one open. */
type DraftApi = EditorDraft & Pick<EditorTourDraft, "built" | "landed">;

/** One namespace: its key, its store (after the lock), its rejections. */
interface Space {
  readonly key: string;
  readonly fileKey: string;
  store: Promise<DraftFileStore | undefined>;
  lock: EditorLock | null;
  /** Why `store` is undefined, once known. */
  refused: NoBackupReason | null;
  /** The ids the meta rejects ("Delete it"); a write of one claims it. */
  rejected: readonly string[];
  /** Every id the meta ON DISK rejects, until a meta write lands: the open
   *  prunes `rejected` to the ids that still have files, and a write of an
   *  id only the unpruned meta names is claimed too, or a pruning write
   *  that did not land would hide it (the phone's
   *  `rejectedOnDisk`). */
  rejectedOnDisk: ReadonlySet<string>;
  /** Every id with files here, but one no offer can name (`readSpace`):
   *  what a key move empties, and what "Delete it" takes. */
  readonly ids: Set<string>;
  /** Its writes not yet settled: the hold goes only after them. */
  readonly work: Set<Promise<unknown>>;
  /** Settles once what a key move carried here landed or failed to; null
   *  for a space no move made. */
  carried: Promise<unknown> | null;
  /** Where a key move took the draft from here; null: it is still here. */
  next: Space | null;
}

export function createEditorDraft(deps: EditorDraftDeps): EditorDraft {
  const chain = createKeyedChain();
  let space: Space | null = null;
  /** The newest file: the opened one, then each save that arrived. */
  let opened: TourManifest | null = null;
  /** Per id, this page's latest change since the newest file: the object,
   *  or null for a deletion. With what an earlier visit left that the opened
   *  file carries: a save marks it, and until then another file of
   *  the tour may need it. */
  const pending = new Map<string, TourObject | null>();
  /** Per pending deletion that has one, the write it needs (`saveDeletion`):
   *  refused, the deletion is on no disk, and a key move brings none. */
  const needed = new Map<string, Promise<boolean>>();
  /** The offer, until restored or deleted ("Just look" keeps it). */
  let offer: {
    readonly objects: readonly TourObject[];
    readonly deleted: readonly string[];
    readonly settings?: EditorTourSettings;
    readonly pictures?: ReadonlyMap<string, Blob>;
    readonly files?: readonly DraftFile[];
  } | null = null;
  /** The files this draft holds for the open tour, as last
   *  written: a key move carries them. */
  const files = new Map<string, DraftFile>();
  /** The files a save of this visit wrote, marked with it: on the disk for the
   *  files of the tour from before it. One held here again stands for it. */
  const filesSaved = new Map<string, DraftFile>();
  /** The same with their bytes, in whatever namespace: what `holdAgain` puts
   *  back for a later item. */
  const filesWritten = new Map<string, DraftFile>();
  /** Those among `files` that the opened file carries: not offered. */
  const filesCarried = new Set<string>();
  /** The ids of the files brought in since the open: live work, kept on
   *  "Delete it". */
  const filesHere = new Set<string>();
  /** The files brought in whose write did not land. */
  const filesNotKept = new Set<string>();
  /** The pictures of the pending objects the opened file lacks (a copied
   *  photo), as last written: a key move carries them with the record. */
  const pendingPictures = new Map<string, Blob>();
  /** The settings record this page keeps (THE SETTINGS), one an earlier
   *  visit left that the opened file carries included; or null. One that a save
   *  of this visit wrote is marked with it. */
  let settingsPending: (EditorTourSettings & SaveMark) | null = null;
  /** The settings as last set here since the open, or null. Kept
   *  whether or not its record is, so a save can decide the keep again. */
  let settingsWanted: EditorTourSettings | null = null;
  /** The stored settings as this open read them: what the opened file cannot
   *  show of them waits beside every write of the record. */
  let settingsRead: OpenedSettings = {};
  /** The file of a save on its way. */
  let built: TourManifest | null = null;
  /** A save of this visit arrived: `opened` is its file. */
  let savedHere = false;
  /** Whether the last settings write issued did not land (the latest
   *  issued decides: `settingsWrites` counts them). */
  let settingsUnsaved = false;
  let settingsWrites = 0;

  /** Whether `settings` must be kept: the newest file does not carry them, or
   *  one on its way does not (THE SETTINGS). */
  function keepSettings(settings: EditorTourSettings): boolean {
    const holds = (id: string): boolean =>
      files.has(id) || (pending.get(id) ?? null) !== null;
    return [opened, built].some(
      (file) => file !== null && !carriesSettings(settings, file, holds),
    );
  }

  /** `settings` as the record to keep: marked where the newest file has them
   *  from a save of this visit, since the file from before it may not (one that
   *  stands as it did keeps the mark it has); null
   *  where no save was needed for that, unless an earlier visit left some of
   *  them: another file of the tour may not have those. */
  function settingsToKeep(
    settings: EditorTourSettings,
  ): (EditorTourSettings & SaveMark) | null {
    if (keepSettings(settings)) return settings;
    if (!savedHere) return settingsRead.shown === undefined ? null : settings;
    const stands = sameRecord(settings, settingsPending);
    return markedIn(
      (stands && settingsPending) || settings,
      opened?.saves ?? [],
    );
  }

  /** The keep decided again for the value last set here, after a save
   *  changed what it is measured against; whether the
   *  record must now be written (`settingsPending`) or removed (null). */
  function redecideSettings(): boolean {
    if (settingsWanted === null) return false;
    const next = settingsToKeep(settingsWanted);
    if (
      sameRecord(next, settingsPending) &&
      next?.savedIn === settingsPending?.savedIn
    ) {
      return false;
    }
    settingsPending = next;
    return true;
  }
  let told = false;
  let generation = 0;
  /** When the last tour's hold let go: the next open waits for it (the
   *  same file again in the same tab is not "another tab"). */
  let letGo: Promise<void> = Promise.resolve();
  let writing = 0;
  let waiters: (() => void)[] = [];

  /** Said once per opened tour, and only about the space the page writes
   *  now: a late failure of a closed tour's write does not use up the new
   *  tour's line. */
  function say(s: Space, reason: NoBackupReason): void {
    if (s !== space || told) return;
    told = true;
    deps.noBackup(reason);
  }

  function track<T>(work: Promise<T>): Promise<T> {
    writing += 1;
    if (writing === 1) deps.onWriting?.(true);
    const settled = (): void => {
      writing -= 1;
      if (writing > 0) return;
      deps.onWriting?.(false);
      const done = waiters;
      waiters = [];
      for (const wake of done) wake();
    };
    work.then(settled, settled);
    return work;
  }

  function makeSpace(fileKey: string): Space {
    const key = editorDraftKey(fileKey);
    const made: Space = {
      key,
      fileKey,
      store: Promise.resolve(undefined),
      lock: null,
      refused: null,
      rejected: [],
      rejectedOnDisk: new Set(),
      ids: new Set(),
      work: new Set(),
      carried: null,
      next: null,
    };
    made.store = (async () => {
      const lock = await deps.holdLock(key).catch(() => null);
      if (lock === null || !lock.granted) {
        made.refused = lock === null ? "storage" : "other-tab";
        return undefined;
      }
      made.lock = lock;
      const store = await deps.openStore(key).catch(() => undefined);
      if (store === undefined) made.refused = "storage";
      return store;
    })();
    return made;
  }

  function metaChain(s: Space): string {
    return JSON.stringify([s.key, "meta"]);
  }
  function objectChain(s: Space, id: string): string {
    return JSON.stringify([s.key, "object", id]);
  }
  function settingsChain(s: Space): string {
    return JSON.stringify([s.key, "settings"]);
  }
  function filesChain(s: Space): string {
    return JSON.stringify([s.key, "files"]);
  }

  /** The files as the disk keeps them: `held` (default: `files`), and those a
   *  save wrote that are not held again. */
  function filesKept(
    held: readonly DraftFile[] = [...files.values()],
  ): readonly DraftFile[] {
    const again = new Set(held.map((f) => f.asset.id));
    return [
      ...held,
      ...[...filesSaved.values()].filter((f) => !again.has(f.asset.id)),
    ];
  }

  /** The list of `filesKept` as it stands now; null when it
   *  is empty. Taken
   *  when a write is queued, never when it runs: a later change's list
   *  may name bytes its own write has not put yet. */
  function listText(held?: readonly DraftFile[]): string | null {
    const kept = filesKept(held);
    return kept.length === 0 ? null : JSON.stringify(kept.map(listItem));
  }

  /** A list taken by `listText` written into `store`. */
  function writeList(
    store: DraftFileStore,
    list: string | null,
  ): Promise<boolean> {
    return list === null
      ? store.remove(ASSETS_KEY).then(() => true)
      : store.put(ASSETS_KEY, list);
  }

  /** `file`'s bytes (its original's first, when kept), then the list,
   *  into `s`; whether all landed. A write that did not land is said,
   *  once. */
  function fileIn(s: Space, file: DraftFile): Promise<boolean> {
    const list = listText();
    const original = file.original?.blob;
    return inSpace(
      s,
      chain.run(filesChain(s), async () => {
        const store = await s.store;
        if (store === undefined) return false;
        if (
          original !== undefined &&
          !(await store.put(`${ASSET_PREFIX}${file.asset.id}`, original))
        ) {
          return false;
        }
        if (!(await store.put(bytesKey(file), file.blob))) return false;
        return writeList(store, list);
      }),
    )
      .catch(() => false)
      .then((ok) => {
        if (!ok) say(s, s.refused ?? "storage");
        return ok;
      });
  }

  /** `fileIn`, and `filesNotKept` told whether it landed - for the open
   *  it was asked in: a close forgets what it knew. */
  function keepFile(s: Space, file: DraftFile): Promise<boolean> {
    const mine = generation;
    return fileIn(s, file).then((ok) => {
      if (mine !== generation) return ok;
      if (ok) filesNotKept.delete(file.asset.id);
      else filesNotKept.add(file.asset.id);
      return ok;
    });
  }

  /**
   * The files `object` names that a save of this visit wrote, kept as unsaved
   * once more in `s`. A saved file goes with its save, and somebody may take it
   * out of the tour on another device: an item made of it since would have no
   * file then. The next save that has the item marks them again (`landed`).
   */
  function holdAgain(
    s: Space,
    object: Parameters<typeof tourBlockAssetIds>[0],
  ): void {
    for (const id of tourBlockAssetIds(object)) {
      const file = filesWritten.get(id);
      const kept = filesSaved.get(id);
      const unsaved = kept !== undefined && kept.savedIn === undefined;
      if (file === undefined || files.has(id) || unsaved) continue;
      filesSaved.set(id, file);
      void keepFile(s, file);
    }
  }

  /** The offer's files: every one this draft holds and the opened file does
   *  not (a write keeps only what the tour names). */
  function filesOffered(): { files?: readonly DraftFile[] } {
    const offered = [...files.values()].filter(
      (f) => !filesCarried.has(f.asset.id),
    );
    return offered.length === 0 ? {} : { files: offered };
  }

  /** Every `asset:` entry the list does not name goes, and the list is
   *  written as the mirror holds it. */
  function tidyFiles(s: Space): void {
    const named = new Set(filesKept().flatMap(keysOf));
    const list = listText();
    void inSpace(
      s,
      chain.run(filesChain(s), async () => {
        const store = await s.store;
        if (store === undefined) return;
        for (const key of await store.keys()) {
          if (key.startsWith(ASSET_PREFIX) && !named.has(key)) {
            await store.remove(key);
          }
        }
        await writeList(store, list);
      }),
    ).catch(() => undefined);
  }

  /** `list` written into `s`, then `keys` removed: the list first, so a
   *  reload midway finds no file it lists missing. */
  function dropKeys(
    s: Space,
    list: string | null,
    keys: readonly string[],
  ): void {
    void inSpace(
      s,
      chain.run(filesChain(s), async () => {
        const store = await s.store;
        if (store === undefined) return;
        await writeList(store, list);
        for (const key of keys) await store.remove(key);
      }),
    ).catch(() => undefined);
  }

  /** `swapAsset`'s writes into `s`: `put` (the new bytes) first, then the
   *  list taken now, then the keys no longer used; whether all landed. */
  function swapIn(
    s: Space,
    put: { readonly key: string; readonly blob: Blob } | undefined,
    stale: readonly string[],
  ): Promise<boolean> {
    const list = listText();
    return inSpace(
      s,
      chain.run(filesChain(s), async () => {
        const store = await s.store;
        if (store === undefined) return false;
        if (put !== undefined && !(await store.put(put.key, put.blob))) {
          return false;
        }
        if (!(await writeList(store, list))) return false;
        for (const key of stale) await store.remove(key);
        return true;
      }),
    )
      .catch(() => false)
      .then((ok) => {
        if (!ok) say(s, s.refused ?? "storage");
        return ok;
      });
  }

  /** `s`'s settings record written (`text`) or removed (undefined), in its
   *  own queue; whether it landed. Not said: callers say what they ask. A
   *  record the meta rejects (`SETTINGS_REJECTED`) is CLAIMED first, as
   *  an object's id is (`inQueue`). */
  function settingsIn(
    s: Space,
    text: string | undefined,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    return inSpace(
      s,
      chain.run(settingsChain(s), async () => {
        await after;
        const store = await s.store;
        if (store === undefined) return false;
        if (text === undefined) {
          await store.remove(SETTINGS_KEY);
          return true;
        }
        let claimed = true;
        if (
          s.rejected.includes(SETTINGS_REJECTED) ||
          s.rejectedOnDisk.has(SETTINGS_REJECTED)
        ) {
          await store.remove(SETTINGS_KEY);
          s.rejected = s.rejected.filter((r) => r !== SETTINGS_REJECTED);
          claimed = await writeMeta(s);
        }
        const wrote = await store.put(SETTINGS_KEY, text);
        return claimed && wrote;
      }),
    ).catch(() => false);
  }

  /** The settings record removed while the meta still rejects it ("Delete
   *  it", or an earlier one whose removal did not run): housekeeping
   *  after the commit point, in the record's queue. */
  function sweepSettings(s: Space): Promise<void> {
    return inSpace(
      s,
      chain.run(settingsChain(s), async () => {
        // Rejected on disk too: an open's sweep may still wait here when
        // "Delete it" begins, whose rejection can yet fail.
        if (!s.rejected.includes(SETTINGS_REJECTED)) return;
        if (!s.rejectedOnDisk.has(SETTINGS_REJECTED)) return;
        const store = await s.store;
        if (store !== undefined) await store.remove(SETTINGS_KEY);
      }),
    ).catch(() => undefined);
  }

  /** The settings kept, as they are stored now. */
  function keptSettings(): string | undefined {
    return settingsText(settingsPending, settingsRead.waits, opened);
  }

  /** `settingsIn` for the settings kept, and a write that did not land said,
   *  once, and kept as `settingsUnsaved` while it is the latest issued for this
   *  open. */
  function writeSettingsIn(
    s: Space,
    text = keptSettings(),
    after?: Promise<unknown>,
  ): Promise<boolean> {
    settingsWrites += 1;
    const mine = settingsWrites;
    const open = generation;
    return settingsIn(s, text, after).then((ok) => {
      if (!ok) say(s, s.refused ?? "storage");
      if (mine === settingsWrites && open === generation) {
        settingsUnsaved = !ok;
      }
      return ok;
    });
  }

  /** The meta `readDraft` reads: the editor has no code to measure, so a
   *  default size, and no codes. Values captured now, written in order;
   *  counted among `s`'s writes, so a close lets the hold go only after it
   *  landed - "Delete it"'s commit point among them. */
  function writeMeta(s: Space): Promise<boolean> {
    const rejected = s.rejected;
    const meta = {
      tourUrl: s.fileKey,
      sizeM: AUTHOR_DEFAULT_SIZE_M,
      rejected,
    };
    return inSpace(
      s,
      chain.run(metaChain(s), async () => {
        const store = await s.store;
        const ok = store !== undefined && (await writeDraftMeta(store, meta));
        if (ok) s.rejectedOnDisk = new Set(rejected);
        return ok;
      }),
    ).catch(() => false);
  }

  /** `work` counted for `idle` and for `s`'s hold. */
  function inSpace<T>(s: Space, work: Promise<T>): Promise<T> {
    s.work.add(work);
    const done = (): void => {
      s.work.delete(work);
    };
    work.then(done, done);
    return track(work);
  }

  /** Every write of `s` settled, those queued meanwhile too. */
  async function drained(s: Space): Promise<void> {
    while (s.work.size > 0) await Promise.allSettled([...s.work]);
  }

  /**
   * Run `task` for object `id` in `s`'s queue. An id the meta rejects is
   * CLAIMED first - its files removed, the meta rewritten without it - so
   * the change is newer than the rejection and the next read sees it (the
   * phone's `creator-draft.ts` rule). `after`: a write of the same step in
   * another queue that comes first. Always one issued before this one, never
   * looked up when the task runs: so no two queues wait for each other.
   */
  function inQueue(
    s: Space,
    id: string,
    task: (store: DraftFileStore) => Promise<boolean>,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    s.ids.add(id);
    return inSpace(
      s,
      chain.run(objectChain(s, id), async () => {
        await after;
        const store = await s.store;
        if (store === undefined) return false;
        let claimed = true;
        if (s.rejected.includes(id) || s.rejectedOnDisk.has(id)) {
          await removeDraftObject(store, id);
          s.rejected = s.rejected.filter((r) => r !== id);
          claimed = await writeMeta(s);
        }
        return (await task(store)) && claimed;
      }),
    ).catch(() => false);
  }

  /** `inQueue`, and a write that did not land said, once. */
  function writeIn(
    s: Space,
    id: string,
    task: (store: DraftFileStore) => Promise<boolean>,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    return inQueue(s, id, task, after).then((ok) => {
      if (!ok) say(s, s.refused ?? "storage");
      return ok;
    });
  }

  /** A write the page asked for, in the open tour's namespace. True with
   *  no tour open: there is nothing to back up. */
  function write(
    id: string,
    task: (store: DraftFileStore) => Promise<boolean>,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    const s = space;
    return s === null ? Promise.resolve(true) : writeIn(s, id, task, after);
  }

  function removeIn(s: Space, id: string): void {
    void inQueue(s, id, (store) =>
      removeDraftObject(store, id).then(() => true),
    );
  }

  /**
   * `id`'s change written into `s` (a key move); whether it landed. NOT a
   * claim: an id "Delete it" rejected since the move is skipped, never brought
   * back. `needs`: as for `saveDeletion`.
   */
  function carry(
    s: Space,
    id: string,
    change: TourObject | null,
    picture?: Blob,
    after?: Promise<unknown>,
    needs?: Promise<boolean>,
  ): Promise<boolean> {
    s.ids.add(id);
    return inSpace(
      s,
      chain.run(objectChain(s, id), async () => {
        await after;
        if ((await needs) === false) return false;
        if (s.rejected.includes(id)) return true;
        const store = await s.store;
        if (store === undefined) return false;
        // A live record, as `saveObject` writes it: the new key's namespace
        // may hold an earlier session's tombstone for this id.
        return change === null
          ? writeDraftDeletion(store, id)
          : writeDraftLiveRecord(store, change, picture);
      }),
    )
      .catch(() => false)
      .then((ok) => {
        if (!ok) say(s, s.refused ?? "storage");
        return ok;
      });
  }

  function close(): void {
    generation += 1;
    const s = space;
    space = null;
    opened = null;
    offer = null;
    pending.clear();
    needed.clear();
    pendingPictures.clear();
    files.clear();
    filesSaved.clear();
    filesWritten.clear();
    savedHere = false;
    filesHere.clear();
    filesNotKept.clear();
    filesCarried.clear();
    settingsPending = null;
    settingsWanted = null;
    settingsRead = {};
    settingsUnsaved = false;
    built = null;
    if (s === null) return;
    // After its queued writes: until they land, another
    // tab taking the draft would read it half written. Chained on the last
    // hold's let-go, which a key move may still be running.
    letGo = letGo
      .then(() => s.store)
      .then(() => drained(s))
      .then(async () => {
        s.lock?.release();
        await s.lock?.released;
      });
  }

  /**
   * "Delete it" for `was`, the offer standing in `s`; whether it landed.
   * The offer stands until then: a write of the tour landing meanwhile keeps
   * its files (`landed`), and one into another file carries it along
   * (`moveTo`), so a deletion that fails has lost nothing. Carried along, it
   * is rejected where it went too, also when the tour closed meanwhile.
   */
  async function discardOffer(
    s: Space,
    was: NonNullable<typeof offer>,
  ): Promise<boolean> {
    const mine = generation;
    // None of these ids is this page's: no edit is taken before the answer,
    // and a Restore writes here only once all of it came through. All of the
    // draft but a record of a file held nowhere now (`readSpace`).
    const ids = [...s.ids];
    // The draft's settings record is rejected with them, unless some of it
    // waits: the offer did not name that.
    const settingsLeft = offerDeleted(settingsRead, opened);
    const left = settingsText(null, settingsLeft.waits, null);
    const settings =
      left !== undefined || (was.settings ?? settingsPending) === null
        ? []
        : [SETTINGS_REJECTED];
    // The draft's files go too, minus those brought in since. Listed now:
    // the tour may be closed by the time the rejection lands.
    const gone = [...files.values()].filter((f) => !filesHere.has(f.asset.id));
    const goneIds = new Set(gone.map((f) => f.asset.id));
    const keys = gone.flatMap(keysOf);
    const filesLeft = (): string | null =>
      listText([...files.values()].filter((f) => !goneIds.has(f.asset.id)));
    let list = filesLeft();
    const done: { readonly at: Space; readonly before: readonly string[] }[] =
      [];
    for (let at: Space | null = s; at !== null;) {
      // What a move carries must be there first: rejected before it is
      // written it would be skipped, and a rejection that then fails would
      // leave neither place holding it.
      if (at.carried !== null) await at.carried;
      const before: readonly string[] = at.rejected;
      done.push({ at, before });
      at.rejected = [...new Set([...before, ...ids, ...settings])];
      // THE COMMIT POINT: once the meta rejects them, the next read
      // refuses them whether or not the removals below ran.
      // A rejection that did not land throws nothing away: the meta is put
      // back, the offer still stands, and the page says so.
      if (!(await writeMeta(at))) {
        const back = await Promise.all(
          done.map((put) => {
            put.at.rejected = put.before;
            return writeMeta(put.at);
          }),
        );
        // Said when an earlier place keeps the rejection: the draft kept is
        // hidden there. The last place never took it.
        const lost = back.slice(0, -1).includes(false);
        if (lost && mine === generation && space !== null) {
          say(space, "storage");
        }
        return false;
      }
      at = at.next;
    }
    const spaces = done.map((d) => d.at);
    if (mine === generation) {
      offer = null;
      for (const id of ids) pending.delete(id);
      settingsPending = null;
      settingsRead = settingsLeft;
      list = filesLeft();
      for (const id of goneIds) files.delete(id);
    }
    for (const at of spaces) {
      if (keys.length > 0) dropKeys(at, list, keys);
      for (const id of ids) {
        // Counted among the namespace's writes, like the meta.
        void inSpace(
          at,
          chain.run(objectChain(at, id), async () => {
            // A change made since claimed the id: its files are the
            // change's now.
            if (!at.rejected.includes(id)) return;
            const store = await at.store;
            if (store !== undefined) await removeDraftObject(store, id);
          }),
        ).catch(() => undefined);
      }
    }
    await Promise.all(
      spaces.map((at) =>
        left === undefined ? sweepSettings(at) : settingsIn(at, left),
      ),
    );
    return true;
  }

  const none: EditorDraftOpened = {
    offer: null,
    backedUp: false,
  };

  /**
   * The draft follows `fileKey` (`landed`): synchronously, so
   * every write from here on goes to the new namespace; what is pending,
   * the settings kept and an offer not yet answered are carried. The old
   * namespace stays as it is: every file of its key is from before the save, so
   * it offers all of it.
   */
  function moveTo(s: Space, fileKey: string): void {
    const next = makeSpace(fileKey);
    s.next = next;
    space = next;
    // The files first: a record or a story frame naming a file that neither
    // the new namespace nor the saved file has yet would, for a tab closed
    // mid-move, be dropped by the reopen. Each record still queues now, in its
    // own chain, so a change made after the move lands after it. Only what
    // names such a file waits: the rest reaches the new key at once.
    const filesMoved = [...files.values()].map((file) => keepFile(next, file));
    const filesIn = Promise.all(filesMoved);
    const carried = [writeMeta(next), ...filesMoved];
    // The order of a step (`followDocument`), read over the saved file: the
    // items that leave a story of it, the settings, then the deletions, whose
    // items may stand in a story of the settings. One left out because the
    // write it needed was refused (`needed`) stays left out.
    const inStories = storyItemIds(opened ?? { stations: [] });
    const inSaved = new Set(opened?.assets.map((a) => a.id));
    const awaited = [...files.keys()].filter((id) => !inSaved.has(id));
    const left: Promise<unknown>[] = [];
    const bring = (
      id: string,
      change: TourObject | null,
      picture?: Blob,
      after?: Promise<unknown>,
      needs?: Promise<boolean>,
    ): void => {
      const landing = carry(next, id, change, picture, after, needs);
      carried.push(landing);
      if (inStories.has(id)) left.push(landing);
    };
    // An offer not yet answered (or put off with "Just look") moves too.
    // Nothing of the same ids is pending: no edit is taken while the offer
    // is undecided (`draft-edit-gate.ts`), and a Restore writes only once
    // all of it came through.
    const pictures = new Map([...pendingPictures, ...(offer?.pictures ?? [])]);
    for (const object of [...pending.values(), ...(offer?.objects ?? [])]) {
      if (object === null) continue;
      const names = tourBlockAssetIds(object).some((id) =>
        awaited.includes(id),
      );
      bring(
        object.id,
        object,
        pictures.get(object.id),
        names ? filesIn : undefined,
      );
    }
    // An offer's was made over nobody knows which file.
    const text =
      offer?.settings === undefined
        ? keptSettings()
        : settingsText(offer.settings, settingsRead.waits, null);
    let landing: Promise<boolean> | undefined;
    if (text !== undefined) {
      const names = awaited.some((id) => text.includes(JSON.stringify(id)));
      if (names) left.push(filesIn);
      landing = writeSettingsIn(next, text, Promise.all(left));
      carried.push(landing);
    }
    const gone = [...pending].flatMap(([id, to]) => (to === null ? [id] : []));
    for (const id of [...gone, ...(offer?.deleted ?? [])]) {
      bring(id, null, undefined, landing, needed.get(id));
    }
    next.carried = Promise.allSettled(carried);
    const before = letGo;
    const moved = next.carried
      // A "Delete it" that began before the move still writes here, or in
      // the place before this one and comes here after it.
      .then(() => before)
      .then(() => drained(s))
      .finally(() => {
        s.lock?.release();
      });
    void track(moved);
    // The next open waits for the old key's hold to go, as after
    // `close()`: the pre-save file reopened in this tab must not find
    // this tab's own hold and say "another tab".
    letGo = letGo
      .then(() => moved)
      .then(async () => {
        await s.lock?.released;
      });
  }

  /** Read the draft in `store` and decide its offer. Rejects when a file of
   *  it is there and cannot be read, before anything was written or
   *  removed. */
  const readSpace = async (
    s: Space,
    store: DraftFileStore,
    ...[, manifest, entryInFile]: Parameters<EditorDraft["open"]>
  ): Promise<EditorDraftOpened> => {
    const mine = generation;
    // What a save has that led to this file is in it, or was changed since.
    const saves = manifest.saves ?? [];
    await dropSaved(store, saves);
    if (mine !== generation) return none;
    // The settings record (THE SETTINGS), read whether or not a meta
    // landed: its namespace already names the tour. Offered while the
    // file does not carry it.
    const text = await readSettingsText(store);
    if (mine !== generation) return none;
    let lost = false;
    // The files brought in: one the file on disk lists is
    // its own now and is not offered; a list that does not read, or a file it
    // names that is missing, is told.
    const listed = assetListOf(await store.getText(ASSETS_KEY));
    if (mine !== generation) return none;
    if (listed === null) lost = true;
    const inFile = new Set(manifest.assets.map((a) => a.id));
    // Matched by id AND path: after a smaller file the id alone no
    // longer says which bytes the file on disk carries.
    const pathInFile = new Map(manifest.assets.map((a) => [a.id, a.path]));
    // Copied into memory now: the store hands out a snapshot of the
    // entry, which a landed save or a key move later removes while the
    // session still needs the bytes (a preview, an undo after a save).
    // A file brought in this visit is held the same way.
    const bytesAt = async (key: string): Promise<Blob | undefined> => {
      const stored = await store.getBlob(key);
      return stored === undefined
        ? undefined
        : new Blob([await stored.arrayBuffer()], { type: stored.type });
    };
    for (const {
      asset,
      original,
      originalKept,
      originalChosen,
      detail,
      savedIn,
    } of (listed ?? []).filter((file) => !isSavedIn(file, saves))) {
      const mark = savedIn === undefined ? {} : { savedIn };
      // A file the file on disk lists at its path is its own when the
      // entry there has its bytes (`entryInFile`: the same size and
      // CRC-32): the path alone does not say which bytes are there - a
      // save that started before "use the original" lands the smaller
      // file at the original's path - and the size alone does not either:
      // two smaller files of one original (made again after "use the
      // original"), or two WAVs of one length, share a size. Without
      // entries a plain file is its own by its path, and a smaller file
      // stays (it may share the path with other bytes).
      const ownAtPath = async (blob: Blob): Promise<boolean> => {
        if (pathInFile.get(asset.id) !== asset.path) return false;
        if (entryInFile === undefined) return original === undefined;
        const entry = entryInFile(asset.path);
        if (entry === undefined || entry.size !== blob.size) return false;
        const bytes = await blob.arrayBuffer().catch(() => undefined);
        return (
          bytes !== undefined && crc32(new Uint8Array(bytes)) === entry.crc32
        );
      };
      if (original === undefined) {
        const blob = await bytesAt(`${ASSET_PREFIX}${asset.id}`);
        if (mine !== generation) return none;
        const own = blob !== undefined && (await ownAtPath(blob));
        // The comparison waits too: `files` may be another tour's by now.
        if (mine !== generation) return none;
        if (own) filesCarried.add(asset.id);
        if (blob === undefined) {
          // Bytes gone while the file on disk holds an entry at the
          // record's path: the file carries it, so nothing of the draft's is
          // lost.
          const onDisk =
            pathInFile.get(asset.id) === asset.path &&
            entryInFile?.(asset.path) !== undefined;
          if (!onDisk) lost = true;
        } else {
          files.set(asset.id, {
            asset,
            blob,
            ...mark,
            ...(originalChosen === true ? { originalChosen } : {}),
          });
        }
        continue;
      }
      const blob = await bytesAt(
        bytesKey({ asset, blob: new Blob(), original: { asset: original } }),
      );
      if (mine !== generation) return none;
      // At its path with its bytes (a save by download wrote it there):
      // the file's own now, its original with it.
      if (blob !== undefined && (await ownAtPath(blob))) {
        filesCarried.add(asset.id);
      }
      const kept = originalKept
        ? await bytesAt(`${ASSET_PREFIX}${asset.id}`)
        : undefined;
      if (mine !== generation) return none;
      if (originalKept && kept === undefined) lost = true;
      const was =
        kept === undefined
          ? { asset: original }
          : { asset: original, blob: kept };
      if (blob !== undefined)
        files.set(asset.id, {
          asset,
          blob,
          original: was,
          ...mark,
          ...(detail === undefined ? {} : { detail }),
        });
      else {
        // The smaller bytes are gone: the original stands, when kept.
        lost = true;
        if (kept !== undefined) {
          files.set(asset.id, { asset: original, blob: kept });
        }
      }
    }
    /** Smaller files for assets the opened file carries: work of their
     *  own, offered though no record names them anew. */
    const swaps = [...files.keys()].filter(
      (id) => inFile.has(id) && !filesCarried.has(id),
    ).length;
    // Read against the opened file and the files held: a new station's
    // story may name a file brought in, which the next save writes.
    const withHeld: TourManifest = {
      ...manifest,
      assets: [
        ...manifest.assets.filter((a) => !files.has(a.id)),
        ...[...files.values()].map((f) => f.asset),
      ],
    };
    // Told, and the record stays: a station that no longer reads may read
    // again against a corrected file.
    settingsRead = openSettings(text, withHeld, true, () => {
      lost = true;
    });
    const storedSettings = settingsRead.shown;
    let settings: EditorTourSettings | undefined;
    /** The record offered beside `notes` offered notes, or none. Stations
     *  the page created alone are offered only for the notes that name
     *  them. */
    const offerSettings = (notes: number): void => {
      const file = settingsOf(manifest);
      settings =
        storedSettings !== undefined &&
        (changesSettings(storedSettings, file) ||
          (notes > 0 && addsStations(storedSettings, file)))
          ? storedSettings
          : undefined;
    };
    /** The offer decided. Nothing goes but bytes that no list names; what is
     *  not offered waits for a save, or for another file of the tour. */
    const settle = (): void => {
      if (settings === undefined) {
        settingsRead = openSettings(text, withHeld, false);
        settingsPending = settingsRead.shown ?? null;
      }
      // One that did not read may be there still.
      if (lost) deps.unreadDraft?.();
      else tidyFiles(s);
    };
    /** The offer's words, and how its settings part is named. Notes
     *  and deletions count by id, so one a moved station carries is named
     *  with that move instead; `swapped` are smaller files for assets the
     *  opened file carries, work of their own no record names. */
    const offerWords = (
      notes: readonly string[],
      gone: readonly string[],
      swapped: number,
    ): { text: string; settingsWhat?: string } => {
      const what =
        settings === undefined ? undefined : settingsWhatOf(settings, manifest);
      const moved = movedIds(settings, manifest);
      const own = (ids: readonly string[]) =>
        ids.filter((id) => !moved.has(id)).length;
      return {
        text: offerText(own(notes) + swapped, own(gone), settings, manifest),
        ...(what === undefined ? {} : { settingsWhat: what }),
      };
    };
    // A photo note's bytes are in the opened file, never in the draft:
    // its record is kept without them.
    const stored = await readDraft(store, { photoBytesRequired: false });
    if (mine !== generation) return none;
    if (stored !== undefined && stored.unread.length > 0) {
      throw new Error("a file of the draft could not be read");
    }
    if (stored === undefined) {
      // Said when it does not land, as the pruning write below is: the
      // shared reader reads nothing without a meta, so the namespace
      // would be unreadable while the page claimed a backup.
      // Tracked with its line, so `idle()` covers the saying.
      void track(
        writeMeta(s).then((ok) => {
          if (!ok) say(s, s.refused ?? "storage");
        }),
      );
      offerSettings(0);
      offer =
        settings === undefined && swaps === 0
          ? null
          : {
              objects: [],
              deleted: [],
              ...(settings === undefined ? {} : { settings }),
              ...filesOffered(),
            };
      settle();
      return {
        offer:
          offer === null ? null : { ...offer, ...offerWords([], [], swaps) },
        backedUp: true,
      };
    }
    for (const id of stored.storedIds) s.ids.add(id);
    // The pruned list, written back at once: a rejected id whose files
    // are gone must not stay in the meta. Until that write lands, a
    // later edit of such an id is claimed against the meta on disk
    // (`rejectedOnDisk`), and a write that did not land is said.
    s.rejected = stored.rejectedIds;
    s.rejectedOnDisk = new Set(stored.rejectedOnDisk);
    // A settings record an earlier "Delete it" rejected, still on disk.
    void sweepSettings(s);
    // Tracked with its line, so `idle()` covers the saying too.
    void track(
      writeMeta(s).then((ok) => {
        if (!ok) say(s, s.refused ?? "storage");
      }),
    );
    const hosted = hostedObjects(manifest);
    // A file object put into a station this page created (moved to a
    // new station where it stands) reads as hosted - a station the file
    // lacks is no move to the phone's writer - but the record holds that
    // station whole, so the move is offered with it.
    const created = new Set(
      (storedSettings?.createdStations ?? []).map((f) => f.id),
    );
    const hostedHome = new Map(hosted.objects.map((o) => [o.id, o.station]));
    const yetHosted = draftObjectsNotYetHosted(stored.draft, manifest);
    const notHosted = [
      ...yetHosted,
      ...stored.draft.objects.filter(
        (o) =>
          !yetHosted.includes(o) &&
          o.station !== undefined &&
          created.has(o.station) &&
          hostedHome.has(o.id) &&
          hostedHome.get(o.id) !== o.station,
      ),
    ];
    // A record of an id the file does not carry is a placement or copy
    // made here, or an item deleted from the file since. It is offered with
    // its picture. When its station is missing (a
    // tab closed or a write refused before the settings record landed),
    // restore seats it by the station rule as the phone does.
    const madeHere = notHosted.filter((o) => hosted.key(o.id) === undefined);
    const made = madeHere.filter(
      (o) =>
        o.kind !== "picture" || o.image !== o.id || stored.photos.has(o.id),
    );
    // A copy whose picture did not read is part of the draft that did
    // not read (told so), like a record that does not parse.
    if (made.length < madeHere.length || stored.unusable.length > 0) {
      lost = true;
    }
    const pictures = new Map(
      made.flatMap((o) => {
        const blob = stored.photos.get(o.id);
        return blob === undefined ? [] : [[o.id, blob] as const];
      }),
    );
    const offered = [
      ...notHosted.filter((o) => hosted.key(o.id) !== undefined),
      ...made,
    ];
    // A record naming a file neither the opened file nor this draft
    // holds is not offered as it is (told: part of the draft did not read).
    const heldFiles = new Set([...inFile, ...files.keys()]);
    const waiting = offered.flatMap((o) => {
      const kept = offerableObject(o, manifest, heldFiles);
      if (kept !== o) lost = true;
      // Another file of the tour may hold it: "Delete it" is not about it.
      if (kept === null) s.ids.delete(o.id);
      return kept === null ? [] : [kept];
    });
    const deleted = draftDeletionsNotYetHosted(stored.draft, manifest);
    const kept = new Set([...waiting.map((o) => o.id), ...deleted]);
    offerSettings(waiting.length);
    offer =
      kept.size === 0 && settings === undefined && swaps === 0
        ? null
        : {
            objects: waiting,
            deleted,
            ...(made.length === 0 ? {} : { made: made.map((o) => o.id) }),
            ...(settings === undefined ? {} : { settings }),
            ...(pictures.size === 0 ? {} : { pictures }),
            ...filesOffered(),
          };
    settle();
    // What an earlier "Delete it" rejected goes, whatever else stays.
    for (const id of stored.rejectedIds) removeIn(s, id);
    for (const o of stored.draft.objects) {
      if (!notHosted.includes(o)) pending.set(o.id, o);
    }
    for (const id of stored.draft.deleted) {
      if (!kept.has(id)) pending.set(id, null);
    }
    return {
      offer:
        offer === null
          ? null
          : {
              ...offer,
              ...offerWords(
                waiting.map((o) => o.id),
                deleted,
                swaps,
              ),
            },
      backedUp: true,
    };
  };

  // `built` and `landed` are reached only through `writes()`, bound to the
  // tour open when it was called.
  const api: DraftApi = {
    async open(fileKey, manifest, entryInFile) {
      close();
      const mine = generation;
      told = false;
      opened = manifest;
      await letGo;
      if (mine !== generation) return none;
      const s = makeSpace(fileKey);
      space = s;
      const store = await s.store;
      if (mine !== generation) return none;
      if (store === undefined) {
        say(s, s.refused ?? "storage");
        return none;
      }
      try {
        return await readSpace(s, store, fileKey, manifest, entryInFile);
      } catch {
        // A file of the draft is there and could not be read. This visit
        // leaves the draft alone, so it writes no backup either: the next
        // open of this file that reads offers it whole. LIMIT: the draft
        // stays under this file's key. After a save in place that changes
        // the key (one made from the file's bytes), the saved file does not
        // reach it any more; only a copy of the file as it was does.
        if (mine !== generation) return none;
        s.refused = "storage";
        s.store = Promise.resolve(undefined);
        files.clear();
        deps.unreadDraft?.();
        say(s, "storage");
        return none;
      }
    },

    writes() {
      const mine = generation;
      const live = (): boolean => mine === generation;
      return {
        saveObject: (object, blob, after) =>
          live() ? api.saveObject(object, blob, after) : Promise.resolve(true),
        saveDeletion: (id, after, needs) =>
          live() ? api.saveDeletion(id, after, needs) : Promise.resolve(true),
        forgetDeletion: (id, after) =>
          live() ? api.forgetDeletion(id, after) : Promise.resolve(true),
        forgetObject: (id, after) =>
          live() ? api.forgetObject(id, after) : Promise.resolve(),
        saveSettings: (settings, after) =>
          live() ? api.saveSettings(settings, after) : Promise.resolve(true),
        settingsUnsaved: () => live() && api.settingsUnsaved(),
        saveAsset: (asset, blob) =>
          live() ? api.saveAsset(asset, blob) : Promise.resolve(true),
        holdsFile: (id) => api.holdsFile(id),
        swapAsset: (asset, blob, originalChosen, detail) =>
          live()
            ? api.swapAsset(asset, blob, originalChosen, detail)
            : Promise.resolve(true),
        holdsOriginal: (id) => api.holdsOriginal(id),
        built: (written) => {
          if (live()) api.built(written);
        },
        landed: (written, fileKey, wrote) => {
          if (live()) api.landed(written, fileKey, wrote);
        },
      };
    },

    restored() {
      offer = null;
    },

    discard() {
      const s = space;
      const was = offer;
      if (s === null || was === null) return Promise.resolve(true);
      // One of the space's writes as a whole: its hold goes only after it.
      return inSpace(s, discardOffer(s, was));
    },

    built(written) {
      const s = space;
      if (s === null) return;
      // As a reader of the written file sees it.
      built = manifestAsRead(written);
      // A setting turned back while this save built is measured against
      // the build now.
      if (redecideSettings()) void writeSettingsIn(s);
    },

    landed(written, fileKey, wrote) {
      const s = space;
      if (s === null) return;
      const read = manifestAsRead(written);
      const hosted = hostedObjects(read);
      // What the file carries now is no longer pending; an edit made
      // while the save ran is.
      const spent = [...pending].flatMap(([id, change]) =>
        (change === null ? hosted.key(id) === undefined : hosted.holds(change))
          ? [id]
          : [],
      );
      for (const id of spent) pending.delete(id);
      opened = read;
      savedHere = true;
      const saves = read.saves ?? [];
      // A file the written tour lists AT ITS PATH, with the bytes the save
      // wrote for it, is the file's own now, its original with it. Listed
      // at another path, or with other bytes (a save already running when
      // a smaller file came wrote the original - perhaps at the same
      // path), the swap is still to be written. A plain file the save
      // wrote no bytes for is the file's own by its path - but not one of
      // a draft that still waits for its answer: this write knew nothing
      // of it, and the draft holds the only copy.
      const listedAt = new Map(read.assets.map((a) => [a.id, a.path]));
      const spentFiles = [...files.values()].filter((f) => {
        if (offer !== null && !filesHere.has(f.asset.id)) return false;
        if (listedAt.get(f.asset.id) !== f.asset.path) return false;
        const bytes = wrote?.get(f.asset.id);
        return bytes === undefined
          ? f.original === undefined
          : bytes === f.blob;
      });
      for (const file of spentFiles) {
        files.delete(file.asset.id);
        filesWritten.set(file.asset.id, file);
      }
      // The items made while the save ran, and the files they are made of.
      const later = [...pending.values()].flatMap((o) =>
        o === null || hosted.key(o.id) !== undefined ? [] : [o],
      );
      const usedLater = new Set(later.flatMap((o) => tourBlockAssetIds(o)));
      // The settings decided again against the newest file: marked
      // when it carries them, plain when it does not;
      // a key move below carries what is kept. A record an earlier visit left
      // is decided the same way.
      settingsWanted ??= settingsPending;
      const settingsChanged = redecideSettings();
      if (editorDraftKey(fileKey) === s.key) {
        for (const id of spent) {
          void inQueue(s, id, (store) =>
            markDraftEntry(store, id, saves).then(() => true),
          );
        }
        if (settingsChanged) void writeSettingsIn(s);
        const before = listText();
        for (const file of spentFiles) filesSaved.set(file.asset.id, file);
        // One that a later item is made of is not that save's alone.
        for (const [id, file] of filesSaved) {
          if (usedLater.has(id) || listedAt.get(id) !== file.asset.path)
            continue;
          filesSaved.set(id, markedIn(file, saves));
        }
        if (listText() !== before) dropKeys(s, listText(), []);
        return;
      }
      filesSaved.clear();
      // The key moves (a tour of notes alone, or the first save that wrote
      // the tour's own id).
      moveTo(s, fileKey);
      if (space !== null) {
        for (const object of later) holdAgain(space, object);
      }
    },

    backsUp() {
      return space !== null && space.refused === null && !told;
    },

    close,

    letGo: () => letGo.catch(() => undefined),

    idle() {
      if (writing === 0) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.push(resolve);
      });
    },

    saveObject(object, blob, after) {
      const id = object.id;
      pending.set(id, object);
      if (blob === undefined) pendingPictures.delete(id);
      else pendingPictures.set(id, blob);
      // Not waited for: the saved file has these files too.
      if (space !== null) holdAgain(space, object);
      // A live record takes its id's stale tombstone away (an offered
      // deletion edited meanwhile), once the record landed.
      return write(
        id,
        (store) => writeDraftLiveRecord(store, object, blob),
        after,
      );
    },
    saveDeletion(id, after, needs) {
      pending.set(id, null);
      if (needs === undefined) needed.delete(id);
      else needed.set(id, needs);
      return write(
        id,
        async (store) =>
          (await needs) !== false && (await writeDraftDeletion(store, id)),
        after,
      );
    },
    forgetDeletion(id, after) {
      if (pending.get(id) === null) pending.delete(id);
      return write(id, (store) => removeDraftDeletion(store, id), after);
    },
    saveAsset(asset, blob) {
      const file = { asset, blob };
      files.set(asset.id, file);
      filesHere.add(asset.id);
      const s = space;
      if (s === null) return Promise.resolve(true);
      return keepFile(s, file);
    },
    holdsFile: (id) => !filesNotKept.has(id),
    swapAsset(asset, blob, originalChosen, detail) {
      const id = asset.id;
      const prev = files.get(id);
      const onDisk = opened?.assets.find((a) => a.id === id);
      // What stands for the id when no smaller file does: the entry's own
      // original, the entry itself, or the file on disk's record.
      const original =
        prev?.original ??
        (prev !== undefined
          ? { asset: prev.asset, blob: prev.blob }
          : onDisk === undefined
            ? undefined
            : { asset: onDisk });
      if (original === undefined) return Promise.resolve(space === null);
      const back = original.blob;
      const next: DraftFile | undefined =
        blob === undefined
          ? back === undefined
            ? undefined
            : { asset: original.asset, blob: back }
          : blob === back && asset.path === original.asset.path
            ? {
                asset: original.asset,
                blob,
                ...(originalChosen === true
                  ? { originalChosen: true as const }
                  : {}),
              }
            : {
                asset,
                blob,
                original,
                ...(detail === undefined ? {} : { detail }),
              };
      const before = prev === undefined ? [] : keysOf(prev);
      if (next === undefined) files.delete(id);
      else files.set(id, next);
      filesHere.add(id);
      const s = space;
      if (s === null) return Promise.resolve(true);
      // What a save wrote stands again where nothing is held for the id.
      const saved = filesSaved.get(id);
      const after = [next, saved].flatMap((f) => (f ? keysOf(f) : []));
      const put =
        next !== undefined &&
        (next.original !== undefined || !before.includes(bytesKey(next)))
          ? { key: bytesKey(next), blob: next.blob }
          : undefined;
      return swapIn(
        s,
        put,
        before.filter((key) => !after.includes(key)),
      );
    },
    holdsOriginal: (id) => files.get(id)?.original?.blob !== undefined,
    saveSettings(own, after) {
      settingsRead = coverChosen(settingsRead, own);
      const settings = withShown(own, settingsRead);
      settingsWanted = settings;
      // An item in a story stands in this record alone, so its files are held
      // for it as `saveObject` holds a free item's.
      if (space !== null) {
        for (const story of (own.frames ?? []).flatMap(tourStories)) {
          for (const item of story.children) holdAgain(space, item);
        }
      }
      // Kept while a file of this visit differs (THE SETTINGS); else the record
      // goes.
      settingsPending = settingsToKeep(settings);
      const s = space;
      return s === null
        ? Promise.resolve(true)
        : writeSettingsIn(s, undefined, after);
    },
    settingsUnsaved: () => settingsUnsaved,
    forgetObject(id, after) {
      pending.delete(id);
      return write(
        id,
        (store) => removeDraftObject(store, id).then(() => true),
        after,
      ).then(() => undefined);
    },
  };
  return api;
}
