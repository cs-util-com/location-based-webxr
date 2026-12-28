/**
 * One table of draft behaviour, run on both drafts this browser keeps: the
 * phone page's (`creator-draft.ts`, composed by `wireCreatorSetup`) and the
 * desktop editor's (`editor/editor-draft.ts` under `createEditorSession`).
 *
 * Why this suite matters: the two pages keep two drafts of one tour, each
 * with its own code, and the work that joins them onto one core needs a
 * statement of what both do TODAY that it must keep. Each row is one
 * user-visible behaviour (a closed tab and a reopen, the offer and its
 * three answers, a write that did not land, a crash between two writes),
 * written once and run on each page through the same small adapter, so a
 * row that holds on one page and not the other shows as a red row of that
 * page, never as a difference two separate test files would hide. The
 * parity contract (`tour-document-parity.test.ts`) compares what the two
 * pages SAVE; this suite compares what their DRAFTS bring back.
 *
 * Where the two pages differ on disk today, the row says so and asserts
 * each page's own behaviour (the store order of a picture's two files, a
 * settings record kept or removed once it equals the file); what the
 * creator sees is the same on both. A change of either turns that row
 * red on purpose.
 *
 * Only the desktop's draft moves to another file, so the table of the steps
 * that come while it does runs on that page alone.
 *
 * Faults come from the one memory store (`test-support/memory-draft-stores.ts`):
 * refused writes, a refused meta write, and a crash after any number of
 * landed changes.
 */
