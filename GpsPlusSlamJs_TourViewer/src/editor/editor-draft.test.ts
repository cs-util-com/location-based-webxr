/**
 * Why these tests matter: the desktop editor's draft is what
 * keeps a creator's edits when the tab closes, the browser crashes, or the
 * opened file stops reading. Its failure modes are quiet, and each of
 * these was missed once by its first design:
 *
 * - ONE base per object loses work (an in-place save then an edit; a save
 *   built but never put in place) - the two-list base (#1);
 * - clearing on a download loses work: "delivered" only means the browser
 *   started it (#2);
 * - sharing the phone's namespace lets each page's sweeps take the other's
 *   records (#3);
 * - a key that moves at the wrong time, or a move racing queued writes,
 *   strands the draft under a key no file opens as (#5);
 * - a second tab writing the same draft (#6);
 * - an offer that loses records the creator never answered (#7).
 *
 * In-memory stores with the OPFS store's contract, one per namespace, so
 * two drafts made in turn behave like two page loads of one browser.
 */
import { describe, expect, it } from "vitest";
import {
  type TourAsset,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
  tourObjectRecord,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourStories } from "gps-plus-slam-app-framework/ar/tour-story";
import { META_KEY, objectKey, readDraft } from "../draft-persistence.js";
import {
  createEditorDraft,
  editorDraftKey,
  restoredLine,
  type EditorDraft,
  type NoBackupReason,
} from "./editor-draft.js";
import type { EditorLock } from "./save-target.js";
import {
  memoryDraftOps,
  memoryDraftStores,
  type MemoryDraftStores,
} from "../test-support/memory-draft-stores.js";
import { settle } from "../test-support/settle.js";
import { captionOf, stationIdOf, tourOf } from "../test-support/tour-of.js";
import { hostedObjects, manifestAsRead } from "../authoring-draft.js";
import { leftOutLine } from "../left-out.js";
import { restoreWithSettings } from "../settings-record-offer.js";
import {
  followDocument,
  parseSettingsRecord,
  SETTINGS_KEY,
} from "../tour-document-draft.js";
import {
  initialTourDocumentState,
  manifestToWrite,
  storyItemIds,
  tourDocumentActions as act,
  tourDocumentReducer as reduce,
} from "../tour-document.js";
import { stationContent, storyOf } from "../test-support/station-content.js";

/** A lock manager for one browser: one holder per key. */
function locks(): (key: string) => Promise<EditorLock> {
  const held = new Set<string>();
  return (key) => {
    if (held.has(key)) {
      return Promise.resolve({
        granted: false,
        release: () => undefined,
        released: Promise.resolve(),
      });
    }
    held.add(key);
    return Promise.resolve({
      granted: true,
      release: () => {
        held.delete(key);
      },
      released: Promise.resolve(),
    });
  };
}

function draftIn(
  b: Pick<MemoryDraftStores, "open">,
  holdLock = locks(),
): EditorDraft & { said: NoBackupReason[]; unread: () => number } {
  const said: NoBackupReason[] = [];
  let unread = 0;
  const draft = createEditorDraft({
    openStore: b.open,
    holdLock,
    noBackup: (reason) => {
      said.push(reason);
    },
    unreadDraft: () => {
      unread += 1;
    },
  });
  return Object.assign(draft, { said, unread: () => unread });
}

/** `b` on a disk that never removes a note of the versions. A store does not
 *  say that a removal failed. */
function notesStay(b: MemoryDraftStores): Pick<MemoryDraftStores, "open"> {
  return {
    open: async (key) => {
      const store = await b.open(key);
      return (
        store && {
          ...store,
          remove: (name) =>
            name.startsWith("base:") ? Promise.resolve() : store.remove(name),
        }
      );
    },
  };
}

function pin(id: string, label = id): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: label,
    createdAtIso: "2026-10-14T00:00:00.000Z",
    geo: { lat: 48.5, lon: 9.0, alt: 340, headingDeg: 0 },
  };
}

