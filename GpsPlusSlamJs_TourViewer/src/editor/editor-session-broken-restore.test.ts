/**
 * A Restore that broke off, with the real session, draft and question.
 *
 * Why this suite matters: a Restore that throws can leave a part of the
 * earlier work in the open tour. Nobody asked for that half tour, so it must
 * reach neither the file nor the draft: every write of the tour is refused,
 * the draft on the device is not touched, and after a reload the whole
 * choice is there again. The tour of these tests holds the hard case, a
 * photo that was made smaller and then deleted. A Restore that came through
 * is one step: after a save its undo must still have every byte it needs.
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

import { manifestToWrite } from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import { openTourFile } from "../tour-session.js";
import { editorStore } from "../test-support/editor-store.js";
import {
  freeLocks,
  memoryDraftStores,
  type MemoryDraftStores,
} from "../test-support/memory-draft-stores.js";
import { tourOf } from "../test-support/tour-of.js";
import { createDraftOffer, type DraftOfferView } from "./draft-offer.js";
import {
  createEditorDraft,
  type EditorDraft,
  type EditorDraftOffer,
} from "./editor-draft.js";
import { createEditorSession } from "./editor-session.js";

const K = "local-file:00000000000000000000000000000011";
const K2 = "local-file:00000000000000000000000000000012";
const VOICE = "a".repeat(64);
const WAV: TourAsset = {
  id: VOICE,
  path: `content/${VOICE}.wav`,
  kind: "audio",
};
const PICTURE: TourAsset = {
  id: "p1",
  path: "content/p1.jpg",
  kind: "image",
  width: 4,
  height: 3,
};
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
  imageAsset: PICTURE,
  createdAtIso: AT,
  geo: spot(48.5208),
};

const MANIFEST = parseTourManifest(
  JSON.parse(
    serializeTourManifest(
      tourOf(
        [
          essay("t1", 48.52, true),
          essay("t2", 48.5204),
          essay("t3", 48.5206),
          PHOTO,
        ],
        { assets: [WAV, PICTURE] },
      ),
    ),
  ),
);

async function openedTour() {
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(MANIFEST) },
    { path: WAV.path, data: "RIFF-voice" },
    { path: PICTURE.path, data: "photo-bytes" },
    { path: "session.json", data: '{"version":1}' },
    { path: "actions/000001.json", data: '[{"type":"gps"}]' },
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

/** What an earlier visit left on the device: an edited text, a deleted
 *  one, a photo made smaller and then deleted, a smaller voice, a voice
 *  brought in, new details and a moved station. */
async function earlierWork(session: Session): Promise<MemoryDraftStores> {
  const stores = memoryDraftStores();
  const draft = draftOf(stores);
  await draft.open(K, MANIFEST);
  const { editor } = editorOf(session, draft);
  editor.editBlockField("t1", "title", "Earlier title");
  editor.remove("t2");
  expect(
    await editor.swapAsset("p1", {
      blob: new Blob(["webp"]),
      path: "content/p1.webp",
      width: 2,
      height: 2,
    }),
  ).toMatchObject({ kind: "swapped" });
  editor.remove("p1");
  expect(
    await editor.swapAsset(VOICE, {
      blob: new Blob(["OggS"]),
      path: `content/${VOICE}.opus`,
    }),
  ).toMatchObject({ kind: "swapped" });
  expect(
    await editor.editNarration("t3", {
      kind: "voice",
      file: new Blob(["RIFF-second"]),
      fileName: "second.wav",
    }),
  ).toMatchObject({ kind: "edited" });
  editor.setDetails({ ...editor.details(), name: "Earlier tour" });
  const station = MANIFEST.stations[0]!;
  editor.moveStation(station.id, { ...station.geo, lat: 48.5201 });
  await draft.idle();
  draft.close();
  return stores;
}