import fc from "fast-check";
import {
  setLevelTexts,
  setLevels,
  tourManifestIs,
} from "./test-support/open-tour.js";
import { Group, Matrix4, type Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  serializeTourManifest,
  type TourAsset,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import { manifestAsRead, objectContentKey } from "./authoring-draft.js";
import { DRAFT_EDIT_MAKE_AGAIN } from "./draft-edit-gate.js";
import { createDraftOffer, type DraftOfferView } from "./editor/draft-offer.js";
import { wireCreatorSetup, type CreatorSetupDom } from "./creator-setup.js";
import { createEditorDraft } from "./editor/editor-draft.js";
import { createEditorSession } from "./editor/editor-session.js";
import { NOT_BACKED_UP } from "./object-editing.js";
import type { ObjectListHandlers, ObjectListModel } from "./object-list.js";
import { openTourFile, tourFileKeyOfFile } from "./tour-session.js";
import {
  selectTourDraft,
  tourDraftActions,
  type TourDraftState,
} from "./tour-draft-slice.js";
import { createTourViewerSession } from "./tour-viewer-session.js";
import {
  documentObjects,
  effectiveDetails,
  manifestToWrite,
  selectTourDocument,
  tourDocumentActions,
} from "./tour-document.js";
import { META_KEY } from "./draft-persistence.js";
import { SETTINGS_KEY } from "./tour-document-draft.js";
import { editorStore } from "./test-support/editor-store.js";
import {
  freeLocks,
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { pngBlob } from "./test-support/png-blob.js";
import { settle } from "./test-support/settle.js";
import { tourOf } from "./test-support/tour-of.js";

// --- the tour both pages open ----------------------------------------------

function pin(id: string, caption = `pin ${id}`, lat = 48.52): TourPin {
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
const CAST: TourAsset = {
  id: "cast1",
  path: "content/cast1.png",
  kind: "image",
  width: 4,
  height: 2,
};

/** A large model, for the tours of the key move table. */
const STATUE: TourAsset = {
  id: "statue",
  path: "content/statue.glb",
  kind: "model",
};

/** The tour both pages open: `OPENED`, its file listing `CAST`. */
function openedTour(): TourManifest {
  const manifest = tourOf(OPENED);
  return { ...manifest, assets: [...manifest.assets, CAST] };
}

/** About 33 m north of pin a: beyond every station's radius. */
const NORTH = 48.5205;

/** A new pin's spot `at`: 100 m apart, north of everything else. */
const SPOT_NORTH_M = (at: number): number => 100 * (at + 1);
/** The same spot's latitude (one degree of latitude is about 111 km). */
const spotLat = (at: number): number => NORTH + SPOT_NORTH_M(at) / 111_000;

/** Where a station is moved to (a code's re-measure on the phone, a drag
 *  on the desktop). */
const MOVED: QrGeoPose = {
  lat: NORTH,
  lon: 9.0503,
  alt: 340,
  rotation: [0, 0, 0, 1],
};

async function tourFile(tour = openedTour()): Promise<File> {
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(tour) },
    ...tour.assets
      .filter((asset) => asset.id === STATUE.id)
      .map((asset) => ({ path: asset.path, data: "glTF-statue" })),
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
function flush(
  browser: MemoryDraftStores,
  page?: { getState(): unknown },
): Promise<void> {
  return settle(() => [browser.ops, page?.getState()]);
}

// --- what a page shows ------------------------------------------------------

/** The document a page holds: every object's content, every station's pose
 *  and every item in a story (`toldItems`), order-free. Two pages holding the
 *  same tour compare equal. */
interface DocumentShape {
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
interface DraftPage {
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
  /** The tab closes: the page lets go of its draft. */
  close(): void;
}

/** A Restore said that it dropped the edit that waited; on a page where none
 *  waits there is nothing to say. */
function saysDropped(page: DraftPage): void {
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
type OpenPage = (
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
  /** The desktop: the file to open, and the tour in it, instead of the
   *  opened tour. */
  readonly saved?: SavedFile;
}

/** A file a page saved, as the next open reads it. */
interface SavedFile {
  readonly file: File;
  readonly tour: TourManifest;
}

/** What only the desktop does: a save by download, which the draft follows. */
interface DesktopPage extends DraftPage {
  /** A smaller file for the statue: the draft holds its bytes. */
  shrinkStatue(): Promise<void>;
  /** A picture's file brought in; what places it at spot `at` (its id). */
  bringPicture(at: number): Promise<() => Promise<string>>;
  /** An item's own text, wherever it stands. */
  retext(id: string, text: string): Promise<void>;
  /** A save starts, over the tour as it stands now; the file it built. */
  save(): Promise<SavedFile>;
  /** `saved` was downloaded: the draft moves to its key. */
  downloaded(saved: SavedFile): Promise<void>;
}

// --- the desktop editor -----------------------------------------------------

const openDesktop = async (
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
  let said = "";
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
    save: async () => {
      const save = await editor.save({ keepScan: false });
      writes.built(save.written);
      return {
        file: new File([save.blob], "saved.zip", { type: "application/zip" }),
        tour: manifestAsRead(save.written),
      };
    },
    downloaded: async (saved) => {
      writes.moved(await tourFileKeyOfFile(saved.file));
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
    said: () => said,
    shape: () => shapeOf(store),
    extras: () => extrasOf(store),
    written: () => manifestToWrite(selectTourDocument(store.getState())),
    undecided: () => store.draftGate.holding(),
    question: () => selectTourDraft(store.getState()),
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
  "pinButton",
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

const openPhone: OpenPage = async (browser) => {
  const session = await openTourFile(await tourFile());
  const dom = Object.fromEntries(
    PHONE_DOM_KEYS.map((k) => [k, phoneElement()]),
  ) as Record<(typeof PHONE_DOM_KEYS)[number], ReturnType<typeof phoneElement>>;
  // One store for the page, as `main.ts` wires it.
  const store = editorStore();
  const ctx = createTourViewerSession(store);
  ctx.session = session;
  tourManifestIs(ctx, "settled");
  ctx.tourDocument.open(openedTour());
  setLevels(ctx, await session.loadQrLevels());
  setLevelTexts(ctx, session.levelTexts());
  let key: string | null = null;
  // What a placement reads, as in a running AR visit lined up on GPS: a
  // ring with a surface under it, a world group, the GPS zero and enough
  // fixes. The session runs only while a Save is tapped: outside it the
  // object list offers the delete's Undo, as on the page.
  let arStatus = "idle";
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
      canShareZip: () => false,
      downloadZip: () => Promise.resolve(true),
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
    said: () => ctx.placementNote ?? "",
    shape: () => shapeOf(store),
    extras: () => extrasOf(store),
    written: () => manifestToWrite(selectTourDocument(store.getState())),
    undecided: () => store.draftGate.holding(),
    question: () => selectTourDraft(store.getState()),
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

const PAGES: readonly (readonly [PageName, OpenPage])[] = [
  ["phone", openPhone],
  ["desktop", openDesktop],
];

/** A page opened over a fresh browser, nothing in its drafts. */
async function freshPage(open: OpenPage): Promise<{
  browser: MemoryDraftStores;
  page: DraftPage;
  opened: DocumentShape;
}> {
  const browser = memoryDraftStores();
  const page = await open(browser);
  expect(page.offer()).toBe("");
  return { browser, page, opened: page.shape() };
}

/** The tab closed with `page` as it stands, and the tour opened again in
 *  the same browser: the next load and what it offers. */
async function reopen(
  open: OpenPage,
  browser: MemoryDraftStores,
  closing?: DraftPage,
): Promise<DraftPage> {
  closing?.close();
  browser.crashAfter = null;
  return open(browser);
}

// --- the table --------------------------------------------------------------

/** The common shape of most rows: work on a fresh page, then a reopen
 *  that offers it and a Restore that brings back what the page held. */
async function restoresWhatWasLeft(
  open: OpenPage,
  work: (page: DraftPage) => Promise<void>,
): Promise<DraftPage> {
  const { browser, page, opened } = await freshPage(open);
  await work(page);
  const left = page.shape();
  expect(left).not.toEqual(opened);
  expect(page.saidNotKept()).toBe(false);
  const next = await reopen(open, browser);
  expect(next.offer()).not.toBe("");
  expect(next.shape()).toEqual(opened);
  await next.restore();
  expect(next.shape()).toEqual(left);
  expect(next.offer()).toBe("");
  return next;
}

/** Whether the page holds an object with this id. */
function holds(page: DraftPage, id: string): boolean {
  return holdsIn(page.shape(), id);
}

/** Whether a document holds an object with this id. */
function holdsIn(shape: DocumentShape, id: string): boolean {
  return shape.objects.some((o) => o.includes(`"id":"${id}"`));
}

describe("the draft of a recording opened from a file", () => {
  // Why: corrected photo positions may be added to a recording's zip after a
  // creator worked on it. The draft is found by the zip's content key, so an
  // added file that changed the key would lose the work silently.
  it("is still offered once photo positions were added to its zip", async () => {
    const tour = openedTour();
    const recording = [
      { path: "tour.json", data: serializeTourManifest(tour) },
      { path: "session.json", data: "{}" },
      { path: "actions/000001.json", data: '{"type":"x/y"}' },
    ];
    const positions = { path: "photo-positions/1.json", data: '{"format":1}' };
    const saved = async (files: typeof recording): Promise<SavedFile> => ({
      file: new File([await packFilesAsZip(files)], "walk.zip"),
      tour,
    });
    const browser = memoryDraftStores();
    const page = await openDesktop(browser, { saved: await saved(recording) });
    await page.edit("a", "The gate");
    page.close();
    const next = await openDesktop(browser, {
      saved: await saved([...recording, positions]),
    });
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect(next.shape()).toEqual(page.shape());
  });
});

/** Each row once per page, through the page's adapter (`PAGES`). */
describe.each(PAGES)("the %s page's draft", (name, open) => {
  // Why: a placement only this device knows is the work a crash would
  // cost most; the next open must offer it and Restore bring it back.
  it("create: a new pin is offered at the next open and restored", async () => {
    let id = "";
    const next = await restoresWhatWasLeft(open, async (p) => {
      id = await p.place(0);
    });
    expect(holds(next, id)).toBe(true);
  }, 60_000);

  it("edit: a pin's new text is offered at the next open and restored", async () => {
    const next = await restoresWhatWasLeft(open, (p) =>
      p.edit("a", "The gate"),
    );
    expect(next.shape().objects.some((o) => o.includes('"The gate"'))).toBe(
      true,
    );
  }, 60_000);

  // Why: a deletion of a pin the file carries is a tombstone, not a
  // missing record: the reopen must take the pin out again.
  it("delete: a deleted pin is offered as a deletion and stays gone after Restore", async () => {
    const next = await restoresWhatWasLeft(open, (p) => p.remove("b"));
    expect(holds(next, "b")).toBe(false);
  }, 60_000);

  // Why: an undo of a delete must take the tombstone away too, or the
  // next restore deletes the pin the creator took back.
  it("undo: a delete taken back is not offered as a deletion; the edit beside it is", async () => {
    const next = await restoresWhatWasLeft(open, async (p) => {
      await p.edit("a", "The gate");
      await p.remove("b");
      expect(await p.undo()).toBe(true);
    });
    expect(holds(next, "b")).toBe(true);
  }, 60_000);

  // Why: an edit undone back to the opened text leaves nothing to
  // offer; an offer of it would ask the creator about no change. The
  // phone offers no Undo of an edit (its list says the outcome only), so
  // the row is the desktop's; its phone half pins that.
  it("undo: an edit undone back to the opened text leaves nothing to offer", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    expect(await page.undo()).toBe(name === "desktop");
    if (name === "phone") return;
    expect(page.shape()).toEqual(opened);
    const next = await reopen(open, browser);
    expect(next.offer()).toBe("");
    expect(next.shape()).toEqual(opened);
  }, 60_000);

  // Why: "Not now" changes nothing on disk: the work waits, offered
  // again at every later open until it is answered.
  it("decline: after Not now the next open offers the same work again", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    const left = page.shape();
    const offered = await reopen(open, browser);
    const words = offered.offer();
    expect(words).not.toBe("");
    await offered.decline();
    expect(offered.offer()).toBe("");
    expect(offered.shape()).toEqual(opened);
    const again = await reopen(open, browser);
    expect(again.offer()).toBe(words);
    await again.restore();
    expect(again.shape()).toEqual(left);
  }, 60_000);

  // Why: "Delete it" is a rejection kept on disk (the meta): it must
  // survive the reopen after it, so the work is never offered again.
  it("discard: a rejection survives the next open; nothing is offered again", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    await page.remove("b");
    await page.moveStation("st-a", MOVED);
    const offered = await reopen(open, browser);
    await offered.discard();
    expect(offered.saidNotKept()).toBe(false);
    expect(offered.shape()).toEqual(opened);
    const after = await reopen(open, browser);
    expect(after.offer()).toBe("");
    expect(after.shape()).toEqual(opened);
    // And twice: the rejection is not spent by the first open after it.
    const later = await reopen(open, browser);
    expect(later.offer()).toBe("");
  }, 60_000);

  // Why: "Delete it" is done once its rejection is written; the rejected
  // files are removed after it, unawaited. A tab closed right after the
  // rejection landed leaves those files on disk, and they must stay
  // inert: the next open offers nothing.
  it("discard: a tab closed right after the rejection landed leaves its files inert", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    const offered = await reopen(open, browser);
    const from = browser.log.length;
    browser.crashAfter = 1;
    await offered.discard();
    const landed = browser.log.slice(from);
    expect(landed).toHaveLength(1);
    expect(landed[0]).toMatch(/^put /);
    const after = await reopen(open, browser, offered);
    expect(after.offer()).toBe("");
    expect(after.shape()).toEqual(opened);
  }, 60_000);

  // Why: the settings record is part of the draft "Delete it" throws
  // away, so the rejection must name it too. A tab closed right after the
  // rejection landed, before the record was removed, must not offer the
  // record again: Restore would bring a deleted rename back. (A rename,
  // not a station move: on the phone a move also writes the codes
  // record, which this row does not cover.)
  it("discard: a tab closed right after the rejection landed leaves the settings record inert", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    await page.act(
      tourDocumentActions.detailsChanged({
        details: { title: "The castle walk" },
        what: "the tour's name",
      }),
    );
    const offered = await reopen(open, browser);
    expect(offered.space().has(SETTINGS_KEY)).toBe(true);
    const from = browser.log.length;
    browser.crashAfter = 1;
    await offered.discard();
    const landed = browser.log.slice(from);
    expect(landed).toHaveLength(1);
    expect(landed[0]).toMatch(/^put /);
    const after = await reopen(open, browser, offered);
    expect(after.offer()).toBe("");
    expect(after.shape()).toEqual(opened);
    // And the open after that: the record went, or stays refused.
    const later = await reopen(open, browser, after);
    expect(later.offer()).toBe("");
  }, 60_000);

  // Why: a station moved after "Delete it" is newer than the rejection,
  // so its settings record must be claimed from it: the next open offers
  // the move, never hides it behind the rejection of the record.
  it("discard, then a station moved again: the next open offers the new move", async () => {
    const { browser, page } = await freshPage(open);
    await page.moveStation("st-a", MOVED);
    const offered = await reopen(open, browser);
    await offered.discard();
    await offered.moveStation("st-b", MOVED);
    const left = offered.shape();
    expect(offered.saidNotKept()).toBe(false);
    const next = await reopen(open, browser, offered);
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect(next.shape()).toEqual(left);
    expect(next.shape().stations).not.toContain(
      JSON.stringify({ id: "st-a", geo: MOVED }),
    );
  }, 60_000);

  // Why: the same move, with the tab closed after one, two or three of
  // its changes landed (the object that followed the station, then the
  // claim: the rejected record removed, the meta rewritten, the new
  // record written): a crash between any two steps leaves the rejection
  // or what landed of the new move - never the move "Delete it" threw
  // away.
  it.each([1, 2, 3])(
    "discard, then a station moved again, the tab closed after %i change(s): the next open never offers the deleted move",
    async (landed) => {
      const { browser, page, opened } = await freshPage(open);
      await page.moveStation("st-a", MOVED);
      const offered = await reopen(open, browser);
      await offered.discard();
      browser.crashAfter = landed;
      await offered.moveStation("st-b", MOVED);
      const next = await reopen(open, browser, offered);
      expect(next.shape()).toEqual(opened);
      if (next.offer() !== "") await next.restore();
      const stations = next.shape().stations;
      expect(stations, "never the deleted move").not.toContain(
        JSON.stringify({ id: "st-a", geo: MOVED }),
      );
      const stB = stations.find((st) => st.includes('"id":"st-b"'));
      expect(
        [
          opened.stations.find((st) => st.includes('"id":"st-b"')),
          JSON.stringify({ id: "st-b", geo: MOVED }),
        ],
        "st-b where the file has it, or at its new move",
      ).toContain(stB);
    },
    60_000,
  );

  // Why: a meta write refused during the open (the page then says no
  // backup is kept) must not hide a draft the read found: on the desktop
  // the report reached the store while the draft was read and turned the
  // question away, so the found draft was never offered - no Restore, no
  // "Delete it", only the no-backup line. The phone says a refused write
  // at the creator's next change, not at the open, so only the desktop
  // says it here.
  it("open with a refused meta write: the draft is still offered", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("a", "The gate");
    browser.failMetaPuts = 1;
    const next = await open(browser, { openWritesLand: true });
    expect(browser.refused, "the open's meta write was refused").toContain(
      META_KEY,
    );
    expect(next.offer(), "the draft is offered").not.toBe("");
    expect(next.saidNotKept()).toBe(name === "desktop");
  }, 60_000);

  // Why: the unawaited removals after "Delete it" must not surface as an
  // unhandled rejection when a store breaks its never-throws contract; the
  // rejection already landed, so the next open still offers nothing.
  it("discard: a removal that throws after the rejection is caught, and nothing is offered again", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    const offered = await reopen(open, browser);
    browser.failRemoveOf.add("object:a");
    await offered.discard();
    const after = await reopen(open, browser, offered);
    browser.failRemoveOf.clear();
    expect(after.offer()).toBe("");
    expect(after.shape()).toEqual(opened);
  }, 60_000);

  // Why: a rejection whose meta write did not land must not be half
  // done: the work stays whole and is offered again (the safe side),
  // never lost without the creator's answer having landed.
  it("discard with a refused meta write: the page says so and the next open offers the work again", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("a", "The gate");
    const left = page.shape();
    const offered = await reopen(open, browser);
    const words = offered.offer();
    browser.failMetaPuts = 1;
    await offered.discard();
    browser.failMetaPuts = 0;
    expect(offered.saidNotKept()).toBe(true);
    const again = await reopen(open, browser);
    expect(again.offer()).toBe(words);
    await again.restore();
    expect(again.shape()).toEqual(left);
  }, 60_000);

  // Why: a write that does not land must be said, never silently
  // promise a backup the device does not hold.
  it("a refused object write: the page says it keeps no backup", async () => {
    const { browser, page } = await freshPage(open);
    browser.failPutsOf = /^object:a$/;
    await page.edit("a", "The gate");
    expect(page.saidNotKept()).toBe(true);
  }, 60_000);

  // Why: a placement that starts a station is held by two records, its
  // own and the settings record, which holds the new station whole. When
  // the settings write is refused, the next change must write the record
  // again, though it leaves it unchanged (a second placement at the same
  // station): otherwise every later placement there names a station no
  // record holds, and the desktop's next open drops them all, the second
  // one silently although its own write landed.
  it("a refused settings write is written again by the next change: both placements at a new station come back", async () => {
    const { browser, page } = await freshPage(open);
    browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    const first = await page.place(0);
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    expect(page.space().has(SETTINGS_KEY)).toBe(false);
    const second = await page.place(0);
    expect(page.space().has(SETTINGS_KEY), "the record written again").toBe(
      true,
    );
    const left = page.shape();
    const next = await reopen(open, browser, page);
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect(holds(next, first)).toBe(true);
    expect(holds(next, second)).toBe(true);
    expect(entriesOf(next.shape())).toEqual(entriesOf(left));
  }, 60_000);

  // Why: object records and the settings record write through separate
  // queues. When the tab closes after a new placement's object record
  // landed and before the settings record landed, the next open finds an
  // object whose station no record knows: it must still come back (its
  // station minted from its pose), never be dropped silently.
  it("a placement whose object record landed before a crash dropped the settings record still comes back", async () => {
    const { browser, page } = await freshPage(open);
    browser.crashAfter = 1;
    const id = await page.place(0);
    const left = page.shape();
    expect(page.space().has(`object:${id}`), "the object record landed").toBe(
      true,
    );
    expect(
      page.space().has(SETTINGS_KEY),
      "the settings record did not land",
    ).toBe(false);
    const next = await reopen(open, browser, page);
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect(holds(next, id)).toBe(true);
    expect(entriesOf(next.shape())).toEqual(entriesOf(left));
  }, 60_000);

  // Why: when a placement starts a station while the settings write is
  // refused and the tab closes before any next edit can retry it, the
  // object record still landed without its station's record. The next
  // open must offer and restore it by the same rule on both pages.
  it("a placement whose settings write was refused and the tab closed at once still comes back", async () => {
    const { browser, page } = await freshPage(open);
    browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    const id = await page.place(0);
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    expect(page.space().has(`object:${id}`)).toBe(true);
    expect(page.space().has(SETTINGS_KEY)).toBe(false);
    const left = page.shape();
    const next = await reopen(open, browser, page);
    expect(next.offer()).not.toBe("");
    await next.restore();
    expect(holds(next, id)).toBe(true);
    expect(entriesOf(next.shape())).toEqual(entriesOf(left));
  }, 60_000);

  // Why: a moved station is held by the settings record (the station
  // poses), not by any object's record; without it a reopen would put
  // the station back where the file has it, its items with it.
  it("the settings record holds a moved station's pose; the next open restores it", async () => {
    let settings = "";
    const next = await restoresWhatWasLeft(open, async (p) => {
      await p.moveStation("st-a", MOVED);
      const kept = p.space().get(SETTINGS_KEY);
      settings = typeof kept === "string" ? kept : "";
    });
    expect(settings).not.toBe("");
    const record = JSON.parse(settings) as {
      stations?: { id: string; geo: QrGeoPose }[];
    };
    expect(record.stations?.find((s) => s.id === "st-a")?.geo).toEqual(MOVED);
    expect(next.shape().stations).toContain(
      JSON.stringify({ id: "st-a", geo: MOVED }),
    );
  }, 60_000);

  // Why: a station moved back to where the file has it is no change:
  // the next open must offer nothing. What stays on disk differs today
  // and is pinned per page: the desktop removes the settings record
  // once it equals the file; the phone keeps it, holding the file's
  // poses, and its open offers no pose equal to the file's.
  it("a moved station undone: the next open offers nothing", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.moveStation("st-a", MOVED);
    expect(page.space().has(SETTINGS_KEY)).toBe(true);
    expect(await page.undo()).toBe(true);
    expect(page.shape()).toEqual(opened);
    expect(page.space().has(SETTINGS_KEY)).toBe(name === "phone");
    const next = await reopen(open, browser);
    expect(next.offer()).toBe("");
    expect(next.shape()).toEqual(opened);
  }, 60_000);

  // Why: the parts of one change land one file at a time. When an
  // object's record is refused but its station's move lands, the reopen
  // brings the move back and the object follows its station, with the
  // text the file had: the same on both pages, and said as no backup.
  it("a refused edit beside a landed station move: the station moves, the text stays the file's", async () => {
    const { browser, page } = await freshPage(open);
    browser.failPutsOf = /^object:/;
    await page.edit("a", "The gate");
    await page.moveStation("st-a", MOVED);
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    const next = await reopen(open, browser);
    expect(next.offer()).not.toBe("");
    await next.restore();
    const restored = next.shape();
    expect(restored.stations).toContain(
      JSON.stringify({ id: "st-a", geo: MOVED }),
    );
    const a = restored.objects
      .map(
        (o) => JSON.parse(o) as { id: string; caption: string; geo: QrGeoPose },
      )
      .find((o) => o.id === "a");
    expect(a?.caption).toBe("pin a");
    expect([a?.geo.lat, a?.geo.lon]).toEqual([MOVED.lat, MOVED.lon]);
  }, 60_000);

  it("a photo and its picture are offered at the next open and restored", async () => {
    const next = await restoresWhatWasLeft(open, (p) => p.placePhoto("q"));
    expect(holds(next, "q")).toBe(true);
  }, 60_000);

  // Why: a photo placed while the offer stands waits for the answer, and
  // Restore drops it (it was built before the draft came back). Its
  // picture must not turn into work of its own: not placed, and the next
  // open offers exactly what it offered before the photo. On the desktop
  // the picture's file stays listed on the shelf as an unused file (its
  // listing passed the question, `draft-edit-gate.ts`), which offers
  // nothing; on the phone the captured bytes go with the dropped photo.
  it("a photo dropped by Restore is not placed and adds nothing to the next offer", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("b", "The well");
    const offered = await reopen(open, browser, page);
    const asked = offered.offer();
    await offered.placePhoto("q");
    await offered.restore();
    expect(holds(offered, "q")).toBe(false);
    saysDropped(offered);
    const next = await reopen(open, browser, offered);
    expect(next.offer()).toBe(asked);
    await next.restore();
    expect(holds(next, "q")).toBe(false);
  }, 60_000);

  // Why: a photo is two files, its picture and its record. Whatever
  // order they land in, a crash between them must never bring back a
  // record without the picture it names: the reopen restores the photo
  // whole or not at all. The store ORDER differs today and is pinned per
  // page (the desktop writes the picture first; the phone writes the
  // record first and its reader drops a record whose picture is
  // missing), so a change of either is seen here.
  it("the picture before the record: a crash between them never restores a photo without its picture", async () => {
    // The order, from one run without a crash.
    const { browser, page } = await freshPage(open);
    const from = browser.log.length;
    await page.placePhoto("q");
    const changes = browser.log.slice(from);
    const picture = changes.indexOf(`put ${page.pictureKey("q")}`);
    const record = changes.indexOf("put object:q");
    expect(picture).toBeGreaterThanOrEqual(0);
    expect(record).toBeGreaterThanOrEqual(0);
    expect(picture < record).toBe(name === "desktop");
    // A crash after each landed change of the placement.
    for (let landed = 0; landed <= changes.length; landed += 1) {
      const run = await freshPage(open);
      run.browser.crashAfter = landed;
      await run.page.placePhoto("q");
      const next = await reopen(open, run.browser);
      const whole =
        next.space().has(run.page.pictureKey("q")) &&
        next.space().has("object:q");
      if (next.offer() !== "") await next.restore();
      expect(holds(next, "q"), `a crash after ${String(landed)}`).toBe(whole);
    }
  }, 60_000);

  // Why: "Not now" is for looking only. An edit made after it waits for
  // the answer to the offer, asked again, and never lands on the
  // undecided draft: every part of the draft survives - the parts the
  // settings record holds (the tour's name, the stations' order, a
  // character) as much as a deletion - until "Delete it" takes it all.
  // Each written on its own, so a part the page loses shows by name.
  const DECLINED: readonly (readonly [
    string,
    (page: DraftPage) => Promise<void>,
  ])[] = [
    [
      "a rename of the tour",
      (p) =>
        p.act(
          tourDocumentActions.detailsChanged({
            details: { title: "The castle walk" },
            what: "the tour's name",
          }),
        ),
    ],
    [
      "a reorder of the stations",
      (p) =>
        p.act(
          tourDocumentActions.stationsReordered({
            order: ["st-b", "st-a"],
            what: "the stations' order",
          }),
        ),
    ],
    ["a deletion", (p) => p.remove("b")],
    [
      "a character",
      (p) =>
        p.act(
          tourDocumentActions.characterDeclared({
            character: { id: "c1abc", name: "Ranger Rita", image: CAST.id },
            what: "a character",
          }),
        ),
    ],
  ];

  describe.each(DECLINED)("%s declined with Not now", (_workName, work) => {
    /** The work left on a fresh page, the tour opened again, "Not now",
     *  and the first edit, which waits for the answer. */
    async function declinedThenEdited() {
      const { browser, page, opened } = await freshPage(open);
      const openedExtras = page.extras();
      await work(page);
      const left = { shape: page.shape(), extras: page.extras() };
      expect(left).not.toEqual({ shape: opened, extras: openedExtras });
      expect(page.saidNotKept()).toBe(false);
      const offered = await reopen(open, browser, page);
      await offered.decline();
      expect(offered.offer()).toBe("");
      await offered.edit("a", "The gate");
      // The edit waits: nothing is applied, and the offer asks again.
      expect(offered.shape()).toEqual(opened);
      expect(offered.extras()).toBe(openedExtras);
      expect(offered.offer()).not.toBe("");
      return { browser, offered, opened, openedExtras, left };
    }

    const caption = (p: DraftPage, id: string) => captionIn(p.shape(), id);

    it("survives the first edit and Restore, which drops the edit, and the next open", async () => {
      const { browser, offered, left } = await declinedThenEdited();
      await offered.restore();
      expect(offered.offer()).toBe("");
      expect(offered.extras()).toBe(left.extras);
      expect(holds(offered, "b")).toBe(holdsIn(left.shape, "b"));
      // The edit that waited was built before the draft came back: it is
      // dropped, and the page says so.
      expect(caption(offered, "a")).toBe(captionIn(left.shape, "a"));
      saysDropped(offered);
      // No question comes again in this session.
      await offered.edit("a", "The well");
      expect(offered.offer()).toBe("");
      expect(caption(offered, "a")).toBe("The well");
      const next = await reopen(open, browser, offered);
      expect(next.offer()).not.toBe("");
      await next.restore();
      expect(next.extras()).toBe(left.extras);
      expect(caption(next, "a")).toBe("The well");
    }, 60_000);

    it("is gone after the first edit and Delete it; the edit is kept", async () => {
      const { browser, offered, openedExtras } = await declinedThenEdited();
      await offered.discard();
      expect(offered.saidNotKept()).toBe(false);
      expect(offered.offer()).toBe("");
      expect(offered.extras()).toBe(openedExtras);
      expect(holds(offered, "b")).toBe(true);
      // The phone's edit waited and lands; the desktop's was refused.
      const refused = offered.undecidedEdits === "refused";
      expect(caption(offered, "a")).toBe(refused ? "pin a" : "The gate");
      if (refused) await offered.edit("a", "The gate");
      expect(caption(offered, "a")).toBe("The gate");
      // The next open offers the edit alone.
      const next = await reopen(open, browser, offered);
      expect(next.offer()).not.toBe("");
      await next.restore();
      expect(next.extras()).toBe(openedExtras);
      expect(holds(next, "b")).toBe(true);
      expect(caption(next, "a")).toBe("The gate");
    }, 60_000);
  });

  // Why: both pages keep the draft question in the store, one slice for
  // both (`tourDraft`), and draw the offer from it: its
  // status follows each answer, the offer's words are the slice's, and a
  // waiting edit is counted there.
  it("the draft question is the store's: offered, put off, asked again, restored", async () => {
    const { browser, page } = await freshPage(open);
    expect(page.question().status).toBe("none");
    await page.edit("b", "The well");
    const offered = await reopen(open, browser, page);
    expect(offered.question()).toMatchObject({
      status: "offered",
      editsWaiting: 0,
    });
    expect(offered.question().text).toBe(offered.offer());
    await offered.decline();
    expect(offered.question().status).toBe("declined");
    await offered.edit("a", "The gate");
    expect(offered.question()).toMatchObject({
      status: "offered",
      editsWaiting: offered.undecidedEdits === "wait" ? 1 : 0,
    });
    await offered.restore();
    expect(offered.question()).toMatchObject({
      status: "restored",
      editsWaiting: 0,
      text: null,
    });
  }, 60_000);

  // Why: a landed "Delete it" ends the question in the store on both
  // pages: nothing is offered, and nothing waits.
  it("the draft question after Delete it: none, nothing waiting", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("b", "The well");
    const offered = await reopen(open, browser, page);
    await offered.edit("a", "The gate");
    await offered.discard();
    expect(offered.question()).toMatchObject({
      status: "none",
      editsWaiting: 0,
      deleting: false,
    });
  }, 60_000);

  // Why: the question's own "Not now" applies nothing: the waiting edit is
  // dropped, the draft stays undecided, and the next edit asks again.
  it("the question put off: the edit is dropped and the next edit asks again", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("b", "The well");
    const offered = await reopen(open, browser, page);
    await offered.decline();
    await offered.edit("a", "The gate");
    expect(offered.offer()).not.toBe("");
    await offered.decline();
    expect(offered.offer()).toBe("");
    expect(offered.shape()).toEqual(opened);
    await offered.edit("a", "The gate");
    expect(offered.offer()).not.toBe("");
    expect(offered.shape()).toEqual(opened);
  }, 60_000);

  // Why: a station the draft renamed must survive a station moved while
  // the offer stands and then Restore: the move waits for the answer, and
  // Restore brings the whole draft back and drops the move (built before
  // the draft came back), saying so; made again, it lands on the draft.
  it("while the offer stands, a station move and then Restore keep the draft's station rename", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.act(
      tourDocumentActions.stationEdited({
        stationId: "st-b",
        edit: { title: "The well" },
        what: "the station's title",
      }),
    );
    const renamed = page.extras();
    const offered = await reopen(open, browser, page);
    expect(offered.offer(), "the rename is offered").not.toBe("");
    await offered.moveStation("st-a", MOVED);
    expect(offered.shape()).toEqual(opened);
    await offered.restore();
    expect(offered.extras()).toBe(renamed);
    expect(offered.shape()).toEqual(opened);
    saysDropped(offered);
    await offered.moveStation("st-a", MOVED);
    expect(offered.shape().stations).toContain(
      JSON.stringify({ id: "st-a", geo: MOVED }),
    );
    const next = await reopen(open, browser, offered);
    await next.restore();
    expect(next.extras()).toBe(renamed);
    expect(next.shape().stations).toContain(
      JSON.stringify({ id: "st-a", geo: MOVED }),
    );
  }, 60_000);

  // Why the next three matter: an edit that waited for the answer was
  // built from the document before the draft came back. Replayed after a
  // Restore it would write its whole old values over the draft's: a
  // caption edit would put pin a back at the file's station pose although
  // the draft moved that station, a details Apply would undo the draft's
  // name, a drag would move a station the draft changed the pin of. So
  // Restore keeps the draft's value, drops the edit, and says so.
  it("the draft moved a station, a caption edit of its pin waits: Restore keeps the draft's pose and drops the edit", async () => {
    const { browser, page } = await freshPage(open);
    await page.moveStation("st-a", MOVED);
    const drafted = page.shape();
    const offered = await reopen(open, browser, page);
    await offered.edit("a", "The gate");
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    expect(offered.shape()).toEqual(drafted);
    expect(captionIn(offered.shape(), "a")).not.toBe("The gate");
    saysDropped(offered);
  }, 60_000);

  it("the draft renamed the tour, a details change waits: Restore keeps the draft's name and drops the change", async () => {
    const { browser, page } = await freshPage(open);
    // An object change beside the rename: both come back.
    await page.edit("b", "The well");
    await page.act(
      tourDocumentActions.detailsChanged({
        details: { title: "The castle walk" },
        what: "the tour's name",
      }),
    );
    const offered = await reopen(open, browser, page);
    await offered.act(
      tourDocumentActions.detailsChanged({
        details: { title: "Held name" },
        what: "the tour's name",
      }),
    );
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    expect(offered.extras()).not.toContain("Held name");
    expect(offered.extras()).toContain("The castle walk");
    expect(captionIn(offered.shape(), "b")).toBe("The well");
    saysDropped(offered);
  }, 60_000);

  it("the draft changed a pin's text, a drag of its station waits: Restore keeps the text and drops the drag", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.edit("a", "The gate");
    const offered = await reopen(open, browser, page);
    await offered.moveStation("st-a", MOVED);
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    expect(captionIn(offered.shape(), "a")).toBe("The gate");
    expect(offered.shape().stations).toEqual(opened.stations);
    saysDropped(offered);
  }, 60_000);

  // Why: "Delete it" throws the draft away, so an edit that waited was
  // built from the state that stays: it is let through, and nothing says
  // it was dropped.
  it("Delete it lets the waiting edit through, or leaves the refused one to be made again", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("b", "The well");
    const offered = await reopen(open, browser, page);
    await offered.edit("a", "The gate");
    expect(offered.offer()).not.toBe("");
    await offered.discard();
    expect(offered.offer()).toBe("");
    expect(captionIn(offered.shape(), "a")).toBe(
      offered.undecidedEdits === "wait" ? "The gate" : "pin a",
    );
    expect(captionIn(offered.shape(), "b")).toBe("pin b");
    expect(offered.said()).not.toContain(DRAFT_EDIT_MAKE_AGAIN);
  }, 60_000);
});