function photo(id: string, lat = 48.5): TourPicture {
  return {
    id,
    kind: "picture",
    view: "plane",
    image: id,
    widthM: 1,
    imageAsset: {
      id: id,
      path: `content/${id}.jpg`,
      kind: "image",
      width: 4,
      height: 3,
    },
    createdAtIso: "2026-10-14T00:00:00.000Z",
    geo: { lat, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

function tour(...objects: TourObject[]): TourManifest {
  return tourOf(objects);
}

/** Until the draft's writes have stopped. */
function settled(): Promise<void> {
  return settle(() => [memoryDraftOps()]);
}

const K1 = "local-file:00000000000000000000000000000001";
const K2 = "local-file:00000000000000000000000000000002";

/**
 * Why these tests matter: a file of an older format is refused, never
 * converted, so the draft this browser kept for it has nothing left to be
 * restored into. The refusal deletes that draft, and only that file's,
 * under the draft's lock: a tab still editing it keeps it.
 */
describe("a draft of an older format when its file opens", () => {
  // Why: a file of this format keeps opening under a key an older build
  // wrote to (the sample's is stable, a tour id survives a rebuild). Its
  // draft holds records of a shape nothing reads any more: offered, it
  // would restore half a tour.
  it("is gone before anything is offered, and the open starts a new one", async () => {
    const b = memoryDraftStores();
    const store = await b.open(editorDraftKey(K1));
    await store.put(META_KEY, JSON.stringify({ format: 4, tourUrl: K1 }));
    await store.put(objectKey("old"), JSON.stringify({ id: "old" }));
    await store.put(SETTINGS_KEY, JSON.stringify({ stations: [] }));
    const opened = await draftIn(b).open(K1, tour(pin("a")));
    expect(opened.backedUp).toBe(true);
    expect(opened.offer).toBeNull();
    const left = b.spaces.get(editorDraftKey(K1))!;
    expect(left.has(objectKey("old"))).toBe(false);
    expect(left.has(SETTINGS_KEY)).toBe(false);
  });
});

describe("a refused older file's draft", () => {
  // A refused file is keyed by its own tour id; a bare content key is
  // shared by every tour on the same recording (see the last test).
  const T1 = "local-file:tour:OlderTour1";
  const T2 = "local-file:tour:OlderTour2";
  async function seed(b: MemoryDraftStores, fileKey: string) {
    const store = await b.open(editorDraftKey(fileKey));
    await store.put(META_KEY, "{}");
    await store.put(objectKey("a"), "{}");
  }

  it("is deleted, another file's is left, and whether one was there is said", async () => {
    const b = memoryDraftStores();
    await seed(b, T1);
    await seed(b, T2);
    const draft = draftIn(b);
    await expect(draft.forget(T1)).resolves.toBe(true);
    expect([...(b.spaces.get(editorDraftKey(T1))?.keys() ?? [])]).toEqual([]);
    expect(b.spaces.get(editorDraftKey(T2))?.size).toBe(2);
    await expect(draft.forget(T1), "nothing is left").resolves.toBe(false);
    // The lock went with it: the file's draft can be held again.
    expect((await draft.open(T1, tour(pin("a")))).backedUp).toBe(true);
  });

  // Why: a refused 3.x copy and the 4.0 copy of the same tour carry the
  // same tour id, so they share a draft. Only a draft PROVED to be from an
  // older version may go - a record this version reads is the newer
  // copy's unsaved work, and a draft that says nothing either way stays.
  it("is kept when it holds a record this version reads (the newer copy's work)", async () => {
    const b = memoryDraftStores();
    const store = await b.open(editorDraftKey(T1));
    await store.put(META_KEY, "{}");
    await store.put(objectKey("a"), JSON.stringify(tourObjectRecord(pin("a"))));
    await expect(draftIn(b).forget(T1)).resolves.toBe(false);
    expect(b.spaces.get(editorDraftKey(T1))?.size).toBe(2);
  });

  it("is kept when nothing in it says which version wrote it", async () => {
    const b = memoryDraftStores();
    const store = await b.open(editorDraftKey(T1));
    await store.put(META_KEY, "{}");
    await expect(draftIn(b).forget(T1)).resolves.toBe(false);
    expect(b.spaces.get(editorDraftKey(T1))?.size).toBe(1);
  });

  it("is kept while another tab holds it", async () => {
    const b = memoryDraftStores();
    await seed(b, T1);
    const held = locks();
    const tab = draftIn(b, held);
    await tab.open(T1, tour(pin("a")));
    const other = draftIn(b, held);
    await expect(other.forget(T1)).resolves.toBe(false);
    expect(b.spaces.get(editorDraftKey(T1))?.has(META_KEY)).toBe(true);
  });

  it("is none where the browser keeps no drafts", async () => {
    const draft = createEditorDraft({
      openStore: () => Promise.resolve(undefined),
      holdLock: locks(),
      noBackup: () => undefined,
    });
    await expect(draft.forget(T1)).resolves.toBe(false);
  });

  // Why: a content key names the recording, not
  // the tour - the tour kit's own files are left out of it - so another
  // tour built on the same recording may keep its draft under it.
  // Deleting by such a key could empty that tour's unsaved work.
  it("is kept when the refused file is known only by its content key", async () => {
    const b = memoryDraftStores();
    await seed(b, K1);
    await expect(draftIn(b).forget(K1)).resolves.toBe(false);
    expect(b.spaces.get(editorDraftKey(K1))?.size).toBe(2);
  });
});

describe("createEditorDraft", () => {
  it("backs an edit up under the editor's own namespace, with the opened version as seen", async () => {
    // Why: the phone keys a file-opened tour by the same file
    // key; the editor's records must never land in that namespace.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const opened = tour(pin("a"), pin("b"));
    expect((await draft.open(K1, opened)).backedUp).toBe(true);
    expect(await draft.saveObject(pin("a", "edited"))).toBe(true);
    await draft.idle();
    expect(b.spaces.has(K1)).toBe(false);
    const stored = await readDraft(await b.open(editorDraftKey(K1)));
    expect(stored?.draft.objects.map((o) => o.id)).toEqual(["a"]);
    expect(stored?.draft.bases?.get("a")).toEqual({
      // The opened version as the file holds it (in its station).
      seen: [hostedObjects(opened).key("a")],
      written: [],
    });
  });

  it("a later open offers the changes and the deletions, named apart, and nothing else", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"), pin("b"), pin("c"));
    await first.open(K1, opened);
    void first.saveObject(pin("a", "edited"));
    void first.saveDeletion("b");
    await first.idle();
    first.close();
    const second = draftIn(b);
    const { offer } = await second.open(K1, opened);
    expect(offer?.objects.map((o) => o.id)).toEqual(["a"]);
    expect(offer?.deleted).toEqual(["b"]);
    expect(offer?.text).toContain("1 change and 1 deletion");
  });

  it("a deletion has no base", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveDeletion("a");
    const stored = await readDraft(await b.open(editorDraftKey(K1)));
    expect(stored?.draft.deleted).toEqual(["a"]);
    expect(stored?.draft.bases?.get("a")).toBeUndefined();
  });

  it("a download clears nothing: the original reopened still offers, the downloaded copy put in place does not", async () => {
    // Why: a download only STARTED; the draft is cleared by a
    // file that is seen to carry the content, never by a download.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "edited"));
    const downloaded = tour(pin("a", "edited"));
    draft.writes().built(downloaded);
    await draft.idle();
    draft.close();
    expect(
      (await draftIn(b).open(K1, original)).offer?.objects.map(captionOf),
    ).toEqual(["edited"]);
    // The copy put in place (a recording tour keeps its key): spent, and
    // its record goes.
    const again = draftIn(b);
    expect((await again.open(K1, downloaded)).offer).toBeNull();
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("a"))).toBe(false);
  });

  it("an in-place save and then an edit: the next open offers the edit, not 'replaced'", async () => {
    // Why: with one base per object, the
    // base still named the version before the save, so the file's own
    // saved version read as "edited elsewhere" and the edit was dropped.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "first"));
    const written = tour(pin("a", "first"));
    draft.writes().built(written);
    draft.writes().landed(written, K1);
    void draft.saveObject(pin("a", "second"));
    await draft.idle();
    draft.close();
    const opened = await draftIn(b).open(K1, written);
    expect(opened.leftOut).toEqual([]);
    expect(opened.offer?.objects.map(captionOf)).toEqual(["second"]);
  });

  it("a save built but never put in place: both the original and the built copy offer the later edit", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "first"));
    const built = tour(pin("a", "first"));
    draft.writes().built(built);
    void draft.saveObject(pin("a", "second"));
    await draft.idle();
    draft.close();
    for (const file of [original, built]) {
      const opened = await draftIn(b).open(K1, file);
      expect(opened.leftOut).toEqual([]);
      expect(opened.offer?.objects.map(captionOf)).toEqual(["second"]);
    }
  });

  // Why: a build that could not be noted beside the edit took the note away,
  // and the next edit's own write of it can fail too. Whatever failed, an edit
  // the page called saved is offered on the file and on the build.
  it.each([1, 2, 3])(
    "a build that could not be noted, then an edit whose write %d of the note fails: both files offer the edit",
    async (nth) => {
      const b = memoryDraftStores();
      const draft = draftIn(b);
      const original = tour(pin("a"));
      await draft.open(K1, original);
      void draft.saveObject(pin("a", "first"));
      await settled();
      b.failPutsOf = /^base:/;
      const built = tour(pin("a", "first"));
      draft.writes().built(built);
      await settled();
      let writes = 0;
      b.failPutsOf = null;
      b.beforePut = (key) => {
        if (key.startsWith("base:")) writes += 1;
        b.failPutsOf = writes === nth ? /^base:/ : null;
        return Promise.resolve();
      };
      expect(await draft.saveObject(pin("a", "second"))).toBe(true);
      b.beforePut = null;
      b.failPutsOf = null;
      draft.close();
      for (const file of [original, built]) {
        const opened = await draftIn(b).open(K1, file);
        expect(opened.leftOut).toEqual([]);
        expect(opened.offer?.objects.map(captionOf)).toEqual(["second"]);
      }
    },
  );

  // Why: the folder a draft moves to may hold an older session's note of the
  // versions it saw. Left beside the moved edit it hides it, and the old
  // folder, emptied by then, no longer has it.
  it("a move whose note of the versions does not land leaves no older one beside the edit", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "first"));
    const written = tour(pin("a", "first"));
    draft.writes().built(written);
    void draft.saveObject(pin("a", "second"));
    await settled();
    b.spaces.set(
      editorDraftKey(K2),
      new Map([["base:a", JSON.stringify({ seen: ["older"], written: [] })]]),
    );
    b.failPutsOf = /^base:/;
    draft.writes().landed(written, K2);
    await draft.idle();
    b.failPutsOf = null;
    draft.close();
    const opened = await draftIn(b).open(K2, written);
    expect(opened.leftOut).toEqual([]);
    expect(opened.offer?.objects.map(captionOf)).toEqual(["second"]);
  });

  // Why: an offered edit whose own note of the versions is gone (its write
  // failed at an earlier visit) moves without one. An older session's note in
  // the new key's folder would then speak for it, and the next open would take
  // the edit for replaced and remove it: the only copy, since the old folder
  // was emptied.
  describe("an offered edit without a note of the versions, moved beside an older one", () => {
    /** The edit offered at K1 and not answered, then a save that moves the
     *  draft to K2. */
    async function moveOffered(
      b: MemoryDraftStores,
      disk: Pick<MemoryDraftStores, "open"> = b,
    ) {
      const before = draftIn(b);
      await before.open(K1, tour(pin("a")));
      b.failPutsOf = /^base:/;
      expect(await before.saveObject(pin("a", "mine"))).toBe(true);
      b.failPutsOf = null;
      await before.idle();
      before.close();
      const k1 = b.spaces.get(editorDraftKey(K1));
      expect(k1?.has("base:a")).toBe(false);
      b.spaces.set(
        editorDraftKey(K2),
        new Map([["base:a", JSON.stringify({ seen: ["older"], written: [] })]]),
      );
      const draft = draftIn(disk);
      const opened = await draft.open(K1, tour(pin("a")));
      expect(opened.offer?.objects.map(captionOf)).toEqual(["mine"]);
      const written = tour(pin("a"), pin("b"));
      draft.writes().built(written);
      draft.writes().landed(written, K2);
      await draft.idle();
      draft.close();
      return { said: draft.said, written, k1 };
    }

    it("is offered on the saved file", async () => {
      const b = memoryDraftStores();
      const { said, written } = await moveOffered(b);
      expect(said).toEqual([]);
      const opened = await draftIn(b).open(K2, written);
      expect(opened.leftOut).toEqual([]);
      expect(opened.offer?.objects.map(captionOf)).toEqual(["mine"]);
    });

    it("stays in the old folder, and is said, when the older note cannot be removed", async () => {
      const b = memoryDraftStores();
      const { said, k1 } = await moveOffered(b, notesStay(b));
      expect(said).toEqual(["storage"]);
      expect(k1?.has(objectKey("a"))).toBe(true);
      const opened = await draftIn(b).open(K1, tour(pin("a")));
      expect(opened.offer?.objects.map(captionOf)).toEqual(["mine"]);
    });
  });

  // Why: an edit made while a save builds is on the disk before the build is
  // noted beside it. When that note fails and the older one stays, the built
  // file takes the edit for replaced, though the page called it saved.
  describe("an edit made during a build whose note does not land", () => {
    async function buildUnnoted(
      b: MemoryDraftStores,
      disk: Pick<MemoryDraftStores, "open"> = b,
    ) {
      const draft = draftIn(disk);
      await draft.open(K1, tour(pin("a")));
      expect(await draft.saveObject(pin("a", "second"))).toBe(true);
      b.failPutsOf = /^base:/;
      const written = tour(pin("a", "first"));
      draft.writes().built(written);
      await settled();
      b.failPutsOf = null;
      const keeps = draft.backsUp();
      draft.close();
      return { said: draft.said, keeps, written };
    }

    it("is said to have no backup when the older note stays", async () => {
      const b = memoryDraftStores();
      const { said, keeps } = await buildUnnoted(b, notesStay(b));
      expect(said).toEqual(["storage"]);
      expect(keeps).toBe(false);
    });

    it("is offered on the built file, with nothing said, when the older note went", async () => {
      const b = memoryDraftStores();
      const { said, keeps, written } = await buildUnnoted(b);
      expect(said).toEqual([]);
      expect(keeps).toBe(true);
      const opened = await draftIn(b).open(K1, written);
      expect(opened.offer?.objects.map(captionOf)).toEqual(["second"]);
    });
  });

  // Why: a save in place can move the draft to another key and empties the old
  // one. What was kept there belongs to another file that opens it still, and
  // the saved file, which lacks the item, never does.
  it("keeps the old namespace when a save moves the draft away from a kept change", async () => {
    const b = memoryDraftStores();
    const newer = tour(pin("a"), pin("x"));
    const first = draftIn(b);
    await first.open(K1, newer);
    void first.saveObject(pin("x", "mine"));
    await first.idle();
    first.close();
    const second = draftIn(b);
    await second.open(K1, tour(pin("a")));
    void second.saveObject(pin("a", "changed"));
    const written = tour(pin("a", "changed"));
    second.writes().built(written);
    second.writes().landed(written, K2);
    await second.idle();
    second.close();
    const { offer } = await draftIn(b).open(K1, newer);
    expect(offer?.objects.map(captionOf)).toContain("mine");
  });

  // Why: a file changed elsewhere and an older file of the tour look alike.
  // The older one once took these records with it, and the newer one then
  // offered nothing.
  it("an object with another version, or none, in the file is not offered, is said, and its record stays", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, tour(pin("a"), pin("b")));
    void first.saveObject(pin("a", "mine"));
    void first.saveObject(pin("b", "mine too"));
    await first.idle();
    first.close();
    // Another save (the phone, another computer) changed "a" and removed
    // "b" since.
    const elsewhere = tour(pin("a", "theirs"));
    const second = draftIn(b);
    const opened = await second.open(K1, elsewhere);
    expect(opened.offer).toBeNull();
    expect(opened.leftOut).toEqual([
      leftOutLine("gone", 1),
      leftOutLine("changed", 1),
    ]);
    await second.idle();
    const files = b.spaces.get(editorDraftKey(K1));
    expect(files?.has(objectKey("a"))).toBe(true);
    expect(files?.has(objectKey("b"))).toBe(true);
  });

  it("an in-place write that landed clears what it wrote and keeps an edit made while it ran", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a"), pin("b")));
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"), pin("b"));
    draft.writes().built(written);
    // Made while the save ran: not in the written file.
    void draft.saveObject(pin("b", "during"));
    draft.writes().landed(written, K1);
    await draft.idle();
    const files = b.spaces.get(editorDraftKey(K1));
    expect(files?.has(objectKey("a"))).toBe(false);
    expect(files?.has(objectKey("b"))).toBe(true);
  });

  it("the key moves after an in-place write of a tour of notes alone: the later edit is offered under the new key, the old namespace is emptied", async () => {
    // Why: a hand-built tour's key changes with every save;
    // a draft left under the old key is one no file opens as again.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a"), pin("b")));
    void draft.saveObject(pin("a", "saved"));
    void draft.saveDeletion("b");
    const written = tour(pin("a", "saved"));
    draft.writes().built(written);
    draft.writes().landed(written, K2);
    void draft.saveObject(pin("a", "after"));
    await draft.idle();
    draft.close();
    const old = b.spaces.get(editorDraftKey(K1));
    expect(old?.size ?? 0).toBe(0);
    expect(old?.has(META_KEY) ?? false).toBe(false);
    const opened = await draftIn(b).open(K2, written);
    expect(opened.offer?.objects.map(captionOf)).toEqual(["after"]);
    expect(opened.offer?.deleted).toEqual([]);
  });

  it("a download whose bytes have another key moves the draft there: the edit after it is offered under the new key, the original still offers what it did", async () => {
    // Why: the first save of a tour without an id writes one, so the file
    // it makes - downloaded, not written in place - opens under the id's
    // key. The draft must follow it there, or an edit made after the
    // download is lost to the file the creator opens next. A download
    // clears nothing: the original opened again still offers the edit made
    // before it.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"), pin("b"));
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"), pin("b"));
    draft.writes().built(written);
    draft.writes().moved(K2);
    void draft.saveObject(pin("b", "after"));
    await draft.idle();
    draft.close();
    const opened = await draftIn(b).open(K2, written);
    expect(opened.offer?.objects.map(captionOf)).toEqual(["after"]);
    const before = await draftIn(b).open(K1, original);
    expect(before.offer?.objects.map(captionOf)).toEqual(["saved"]);
  });

  it("a download's move spends nothing: a download never put anywhere leaves every edit offered", async () => {
    // Why: unlike an in-place write, a download is not known to be the
    // file anyone opens - the creator may never use it. So the move takes
    // every record along as it is; only an open of a file that carries an
    // edit spends it.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"), pin("b"));
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "saved"));
    draft.writes().built(tour(pin("a", "saved"), pin("b")));
    draft.writes().moved(K2);
    void draft.saveObject(pin("b", "after"));
    await draft.idle();
    draft.close();
    const opened = await draftIn(b).open(K2, original);
    expect(opened.offer?.objects.map(captionOf).sort()).toEqual([
      "after",
      "saved",
    ]);
  });

  it("a download to the key the draft has already moves nothing", async () => {
    // Why: every save after the first carries the same id, so most
    // downloads land on the draft's own key - and must leave it be.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "saved"));
    draft.writes().moved(K1);
    await draft.idle();
    draft.close();
    expect([...(b.spaces.get(editorDraftKey(K1))?.keys() ?? [])]).toContain(
      objectKey("a"),
    );
  });

  it("a key move carries an edit made while the save ran, and an offer not yet answered", async () => {
    // Why: the edit's write was queued in the OLD
    // namespace; the offer's records were never this page's - both must
    // reach the new key.
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    const original = tour(pin("a"), pin("b"), pin("c"));
    await earlier.open(K1, original);
    void earlier.saveObject(pin("c", "from an earlier visit"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    const { offer } = await draft.open(K1, original);
    expect(offer?.objects.map((o) => o.id)).toEqual(["c"]);
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"), pin("b"), pin("c"));
    draft.writes().built(written);
    void draft.saveObject(pin("b", "during"));
    draft.writes().landed(written, K2);
    await draft.idle();
    draft.close();
    const reopened = await draftIn(b).open(K2, written);
    expect(reopened.offer?.objects.map(captionOf).sort()).toEqual([
      "during",
      "from an earlier visit",
    ]);
  });

  it("a key move onto a file whose namespace holds an old deletion of the id carries the edit, never the deletion", async () => {
    // Why: namespaces outlive their sessions (one is emptied only once a
    // key move landed, and an unanswered draft stays), so the key a save
    // moves to can already hold a tombstone for an id it carries - a copy
    // of the same tour edited there earlier. The carried record must take
    // it away, as every live record does (`writeDraftLiveRecord`), or the
    // next open offers to delete the note just edited.
    const b = memoryDraftStores();
    const original = tour(pin("a"), pin("b"));
    const earlier = draftIn(b);
    await earlier.open(K2, original);
    void earlier.saveDeletion("a");
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    void draft.saveObject(pin("b", "saved"));
    const written = tour(pin("a"), pin("b", "saved"));
    draft.writes().built(written);
    // Made while the save ran: carried to the new key.
    void draft.saveObject(pin("a", "during"));
    draft.writes().landed(written, K2);
    await draft.idle();
    draft.close();
    const reopened = await draftIn(b).open(K2, written);
    expect(reopened.offer?.deleted).toEqual([]);
    expect(reopened.offer?.objects.map(captionOf)).toEqual(["during"]);
  });

  it("Delete it takes the offer's records, and an edit made after it is kept", async () => {
    // Why: no edit is taken while the offer stands (`draft-edit-gate.ts`),
    // so "Delete it" takes every offered record; the edits made then come
    // after it, and a rejection must not hide them (an edit of a deleted
    // id, a deletion of an offered one).
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    const original = tour(pin("a"), pin("b"), pin("c"));
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "old a"));
    void earlier.saveObject(pin("b", "old b"));
    void earlier.saveDeletion("c");
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    expect((await draft.open(K1, original)).offer?.objects).toHaveLength(2);
    expect(await draft.discard()).toBe(true);
    expect(await draft.saveObject(pin("a", "live a"))).toBe(true);
    void draft.saveDeletion("c");
    await draft.idle();
    draft.close();
    const reopened = await draftIn(b).open(K1, original);
    expect(reopened.offer?.objects.map(captionOf)).toEqual(["live a"]);
    expect(reopened.offer?.deleted).toEqual(["c"]);
  });

  // Why: an offered deletion's tombstone stays on disk until the creator
  // answers, and the editor lets them edit the note meanwhile. The edit's
  // record did not outrank that tombstone at the read, so the next open
  // offered to delete the note just edited. A live record takes its id's
  // tombstone away, as on the phone (`writeDraftLiveRecord`).
  it("a note edited over an offered deletion is offered as the edit, never as deleted", async () => {
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    const original = tour(pin("a"), pin("b"));
    await earlier.open(K1, original);
    void earlier.saveDeletion("b");
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    expect((await draft.open(K1, original)).offer?.deleted).toEqual(["b"]);
    expect(await draft.saveObject(pin("b", "live b"))).toBe(true);
    await draft.idle();
    draft.close();
    const reopened = await draftIn(b).open(K1, original);
    expect(reopened.offer?.deleted).toEqual([]);
    expect(reopened.offer?.objects.map(captionOf)).toEqual(["live b"]);
  });

  it("a rejected id whose files are gone is dropped from the meta at the next open, so a later edit of it is not hidden", async () => {
    const b = memoryDraftStores();
    const original = tour(pin("a"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "old"));
    await earlier.idle();
    earlier.close();
    const discarding = draftIn(b);
    await discarding.open(K1, original);
    await discarding.discard();
    await discarding.idle();
    discarding.close();
    // Next visit: the rejection's files are gone; this visit edits "a".
    const later = draftIn(b);
    expect((await later.open(K1, original)).offer).toBeNull();
    void later.saveObject(pin("a", "new"));
    await later.idle();
    later.close();
    expect(
      (await draftIn(b).open(K1, original)).offer?.objects.map(captionOf),
    ).toEqual(["new"]);
  });

  // Why: the open prunes the meta's rejected list
  // to the ids that still have files, and claims an edit against that
  // PRUNED list. When the pruning write did not land, the meta on disk
  // still rejected the id, the edit was not claimed, and the next read hid
  // it. The phone claims against the meta on disk too (`rejectedOnDisk`).
  it("an edit of a rejected id is claimed against the meta on disk when the pruning write did not land", async () => {
    const b = memoryDraftStores();
    const original = tour(pin("a"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "old"));
    await earlier.idle();
    earlier.close();
    const discarding = draftIn(b);
    await discarding.open(K1, original);
    await discarding.discard();
    await discarding.idle();
    discarding.close();
    // The meta rejects "a", whose files are gone; this open's pruning
    // write is refused.
    b.failMetaPuts = 1;
    const later = draftIn(b);
    expect((await later.open(K1, original)).offer).toBeNull();
    await later.idle();
    expect(later.said, "the refused write is said").toEqual(["storage"]);
    void later.saveObject(pin("a", "new"));
    await later.idle();
    later.close();
    expect(
      (await draftIn(b).open(K1, original)).offer?.objects.map(captionOf),
    ).toEqual(["new"]);
  });

  // Why: "Delete it"'s meta write - the commit
  // point - was not counted among the namespace's writes, so a close right
  // after it let the hold go while it was still being written, and another
  // tab could read the draft before the rejection.
  it("a close right after Delete it lets the hold go only after the meta write landed", async () => {
    const b = memoryDraftStores();
    const hold = locks();
    const original = tour(pin("a"));
    const earlier = draftIn(b, hold);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "old"));
    await earlier.idle();
    earlier.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const draft = draftIn(b, hold);
    expect((await draft.open(K1, original)).offer).not.toBeNull();
    await draft.idle();
    b.holdPuts = true;
    const discarded = draft.discard();
    draft.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      (await draftIn(b, hold).open(K1, original)).backedUp,
      "still held while the rejection is written",
    ).toBe(false);
    b.releasePuts();
    expect(await discarded).toBe(true);
    await draft.idle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const next = await draftIn(b, hold).open(K1, original);
    expect(next.backedUp).toBe(true);
    expect(next.offer).toBeNull();
  });

  it("an undo of a delete of an edited note writes the record again", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "edited"));
    void draft.saveDeletion("a");
    // An undo's writes, in the order the document's follower issues
    // them (`tour-document-draft.ts`): the record, then the tombstone.
    void draft.saveObject(pin("a", "edited"));
    await draft.forgetDeletion("a");
    draft.close();
    const { offer } = await draftIn(b).open(K1, tour(pin("a")));
    expect(offer?.objects.map(captionOf)).toEqual(["edited"]);
    expect(offer?.deleted).toEqual([]);
  });

  it("another tab holding the draft: this tab writes nothing and says so once", async () => {
    // Why: two tabs writing one draft would each sweep the
    // other's records.
    const b = memoryDraftStores();
    const hold = locks();
    const first = draftIn(b, hold);
    await first.open(K1, tour(pin("a")));
    const second = draftIn(b, hold);
    const opened = await second.open(K1, tour(pin("a")));
    expect(opened.backedUp).toBe(false);
    expect(second.backsUp()).toBe(false);
    expect(await second.saveObject(pin("a", "not kept"))).toBe(false);
    expect(await second.saveObject(pin("a", "still not"))).toBe(false);
    expect(second.said).toEqual(["other-tab"]);
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("a")) ?? false).toBe(
      false,
    );
    // Once the first lets go - after its queued writes, so
    // a moment after the close - the next open holds it.
    first.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const third = draftIn(b, hold);
    expect((await third.open(K1, tour(pin("a")))).backedUp).toBe(true);
  });

  it("no storage, or a write that does not land: said once", async () => {
    const said: NoBackupReason[] = [];
    const none = createEditorDraft({
      openStore: () => Promise.resolve(undefined),
      holdLock: locks(),
      noBackup: (reason) => {
        said.push(reason);
      },
    });
    expect((await none.open(K1, tour(pin("a")))).backedUp).toBe(false);
    expect(await none.saveObject(pin("a", "x"))).toBe(false);
    expect(said).toEqual(["storage"]);
    const b = memoryDraftStores();
    const failing = draftIn(b);
    await failing.open(K1, tour(pin("a")));
    b.failPutsOf = /^/;
    expect(await failing.saveObject(pin("a", "x"))).toBe(false);
    expect(await failing.saveDeletion("a")).toBe(false);
    expect(failing.said).toEqual(["storage"]);
    expect(failing.backsUp()).toBe(false);
  });

  it("the same tour opened again in the same tab is not another tab", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    expect((await draft.open(K1, tour(pin("a")))).backedUp).toBe(true);
    expect(draft.said).toEqual([]);
  });

  // Why (a confirmed data loss): a photo note's
  // edit carries no bytes - they are in the file the editor opened, and
  // the rebuild keeps that entry - but the phone's read drops a photo
  // record without its bytes, so a moved photo note was neither offered
  // nor counted as replaced, and the open then removed it.
  it("keeps a moved photo note, and the undo of a delete of one, without its bytes", async () => {
    const b = memoryDraftStores();
    const opened = tour(photo("p"), photo("q"));
    const first = draftIn(b);
    await first.open(K1, opened);
    void first.saveObject(photo("p", 48.6));
    void first.saveObject(photo("q", 48.7));
    void first.saveDeletion("q");
    void first.saveObject(photo("q", 48.7));
    await first.forgetDeletion("q");
    await first.idle();
    first.close();
    const { offer, leftOut } = await draftIn(b).open(K1, opened);
    expect(leftOut).toEqual([]);
    expect(offer?.objects.map((o) => o.id)).toEqual(["p", "q"]);
  });

  // Why: a key move's records were written on the NEW
  // namespace's queue, which waits for its lock and store, while the OLD
  // one was emptied on its own queue - so the old records usually went
  // first, and a tab closed right after "Saved to" (nothing asks: no
  // change is pending) lost an offered or mid-save record. The old
  // namespace now goes only after every carried record and the new meta
  // landed.
  it("empties the old namespace only once the carried records have landed", async () => {
    const b = memoryDraftStores();
    const original = tour(pin("a"), pin("c"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("c", "offered"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"), pin("c"));
    draft.writes().built(written);
    b.holdOpenOf.add(editorDraftKey(K2));
    draft.writes().landed(written, K2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The new namespace has not opened yet: the old still holds the record.
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("c"))).toBe(true);
    b.releaseOpens();
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("c"))).toBe(false);
    expect(b.spaces.get(editorDraftKey(K2))?.has(objectKey("c"))).toBe(true);
  });

  it("keeps the old namespace when the carried records do not land", async () => {
    const b = memoryDraftStores();
    const original = tour(pin("a"), pin("c"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("c", "offered"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    const written = tour(pin("a"), pin("c"));
    b.failIn.add(editorDraftKey(K2));
    draft.writes().landed(written, K2);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("c"))).toBe(true);
    expect(b.spaces.get(editorDraftKey(K1))?.has(META_KEY)).toBe(true);
    expect(draft.said).toEqual(["storage"]);
  });

  // Why: a carried record queued behind the move would CLAIM
  // an id "Delete it" had just rejected, and bring the deleted record back.
  it("Delete it right after a key move does not bring the offer back", async () => {
    const b = memoryDraftStores();
    const original = tour(pin("a"), pin("c"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("c", "offered"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    const written = tour(pin("a"), pin("c"));
    draft.writes().landed(written, K2);
    expect(await draft.discard()).toBe(true);
    await draft.idle();
    draft.close();
    expect((await draftIn(b).open(K2, written)).offer).toBeNull();
  });

  // Why: the draft switched to the new tour while the old
  // editor was still live, so a late write of the old tour landed in the
  // new tour's namespace with the new tour's seen version.
  it("drops a write of a tour that is no longer open", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    const old = draft.writes();
    await draft.open(K2, tour(pin("a")));
    expect(await old.saveObject(pin("a", "from the old tour"))).toBe(true);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K2))?.has(objectKey("a"))).toBe(false);
    expect(b.spaces.get(editorDraftKey(K1))?.has(objectKey("a"))).toBe(false);
    // The current tour's writes go through.
    expect(await draft.writes().saveObject(pin("a", "new"))).toBe(true);
    expect(b.spaces.get(editorDraftKey(K2))?.has(objectKey("a"))).toBe(true);
  });

  // Why: an autosave of the old tour can land
  // while "Open another tour" is still reading the new tour's draft - the
  // page makes the new tour current only after that read. Its `landed`
  // then moved the NEW tour's draft to the old file's key, emptied it, and
  // made the old file the source of the new tour's seen versions.
  it("a save of the old tour that lands while the next tour opens changes nothing of it", async () => {
    const b = memoryDraftStores();
    const K3 = "local-file:00000000000000000000000000000003";
    const second = tour(pin("b"));
    const earlier = draftIn(b);
    await earlier.open(K2, second);
    void earlier.saveObject(pin("b", "from an earlier visit"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    const old = draft.writes();
    void old.saveObject(pin("a", "saved"));
    await draft.idle();
    const written = tour(pin("a", "saved"));
    old.built(written);
    b.holdOpenOf.add(editorDraftKey(K2));
    const opening = draft.open(K2, second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    old.built(written);
    old.landed(written, K3);
    b.releaseOpens();
    const opened = await opening;
    expect(opened.offer?.objects.map(captionOf)).toEqual([
      "from an earlier visit",
    ]);
    expect(await draft.writes().saveObject(pin("b", "new"))).toBe(true);
    await draft.idle();
    expect(b.spaces.has(editorDraftKey(K3))).toBe(false);
    const files = b.spaces.get(editorDraftKey(K2));
    expect(files?.has(objectKey("b"))).toBe(true);
    expect(files?.has(META_KEY)).toBe(true);
    draft.close();
    // The new edit's seen version is the second tour's, never the old
    // file's: it is offered, not called replaced.
    const again = await draftIn(b).open(K2, second);
    expect(again.leftOut).toEqual([]);
    expect(again.offer?.objects.map(captionOf)).toEqual(["new"]);
  });

  // Why: a page that reloads itself reads the draft again at once, so it
  // must know when its own hold is gone. Told earlier, the reload finds the
  // draft "open in another tab" and offers nothing.
  it("letGo() ends only once the queued writes landed and the lock was let go", async () => {
    const b = memoryDraftStores();
    const order: string[] = [];
    let letLockGo = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      letLockGo = resolve;
    });
    const draft = draftIn(b, () =>
      Promise.resolve({
        granted: true,
        release: () => {
          order.push("release asked");
        },
        released,
      }),
    );
    await draft.open(K1, tour(pin("a")));
    b.holdPuts = true;
    void draft.saveObject(pin("a", "slow"));
    draft.close();
    void draft.letGo().then(() => {
      order.push("closed");
    });
    await settled();
    expect(order, "a write is still queued").toEqual([]);
    b.releasePuts();
    await settled();
    expect(order, "the browser still holds the lock").toEqual([
      "release asked",
    ]);
    letLockGo();
    await settled();
    expect(order).toEqual(["release asked", "closed"]);
    const { offer } = await draftIn(b).open(K1, tour(pin("a")));
    expect(offer?.objects.map(captionOf)).toEqual(["slow"]);
  });

  /** A lock per key that the browser lets go only when `letGoOf` says so. */
  function slowLocks(order: string[]) {
    const free = new Map<string, () => void>();
    return {
      letGoOf: (fileKey: string) => free.get(editorDraftKey(fileKey))?.(),
      hold: (key: string): Promise<EditorLock> =>
        Promise.resolve({
          granted: true,
          release: () => {
            order.push(`asked ${key}`);
          },
          released: new Promise<void>((resolve) => {
            free.set(key, resolve);
          }),
        }),
    };
  }

  // Why: a save into another file moves the draft, and the old file's lock
  // goes only after the copy. A reload right after the save must find
  // neither file held, or its draft reads as open in another tab.
  it("letGo() after a move to another file waits for the writes and the locks of both", async () => {
    const b = memoryDraftStores();
    const order: string[] = [];
    const { hold, letGoOf } = slowLocks(order);
    const draft = draftIn(b, hold);
    await draft.open(K1, tour(pin("a")));
    b.holdPuts = true;
    void draft.saveObject(pin("a", "slow"));
    draft.writes().moved(K2);
    draft.close();
    void draft.letGo().then(() => {
      order.push("closed");
    });
    await settled();
    expect(order, "writes are still queued").toEqual([]);
    b.releasePuts();
    await settled();
    expect(order).toEqual([`asked ${editorDraftKey(K1)}`]);
    letGoOf(K1);
    await settled();
    expect(order.slice(1), "the new file's lock is still held").toEqual([
      `asked ${editorDraftKey(K2)}`,
    ]);
    letGoOf(K2);
    await settled();
    expect(order.at(-1)).toBe("closed");
    const { offer } = await draftIn(b).open(K2, tour(pin("a")));
    expect(offer?.objects.map(captionOf)).toEqual(["slow"]);
  });

  // Why: a draft that could not be read is left alone, but its lock was
  // taken. The reload that tries again must find it free.
  it("letGo() waits for the lock of a draft that could not be read", async () => {
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    await earlier.open(K1, tour(pin("a")));
    await earlier.saveObject(pin("a", "edited"));
    await earlier.idle();
    earlier.close();
    const order: string[] = [];
    const { hold, letGoOf } = slowLocks(order);
    b.failReadsOf = /^object:a$/;
    const draft = draftIn(b, hold);
    expect((await draft.open(K1, tour(pin("a")))).backedUp).toBe(false);
    draft.close();
    void draft.letGo().then(() => {
      order.push("closed");
    });
    await settled();
    expect(order).toEqual([`asked ${editorDraftKey(K1)}`]);
    letGoOf(K1);
    await settled();
    expect(order.at(-1)).toBe("closed");
  });

  // Why: the reload after a Restore that broke off closes the draft while
  // its question is still undecided. The close must not count as an answer.
  it("close() leaves an undecided offer's stored files as they are, whole at the next open", async () => {
    const b = memoryDraftStores();
    const opened = tour(pin("a"), pin("b"));
    const earlier = draftIn(b);
    await earlier.open(K1, opened);
    void earlier.saveObject(pin("a", "edited"));
    void earlier.saveDeletion("b");
    await earlier.idle();
    earlier.close();
    await earlier.letGo();
    const looking = draftIn(b);
    const { offer } = await looking.open(K1, opened);
    expect(offer?.objects.map(captionOf)).toEqual(["edited"]);
    expect(offer?.deleted).toEqual(["b"]);
    await looking.idle();
    const stored = new Map(b.spaces.get(editorDraftKey(K1)));
    expect(stored.size).toBeGreaterThan(0);
    looking.close();
    await looking.letGo();
    expect(b.spaces.get(editorDraftKey(K1))).toEqual(stored);
    expect((await draftIn(b).open(K1, opened)).offer).toEqual(offer);
  });

  // Why: the hold was released before the closed tour's
  // queued writes landed, so another tab could take the draft while they
  // were still being written.
  it("lets the hold go only after the closed tour's queued writes landed", async () => {
    const b = memoryDraftStores();
    const hold = locks();
    const first = draftIn(b, hold);
    await first.open(K1, tour(pin("a")));
    b.holdPuts = true;
    void first.saveObject(pin("a", "slow"));
    first.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await draftIn(b, hold).open(K1, tour(pin("a")))).backedUp).toBe(
      false,
    );
    b.releasePuts();
    await first.idle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await draftIn(b, hold).open(K1, tour(pin("a")))).backedUp).toBe(
      true,
    );
  });

  // Why: a closed tour's write that failed late used up the
  // once-per-tour line, so the NEXT tour's real storage failure was never
  // said.
  it("a closed tour's late failure does not use up the next tour's no-backup line", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    b.holdPuts = true;
    void draft.saveObject(pin("a", "late"));
    const opening = draft.open(K2, tour(pin("a")));
    await new Promise((resolve) => setTimeout(resolve, 0));
    b.releasePuts(false);
    await opening;
    expect(draft.said).toEqual([]);
    b.failIn.add(editorDraftKey(K2));
    expect(await draft.saveObject(pin("a", "refused"))).toBe(false);
    expect(draft.said).toEqual(["storage"]);
  });
});

