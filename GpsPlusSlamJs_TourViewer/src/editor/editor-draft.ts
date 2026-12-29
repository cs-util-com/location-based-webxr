/**
 * The desktop editor's draft: the edits since the opened file,
 * kept in this browser so a closed tab, a crash or a file that can no
 * longer be read does not lose them. The phone's records and rules
 * (`draft-persistence.ts`, `authoring-draft.ts`) under the editor's own
 * namespace, one tab at a time (a Web Lock on the draft key), and the
 * offer the next open of the same tour makes.
 *
 * WHAT THE DRAFT HOLDS, AND WHEN IT CLEARS. Every
 * edit since the OPENED FILE - not since the last save. Only an in-place
 * write that LANDED clears what it wrote (the file then carries it), or a
 * later open that finds the content in the file. A download clears
 * nothing: "the browser started the download" is all a page can know
 * (Firefox and Safari always say so), and whether the creator ever puts
 * the copy in place is never known. A build adds its versions to each
 * record's `written` list instead, so the copy put in place and reopened
 * still offers what came after it. For an item the built file lacks (deleted,
 * or moved into a story) it adds `WRITTEN_AWAY`: brought back later, the item
 * is not one that was deleted elsewhere.
 *
 * WHY TWO BASE LISTS, NOT ONE. A
 * record is offered back only when the file's version of its object is
 * one this browser SAW in a file it opened or WROTE in a save; a version in
 * neither was made elsewhere, and the record is not offered (the file
 * wins). One base per object loses work
 * in two ordinary walks: an in-place save and then an edit, and a save
 * built but never put in place. A deletion has no base: a restored
 * deletion deletes a newer edit made elsewhere (named, not covered).
 *
 * THE KEY. The namespace is `editor:<file key>`
 * (`tour-file-key.ts`), never the phone's namespace for the same file. It
 * moves only after an in-place write that landed, to the key of the bytes
 * written (computed in the save path); the switch is synchronous, so every
 * later write goes to the new namespace, and the old one is emptied behind
 * its own queued writes. The draft key is also the Web Lock's: only the
 * tab holding it writes, and any other tab says it keeps no backup.
 *
 * THE SETTINGS. The tour-level settings the editor changes
 * - "needs no GPS" and the tour's
 * details (name, description, cover, contact) - are ONE record (`settings`) beside the
 * objects', by the same rules: kept while the file on disk does not carry
 * it (or a build wrote the other value, the "built but never put in place"
 * walk), offered by a later open whose file does not carry it, spent by one
 * that does, carried along by a key move, and thrown away by "Delete it"
 * (no edit is taken before the answer). The value last set here is kept, and the
 * keep is decided again whenever a build or a landed write changes what
 * it is measured against (a setting turned
 * back while a save builds). No base, deliberately: a file that differs
 * from the record holds the other value, and this browser cannot tell
 * whether it saw or wrote that value or a colleague made it since - so
 * the offer NAMES the setting and its value, and the
 * creator decides. Not covered, named: Restore of an offered setting can
 * undo a colleague's newer change of it when the creator does not notice
 * the named value; a version base for one boolean was declined as heavier
 * than that risk.
 *
 * Files brought in (a voice, a picture, a model). Each is written as
 * `asset:<id>` with the list of them (`assets`) BEFORE the record naming
 * it, so a reload never offers a record whose file is lost; a record that
 * names a file held nowhere is not offered (said: `unreadDraft`). Kept
 * while the file on disk does not list them, carried by a key move, gone
 * with the offer on "Delete it" unless brought in again since the open.
 *
 * @see editor-draft.ts.md
 */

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
  draftLeftOut,
  draftObjectsNotYetHosted,
  hostedObjects,
  manifestAsRead,
  restoreOfferText,
  withBaseKey,
  WRITTEN_AWAY,
  type DraftBase,
} from "../authoring-draft.js";
import {
  type LeftOut,
  type LeftOutCount,
  leftOutCounts,
  leftOutLine,
  type LeftOutKind,
  NOTHING_LEFT_OUT,
  withoutLeftOut,
} from "../left-out.js";
import type { DraftObjectWrites } from "../draft-actions.js";
import {
  META_KEY,
  noteDraftBuilt,
  readDraft,
  readsAsAsset,
  removeDraftBase,
  removeDraftDeletion,
  removeDraftObject,
  writeDraftBase,
  writeDraftDeletion,
  writeDraftLiveRecord,
  writeDraftMeta,
  discardOlderFormatDraft,
  isOlderVersionDraft,
  readSettingsText,
  SETTINGS_REJECTED,
} from "../draft-persistence.js";
import { createKeyedChain } from "gps-plus-slam-app-framework/utils/keyed-chain";
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";
import { isTourContentKey } from "../tour-file-key.js";
import type { EditorLock } from "./save-target.js";
import {
  type ShelfDetail,
  shelfDetailOf,
} from "./asset-shelf/asset-shelf-slice.js";
import { storyItemIds } from "../tour-document.js";
import { sameJson } from "../same-json.js";
import {
  parseSettingsRecord,
  settingsRecordText,
  SETTINGS_KEY,
  type TourSettingsRecord,
  offerableObject,
} from "../tour-document-draft.js";
import {
  addsStations,
  differs,
  changedDetails,
  changesSettings,
  frameChangeCount,
  heldAgainst,
  joinedParts,
  movedIds,
  type SettingsChanges,
  settingsChangeCount,
  settingsChanges,
  settingsOf,
  settingsParts,
} from "../settings-record-offer.js";
import {
  type KeptSettings,
  settingsApart,
  settingsText,
} from "../settings-record-kept.js";