/** A pin's caption in a document; undefined without one. */
function captionIn(shape: DocumentShape, id: string): string | undefined {
  return shape.objects
    .map((o) => JSON.parse(o) as { id: string; caption?: string })
    .find((o) => o.id === id)?.caption;
}

// --- items that move into or out of a story ---------------------------------

/** A story at pin a's station. */
const TALE = tourDocumentActions.storyAdded({
  stationId: "st-a",
  id: "tale",
  title: "The tale",
  what: "the story",
});
const UNDONE = tourDocumentActions.undone();

type MoveTarget = Parameters<typeof tourDocumentActions.childMoved>[0]["to"];
const itemMoved = (id: string, to: MoveTarget) =>
  tourDocumentActions.childMoved({ id, to, what: "the move" });
const intoTale = (id: string) =>
  itemMoved(id, { place: "story", story: "tale", index: 0 });
const atStation = (id: string, station: string) =>
  itemMoved(id, { place: "station", station });

/**
 * Every place an item stands in the tour a page's next save writes, by the
 * item's id: its station (one the page made by its pose, since a restore may
 * mint it again), whether in a story, and its text. An item in two places has
 * two entries. Throws when no save can write the tour.
 */
function standsAt(page: DraftPage): Map<string, string[]> {
  const tour = page.written();
  const at = new Map<string, string[]>();
  if (tour === null) return at;
  serializeTourManifest(tour);
  const note = (
    item: { id: string; caption?: string; title?: string },
    where: string,
  ) => {
    at.set(item.id, [
      ...(at.get(item.id) ?? []),
      `${where} "${item.caption ?? item.title ?? ""}"`,
    ]);
  };
  for (const station of tour.stations) {
    const pose = JSON.stringify(station.geo);
    const where = FILE_STATIONS.has(station.id) ? station.id + pose : pose;
    for (const child of station.children) note(child, where);
    for (const story of tourStories(station)) {
      for (const item of story.children) note(item, `a story of ${where}`);
    }
  }
  return at;
}

/** A new pin at pin a's station, which has a story; its id. */
async function newPinBesideTale(page: DraftPage): Promise<string> {
  const id = await page.place(0);
  await page.act(TALE);
  await page.act(atStation(id, "st-a"));
  return id;
}

/** A pin of the file in the story at its station. */
async function fileItemInTale(page: DraftPage): Promise<string> {
  await page.act(TALE);
  await page.act(intoTale("a"));
  return "a";
}

/** The items a crash inside their move into a story leaves twice. */
const BESIDE_TALE: readonly (readonly [
  string,
  (page: DraftPage) => Promise<string>,
])[] = [
  ["a new pin", newPinBesideTale],
  [
    "a pin of the file",
    async (p) => {
      await p.act(TALE);
      return "a";
    },
  ],
  [
    "an edited pin of the file",
    async (p) => {
      await p.edit("a", "The gate");
      await p.act(TALE);
      return "a";
    },
  ],
];

/** The steps that write an item and the settings record so that the order
 *  counts, and the plain deletion of a new item: what comes before (its
 *  answer: the item's id) and the step. */