/**
 * Why: the draft held objects only, so a
 * changed tour-level setting - "needs no GPS" - was lost with a closed tab
 * while every note edit beside it survived. The setting is ONE record
 * (`settings`) in the editor's namespace with the objects' rules: offered
 * by a later open while the file does not carry it, cleared by a file
 * that does (an in-place write that landed, or a copy put in place),
 * carried along by a key move, thrown away by "Delete it" unless changed
 * since the open. A boolean has no versions beyond its two values, so the
 * objects' bases reduce to "the file's value differs from the record's"
 * (`editor-draft.ts`, THE SETTINGS).
 */
describe("createEditorDraft, the tour's settings", () => {
  const SETTINGS = "settings";
  const flagged = (...objects: TourObject[]): TourManifest => ({
    ...tour(...objects),
    needsNoGps: true,
  });

  it("a changed setting survives a closed tab and is offered as a change", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"));
    await first.open(K1, opened);
    expect(await first.saveSettings({ needsNoGps: true })).toBe(true);
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.settings).toEqual({ needsNoGps: true });
    expect(offer?.objects).toEqual([]);
    expect(offer?.text).toContain("1 change");
  });

  it("is counted with the notes' changes in the offer's words", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"));
    await first.open(K1, opened);
    void first.saveObject(pin("a", "edited"));
    void first.saveSettings({ needsNoGps: true });
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.text).toContain("2 changes");
  });

  it("a setting put back to the file's own value leaves nothing to offer", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = flagged(pin("a"));
    await first.open(K1, opened);
    void first.saveSettings({ needsNoGps: false });
    void first.saveSettings({ needsNoGps: true });
    await first.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
    first.close();
    expect((await draftIn(b).open(K1, opened)).offer).toBeNull();
  });

  it("turning a flagged tour's setting off is kept too", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = flagged(pin("a"));
    await first.open(K1, opened);
    void first.saveSettings({ needsNoGps: false });
    await first.idle();
    first.close();
    expect((await draftIn(b).open(K1, opened)).offer?.settings).toEqual({
      needsNoGps: false,
    });
  });

  it("a file that carries the setting spends the record: a downloaded copy put in place", async () => {
    // Why: a download clears nothing - the original
    // reopened still offers - but a file seen to carry the value does.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveSettings({ needsNoGps: true });
    draft.writes().built(flagged(pin("a")));
    await draft.idle();
    draft.close();
    expect((await draftIn(b).open(K1, original)).offer?.settings).toEqual({
      needsNoGps: true,
    });
    const again = draftIn(b);
    expect((await again.open(K1, flagged(pin("a")))).offer).toBeNull();
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });

  // Why: the flag makes the next edit write the record again. Kept past
  // a close, it would send the next open's first edit to rewrite a record
  // that open read and never failed to write.
  it("a refused write's flag is cleared by a close: the next open starts with nothing unsaved", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const opened = tour(pin("a"));
    await draft.open(K1, opened);
    b.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    expect(await draft.saveSettings({ needsNoGps: true })).toBe(false);
    expect(draft.settingsUnsaved()).toBe(true);
    b.failPutsOf = null;
    draft.close();
    await draft.open(K1, opened);
    expect(draft.settingsUnsaved()).toBe(false);
  });

  // Why: the flag belongs to the open that issued the write. A refusal
  // of the closed open's write, landing while the file opens again, is
  // not this open's.
  it("a write still running across a close and a reopen does not set the new open's flag", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const opened = tour(pin("a"));
    await draft.open(K1, opened);
    b.holdPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    const saved = draft.saveSettings({ needsNoGps: true });
    await settled();
    draft.close();
    const reopened = draft.open(K1, opened);
    b.releasePuts(false);
    expect(await saved).toBe(false);
    await reopened;
    await draft.idle();
    expect(draft.settingsUnsaved()).toBe(false);
  });

  // Why: a key move writes the record again in the new namespace, in a
  // queue of its own. The old key's write, landing after the move's was
  // refused, must not clear the flag: the newer record never landed.
  it("an older write landing after a newer refused one leaves the flag set", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    b.holdPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    const older = draft.saveSettings({ needsNoGps: true });
    await settled();
    b.failIn.add(editorDraftKey(K2));
    draft.writes().moved(K2);
    await settled();
    expect(draft.settingsUnsaved()).toBe(true);
    b.releasePuts(true);
    expect(await older).toBe(true);
    await draft.idle();
    expect(draft.settingsUnsaved()).toBe(true);
  });

  it("a save built but never put in place: a setting changed back is still offered by the built copy", async () => {
    // Why (the second walk, for the setting): turned on, built
    // as a download, turned off again - back at the opened file's value,
    // but the built copy carries "on", and putting it in place must not
    // lose the creator's last choice.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveSettings({ needsNoGps: true });
    const built = flagged(pin("a"));
    draft.writes().built(built);
    void draft.saveSettings({ needsNoGps: false });
    await draft.idle();
    draft.close();
    const copy = draftIn(b);
    expect((await copy.open(K1, built)).offer?.settings).toEqual({
      needsNoGps: false,
    });
    copy.close();
    // The original carries "off": spent there.
    expect((await draftIn(b).open(K1, original)).offer).toBeNull();
  });

  it("an in-place write that landed clears it, and a change after it is pending against the written file", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveSettings({ needsNoGps: true });
    const written = flagged(pin("a"));
    draft.writes().built(written);
    draft.writes().landed(written, K1);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
    // Off again after the landed save: pending against the file on disk
    // NOW (flagged), not against the file first opened.
    void draft.saveSettings({ needsNoGps: false });
    await draft.idle();
    draft.close();
    expect((await draftIn(b).open(K1, written)).offer?.settings).toEqual({
      needsNoGps: false,
    });
  });

  it("an in-place write keeps a setting changed while it ran", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"));
    draft.writes().built(written);
    void draft.saveSettings({ needsNoGps: true });
    draft.writes().landed(written, K1);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(true);
  });

  it("a key move carries the setting, and empties the old namespace", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"));
    draft.writes().built(written);
    // Changed while the save ran: not in the written file.
    void draft.saveSettings({ needsNoGps: true });
    draft.writes().landed(written, K2);
    await draft.idle();
    draft.close();
    expect(b.spaces.get(editorDraftKey(K1))?.size ?? 0).toBe(0);
    expect((await draftIn(b).open(K2, written)).offer?.settings).toEqual({
      needsNoGps: true,
    });
  });

  it("a key move carries an offered setting not yet answered", async () => {
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    const original = tour(pin("a"));
    await earlier.open(K1, original);
    void earlier.saveSettings({ needsNoGps: true });
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    expect((await draft.open(K1, original)).offer?.settings).toEqual({
      needsNoGps: true,
    });
    void draft.saveObject(pin("a", "saved"));
    const written = tour(pin("a", "saved"));
    draft.writes().built(written);
    draft.writes().landed(written, K2);
    await draft.idle();
    draft.close();
    expect((await draftIn(b).open(K2, written)).offer?.settings).toEqual({
      needsNoGps: true,
    });
  });

  it("Delete it throws an offered setting away, and one written after it is kept", async () => {
    // Why: the setting the creator changes while the offer stands waits
    // for "Delete it" and is written after it, so it outlives the removal.
    const b = memoryDraftStores();
    const original = tour(pin("a"));
    for (const changedAfter of [false, true]) {
      const earlier = draftIn(b);
      await earlier.open(K1, original);
      void earlier.saveSettings({ needsNoGps: true });
      await earlier.idle();
      earlier.close();
      const draft = draftIn(b);
      expect((await draft.open(K1, original)).offer?.settings).toEqual({
        needsNoGps: true,
      });
      expect(await draft.discard()).toBe(true);
      if (changedAfter) await draft.saveSettings({ needsNoGps: true });
      await draft.idle();
      draft.close();
      const later = draftIn(b);
      const reopened = await later.open(K1, original);
      expect(reopened.offer?.settings).toEqual(
        changedAfter ? { needsNoGps: true } : undefined,
      );
      await later.idle();
      later.close();
    }
  });

  it("drops a settings write of a tour that is no longer open", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    const old = draft.writes();
    await draft.open(K2, tour(pin("a")));
    expect(await old.saveSettings({ needsNoGps: true })).toBe(true);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K2))?.has(SETTINGS)).toBe(false);
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS) ?? false).toBe(
      false,
    );
  });

  it("an unreadable settings record is no offer, and goes", async () => {
    // Why: a record that does not read costs itself (the draft's rule).
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, tour(pin("a")));
    await first.idle();
    first.close();
    b.spaces.get(editorDraftKey(K1))?.set(SETTINGS, "{not json");
    const again = draftIn(b);
    expect((await again.open(K1, tour(pin("a")))).offer).toBeNull();
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
    expect(again.unread()).toBe(1);
  });

  it("a station that no longer reads is told, and its record stays", async () => {
    // Why: its story names a picture the file no longer holds. Removing the
    // record said nothing and took the station for good, though it reads
    // again the moment a file with that picture is opened.
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, tour(pin("a")));
    await first.idle();
    first.close();
    const lostStation = {
      id: "s-new",
      geo: { lat: 48.5205, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
      activateRadiusM: 50,
      foundRadiusM: 25,
      hint: "arrow",
      children: [
        {
          id: "tale",
          kind: "folder",
          role: "story",
          title: "The tale",
          children: [
            {
              id: "look",
              kind: "picture",
              view: "card",
              image: "img1",
              widthM: 1,
              pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
              advance: { mode: "tap" },
            },
          ],
        },
      ],
    };
    b.spaces
      .get(editorDraftKey(K1))
      ?.set(
        SETTINGS,
        JSON.stringify({ needsNoGps: false, createdStations: [lostStation] }),
      );
    const again = draftIn(b);
    await again.open(K1, tour(pin("a")));
    await again.idle();
    expect(again.unread()).toBe(1);
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(true);
  });

  it("a record whose station poses do not read is no offer, and goes", async () => {
    // Why: the poses are parsed as the
    // format parses a pose; one that does not read costs the record, as
    // any unreadable record does.
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, tour(pin("a")));
    await first.idle();
    first.close();
    b.spaces.get(editorDraftKey(K1))?.set(
      SETTINGS,
      JSON.stringify({
        // A real change: only the pose that does not read keeps it from
        // being offered.
        needsNoGps: true,
        stations: [{ id: "s", geo: { lat: 200, lon: 9, alt: 0 } }],
      }),
    );
    const again = draftIn(b);
    expect((await again.open(K1, tour(pin("a")))).offer).toBeNull();
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });

  it("a settings write that does not land is said once", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    b.failIn.add(editorDraftKey(K1));
    expect(await draft.saveSettings({ needsNoGps: true })).toBe(false);
    expect(draft.said).toEqual(["storage"]);
  });
});

