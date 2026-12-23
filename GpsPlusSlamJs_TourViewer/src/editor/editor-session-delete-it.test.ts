/**
 * "Delete it" after a Restore that broke off, with the real session, draft
 * and question.
 *
 * Why this suite matters: a Restore that throws can leave a part of the
 * earlier work in the tour. The author then throws that work away; if the
 * part stayed, the next autosave would write into their file what they had
 * just deleted, unsaid. So after "Delete it" the tour is the opened one
 * again, whatever part had come back, and nothing brings the work back
 * later: no undo, no redo, no reopen.
 */
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { readStoredEntryBytes } from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourAsset,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changeCount, manifestToWrite } from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import { openTourFile } from "../tour-session.js";
import { editorStore } from "../test-support/editor-store.js";
import {
  freeLocks,
  memoryDraftStores,
  type MemoryDraftStores,
} from "../test-support/memory-draft-stores.js";
import { tourOf } from "../test-support/tour-of.js";
import { createDraftOffer } from "./draft-offer.js";
import { createEditorDraft, type EditorDraft } from "./editor-draft.js";
import { createEditorSession, type EditorSession } from "./editor-session.js";

const K = "local-file:00000000000000000000000000000011";
const VOICE = "a".repeat(64);
const WAV: TourAsset = {
  id: VOICE,
  path: `content/${VOICE}.wav`,
  kind: "audio",
};
const OPUS = `content/${VOICE}.opus`;
const AT = "2026-11-07T00:00:00.000Z";

const spot = (lat: number) => ({
  lat,
  lon: 9.05,
  alt: 340,
  rotation: [0, 0, 0, 1] as [number, number, number, number],
});
const essay = (id: string, lat: number, voice = false): TourObject => ({
  id,
  kind: "longText",
  view: "reading",
  title: `Essay ${id}`,
  body: "The mill turned all day.",
  createdAtIso: AT,
  geo: spot(lat),
  ...(voice ? { narration: { audio: VOICE, synthetic: false } } : {}),
});
const PHOTO: TourObject = {
  id: "p1",
  kind: "picture",
  view: "plane",
  image: "p1",
  widthM: 1,
  imageAsset: {
    id: "p1",
    path: "content/p1.jpg",
    kind: "image",
    width: 4,
    height: 3,
  },
  createdAtIso: AT,
  geo: spot(48.5208),
};

const MANIFEST = parseTourManifest(
  JSON.parse(
    serializeTourManifest(
      tourOf([essay("t1", 48.52, true), essay("t2", 48.5204), PHOTO], {
        assets: [WAV],
      }),
    ),
  ),
);

async function openedTour() {
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(MANIFEST) },
    { path: WAV.path, data: "RIFF-voice" },
    { path: "content/p1.jpg", data: "photo-bytes" },
  ]);
  return openTourFile(new File([zip], "tour.zip", { type: "application/zip" }));
}
type Session = Awaited<ReturnType<typeof openedTour>>;

const draftOf = (stores: MemoryDraftStores): EditorDraft =>
  createEditorDraft({
    openStore: stores.open,
    holdLock: freeLocks,
    noBackup: () => undefined,
  });

function editorOf(session: Session, draft: EditorDraft) {
  const store = editorStore();
  const editor = createEditorSession({
    session,
    manifest: MANIFEST,
    levels: new Map(),
    store,
    draft: draft.writes(),
  });
  return { editor, store };
}

/** What an earlier visit left on the device: an edited text, two deletes
 *  (one a photo's), new details, a moved station and a smaller voice. */
async function earlierWork(session: Session): Promise<MemoryDraftStores> {
  const stores = memoryDraftStores();
  const draft = draftOf(stores);
  await draft.open(K, MANIFEST);
  const { editor } = editorOf(session, draft);
  editor.editBlockField("t1", "title", "Earlier title");
  editor.remove("t2");
  editor.remove("p1");
  editor.setDetails({ ...editor.details(), name: "Earlier tour" });
  const station = MANIFEST.stations[0]!;
  editor.moveStation(station.id, { ...station.geo, lat: 48.5201 });
  await editor.swapAsset(VOICE, { blob: new Blob(["OggS"]), path: OPUS });
  await draft.idle();
  draft.close();
  return stores;
}

/** The tour opened again with that work undecided, wired as the page does.
 *  `failAt` lists after how many changes of the document each Restore in
 *  turn breaks off. */