const STORY_STEPS: readonly (readonly [
  string,
  (page: DraftPage) => Promise<string>,
  (page: DraftPage, id: string) => Promise<unknown>,
])[] = [
  [
    "a new pin moved into a story",
    newPinBesideTale,
    (p, id) => p.act(intoTale(id)),
  ],
  ["a new pin deleted", newPinBesideTale, (p, id) => p.remove(id)],
  [
    "a new pin's move into a story undone",
    async (p) => {
      const id = await newPinBesideTale(p);
      await p.act(intoTale(id));
      return id;
    },
    (p) => p.act(UNDONE),
  ],
  [
    "a pin of the file moved into a story",
    async (p) => {
      await p.act(TALE);
      return "a";
    },
    (p, id) => p.act(intoTale(id)),
  ],
  [
    "a pin of the file's move into a story undone",
    fileItemInTale,
    (p) => p.act(UNDONE),
  ],
  [
    "a pin of the file moved out of a story again",
    fileItemInTale,
    (p, id) => p.act(itemMoved(id, { place: "free" })),
  ],
  [
    "a pin of the file's move out of a story undone",
    async (p) => {
      const id = await fileItemInTale(p);
      await p.act(itemMoved(id, { place: "free" }));
      return id;
    },
    (p) => p.act(UNDONE),
  ],
  [
    "a pin of the file moved out of a story to another station",
    fileItemInTale,
    (p, id) => p.act(atStation(id, "st-b")),
  ],
  [
    "a pin of the file's move out of a story to another station undone",
    async (p) => {
      const id = await fileItemInTale(p);
      await p.act(atStation(id, "st-b"));
      return id;
    },
    (p) => p.act(UNDONE),
  ],
  ["a new pin at a new station", () => Promise.resolve(""), (p) => p.place(0)],
  [
    "a new pin alone at its own moved station, deleted, undone",
    async (p) => {
      const id = await p.place(0);
      const own = p
        .shape()
        .stations.map((st) => (JSON.parse(st) as { id: string }).id)
        .find((st) => !FILE_STATIONS.has(st));
      await p.moveStation(own ?? "", { ...MOVED, lat: NORTH + 0.004 });
      await p.remove(id);
      return id;
    },
    (p) => p.act(UNDONE),
  ],
  [
    "a Restore undone that moved a pin into a story and deleted a station's last pin",
    async (p) => {
      const id = await fileItemInTale(p);
      await p.remove("b");
      return id;
    },
    (p) => p.act(UNDONE),
  ],
];

describe.each(PAGES)(
  "the %s page's draft, items and stories",
  (_name, open) => {
    // Why: an item in a story stands in the settings record, a free one in its
    // own, so a move between the two writes both. A tab closed between those
    // writes must leave the item where it was or where it went: gone from both
    // it is the creator's work lost without a word, and in both no save can
    // write the tour (`serializeTourManifest` refuses an id twice). A station
    // that comes back must bring its pose along the same way. The crash comes
    // after every single write in turn.
    it.each(STORY_STEPS)(
      "%s: a tab closed after any write leaves every item before or after the step",
      async (title, setUp, step) => {
        let whole = false;
        for (let landed = 0; !whole; landed += 1) {
          const { browser, page: first } = await freshPage(open);
          let page = first;
          const id = await setUp(page);
          if (title.startsWith("a Restore")) {
            page = await reopen(open, browser, page);
            await page.restore();
          }
          const before = standsAt(page);
          const from = browser.log.length;
          browser.crashAfter = landed;
          await step(page, id);
          const after = standsAt(page);
          whole = browser.log.length - from < landed;
          const next = await reopen(open, browser, page);
          if (next.offer() !== "") await next.restore();
          const got = standsAt(next);
          for (const item of new Set([
            ...before.keys(),
            ...after.keys(),
            ...got.keys(),
          ])) {
            expect(
              [before.get(item), after.get(item)],
              `${item} after ${String(landed)} write(s)`,
            ).toContainEqual(got.get(item));
          }
        }
      },
      120_000,
    );

    // Why: a Restore that found an item both in a story and free keeps the
    // story's. The free copy must go for good: left on the disk, or left
    // without a deletion when the file has the item free, it comes back at the
    // next open once the creator deletes the item from the story.
    it.each(BESIDE_TALE)(
      "%s left in a story and free, kept in the story by Restore and deleted there, does not come back free",
      async (_what, setUp) => {
        const { browser, page } = await freshPage(open);
        const id = await setUp(page);
        browser.crashAfter = 1;
        await page.act(intoTale(id));
        const next = await reopen(open, browser, page);
        await next.restore();
        expect(standsAt(next).get(id)).toEqual([
          expect.stringMatching(/^a story of st-a/),
        ]);
        await next.act(
          tourDocumentActions.storyChildDeleted({ child: id, what: "deleted" }),
        );
        expect(standsAt(next).has(id)).toBe(false);
        const last = await reopen(open, browser, next);
        if (last.offer() !== "") await last.restore();
        expect(standsAt(last).has(id)).toBe(false);
      },
      60_000,
    );

    // Why: the settings write of a move into a story can be refused. The item's
    // own record goes all the same, so until the next change writes the settings
    // again the item is in neither place on the disk. The page has said that no
    // backup is kept; the next change of anything must close the gap.
    it("an item whose move into a story lost the settings write: said, and the next change backs it up", async () => {
      for (const changedAgain of [false, true]) {
        const { browser, page } = await freshPage(open);
        await page.act(TALE);
        browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
        await page.act(intoTale("a"));
        browser.failPutsOf = null;
        expect(page.saidNotKept()).toBe(true);
        if (changedAgain) await page.edit("b", "The well");
        const left = standsAt(page);
        const next = await reopen(open, browser, page);
        await next.restore();
        const back = standsAt(next);
        expect(changedAgain ? back : back.has("a")).toEqual(
          changedAgain ? left : false,
        );
      }
    }, 60_000);

    // Why: the settings write of a move out of a story can be refused (the
    // page says that no backup is kept). The record on the disk then still has
    // the item in the story, and a Restore keeps that copy. The next change
    // writes the settings again, so an edit made after the refusal wins.
    it("an item edited after its move out of a story lost the settings write comes back as edited", async () => {
      const { browser, page } = await freshPage(open);
      await fileItemInTale(page);
      browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
      await page.act(itemMoved("a", { place: "free" }));
      browser.failPutsOf = null;
      expect(page.saidNotKept()).toBe(true);
      await page.edit("a", "The gate");
      const left = standsAt(page);
      const next = await reopen(open, browser, page);
      await next.restore();
      expect(standsAt(next)).toEqual(left);
    }, 60_000);

    // Why: refused again with that edit, the settings on the disk still have
    // the item in the story with its older text, and the edited record stands
    // beside it. Nothing on the disk says which is newer; the story's stays.
    // Accepted because the page said that no backup is kept. This pins what a
    // creator then gets: the item once, its older text, a tour that saves.
    it("with every settings write refused, the story's older copy of the edited item stays, and the page said so", async () => {
      const { browser, page } = await freshPage(open);
      await fileItemInTale(page);
      browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
      await page.act(itemMoved("a", { place: "free" }));
      await page.edit("a", "The gate");
      browser.failPutsOf = null;
      expect(page.saidNotKept()).toBe(true);
      const next = await reopen(open, browser, page);
      await next.restore();
      expect(standsAt(next).get("a")).toEqual([
        expect.stringMatching(/^a story of st-a.*"pin a"$/),
      ]);
    }, 60_000);
  },
);

// --- a step while the desktop's draft moves to the saved file ----------------

/** The statue shown in the story of pin a's station. */
const SHOWS_STATUE = tourDocumentActions.storyChildAdded({
  story: "tale",
  child: {
    id: "shown",
    kind: "model",
    view: "hotspots",
    asset: STATUE.id,
    sizeM: 2,
    createdAtIso: "2026-11-21T00:00:00.000Z",
    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    advance: { mode: "tap" },
  },
  what: "the statue shown",
});