/** An offer with every byte of it, to compare. */
async function wholeOffer(offer: EditorDraftOffer | null) {
  if (offer === null) return null;
  const { files, pictures, ...rest } = offer;
  return {
    ...rest,
    pictures: await Promise.all(
      [...(pictures ?? [])].map(async ([id, blob]) => [id, await blob.text()]),
    ),
    files: await Promise.all(
      (files ?? []).map(async ({ blob, original, ...file }) => ({
        ...file,
        bytes: await blob.text(),
        original: original?.asset,
        originalBytes: await original?.blob?.text(),
      })),
    ),
  };
}

/** Everything the device holds, as text. */
async function onDevice(stores: MemoryDraftStores) {
  const all: Record<string, string> = {};
  for (const [space, files] of stores.spaces) {
    for (const [key, data] of files) {
      all[`${space} ${key}`] =
        typeof data === "string" ? data : await data.text();
    }
  }
  return all;
}

/** Where a Restore breaks off: at the n-th change of the document, or once
 *  all came through, as the first restored file is put on the shelf. */
type Break = number | "shelf";
const BREAKS: readonly (readonly [string, Break])[] = [
  ["at its first change", 1],
  ["at the first smaller file", 2],
  ["at the second smaller file", 3],
  ["at the shelf", "shelf"],
];

/** The tour opened with that work undecided, wired as the page does. */
async function asked(session: Session, stores: MemoryDraftStores) {
  const draft = draftOf(stores);
  const { offer } = await draft.open(K, MANIFEST);
  if (offer === null) throw new Error("nothing offered");
  const { editor, store } = editorOf(session, draft);
  await draft.idle();
  const doc = () => store.getState().tourDocument;
  const shelf = () => store.getState().assetShelf.entries;
  let breaks: Break | null = null;
  let changes = 0;
  let seen = { doc: doc(), shelf: shelf() };
  store.subscribe(() => {
    const now = { doc: doc(), shelf: shelf() };
    if (now.doc !== seen.doc) changes += 1;
    const hit =
      breaks === "shelf"
        ? now.shelf !== seen.shelf
        : now.doc !== seen.doc && changes === breaks;
    seen = now;
    if (!hit) return;
    breaks = null;
    throw new Error("no room");
  });
  store.dispatch(tourDraftActions.readStarted());
  const views: (DraftOfferView | null)[] = [];
  const said: string[] = [];
  const answers = createDraftOffer({
    store,
    question: selectTourDraft(store.getState()).generation,
    text: offer.text,
    render: (view) => views.push(view),
    say: (text) => said.push(text),
    current: () => true,
    restore: () => {
      const applied = editor.restore(offer);
      draft.restored();
      return { count: applied.changed + applied.deleted, line: "Restored" };
    },
    discard: () => draft.discard(),
    discardFailed: "Not deleted",
    restoreFailed: "Not restored",
    reload: () => Promise.resolve(),
    changed: () => undefined,
  });
  return {
    draft,
    editor,
    store,
    answers,
    said,
    views,
    offer,
    now: () => manifestToWrite(doc()),
    /** Restore is chosen, and throws there. */
    restoreBreaks(at: Break): void {
      breaks = at;
      changes = 0;
      answers.restore();
      expect(breaks).toBeNull();
      expect(views.at(-1)).toMatchObject({ failed: "Not restored" });
    },
  };
}

async function reopened(
  stores: MemoryDraftStores,
  key = K,
  manifest: TourManifest = MANIFEST,
) {
  const draft = draftOf(stores);
  const { offer } = await draft.open(key, manifest);
  await draft.idle();
  draft.close();
  return wholeOffer(offer);
}

async function written(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = (path: string) =>
    new TextDecoder().decode(readStoredEntryBytes(bytes, path));
  return { tour: parseTourManifest(JSON.parse(text("tour.json"))), text };
}