async function asked(session: Session, stores: MemoryDraftStores) {
  const draft = draftOf(stores);
  const { offer } = await draft.open(K, MANIFEST);
  if (offer === null) throw new Error("nothing offered");
  const { editor, store } = editorOf(session, draft);
  const doc = () => store.getState().tourDocument;
  let left: number | null = null;
  let seen = doc();
  store.subscribe(() => {
    if (doc() === seen) return;
    seen = doc();
    if (left === null) return;
    left -= 1;
    if (left > 0) return;
    left = null;
    throw new Error("no room");
  });
  store.dispatch(tourDraftActions.readStarted());
  const said: string[] = [];
  const changes: number[] = [];
  const answers = createDraftOffer({
    store,
    question: selectTourDraft(store.getState()).generation,
    text: offer.text,
    render: () => undefined,
    say: (text) => said.push(text),
    current: () => true,
    restore: () => {
      const applied = editor.restore(offer);
      draft.restored();
      return { count: applied.changed + applied.deleted, line: "Restored" };
    },
    takeBack: () => editor.takeBackRestore(),
    takenBack: ({ smallerKept }) => (smallerKept ? "Back, but" : "Back"),
    takeBackFailed: "Not back",
    discard: () => draft.discard(),
    discardFailed: "Not deleted",
    restoreFailed: "Not restored",
    changed: (count) => changes.push(count),
  });
  const opened = manifestToWrite(doc());
  return {
    draft,
    editor,
    store,
    answers,
    said,
    changes,
    opened,
    doc,
    status: () => selectTourDraft(store.getState()),
    now: () => manifestToWrite(doc()),
    /** The next Restore throws at its `n`-th change of the document. */
    restoreBreaksAt(n: number): void {
      left = n;
      answers.restore();
      expect(left).toBeNull();
      expect(selectTourDraft(store.getState()).failed).toBe("restore");
    },
    /** The document's next change throws, once. */
    nextChangeThrows(): void {
      left = 1;
    },
  };
}

async function reopened(stores: MemoryDraftStores, manifest = MANIFEST) {
  const draft = draftOf(stores);
  const { offer } = await draft.open(K, manifest);
  await draft.idle();
  draft.close();
  return offer;
}

async function written(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = (path: string) =>
    new TextDecoder().decode(readStoredEntryBytes(bytes, path));
  return { tour: parseTourManifest(JSON.parse(text("tour.json"))), text };
}

const contentOf = (tour: TourManifest | null) => tour?.stations;

/** Nothing the visitor can press brings the deleted work back. */
function expectNoWayBack(editor: EditorSession): void {
  expect(editor.undo()).toEqual({ kind: "nothing" });
  expect(editor.redo()).toEqual({ kind: "nothing" });
}