/** The statue standing free. */
const statueAt = (id: string, lat: number): TourObject => ({
  id,
  kind: "model",
  view: "placed",
  asset: STATUE.id,
  sizeM: 2,
  createdAtIso: "2026-11-21T00:00:00.000Z",
  geo: { lat, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
});

/** When the step of a row comes. */
type Overlap =
  | "while the save builds"
  | "while the files are copied"
  | "in an offer put off"
  | "in an offer put off, the story in the file";

interface MoveRow {
  readonly step: (typeof STORY_STEPS)[number];
  readonly overlap: Overlap;
  /** The item of the step is the one with the large file. */
  readonly large: boolean;
  /** A story shows the large file. */
  readonly shown: boolean;
}

const NEWEST = "the newest text";

type Standing = ReadonlyMap<string, string[]>;

/** Where every item stands (`standsAt`) before, during and after a move. */
interface MoveOutcome {
  /** Without the step, after it, and after its item's new text. */
  readonly states: readonly Standing[];
  /** The last of them: what the creator left. */
  readonly newest: Standing;
  /** After the saved file is opened again and its draft restored, for a tab
   *  closed before each write to the new key. */
  readonly crashed: readonly Standing[];
  /** The same with every write landed but the large files'. */
  readonly copying: Standing;
  /** The same with everything landed. */
  readonly whole: Standing;
}

/** What the step of `row` leaves at every moment of the draft's move. */
async function moveOutcome(row: MoveRow): Promise<MoveOutcome> {
  const [title, setUp, step] = row.step;
  const plain = tourOf(
    [
      row.large ? statueAt("a", 48.52) : pin("a"),
      pin("b", "pin b", 48.5202),
      ...(row.large || row.shown ? [] : [statueAt("m", 48.4)]),
    ],
    { assets: [STATUE] },
  );
  let opened: SavedFile = { file: await tourFile(plain), tour: plain };
  let browser = memoryDraftStores();
  let placePicture: (() => Promise<string>) | undefined;
  /** The page as the row's steps drive it. */
  const driven = (page: DesktopPage): DesktopPage => ({
    ...page,
    ...(placePicture === undefined ? {} : { place: placePicture }),
    act: async (action) => {
      await page.act(action);
      if (action === TALE && row.shown) await page.act(SHOWS_STATUE);
    },
  });
  const open = async () =>
    driven(await openDesktop(browser, { saved: opened }));
  let page = await open();
  await page.shrinkStatue();
  if (row.large && /^a new pin (at|alone)/.test(title)) {
    placePicture = await page.bringPicture(0);
    page = driven(page);
  }
  if (row.shown && /^a new pin (at|alone)/.test(title)) await page.act(TALE);
  let id = await setUp(page);
  if (title.startsWith("a Restore")) {
    page.close();
    page = await open();
    await page.restore();
  }
  if (row.overlap === "in an offer put off, the story in the file") {
    const { tourId: _none, ...tour } = page.written()!;
    page.close();
    browser = memoryDraftStores();
    opened = { file: await tourFile(tour), tour };
    page = await open();
    await page.shrinkStatue();
  }
  const states: Standing[] = [];
  let newest: Standing = new Map();
  /** The step, then a new text of its item. */
  const act = async () => {
    const placed = await step(page, id);
    if (typeof placed === "string") id = placed;
    states.push(standsAt(page));
    // Only a deleted pin has no text to edit; any other item must still stand,
    // or the edit fails the row.
    if (title === "a new pin deleted") {
      expect(standsAt(page).has(id)).toBe(false);
    } else {
      await page.retext(id, NEWEST);
    }
    newest = standsAt(page);
    states.push(newest);
  };
  type Disk = MemoryDraftStores["spaces"];
  const disks: Disk[] = [];
  /** The new key's part of the disk, once per state of it. */
  const keep = () => {
    const now: Disk = new Map(
      [...browser.spaces]
        .filter(([key]) => !oldKeys.has(key))
        .map(([key, files]) => [key, new Map(files)]),
    );
    const flat = (disk: Disk) =>
      [...disk.values()].flatMap((f) => [...f]).flat();
    const last = disks.at(-1);
    const changed =
      last === undefined ||
      flat(last).length !== flat(now).length ||
      flat(last).some((part, n) => part !== flat(now)[n]);
    if (changed) disks.push(now);
  };
  let oldKeys = new Set<string>();
  /** The save landed: the draft moves, its large files not copied yet. */
  const download = async (saved: SavedFile) => {
    oldKeys = new Set(browser.spaces.keys());
    browser.beforeChange = keep;
    browser.holdPutsOf = /^asset:/;
    await page.downloaded(saved);
  };
  let saved: SavedFile;
  if (row.overlap === "while the save builds") {
    states.push(standsAt(page));
    const building = page.save();
    await act();
    saved = await building;
    await download(saved);
  } else if (row.overlap === "while the files are copied") {
    states.push(standsAt(page));
    saved = await page.save();
    await download(saved);
    await act();
  } else {
    await act();
    page.close();
    page = await open();
    await page.decline();
    states.push(standsAt(page));
    saved = await page.save();
    await download(saved);
  }
  await flush(browser);
  keep();
  const held = disks.length - 1;
  browser.releasePuts();
  await flush(browser);
  keep();
  browser.beforeChange = null;
  page.close();
  const crashed = await Promise.all(
    disks.map(async (disk) => {
      const later = memoryDraftStores();
      for (const [key, files] of disk) later.spaces.set(key, files);
      const next = await openDesktop(later, { saved });
      if (next.offer() !== "") await next.restore();
      const got = standsAt(next);
      next.close();
      return got;
    }),
  );
  return {
    states,
    newest,
    crashed,
    copying: crashed[held]!,
    whole: crashed.at(-1)!,
  };
}

const OVERLAPS: readonly Overlap[] = [
  "while the save builds",
  "while the files are copied",
  "in an offer put off",
  "in an offer put off, the story in the file",
];

const MOVE_ROWS: readonly MoveRow[] = STORY_STEPS.flatMap((step) =>
  OVERLAPS.flatMap((overlap) =>
    [false, true].flatMap((large) =>
      [false, true].map((shown) => ({ step, overlap, large, shown })),
    ),
  ),
).filter(({ step: [title], overlap, large }) => {
  // Left out, since no creator gets there: an Undo while a save builds (the
  // page refuses it); a new item in a story with a file that no file on disk
  // has yet (refused too); and a file that holds the story already for a step
  // that needs no story, or that undoes one of an earlier visit.
  if (overlap === "while the save builds" && title.includes("undone")) {
    return false;
  }
  if (large && /^a new pin('s move| moved) into/.test(title)) return false;
  // Its item is always a plain one.
  if (large && title === "a new pin deleted") return false;
  return (
    overlap !== "in an offer put off, the story in the file" ||
    title.startsWith("a pin of the file moved")
  );
});

/** Why a crash while the large file is still copied leaves a row's newest
 *  state out of the new key; the old key has it, for the older file. */
function copyLimit(row: MoveRow): string | null {
  const [title] = row.step;
  // A save keeps the file of a picture deleted here, for an Undo.
  const kept =
    title.startsWith("a new pin alone") &&
    row.overlap === "while the files are copied";
  if (row.large && /^a new pin (at|alone)/.test(title) && !kept) {
    return "a new picture waits for its own file";
  }
  // The answer to the offer is open, so the saved file has no story yet, and
  // no use of the large file either: unless an item of it is the large one.
  const offered =
    row.overlap === "in an offer put off" && !title.startsWith("a Restore");
  return offered && row.shown && !row.large
    ? "a story waits for a file that the saved file lacks"
    : null;
}

/** The draft notes a deletion when it is made, and of a pin that no file has
 *  there is none. The file of the running save then has the pin, so until the
 *  next save a tab closed gives it back. The page itself keeps it deleted. */
const deletionLimit = ({ step: [title], overlap }: MoveRow): string | null =>
  title === "a new pin deleted" && overlap === "while the save builds"
    ? "the draft has no deletion of a pin no file had"
    : null;

/** The rows of a table: those without a limit, or those with one, which
 *  their titles name. */
const rowsOf = (
  limitOf: (row: MoveRow) => string | null,
  limited: boolean,
): [string, MoveRow][] =>
  MOVE_ROWS.flatMap((row) => {
    const limit = limitOf(row);
    if ((limit !== null) !== limited) return [];
    const item = row.large ? "the item with the large file" : "a plain item";
    const story = row.shown ? "a story shows the file" : "no story shows it";
    const known = limit === null ? "" : `; known limit: ${limit}`;
    return [[`${row.step[0]} ${row.overlap}, ${item}, ${story}${known}`, row]];
  });

describe("a step while the desktop's draft moves to the saved file", () => {
  const outcomes = new Map<MoveRow, Promise<MoveOutcome>>();
  const outcomeOf = (row: MoveRow): Promise<MoveOutcome> => {
    const outcome = outcomes.get(row) ?? moveOutcome(row);
    outcomes.set(row, outcome);
    return outcome;
  };

  /** The items that a tab closed at some moment leaves neither as they were
   *  before the step nor as after it, with the moment. */
  const strays = async (row: MoveRow): Promise<string[]> => {
    const { states, crashed } = await outcomeOf(row);
    const items = new Set(
      [...states, ...crashed].flatMap((s) => [...s.keys()]),
    );
    return crashed.flatMap((got, landed) =>
      [...items].flatMap((item) => {
        const at = JSON.stringify(got.get(item));
        return states.some((s) => JSON.stringify(s.get(item)) === at)
          ? []
          : [`${item} after ${String(landed)} write(s): ${at ?? "gone"}`];
      }),
    );
  };

  // Why: a save by download gives the draft a new key, and every record goes
  // there again, beside those of a step that comes meanwhile. An order that is
  // right for the step alone can be wrong there: the saved file has its own
  // idea of where the item stands. A tab closed at any moment must leave each
  // item as it was before the step or after it, once, in a tour that can be
  // saved (`standsAt` throws else).
  describe("a tab closed after any write loses no item", () => {
    it.concurrent.each(rowsOf(() => null, false))(
      "%s",
      async (_title, row) => {
        expect(await strays(row)).toEqual([]);
      },
      120_000,
    );
  });

  // Why: a large file takes long to copy. What does not need it must not wait
  // for it, or the newest text is missing for a creator who closes the tab
  // right after the save.
  describe("the newest text is there before the large file is copied", () => {
    const limitOf = (row: MoveRow) => deletionLimit(row) ?? copyLimit(row);
    it.concurrent.each(rowsOf(limitOf, false))(
      "%s",
      async (_title, row) => {
        const { newest, copying } = await outcomeOf(row);
        expect(copying).toEqual(newest);
      },
      120_000,
    );
    it.concurrent.fails.each(rowsOf(limitOf, true))(
      "%s",
      async (_title, row) => {
        const { newest, copying } = await outcomeOf(row);
        expect(copying).toEqual(newest);
      },
      120_000,
    );
  });

  // Why: with everything landed nothing is on its way any more, so no limit
  // of the copy excuses an older text.
  describe("the newest text is there once everything is copied", () => {
    it.concurrent.each(rowsOf(deletionLimit, false))(
      "%s",
      async (_title, row) => {
        const { newest, whole } = await outcomeOf(row);
        expect(whole).toEqual(newest);
      },
      120_000,
    );
    it.concurrent.fails.each(rowsOf(deletionLimit, true))(
      "%s",
      async (_title, row) => {
        const { newest, whole } = await outcomeOf(row);
        expect(whole).toEqual(newest);
      },
      120_000,
    );
  });
});

// --- the property -----------------------------------------------------------

type Answer = "restore" | "decline" | "discard";

type Op =
  | { readonly kind: "edit"; readonly id: "a" | "b"; readonly text: string }
  | { readonly kind: "remove"; readonly id: "a" | "b" }
  | { readonly kind: "undo" }
  | { readonly kind: "place"; readonly at: number }
  | { readonly kind: "moveStation"; readonly id: "st-a" | "st-b" }
  /** The item into the story of its station, or out of it again; a station
   *  without a story gets one first, as a step of its own. */
  | { readonly kind: "tell"; readonly id: "a" | "b" }
  /** The tab closed and the tour opened again, its offer answered - or,
   *  `later`, left standing while the steps after it work on the page. */
  | { readonly kind: "reopen"; readonly answer: Answer | "later" }
  /** A standing offer answered (nothing, when none stands). */
  | { readonly kind: "answer"; readonly answer: Answer };

/** A fault set for one step: a refused write of one record family, the
 *  next meta write refused (a Restore and a "Delete it" write the meta),
 *  or the tab closing after that many more changes landed - then the tour
 *  is opened again at once. */
type Fault =
  | { readonly kind: "none" }
  | { readonly kind: "refuse"; readonly keys: RegExp }
  | { readonly kind: "meta" }
  | { readonly kind: "crash"; readonly after: number };

/** A step: an op, its fault, and the answer to the question the op asks
 *  when it is an edit made while the draft is undecided. */
type Step = readonly [Op, Fault, Answer];

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("edit" as const),
    id: fc.constantFrom("a" as const, "b" as const),
    text: fc.constantFrom("The gate", "The well", "pin a"),
  }),
  fc.record({
    kind: fc.constant("remove" as const),
    id: fc.constantFrom("a" as const, "b" as const),
  }),
  fc.constant({ kind: "undo" as const }),
  fc.record({ kind: fc.constant("place" as const), at: fc.nat(2) }),
  fc.record({
    kind: fc.constant("moveStation" as const),
    id: fc.constantFrom("st-a" as const, "st-b" as const),
  }),
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("tell" as const),
      id: fc.constantFrom("a" as const, "b" as const),
    }),
  },
  fc.record({
    kind: fc.constant("reopen" as const),
    answer: fc.constantFrom<Answer | "later">(
      "restore",
      "decline",
      "discard",
      "later",
    ),
  }),
  fc.record({
    kind: fc.constant("answer" as const),
    answer: fc.constantFrom<Answer>("restore", "decline", "discard"),
  }),
);

const OBJECT_KEYS = /^object:/;

const faultArb: fc.Arbitrary<Fault> = fc.oneof(
  { weight: 4, arbitrary: fc.constant({ kind: "none" as const }) },
  fc.constantFrom(
    { kind: "refuse" as const, keys: OBJECT_KEYS },
    { kind: "refuse" as const, keys: /^deleted:/ },
    { kind: "refuse" as const, keys: new RegExp(`^${SETTINGS_KEY}$`) },
  ),
  fc.constant({ kind: "meta" as const }),
  fc.record({ kind: fc.constant("crash" as const), after: fc.nat(4) }),
);

/** An edit and a station move write object records: a refusal of those
 *  is drawn more often for them. */
const answerArb = fc.constantFrom<Answer>("restore", "decline", "discard");

const stepArb: fc.Arbitrary<Step> = opArb.chain((op) =>
  fc.tuple(
    fc.constant(op),
    op.kind === "edit" || op.kind === "moveStation"
      ? fc.oneof(
          {
            weight: 1,
            arbitrary: fc.constant({
              kind: "refuse" as const,
              keys: OBJECT_KEYS,
            }),
          },
          { weight: 3, arbitrary: faultArb },
        )
      : faultArb,
    answerArb,
  ),
);

/** The ops and faults every run tries first: each turns red on a draft that
 *  stops writing an id after one of its writes was refused, that removes a
 *  deleted object's record before its tombstone, or that loses a meta
 *  written by a Restore or a "Delete it"; and the sequences that once
 *  found a gap: a declined station move (or a placement's new station)
 *  lost by a later write, a refused tombstone of a station's last object,
 *  an edit at a declined station, a crash inside a station move, a station
 *  moved while the offer stands and then Restore. */
const SEEDED_PAIRS: (readonly [Op, Fault])[][] = [
  [
    [
      { kind: "edit", id: "a", text: "The gate" },
      { kind: "refuse", keys: OBJECT_KEYS },
    ],
    [{ kind: "edit", id: "a", text: "The well" }, { kind: "none" }],
  ],
  [
    [{ kind: "edit", id: "b", text: "The gate" }, { kind: "none" }],
    [
      { kind: "remove", id: "b" },
      { kind: "crash", after: 1 },
    ],
  ],
  [
    [{ kind: "edit", id: "a", text: "The gate" }, { kind: "none" }],
    [{ kind: "reopen", answer: "discard" }, { kind: "meta" }],
    [{ kind: "reopen", answer: "restore" }, { kind: "meta" }],
  ],
  [
    [{ kind: "moveStation", id: "st-b" }, { kind: "none" }],
    [{ kind: "reopen", answer: "decline" }, { kind: "none" }],
    [{ kind: "moveStation", id: "st-a" }, { kind: "none" }],
  ],
  [
    [{ kind: "place", at: 0 }, { kind: "none" }],
    [{ kind: "reopen", answer: "decline" }, { kind: "none" }],
    [
      { kind: "moveStation", id: "st-a" },
      { kind: "refuse", keys: OBJECT_KEYS },
    ],
    [{ kind: "edit", id: "a", text: "The gate" }, { kind: "none" }],
  ],
  [
    [
      { kind: "moveStation", id: "st-a" },
      { kind: "refuse", keys: /^deleted:/ },
    ],
    [
      { kind: "remove", id: "a" },
      { kind: "refuse", keys: /^deleted:/ },
    ],
  ],
  [
    [{ kind: "moveStation", id: "st-a" }, { kind: "meta" }],
    [{ kind: "reopen", answer: "decline" }, { kind: "none" }],
    [{ kind: "edit", id: "a", text: "The gate" }, { kind: "meta" }],
  ],
  [
    [
      { kind: "moveStation", id: "st-a" },
      { kind: "crash", after: 1 },
    ],
  ],
  [
    [{ kind: "moveStation", id: "st-b" }, { kind: "none" }],
    [{ kind: "reopen", answer: "decline" }, { kind: "meta" }],
    [{ kind: "remove", id: "b" }, { kind: "none" }],
    [{ kind: "undo" }, { kind: "none" }],
  ],
  [
    [
      { kind: "remove", id: "b" },
      { kind: "crash", after: 1 },
    ],
    [{ kind: "reopen", answer: "decline" }, { kind: "none" }],
    [{ kind: "edit", id: "b", text: "The gate" }, { kind: "none" }],
    [{ kind: "moveStation", id: "st-a" }, { kind: "none" }],
  ],
  [
    [{ kind: "moveStation", id: "st-b" }, { kind: "none" }],
    [{ kind: "reopen", answer: "later" }, { kind: "none" }],
    [{ kind: "moveStation", id: "st-a" }, { kind: "none" }],
    [{ kind: "answer", answer: "restore" }, { kind: "none" }],
  ],
];

/** The sequences every run tries first: an item moved into a story, out of it
 *  and back in, each cut by a crash after its first write; the ones above, each question an
 *  edit asks answered with Restore; an edit at a declined station
 *  answered with "Delete it"; a placement left offered, then a delete
 *  put off and an edit restored, both with a refused meta write. */
const SEEDED: Step[][] = [
  [
    [{ kind: "tell", id: "a" }, { kind: "none" }, "restore"],
    [{ kind: "tell", id: "a" }, { kind: "crash", after: 1 }, "restore"],
    [{ kind: "tell", id: "a" }, { kind: "crash", after: 1 }, "restore"],
    [{ kind: "undo" }, { kind: "crash", after: 1 }, "restore"],
  ],
  ...SEEDED_PAIRS.map((steps) =>
    steps.map(([op, fault]): Step => [op, fault, "restore"]),
  ),
  [
    [{ kind: "moveStation", id: "st-a" }, { kind: "none" }, "restore"],
    [{ kind: "reopen", answer: "decline" }, { kind: "none" }, "restore"],
    [{ kind: "edit", id: "a", text: "The gate" }, { kind: "none" }, "discard"],
  ],
  [
    [{ kind: "place", at: 0 }, { kind: "none" }, "restore"],
    [{ kind: "reopen", answer: "later" }, { kind: "none" }, "restore"],
    [{ kind: "remove", id: "a" }, { kind: "meta" }, "decline"],
    [{ kind: "edit", id: "b", text: "The well" }, { kind: "meta" }, "restore"],
  ],
];

/** What the op `tell` does to item `id` as it stands now; a move of an item
 *  that is gone changes nothing. */