/** `save` holds the tour as it was opened, nothing of the earlier work. */
async function expectOpenedTour(blob: Blob): Promise<void> {
  const file = await written(blob);
  expect(file.tour.stations).toEqual(MANIFEST.stations);
  expect(file.tour.title).toBe(MANIFEST.title);
  expect(file.text(WAV.path)).toBe("RIFF-voice");
  expect(file.text(PICTURE.path)).toBe("photo-bytes");
}

const REFUSED = /earlier work.*reload the page/i;

describe("a Restore that broke off", () => {
  let session: Session;
  let stores: MemoryDraftStores;
  beforeEach(async () => {
    // Each broken Restore is logged for the developer.
    vi.spyOn(console, "error").mockReturnValue(undefined);
    session = await openedTour();
    stores = await earlierWork(session);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await session.close();
  });

  // Why: the draft on the device is the only whole copy of the earlier
  // work. The part that came back must not be written over it - the page can
  // be reloaded at once, between any two of such writes - and the next open
  // must offer exactly what this one did, every record and every byte.
  it.each(BREAKS)("%s: the draft is untouched", async (_when, at) => {
    const p = await asked(session, stores);
    const offered = await wholeOffer(p.offer);
    expect(offered).toMatchObject({ deleted: ["p1", "t2"] });
    expect(offered?.files).toHaveLength(3);
    const device = await onDevice(stores);
    const writes = stores.log.length;
    p.restoreBreaks(at);
    await p.draft.idle();
    expect(stores.log.slice(writes)).toEqual([]);
    expect(await onDevice(stores)).toEqual(device);
    p.draft.close();
    expect(await reopened(stores)).toEqual(offered);
  });

  // Why: the half tour must reach no file, whichever way the tour is
  // written and wherever the Restore broke.
  it.each(BREAKS)("%s: no write of the tour starts", async (_when, at) => {
    const p = await asked(session, stores);
    p.restoreBreaks(at);
    const { editor } = p;
    for (const [way, write] of [
      ["save", () => editor.save({ keepScan: true })],
      ["in place", () => editor.save({ keepScan: true, inPlace: true })],
      ["copy", () => editor.saveCopy({ keepScan: false })],
      ["walk", () => editor.moveWalkOut()],
    ] as const) {
      await expect(write(), way).rejects.toThrow(REFUSED);
    }
    // Nor an edit, nor the smaller file of a job the shelf had begun.
    expect(editor.undo()).toMatchObject({ kind: "refused" });
    expect(
      await editor.swapAsset(VOICE, {
        blob: new Blob(["O"]),
        path: `content/${VOICE}.mp3`,
      }),
    ).toMatchObject({ kind: "refused" });
  });

  // Why: a save that began before the Restore holds the tour as it was
  // opened, and may finish. The ones waiting behind it would write the half
  // tour, so they are refused when their turn comes.
  it("a save that runs writes the opened tour, and the ones behind it nothing", async () => {
    const p = await asked(session, stores);
    const running = p.editor.save({ keepScan: true, inPlace: true });
    const behind = [
      p.editor.save({ keepScan: true, inPlace: true }),
      p.editor.saveCopy({ keepScan: false }),
      p.editor.moveWalkOut(),
    ];
    const ends = Promise.allSettled(behind);
    p.restoreBreaks(2);
    await expectOpenedTour((await running).blob);
    for (const end of await ends) {
      expect(end).toMatchObject({
        status: "rejected",
        reason: expect.objectContaining({
          message: expect.stringMatching(REFUSED) as string,
        }) as Error,
      });
    }
    await expect(p.editor.save({ keepScan: true })).rejects.toThrow(REFUSED);
  });

  // Why: the build that ran when the Restore broke ends, and its file lands.
  // It holds the tour as it was opened and knew nothing of the draft: it may
  // spend nothing of it, neither when it is written in place nor when the
  // draft moves along to a new file. The same for the tour a move of the
  // debug data writes.
  it.each([
    ["a save", "in place", K],
    ["a save", "under a new key", K2],
    ["a move", "in place", K],
    ["a move", "under a new key", K2],
  ])(
    "%s that is built when it breaks and lands %s leaves the offer whole",
    async (way, _how, key) => {
      const p = await asked(session, stores);
      const offered = await wholeOffer(p.offer);
      const building =
        way === "a save"
          ? p.editor.save({ keepScan: true, inPlace: true })
          : p.editor.moveWalkOut().then((move) => {
              if (move.kind !== "ready") throw new Error(move.reason);
              return move.save;
            });
      p.restoreBreaks(3);
      const save = await building;
      await expectOpenedTour(save.blob);
      p.draft.writes().built(save.written);
      p.draft.writes().landed(save.written, key, save.wrote);
      await p.draft.idle();
      p.draft.close();
      const again = await reopened(stores, key, save.written);
      const byId = (a: { id: string }, b: { id: string }) =>
        a.id.localeCompare(b.id);
      expect(again).toEqual({
        ...offered,
        objects: [...offered!.objects].sort(byId),
      });
    },
  );

  // Why: a copy that is built when the Restore breaks goes into a file of
  // its own, which must hold the opened tour, not the half one.
  it("a copy that is built when it breaks holds the opened tour", async () => {
    const p = await asked(session, stores);
    const copying = p.editor.saveCopy({ keepScan: true });
    p.restoreBreaks(2);
    const copy = await copying;
    expect(copy.written.title).toBe(MANIFEST.title);
    await expectOpenedTour(copy.blob);
  });

  // Why: the page offers one way on, a reload. It must lead back to the
  // whole choice: Restore brings all of it into the opened tour, and
  // "Delete it" leaves the tour as it is in its file and nothing behind.
  it.each(BREAKS)("%s: both answers work after a reload", async (_w, at) => {
    const whole = await asked(session, await earlierWork(session));
    whole.answers.restore();
    expect(whole.said).toEqual(["Restored"]);

    const broken = await asked(session, stores);
    broken.restoreBreaks(at);
    await broken.draft.idle();
    broken.draft.close();

    const next = await asked(session, stores);
    next.answers.restore();
    expect(next.said).toEqual(["Restored"]);
    expect(next.views.at(-1)).toBeNull();
    expect(next.now()?.stations).toEqual(whole.now()?.stations);
    expect(next.now()?.title).toBe("Earlier tour");
    const file = await written(
      (await next.editor.save({ keepScan: false })).blob,
    );
    expect(file.text(`content/${VOICE}.opus`)).toBe("OggS");
    await next.draft.idle();
    next.draft.close();

    const last = await asked(session, stores);
    await last.answers.deleteIt();
    expect(last.views.at(-1)).toBeNull();
    await expectOpenedTour((await last.editor.save({ keepScan: true })).blob);
    await last.draft.idle();
    last.draft.close();
    expect(await reopened(stores)).toBeNull();
  });

  // Why: a Restore that came through is written to the draft in one go at
  // its end. The page can be reloaded before anything is saved, and then the
  // draft is again the only copy: nothing of the work may be missing in it.
  // The old key's files prove nothing, since they hold the earlier visit's
  // writes: a new key gets only what the draft was given in this one.
  it("a complete Restore, then a reload without a save: the whole work is offered again", async () => {
    const p = await asked(session, stores);
    const offered = await wholeOffer(p.offer);
    p.answers.restore();
    expect(p.said).toEqual(["Restored"]);
    await p.draft.idle();
    p.draft.writes().landed(MANIFEST, K2);
    await p.draft.idle();
    p.draft.close();
    expect(await reopened(stores, K2)).toEqual(offered);
  });

  // Why: a save can still be built while "Delete it" runs. When the
  // deletion then fails, the page says the work is still there: the build
  // must have taken nothing of it.
  it("a build that ends while a deletion runs that then fails leaves the offer whole", async () => {
    const p = await asked(session, stores);
    const offered = await wholeOffer(p.offer);
    const running = p.editor.save({ keepScan: true, inPlace: true });
    stores.holdPutsOf = /^meta$/;
    const deleting = p.answers.deleteIt();
    const save = await running;
    p.draft.writes().built(save.written);
    stores.releasePuts(false);
    await deleting;
    expect(p.views.at(-1)).toMatchObject({ failed: "Not deleted" });
    await p.draft.idle();
    p.draft.close();
    expect(await reopened(stores)).toEqual(offered);
  });
});