describe("Delete it after a Restore that broke off", () => {
  beforeEach(() => {
    // Each broken Restore is logged for the developer.
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Why: the part that came back is unsaid, unsaved work. It must be gone
  // from the tour, its history, the file the next save writes and the
  // draft, whether the Restore broke before or after the smaller file came,
  // and however often it was tried.
  it.each([
    ["at its first change", [1]],
    ["at the smaller file, its last change", [2]],
    ["twice", [2, 1]],
    ["twice, later the second time", [1, 2]],
  ])("the tour is as it was opened: broken %s", async (_when, breaks) => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    for (const n of breaks) p.restoreBreaksAt(n);
    expect(p.now()).not.toEqual(p.opened);

    await p.answers.deleteIt();

    expect(p.now()).toEqual(p.opened);
    expect(changeCount(p.doc())).toBe(0);
    expect(p.said).toEqual(["Back"]);
    expect(p.changes).toEqual([1]);
    expect(p.status()).toMatchObject({ status: "none", deleting: false });
    expect(p.store.draftGate.holding()).toBe(false);
    expectNoWayBack(p.editor);
    const file = await written((await p.editor.save({ keepScan: false })).blob);
    expect(contentOf(file.tour)).toEqual(contentOf(MANIFEST));
    expect(file.tour.title).toBe(MANIFEST.title);
    expect(file.text(WAV.path)).toBe("RIFF-voice");

    await p.draft.idle();
    p.draft.close();
    expect(await reopened(stores)).toBeNull();
    await session.close();
  });

  // Why: with nothing left in the tour there is nothing to take back or to
  // tell, and an edit made afterwards is the visitor's own: its undo takes
  // back that edit alone.
  it("an edit made afterwards is kept, and its undo stops at the opened tour", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(1);
    await p.answers.deleteIt();
    p.editor.editBlockField("t1", "title", "New title");
    await p.draft.idle();
    p.editor.undo();
    expect(p.now()).toEqual(p.opened);
    expect(p.editor.undo()).toEqual({ kind: "nothing" });
    p.editor.redo();
    await p.draft.idle();
    p.draft.close();
    const offer = await reopened(stores);
    expect(offer?.objects).toEqual([
      expect.objectContaining({ id: "t1", title: "New title" }),
    ]);
    expect(offer?.deleted).toEqual([]);
    expect(offer?.settings).toBeUndefined();
    await session.close();
  });

  // Why: Save passes while the question is open, so the file can hold the
  // part that came back. The tour must still go back - a deleted photo with
  // its picture too - as unsaved work the next save writes.
  it("a save in between: the tour goes back, and the next save writes it so", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(1);
    const first = await p.editor.save({ keepScan: false, inPlace: true });
    const between = await written(first.blob);
    expect(between.tour.title).toBe("Earlier tour");
    p.draft.writes().built(between.tour);
    p.draft.writes().landed(between.tour, K, first.wrote);

    await p.answers.deleteIt();

    expect(contentOf(p.now())).toEqual(contentOf(p.opened));
    expect(p.now()?.title).toBe(p.opened?.title);
    expect(changeCount(p.doc())).toBeGreaterThan(0);
    expect(p.changes).toEqual([1]);
    expectNoWayBack(p.editor);
    const next = await p.editor.save({ keepScan: false, inPlace: true });
    const file = await written(next.blob);
    expect(contentOf(file.tour)).toEqual(contentOf(MANIFEST));
    expect(file.text("content/p1.jpg")).toBe("photo-bytes");
    expect(file.text(WAV.path)).toBe("RIFF-voice");
    p.draft.writes().built(file.tour);
    p.draft.writes().landed(file.tour, K, next.wrote);
    await p.draft.idle();
    p.draft.close();
    expect(await reopened(stores, file.tour)).toBeNull();
    await session.close();
  });

  // Why: a save writes over the file the original voice was in. Taking the
  // smaller one's record back would name a file nobody holds, and every
  // later save would fail; it stays, and the page says so.
  it("a smaller file saved in between stays, and is said", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(2);
    await p.editor.save({ keepScan: false });
    await p.answers.deleteIt();
    expect(p.said).toEqual(["Back, but"]);
    expect(contentOf(p.now())).toEqual(contentOf(p.opened));
    const file = await written((await p.editor.save({ keepScan: false })).blob);
    expect(file.text(OPUS)).toBe("OggS");
    await session.close();
  });

  // Why: undo waits while a save runs, since the save lands its own state.
  // Taking back waits for the same reason, the tour closed to edits.
  it("waits for a save that is still running", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(1);
    const saving = p.editor.save({ keepScan: false });
    await p.answers.deleteIt();
    await saving;
    expect(contentOf(p.now())).toEqual(contentOf(p.opened));
    expectNoWayBack(p.editor);
    await session.close();
  });

  // Why: a deletion that failed leaves the choice open. Restore must still
  // find all of the work, and the tour must not change under the question.
  it("a deletion that fails takes nothing back, and the draft stays whole", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(1);
    await p.draft.idle();
    const half = p.doc();
    stores.failPutsOf = /^meta$/;
    await p.answers.deleteIt();
    stores.failPutsOf = null;
    expect(p.doc()).toBe(half);
    expect(p.status()).toMatchObject({ status: "offered", failed: "delete" });
    expect(p.store.draftGate.holding()).toBe(true);
    expect([p.said, p.changes]).toEqual([[], []]);
    await p.draft.idle();
    p.draft.close();
    const offer = await reopened(stores);
    expect(offer?.objects.map((o) => o.id)).toEqual(["t1"]);
    expect([...(offer?.deleted ?? [])].sort()).toEqual(["p1", "t2"]);
    expect(offer?.settings?.details?.title).toBe("Earlier tour");
    expect(offer?.files).toHaveLength(1);
    await session.close();
  });

  // Why: the draft is gone by then, so the question cannot stay. A throw
  // must be told, and must not leave the tour closed to edits for good.
  it("says so when the tour could not be taken back, and opens the tour", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    p.restoreBreaksAt(1);
    p.nextChangeThrows();
    await p.answers.deleteIt();
    expect(p.said).toEqual(["Not back"]);
    // Drawn again, and not written into the file by itself.
    expect(p.changes).toEqual([0]);
    expect(p.status()).toMatchObject({ status: "none", deleting: false });
    expect(p.store.draftGate.holding()).toBe(false);
    expect(p.editor.editBlockField("t1", "title", "Mine")).toEqual({
      kind: "edited",
    });
    await session.close();
  });

  // Why: a Restore can also break off after the document took everything,
  // while it puts its files on the shelf. A card left there would offer the
  // deleted file for use in the tour again.
  it("a file brought in goes from the tour and the shelf", async () => {
    const session = await openedTour();
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K, MANIFEST);
    await editorOf(session, draft).editor.editNarration("t2", {
      kind: "voice",
      file: new Blob(["RIFF-second"]),
      fileName: "second.wav",
    });
    await draft.idle();
    draft.close();
    const p = await asked(session, stores);
    const cards = () => Object.keys(p.store.getState().assetShelf.entries);
    const before = cards();
    let broken = false;
    p.store.subscribe(() => {
      if (broken || cards().length === before.length) return;
      broken = true;
      throw new Error("no room");
    });
    p.answers.restore();
    expect(cards()).toHaveLength(before.length + 1);
    await p.answers.deleteIt();
    expect(cards()).toEqual(before);
    expect(p.now()).toEqual(p.opened);
    expect(p.doc().addedAssets).toEqual([]);
    await p.draft.idle();
    p.draft.close();
    expect(await reopened(stores)).toBeNull();
    await session.close();
  });

  // Why: with no Restore before it nothing came back: no line, no change.
  it("says and changes nothing when no Restore had broken off", async () => {
    const session = await openedTour();
    const stores = await earlierWork(session);
    const p = await asked(session, stores);
    const before = p.doc();
    await p.answers.deleteIt();
    expect(p.doc()).toBe(before);
    expect([p.said, p.changes]).toEqual([[], []]);
    await session.close();
  });
});