function told(page: DraftPage, id: string): UnknownAction {
  for (const station of page.written()?.stations ?? []) {
    const [story] = tourStories(station);
    if (story?.children.some((c) => c.id === id) === true) {
      return itemMoved(id, { place: "free" });
    }
    if (!station.children.some((c) => c.id === id)) continue;
    return story === undefined
      ? tourDocumentActions.storyAdded({
          stationId: station.id,
          id: `tale-${station.id}`,
          title: "The tale",
          what: "the story",
        })
      : itemMoved(id, { place: "story", story: story.id, index: 0 });
  }
  return itemMoved(id, { place: "free" });
}

async function apply(
  page: DraftPage,
  op: Exclude<Op, { kind: "reopen" | "answer" }>,
): Promise<void> {
  switch (op.kind) {
    case "edit":
      return page.edit(op.id, op.text);
    case "remove":
      return page.remove(op.id);
    case "undo":
      await page.undo();
      return;
    case "place":
      await page.place(op.at);
      return;
    case "tell":
      return page.act(told(page, op.id));
    case "moveStation":
      return page.moveStation(op.id, {
        ...MOVED,
        lat: op.id === "st-a" ? NORTH + 0.003 : NORTH + 0.004,
      });
  }
}

const round = (x: number): number => Math.round(x * 1e9) / 1e9;

/**
 * Each object of a document as compared, by id: its station id left out (a
 * station minted again keeps its place, not its id), and its place as its
 * offset from its own station's pose in the same document, so an object
 * that followed its station compares equal to where it stood in it. With
 * `absolute`, its place as it stands, whatever its station.
 */
function objectsById(
  shape: DocumentShape,
  absolute = false,
): Map<string, string> {
  const poses = new Map(
    shape.stations.map((s) => {
      const { id, geo } = JSON.parse(s) as { id: string; geo: QrGeoPose };
      return [id, geo] as const;
    }),
  );
  const out = new Map<string, string>();
  for (const content of shape.objects) {
    const { station, geo, ...rest } = JSON.parse(content) as {
      id: string;
      station?: string;
      geo?: { lat: number; lon: number; alt?: number };
    };
    const at = station === undefined ? undefined : poses.get(station);
    const place =
      absolute || geo === undefined || at === undefined
        ? { geo }
        : {
            offset: {
              ...geo,
              lat: round(geo.lat - at.lat),
              lon: round(geo.lon - at.lon),
              alt: round((geo.alt ?? 0) - at.alt),
            },
          };
    out.set(rest.id, JSON.stringify({ ...rest, ...place }));
  }
  return out;
}

/** The opened tour's stations (`OPENED`, one per pin). */
const FILE_STATIONS = new Set(["st-a", "st-b"]);

/** Each station by key: a station of the opened tour by its id, one a
 *  placement made by its pose (a restore mints such a station again: the
 *  same place, a new id). */
function stationsByKey(shape: DocumentShape): Map<string, string> {
  return new Map(
    shape.stations.map((s) => {
      const { id, geo } = JSON.parse(s) as { id: string; geo: QrGeoPose };
      return FILE_STATIONS.has(id)
        ? ([`station:${id}`, s] as const)
        : ([`station@${JSON.stringify(geo)}`, JSON.stringify(geo)] as const);
    }),
  );
}

/**
 * Everything the draft must bring back, by key: `object:<id>` for each
 * object (as `objectsById` compares it), `told:<id>` for each item in a story
 * and each station's pose (as `stationsByKey` keys it).
 */
function entriesOf(
  shape: DocumentShape,
  absolute = false,
): Map<string, string> {
  return new Map([
    ...[...objectsById(shape, absolute)].map(
      ([id, c]) => [`object:${id}`, c] as const,
    ),
    ...shape.told.map(
      (item) =>
        [`told:${(JSON.parse(item) as { id: string }).id}`, item] as const,
    ),
    ...stationsByKey(shape),
  ]);
}

/** A station shows only while an object stands at it, so its key coming
 *  or going is not a change of its own: only its pose is. */
const isStation = (key: string): boolean => key.startsWith("station");

/**
 * What the draft must bring back, as the run goes, by `entriesOf` key. A
 * key is TAINTED while its last change came in a step that lost a write (a
 * refused one): what comes back for it is then not pinned, but the page
 * must have said a write did not land. A later change of it in a step that
 * lost none writes it whole again and untaints it. `places`: where each
 * object stood after its last change (`placesOf`). `cut`: the stations whose
 * move, or its undo, a crash left half done (`cutMoves`).
 */
interface Expected {
  entries: Map<string, string>;
  places: Map<string, string>;
  tainted: Set<string>;
  cut: Set<string>;
}

const expectedOf = (shape: DocumentShape): Expected => ({
  entries: entriesOf(shape),
  places: placesOf(shape),
  tainted: new Set(),
  cut: new Set(),
});

/** Where each object stands, by `entriesOf` key, whatever its station. */
function placesOf(shape: DocumentShape): Map<string, string> {
  return new Map(
    shape.objects.map((content) => {
      const { id, geo } = JSON.parse(content) as { id: string; geo?: unknown };
      return [`object:${id}`, JSON.stringify(geo ?? null)] as const;
    }),
  );
}

/** The key of the station `key`'s object stands at in `shape`, if any. */
function stationKeyOf(shape: DocumentShape, key: string): string | undefined {
  const object = shape.objects
    .map((o) => JSON.parse(o) as { id: string; station?: string })
    .find((o) => `object:${o.id}` === key);
  const station = shape.stations.find(
    (st) => (JSON.parse(st) as { id: string }).id === object?.station,
  );
  if (station === undefined) return undefined;
  const [stationKey] = stationsByKey({ ...shape, stations: [station] }).keys();
  return stationKey;
}

/** A step on the live page: what changed is now what the draft must hold,
 *  tainted when the step lost a write. An object changed when its record
 *  did: an object that followed its moved station was written again, so
 *  it counts as changed although its offset is not. A station that
 *  stopped showing keeps the pose the draft holds for it - unless the
 *  step lost a write: a refused tombstone of its last object brings the
 *  object back with its station, at a pose the record no longer holds (the
 *  removal took it off the record). The page said the write was refused,
 *  so that is a said loss, not a draft defect: the station is tainted.
 *  `lostRecord`: among the step's refused writes is the settings record,
 *  the only write that carries a station's pose (the codes record holds
 *  levels, and no fault refuses it). */
function follow(
  expected: Expected,
  before: DocumentShape,
  after: DocumentShape,
  lostWrite: boolean,
  lostRecord: boolean,
): void {
  const was = entriesOf(before, true);
  const stands = entriesOf(after, true);
  const now = entriesOf(after);
  const places = placesOf(after);
  // The stations first: a station moved in this step is decided before
  // its objects are read against it.
  const keys = [...new Set([...was.keys(), ...stands.keys()])].sort(
    (x, y) => Number(isStation(y)) - Number(isStation(x)),
  );
  for (const key of keys) {
    if (stands.get(key) === was.get(key)) continue;
    const content = now.get(key);
    if (content === undefined && isStation(key)) {
      if (lostWrite) expected.tainted.add(key);
      continue;
    }
    // A station showing again (an object back at it) is no change of its
    // own either: it keeps the pose the draft holds for it - unless the
    // step lost its write of the record: the record dropped the station
    // when it stopped showing, so its pose comes back only with this
    // step's write of the record, and the page said that write was
    // refused. The station is tainted.
    if (isStation(key) && !was.has(key) && expected.entries.has(key)) {
      if (lostRecord) expected.tainted.add(key);
      continue;
    }
    if (content === undefined) expected.entries.delete(key);
    else expected.entries.set(key, content);
    const place = places.get(key);
    if (place === undefined) expected.places.delete(key);
    else expected.places.set(key, place);
    if (lostWrite) expected.tainted.add(key);
    else expected.tainted.delete(key);
  }
  // A station the draft holds no pose for that shows now (its object
  // written again after the draft lost it) is held where it shows.
  for (const [key, content] of now) {
    if (isStation(key) && !expected.entries.has(key)) {
      expected.entries.set(key, content);
    }
  }
}

/** The keys to compare in a reopened document: every key either side
 *  holds, but a station only while it shows. */
function comparedKeys(
  sides: readonly Map<string, string>[],
  got: Map<string, string>,
): string[] {
  const keys = new Set(sides.flatMap((side) => [...side.keys()]));
  return [...keys, ...got.keys()].filter(
    (key, i, all) =>
      all.indexOf(key) === i && (!isStation(key) || got.has(key)),
  );
}

/** Whether `key` is not pinned in `shape`: tainted, or an object whose
 *  place is read from a tainted station (a refused settings write leaves
 *  the station's pose behind, so the object's offset from it is not
 *  pinned either; where it stands still is). */
function unpinned(
  expected: Expected,
  shape: DocumentShape,
  key: string,
): boolean {
  if (expected.tainted.has(key)) return true;
  if (isStation(key)) return false;
  const stationKey = stationKeyOf(shape, key);
  return stationKey !== undefined && expected.tainted.has(stationKey);
}

/** The stations a step moved (`before` to `after`: a move, or an undo) and a
 *  crash cut in half: in `restored` an object of theirs stands neither at its
 *  offset from before the step nor at that from after it. */
function cutMoves(
  before: DocumentShape,
  after: DocumentShape,
  restored: DocumentShape,
): string[] {
  const was = stationsByKey(before);
  const offsets = [before, after].map((shape) => entriesOf(shape));
  const now = entriesOf(restored);
  const offsetOf = (content: string | undefined) =>
    JSON.stringify(
      (JSON.parse(content ?? "{}") as { offset?: unknown }).offset ?? null,
    );
  return [...stationsByKey(after)].flatMap(([station, pose]) =>
    was.has(station) &&
    was.get(station) !== pose &&
    [...now].some(
      ([key, content]) =>
        stationKeyOf(restored, key) === station &&
        offsets.every((side) => offsetOf(side.get(key)) !== offsetOf(content)),
    )
      ? [station]
      : [],
  );
}

/**
 * Whether `key`'s object in `shape` stands at its station the way the file
 * has it there, because its record says what the file says and its station's
 * move was cut in half: the known gap "a note edited back to the file's text
 * after a half-done undo stays where it stood". The draft takes such a record
 * for no change, so the object follows its station. Allowed for exactly the
 * stations of `cut`, not in any run with a crash: an object that follows a
 * station whose move was saved whole, off the place the creator saw, stays an
 * error. `states`: what the record may hold. Goes when that row turns green.
 */
function followsCutMove(
  states: readonly Expected[],
  cut: ReadonlySet<string>,
  file: Expected,
  shape: DocumentShape,
  key: string,
): boolean {
  const station = stationKeyOf(shape, key);
  if (station === undefined || !cut.has(station)) return false;
  const inFile = file.entries.get(key);
  return (
    inFile !== undefined &&
    entriesOf(shape).get(key) === inFile &&
    states.some(
      ({ entries, places }) =>
        places.get(key) === file.places.get(key) &&
        withoutPlace(key, entries.get(key)) === withoutPlace(key, inFile),
    )
  );
}

/** A reopened page holds exactly what the draft must hold, for every key
 *  not tainted; a taint the page must have said. `file`: the opened tour. */
function holdsExpected(
  expected: Expected,
  shape: DocumentShape,
  said: boolean,
  where: string,
  file: Expected,
): void {
  const got = entriesOf(shape);
  for (const key of comparedKeys([expected.entries], got)) {
    if (unpinned(expected, shape, key)) continue;
    if (followsCutMove([expected], expected.cut, file, shape, key)) continue;
    expect(got.get(key), `${where}: ${key}`).toBe(expected.entries.get(key));
  }
  expect(
    said || expected.tainted.size === 0,
    `${where}: a write did not land and the page did not say so`,
  ).toBe(true);
}

/** An entry without the object's place: what a crash check compares. */
function withoutPlace(
  key: string,
  content: string | undefined,
): string | undefined {
  if (content === undefined || isStation(key)) return content;
  const {
    offset: _o,
    geo: _g,
    ...rest
  } = JSON.parse(content) as Record<string, unknown>;
  return JSON.stringify(rest);
}

/** After a crash in a step, an item that was there before it and after it is
 *  there once, free or in a story: a move between the two is two writes, and
 *  an item in neither is lost, one in both makes a tour no save can write. An
 *  item a refused write left behind is not held to it. */
function oncePerItem(
  expected: Expected,
  after: DocumentShape,
  shape: DocumentShape,
): void {
  const places = (entries: ReadonlyMap<string, string>, id: string) =>
    [`object:${id}`, `told:${id}`].filter((key) => entries.has(key)).length;
  const now = entriesOf(after);
  const got = entriesOf(shape);
  for (const id of ["a", "b"]) {
    if (["object", "told"].some((k) => expected.tainted.has(`${k}:${id}`))) {
      continue;
    }
    const kept = places(expected.entries, id) > 0 && places(now, id) > 0;
    if (kept) {
      expect(places(got, id), `after a crash: the places of ${id}`).toBe(1);
    }
  }
}

/** After a crash in a step, each key comes back as it was before the step
 *  or as the step left it, never as anything else: a change cut short is
 *  never half applied, and an older version never outranks a newer one (a
 *  deleted object's file text after its edit). An object's text and its place
 *  are each held to the two on their own: objects and settings are separate
 *  files, so a tab closed between them can leave an object where it stood
 *  while its station moved, or the text from after the step at the place
 *  from before it (the known gaps pinned below by "known gap: a crash inside
 *  a station move keeps each object at its station" and "known gap: a crash
 *  while undoing a Restore brings back all of it or nothing"). Its place is
 *  that before the step or that after it, never one it stood at earlier.
 *  This loosening is for the step the crash interrupted alone, and goes when
 *  those rows turn green. A
 *  step that is two changes ("Delete it", then an edit that waited for it)
 *  may also stop between them: `between` is that state, the file. */
