/**
 * The two pages that keep a draft, each driven through its own code by one
 * small adapter (`DraftPage`): the phone's creator page (`wireCreatorSetup`)
 * and the desktop editor (`createEditorSession` over `createEditorDraft`),
 * over the memory draft stores. Test-only: the tables of
 * `draft-shared-behaviour.test.ts` and the random saves of
 * `draft-while-saving.property.test.ts` run on it.
 */
import { setLevelTexts, setLevels, tourManifestIs } from "./open-tour.js";
import { Group, Matrix4, type Vector3 } from "three";
import { expect } from "vitest";
import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  serializeTourManifest,
  type TourAsset,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { manifestAsRead, objectContentKey } from "../authoring-draft.js";
import type { LeftOutKind } from "../left-out.js";
import { DRAFT_EDIT_MAKE_AGAIN } from "../draft-edit-gate.js";
import {
  createDraftOffer,
  type DraftOfferView,
} from "../editor/draft-offer.js";
import { wireCreatorSetup, type CreatorSetupDom } from "../creator-setup.js";
import type { UnplacedItem } from "../ar-add-host.js";
import { createEditorDraft } from "../editor/editor-draft.js";
import { newFileItem } from "../editor/new-file-item.js";
import { KIND_EDIT, type FileAddKind } from "../kinds/edit-kinds.js";
import { createEditorSession } from "../editor/editor-session.js";
import { NOT_BACKED_UP } from "../object-editing.js";
import type { ObjectListHandlers, ObjectListModel } from "../object-list.js";
import {
  openTourFile,
  tourFileKeyOfFile,
  type TourSession,
} from "../tour-session.js";
import {
  selectTourDraft,
  tourDraftActions,
  type TourDraftState,
} from "../tour-draft-slice.js";
import { createTourViewerSession } from "../tour-viewer-session.js";
import {
  documentObjects,
  effectiveDetails,
  manifestToWrite,
  selectTourDocument,
  type TourDocumentState,
} from "../tour-document.js";
import { finishRunning } from "../finish-status.js";
import { editorStore } from "./editor-store.js";
import { freeLocks, type MemoryDraftStores } from "./memory-draft-stores.js";
import { pngBlob } from "./png-blob.js";
import { settle } from "./settle.js";
import { tourOf } from "./tour-of.js";

// --- the tour both pages open ----------------------------------------------

export function pin(id: string, caption = `pin ${id}`, lat = 48.52): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption,
    createdAtIso: "2026-11-21T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, headingDeg: 0 },
  };
}

/** Two pins, each in a station of its own (`st-a`, `st-b`). */
const OPENED = [pin("a"), pin("b", "pin b", 48.5202)];

/** A picture the opened tour lists, which a character may show. */
export const CAST: TourAsset = {
  id: "cast1",
  path: "content/cast1.png",
  kind: "image",
  width: 4,
  height: 2,
};

/** A large model, for the tours of the key move table. */
export const STATUE: TourAsset = {
  id: "statue",
  path: "content/statue.glb",
  kind: "model",
};

/** The tour both pages open: `OPENED`, its file listing `CAST`. */
export function openedTour(): TourManifest {
  const manifest = tourOf(OPENED);
  return { ...manifest, assets: [...manifest.assets, CAST] };
}

/** About 33 m north of pin a: beyond every station's radius. */
export const NORTH = 48.5205;

/** A new pin's spot `at`: 100 m apart, north of everything else. */
const SPOT_NORTH_M = (at: number): number => 100 * (at + 1);
/** The same spot's latitude (one degree of latitude is about 111 km). */
const spotLat = (at: number): number => NORTH + SPOT_NORTH_M(at) / 111_000;

/** Where a station is moved to (a code's re-measure on the phone, a drag
 *  on the desktop). */
export const MOVED: QrGeoPose = {
  lat: NORTH,
  lon: 9.0503,
  alt: 340,
  rotation: [0, 0, 0, 1],
};

/** What the entry of `asset` holds in a file `tourFile` makes. */
export const fileText = (asset: TourAsset): string => `file-${asset.id}`;

export async function tourFile(tour = openedTour()): Promise<File> {
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(tour) },
    // `CAST` has no bytes: no test of it reads any.
    ...tour.assets
      .filter((asset) => asset.id !== CAST.id)
      .map((asset) => ({ path: asset.path, data: fileText(asset) })),
  ]);
  return new File([zip], "tour.zip", { type: "application/zip" });
}

/** A level file's text for a code standing at `geo` (the phone's settle
 *  writes one with a station it moved). */
function levelAt(geo: QrGeoPose): string {
  return JSON.stringify({
    version: 1,
    qr: {
      text: "https://example.invalid/?qr=station",
      physicalSizeM: 0.16,
      geo,
    },
  });
}