/** The tour-level settings the editor changes: what the
 *  draft's settings record holds (`TourSettingsRecord`). */
export type EditorTourSettings = TourSettingsRecord;

/** Two records alike (null is "no record"). */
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
interface DraftFile {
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
  if (file.original === undefined) {
    return file.originalChosen === true
      ? { ...file.asset, originalChosen: true }
      : file.asset;
  }
  return {
    ...file.asset,
    original: file.original.asset,
    originalKept: file.original.blob !== undefined,
    ...(file.detail === undefined ? {} : { detail: file.detail }),
  };
}

/** A file of the list that this open leaves as it is: its entry, and the keys
 *  of its bytes. */
interface FileAside {
  readonly item: unknown;
  readonly keys: readonly string[];
}

/** One entry of the `assets` list as read. */
interface ListedFile {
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
    const { original, originalKept, originalChosen, detail, ...asset } =
      item as TourAsset & {
        readonly original?: unknown;
        readonly originalKept?: unknown;
        readonly originalChosen?: unknown;
        readonly detail?: unknown;
      };
    if (original === undefined && originalKept === undefined) {
      if (originalChosen !== undefined && originalChosen !== true) return null;
      listed.push({
        asset,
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
  /** What the draft keeps without offering it over the open file, counted: at
   *  an open that keeps something, and when an item of it is changed here. */
  readonly leftOutCounted?: (counts: readonly LeftOutCount[]) => void;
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
  /** What the draft keeps without offering it, since the opened file lacks
   *  what it is about or has another version of it: one line for each kind,
   *  said at every open. */
  readonly leftOut: readonly string[];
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
 *  or another opens,
 *  each is dropped, so a late write or save of the old tour never lands in
 *  the new tour's namespace, its seen versions or its key. */
export interface EditorTourDraft
  extends DraftObjectWrites, DraftSettingsWrites, DraftFileWrites {
  /** A save was built: its versions are this browser's own work. */
  built(written: TourManifest): void;
  /** An in-place write of `written` landed, whose bytes have `fileKey`:
   *  what it carries clears, and the draft follows the key. `wrote`: the
   *  bytes it wrote for each asset (`EditorSave.wrote`); a smaller file
   *  is spent only by a write of its own bytes, a plain file also by its
   *  path when the write wrote none for it. */
  landed(
    written: TourManifest,
    fileKey: string,
    wrote?: ReadonlyMap<string, Blob>,
  ): void;
  /** A download landed whose bytes have `fileKey` (the first save of a tour
   *  without an id writes one): the draft follows the key, carrying
   *  everything - nothing is spent, and the old
   *  namespace keeps what it holds. A no-op for the key it has. */
  moved(fileKey: string): void;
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
  /** A tour opened: hold its draft, read it, clear what the file carries,
   *  and say what to offer. Awaited before the tour shows. `entryInFile`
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
  /** Delete what is kept of one kind without an offer (`leftOutLine`), and
   *  nothing else; whether that landed. */
  deleteKept(kind: LeftOutKind): Promise<boolean>;
  /** Whether this tab backs the open tour's edits up. */
  backsUp(): boolean;
  /** The tour closed: the hold goes, after the queued writes. */
  close(): void;
  /** After a `close()`: resolves once the browser has let the lock go.
   *  Never rejects. */
  letGo(): Promise<void>;
  /** Every queued write settled. */
  idle(): Promise<void>;
  /**
   * The file `fileKey` was refused as an older format: its draft has
   * nothing left to be restored into, so its namespace is emptied, the
   * meta first (a reload midway finds no draft), under the draft's lock -
   * a tab editing it keeps it. True when a draft was there (its meta);
   * false for none, a lock another tab holds, or no persistence. Never
   * rejects.
   */
  forget(fileKey: string): Promise<boolean>;
}

/** The draft with the save notes `writes()` binds to one open. */
type DraftApi = EditorDraft &
  Pick<EditorTourDraft, "built" | "landed" | "moved">;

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
  /** Every id with files here: what a key move empties. */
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
  /** The file as it is on disk now: the opened one, then each in-place
   *  write that landed - what an edit's `seen` version is read from. */
  let opened: TourManifest | null = null;
  /** Per id, this page's latest change since the opened file: the object,
   *  or null for a deletion. */
  const pending = new Map<string, TourObject | null>();
  /** Per pending deletion that has one, the write it needs (`saveDeletion`):
   *  refused, the deletion is on no disk, and a key move brings none. */
  const needed = new Map<string, Promise<boolean>>();
  /** The bases as written (a mirror, for a key move). */
  const bases = new Map<string, DraftBase>();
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
  /** The ids of the files brought in since the open: live work, kept on
   *  "Delete it". */
  const filesHere = new Set<string>();
  /** The files brought in whose write did not land. */
  const filesNotKept = new Set<string>();
  /** The pictures of the pending objects the opened file lacks (a copied
   *  photo), as last written: a key move carries them with the record. */
  const pendingPictures = new Map<string, Blob>();
  /** THE OLDER FILE: the items the draft keeps without offering them, by the
   *  reason (`draftLeftOut`); one changed here since leaves the list. */
  let leftOut: LeftOut = NOTHING_LEFT_OUT;
  /** The ids whose records are kept so, the ones nobody is told of too. */
  const kept = new Set<string>();
  /** The files that only what is kept needs, as the list has them. */
  const filesAside = new Map<string, FileAside>();
  /** The parts of the settings record kept so: every write carries them. */
  let keptSettings: KeptSettings | null = null;
  /** The settings record this page keeps (THE SETTINGS), or null. */
  let settingsPending: EditorTourSettings | null = null;
  /** The settings as last set here since the open, or null. Kept
   *  whether or not its record is, so a build or a landed write can decide
   *  the keep again. */
  let settingsWanted: EditorTourSettings | null = null;
  /** Whether the last settings write issued did not land (the latest
   *  issued decides: `settingsWrites` counts them). */
  let settingsUnsaved = false;
  let settingsWrites = 0;
  /** The manifests builds wrote since the open (their settings, and the
   *  images a recorded cover is measured against): a change back to the
   *  file's value still differs from a built copy that may be put in
   *  place, so its record is kept. */
  const built: TourManifest[] = [];

  /** Whether `settings` must be kept: the file on disk differs, or a
   *  build wrote other values (THE SETTINGS). */
  function keepSettings(settings: EditorTourSettings): boolean {
    return (
      opened === null ||
      differs(heldAgainst(settings, opened), settingsOf(opened)) ||
      built.some((b) => differs(heldAgainst(settings, b), settingsOf(b)))
    );
  }

  /** The keep decided again for the value last set here, after a build or
   *  a landed write changed what it is measured against; whether the
   *  record must now be written (`settingsPending`) or removed (null). */
  function redecideSettings(): boolean {
    if (settingsWanted === null) return false;
    const next = keepSettings(settingsWanted) ? settingsWanted : null;
    if (sameRecord(next, settingsPending)) return false;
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

  async function forget(fileKey: string): Promise<boolean> {
    // A content key may be another tour's on the same recording.
    if (isTourContentKey(fileKey)) return false;
    const key = editorDraftKey(fileKey);
    const lock = await deps.holdLock(key).catch(() => null);
    if (lock === null || !lock.granted) return false;
    try {
      const store = await deps.openStore(key);
      if (store === undefined) return false;
      const keys = await store.keys();
      if (keys.length === 0) return false;
      // Only a draft proved to be an older version's: the same tour's
      // current copy shares this key.
      if (!(await isOlderVersionDraft(store))) return false;
      await store.clear(META_KEY);
      return keys.includes(META_KEY);
    } catch {
      return false;
    } finally {
      lock.release();
    }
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
      // Inside the space's own promise: every write of it waits for this.
      else await discardOlderFormatDraft(store);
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

  /** The list of `held` (default: `files`) as it stands now; null when it
   *  is empty. Taken
   *  when a write is queued, never when it runs: a later change's list
   *  may name bytes its own write has not put yet. */
  function listText(
    held: readonly DraftFile[] = [...files.values()],
  ): string | null {
    const ids = new Set(held.map((f) => f.asset.id));
    const aside = [...filesAside].flatMap(([id, { item }]) =>
      ids.has(id) ? [] : [item],
    );
    return held.length + aside.length === 0
      ? null
      : JSON.stringify([...held.map(listItem), ...aside]);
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

  /** The offer's files: every one this draft holds (a write keeps only
   *  what the tour names). */
  function filesOffered(): { files?: readonly DraftFile[] } {
    return files.size === 0 ? {} : { files: [...files.values()] };
  }

  /** After an open: with nothing offered the files go; every `asset:`
   *  entry the list does not name goes, and the list is written as the
   *  mirror holds it. */
  function tidyFiles(s: Space): void {
    if (offer === null) files.clear();
    const named = new Set([
      ...[...files.values()].flatMap(keysOf),
      ...[...filesAside.values()].flatMap((f) => f.keys),
    ]);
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

  /** The files `ids` taken out of the mirror and out of `s` with every
   *  key they use. */
  function dropFiles(s: Space, ids: readonly string[]): void {
    if (ids.length === 0) return;
    const keys = ids.flatMap((id) => {
      const file = files.get(id);
      return file === undefined ? [`${ASSET_PREFIX}${id}`] : keysOf(file);
    });
    for (const id of ids) files.delete(id);
    dropKeys(s, listText(), keys);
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

  /** `s`'s settings record written (`value`) or removed (null), in its
   *  own queue; whether it landed. Not said: callers say what they ask. A
   *  record the meta rejects (`SETTINGS_REJECTED`) is CLAIMED first, as
   *  an object's id is (`inQueue`). */
  function settingsIn(
    s: Space,
    value: EditorTourSettings | null,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    const text = settingsText(
      value,
      keptSettings,
      opened,
      built.at(-1) ?? null,
    );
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

  /** `settingsIn`, and a write that did not land said, once, and kept
   *  as `settingsUnsaved` while it is the latest issued for this open. */
  function writeSettingsIn(
    s: Space,
    value: EditorTourSettings | null,
    after?: Promise<unknown>,
  ): Promise<boolean> {
    settingsWrites += 1;
    const mine = settingsWrites;
    const open = generation;
    return settingsIn(s, value, after).then((ok) => {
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

  /** The creator changed the kept item `id` here: its record is this visit's
   *  own work from now on. */
  function noLongerKept(id: string): void {
    if (!kept.delete(id)) return;
    leftOut = withoutLeftOut(leftOut, id);
    deps.leftOutCounted?.(leftOutCounts(leftOut));
  }

  /** The lines on what an open keeps, its counts told. */
  function leftOutLines(): string[] {
    const counts = leftOutCounts(leftOut);
    if (counts.length > 0) deps.leftOutCounted?.(counts);
    return counts.map(({ kind, count }) => leftOutLine(kind, count));
  }

  /**
   * Delete the kept items of one kind in `s`, and nothing else; whether that
   * landed. As "Delete it": the meta that names them is the commit point, and
   * one changed here meanwhile claims its id back.
   */
  async function deleteKept(s: Space, kind: LeftOutKind): Promise<boolean> {
    const mine = generation;
    const ids = leftOut[kind];
    const before = s.rejected;
    s.rejected = [...new Set([...before, ...ids])];
    if (!(await writeMeta(s))) {
      s.rejected = s.rejected.filter(
        (id) => before.includes(id) || !ids.includes(id),
      );
      return false;
    }
    if (mine === generation) {
      for (const id of ids) kept.delete(id);
      leftOut = { ...leftOut, [kind]: [] };
    }
    for (const id of ids) {
      void inSpace(
        s,
        chain.run(objectChain(s, id), async () => {
          if (!s.rejected.includes(id)) return;
          const store = await s.store;
          if (store !== undefined) await removeDraftObject(store, id);
        }),
      ).catch(() => undefined);
    }
    return true;
  }

  function removeIn(s: Space, id: string): void {
    void inQueue(s, id, (store) =>
      removeDraftObject(store, id).then(() => true),
    );
  }

  /**
   * `id`'s change written into `s` with its base (a key move); whether it
   * landed. NOT a claim: an id "Delete it" rejected since the move is
   * skipped, never brought back. `needs`: as for `saveDeletion`.
   */
  function carry(
    s: Space,
    id: string,
    change: TourObject | null,
    base: DraftBase | undefined,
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
        // A record whose base is lost: an older session's in the new key's
        // namespace would call it replaced. One that stays leaves that
        // namespace as it is, and the old one keeps the record.
        if (change !== null && base === undefined) {
          if (!(await removeDraftBase(store, id))) return false;
        }
        // A live record, as `saveObject` writes it: the new key's namespace
        // may hold an older session's tombstone for this id.
        const wrote =
          change === null
            ? await writeDraftDeletion(store, id)
            : await writeDraftLiveRecord(
                store,
                change,
                picture,
                undefined,
                base,
              );
        // A deletion is not read with a base; a record made of it later is.
        if (change === null && base !== undefined) {
          await writeDraftBase(store, id, base);
        }
        return wrote;
      }),
    )
      .catch(() => false)
      .then((ok) => {
        if (!ok) say(s, s.refused ?? "storage");
        return ok;
      });
  }

  /** The old namespace emptied behind its own queued writes, its meta
   *  last. Run only once everything it held landed in the new one. */
  async function empty(old: Space): Promise<void> {
    await Promise.all(
      [...old.ids].map((id) =>
        inSpace(
          old,
          chain.run(objectChain(old, id), async () => {
            const store = await old.store;
            if (store !== undefined) await removeDraftObject(store, id);
          }),
        ),
      ),
    );
    await settingsIn(old, null);
    await inSpace(
      old,
      chain.run(filesChain(old), async () => {
        const store = await old.store;
        if (store === undefined) return;
        for (const key of await store.keys()) {
          if (key === ASSETS_KEY || key.startsWith(ASSET_PREFIX)) {
            await store.remove(key);
          }
        }
      }),
    );
    await inSpace(
      old,
      chain.run(metaChain(old), async () => {
        const store = await old.store;
        if (store !== undefined) await store.remove(META_KEY);
      }),
    );
  }

  function seenKey(id: string): string | undefined {
    return hostedObjects(opened).key(id);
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
    filesHere.clear();
    filesNotKept.clear();
    bases.clear();
    settingsPending = null;
    settingsWanted = null;
    settingsUnsaved = false;
    leftOut = NOTHING_LEFT_OUT;
    kept.clear();
    filesAside.clear();
    keptSettings = null;
    built.length = 0;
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
    // and a Restore writes here only once all of it came through.
    const ids = [...was.objects.map((o) => o.id), ...was.deleted];
    // The offered settings record is rejected with them.
    // Not where a part of it was not offered: then it is written again with
    // that part alone, behind the commit.
    const rest = was.settings !== undefined && keptSettings !== null;
    const settings =
      was.settings === undefined || rest ? [] : [SETTINGS_REJECTED];
    // The offered files go too, minus those brought in since. Listed now:
    // the tour may be closed by the time the rejection lands.
    const gone = (was.files ?? []).filter(
      ({ asset: { id } }) => !filesHere.has(id) && !filesAside.has(id),
    );
    const goneIds = new Set(gone.map((f) => f.asset.id));
    const keys = gone.flatMap(keysOf);
    const left = (): string | null =>
      listText([...files.values()].filter((f) => !goneIds.has(f.asset.id)));
    let list = left();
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
      list = left();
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
    await Promise.all(spaces.map(sweepSettings));
    if (rest && mine === generation) {
      await Promise.all(spaces.map((at) => writeSettingsIn(at, null)));
    }
    return true;
  }

  const none: EditorDraftOpened = {
    offer: null,
    leftOut: [],
    backedUp: false,
  };

  /**
   * The draft follows `fileKey` (`landed`, `moved`): synchronously, so
   * every write from here on goes to the new namespace; what is pending,
   * the settings kept and an offer not yet answered are carried, and -
   * with `emptyOld` - the old namespace is emptied once everything landed
   * in the new one.
   */
  function moveTo(s: Space, fileKey: string, emptyOld: boolean): void {
    const next = makeSpace(fileKey);
    const keeps = kept.size + filesAside.size > 0 || keptSettings !== null;
    kept.clear();
    filesAside.clear();
    keptSettings = null;
    s.next = next;
    space = next;
    // The files first: a record or a story frame naming a file that neither
    // the new namespace nor the saved file has yet would, for a tab closed
    // mid-move, be dropped by the reopen. Each record still queues now, in its
    // own chain, so a change made after the move lands after it. Only what
    // names such a file waits: the rest reaches the new key at once.
    const filesCarried = [...files.values()].map((file) =>
      keepFile(next, file),
    );
    const filesIn = Promise.all(filesCarried);
    const carried = [writeMeta(next), ...filesCarried];
    // The order of a step (`followDocument`), read over the saved file: the
    // items that leave a story of it, the settings, then the deletions, whose
    // items may stand in a story of the settings. One left out because the
    // write it needed was refused (`needed`) stays left out.
    const saved = built.at(-1);
    const inStories = storyItemIds(saved ?? { stations: [] });
    const inSaved = new Set(saved?.assets.map((a) => a.id));
    const awaited = [...files.keys()].filter((id) => !inSaved.has(id));
    const left: Promise<unknown>[] = [];
    const bring = (
      id: string,
      change: TourObject | null,
      picture?: Blob,
      after?: Promise<unknown>,
      needs?: Promise<boolean>,
    ): void => {
      const base = bases.get(id);
      const landing = carry(next, id, change, base, picture, after, needs);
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
    const settings = settingsPending ?? offer?.settings;
    let landing: Promise<boolean> | undefined;
    if (settings !== undefined) {
      const text = settingsRecordText(settings);
      const names = awaited.some((id) => text.includes(JSON.stringify(id)));
      if (names) left.push(filesIn);
      landing = writeSettingsIn(next, settings, Promise.all(left));
      carried.push(landing);
    }
    const gone = [...pending].flatMap(([id, to]) => (to === null ? [id] : []));
    for (const id of [...gone, ...(offer?.deleted ?? [])]) {
      bring(id, null, undefined, landing, needed.get(id));
    }
    // The old namespace goes only once the new one holds everything:
    // a tab closed right after "Saved to" - nothing
    // asks, no change is pending - must not find both half written.
    // When anything did not land the old one stays (its key is the
    // overwritten file's, or the downloaded-from one's: reached only by
    // that file or a copy of it).
    const arrived = Promise.all(carried);
    next.carried = arrived.catch(() => undefined);
    const before = letGo;
    const moved = arrived
      .then(async (oks) => {
        // What was kept without an offer is not carried: it belongs to a file
        // that opens the old namespace still.
        if (emptyOld && !keeps && oks.every(Boolean)) await empty(s);
      })
      .catch(() => undefined)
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
    // The settings record (THE SETTINGS), read whether or not a meta
    // landed: its namespace already names the tour. Offered while the
    // file does not carry it; spent or unreadable, it goes.
    const settingsRead = await readSettingsText(store);
    if (mine !== generation) return none;
    let lost = false;
    // The files brought in: one the file on disk lists is
    // its own now and goes; a list that does not read, or a file it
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
    /** Every listed file as it lies on the disk, for what is kept. */
    const lying = new Map<string, FileAside>();
    for (const {
      asset,
      original,
      originalKept,
      originalChosen,
      detail,
    } of listed ?? []) {
      const plain = `${ASSET_PREFIX}${asset.id}`;
      lying.set(asset.id, {
        item: listItem({
          asset,
          blob: new Blob(),
          ...(original === undefined
            ? {}
            : {
                original: {
                  asset: original,
                  ...(originalKept ? { blob: new Blob() } : {}),
                },
              }),
          ...(originalChosen === true ? { originalChosen } : {}),
          ...(detail === undefined ? {} : { detail }),
        }),
        keys:
          original === undefined
            ? [plain]
            : [
                bytesKey({
                  asset,
                  blob: new Blob(),
                  original: { asset: original },
                }),
                ...(originalKept ? [plain] : []),
              ],
      });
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
        if (
          entryInFile === undefined &&
          pathInFile.get(asset.id) === asset.path
        ) {
          continue;
        }
        const blob = await bytesAt(`${ASSET_PREFIX}${asset.id}`);
        if (mine !== generation) return none;
        if (blob !== undefined && (await ownAtPath(blob))) continue;
        // The comparison waits too: `files` may be another tour's by now.
        if (mine !== generation) return none;
        if (blob === undefined) {
          // Bytes gone while the file on disk holds an entry at the
          // record's path: an open's tidy removed them as the file's own
          // before it rewrote the list, and a reload came between. The
          // file carries it, so nothing of the draft's is lost.
          const onDisk =
            pathInFile.get(asset.id) === asset.path &&
            entryInFile?.(asset.path) !== undefined;
          if (!onDisk) lost = true;
        } else {
          files.set(asset.id, {
            asset,
            blob,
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
      if (blob !== undefined && (await ownAtPath(blob))) continue;
      const keptBytes = originalKept
        ? await bytesAt(`${ASSET_PREFIX}${asset.id}`)
        : undefined;
      if (mine !== generation) return none;
      if (originalKept && keptBytes === undefined) lost = true;
      const was =
        keptBytes === undefined
          ? { asset: original }
          : { asset: original, blob: keptBytes };
      if (blob !== undefined)
        files.set(asset.id, {
          asset,
          blob,
          original: was,
          ...(detail === undefined ? {} : { detail }),
        });
      else {
        // The smaller bytes are gone: the original stands, when kept.
        lost = true;
        if (keptBytes !== undefined) {
          files.set(asset.id, { asset: original, blob: keptBytes });
        }
      }
    }
    /** Smaller files for assets the opened file carries: work of their
     *  own, offered though no record names them anew. */
    const swaps = [...files.values()].filter((f) =>
      inFile.has(f.asset.id),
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
    // A station that no longer reads may read again against another file:
    // told, and its record stays (`settingsApart`). A record that does not
    // read at all has no such way back: told, and it goes.
    const readSettings = parseSettingsRecord(settingsRead, withHeld, () => {
      lost = true;
    });
    /** Told once, for the settings and the files alike. */
    const sayUnread = (): void => {
      if (lost) deps.unreadDraft?.();
    };
    let storedSettings: EditorTourSettings | undefined;
    /** The record split into what may be offered and what is kept, and the
     *  files put aside that `records` or the kept part of it name. */
    const setAside = (records: readonly TourObject[]): void => {
      if (readSettings !== undefined) {
        const aside = settingsApart(
          settingsRead,
          readSettings,
          manifest,
          new Set(withHeld.assets.map((a) => a.id)),
          new Set(records.map((o) => o.station)),
        );
        keptSettings = aside.kept;
        leftOut = { ...leftOut, stations: aside.stations };
        storedSettings = heldAgainst(aside.offered, withHeld);
      }
      const names = new Set(records.flatMap((o) => tourBlockAssetIds(o)));
      const text = JSON.stringify(keptSettings);
      for (const [id, file] of lying) {
        // A smaller file made for one that this file lacks has no record that
        // names it.
        const swapped =
          !inFile.has(id) && files.get(id)?.original !== undefined;
        if (swapped || names.has(id) || text.includes(JSON.stringify(id))) {
          filesAside.set(id, file);
        }
      }
    };
    let settings: EditorTourSettings | undefined;
    /** The record offered beside `notes` offered notes, or none - then
     *  it goes. Stations the page created alone are kept only for the
     *  notes that name them. */
    const offerSettings = (notes: number): void => {
      const file = settingsOf(manifest);
      settings =
        storedSettings !== undefined &&
        (changesSettings(storedSettings, file) ||
          (notes > 0 && addsStations(storedSettings, file)))
          ? storedSettings
          : undefined;
      if (settingsRead !== undefined && settings === undefined) {
        void settingsIn(s, null);
      }
    };
    /** Nothing offered needs them: the files put aside leave the offer. */
    const dropAside = (notes: readonly TourObject[]): void => {
      const needs = new Set(notes.flatMap((o) => tourBlockAssetIds(o)));
      const text = JSON.stringify(settings ?? null);
      for (const id of filesAside.keys()) {
        if (!needs.has(id) && !text.includes(JSON.stringify(id))) {
          files.delete(id);
        }
      }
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
      setAside([]);
      offerSettings(0);
      dropAside([]);
      offer =
        settings === undefined && swaps === 0
          ? null
          : {
              objects: [],
              deleted: [],
              ...(settings === undefined ? {} : { settings }),
              ...filesOffered(),
            };
      tidyFiles(s);
      sayUnread();
      return {
        offer:
          offer === null ? null : { ...offer, ...offerWords([], [], swaps) },
        leftOut: leftOutLines(),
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
      (readSettings?.createdStations ?? []).map((f) => f.id),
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
    // made here, or an item this browser took out of the file itself (one
    // deleted elsewhere is not offered: `leftOut`). It is offered with its
    // picture. When its station is missing (a
    // tab closed or a write refused before the settings record landed),
    // restore seats it by the station rule as the phone does.
    const madeHere = notHosted.filter((o) => hosted.key(o.id) === undefined);
    const made = madeHere.filter(
      (o) =>
        o.kind !== "picture" || o.image !== o.id || stored.photos.has(o.id),
    );
    // A copy whose picture did not read is part of the draft that did
    // not read (told so): it goes like any other unreadable record. A picture
    // that a file had once is in that file still, and its record waits for it.
    const photoless = madeHere.filter((o) => !made.includes(o));
    const inAFile = photoless.filter((o) => stored.draft.bases?.has(o.id));
    if (photoless.length > inAFile.length) lost = true;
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
    // holds is not offered as it is, and waits for the file that has it.
    const heldFiles = new Set([...inFile, ...files.keys()]);
    const fileless = inAFile.map((o) => o.id);
    const waiting = offered.flatMap((o) => {
      const whole = offerableObject(o, manifest, heldFiles);
      if (whole === null) fileless.push(o.id);
      else if (whole !== o) lost = true;
      return whole ?? [];
    });
    const deleted = draftDeletionsNotYetHosted(stored.draft, manifest);
    const offers = new Set([...waiting.map((o) => o.id), ...deleted]);
    const out = draftLeftOut(stored.draft, manifest);
    for (const id of [...out.gone, ...out.changed, ...fileless, ...out.quiet]) {
      if (!offers.has(id)) kept.add(id);
    }
    setAside(stored.draft.objects.filter((o) => kept.has(o.id)));
    leftOut = {
      ...leftOut,
      gone: out.gone,
      changed: out.changed,
      fileless,
    };
    offerSettings(waiting.length);
    dropAside(waiting);
    // Everything else the read saw is in the file already or unreadable: it
    // goes (no commit point needed - each leftover is inert and goes again on
    // the next open).
    for (const id of stored.storedIds) {
      if (!offers.has(id) && !kept.has(id)) removeIn(s, id);
    }
    for (const id of offers) {
      const base = stored.draft.bases?.get(id);
      if (base !== undefined) bases.set(id, base);
    }
    offer =
      offers.size === 0 && settings === undefined && swaps === 0
        ? null
        : {
            objects: waiting,
            deleted,
            ...(made.length === 0 ? {} : { made: made.map((o) => o.id) }),
            ...(settings === undefined ? {} : { settings }),
            ...(pictures.size === 0 ? {} : { pictures }),
            ...filesOffered(),
          };
    tidyFiles(s);
    sayUnread();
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
      leftOut: leftOutLines(),
      backedUp: true,
    };
  };

  // `built`, `landed` and `moved` are reached only through `writes()`,
  // bound to the tour open when it was called.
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
        moved: (fileKey) => {
          if (live()) api.moved(fileKey);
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

    deleteKept(kind) {
      const s = space;
      return s === null
        ? Promise.resolve(false)
        : inSpace(s, deleteKept(s, kind));
    },

    built(written) {
      const s = space;
      if (s === null) return;
      // As a reader of the written file sees it.
      const read = manifestAsRead(written);
      built.push(read);
      const readObjects = hostedObjects(read);
      // A setting turned back while this save built is measured against
      // the build now.
      // Or it is as the build has it, which its record then says: a later
      // open of a file that has it too may drop it.
      const asBuilt =
        settingsPending !== null &&
        !differs(heldAgainst(settingsPending, read), settingsOf(read));
      if (redecideSettings() || asBuilt) {
        void writeSettingsIn(s, settingsPending);
      }
      for (const id of pending.keys()) {
        const key = readObjects.key(id) ?? WRITTEN_AWAY;
        bases.set(id, withBaseKey(bases.get(id), "written", key));
        // Said only when an older base stays: the built file would call an
        // edit made during the build replaced. No base is never superseded.
        void writeIn(s, id, (store) => noteDraftBuilt(store, id, key));
      }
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
      for (const id of spent) {
        pending.delete(id);
        bases.delete(id);
      }
      opened = read;
      // A file the written tour lists AT ITS PATH, with the bytes the save
      // wrote for it, is the file's own now, its original with it. Listed
      // at another path, or with other bytes (a save already running when
      // a smaller file came wrote the original - perhaps at the same
      // path), the swap is still to be written. A plain file the save
      // wrote no bytes for is the file's own by its path - but not one of
      // a draft that still waits for its answer: this write knew nothing
      // of it, and the draft holds the only copy.
      const waiting = new Set((offer?.files ?? []).map((f) => f.asset.id));
      const listedAt = new Map(read.assets.map((a) => [a.id, a.path]));
      const spentFiles = [...files.values()]
        .filter((f) => {
          if (waiting.has(f.asset.id) || filesAside.has(f.asset.id)) {
            return false;
          }
          if (listedAt.get(f.asset.id) !== f.asset.path) return false;
          const bytes = wrote?.get(f.asset.id);
          return bytes === undefined
            ? f.original === undefined
            : bytes === f.blob;
        })
        .map((f) => f.asset.id);
      // The settings decided again against the file on disk now: spent
      // when it carries them, kept when it does not;
      // a key move below carries what is kept.
      const settingsChanged = redecideSettings();
      if (editorDraftKey(fileKey) === s.key) {
        for (const id of spent) removeIn(s, id);
        if (settingsChanged) void writeSettingsIn(s, settingsPending);
        dropFiles(s, spentFiles);
        return;
      }
      for (const id of spentFiles) files.delete(id);
      // The key moves (a tour of notes alone, or the first save that wrote
      // the tour's own id); the overwritten file's namespace is emptied.
      moveTo(s, fileKey, true);
    },

    moved(fileKey) {
      const s = space;
      if (s === null || editorDraftKey(fileKey) === s.key) return;
      // Nothing is spent, and the old namespace keeps what it holds: a
      // download is not known to be the file anyone opens ("a delivered
      // download clears nothing", WHAT THE DRAFT HOLDS above), so the
      // original opened again still offers what it did; an open of a file
      // that carries an edit spends it there.
      moveTo(s, fileKey, false);
    },

    backsUp() {
      return space !== null && space.refused === null && !told;
    },

    close,

    forget,

    letGo: () => letGo.catch(() => undefined),

    idle() {
      if (writing === 0) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.push(resolve);
      });
    },

    saveObject(object, blob, after) {
      const id = object.id;
      noLongerKept(id);
      pending.set(id, object);
      if (blob === undefined) pendingPictures.delete(id);
      else pendingPictures.set(id, blob);
      const seen = seenKey(id);
      if (seen !== undefined) {
        bases.set(id, withBaseKey(bases.get(id), "seen", seen));
      }
      // A live record takes its id's stale tombstone away (an offered
      // deletion edited meanwhile), once the record landed.
      // With every version this browser knows: a record forgotten (an undo
      // back to what a running save writes) took its stored base with it, and
      // so did a note of a build that did not land. Without the versions this
      // browser wrote, a reload after that save lands does not offer it.
      const base = bases.get(id);
      return write(
        id,
        (store) => writeDraftLiveRecord(store, object, blob, seen, base),
        after,
      );
    },
    saveDeletion(id, after, needs) {
      noLongerKept(id);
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
      const after = next === undefined ? [] : keysOf(next);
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
    saveSettings(settings, after) {
      settingsWanted = settings;
      // Kept while the file on disk differs, or a build wrote other values
      // (THE SETTINGS); else the record goes.
      settingsPending = keepSettings(settings) ? settings : null;
      const s = space;
      return s === null
        ? Promise.resolve(true)
        : writeSettingsIn(s, settingsPending, after);
    },
    settingsUnsaved: () => settingsUnsaved,
    forgetObject(id, after) {
      if (kept.has(id)) return Promise.resolve();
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