function beforeOrAfter(
  expected: Expected,
  stepAfter: DocumentShape,
  shape: DocumentShape,
  file: Expected,
  between?: DocumentShape,
): void {
  const got = entriesOf(shape);
  const after = entriesOf(stepAfter);
  const before = expected.entries;
  const mid = between === undefined ? undefined : entriesOf(between);
  const sides = [before, after, ...(mid === undefined ? [] : [mid])];
  for (const key of comparedKeys(sides, got)) {
    if (expected.tainted.has(key)) continue;
    expect(
      sides.map((side) => withoutPlace(key, side.get(key))),
      `after a crash: ${key}`,
    ).toContain(withoutPlace(key, got.get(key)));
  }
  const places = [
    expected.places,
    placesOf(stepAfter),
    ...(between === undefined ? [] : [placesOf(between)]),
  ];
  const states = [expected, expectedOf(stepAfter)];
  for (const [key, place] of placesOf(shape)) {
    if (expected.tainted.has(key)) continue;
    if (followsCutMove(states, expected.cut, file, shape, key)) continue;
    expect(
      places.map((side) => side.get(key)),
      `after a crash: the place of ${key}`,
    ).toContain(place);
  }
}

/** Sequences and their faults per page; `DRAFT_PROPERTY_RUNS` raises it
 *  for a sweep. */
const RUNS = Number(process.env["DRAFT_PROPERTY_RUNS"] ?? 25);

/** One run of the property on one page. */
async function runSteps(open: OpenPage, steps: readonly Step[]): Promise<void> {
  const { browser, page: first, opened } = await freshPage(open);
  let page = first;
  let said = false;
  let expected = expectedOf(opened);
  const file = expectedOf(opened);
  // A crash in a station move can leave a mix the creator never saw (the
  // known gap "a crash inside a station move keeps each object at its
  // station"): in a run with a crash, the last open is held to places as
  // they stood only. Removed when that row turns green.
  let crashed = false;
  // Every version of an object the creator saw: relative to its station,
  // and as it stood.
  const held = new Set<string>();
  const heldAsItStood = new Set<string>();
  const saw = (shape: DocumentShape) => {
    for (const content of objectsById(shape).values()) held.add(content);
    for (const content of objectsById(shape, true).values())
      heldAsItStood.add(content);
  };
  // Every object not tainted was seen as it stands, its text at that place,
  // and relative to its station too (in a run with a crash the first only).
  // A tainted one is not: a refused write may leave its record behind its
  // moved station, or its old text at the new place, and the page said so.
  const neverUnseen = (
    shape: DocumentShape,
    where: string,
    relative: boolean,
  ) => {
    for (const [id, content] of objectsById(shape, true)) {
      const key = `object:${id}`;
      if (expected.tainted.has(key)) continue;
      if (followsCutMove([expected], expected.cut, file, shape, key)) continue;
      expect(heldAsItStood, `${where}: a place never held`).toContain(content);
    }
    for (const [id, content] of objectsById(shape)) {
      if (!relative || unpinned(expected, shape, `object:${id}`)) continue;
      expect(held, `${where}: a version never held`).toContain(content);
    }
  };
  saw(opened);
  /** The tab closed: the next load over the same browser. */
  const next = async (): Promise<DraftPage> => {
    said ||= page.saidNotKept();
    page = await reopen(open, browser, page);
    return page;
  };
  /** One answer to the offer, or one step on the live page, with its
   *  fault. */
  const take = async (
    op: Exclude<Op, { kind: "reopen" | "answer" }> | null,
    answer: Answer | null,
    fault: Fault,
  ): Promise<void> => {
    const before = page.shape();
    const refusedBefore = browser.refused.length;
    browser.failPutsOf = fault.kind === "refuse" ? fault.keys : null;
    browser.failMetaPuts = fault.kind === "meta" ? 1 : 0;
    browser.crashAfter = fault.kind === "crash" ? fault.after : null;
    if (answer !== null) await page[answer]();
    else if (op !== null) await apply(page, op);
    browser.failPutsOf = null;
    browser.failMetaPuts = 0;
    const lostWrite = browser.refused.length > refusedBefore;
    const lostRecord = browser.refused
      .slice(refusedBefore)
      .some((key) => key === SETTINGS_KEY);
    const after = page.shape();
    saw(after);
    if (fault.kind === "crash") {
      // The tab closed midway: whatever landed is what the next load
      // finds, and its Restore brings it back.
      const loaded = await next();
      if (loaded.offer() !== "") await loaded.restore();
      const restored = loaded.shape();
      oncePerItem(expected, after, restored);
      beforeOrAfter(
        expected,
        after,
        restored,
        file,
        answer === "discard" ? opened : undefined,
      );
      crashed = true;
      // What came back is what the draft now holds, and what the creator now
      // saw, a half-done step too; a record a refused write left behind stays
      // as it is until it is written again.
      saw(restored);
      const cut =
        op?.kind === "moveStation" || op?.kind === "undo"
          ? cutMoves(before, after, restored)
          : [];
      expected = {
        ...expected,
        entries: entriesOf(restored),
        places: placesOf(restored),
        cut: new Set([...expected.cut, ...cut]),
      };
      return;
    }
    if (answer === null) {
      follow(expected, before, after, lostWrite, lostRecord);
      return;
    }
    said ||= page.saidNotKept();
    if (answer === "restore") {
      holdsExpected(expected, after, said, "a Restore", file);
      // A refused meta leaves the work as it was to be offered again.
      expected = {
        entries: entriesOf(after),
        places: placesOf(after),
        tainted: lostWrite ? expected.tainted : new Set(),
        cut: expected.cut,
      };
    }
    // A "Delete it" that landed decides the draft and leaves the file; one
    // that did not is said, and the work stays to be offered again. "Not
    // now" keeps it.
    if (answer === "discard" && !page.undecided()) {
      // The draft is the file again, plus an edit that waited for the
      // answer and went through after it: that edit is followed like any
      // step, so a write of it the page said was refused stays tainted.
      expected = expectedOf(opened);
      follow(expected, opened, after, lostWrite, lostRecord);
    }
  };
  for (const [op, fault, asked] of steps) {
    // A reopen's own load comes first; the fault is set for its answer.
    if (op.kind === "reopen") {
      const loaded = await next();
      if (loaded.offer() === "") {
        holdsExpected(
          expected,
          loaded.shape(),
          said,
          "an open that offered nothing",
          file,
        );
        continue;
      }
      if (op.answer === "later") continue;
      await take(null, op.answer, fault);
      continue;
    }
    if (op.kind === "answer") {
      if (page.offer() !== "") await take(null, op.answer, fault);
      continue;
    }
    if (!page.undecided()) {
      await take(op, null, fault);
      continue;
    }
    // An edit while the draft is undecided is not made before the answer: nothing
    // of it is applied before, and the page asks (shows the offer).
    const before = page.shape();
    await apply(page, op);
    expect(page.shape(), "an edit applied before the answer").toEqual(before);
    // Nothing waits: the op took no step (an undo with nothing to undo).
    // The gate's count says so, not the offer: one put off with "later"
    // shows already. A page that refuses the edit has only its offer to
    // show for it.
    if (
      page.undecidedEdits === "wait"
        ? page.question().editsWaiting === 0
        : page.offer() === ""
    ) {
      continue;
    }
    // The question's answer. "Not now" and Restore drop the waiting edit
    // (Restore saying so, and the creator then makes it again); "Delete
    // it" lets it through after its own change (the order is the gate's,
    // `draft-edit-gate.test.ts`).
    if (asked === "decline") {
      await page.decline();
      expect(page.shape(), "an edit applied after Not now").toEqual(before);
      continue;
    }
    const asking = page;
    await take(null, asked, fault);
    expect(
      fault.kind === "crash" ||
        asked !== "restore" ||
        asking.undecidedEdits === "refused" ||
        asking.said().includes(DRAFT_EDIT_MAKE_AGAIN),
      "a Restore that dropped a waiting edit says so",
    ).toBe(true);
    // A "Delete it" that did not land keeps the question, the edit still
    // waiting: put off, so the next step starts with nothing waiting.
    if (fault.kind !== "crash" && page.undecided()) {
      await page.decline();
      continue;
    }
    // Made again after the Restore that dropped it, or after any answer
    // where it was refused.
    if (
      (asked === "restore" || page.undecidedEdits === "refused") &&
      fault.kind !== "crash" &&
      !page.undecided()
    ) {
      await take(op, null, { kind: "none" });
    }
  }
  const last = await next();
  if (last.offer() !== "") await last.restore();
  const restored = last.shape();
  holdsExpected(expected, restored, said, "the last open", file);
  neverUnseen(restored, "the last open", !crashed);
}