describe("a Restore that came through, saved and undone", () => {
  let session: Session;
  beforeEach(async () => {
    session = await openedTour();
  });
  afterEach(async () => {
    await session.close();
  });

  /** What an earlier visit left when it did only `edit`. */
  async function leftBy(
    edit: (editor: ReturnType<typeof editorOf>["editor"]) => unknown,
  ): Promise<MemoryDraftStores> {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K, MANIFEST);
    await edit(editorOf(session, draft).editor);
    await draft.idle();
    draft.close();
    return stores;
  }
  type Asked = Awaited<ReturnType<typeof asked>>;
  const save = async (p: Asked) =>
    written((await p.editor.save({ keepScan: true, inPlace: true })).blob);

  // Why: the save after the Restore writes the file without the deleted
  // photo, so from then on only this page can still have its picture. Not
  // kept, the undo was refused and the picture was gone for good.
  it("a deleted photo comes back with its picture", async () => {
    const p = await asked(session, await leftBy((e) => e.remove("p1")));
    p.answers.restore();
    const without = await save(p);
    expect(without.tour.assets.map((a) => a.id)).not.toContain("p1");
    expect(p.editor.undo()).toMatchObject({ kind: "undone" });
    const back = await save(p);
    expect(back.tour.assets).toContainEqual(PICTURE);
    expect(back.text(PICTURE.path)).toBe("photo-bytes");
  });

  // Why: the picture kept for the undo is read in the background. When the
  // photo had been made smaller, the read ends after the smaller file came
  // back, and must not put the large bytes under the smaller file's name.
  it("a photo made smaller and then deleted comes back as the smaller file", async () => {
    const p = await asked(session, await earlierWork(session));
    p.answers.restore();
    await save(p);
    expect(p.editor.undo()).toMatchObject({ kind: "undone" });
    const back = await save(p);
    expect(back.tour.assets).toContainEqual({
      ...PICTURE,
      path: "content/p1.webp",
      width: 2,
      height: 2,
    });
    expect(back.text("content/p1.webp")).toBe("webp");
  });

  // Why: a smaller file is no step of the history, so an undo leaves it in
  // the tour. A restored one must behave as one made in this visit: neither
  // lost by the undo nor put back halfway.
  it("a restored smaller file stays through an undo, as one made here does", async () => {
    const opus = { blob: new Blob(["OggS"]), path: `content/${VOICE}.opus` };
    const swap = (e: Asked["editor"]) => e.swapAsset(VOICE, opus);
    const restored = await asked(session, await leftBy(swap));
    restored.answers.restore();
    const draft = draftOf(memoryDraftStores());
    await draft.open(K, MANIFEST);
    const here = editorOf(session, draft);
    expect(await swap(here.editor)).toMatchObject({ kind: "swapped" });
    for (const editor of [restored.editor, here.editor]) {
      await editor.save({ keepScan: true, inPlace: true });
      expect(editor.undo()).toEqual({ kind: "nothing" });
      const next = await written((await editor.save({ keepScan: true })).blob);
      expect(next.tour.assets.find((a) => a.id === VOICE)?.path).toBe(
        opus.path,
      );
      expect(next.text(opus.path)).toBe("OggS");
      expect(editor.shelf.holdsOriginal(VOICE)).toBe(false);
    }
  });
});