/** Until the draft writes of `browser` and the page's store have stopped
 *  changing. */
export function flush(
  browser: MemoryDraftStores,
  page?: { getState(): unknown },
): Promise<void> {
  return settle(() => [browser.ops, page?.getState()]);
}

// --- what a page shows ------------------------------------------------------

/** The document a page holds: every object's content, every station's pose
 *  and every item in a story (`toldItems`), order-free. Two pages holding the
 *  same tour compare equal. */
export interface DocumentShape {
  readonly objects: readonly string[];
  readonly stations: readonly string[];
  readonly told: readonly string[];
}

/** Every item in a story of a tour: its id, its station and its text. */
function toldItems(tour: TourManifest | null): string[] {
  return (tour?.stations ?? []).flatMap((station) =>
    tourStories(station).flatMap((story) =>
      story.children.map((item) =>
        JSON.stringify({
          id: item.id,
          told: station.id,
          text: "caption" in item ? item.caption : null,
        }),
      ),
    ),
  );
}

function shapeOf(store: ReturnType<typeof editorStore>): DocumentShape {
  const state = selectTourDocument(store.getState());
  return {
    objects: documentObjects(state)
      .map((o) => objectContentKey(o.object))
      .sort(),
    stations: (manifestToWrite(state)?.stations ?? [])
      .map((s) => JSON.stringify({ id: s.id, geo: s.geo }))
      .sort(),
    told: toldItems(manifestToWrite(state)).sort(),
  };
}

/** What the document holds beyond its objects' content and its stations'
 *  poses: the tour's details, the stations' order and titles, and the
 *  declared characters. */
function extrasOf(store: ReturnType<typeof editorStore>): string {
  const state = selectTourDocument(store.getState());
  const written = manifestToWrite(state);
  return JSON.stringify({
    details: effectiveDetails(state),
    stations: (written?.stations ?? []).map((s) => [s.id, s.title ?? null]),
    characters: written?.characters ?? [],
  });
}

/** The kind of the item `id`, free or in a story. */
function documentKind(
  store: ReturnType<typeof editorStore>,
  id: string,
): string | undefined {
  const tour = manifestToWrite(selectTourDocument(store.getState()));
  return (tour?.stations ?? [])
    .flatMap((s) => [
      ...s.children,
      ...tourStories(s).flatMap((story) => story.children),
    ])
    .find((item) => item.id === id)?.kind;
}