/**
 * Why: the settings
 * record's walks the first build of it lost or mis-said - a setting turned
 * back while a save builds, an offer that did not say it was about the
 * setting (so Restore could undo a newer value unknowingly), "Delete it"
 * removing the record outside its commit point, and a "nothing restored"
 * line that spoke of notes for an offer of the setting.
 */
describe("createEditorDraft, the settings record's edge walks", () => {
  const SETTINGS = "settings";
  const flagged = (...objects: TourObject[]): TourManifest => ({
    ...tour(...objects),
    needsNoGps: true,
  });

  it("a setting turned back while a save builds keeps its record: in place, on a key move, and as a download", async () => {
    // Why (#1): on, a save starts (its snapshot carries "on"), off before
    // the build is told. "Off" equals the opened file and no build was
    // known yet, so the record went - and the build's "on" never
    // re-decided it: the file said on, the session off, and a closed tab
    // lost "off".
    for (const path of ["in place", "key move", "download"] as const) {
      const b = memoryDraftStores();
      const draft = draftIn(b);
      const original = tour(pin("a"));
      await draft.open(K1, original);
      void draft.saveSettings({ needsNoGps: true });
      void draft.saveSettings({ needsNoGps: false });
      const written = flagged(pin("a"));
      draft.writes().built(written);
      if (path !== "download") {
        draft.writes().landed(written, path === "key move" ? K2 : K1);
      }
      await draft.idle();
      draft.close();
      const reopened = draftIn(b);
      const { offer } = await reopened.open(
        path === "key move" ? K2 : K1,
        written,
      );
      expect(offer?.settings, path).toEqual({ needsNoGps: false });
      await reopened.idle();
      reopened.close();
    }
  });

  it("the download's original, reopened, carries the value turned back to: spent there", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveSettings({ needsNoGps: true });
    void draft.saveSettings({ needsNoGps: false });
    draft.writes().built(flagged(pin("a")));
    await draft.idle();
    draft.close();
    expect((await draftIn(b).open(K1, original)).offer).toBeNull();
  });

  it("the offer names the setting and its value, alone and beside notes", async () => {
    // Why (#3): "1 change" alone did not say the change is the setting, so
    // Restore could put back a value a colleague changed since, unknowingly.
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, tour(pin("a")));
    void first.saveSettings({ needsNoGps: true });
    await first.idle();
    first.close();
    const alone = draftIn(b);
    expect((await alone.open(K1, tour(pin("a")))).offer?.text).toBe(
      'Unsaved work from this tour is still on this device: 1 change. Add it back? It is "This tour needs no GPS" turned on.',
    );
    await alone.idle();
    alone.close();

    const c = memoryDraftStores();
    const second = draftIn(c);
    await second.open(K1, flagged(pin("a")));
    void second.saveObject(pin("a", "edited"));
    void second.saveSettings({ needsNoGps: false });
    await second.idle();
    second.close();
    expect((await draftIn(c).open(K1, flagged(pin("a")))).offer?.text).toBe(
      'Unsaved work from this tour is still on this device: 2 changes. Add them back? One of the changes is "This tour needs no GPS" turned off.',
    );
  });

  it("an offer of the characters alone names the characters, not the setting", async () => {
    // Why: the offer's words fell back to naming the "needs no GPS" setting
    // whenever no detail, station or frame changed, so a record holding
    // only a declared character said the setting was "turned off" though
    // it never changed, and never named the character. (The tour has his
    // picture: without it he waits for the file that does.)
    const b = memoryDraftStores();
    const opened: TourManifest = {
      ...tour(pin("a")),
      assets: [
        {
          id: "rita-image",
          path: "content/rita-image.png",
          kind: "image",
          width: 4,
          height: 2,
        },
      ],
    };
    const first = draftIn(b);
    await first.open(K1, opened);
    void first.saveSettings({
      needsNoGps: false,
      characters: [{ id: "k1", name: "Rita", image: "rita-image" }],
    });
    await first.idle();
    first.close();
    expect((await draftIn(b).open(K1, opened)).offer?.text).toBe(
      "Unsaved work from this tour is still on this device: 1 change. Add it back? Changed: the tour's characters, replacing the current ones.",
    );
  });

  it("Delete it has removed an offered setting by the time it says it is done", async () => {
    // Why (#4): the removal ran outside the commit point, fire-and-forget,
    // so "deleted" was said before the record went.
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    await earlier.open(K1, tour(pin("a")));
    void earlier.saveSettings({ needsNoGps: true });
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    expect(await draft.discard()).toBe(true);
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });

  it("a removal of the offered setting that does not land still deletes it: the meta rejects the record", async () => {
    // Why (#4): a failed removal was ignored, so the page said the earlier
    // changes were deleted while the setting stayed. The meta's rejection
    // names the record (`SETTINGS_REJECTED`), so once it landed the
    // record is inert whether or not its removal ran: Delete it is done,
    // nothing is offered again, and the next open removes the file.
    const b = memoryDraftStores();
    const original = tour(pin("a"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "edited"));
    void earlier.saveSettings({ needsNoGps: true });
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    b.failRemoveOf.add(SETTINGS);
    expect(await draft.discard()).toBe(true);
    await draft.idle();
    draft.close();
    b.failRemoveOf.clear();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(true);
    const next = draftIn(b);
    const { offer } = await next.open(K1, original);
    expect(offer).toBeNull();
    await next.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });

  it("a Delete it that did not land re-arms the offer: a key move still carries it", async () => {
    // Why (#4, "re-arm the offer"): "offered again next time" must hold
    // even when an in-place save moves the key before that next time.
    const b = memoryDraftStores();
    const original = tour(pin("a"), pin("b"));
    const earlier = draftIn(b);
    await earlier.open(K1, original);
    void earlier.saveObject(pin("a", "edited"));
    void earlier.saveSettings({ needsNoGps: true });
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, original);
    // The open's own meta write lands first: the refusal is the discard's.
    await draft.idle();
    b.failMetaPuts = 1;
    expect(await draft.discard()).toBe(false);
    void draft.saveObject(pin("b", "saved"));
    const written = tour(pin("a"), pin("b", "saved"));
    draft.writes().built(written);
    draft.writes().landed(written, K2);
    await draft.idle();
    draft.close();
    const { offer } = await draftIn(b).open(K2, written);
    expect(offer?.objects.map((o) => o.id)).toEqual(["a"]);
    expect(offer?.settings).toEqual({ needsNoGps: true });
  });
});