describe.each(PAGES)("the %s page's draft, a property", (name, open) => {
  // Why: a sequence the property found. A station moved, its only pin
  // deleted (the settings record drops the station, which no longer
  // shows), and the delete undone while the record's write is refused:
  // the move then lives only in that refused write. The page must say
  // so, and the next open brings the pin back at the station's pose the
  // draft holds, the file's. Pinned on its own, so the behaviour is
  // checked on every run, not only when a seed draws it.
  it("an undo whose settings write is refused: said, and the station keeps the pose the draft holds", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.moveStation("st-a", MOVED);
    await page.remove("a");
    browser.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    await page.undo();
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    const next = await reopen(open, browser, page);
    if (next.offer() !== "") await next.restore();
    expect(holds(next, "a")).toBe(true);
    const fileStation = opened.stations.find(
      (s) => (JSON.parse(s) as { id: string }).id === "st-a",
    );
    expect(fileStation).toBeDefined();
    expect(next.shape().stations).toContain(fileStation);
  }, 60_000);

  // Why: a sequence the property found. A delete made while the draft
  // was undecided waits for the answer; "Delete it" lands and lets it
  // through, and the delete's tombstone is refused. The page must say so,
  // and the pin then comes back with the file at the next open: a said
  // loss, never a silent one.
  it("a delete let through by Delete it whose tombstone is refused: said, and the pin comes back", async () => {
    const { browser, page } = await freshPage(open);
    await page.edit("a", "The gate");
    const asked = await reopen(open, browser, page);
    expect(asked.offer()).not.toBe("");
    await asked.decline();
    await asked.remove("b");
    expect(asked.offer()).not.toBe("");
    browser.failPutsOf = /^deleted:/;
    await asked.discard();
    if (asked.undecidedEdits === "refused") await asked.remove("b");
    browser.failPutsOf = null;
    expect(asked.undecided()).toBe(false);
    expect(asked.saidNotKept()).toBe(true);
    const next = await reopen(open, browser, asked);
    if (next.offer() !== "") await next.restore();
    expect(holds(next, "b")).toBe(true);
  }, 60_000);

  // Why: a sequence the property found (fast-check seed 1517864987). A
  // placement made after "Not now" waits, and its question is answered
  // with Restore while the settings write is refused. The refusal is
  // reported after the Restore said it dropped the placement; on the
  // phone that warning used to replace the line, so the creator never
  // learned the placement was not made. Both must be said. The station
  // move after it is the rest of the found sequence.
  it("a placement dropped by Restore whose settings write is refused: the drop is still said", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [{ kind: "place", at: 0 }, { kind: "none" }, "restore"],
      [{ kind: "reopen", answer: "decline" }, { kind: "none" }, "restore"],
      [
        { kind: "place", at: 0 },
        { kind: "refuse", keys: new RegExp(`^${SETTINGS_KEY}$`) },
        "restore",
      ],
      [
        { kind: "moveStation", id: "st-a" },
        { kind: "refuse", keys: OBJECT_KEYS },
        "restore",
      ],
    ]);
  }, 60_000);

  // Why: a sequence the property found (fast-check seed -1309840457, path
  // 19:2:5:6:6:7:7). A placement starts a station while the settings
  // write is refused, and a second placement joins that station: the
  // record was not written again, so the desktop's next open dropped the
  // second placement, whose own write had landed. Pinned as its steps,
  // not as the seed, which names another sequence once the arbitraries
  // change.
  it("a placement at a station whose settings write was refused comes back at the next open", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [
        { kind: "remove", id: "b" },
        { kind: "refuse", keys: OBJECT_KEYS },
        "restore",
      ],
      [
        { kind: "place", at: 0 },
        { kind: "refuse", keys: new RegExp(`^${SETTINGS_KEY}$`) },
        "restore",
      ],
      [{ kind: "place", at: 0 }, { kind: "none" }, "restore"],
      [{ kind: "moveStation", id: "st-b" }, { kind: "none" }, "restore"],
    ]);
  }, 60_000);

  // Why: undo can bring back the only pin of a moved station just as
  // the tab closes: the pin's record returns before the settings do.
  // The station's move is pinned at the end of this file; everything else
  // must hold here.
  it("a crash while undoing the last pin's deletion brings back nothing else wrong", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [
        { kind: "moveStation", id: "st-a" },
        { kind: "crash", after: 3 },
        "restore",
      ],
      [{ kind: "remove", id: "a" }, { kind: "none" }, "restore"],
      [{ kind: "undo" }, { kind: "crash", after: 1 }, "restore"],
      [
        { kind: "answer", answer: "restore" },
        { kind: "crash", after: 0 },
        "restore",
      ],
    ]);
  }, 60_000);

  // Why: a sequence the property found (fast-check seed -1155453955). What
  // comes back of the half-done undo is the known gap at the end of this
  // file; everything else must hold here. Pinned as its steps, not as the
  // seed, which names another sequence once the arbitraries change.
  it("a crash while undoing a Restore brings back nothing else wrong", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [
        { kind: "edit", id: "b", text: "The gate" },
        { kind: "none" },
        "restore",
      ],
      [
        { kind: "moveStation", id: "st-b" },
        { kind: "crash", after: 2 },
        "restore",
      ],
      [{ kind: "undo" }, { kind: "crash", after: 1 }, "restore"],
    ]);
  }, 60_000);

  // Why: a sequence the property found (fast-check seed 3003). Where the note
  // stands at the end is the known gap at the end of this file; everything
  // else must hold here.
  it("a note edited back to the file's text after a half-done undo brings back nothing else wrong", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [
        { kind: "edit", id: "a", text: "The gate" },
        { kind: "refuse", keys: OBJECT_KEYS },
        "restore",
      ],
      [{ kind: "moveStation", id: "st-a" }, { kind: "none" }, "restore"],
      [{ kind: "undo" }, { kind: "crash", after: 1 }, "restore"],
      [
        { kind: "edit", id: "a", text: "pin a" },
        { kind: "crash", after: 1 },
        "restore",
      ],
      [
        { kind: "edit", id: "a", text: "The gate" },
        { kind: "none" },
        "restore",
      ],
    ]);
  }, 60_000);

  // Why: the row above lets a note follow its station where that station's
  // own move was cut. A crash at any other step must not open that door: here
  // the move was saved whole, and the note has to come back where it stood.
  it("a note edited back to the file's text stays where it stood when its station's move was saved whole, whatever else was cut", async () => {
    expect.hasAssertions();
    await runSteps(open, [
      [
        { kind: "edit", id: "a", text: "The gate" },
        { kind: "none" },
        "restore",
      ],
      [{ kind: "moveStation", id: "st-a" }, { kind: "none" }, "restore"],
      [
        { kind: "edit", id: "b", text: "The well" },
        { kind: "crash", after: 1 },
        "restore",
      ],
      [{ kind: "edit", id: "a", text: "pin a" }, { kind: "none" }, "restore"],
    ]);
  }, 60_000);

  it("for random steps with faults and crashes, every reopen brings back what the draft must hold", async () => {
    // Why this test matters: the rows pin each behaviour alone; the
    // composed sequences (an edit after a refused write of the same
    // object, a delete cut short by a crash, a Restore or "Delete it"
    // whose meta write is refused, a reopen in the middle) are where two
    // drafts' rules drift. What must hold on both pages: every reopen
    // brings back, per object and for the stations, exactly what the last
    // change of it left - unless a write of that change was refused, which
    // the page must then have said; a crash leaves each as it was before
    // the step or after it (an object's text and its place each on its own);
    // and nothing else comes back the creator never saw. What a half-done
    // station move may bring back later: `followsCutMove`. An item moved
    // into or out of a story is in one of the two after a crash, never in
    // both or neither (`oncePerItem`).
    expect.hasAssertions();
    await fc.assert(
      fc.asyncProperty(
        fc.array(stepArb, { minLength: 1, maxLength: 6 }),
        (steps) => runSteps(open, steps),
      ),
      { numRuns: RUNS, examples: SEEDED.map((steps) => [steps]) },
    );
  }, 600_000);

  // Why: "Not now" keeps the work for the next open, a moved station
  // among it, and is for looking only: another station's move made then
  // waits for the answer, asked again. Restore brings the declined move
  // back and drops the waiting one, saying so; made again it lands beside
  // the declined one, both kept by the next open - never the file's pose
  // written over the declined one, which would bring its object back off
  // its station.
  it("after Not now, another station's move waits, Restore keeps the declined move and drops the waiting one", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.moveStation("st-b", { ...MOVED, lat: NORTH + 0.004 });
    const moved = page.shape();
    const offered = await reopen(open, browser, page);
    await offered.decline();
    await offered.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    expect(offered.shape()).toEqual(opened);
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    expect(offered.shape(), "the waiting move dropped").toEqual(moved);
    saysDropped(offered);
    await offered.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    const both = offered.shape();
    expect(objectsById(both).get("b")).toBe(objectsById(moved).get("b"));
    expect(stationsByKey(both).get("station:st-a")).toBe(
      JSON.stringify({ id: "st-a", geo: { ...MOVED, lat: NORTH + 0.003 } }),
    );
    const next = await reopen(open, browser, offered);
    await next.restore();
    expect(entriesOf(next.shape())).toEqual(entriesOf(both));
  }, 60_000);

  // Why: an item a recorded frame moves into a story is part of that
  // frame's change, named with it (`movedIds`); counted again as a thing
  // placed, the offer and the restore's line would count one change twice.
  // A new item moved into a story of a station the tour carries, whose own
  // record outlived the move (its removal broke), is the case: the desktop
  // already left such an id out of its counts.
  it("a new item moved into a station's story, its record left behind, is counted with that station, not as a thing placed", async () => {
    const { browser, page } = await freshPage(open);
    const placed = await page.place(0);
    await page.act(
      tourDocumentActions.storyAdded({
        stationId: "st-a",
        id: "tale",
        title: "The tale",
        what: "the story",
      }),
    );
    await page.act(
      tourDocumentActions.childMoved({
        id: placed,
        to: { place: "station", station: "st-a" },
        what: "the move to the station",
      }),
    );
    browser.failRemoveOf.add(`object:${placed}`);
    await page.act(
      tourDocumentActions.childMoved({
        id: placed,
        to: { place: "story", story: "tale", index: 0 },
        what: "the move",
      }),
    );
    browser.failRemoveOf.clear();
    const next = await reopen(open, browser, page);
    expect(next.offer()).not.toMatch(/placed/);
    await next.restore();
    expect(next.said()).not.toMatch(/placed/);
  }, 60_000);

  // Why: a placement may start a station of its own, which the settings
  // record holds whole while its object's record names it. After "Not
  // now" a station move waits for the answer; Restore brings that station
  // back (and drops the move), so the next open still finds the
  // placement's station and never drops the object that names it.
  it("after Not now, a station move waits for Restore and keeps the station a placement started", async () => {
    const { browser, page } = await freshPage(open);
    await page.place(0);
    const placed = page.shape();
    const offered = await reopen(open, browser, page);
    await offered.decline();
    await offered.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    saysDropped(offered);
    const next = await reopen(open, browser, offered);
    await next.restore();
    const added = [...objectsById(placed).keys()].filter(
      (id) => id !== "a" && id !== "b",
    );
    expect(added).toHaveLength(1);
    expect(objectsById(next.shape()).get(added[0]!)).toBe(
      objectsById(placed).get(added[0]!),
    );
  }, 60_000);

  // Why: the offer stands until it is answered, and the creator may move
  // a station meanwhile. The move waits for the answer: Restore puts back
  // every offered pose and drops the move, saying so; made again it lands
  // on top - the moved station where the creator put it, every other the
  // draft's, its objects at their offsets from it.
  it("while the offer stands, a station move waits, Restore keeps the offered move and drops the waiting one", async () => {
    const { browser, page, opened } = await freshPage(open);
    await page.moveStation("st-b", { ...MOVED, lat: NORTH + 0.004 });
    const moved = page.shape();
    const offered = await reopen(open, browser, page);
    expect(offered.offer()).not.toBe("");
    await offered.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    expect(offered.shape()).toEqual(opened);
    await offered.restore();
    expect(offered.shape(), "the waiting move dropped").toEqual(moved);
    saysDropped(offered);
    await offered.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    const shape = offered.shape();
    expect(stationsByKey(shape).get("station:st-b")).toBe(
      stationsByKey(moved).get("station:st-b"),
    );
    expect(objectsById(shape).get("b")).toBe(objectsById(moved).get("b"));
    expect(stationsByKey(shape).get("station:st-a")).toBe(
      JSON.stringify({ id: "st-a", geo: { ...MOVED, lat: NORTH + 0.003 } }),
    );
  }, 60_000);

  // Why: after "Not now" a moved station is undecided, and an edit of an
  // object at it waits for the answer instead of being written where the
  // page shows it (at the file's pose of its station). Restore brings the
  // moved station back and drops the edit, saying so; made again it lands
  // at the moved station, so the object keeps its offset from its station
  // across the next open.
  it("after Not now, an edit of a moved station's object waits, is dropped by Restore, and made again keeps it at its station", async () => {
    const { browser, page } = await freshPage(open);
    await page.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
    const offered = await reopen(open, browser, page);
    await offered.decline();
    await offered.edit("a", "The gate");
    expect(offered.offer()).not.toBe("");
    await offered.restore();
    expect(captionIn(offered.shape(), "a")).not.toBe("The gate");
    saysDropped(offered);
    await offered.edit("a", "The gate");
    const next = await reopen(open, browser, offered);
    await next.restore();
    const shape = next.shape();
    expect(entriesOf(shape).get("object:a")).toBe(
      entriesOf(offered.shape()).get("object:a"),
    );
    expect(entriesOf(shape).get("object:a")).toContain('"The gate"');
  }, 60_000);

  // Why: a station move writes its objects' records and the settings
  // record one by one, so a tab closed between them brings an object back
  // where it stood while its station moved: a mix the creator never saw
  // (both pages, a crash after the first landed change). A known gap,
  // pinned so it is not forgotten: this turns red (an unexpected pass)
  // once a move's records land together, and then the crash check above
  // can compare places too.
  it.fails(
    "known gap: a crash inside a station move keeps each object at its station",
    async () => {
      const { browser, page, opened } = await freshPage(open);
      browser.crashAfter = 1;
      await page.moveStation("st-b", { ...MOVED, lat: NORTH + 0.004 });
      const after = page.shape();
      const next = await reopen(open, browser, page);
      if (next.offer() !== "") await next.restore();
      const places = (shape: DocumentShape) =>
        JSON.stringify([...objectsById(shape)]);
      expect([places(opened), places(after)]).toContain(places(next.shape()));
    },
    60_000,
  );

  // Why: deleting a moved station's only pin drops the station from the
  // settings record, so its move lives on only in the undo history. An undo
  // that took the pin's tombstone away before the settings land would, for a
  // tab closed between the two, bring the pin back with its station at the
  // file's pose, the creator's move gone without a word.
  it("a crash while undoing the last pin's deletion keeps its station's move", async () => {
    let whole = false;
    for (let landed = 0; !whole; landed += 1) {
      const { browser, page } = await freshPage(open);
      await page.moveStation("st-a", { ...MOVED, lat: NORTH + 0.004 });
      const moved = stationsByKey(page.shape()).get("station:st-a");
      await page.remove("a");
      const from = browser.log.length;
      browser.crashAfter = landed;
      await page.act(UNDONE);
      whole = browser.log.length - from < landed;
      const next = await reopen(open, browser, page);
      if (next.offer() !== "") await next.restore();
      // Before the undo the station is not there, after it as it was moved.
      expect(
        whole ? [moved] : [undefined, moved],
        `after ${String(landed)} write(s)`,
      ).toContain(stationsByKey(next.shape()).get("station:st-a"));
    }
  }, 60_000);

  // Why this test matters: a creator restores an edited note of a moved
  // station, undoes the Restore, and the tab closes midway. The next open
  // offers the note with the text from after the undo at the place from
  // before it: nothing is lost, but the creator never saw the two together.
  // The cause: objects and settings are separate files, and the undo wrote
  // the note's and not yet the station's. A known gap of the desktop editor
  // (the phone's undo does not take back a Restore, so there it holds),
  // pinned so it is not forgotten: this turns red (an unexpected pass) once
  // a step's records land together, and then `beforeOrAfter` compares text
  // and place as one.
  const heldOnThePhone = name === "phone" ? it : it.fails;
  heldOnThePhone(
    "known gap: a crash while undoing a Restore brings back all of it or nothing",
    async () => {
      const { browser, page } = await freshPage(open);
      await page.edit("b", "The gate");
      await page.moveStation("st-b", { ...MOVED, lat: NORTH + 0.004 });
      const next = await reopen(open, browser, page);
      await next.restore();
      const before = next.shape();
      browser.crashAfter = 1;
      await next.undo();
      const after = next.shape();
      const last = await reopen(open, browser, next);
      if (last.offer() !== "") await last.restore();
      const asItStands = (shape: DocumentShape) =>
        objectsById(shape, true).get("b");
      expect([asItStands(before), asItStands(after)]).toContain(
        asItStands(last.shape()),
      );
    },
    60_000,
  );

  // Why this test matters: an undo of a station's move was cut by a closed
  // tab, so the creator sees the note at its old place and its station at the
  // new one, and works on. When the note's text goes back to the file's, its
  // record says what the file says, and the draft takes that for no change:
  // the next open puts the note at its moved station, away from where the
  // creator last saw it. Nothing but the place is wrong. The cause is the same
  // as above: the undo's two files did not land together. Not repaired by
  // keeping such a record: an unedited note whose undo is cut would then come
  // back as that mix, and comes back whole today. A known gap, pinned so it is
  // not forgotten: this turns red (an unexpected pass) once a step's records
  // land together, and then `followsCutMove` goes.
  it.fails(
    "known gap: a note edited back to the file's text after a half-done undo stays where it stood",
    async () => {
      const { browser, page } = await freshPage(open);
      await page.edit("a", "The gate");
      await page.moveStation("st-a", { ...MOVED, lat: NORTH + 0.003 });
      browser.crashAfter = 1;
      await page.undo();
      const next = await reopen(open, browser, page);
      await next.restore();
      await next.edit("a", "pin a");
      const seen = placesOf(next.shape()).get("object:a");
      const last = await reopen(open, browser, next);
      if (last.offer() !== "") await last.restore();
      expect(placesOf(last.shape()).get("object:a")).toBe(seen);
    },
    60_000,
  );

  // Why this test matters: a station was moved, and the deletion of its note
  // was refused by the disk (the page said so), so the note's record from the
  // move stays there. Both steps are then undone. An undo that took only the
  // tombstone away would leave that record, and the next open would show the
  // station back at its old place and the note at the place the creator undid.
  it("a note whose refused deletion was undone follows the undo of its station's move", async () => {
    const { browser, page } = await freshPage(open);
    await page.moveStation("st-b", { ...MOVED, lat: NORTH + 0.004 });
    browser.failPutsOf = /^deleted:/;
    await page.remove("b");
    browser.failPutsOf = null;
    expect(page.saidNotKept()).toBe(true);
    await page.undo();
    await page.undo();
    const seen = placesOf(page.shape()).get("object:b");
    const last = await reopen(open, browser, page);
    if (last.offer() !== "") await last.restore();
    expect(placesOf(last.shape()).get("object:b")).toBe(seen);
  }, 60_000);
});