/** One page over one browser's draft, driven through its own code path. */
export interface DraftPage {
  /** What becomes of an edit made while the draft is undecided: it waits
   *  for the answer (the phone), or it is refused and has to be made again
   *  after it (the desktop). Neither changes the document before. */
  readonly undecidedEdits: "wait" | "refused";
  edit(id: string, text: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** The document's last step taken back, as this page's creator takes
   *  it back: the editor's undo; on the phone the delete's Undo beside its
   *  note, or a settle's Undo. False: no creator of this page can take
   *  that step back (an edit or a placement on the phone), nothing done. */
  undo(): Promise<boolean>;
  /** A new pin at spot `at` (0, 1 or 2), each spot beyond every other
   *  station's radius (the phone: its AR placement's Save); its id. */
  place(at: number): Promise<string>;
  /** A new item of `kind`, as this page's creator adds it from its list (the
   *  phone: at the ring; the desktop: at a station's free spot), its file
   *  brought in first; its id. */
  add(kind: AddedKind): Promise<string>;
  /** A file for an item of `kind` brought in, which nothing uses yet; no two
   *  calls bring the same one. */
  bring(kind: FileAddKind): Promise<TourAsset>;
  /** A new photo `id` with its picture (the phone: a captured photo; the
   *  desktop: a picture file brought in, then placed). */
  placePhoto(id: string): Promise<void>;
  /** A station moved with its items (the phone: as its settle moves it
   *  after a code's re-measure; the desktop: a drag). */
  moveStation(stationId: string, geo: QrGeoPose): Promise<void>;
  /** A change of the document made through the page's store: work this
   *  page's own controls may not reach (the phone renames no station,
   *  reorders none and declares no character), which its draft keeps all
   *  the same. */
  act(action: UnknownAction): Promise<void>;
  /** The offer's words; "" while nothing is offered. While a draft is
   *  undecided, an edit brings the offer back as the question that comes
   *  first. */
  offer(): string;
  /** The offer's three answers (the third is "Not now" on the phone, "Just
   *  look" on the desktop). "Delete it" then lets a waiting edit through;
   *  Restore and "Not now" drop it, and say so. */
  restore(): Promise<void>;
  decline(): Promise<void>;
  discard(): Promise<void>;
  /** The kept changes of one kind deleted, as their own button does. */
  deleteKept(kind: LeftOutKind): Promise<boolean>;
  /** The page's last line to the creator (the phone's note, the
   *  desktop's last toast). */
  said(): string;
  /** The document the page holds now. */
  shape(): DocumentShape;
  /** The document's details, station order and titles, and characters. */
  extras(): string;
  /** The tour as the page's next save writes it. */
  written(): TourManifest | null;
  /** Whether the draft is undecided (offered, or put off with "Not
   *  now"): an edit is then not made before the answer. */
  undecided(): boolean;
  /** The draft question in the page's store (`tour-draft-slice.ts`). */
  question(): TourDraftState;
  /** The page said something it should keep did not land: that this
   *  device keeps no backup copy, or that a "Delete it" did not delete. */
  saidNotKept(): boolean;
  /** The files of this page's draft namespace. */
  space(): Map<string, Blob | string>;
  /** The key of a picture's bytes for photo `id`, as this page's draft
   *  names it (the phone keeps them by object id, the desktop by asset). */
  pictureKey(id: string): string;
  /** The tour document as the page's store holds it. */
  state(): TourDocumentState;
  /** The open tour's file, as every save of this page reads it. */
  readonly session: TourSession;
  /** The tab closes: the page lets go of its draft. */
  close(): void;
}

/** What a creator adds from the list: a short text's views, and the kinds. */
export const ADDED_KINDS = [
  "sign",
  "edgeHint",
  "ground",
  "longText",
  "picture",
  "video",
  "audio",
  "model",
] as const;
export type AddedKind = (typeof ADDED_KINDS)[number];

/** Those made from a file. */
export const FILE_KINDS = [
  "picture",
  "video",
  "audio",
  "model",
] as const satisfies readonly (AddedKind & FileAddKind)[];

const isFileKind = (kind: AddedKind): kind is (typeof FILE_KINDS)[number] =>
  (FILE_KINDS as readonly string[]).includes(kind);

/** A file for an item of `kind`, the `n`th of its page: no two are alike. */
function sampleFile(
  kind: FileAddKind,
  n: number,
): { readonly name: string; readonly blob: Blob } {
  const name = `${kind} ${String(n)}`;
  if (kind === "picture") return { name: `${name}.png`, blob: pngBlob(8, n) };
  if (kind === "video") return { name: `${name}.mp4`, blob: new Blob([name]) };
  if (kind === "audio") return { name: `${name}.mp3`, blob: new Blob([name]) };
  // The smallest 3D model a tour takes: its header and one JSON chunk.
  const json = JSON.stringify({ asset: { version: "2.0", generator: name } });
  const text = new TextEncoder().encode(
    json.padEnd(Math.ceil(json.length / 4) * 4),
  );
  const words = [0x46546c67, 2, 20 + text.length, text.length, 0x4e4f534a];
  return {
    name: `${name}.glb`,
    blob: new Blob([Uint32Array.from(words), text]),
  };
}

/** An item of the station `station`, made from the tour's file `asset`. */
export function itemFromFile(
  kind: FileAddKind,
  asset: TourAsset,
  id: string,
  station: TourStation,
  poster?: TourAsset,
): TourObject {
  return newFileItem(
    { station, id, nowIso: "2026-11-21T00:00:00.000Z", groundAt: () => null },
    { kind, asset, fileName: `${id}.file`, ...(poster ? { poster } : {}) },
  );
}

/** A new item of `kind` without its place. */
export function unplacedItem(
  kind: AddedKind,
  id: string,
  asset: TourAsset | null,
  poster?: TourAsset,
): UnplacedItem {
  const shared = { id, createdAtIso: "2026-11-21T00:00:00.000Z" };
  if (isFileKind(kind)) {
    if (asset === null) throw new Error(`a ${kind} needs its file`);
    const {
      geo: _geo,
      station: _station,
      ...item
    } = itemFromFile(kind, asset, id, openedTour().stations[0]!, poster);
    return item;
  }
  return kind === "longText"
    ? { ...shared, kind, view: "reading", title: "A text", body: "Its words." }
    : { ...shared, kind: "shortText", view: kind, caption: `a ${kind}` };
}

/** A Restore said that it dropped the edit that waited; on a page where none
 *  waits there is nothing to say. */
export function saysDropped(page: DraftPage): void {
  expect(page.said().includes(DRAFT_EDIT_MAKE_AGAIN)).toBe(
    page.undecidedEdits === "wait",
  );
}

/** The ids of the objects a document holds. */
function idsOf(shape: DocumentShape): string[] {
  return shape.objects.map((o) => (JSON.parse(o) as { id: string }).id);
}

type PageName = "phone" | "desktop";

/** A new load of the tour over `browser`'s drafts, the offer unanswered. */
export type OpenPage = (
  browser: MemoryDraftStores,
  options?: OpenOptions,
) => Promise<DraftPage>;

interface OpenOptions {
  /** The desktop lets the open's unawaited writes (its meta) land before
   *  it offers the draft: nothing orders them after the offer, and this is
   *  the order in which a refused one is reported while the draft is read.
   *  Off, the page takes production's order (`edit-main.ts`): the offer
   *  first. The phone awaits its open as a whole either way. */
  readonly openWritesLand?: boolean;
  /** The file to open, and the tour in it, instead of the opened tour. */
  readonly saved?: SavedFile;
}

/** A file a page saved, as the next open reads it. */
export interface SavedFile {
  readonly file: File;
  readonly tour: TourManifest;
  /** The bytes the desktop's save wrote for each asset. */
  readonly wrote?: ReadonlyMap<string, Blob>;
}

/** What only the phone does: its Finish, which hands the file over as a
 *  download at once. */
export interface PhonePage extends DraftPage {
  /** `again`: the file the last call brought, chosen a second time. */
  bring(kind: FileAddKind, again?: boolean): Promise<TourAsset>;
  /** The Finish button tapped; the file, once everything after its hand-over
   *  is done. `handed` hears the hand-over itself. */
  finish(handed?: () => void): Promise<SavedFile>;
  /** "Yes" to the question whether the last Finish's file was uploaded. */
  sayUploaded(): Promise<void>;
  /** A new item at the ring, made from a file the tour has, as the list
   *  behind "Add" places one; its id. */
  addFrom(
    kind: FileAddKind,
    asset: TourAsset,
    poster?: TourAsset,
  ): Promise<string>;
  /** Another tour opened on this page, the one before it closed. */
  openNext(saved: SavedFile): Promise<void>;
}

/** What only the desktop does: a save by download, which the draft follows. */
export interface DesktopPage extends DraftPage {
  /** A smaller file for the statue: the draft holds its bytes. */
  shrinkStatue(): Promise<void>;
  /** A picture's file brought in; what places it at spot `at` (its id). */
  bringPicture(at: number): Promise<() => Promise<string>>;
  /** An item's own text, wherever it stands. */
  retext(id: string, text: string): Promise<void>;
  /** A save starts, over the tour as it stands now; the file it built.
   *  `inPlace`: it goes over the opened file (`writtenOver` then), as the page
   *  says to its session. */
  save(options?: { readonly inPlace?: boolean }): Promise<SavedFile>;
  /** `saved` was downloaded: the draft moves to its key. */
  downloaded(saved: SavedFile): Promise<void>;
  /** `saved` was written over the opened file: what it carries leaves the
   *  draft. */
  writtenOver(saved: SavedFile): Promise<void>;
}

// --- the desktop editor -----------------------------------------------------

export const openDesktop = async (
  browser: MemoryDraftStores,
  options: OpenOptions = {},
): Promise<DesktopPage> => {
  const session = await openTourFile(options.saved?.file ?? (await tourFile()));
  const manifest = options.saved?.tour ?? openedTour();
  let warned = false;
  let key: string | null = null;
  // As `edit-main.ts` orders it: the store's question starts before the
  // read, so a no-backup report during the read meets the question being
  // read (the page's report touches no store state, as there).
  const store = editorStore();
  store.dispatch(tourDraftActions.readStarted());
  const question = selectTourDraft(store.getState()).generation;
  const draft = createEditorDraft({
    openStore: (k) => {
      key = k;
      return browser.open(k);
    },
    holdLock: freeLocks,
    noBackup: () => {
      warned = true;
    },
    // As `edit-main.ts` counts them into the store.
    leftOutCounted: (kept) => {
      store.dispatch(tourDraftActions.keptCounted({ kept }));
    },
  });
  const opened = await draft.open(session.archive.url, manifest);
  if (options.openWritesLand === true) await flush(browser);
  const writes = draft.writes();
  const editor = createEditorSession({
    session,
    manifest,
    levels: new Map(),
    draft: writes,
    store,
  });
  const offer = opened.offer;
  if (offer === null) {
    store.dispatch(tourDraftActions.noneFound({ generation: question }));
  }
  // The open's toasts about the draft.
  let said = opened.leftOut.join(" ");
  let view: DraftOfferView | null = null;
  // As `edit-main.ts` wires it: the page's own answers, rendered into
  // `view` instead of its dialog.
  const answers =
    offer === null
      ? null
      : createDraftOffer({
          store,
          question,
          text: offer.text,
          render: (next) => {
            view = next;
            // A "Delete it" that did not land is said in the question.
            if (next !== null && next.failed !== null) warned = true;
          },
          say: (text) => {
            said = text;
          },
          current: () => true,
          restore: () => {
            const applied = editor.restore(offer);
            draft.restored();
            return {
              count: applied.changed + applied.deleted,
              line: "Restored.",
            };
          },
          discard: () => draft.discard(),
          discardFailed: "Could not delete the saved draft.",
          restoreFailed: "",
          reload: () => Promise.resolve(),
          changed: () => undefined,
        });
  const answering = () => {
    if (answers === null || !store.draftGate.holding()) {
      throw new Error("the desktop offered nothing");
    }
    return answers;
  };
  const pictures = new Map<string, string>();
  let placed = 0;
  const idle = async () => {
    // A held write never ends: then only until nothing changes any more.
    if (browser.holdPutsOf === null) await draft.idle();
    await flush(browser, store);
  };
  // As the page's file drop brings a picture in and places it: the
  // shelf keeps it as made, so no optimizer runs here.
  const bringPicture = (id: string) =>
    editor.addFile(pngBlob(4, 3), `${id}.png`, undefined, {
      asMade: true,
    });
  let filesSoFar = 0;
  const bring = async (kind: FileAddKind): Promise<TourAsset> => {
    filesSoFar += 1;
    const { name, blob } = sampleFile(kind, filesSoFar);
    const read = await editor.addFile(blob, name, undefined, { asMade: true });
    if (read.kind === "refused") throw new Error(read.reason);
    await idle();
    return read.asset;
  };
  const placePicture = async (
    id: string,
    lat?: number,
    brought = bringPicture(id),
  ) => {
    const read = await brought;
    // The question about the draft is open: nothing is read or placed.
    if (store.draftGate.holding()) return idle();
    if (read.kind === "refused") throw new Error(read.reason);
    pictures.set(id, read.asset.id);
    editor.place(photo(id, read.asset, lat));
    await idle();
  };
  // The open's own writes (its meta, rewritten with the pruned rejections)
  // land before the creator acts, as on the phone.
  await idle();
  return {
    undecidedEdits: "refused",
    edit: (id, text) => {
      editor.editText(id, text);
      return idle();
    },
    remove: (id) => {
      editor.remove(id);
      return idle();
    },
    undo: async () => {
      editor.undo();
      await idle();
      return true;
    },
    place: async (at) => {
      placed += 1;
      const id = `n${String(at)}-${String(placed)}`;
      editor.place(pin(id, `new ${String(at)}`, spotLat(at)));
      await idle();
      return id;
    },
    add: async (kind) => {
      const asset = isFileKind(kind) ? await bring(kind) : null;
      placed += 1;
      const id = `added${String(placed)}`;
      const item = unplacedItem(kind, id, asset);
      editor.place({ ...item, geo: pin(id, "", NORTH).geo });
      await idle();
      return id;
    },
    bring,
    placePhoto: (id) => placePicture(id),
    bringPicture: async (at) => {
      const id = `picture${String(at)}`;
      const brought = bringPicture(id);
      await brought;
      return async () => {
        await placePicture(id, spotLat(at), brought);
        return id;
      };
    },
    shrinkStatue: async () => {
      const swapped = await editor.swapAsset(STATUE.id, {
        path: STATUE.path,
        blob: new Blob(["glTF"]),
      });
      expect(swapped.kind).toBe("swapped");
      await idle();
    },
    retext: async (id, text) => {
      const kind = documentKind(store, id);
      const field = kind === "model" ? "title" : "caption";
      expect(editor.editBlockField(id, field, text)).toEqual({
        kind: "edited",
      });
      await idle();
    },
    save: async ({ inPlace = false } = {}) => {
      const save = await editor.save({ keepScan: false, inPlace });
      writes.built(save.written);
      return {
        file: new File([save.blob], "saved.zip", { type: "application/zip" }),
        tour: manifestAsRead(save.written),
        wrote: save.wrote,
      };
    },
    downloaded: async (saved) => {
      writes.moved(await tourFileKeyOfFile(saved.file));
    },
    writtenOver: async (saved) => {
      writes.landed(
        saved.tour,
        await tourFileKeyOfFile(saved.file),
        saved.wrote,
      );
    },
    moveStation: (stationId, geo) => {
      editor.moveStation(stationId, geo);
      return idle();
    },
    act: (action) => {
      store.dispatch(action);
      return idle();
    },
    offer: () => view?.text ?? "",
    restore: async () => {
      answering().restore();
      await idle();
    },
    decline: async () => {
      answering().justLook();
      await idle();
    },
    discard: async () => {
      await answering().deleteIt();
      await idle();
    },
    deleteKept: async (kind) => {
      const landed = await draft.deleteKept(kind);
      await idle();
      return landed;
    },
    said: () => said,
    shape: () => shapeOf(store),
    extras: () => extrasOf(store),
    written: () => manifestToWrite(selectTourDocument(store.getState())),
    undecided: () => store.draftGate.holding(),
    question: () => selectTourDraft(store.getState()),
    state: () => selectTourDocument(store.getState()),
    session,
    saidNotKept: () => warned,
    space: () => {
      if (key === null) throw new Error("the desktop opened no draft");
      return browser.spaces.get(key) ?? new Map();
    },
    pictureKey: (id) => `asset:${pictures.get(id) ?? id}`,
    close: () => {
      draft.close();
    },
  };
};

// --- the phone --------------------------------------------------------------

const PHONE_DOM_KEYS = [
  "panel",
  "controls",
  "finishBlock",
  "replaceHelp",
  "replaceHelpGeneric",
  "replaceHelpDrive",
  "replaceDriveCopy",
  "uploadAsk",
  "uploadAskText",
  "uploadYes",
  "uploadNo",
  "sizeInput",
  "printPanel",
  "status",
  "finishButton",
  "finishStatus",
  "downloadButton",
  "addButton",
  "pinLabel",
  "pinSave",
  "pinCancel",
  "photoButton",
  "draftOffer",
  "draftOfferText",
  "draftRestore",
  "draftDismiss",
  "draftDiscard",
  "sizeOffer",
  "sizeOfferText",
  "sizeOfferUse",
  "sizeOfferKeep",
  "objectList",
  "keepScanRow",
  "keepScanInput",
  "debugSave",
  "debugSaveText",
  "debugSaveButton",
  "debugSaveStatus",
] as const;

function phoneElement() {
  const handlers = new Map<string, () => void>();
  return {
    hidden: false,
    textContent: "",
    disabled: false,
    value: "",
    checked: false,
    open: false,
    dataset: {} as Record<string, string>,
    focus: () => undefined,
    addEventListener: (type: string, handler: () => void) =>
      handlers.set(type, handler),
    click: () => handlers.get("click")?.(),
    scrollIntoView: () => undefined,
    listHandlers: null as ObjectListHandlers | null,
    bind(bound: ObjectListHandlers) {
      this.listHandlers = bound;
    },
    /** The object list's last note (a row's outcome) and whether it
     *  offers the delete's Undo beside it. */
    note: "",
    undo: false,
    render(model: ObjectListModel) {
      this.note = model.note;
      this.undo = model.undo;
    },
  };
}

/** The phone's words for a write that did not land: a row's outcome
 *  (`NOT_BACKED_UP`), the page's backup warning, or a "Delete it" that
 *  did not delete. */
const PHONE_NOT_KEPT = [
  NOT_BACKED_UP,
  "not saving a backup copy",
  "Could not delete the saved draft",
];

export const openPhone = async (
  browser: MemoryDraftStores,
  options: OpenOptions = {},
): Promise<PhonePage> => {
  const session = await openTourFile(options.saved?.file ?? (await tourFile()));
  const dom = Object.fromEntries(
    PHONE_DOM_KEYS.map((k) => [k, phoneElement()]),
  ) as Record<(typeof PHONE_DOM_KEYS)[number], ReturnType<typeof phoneElement>>;
  // One store for the page, as `main.ts` wires it.
  const store = editorStore();
  const ctx = createTourViewerSession(store);
  ctx.session = session;
  tourManifestIs(ctx, "settled");
  ctx.tourDocument.open(options.saved?.tour ?? openedTour());
  setLevels(ctx, await session.loadQrLevels());
  setLevelTexts(ctx, session.levelTexts());
  let key: string | null = null;
  // What a placement reads, as in a running AR visit lined up on GPS: a
  // ring with a surface under it, a world group, the GPS zero and enough
  // fixes. The session runs only while a Save is tapped: outside it the
  // object list offers the delete's Undo, as on the page.
  let arStatus = "idle";
  /** Called with the file a Finish hands over. */
  let handedOver: (file: File) => void = () => undefined;
  let spot = 0;
  ctx.reticle = {
    isVisible: () => true,
    getWorldPosition: (v: Vector3) => v.set(SPOT_NORTH_M(spot), 0, 0),
  } as never;
  const worldGroup = new Group();
  worldGroup.updateMatrixWorld();
  const gpsData = {
    zero: { lat: NORTH, lon: 9.05 },
    gpsEvents: {
      alignmentMatrix: new Matrix4(),
      gpsPositions: Array.from({ length: MIN_ALIGNMENT_SAMPLES }, () => ({
        latitude: NORTH,
        longitude: 9.05,
      })),
    },
  };
  const arStore = {
    ...store,
    getState: () => ({ ...store.getState(), gpsData }),
  };
  const setup = wireCreatorSetup({
    ctx,
    mode: "creator",
    arStore: arStore as never,
    arController: {
      getState: () => ({ status: arStatus }),
      disable: () => Promise.resolve(),
    } as never,
    seams: {
      getArWorldGroup: () => worldGroup,
      getArPose: () => null,
      canShareZip: () => false,
      // The Finish's own draft writes land before the browser has the file.
      downloadZip: async (blob: Blob) => {
        await flush(browser, store);
        handedOver(new File([blob], "saved.zip", { type: "application/zip" }));
        return true;
      },
      getScene: () => null,
      schedule: (fn: () => void, ms: number) => {
        const timer = setTimeout(fn, ms);
        return () => {
          clearTimeout(timer);
        };
      },
    } as never,
    wizard: {
      openStep: () => undefined,
      revealStep: () => undefined,
    } as never,
    dom: dom as unknown as CreatorSetupDom,
    openDraftStore: (k) => {
      key = k;
      return browser.open(k);
    },
  });
  let warned = false;
  /** The page's notes are overwritten by later lines; remember the
   *  warning. The phone says a refused write where the creator acted: the
   *  object list's row note, or the page's line. */
  const idle = async () => {
    await flush(browser, store);
    const notes = [ctx.placementNote ?? "", dom.objectList.note];
    if (PHONE_NOT_KEPT.some((w) => notes.some((n) => n.includes(w)))) {
      warned = true;
    }
  };
  /** A change this adapter takes on the document itself, read at its
   *  `backedUp` as the phone's caller of it reads it: a settle and its
   *  Undo (`creator-settle.ts`, `creator-undo.ts`) and a captured
   *  photo's placement (`creator-placement.ts`) each say a false. */
  const sayUnlanded = (change: { backedUp: Promise<boolean> } | null) => {
    void change?.backedUp.then((ok) => {
      if (!ok) warned = true;
    });
  };
  setup.presentDraftForTour(session.archive.url);
  await idle();
  const list = (): ObjectListHandlers => {
    const bound = dom.objectList.listHandlers;
    if (bound === null) throw new Error("the object list was not bound");
    return bound;
  };
  let brought = 0;
  const bring = async (
    kind: FileAddKind,
    again = false,
  ): Promise<TourAsset> => {
    if (!again) brought += 1;
    const { name, blob } = sampleFile(kind, brought);
    const id = `${kind}-${String(brought)}`;
    const asset: TourAsset = {
      id,
      path: `content/${id}${name.slice(name.lastIndexOf("."))}`,
      kind: KIND_EDIT[kind].add.file,
      ...(kind === "picture" ? { width: 8, height: brought } : {}),
    };
    // A video comes with its poster, as the page's own reader makes one.
    const poster: TourAsset | null =
      kind === "video"
        ? {
            id: `${id}-poster`,
            path: `content/${id}-poster.png`,
            kind: "image",
            width: 9,
            height: brought,
          }
        : null;
    await ctx.tourDocument.addFiles([
      ...(poster === null
        ? []
        : [{ asset: poster, blob: pngBlob(9, brought), name }]),
      { asset, blob, name, ...(poster ? { posterId: poster.id } : {}) },
    ]);
    await idle();
    return asset;
  };
  let added = 0;
  const putAtRing = async (
    id: string,
    kind: AddedKind,
    asset: TourAsset | null,
    poster?: TourAsset,
  ): Promise<string> => {
    last = "other";
    spot = 0;
    arStatus = "running";
    setup.adds.place(unplacedItem(kind, id, asset, poster));
    arStatus = "idle";
    await idle();
    return id;
  };
  /** The step an Undo would take back, by the way the creator made it. */
  let last: "remove" | "settle" | "other" = "other";
  const answer = async (button: ReturnType<typeof phoneElement>) => {
    if (dom.draftOfferText.textContent === "") {
      throw new Error("the phone offered nothing");
    }
    button.click();
    await idle();
  };
  return {
    undecidedEdits: "wait",
    edit: async (id, text) => {
      last = "other";
      list().editText(id, text);
      await idle();
    },
    remove: async (id) => {
      last = "remove";
      list().remove(id);
      await idle();
    },
    undo: async () => {
      const step = last;
      last = "other";
      if (step === "remove" && dom.objectList.undo) {
        // The Undo beside the delete's note.
        list().undo();
        await idle();
        return true;
      }
      if (step !== "settle") return false;
      // As the settle's Undo runs `undoSettle`: the document's undo.
      const undone = ctx.tourDocument.undo();
      sayUnlanded(undone.kind === "undone" ? undone : null);
      await idle();
      return undone.kind === "undone";
    },
    add: async (kind) => {
      const asset = isFileKind(kind) ? await bring(kind) : null;
      const poster = selectTourDocument(store.getState()).addedAssets.find(
        (a) => a.id === `${asset?.id ?? ""}-poster`,
      );
      added += 1;
      return putAtRing(`added${String(added)}`, kind, asset, poster);
    },
    addFrom: (kind, asset, poster) => {
      madeFrom += 1;
      return putAtRing(`from${String(madeFrom)}`, kind, asset, poster);
    },
    openNext: async (saved) => {
      setup.resetFinishStep();
      ctx.tourDocument.close();
      ctx.openGeneration += 1;
      const next = await openTourFile(saved.file);
      ctx.session = next;
      tourManifestIs(ctx, "settled");
      ctx.tourDocument.open(saved.tour);
      setup.presentDraftForTour(next.archive.url);
      await idle();
    },
    bring,
    place: async (at) => {
      // The pin's text typed, then Save, as `creator-setup.test.ts` taps it.
      last = "other";
      const before = new Set(idsOf(shapeOf(store)));
      spot = at;
      arStatus = "running";
      dom.pinLabel.value = `new ${String(at)}`;
      dom.pinSave.click();
      arStatus = "idle";
      await idle();
      const id = idsOf(shapeOf(store)).find((i) => !before.has(i));
      // A placement that waits for the draft's answer places nothing yet.
      if (id === undefined && !dom.draftOffer.hidden) return "";
      if (id === undefined) {
        throw new Error(`the phone placed nothing: ${ctx.placementNote ?? ""}`);
      }
      return id;
    },
    placePhoto: async (id) => {
      last = "other";
      // As a captured photo is placed: its picture rides with it.
      const asset: TourAsset = {
        id,
        path: `content/${id}.jpg`,
        kind: "image",
        width: 4,
        height: 3,
      };
      sayUnlanded(
        ctx.tourDocument.place(
          photo(id, asset),
          { blob: pngBlob(4, 3) },
          "a photo",
        ),
      );
      await idle();
    },
    moveStation: async (stationId, geo) => {
      last = "settle";
      // As `creator-settle.ts`'s settle moves it once its code was
      // re-measured: the move and the code's new text as one step.
      const batch = ctx.tourDocument.settleBatch();
      batch.moveStation(stationId, geo);
      sayUnlanded(
        setup.codes.applySettle(
          batch,
          [{ id: `code-${stationId}`, json: levelAt(geo) }],
          "the settle of this visit",
        ),
      );
      await idle();
    },
    finish: async (handed = () => undefined) => {
      const file = await new Promise<File>((resolve, reject) => {
        handedOver = (made) => {
          handed();
          resolve(made);
        };
        dom.finishButton.click();
        if (!finishRunning(ctx.tourDocument.state())) {
          reject(new Error("the phone's Finish did not start"));
        }
      });
      await idle();
      const written = ctx.saves?.newest()?.written;
      if (written === undefined) throw new Error("the Finish wrote no file");
      return { file, tour: manifestAsRead(written) };
    },
    sayUploaded: async () => {
      if (dom.uploadAsk.hidden) throw new Error("the phone did not ask");
      dom.uploadYes.click();
      await idle();
    },
    act: async (action) => {
      last = "other";
      const refused = browser.refused.length;
      store.dispatch(action);
      await idle();
      // The phone's controls each read whether their change landed and say
      // a false (`DocumentChange.backedUp`). A step no control makes has no
      // reader, so the adapter is it.
      if (browser.refused.length > refused) warned = true;
    },
    offer: () => (dom.draftOffer.hidden ? "" : dom.draftOfferText.textContent),
    restore: () => answer(dom.draftRestore),
    decline: () => answer(dom.draftDismiss),
    discard: () => answer(dom.draftDiscard),
    deleteKept: async (kind) => {
      const landed = await setup.deleteKeptChanges(kind);
      await idle();
      return landed;
    },
    said: () => ctx.placementNote ?? "",
    shape: () => shapeOf(store),
    extras: () => extrasOf(store),
    written: () => manifestToWrite(selectTourDocument(store.getState())),
    undecided: () => store.draftGate.holding(),
    question: () => selectTourDraft(store.getState()),
    state: () => selectTourDocument(store.getState()),
    session,
    saidNotKept: () => warned,
    space: () => {
      if (key === null) throw new Error("the phone opened no draft");
      return browser.spaces.get(key) ?? new Map();
    },
    pictureKey: (id) => `photo:${id}`,
    close: () => {
      // As a tour closes on the page: its draft namespace goes with it.
      setup.resetFinishStep();
    },
  };
};

/** The items `addFrom` made, on every page: one of them may be opened in a
 *  tour that another page saved, so no two share an id. */
let madeFrom = 0;

/** A photo object standing at pin a's station. */
function photo(id: string, asset: TourAsset, lat = 48.5201): TourPicture {
  return {
    id,
    kind: "picture",
    view: "plane",
    image: asset.id,
    widthM: 1,
    imageAsset: asset,
    createdAtIso: "2026-11-21T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

export const PAGES: readonly (readonly [PageName, OpenPage])[] = [
  ["phone", openPhone],
  ["desktop", openDesktop],
];