describe("restoredLine", () => {
  // Why: Restore's "nothing restored" line spoke of notes even when the
  // offer was the setting alone.
  const notes = { objects: [pin("a")], deleted: [] };
  // As the open hands it over: a settings part names itself.
  const setting = {
    objects: [],
    deleted: [],
    settings: { needsNoGps: true },
    settingsWhat: `this tour's "needs no GPS" setting`,
  };

  it("counts what came back", () => {
    expect(restoredLine(1, notes)).toBe(
      "1 earlier change is back - not saved yet.",
    );
    expect(restoredLine(2, { ...setting, objects: [pin("a")] })).toBe(
      "2 earlier changes are back - not saved yet.",
    );
  });

  it("says why nothing came back in the offer's own terms", () => {
    expect(restoredLine(0, notes)).toBe(
      "Nothing was restored: the notes those changes were for are edited here already.",
    );
    expect(restoredLine(0, { objects: [], deleted: ["a"] })).toBe(
      "Nothing was restored: the notes those changes were for are edited here already.",
    );
    expect(restoredLine(0, setting)).toBe(
      'Nothing was restored: this tour\'s "needs no GPS" setting is changed here already.',
    );
    expect(restoredLine(0, { ...setting, objects: [pin("a")] })).toBe(
      "Nothing was restored: the notes and the setting those changes were for are changed here already.",
    );
    // A record that names nothing (only stations the page created) speaks
    // of the notes alone.
    const { settingsWhat: _named, ...unnamed } = setting;
    expect(restoredLine(0, { ...unnamed, objects: [pin("a")] })).toBe(
      "Nothing was restored: the notes those changes were for are edited here already.",
    );
  });
});

/**
 * Why: two ways the editor's draft claimed
 * a backup it did not have, or refused one it did - a first meta write
 * that did not land (the phone's `readDraft` reads nothing without a
 * meta, so the whole namespace is unreadable), and a key move whose old
 * hold went without the next open waiting for it.
 */
describe("createEditorDraft, a refused first meta write and a reopen after a key move", () => {
  it("a first meta write that does not land is said, and the backup is no longer claimed", async () => {
    const b = memoryDraftStores();
    b.failMetaPuts = 1;
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.idle();
    expect(draft.said).toEqual(["storage"]);
    expect(draft.backsUp()).toBe(false);
  });

  it("after a key move, the pre-save file reopened in this tab waits for the old hold, never 'another tab'", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const original = tour(pin("a"));
    await draft.open(K1, original);
    void draft.saveObject(pin("a", "saved"));
    await draft.idle();
    const written = tour(pin("a", "saved"));
    draft.writes().built(written);
    // The carried records are still being written when the reopen starts.
    b.holdPuts = true;
    draft.writes().landed(written, K2);
    const reopening = draft.open(K1, original);
    b.releasePuts();
    const { backedUp } = await reopening;
    expect(draft.said).toEqual([]);
    expect(backedUp).toBe(true);
    expect(draft.backsUp()).toBe(true);
  });
});

/**
 * Why: the tour's details join "needs no GPS" in the ONE settings record,
 * by the same rules - kept while the file does not carry them, offered by a
 * later open, spent by a file that does. A record written before the
 * details existed carries no opinion about them, so it never offers to
 * change (or blank) them.
 */
describe("createEditorDraft, the tour's details (W2)", () => {
  const named = (title: string, ...objects: TourObject[]): TourManifest => ({
    ...tour(...objects),
    title,
  });

  it("changed details survive a closed tab, and the offer names them", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = named("Old", pin("a"));
    await first.open(K1, opened);
    await first.saveSettings({
      needsNoGps: false,
      details: { title: "New", contact: "guide@example.org" },
    });
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.settings).toEqual({
      needsNoGps: false,
      details: { title: "New", contact: "guide@example.org" },
    });
    expect(offer?.text).toContain("the tour's details (name, contact)");
    expect(offer?.settingsWhat).toBe("this tour's details");
  });

  it("details put back to the file's own leave nothing to offer", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = named("Old", pin("a"));
    await first.open(K1, opened);
    void first.saveSettings({ needsNoGps: false, details: { title: "New" } });
    void first.saveSettings({ needsNoGps: false, details: { title: "Old" } });
    await first.idle();
    first.close();
    expect((await draftIn(b).open(K1, opened)).offer).toBeNull();
  });

  it("a file that carries the details spends the record", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    await first.open(K1, named("Old", pin("a")));
    void first.saveSettings({ needsNoGps: false, details: { title: "New" } });
    await first.idle();
    first.close();
    expect(
      (await draftIn(b).open(K1, named("New", pin("a")))).offer,
    ).toBeNull();
  });

  it("a record from before the details offers only its setting, whatever the file's name", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = named("Old", pin("a"));
    await first.open(K1, opened);
    void first.saveSettings({ needsNoGps: true });
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.settings).toEqual({ needsNoGps: true });
    expect(offer?.text).toContain('"This tour needs no GPS" turned on');
    expect(offer?.text).not.toContain("details");
  });

  it("both at once are named together", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = named("Old", pin("a"));
    await first.open(K1, opened);
    void first.saveSettings({ needsNoGps: true, details: { title: "New" } });
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.text).toContain(
      `"This tour needs no GPS" turned on, and the tour's details (name)`,
    );
    expect(offer?.settingsWhat).toBe("this tour's settings");
  });

  it("a record's cover naming a photo the file no longer has is no opinion: spent by that file, and never offered", async () => {
    // Why: the record kept the cover of a deleted photo,
    // so the file written without it never spent the record, and every
    // later open offered "the tour's details (cover)" - a change no save
    // can make, whose Restore then said nothing was restored.
    const b = memoryDraftStores();
    const first = draftIn(b);
    const withPhoto: TourManifest = {
      ...named("Old", photo("f"), photo("g")),
      description: "Up.",
      cover: "f",
    };
    await first.open(K1, withPhoto);
    void first.saveSettings({
      needsNoGps: false,
      details: { title: "Old", description: "Up.", cover: "f" },
    });
    const without: TourManifest = {
      ...named("Old", photo("g")),
      description: "Up.",
    };
    first.writes().built(without);
    first.writes().landed(without, K1);
    await first.idle();
    first.close();
    expect((await draftIn(b).open(K1, without)).offer).toBeNull();
    // A record whose other details still differ is offered for them alone.
    const second = draftIn(b);
    await second.open(K1, without);
    void second.saveSettings({
      needsNoGps: false,
      details: { title: "New", description: "Up.", cover: "f" },
    });
    await second.idle();
    second.close();
    const { offer } = await draftIn(b).open(K1, without);
    expect(offer?.text).toContain("the tour's details (name)");
    expect(offer?.settings?.details).toEqual({
      title: "New",
      description: "Up.",
    });
  });

  it("an unreadable details part makes the record unreadable: no offer", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = named("Old", pin("a"));
    await first.open(K1, opened);
    await first.idle();
    first.close();
    b.spaces
      .get(editorDraftKey(K1))
      ?.set(
        "settings",
        JSON.stringify({ needsNoGps: false, details: { title: 7 } }),
      );
    expect((await draftIn(b).open(K1, opened)).offer).toBeNull();
  });
});

describe("createEditorDraft, the stations the page created", () => {
  // Why these tests matter: a note given a station of its own ("Move to a
  // new station") starts a station the opened file lacks, and the note's
  // record names it. A settings record holding nothing but that station is
  // still work: if it is dropped (or not offered), a reload seats the note again by the rule
  // under a NEW station id, and the station the creator saw is gone.
  const SETTINGS = "settings";
  const frame = (id: string, lat = 48.5205) => ({
    id,
    geo: { lat, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] as const },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow" as const,
    ...stationContent([]),
  });
  const movedA = (): TourObject => ({
    ...pin("a"),
    geo: { lat: 48.5205, lon: 9.0, alt: 340, headingDeg: 0 },
    station: "s-new",
  });

  it("stores a frame with a story step in the file's shape: the stored record reads back with its step", async () => {
    // Why: the settings writer is the page's own (`settingsRecordText`);
    // a writer that stored the frame as the page holds it would store a
    // record the reader drops without a word, and the station's story
    // would be gone on the next open.
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    const story = {
      ...frame("s-new"),
      ...stationContent([
        storyOf("story-101", [
          {
            id: "hello-text",
            kind: "shortText" as const,
            view: "card" as const,
            caption: "Hello there.",
            pose: {
              position: [0, 0, 0] as [number, number, number],
              rotation: [0, 0, 0, 1] as [number, number, number, number],
            },
            advance: { mode: "tap" as const },
          },
        ]),
      ]),
    };
    void draft.saveSettings({ needsNoGps: false, frames: [story] });
    await draft.idle();
    const stored = b.spaces.get(editorDraftKey(K1))?.get(SETTINGS);
    expect(typeof stored).toBe("string");
    expect(parseSettingsRecord(stored as string)?.frames).toEqual([story]);
  });

  /** A draft whose settings record holds st-b moved, opened again: the
   *  offer stands, st-b's pose undecided. */
  async function offeredStB(b: ReturnType<typeof memoryDraftStores>) {
    const opened = tour(pin("a"), pin("b"));
    const at = (id: string, lat: number) => ({
      id,
      geo: { lat, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] as const },
    });
    const first = draftIn(b);
    await first.open(K1, opened);
    void first.saveSettings({
      needsNoGps: false,
      stations: [at("st-a", 48.5), at("st-b", 48.504)],
    });
    await first.idle();
    first.close();
    const second = draftIn(b);
    const { offer } = await second.open(K1, opened);
    expect(offer?.settings?.stations).toEqual([
      at("st-a", 48.5),
      at("st-b", 48.504),
    ]);
    const stored = (): unknown =>
      parseSettingsRecord(
        b.spaces.get(editorDraftKey(K1))?.get(SETTINGS) as string,
      )?.stations;
    return { second, at, stored };
  }

  // Why: "Delete it" commits with the meta, whose rejection names the
  // offered record, then removes it. A removal that does not land leaves
  // the file inert: a station moved afterwards claims the record, so the
  // new move is written whole, without a pose of the deleted offer.
  it("a Delete it whose record removal is refused: a later move claims the record, without the deleted poses", async () => {
    const b = memoryDraftStores();
    const { second, at, stored } = await offeredStB(b);
    b.failRemoveOf.add(SETTINGS);
    expect(await second.discard()).toBe(true);
    await second.idle();
    b.failRemoveOf.clear();
    expect(stored()).toEqual([at("st-a", 48.5), at("st-b", 48.504)]);
    void second.saveSettings({
      needsNoGps: false,
      stations: [at("st-a", 48.503)],
    });
    await second.idle();
    expect(stored()).toEqual([at("st-a", 48.503)]);
    second.close();
    const { offer } = await draftIn(b).open(K1, tour(pin("a"), pin("b")));
    expect(offer?.settings?.stations).toEqual([at("st-a", 48.503)]);
  });

  // Why: Restore decides the offer: from then on the record holds what
  // the page sets, whole, with no pose of the offer carried along.
  it("after Restore the record is written as the page set it", async () => {
    const b = memoryDraftStores();
    const { second, at, stored } = await offeredStB(b);
    second.restored();
    void second.saveSettings({
      needsNoGps: false,
      stations: [at("st-a", 48.503), at("st-b", 48.5)],
    });
    await second.idle();
    expect(stored()).toEqual([at("st-a", 48.503), at("st-b", 48.5)]);
  });

  it("a record holding only created stations is kept, and offered with the note that names them", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"), pin("b"));
    await first.open(K1, opened);
    void first.saveObject(movedA());
    void first.saveSettings({
      needsNoGps: false,
      createdStations: [frame("s-new")],
    });
    await first.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(true);
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.settings?.createdStations).toEqual([frame("s-new")]);
    expect(offer?.objects.map((o) => o.id)).toEqual(["a"]);
    // The created station is not a change of its own, and no setting is
    // named that did not change.
    expect(offer?.text).toContain("1 change");
    expect(offer?.text).not.toContain("GPS");
  });

  it("a created station moved since keeps its moved pose", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"), pin("b"));
    await first.open(K1, opened);
    void first.saveObject(movedA());
    void first.saveSettings({
      needsNoGps: false,
      createdStations: [frame("s-new")],
    });
    void first.saveSettings({
      needsNoGps: false,
      createdStations: [frame("s-new", 48.5207)],
    });
    await first.idle();
    first.close();
    const { offer } = await draftIn(b).open(K1, opened);
    expect(offer?.settings?.createdStations).toEqual([frame("s-new", 48.5207)]);
  });

  it("a file that carries the created station spends the record", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"), pin("b"));
    await first.open(K1, opened);
    void first.saveSettings({
      needsNoGps: false,
      createdStations: [frame("s-new")],
    });
    await first.idle();
    const carried: TourManifest = {
      ...opened,
      stations: [
        ...opened.stations,
        { ...frame("s-new"), ...stationContent([]) },
      ],
    };
    first.writes().landed(carried, K1);
    await first.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });

  it("created stations with no note left to offer are no offer, and go", async () => {
    const b = memoryDraftStores();
    const first = draftIn(b);
    const opened = tour(pin("a"), pin("b"));
    await first.open(K1, opened);
    void first.saveSettings({
      needsNoGps: false,
      createdStations: [frame("s-new")],
    });
    await first.idle();
    first.close();
    const again = draftIn(b);
    expect((await again.open(K1, opened)).offer).toBeNull();
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(SETTINGS)).toBe(false);
  });
});

/**
 * Why these tests matter: one step can write an item and the settings record,
 * in two queues, and the second must wait for the first (`followDocument`). A
 * wait between queues can lock them up: the tab's hold is then never let go,
 * every later write of the item is lost without a word, and the tour reads as
 * open in another tab until the browser is closed.
 */
describe("createEditorDraft, writes that wait for a write in another queue", () => {
  const ORIGINAL = tour(pin("a"), pin("b", "far"));
  const TALE = act.storyAdded({
    stationId: stationIdOf("a"),
    id: "tale",
    title: "The tale",
    what: "the story",
  });
  const into = (id: string) =>
    act.childMoved({
      id,
      to: { place: "story", story: "tale", index: 0 },
      what: "in",
    });
  const free = (id: string) =>
    act.childMoved({ id, to: { place: "free" }, what: "out" });
  const gone = (id: string) => act.deleted({ id, what: "gone" });
  const bBesideA = act.childMoved({
    id: "b",
    to: { place: "station", station: stationIdOf("a") },
    what: "to the story's station",
  });
  const edited = (id: string, text: string) =>
    act.edited({
      object: { ...pin(id, text), station: stationIdOf(id) },
      what: "e",
    });

  /** A large file brought in. */
  const STATUE: TourAsset = {
    id: "s".repeat(64),
    path: `content/${"s".repeat(64)}.glb`,
    kind: "model",
  };
  /** `ORIGINAL` with the story, which shows the statue. */
  const NAMES_STATUE: TourManifest = {
    ...ORIGINAL,
    assets: [...ORIGINAL.assets, STATUE],
    stations: ORIGINAL.stations.map((station) =>
      station.id === stationIdOf("a")
        ? {
            ...station,
            ...stationContent([
              ...station.children,
              storyOf("tale", [
                {
                  id: "statue-block",
                  kind: "model",
                  view: "hotspots",
                  asset: STATUE.id,
                  sizeM: 2,
                  createdAtIso: "2026-11-07T00:00:00.000Z",
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                },
              ]),
            ]),
          }
        : station,
    ),
  };
  const renamed = (title: string) =>
    act.storyRenamed({ story: "tale", title, what: "the story's name" });

  /** The document over `manifest`, each step followed by `draft`. */
  function followed(draft: EditorDraft, manifest = ORIGINAL) {
    const writes = draft.writes();
    let state = reduce(initialTourDocumentState, act.opened({ manifest }));
    return {
      state: () => state,
      /** A download of the tour as it stands, its writes over: the draft
       *  moves to K2. The file it made. */
      download: () => {
        const written = manifestToWrite(state)!;
        writes.built(written);
        state = reduce(
          state,
          act.saved({
            written,
            appliedDeletions: [...state.deleted],
            stationsAtStart: state.stations,
            generation: state.generation,
          }),
        );
        writes.moved(K2);
        return written;
      },
      step: (...actions: Parameters<typeof reduce>[1][]) => {
        for (const action of actions) {
          const next = reduce(state, action);
          followDocument(writes, state, next, () => undefined);
          state = next;
        }
      },
    };
  }

  // Why: "Delete it", moves in and out of a story, an undo, a move to another
  // key and a write the disk refuses, none waited for: whatever order the
  // queues run in, they must all end. Seen red with a write that looks up
  // what to wait for when it runs.
  it("a chain of steps into and out of a story with an undo, a key move, a refused write and Delete it ends, and the lock is let go", async () => {
    const b = memoryDraftStores();
    const hold = locks();
    const earlier = draftIn(b, hold);
    await earlier.open(K1, ORIGINAL);
    void earlier.saveObject(pin("a", "offered"));
    void earlier.saveSettings({ needsNoGps: true });
    earlier.close();
    await earlier.letGo();

    const draft = draftIn(b, hold);
    expect((await draft.open(K1, ORIGINAL)).offer).not.toBeNull();
    b.failPutsOf = /^deleted:b$/;
    const discarded = draft.discard();
    const page = followed(draft);
    page.step(TALE, bBesideA, into("a"), free("a"), act.undone(), into("b"));
    draft.writes().moved(K2);
    page.step(act.undone(), free("a"), into("a"), into("b"), act.undone());
    page.step(act.redone(), free("a"), edited("a", "The gate"));
    expect(await discarded).toBe(true);
    await draft.idle();
    expect(draft.said, "the refused write is said").toEqual(["storage"]);
    draft.close();
    await draft.letGo();

    b.failPutsOf = null;
    const old = draftIn(b, hold);
    expect((await old.open(K1, ORIGINAL)).backedUp, "K1 is free").toBe(true);
    const next = draftIn(b, hold);
    const { backedUp, offer } = await next.open(K2, ORIGINAL);
    expect(backedUp, "K2 is free").toBe(true);
    // b's own record stayed with its refused deletion; a restore keeps the
    // story's (`restored`).
    expect(offer?.objects.map(captionOf)).toEqual(["The gate", "far"]);
    expect([
      ...storyItemIds({ stations: offer?.settings?.frames ?? [] }),
    ]).toEqual(["b"]);
  });

  // Why: a key move copies every brought-in file, which takes seconds for a
  // large one, and the settings wait for it. An item's step into a story then
  // waits too, but an edit of an item no story step touches must reach the
  // new key at once: the tab may close before the file has landed.
  it("a file still copied to a new key holds no edit back of an item no story step touches", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, NAMES_STATUE);
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    const page = followed(draft, NAMES_STATUE);
    page.step(renamed("The new tale"));
    await draft.idle();
    b.holdPutsOf = /^asset:/;
    draft.writes().moved(K2);
    page.step(into("a"), edited("b", "The well"));
    await settled();
    const landed = b.spaces.get(editorDraftKey(K2))!;
    expect(landed.get(objectKey("b"))).toContain("The well");
    // The item's own step has written nothing yet, so it is not lost either.
    expect([...landed.keys()].filter((k) => k.endsWith(":a"))).toEqual([]);
    b.releasePuts();
    await draft.idle();
    draft.close();
    const { offer } = await draftIn(b).open(K2, NAMES_STATUE);
    expect(offer?.objects.map(captionOf)).toEqual(["The well"]);
    expect([
      ...storyItemIds({ stations: offer?.settings?.frames ?? [] }),
    ]).toEqual(["a", "statue-block"]);
  });

  /** The tab closed with what has landed: `item` in the tour `manifest` after
   *  a Restore of the draft under K2, as `<where>: <text>`. */
  async function afterRestore(
    b: MemoryDraftStores,
    draft: EditorDraft,
    manifest: TourManifest,
    item = "a",
  ): Promise<string[]> {
    b.crashAfter = 0;
    b.holdPutsOf = null;
    b.releasePuts();
    await draft.idle();
    draft.close();
    b.crashAfter = null;
    const { offer } = await draftIn(b).open(K2, manifest);
    let state = reduce(
      initialTourDocumentState,
      act.opened({ manifest: manifestAsRead(manifest) }),
    );
    if (offer !== null) {
      const base = {
        objects: offer.objects,
        deleted: offer.deleted,
        assets: (offer.files ?? []).map((f) => f.asset),
      };
      const { work } = restoreWithSettings(state, base, offer.settings);
      state = reduce(state, act.restored({ ...work, what: "the draft" }));
    }
    const words = (c: object): string =>
      "caption" in c ? String(c.caption) : "";
    return manifestToWrite(state)!.stations.flatMap((station) => [
      ...station.children.flatMap((c) =>
        c.id === item ? [`free: ${words(c)}`] : [],
      ),
      ...tourStories(station).flatMap((story) =>
        story.children.flatMap((c) =>
          c.id === item ? [`story: ${words(c)}`] : [],
        ),
      ),
    ]);
  }

  // Why: the settings carried to a new key waited for every carried file, so
  // the settings of the steps after it waited too. A tab closed during a long
  // copy then left the item both in the story of the downloaded file and free
  // with its new text, and Restore keeps the story's: the new text was gone.
  it.each([
    ["of the file's story", [TALE, into("a")], [renamed("The new tale")]],
    ["moved into a story in this visit", [], [TALE, into("a")]],
  ])(
    "an item %s, moved out and edited while a large file is still copied to a new key, comes back as edited",
    async (_what, inTheFile, here) => {
      const manifest = manifestToWrite(
        inTheFile.reduce(
          reduce,
          reduce(initialTourDocumentState, act.opened({ manifest: ORIGINAL })),
        ),
      )!;
      const b = memoryDraftStores();
      const draft = draftIn(b);
      await draft.open(K1, manifest);
      await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
      // The large file belongs to a model that stands free.
      await draft.writes().saveObject({
        id: "m",
        kind: "model",
        view: "placed",
        station: stationIdOf("b"),
        asset: STATUE.id,
        sizeM: 2,
        createdAtIso: "2026-11-07T00:00:00.000Z",
        geo: { lat: 48.5, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] },
      });
      const page = followed(draft, manifest);
      page.step(...here);
      await draft.idle();
      b.holdPutsOf = /^asset:/;
      const downloaded = page.download();
      page.step(free("a"), edited("a", "The gate"));
      await settled();
      expect(await afterRestore(b, draft, downloaded)).toEqual([
        "free: The gate",
      ]);
    },
  );

  // Why: the same for an item this browser itself took out of the file it
  // downloads. The draft had seen it in the opened file, so its record read
  // as deleted elsewhere in the downloaded one and went, though no copy was
  // running: the item was in neither place. The same for a deletion undone.
  it.each([
    [
      "moved into a story, downloaded and taken out again",
      [TALE, into("a")],
      free("a"),
    ],
    ["deleted, downloaded and brought back", [gone("a")], act.undone()],
  ])("an item %s comes back", async (_what, first, back) => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, ORIGINAL);
    const page = followed(draft);
    page.step(...first);
    const downloaded = page.download();
    page.step(back);
    await draft.idle();
    expect(await afterRestore(b, draft, downloaded)).toEqual(["free: a"]);
  });

  // Why: the same with a story that shows the file. The downloaded file lists
  // it, so a reopen drops nothing that names it, and the settings must not
  // wait: the story's copy with the old text came back instead.
  it("an item taken out of a story that shows the file still copied, and edited, comes back as edited", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, NAMES_STATUE);
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    const page = followed(draft, NAMES_STATUE);
    page.step(into("a"));
    await draft.idle();
    b.holdPutsOf = /^asset:/;
    const downloaded = page.download();
    page.step(free("a"), edited("a", "The gate"));
    await settled();
    expect(await afterRestore(b, draft, downloaded)).toEqual([
      "free: The gate",
    ]);
  });

  // Why: a move into a story made while a save builds is not in the file that
  // the save writes. The draft follows that file with the item's deletion and
  // the settings that hold it in the story. The deletion alone, read over the
  // saved file, takes the item out of the tour for good. The crash comes after
  // every single write, for a draft of this visit and for an offered one the
  // creator put off.
  it.each([
    ["a story without the file", "pending", ORIGINAL],
    ["a story that shows the file still copied", "pending", NAMES_STATUE],
    ["a story without the file", "offered", ORIGINAL],
    ["a story that shows the file still copied", "offered", NAMES_STATUE],
  ] as const)(
    "an item moved into %s (%s) is never lost while the draft moves to the saved file",
    async (_what, from, manifest) => {
      let whole = false;
      for (let landed = 0; !whole; landed += 1) {
        const b = memoryDraftStores();
        let draft = draftIn(b);
        await draft.open(K1, manifest);
        await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
        const page = followed(draft, manifest);
        if (manifest === ORIGINAL) page.step(TALE);
        page.step(into("a"));
        await draft.idle();
        if (from === "offered") {
          draft.close();
          draft = draftIn(b);
          // The file on disk has no entry with the statue's bytes yet.
          await draft.open(K1, manifest, () => undefined);
          await draft.idle();
        }
        const before = b.log.length;
        b.holdPutsOf = /^asset:/;
        b.crashAfter = landed;
        draft.writes().built(manifest);
        draft.writes().moved(K2);
        await settled();
        whole = b.log.length - before < landed;
        expect(
          await afterRestore(b, draft, manifest),
          `after ${String(landed)} write(s)`,
        ).toHaveLength(1);
      }
    },
  );

  // Why: the other way round. The saved file holds the item in its story, the
  // draft has it free: a record, and settings without the story's copy. The
  // settings alone, read over the saved file, take the item out for good. A
  // record that names a file still copied waits for it, so the settings must
  // wait for that record.
  it.each([
    ["a pin", "pending", "a"],
    ["a model whose file is still copied", "pending", "statue-block"],
    ["a pin", "offered", "a"],
    ["a model whose file is still copied", "offered", "statue-block"],
  ] as const)(
    "%s moved out of a story (%s) is never lost while the draft moves to the saved file",
    async (_what, from, id) => {
      const manifest = manifestToWrite(
        reduce(
          reduce(
            initialTourDocumentState,
            act.opened({ manifest: NAMES_STATUE }),
          ),
          into("a"),
        ),
      )!;
      let whole = false;
      for (let landed = 0; !whole; landed += 1) {
        const b = memoryDraftStores();
        let draft = draftIn(b);
        await draft.open(K1, manifest);
        await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
        followed(draft, manifest).step(free(id));
        await draft.idle();
        if (from === "offered") {
          draft.close();
          draft = draftIn(b);
          await draft.open(K1, manifest, () => undefined);
          await draft.idle();
        }
        const before = b.log.length;
        b.holdPutsOf = /^asset:/;
        b.crashAfter = landed;
        draft.writes().built(manifest);
        draft.writes().moved(K2);
        await settled();
        whole = b.log.length - before < landed;
        expect(
          await afterRestore(b, draft, manifest, id),
          `after ${String(landed)} write(s)`,
        ).toHaveLength(1);
      }
    },
  );

  // Why: the deletion waits for the settings, which the disk can refuse. It
  // must then still end, or the draft's lock is never let go.
  it("a refused write of the carried settings ends the move, and is said", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, ORIGINAL);
    const page = followed(draft);
    page.step(TALE, into("a"));
    await draft.idle();
    b.failPutsOf = new RegExp(`^${SETTINGS_KEY}$`);
    draft.writes().moved(K2);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K2))?.has("deleted:a")).toBe(true);
    expect(draft.said).toEqual(["storage"]);
    draft.close();
    await draft.letGo();
  });

  // Why: an edit right after "Delete it" claims the id the rejection names,
  // in the queue the discard's own removal of it uses. Both must end, the
  // edit kept.
  it("Delete it, then an edit of the same id before it is done: both end, and the edit is kept", async () => {
    const b = memoryDraftStores();
    const earlier = draftIn(b);
    await earlier.open(K1, ORIGINAL);
    void earlier.saveObject(pin("a", "offered"));
    await earlier.idle();
    earlier.close();
    const draft = draftIn(b);
    await draft.open(K1, ORIGINAL);
    const discarded = draft.discard();
    const edit = draft.saveObject(pin("a", "live"));
    expect(await discarded).toBe(true);
    expect(await edit).toBe(true);
    await draft.idle();
    draft.close();
    const { offer } = await draftIn(b).open(K1, ORIGINAL);
    expect(offer?.objects.map(captionOf)).toEqual(["live"]);
  });
});

/**
 * Why these tests matter: a save can move the draft to another file key while
 * "Delete it" still runs, and the tour can be closed too. What the page then
 * says about the deletion must be true for every place the draft lies in: a
 * deleted draft offered again, or a kept one that is gone, is work the creator
 * decided about and did not get.
 */
describe("createEditorDraft, Delete it while the draft moves to another key", () => {
  const K3 = "local-file:00000000000000000000000000000003";
  const ORIGINAL = tour(pin("a"), pin("b"));

  /** A browser with an unsaved edit of "a" and a setting under K1, and the
   *  tour open again with the question about it. */
  async function offered(b: MemoryDraftStores, hold = locks()) {
    const earlier = draftIn(b, hold);
    await earlier.open(K1, ORIGINAL);
    void earlier.saveObject(pin("a", "offered"));
    void earlier.saveSettings({ needsNoGps: true });
    earlier.close();
    await earlier.letGo();
    const draft = draftIn(b, hold);
    expect((await draft.open(K1, ORIGINAL)).offer?.objects).toHaveLength(1);
    return draft;
  }
  const rejects = (b: MemoryDraftStores, key: string): boolean => {
    const meta = b.spaces.get(editorDraftKey(key))?.get(META_KEY);
    return typeof meta === "string" && meta.includes('"a"');
  };

  // Why: the deletion looked for the next place in the open tour, so with
  // the tour closed it ended after the first one and reported success, and
  // the saved file offered the deleted draft once more. Two moves, because
  // a download in between leaves the middle place's draft where it is.
  it("the tour closed meanwhile: the deletion still reaches every place the draft moved to", async () => {
    const b = memoryDraftStores();
    const hold = locks();
    // Whether a place's rejection had landed when its lock was let go: an
    // unlocked place is another tab's to write.
    const letGo: Record<string, boolean> = {};
    const draft = await offered(b, async (key) => {
      const lock = await hold(key);
      return {
        ...lock,
        release: () => {
          letGo[key] = rejects(b, key.replace(/^editor:/, ""));
          lock.release();
        },
      };
    });
    await draft.idle();
    b.holdPuts = true;
    const discarded = draft.discard();
    await settled();
    // The first rejection is still being written; all else lands meanwhile.
    b.holdPuts = false;
    draft.writes().moved(K2);
    draft.writes().moved(K3);
    draft.close();
    await settled();
    b.releasePuts();
    expect(await discarded).toBe(true);
    await draft.idle();
    await draft.letGo();
    for (const key of [K1, K2, K3]) {
      expect(letGo[editorDraftKey(key)], `${key} was held until then`).toBe(
        true,
      );
      const next = draftIn(b, hold);
      expect((await next.open(key, ORIGINAL)).offer, key).toBeNull();
      next.close();
      await next.letGo();
    }
  });

  /** "Delete it" for a draft that moves to K2: K1's rejection lands, K2's is
   *  refused, and `putBack` runs before each meta is put back. */
  async function refusedInTheNewPlace(
    putBack: (b: MemoryDraftStores) => Promise<void> | void,
  ) {
    const b = memoryDraftStores();
    const draft = await offered(b);
    await draft.idle();
    b.holdPuts = true;
    const discarded = draft.discard();
    draft.writes().moved(K2);
    await settled();
    b.releasePuts();
    let metas = 0;
    b.beforePut = async (key) => {
      if (key !== META_KEY) return;
      metas += 1;
      if (metas === 1) {
        expect(rejects(b, K1), "deleted in the old place").toBe(true);
        b.failMetaPuts = 1;
      } else await putBack(b);
    };
    expect(await discarded).toBe(false);
    return { b, draft };
  }

  // Why: the page says "not deleted" on this answer. While the old place
  // still rejects the draft, a tab closed right after that loses it there.
  it("refused in the new place: the old place holds the draft again before the answer", async () => {
    const { b, draft } = await refusedInTheNewPlace(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(rejects(b, K1)).toBe(false);
    expect(draft.said).toEqual([]);
    await draft.idle();
    draft.close();
    await draft.letGo();
    for (const key of [K1, K2]) {
      const { offer } = await draftIn(b).open(key, ORIGINAL);
      expect(offer?.objects.map(captionOf), key).toEqual(["offered"]);
    }
  });

  // Why: the page had said that the draft was not deleted, while the old
  // place went on rejecting it: the file as it was offers nothing.
  it("refused in the new place, and the old place's list cannot be put back: said", async () => {
    const { b, draft } = await refusedInTheNewPlace((browser) => {
      browser.failPutsOf = /^/;
    });
    expect(rejects(b, K1)).toBe(true);
    expect(draft.said).toEqual(["storage"]);
  });

  // Why: the next open removes a setting an earlier "Delete it" rejected, in
  // the setting's own queue. A "Delete it" pressed at once names the setting
  // before its own rejection landed; refused, it must leave the setting
  // there to be offered again.
  it("a refused Delete it pressed as the tour opens leaves the offered setting", async () => {
    const b = memoryDraftStores();
    const earlier = await offered(b);
    earlier.close();
    await earlier.letGo();
    const draft = draftIn(b);
    // The open's own meta write, then the rejection.
    b.failMetaPuts = 2;
    // Nothing between the open and the press, or the removal has run.
    await draft.open(K1, ORIGINAL);
    expect(await draft.discard()).toBe(false);
    await draft.idle();
    draft.close();
    await draft.letGo();
    const { offer } = await draftIn(b).open(K1, ORIGINAL);
    expect(offer?.settings).toEqual({ needsNoGps: true });
  });

  // Why: everything carried can land while the old place's rejection is
  // still being written. With the lock let go then, another tab opens the
  // old file and reads the draft the creator is deleting.
  it("the old place stays locked until its rejection is written", async () => {
    const b = memoryDraftStores();
    const hold = locks();
    const draft = await offered(b, hold);
    await draft.idle();
    b.holdPutsOf = /^/;
    const discarded = draft.discard();
    await settled();
    b.holdPutsOf = null;
    draft.writes().moved(K2);
    await settled();
    expect(
      b.spaces.get(editorDraftKey(K2))?.has(objectKey("a")),
      "carried",
    ).toBe(true);
    const other = draftIn(b, hold);
    expect((await other.open(K1, ORIGINAL)).backedUp).toBe(false);
    b.releasePuts();
    expect(await discarded).toBe(true);
    await draft.idle();
    const { backedUp, offer } = await other.open(K1, ORIGINAL);
    expect(backedUp).toBe(true);
    expect(offer).toBeNull();
  });
});

/**
 * Why these tests matter: a file of the draft that is there and cannot be
 * read is not a file that is missing. Everything an open reads and does not
 * offer is removed, so taking the one for the other deletes work nobody has
 * seen, and an open that rejects shows no tour at all. The visit goes
 * without a backup instead, said, and the next open that reads offers it.
 */
describe("a draft whose files cannot be read", () => {
  const VOICE: TourAsset = {
    id: "c".repeat(64),
    path: `content/${"c".repeat(64)}.mp3`,
    kind: "audio",
  };
  const OPENED = tour(pin("a"), photo("p"));

  /** A page that changed the settings, a note and a picture, and brought a
   *  file in. */
  async function leftDraft(b: MemoryDraftStores): Promise<string[]> {
    const draft = draftIn(b);
    await draft.open(K1, OPENED);
    void draft.saveSettings({ needsNoGps: true });
    void draft.saveObject(pin("a", "typed here"));
    void draft.saveObject(photo("copy"), new Blob(["jpeg"]));
    await draft.saveAsset(VOICE, new Blob(["mp3"]));
    await draft.idle();
    draft.close();
    return [...(b.spaces.get(editorDraftKey(K1))?.keys() ?? [])].sort();
  }

  it.each([
    ["settings", /^settings$/],
    ["file list", /^assets$/],
    ["file brought in", /^asset:/],
    ["meta", /^meta$/],
    ["note", /^object:a$/],
    ["picture", /^photo:copy$/],
  ])(
    "keeps the draft when its %s cannot be read, says so, and offers it at the next open",
    async (_what, key) => {
      const b = memoryDraftStores();
      const kept = await leftDraft(b);
      b.failReadsOf = key;
      const page = draftIn(b);
      expect(await page.open(K1, OPENED)).toEqual({
        offer: null,
        leftOut: [],
        backedUp: false,
      });
      expect(page.unread()).toBe(1);
      expect(page.said).toEqual(["storage"]);
      expect(page.backsUp()).toBe(false);
      // An edit of this visit is not written over what was not read.
      void page.saveObject(pin("a", "typed later"));
      void page.saveSettings({ needsNoGps: false });
      await page.idle();
      page.close();
      await settled();
      expect([...(b.spaces.get(editorDraftKey(K1))?.keys() ?? [])].sort()) //
        .toEqual(kept);

      b.failReadsOf = null;
      const { offer } = await draftIn(b).open(K1, OPENED);
      expect(offer?.settings?.needsNoGps).toBe(true);
      expect(offer?.objects.map((o) => o.id).sort()).toEqual(["a", "copy"]);
      expect(offer?.objects.find((o) => o.id === "a")).toMatchObject({
        caption: "typed here",
      });
      expect(offer?.files?.map((f) => f.asset.id)).toEqual([VOICE.id]);
    },
  );
});

/**
 * Why these tests matter: a file brought into the tour (a
 * voice, a model) exists nowhere but in this page until a save writes it.
 * The draft keeps its bytes as `asset:<id>` beside a list of the assets,
 * both before the record naming it, so a reload offers them back; a
 * record whose file did not survive is left out and said, since every
 * save of it would fail.
 */
describe("the files a draft keeps", () => {
  const STATUE: TourAsset = {
    id: "a".repeat(64),
    path: `content/${"a".repeat(64)}.glb`,
    kind: "model",
  };
  const MODEL: TourObject = {
    id: "m",
    kind: "model",
    view: "placed",
    station: "st-a",
    asset: STATUE.id,
    sizeM: 2,
    createdAtIso: "2026-11-07T00:00:00.000Z",
    geo: { lat: 48.5, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] },
  };
  const ASSET = `asset:${STATUE.id}`;

  async function keptModel(b: MemoryDraftStores): Promise<void> {
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    expect(await draft.saveAsset(STATUE, new Blob(["glTF-statue"]))).toBe(true);
    // The bytes and the list land before the record is asked for.
    const space = b.spaces.get(editorDraftKey(K1));
    expect(space?.has(ASSET)).toBe(true);
    expect(space?.has("assets")).toBe(true);
    await draft.saveObject(MODEL);
    await draft.idle();
    draft.close();
  }

  it("offers the file and the record naming it on the next open", async () => {
    const b = memoryDraftStores();
    await keptModel(b);
    const again = draftIn(b);
    const { offer } = await again.open(K1, tour(pin("a")));
    expect(offer?.objects.map((o) => o.id)).toEqual(["m"]);
    expect(offer?.files?.map((f) => f.asset)).toEqual([STATUE]);
    expect(await offer?.files?.[0]?.blob.text()).toBe("glTF-statue");
    expect(again.unread()).toBe(0);
  });

  // Why (follow-up: a draft model naming a missing asset): the file was
  // cleared from storage but the record was not; offered, every save of
  // the tour would fail with the parser's words.
  it("leaves out a record whose file is gone, and says the draft did not read whole", async () => {
    const b = memoryDraftStores();
    await keptModel(b);
    b.spaces.get(editorDraftKey(K1))?.delete(ASSET);
    const again = draftIn(b);
    const { offer } = await again.open(K1, tour(pin("a")));
    expect(offer?.objects.map((o) => o.id) ?? []).not.toContain("m");
    expect(offer?.files ?? []).toEqual([]);
    expect(again.unread()).toBe(1);
  });

  // Why: a long text's record naming a voice whose file is gone still
  // carries the visitor's words. Left out whole, every text edit of it is
  // lost with the voice; it is offered with the narration the opened file
  // gives it instead, and the loss is told.
  it("offers a long text whose voice is gone with the opened file's narration", async () => {
    const VOICE: TourAsset = {
      id: "b".repeat(64),
      path: `content/${"b".repeat(64)}.mp3`,
      kind: "audio",
    };
    const ESSAY: TourObject = {
      id: "e",
      kind: "longText",
      view: "reading",
      station: "st-a",
      title: "Essay",
      body: "Typed here.",
      narration: { audio: VOICE.id, synthetic: false },
      createdAtIso: "2026-11-07T00:00:00.000Z",
      geo: { lat: 48.5, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] },
    };
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveAsset(VOICE, new Blob(["voice"]));
    await draft.saveObject(ESSAY);
    await draft.idle();
    draft.close();
    b.spaces.get(editorDraftKey(K1))?.delete(`asset:${VOICE.id}`);
    const again = draftIn(b);
    const { offer } = await again.open(K1, tour(pin("a")));
    const essay = offer?.objects.find((o) => o.id === "e");
    expect(essay).toMatchObject({ body: "Typed here." });
    expect(essay !== undefined && "narration" in essay).toBe(false);
    expect(again.unread()).toBe(1);
  });

  it("says a file that did not land, as any write that did not", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    b.failPutsOf = /^/;
    expect(await draft.saveAsset(STATUE, new Blob(["x"]))).toBe(false);
    expect(draft.said).toEqual(["storage"]);
  });

  it("drops a file once a save landed with it, and offers none the opened file lists", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    await draft.saveObject(MODEL);
    const written = tourOf([pin("a"), MODEL], { assets: [STATUE] });
    draft.writes().built(written);
    draft.writes().landed(written, K1);
    await draft.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(ASSET)).toBe(false);
    draft.close();
    const again = draftIn(b);
    const { offer } = await again.open(K1, written);
    expect(offer?.files ?? []).toEqual([]);
  });

  it("carries its files when a download moves the key", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    await draft.saveObject(MODEL);
    draft.writes().moved(K2);
    await draft.idle();
    draft.close();
    const { offer } = await draftIn(b).open(K2, tour(pin("a")));
    expect(offer?.objects.map((o) => o.id)).toEqual(["m"]);
    expect(offer?.files?.map((f) => f.asset.id)).toEqual([STATUE.id]);
  });

  // Why: a new station's story may hold a model brought in this visit.
  // Its frame is kept in the settings record and reads only against a tour
  // declaring the file; read against the opened file alone, before the
  // held files are known, it is lost and the station comes back empty.
  it("offers a new station whose story names a file brought in", async () => {
    const station = {
      id: "s-new",
      geo: {
        lat: 48.5205,
        lon: 9.0,
        alt: 340,
        rotation: [0, 0, 0, 1] as const,
      },
      activateRadiusM: 50,
      foundRadiusM: 25,
      hint: "arrow" as const,
      ...stationContent([
        storyOf("story-102", [
          {
            id: "statue-block",
            kind: "model" as const,
            view: "hotspots" as const,
            asset: STATUE.id,
            sizeM: 2,
            createdAtIso: "2026-11-07T00:00:00.000Z",
            pose: {
              position: [0, 0, 0] as [number, number, number],
              rotation: [0, 0, 0, 1] as [number, number, number, number],
            },
          },
        ]),
      ]),
    };
    const b = memoryDraftStores();
    const draft = draftIn(b);
    const opened = tour(pin("a"));
    await draft.open(K1, opened);
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    void draft.saveObject({
      ...pin("a"),
      geo: { lat: 48.5205, lon: 9.0, alt: 340, headingDeg: 0 },
      station: "s-new",
    });
    void draft.saveSettings({ needsNoGps: false, createdStations: [station] });
    await draft.idle();
    draft.close();
    const again = draftIn(b);
    const { offer } = await again.open(K1, opened);
    expect(offer?.settings?.createdStations).toEqual([station]);
    expect(again.unread()).toBe(0);
  });

  // Why: a key move writes the records and the files into the new key's
  // namespace. A small record landing before a large file leaves, for a
  // tab closed mid-move, a record naming a file the new key lacks: the
  // reopen drops that record whole. The records wait for the files.
  it("a key move writes a record only after the files it may name", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    await draft.saveObject(MODEL);
    await draft.idle();
    b.holdPutsOf = /^asset:/;
    draft.writes().moved(K2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The tab closes here: what the new key holds is all a reopen finds.
    const closed = memoryDraftStores();
    closed.spaces.set(
      editorDraftKey(K2),
      new Map(b.spaces.get(editorDraftKey(K2))),
    );
    const cut = draftIn(closed);
    await cut.open(K2, tour(pin("a")));
    expect(cut.unread()).toBe(0);
    b.releasePuts();
    await draft.idle();
    draft.close();
    const again = draftIn(b);
    const { offer } = await again.open(K2, tour(pin("a")));
    expect(offer?.objects.map((o) => o.id)).toEqual(["m"]);
    expect(offer?.files?.map((f) => f.asset.id)).toEqual([STATUE.id]);
  });

  // Why: a file whose write did not land is not held, and a narration
  // naming it stays out of the record. That knowledge is about one open:
  // the same bytes (one content hash) kept by another tour's draft, or
  // carried by a key move, are held, and a record naming them written
  // without its narration loses it after a reload.
  it("forgets a file not kept when the draft closes, and once a key move carried it", async () => {
    const b = memoryDraftStores();
    await keptModel(b);
    const draft = draftIn(b);
    await draft.open(K2, tour(pin("a")));
    b.failPutsOf = /^/;
    expect(await draft.saveAsset(STATUE, new Blob(["glTF-statue"]))).toBe(
      false,
    );
    expect(draft.holdsFile(STATUE.id)).toBe(false);
    b.failPutsOf = null;
    draft.close();
    const { offer } = await draft.open(K1, tour(pin("a")));
    expect(offer?.files?.map((f) => f.asset.id)).toEqual([STATUE.id]);
    expect(draft.holdsFile(STATUE.id)).toBe(true);
    draft.close();

    const moving = draftIn(b);
    await moving.open(K2, tour(pin("a")));
    b.failPutsOf = /^/;
    await moving.saveAsset(STATUE, new Blob(["glTF-statue"]));
    b.failPutsOf = null;
    moving.writes().moved(K1);
    await moving.idle();
    expect(moving.holdsFile(STATUE.id)).toBe(true);
  });

  // Why: only a record naming a file has to wait for it in a key move. A
  // record naming none (a text edit) must reach the new key at once, or a
  // tab closed while a large file is still being written keeps it only in
  // the old key, which only the old file reaches.
  it("a key move writes a record naming no file without waiting for the files", async () => {
    const b = memoryDraftStores();
    const draft = draftIn(b);
    await draft.open(K1, tour(pin("a")));
    await draft.saveAsset(STATUE, new Blob(["glTF-statue"]));
    await draft.saveObject(MODEL);
    await draft.saveObject(pin("a", "Edited before the move"));
    await draft.idle();
    b.holdPutsOf = /^asset:/;
    draft.writes().moved(K2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const closed = memoryDraftStores();
    closed.spaces.set(
      editorDraftKey(K2),
      new Map(b.spaces.get(editorDraftKey(K2))),
    );
    const { offer } = await draftIn(closed).open(K2, tour(pin("a")));
    expect(offer?.objects.map((o) => o.id)).toEqual(["a"]);
    b.releasePuts();
    await draft.idle();
  });

  it("drops the offered files a discard turns down", async () => {
    const b = memoryDraftStores();
    await keptModel(b);
    const again = draftIn(b);
    await again.open(K1, tour(pin("a")));
    expect(await again.discard()).toBe(true);
    await again.idle();
    expect(b.spaces.get(editorDraftKey(K1))?.has(ASSET)).toBe(false);
  });
});
