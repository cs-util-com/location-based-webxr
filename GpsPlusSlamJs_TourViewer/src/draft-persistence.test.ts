/**
 * Why these tests matter. This is the layer between "a creator placed a
 * pin" and "bytes that survive the process being killed", and its failure
 * modes are all quiet:
 *
 * - a corrupt record that takes the whole draft with it, rather than just
 *   itself (the reason each object has its own file);
 * - a photo RECORD restored without its BYTES, which would name a content
 *   entry the rebuilt zip does not contain - the PR #435 failure;
 * - a draft whose objects come back in a different order each time;
 * - a draft with no meta file being appended to whichever tour happens to
 *   be open.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import {
  createEmptyTourManifest,
  parseTourManifest,
  serializeTourManifest,
  tourObjectRecord,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";

import {
  CODES_REJECTED,
  copyDraftEntry,
  deletedKey,
  discardOlderFormatDraft,
  draftEntryOf,
  draftRecordOf,
  metaRejectedIds,
  readDraftCodes,
  readSettingsText,
  SETTINGS_KEY,
  SETTINGS_REJECTED,
  storedMeta,
  isOlderVersionDraft,
  META_KEY,
  objectKey,
  visitKey,
  writeDraftVisit,
  CODES_KEY,
  parseDraftObject,
  photoKey,
  readDraft,
  removeDraftEntry,
  removeDraftObject,
  addDraftBaseKey,
  parseDraftBase,
  writeDraftBase,
  writeDraftEdit,
  writeDraftDeletion,
  writeDraftLiveRecord,
  writeDraftCodes,
  writeDraftMeta,
  writeDraftObject,
  fileKey,
  fileBytesKey,
  writeDraftFile,
} from "./draft-persistence.js";
import "./test-support/tour-of.js";
import { createCreatorDocument } from "./creator-document.js";
import { draftObjectsSuperseded } from "./authoring-draft.js";
import { tourOf } from "./test-support/tour-of.js";
import { manifestToWrite } from "./tour-document.js";
import { createTourViewerStore } from "./tour-viewer-session.js";
import type { VisitLogEntry } from "./visit-log.js";
import { objectContentKey } from "./authoring-draft.js";
import { captionOf, withCaption } from "./test-support/tour-of.js";
import { memoryDraftStore } from "./test-support/memory-draft-stores.js";

function pin(
  id: string,
  createdAtIso = "2026-09-09T00:00:00.000Z",
): TourObject {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: id,
    createdAtIso,
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

function photo(
  id: string,
  createdAtIso = "2026-09-09T00:00:01.000Z",
): TourObject {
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
    createdAtIso,
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

const META = { tourUrl: "https://h/t.zip", sizeM: 0.16 };

describe("readDraft", () => {
  it("round-trips the meta and every placed object", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, { ...META, sizeM: 0.2 });
    await writeDraftObject(store, pin("a"));
    await writeDraftObject(store, photo("b"), new Blob([new Uint8Array([9])]));
    const read = await readDraft(store);
    expect(read?.draft.tourUrl).toBe("https://h/t.zip");
    // The printed size is in here because a crash loses it: the field is
    // rewritten from the framework default on every load, so without this
    // a creator who printed at 20 cm would re-enter AR solving against 16.
    expect(read?.draft.sizeM).toBe(0.2);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["a", "b"]);
    expect(read?.photos.get("b")).toBeDefined();
  });

  it("gives nothing at all without a meta file", async () => {
    // A directory of objects with no meta cannot say which tour it belongs
    // to, and guessing is how a draft is appended to the wrong zip.
    const store = memoryDraftStore();
    await writeDraftObject(store, pin("a"));
    expect(await readDraft(store)).toBeUndefined();
  });

  it("drops one corrupt record and keeps the rest", async () => {
    // The whole reason each object has its own file. A truncated write, or
    // a record from an older version of the app, must cost itself.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("good"));
    await store.put(objectKey("broken"), "{ not json");
    await store.put(objectKey("wrong-shape"), JSON.stringify({ id: "x" }));
    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["good"]);
  });

  it("drops a photo record whose bytes are gone", async () => {
    // A photo record without its bytes names a `content/<id>.jpg` the
    // rebuilt zip does not contain - the exact shape of the PR #435 bug,
    // and worse here because it would be introduced by the safety net.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, photo("p"), new Blob(["x"]));
    store.files.delete(photoKey("p"));
    expect((await readDraft(store))?.draft.objects).toEqual([]);
  });

  it("hands back the photo's bytes, not the store's snapshot of the entry, and drops a photo whose entry does not read", async () => {
    // The OPFS store hands out `handle.getFile()`, a snapshot whose reads
    // fail once the entry is written again - and a restore rewrites that
    // very entry, which made every later save fail. A snapshot that does
    // not read at all is a missing photo, never a record the save cannot
    // build.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    const snapshot = new Blob(["bytes of p"]);
    await writeDraftObject(store, photo("p"), snapshot);
    await writeDraftObject(store, photo("q"), new Blob(["bytes of q"]));
    const unreadable = new Blob(["x"]);
    const notReadable = (): Promise<never> =>
      Promise.reject(new DOMException("changed", "NotReadableError"));
    unreadable.arrayBuffer = notReadable;
    store.files.set(photoKey("q"), unreadable);
    const read = await readDraft(store);
    // The entry written again: the snapshot stops reading.
    snapshot.arrayBuffer = notReadable;
    snapshot.text = notReadable;
    expect(await read?.photos.get("p")?.text()).toBe("bytes of p");
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["p"]);
    const editors = await readDraft(store, { photoBytesRequired: false });
    expect(editors?.photos.has("q")).toBe(false);
  });

  it("returns the objects in a stable order (property)", async () => {
    // The store lists in whatever order the directory yields. A tour whose
    // objects shuffle between restores would produce a different tour.json
    // each time, for no reason a reader could see.
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.integer({ min: 0, max: 40 }), {
          minLength: 1,
          maxLength: 8,
        }),
        async (seconds) => {
          const store = memoryDraftStore();
          await writeDraftMeta(store, META);
          for (const s of seconds) {
            const at = `2026-09-09T00:00:${String(s).padStart(2, "0")}.000Z`;
            await writeDraftObject(store, pin(`id-${String(s)}`, at));
          }
          const first = (await readDraft(store))?.draft.objects.map(
            (o) => o.id,
          );
          const second = (await readDraft(store))?.draft.objects.map(
            (o) => o.id,
          );
          expect(first).toEqual(second);
          // ...and it is the order they were placed in.
          expect(first).toEqual(
            [...seconds].sort((a, b) => a - b).map((s) => `id-${String(s)}`),
          );
        },
      ),
    );
  });
});

describe("parseDraftObject", () => {
  it("accepts what the manifest accepts and refuses what it refuses", () => {
    // Validation is the manifest's own, on purpose: a draft must never
    // hold something the finish would later reject, and a second validator
    // here is how the two would come to disagree.
    expect(
      parseDraftObject(JSON.stringify(tourObjectRecord(pin("a"))))?.id,
    ).toBe("a");
    for (const bad of ["", "null", "{}", '{"id":"a"}', "[1,2]"]) {
      expect(parseDraftObject(bad), bad).toBeNull();
    }
  });
});

describe("writeDraftObject", () => {
  it("reports failure when the photo bytes could not be stored", async () => {
    // Half a photo is worse than none: the caller says persistence is off
    // rather than believing the walk is safe.
    const failing: DraftFileStore = {
      put: (key) => Promise.resolve(!key.startsWith("photo:")),
      getText: () => Promise.resolve(undefined),
      getBlob: () => Promise.resolve(undefined),
      keys: () => Promise.resolve([]),
      remove: () => Promise.resolve(),
      clear: () => Promise.resolve(),
    };
    expect(await writeDraftObject(failing, photo("p"), new Blob(["x"]))).toBe(
      false,
    );
  });
});

describe("the meta's own validation", () => {
  it("keeps the walk when the level does not read, and drops only the measurement", async () => {
    // Why this test matters: `level` is the field that travels furthest -
    // it reaches the archive path builder, which throws on an id it cannot
    // write, leaving the creator an opaque finish failure at the moment
    // they have finished walking. So an unreadable one must never reach
    // the finish.
    //
    // But it must not take the DRAFT with it either. Every placement the
    // creator made is in the same directory, and the module's own rule two
    // screens up is that a record which does not read costs itself and
    // nothing else. A level that does not read means "no measurement yet",
    // which is a shape the whole flow already supports (M1/M3 review #10).
    //
    // The last three are ids that ARE strings and still cannot be written:
    // the framework rejects a separator and a `..` segment, so a check of
    // `typeof === "string"` would report this guard closed while the
    // opaque finish failure stayed reachable (PR #438 review, second pass).
    for (const level of [
      {},
      [],
      { id: 5 },
      { id: "a" },
      { json: "{}" },
      7,
      { id: "../escape", json: "{}" },
      { id: "a/b", json: "{}" },
      { id: "", json: "{}" },
    ]) {
      const store = memoryDraftStore();
      store.files.set("meta", JSON.stringify(META));
      store.files.set(CODES_KEY, JSON.stringify({ level }));
      await writeDraftObject(store, pin("a"));
      const read = await readDraft(store);
      expect(read, JSON.stringify(level)).toBeDefined();
      expect(read?.draft.level, JSON.stringify(level)).toBeNull();
      expect(read?.draft.objects, JSON.stringify(level)).toHaveLength(1);
    }
  });

  it("accepts the two shapes a level really has", async () => {
    const withLevel = memoryDraftStore();
    await writeDraftMeta(withLevel, META);
    await writeDraftCodes(withLevel, {
      level: { id: "abc", json: "{}" },
      levels: [],
    });
    expect((await readDraft(withLevel))?.draft.level).toEqual({
      id: "abc",
      json: "{}",
    });
    const withoutLevel = memoryDraftStore();
    await writeDraftMeta(withoutLevel, META);
    expect((await readDraft(withoutLevel))?.draft.level).toBeNull();
  });
});

describe("the codes an older meta carried are not read (debug-captures plan M3b, D5)", () => {
  // Why: the codes have a record of their own (`CODES_KEY`), and the
  // phone's old meta fields are not read - no tours exist yet, so there
  // is no old draft to carry over (D5). Reading them as a fallback was a
  // second source of codes: after a claim of a rejected id rewrote the
  // meta, an old draft's codes were lost anyway. A meta with code fields
  // still reads for what the meta holds today, its size.
  const BEFORE_M3B =
    '{"tourUrl":"https://h/t.zip","sizeM":0.2,"level":{"id":"a1b2c3d4e5f6","json":"{\\"version\\":1}"},"levels":[{"id":"a1b2c3d4e5f6","json":"{\\"version\\":1}"}]}';

  it("reads its size, and no codes", async () => {
    const store = memoryDraftStore();
    await store.put("meta", BEFORE_M3B);
    await writeDraftObject(store, pin("a"));
    const read = await readDraft(store);
    expect(read?.draft.sizeM).toBe(0.2);
    expect(read?.draft.level).toBeNull();
    expect(read?.draft.levels).toEqual([]);
  });
});

describe("several codes in the draft (code book plan M4c-1)", () => {
  // Why these tests matter: a meta held ONE level, so a crash after a
  // Finish but before its upload lost every other code measured on the
  // page. `levels` keeps them all, and `level` the code in hand. Kept in
  // the draft's codes record since plan M3b (`CODES_KEY`).
  it("keeps every code, and the code in hand", async () => {
    const store = memoryDraftStore();
    const a = { id: "aaaaaaaaaaa1", json: '{"a":1}' };
    const b = { id: "bbbbbbbbbbb2", json: '{"b":1}' };
    await writeDraftMeta(store, META);
    await writeDraftCodes(store, { level: b, levels: [a, b] });
    const read = await readDraft(store);
    expect(read?.draft.level).toEqual(b);
    expect(read?.draft.levels).toEqual([a, b]);
  });

  it("drops a code that does not read and keeps the others", async () => {
    const store = memoryDraftStore();
    const a = { id: "aaaaaaaaaaa1", json: "{}" };
    store.files.set("meta", JSON.stringify(META));
    store.files.set(
      CODES_KEY,
      JSON.stringify({
        level: null,
        levels: [a, { id: "../escape", json: "{}" }, { id: 5 }, 7],
      }),
    );
    expect((await readDraft(store))?.draft.levels).toEqual([a]);
  });

  it("reads no codes from a meta without a level", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    expect((await readDraft(store))?.draft.levels).toEqual([]);
  });
});

describe("the settings and codes records' rejections", () => {
  const LEVEL = { id: "old", json: "{}" };

  // Why: "Delete it" names the codes record in the commit; a crash before
  // the record is written again must leave the old codes inert, by the
  // same rule as the settings record.
  it("reads no codes the meta rejects, and keeps the entry while the file is on disk", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, { ...META, rejected: [CODES_REJECTED] });
    await writeDraftCodes(store, { level: LEVEL, levels: [LEVEL] });
    expect(await readDraftCodes(store)).toEqual({ level: null, levels: [] });
    const read = await readDraft(store);
    expect(read?.draft.level).toBeNull();
    expect(read?.rejectedIds).toEqual([CODES_REJECTED]);
    await store.remove(CODES_KEY);
    expect((await readDraft(store))?.rejectedIds, "pruned").toEqual([]);
  });

  // Why: the settings record's reader reads the meta by readDraft's own
  // rule (`isMeta`): a file that is no meta rejects nothing, whatever
  // list it carries, as it says nothing of the draft at all.
  it("reads the settings record past a file that is no meta", async () => {
    const store = memoryDraftStore();
    await store.put(
      META_KEY,
      JSON.stringify({ rejected: [SETTINGS_REJECTED] }),
    );
    await store.put(SETTINGS_KEY, "{}");
    expect(await readSettingsText(store)).toBe("{}");
    await writeDraftMeta(store, { ...META, rejected: [SETTINGS_REJECTED] });
    expect(await readSettingsText(store), "a meta rejects it").toBeUndefined();
  });

  // Why: a write that runs once its tour is no longer the open one rewrites
  // the meta with the tour and the size it finds there. A file that is no
  // meta must read as none, or its fields would be written on as real ones.
  it("hands back the stored tour, size and rejections, and nothing for a file that is no meta", async () => {
    const store = memoryDraftStore();
    expect(await storedMeta(store), "no file").toBeUndefined();
    await writeDraftMeta(store, { ...META, rejected: ["gone"] });
    expect(await storedMeta(store)).toMatchObject({
      tourUrl: META.tourUrl,
      sizeM: META.sizeM,
    });
    expect(await metaRejectedIds(store)).toEqual(["gone"]);
    await store.put(META_KEY, JSON.stringify({ rejected: ["gone"] }));
    expect(await storedMeta(store), "no meta").toBeUndefined();
    expect(await metaRejectedIds(store)).toEqual([]);
  });
});

describe("a rejection recorded in the meta is the commit point", () => {
  /**
   * Why these tests matter. Until now a discard rewrote the meta and then
   * deleted the rejected object files WITHOUT awaiting them, so the moment
   * a rejection became true was spread across several writes. A reload
   * landing between them - or a delete that simply failed - found a valid
   * meta plus files that were still there, and the draft the creator had
   * just thrown away was offered a second time. Recording the rejection in
   * the meta makes ONE write the commit point, and these are the tests
   * that fail if the read stops honouring it.
   */

  it("hides an object the meta lists as rejected, though its file is still on disk", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, { ...META, rejected: ["gone"] });
    await writeDraftObject(store, pin("gone"));
    await writeDraftObject(store, pin("kept"));

    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["kept"]);
    expect(
      store.files.has(objectKey("gone")),
      "the file is deliberately still there - that is the whole point",
    ).toBe(true);
  });

  it("hides a rejected photo's BYTES as well as its record", async () => {
    // The photos map is what the finish writes as zip content. A rejected
    // photo whose bytes came back would name an entry the creator threw
    // away, which is the PR #435 failure from the other direction.
    const store = memoryDraftStore();
    await writeDraftMeta(store, { ...META, rejected: ["shot"] });
    await writeDraftObject(
      store,
      photo("shot"),
      new Blob([new Uint8Array([1])]),
    );

    const read = await readDraft(store);
    expect(read?.draft.objects).toEqual([]);
    expect(read?.photos.get("shot")).toBeUndefined();
  });

  it("carries a rejection forward only while its files remain", async () => {
    // The list is rewritten on every meta write, so unpruned it would grow
    // for the life of the tour. The ids that still have files are both the
    // prune (everything else drops out) and the sweep list - those are the
    // deletes that did not finish, and nothing else would ever reclaim
    // them now that `clear` has no caller.
    const store = memoryDraftStore();
    await writeDraftMeta(store, {
      ...META,
      rejected: ["already-swept", "still-there"],
    });
    await writeDraftObject(store, pin("still-there"));

    const read = await readDraft(store);
    expect(read?.rejectedIds).toEqual(["still-there"]);
  });

  it("treats a meta with no rejected list as no rejection", async () => {
    // Every meta file already on a real device is this shape. A
    // compatibility break here would hide a draft nobody rejected.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));

    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["a"]);
    expect(read?.rejectedIds).toEqual([]);
  });

  it("treats a malformed rejected list as no rejection, never as a total one", async () => {
    // Which way this fails is a real decision. Reading a corrupt list as
    // "everything is rejected" would hide work the creator never threw
    // away - silent data loss, the exact failure this feature has produced
    // four times. Reading it as "nothing is rejected" costs at worst a
    // prompt shown twice. So it fails towards offering.
    const store = memoryDraftStore();
    await store.put(
      "meta",
      JSON.stringify({ ...META, rejected: "not-an-array" }),
    );
    await writeDraftObject(store, pin("a"));

    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["a"]);
    expect(read?.rejectedIds).toEqual([]);
  });

  it("ignores a non-string entry without discarding the rest of the list", async () => {
    const store = memoryDraftStore();
    await store.put(
      "meta",
      JSON.stringify({ ...META, rejected: ["gone", 7, null] }),
    );
    await writeDraftObject(store, pin("gone"));
    await writeDraftObject(store, pin("kept"));

    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["kept"]);
  });
});

describe("a meta from before the automatic code spots (code book plan M6)", () => {
  // Why: until M6 the meta carried the move prompt's answers. A creator's
  // draft from then must still restore; the answers are simply not read.
  it("reads a meta that still carries the move prompt's answers", async () => {
    const store = memoryDraftStore();
    await store.put(
      "meta",
      JSON.stringify({
        ...META,
        moveAnswers: [
          {
            levelId: "lvl",
            northM: 40,
            eastM: -3,
            answer: "second-copy",
            savedKey: "0badf00d",
          },
        ],
      }),
    );
    await writeDraftObject(store, pin("a"));
    const read = await readDraft(store);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["a"]);
    expect(read).not.toHaveProperty("moveAnswers");
  });
});

describe("a deletion is its own file (a tombstone, authoring plan 2026-09-28-0953 §3.4)", () => {
  /**
   * Why these tests matter. Deleting an object the hosted zip carries is
   * work the draft must survive a crash with - the delete has to reach the
   * next Finish - and it cannot live in the meta, which is rewritten on
   * every mint and finish from memory: a meta written before the creator
   * restores a draft would drop the deletions it held, and the deleted
   * object would come back. One file per deletion, like one per object.
   */

  it("records the deletion and hides the object's record and bytes, though they were on disk", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, photo("shot"), new Blob(["x"]));
    await writeDraftObject(store, pin("kept"));
    expect(await writeDraftDeletion(store, "shot")).toBe(true);
    // A crash between the tombstone and the record's removal leaves both;
    // the tombstone outranks the record.
    await store.put(objectKey("shot"), JSON.stringify(photo("shot")));

    const read = await readDraft(store);
    expect(read?.draft.deleted).toEqual(["shot"]);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["kept"]);
    expect(read?.photos.get("shot")).toBeUndefined();
  });

  it("removes the object's own files once the tombstone is written", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, photo("shot"), new Blob(["x"]));
    await writeDraftDeletion(store, "shot");
    expect(store.files.has(objectKey("shot"))).toBe(false);
    expect(store.files.has(photoKey("shot"))).toBe(false);
    expect(store.files.has(deletedKey("shot"))).toBe(true);
  });

  it("lists a tombstone among the stored ids, so a discard or a spent draft sweeps it", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftDeletion(store, "gone");
    const read = await readDraft(store);
    expect(read?.storedIds).toEqual(["gone"]);
    await removeDraftObject(store, "gone");
    expect(store.files.has(deletedKey("gone"))).toBe(false);
  });

  // The meta's rejected list outranks every file of an id, tombstones
  // included, so WHICH of the two was written last decides - and that
  // order is the writer's job (`creator-draft.ts` `writeEntry`). A test
  // that wrote the rejection first and the tombstone
  // after, and expected the tombstone ignored, pinned the defect: a
  // deletion made after a rejection was lost at the next open. These two
  // pin the protocol instead, from both sides; the crash paths through the
  // real writer are in `creator-setup.test.ts` ("the order of the draft's
  // writes").
  it("counts a tombstone written after the meta stopped rejecting its id", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, { ...META, rejected: ["gone"] });
    // The claim: the meta stops rejecting the id, then the deletion lands.
    await writeDraftMeta(store, { ...META, rejected: [] });
    await writeDraftDeletion(store, "gone");
    expect((await readDraft(store))?.draft.deleted).toEqual(["gone"]);
  });

  it("refuses a tombstone whose id a later meta write rejects", async () => {
    // "Delete it" on a draft holding a deletion throws the deletion away.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftDeletion(store, "gone");
    await writeDraftMeta(store, { ...META, rejected: ["gone"] });
    const read = await readDraft(store);
    expect(read?.draft.deleted).toEqual([]);
    expect(read?.rejectedIds, "and the next open sweeps it").toEqual(["gone"]);
  });

  it("reports a refused tombstone write, and then keeps the object's files", async () => {
    // A tombstone that did not land must not be followed by the removal of
    // the record: that would be a delete that is neither on disk as a
    // deletion nor recoverable as an object.
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));
    const refusing: typeof store = {
      ...store,
      put: () => Promise.resolve(false),
    };
    expect(await writeDraftDeletion(refusing, "a")).toBe(false);
    expect(store.files.has(objectKey("a"))).toBe(true);
  });
});

describe("an AR visit's log is its own file (authoring plan 2026-09-28-0953 M3b)", () => {
  // Why these tests matter: the summary after Finish judges each code from
  // every visit that measured it, and the store forgets a visit at every AR
  // exit. A reload must therefore bring each visit back from the draft -
  // and a draft the creator throws away, or one the hosted zip already
  // carries, must take its visits with it, through the same commit point
  // as its objects.
  const visit = (visitId: string): VisitLogEntry => ({
    visitId,
    atMs: 5,
    gpsAccuracyM: 4,
    baselineM: 30,
    gps: [{ lat: 47.5, lng: 8.7, accuracy: 4 }],
    fused: [{ lat: 47.5001, lng: 8.7 }],
    codes: [
      {
        levelId: "lvl",
        geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 10 },
      },
    ],
  });

  it("comes back after a reload, one file per visit", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    expect(await writeDraftVisit(store, visit("page1-0"))).toBe(true);
    expect(await writeDraftVisit(store, visit("page1-1"))).toBe(true);
    expect(store.files.has(visitKey("page1-0"))).toBe(true);
    // A new read of the same files: what a reload does.
    const read = await readDraft(store);
    expect(read?.visits.map((v) => v.visitId)).toEqual(["page1-0", "page1-1"]);
    expect(read?.visits[0]?.codes[0]?.levelId).toBe("lvl");
    expect(read?.visits[0]?.gps).toEqual([
      { lat: 47.5, lng: 8.7, accuracy: 4 },
    ]);
    // A visit is not an object: nothing to offer, nothing in the zip.
    expect(read?.draft.objects).toEqual([]);
  });

  it("costs a corrupt visit file only itself", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftVisit(store, visit("good"));
    await store.put(visitKey("broken"), "{ not json");
    const read = await readDraft(store);
    expect(read?.visits.map((v) => v.visitId)).toEqual(["good"]);
    // Still a stored id, so a discard or a spent draft sweeps the file.
    expect(read?.storedIds).toContain("broken");
  });

  it("is swept with a rejected draft: hidden by the meta, removed with its id", async () => {
    const store = memoryDraftStore();
    await writeDraftVisit(store, visit("old-0"));
    await writeDraftMeta(store, { ...META, rejected: ["old-0"] });
    const read = await readDraft(store);
    expect(read?.visits).toEqual([]);
    // Still on disk, so carried forward until the sweep removes it.
    expect(read?.rejectedIds).toEqual(["old-0"]);
    await removeDraftObject(store, "old-0");
    expect(store.files.has(visitKey("old-0"))).toBe(false);
  });

  it("names its file apart from an object's, so an object id never reads as a visit", async () => {
    expect(visitKey("a")).not.toBe(objectKey("a"));
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));
    expect((await readDraft(store))?.visits).toEqual([]);
  });
});

describe("object records of an earlier format", () => {
  // Why this matters: an object record is the framework's `format: 4`
  // record (a block, a picture's asset entry, the geo pose). A record an
  // earlier app wrote (a `kind: "pin"` object with a `label`, or a photo
  // with its image path) belongs to a tour of an earlier format, which the
  // app now refuses, deleting its draft with it. Until then such a record
  // must read as nothing, never as a half-read object the Finish would
  // write wrongly.
  it("reads a record an earlier app wrote as nothing, and the draft's own records as the objects they were", async () => {
    const store = memoryDraftStore();
    store.files.set(
      "meta",
      JSON.stringify({
        tourUrl: "https://host/tour.zip",
        sizeM: 0.2,
        level: null,
      }),
    );
    store.files.set(
      "object:old",
      JSON.stringify({
        id: "old",
        kind: "pin",
        label: "The old gate",
        createdAtIso: "2026-09-20T10:00:00.000Z",
        geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 12 },
      }),
    );
    store.files.set(
      "object:oldphoto",
      JSON.stringify({
        id: "oldphoto",
        kind: "photo",
        image: "content/oldphoto.jpg",
        imageWidth: 640,
        imageHeight: 480,
        createdAtIso: "2026-09-20T10:01:00.000Z",
        geo: { lat: 47.5, lon: 8.7, alt: 401, rotation: [0, 0, 0, 1] },
      }),
    );
    store.files.set("photo:oldphoto", new Blob(["jpeg"]));
    // The draft's own records, as this app writes them.
    await writeDraftObject(store, withCaption(pin("p1"), "The new gate"));
    await writeDraftObject(store, photo("f1"), new Blob(["jpeg"]));
    const stored = await readDraft(store);
    expect(stored?.draft.objects.map((o) => o.id).sort()).toEqual(["f1", "p1"]);
    expect(stored?.photos.has("f1")).toBe(true);
    expect(stored?.photos.has("oldphoto")).toBe(false);
    // As the page does: the draft restored into the tour it opened (here
    // one without tour.json), then written - at version 4, reading back as
    // the objects the draft held.
    const tourStore = createTourViewerStore();
    const doc = createCreatorDocument(tourStore);
    doc.open(createEmptyTourManifest());
    doc.restore(
      {
        objects: stored?.draft.objects ?? [],
        deleted: [],
        pictures: stored?.photos ?? new Map(),
      },
      "the draft",
    );
    const finished: unknown = JSON.parse(
      serializeTourManifest(
        manifestToWrite(tourStore.getState().tourDocument)!,
      ),
    );
    expect(finished).toMatchObject({ version: 5, minor: 0 });
    const read = tourObjects(parseTourManifest(finished));
    expect(read.map((o) => [o.id, o.kind]).sort()).toEqual([
      ["f1", "picture"],
      ["p1", "shortText"],
    ]);
    for (const o of read) {
      const draft = stored!.draft.objects.find((d) => d.id === o.id)!;
      expect(o.geo.lat).toBeCloseTo(draft.geo.lat, 9);
      expect(o.geo.lon).toBeCloseTo(draft.geo.lon, 9);
      expect(o.geo.alt).toBeCloseTo(draft.geo.alt, 6);
    }
  });
});

describe("isOlderVersionDraft: a meta this version wrote", () => {
  // Why this matters: a refused older copy of a tour shares its draft with
  // the current copy (the same tour id). A draft this version worked on -
  // restored, a code measured, an object deleted - without placing a new
  // object holds only the older version's records, and read as an older
  // version's draft: the refusal of the older copy deleted the current
  // copy's work. The meta this version writes says which version wrote it.
  it("is false once this version wrote the meta, whatever its object records", async () => {
    const store = memoryDraftStore();
    store.files.set(
      objectKey("old"),
      JSON.stringify({ id: "old", kind: "pin", label: "The old gate" }),
    );
    store.files.set(META_KEY, JSON.stringify(META));
    expect(await isOlderVersionDraft(store), "an older version's meta").toBe(
      true,
    );
    await writeDraftMeta(store, META);
    expect(await isOlderVersionDraft(store)).toBe(false);
    // The meta still reads as the draft's: the stamp is no field of it.
    expect((await readDraft(store))?.draft.tourUrl).toBe(META.tourUrl);
  });
});

describe("discardOlderFormatDraft", () => {
  // Why this matters: no reader for an older format exists, and a refusal
  // never reaches two kinds of older draft: the sample's (its rebuilt file
  // is never refused) and one holding only frames. Kept, such a draft would
  // restore half: its object records read, its frames are dropped.
  it("empties a draft whose meta is below this format, frames-only among them", async () => {
    for (const format of [3, 4]) {
      const store = memoryDraftStore();
      store.files.set(META_KEY, JSON.stringify({ ...META, format }));
      store.files.set("settings.json", "{}");
      expect(await discardOlderFormatDraft(store)).toBe(true);
      expect([...store.files.keys()]).toEqual([]);
    }
  });

  it("keeps a draft of this format, an unstamped one, one with no meta and one whose meta does not read", async () => {
    const stamped = memoryDraftStore();
    await writeDraftMeta(stamped, META);
    expect(await discardOlderFormatDraft(stamped)).toBe(false);
    expect(stamped.files.has(META_KEY)).toBe(true);
    const metaless = memoryDraftStore();
    metaless.files.set(objectKey("a"), "{}");
    expect(await discardOlderFormatDraft(metaless)).toBe(false);
    expect(metaless.files.size).toBe(1);
    const unreadable = memoryDraftStore();
    unreadable.files.set(META_KEY, "not json");
    expect(await discardOlderFormatDraft(unreadable)).toBe(false);
    expect(unreadable.files.size).toBe(1);
  });

  it("says no when the store fails", async () => {
    const store = memoryDraftStore();
    store.files.set(META_KEY, JSON.stringify(META));
    store.clear = () => Promise.reject(new Error("quota"));
    expect(await discardOlderFormatDraft(store)).toBe(false);
  });
});

describe("the bases of a draft's objects (M6 E2p)", () => {
  // Why: a base says which hosted version the phone's record started from
  // (or reached), so a newer edit elsewhere wins over it; it must survive
  // a reload, go with its object, and be absent - not empty - in a draft
  // from before E2p, which then behaves as before.
  it("round-trips a base beside its object, and drops it with the object", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));
    expect(await addDraftBaseKey(store, "a", "seen", "the-hosted-key")).toBe(
      true,
    );
    expect(await addDraftBaseKey(store, "a", "written", "a-finish-key")).toBe(
      true,
    );
    const read = await readDraft(store);
    expect(read?.draft.bases?.get("a")).toEqual({
      seen: ["the-hosted-key"],
      written: ["a-finish-key"],
    });
    await removeDraftObject(store, "a");
    expect([...store.files.keys()].some((k) => k.endsWith(":a"))).toBe(false);
  });

  it("has no bases at all in a draft from before E2p", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));
    expect((await readDraft(store))?.draft.bases).toBeUndefined();
  });
});

describe("writeDraftEdit (M6 E2p)", () => {
  // Why: every write of an object adds the version the page opened as
  // seen; the list only grows, so two edits in one load or across loads
  // can never forget a version this device knew (re-review #1, #2).
  it("adds the given seen version, keeps the earlier ones, and adds none on undefined", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    const hosted = pin("a");
    const later = { ...hosted, caption: "a later version" };
    await writeDraftEdit(
      store,
      withCaption(hosted, "one"),
      undefined,
      objectContentKey(hosted),
    );
    await writeDraftEdit(
      store,
      withCaption(hosted, "two"),
      undefined,
      objectContentKey(later),
    );
    await writeDraftEdit(
      store,
      withCaption(hosted, "three"),
      undefined,
      undefined,
    );
    const read = await readDraft(store);
    expect(read?.draft.bases?.get("a")?.seen).toEqual([
      objectContentKey(hosted),
      objectContentKey(later),
    ]);
    expect(read?.draft.objects[0]).toMatchObject({ caption: "three" });
    await writeDraftEdit(store, pin("new"), undefined, undefined);
    expect((await readDraft(store))?.draft.bases?.has("new")).toBe(false);
  });

  // Why (review #6): the result is the record's write. A base that did not
  // land must not report the edit itself as lost.
  it("reports the record's write, not the base's", async () => {
    const inner = memoryDraftStore();
    const store: DraftFileStore = {
      ...inner,
      put: (key, data) =>
        key.startsWith("base:") ? Promise.resolve(false) : inner.put(key, data),
    };
    await writeDraftMeta(store, META);
    expect(await writeDraftEdit(store, pin("a"), undefined, "k")).toBe(true);
  });

  // Why: the browser's store swallows a refused removal. An older base left
  // beside the new record calls it replaced at the next open, so the edit is
  // not offered: "saved" would then be a lie.
  it.each([
    ["cannot be read", true],
    ["cannot be updated", false],
  ])(
    "does not say the edit is saved beside an older base that %s and does not go",
    async (_what, unread) => {
      const inner = memoryDraftStore();
      const hosted = pin("a");
      await writeDraftMeta(inner, META);
      await addDraftBaseKey(inner, "a", "seen", "an older version");
      const stuck: DraftFileStore = {
        ...(unread ? readsFail(inner, "base:a") : inner),
        put: (key, data) =>
          key.startsWith("base:")
            ? Promise.resolve(false)
            : inner.put(key, data),
        remove: (key) =>
          key.startsWith("base:") ? Promise.resolve() : inner.remove(key),
      };
      const said = await writeDraftEdit(
        stuck,
        withCaption(hosted, "edited"),
        undefined,
        objectContentKey(hosted),
      );
      const { draft } = (await readDraft(inner))!;
      expect(
        draftObjectsSuperseded(draft, tourOf([hosted])).map((o) => o.id),
        "the next open leaves it out",
      ).toEqual(["a"]);
      expect(said).toBe(false);
    },
  );
});

describe("writeDraftLiveRecord", () => {
  // Why: a tombstone outranks a record at the read, so a live record of an
  // id an older draft deleted must take that tombstone away - or the next
  // read offers to delete what was just edited. Only once the record
  // landed: removed after a refused record, the read would see neither,
  // and an earlier deletion would be lost without the edit replacing it.
  it("takes the id's tombstone away once the record landed", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftDeletion(store, "a");
    expect(
      await writeDraftLiveRecord(store, pin("a"), undefined, undefined),
    ).toBe(true);
    expect(store.files.has(deletedKey("a"))).toBe(false);
    const read = await readDraft(store);
    expect(read?.draft.deleted).toEqual([]);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(["a"]);
  });

  it("keeps the tombstone when the record does not land", async () => {
    const inner = memoryDraftStore();
    const store: DraftFileStore = {
      ...inner,
      put: (key, data) =>
        key === objectKey("a") ? Promise.resolve(false) : inner.put(key, data),
    };
    await writeDraftMeta(store, META);
    await writeDraftDeletion(store, "a");
    expect(
      await writeDraftLiveRecord(store, pin("a"), undefined, undefined),
    ).toBe(false);
    expect(inner.files.has(deletedKey("a"))).toBe(true);
  });
});

describe("addDraftBaseKey (M6 E2p, third review #2)", () => {
  // Why: an older base left beside a newer record can call this device's
  // own work "replaced" and remove it; a base that could not be updated is
  // removed instead, and no base is never superseded.
  it("removes the base when its update does not land", async () => {
    const inner = memoryDraftStore();
    await writeDraftMeta(inner, META);
    await addDraftBaseKey(inner, "a", "seen", "v0");
    const store: DraftFileStore = {
      ...inner,
      put: (key, data) =>
        key.startsWith("base:") ? Promise.resolve(false) : inner.put(key, data),
    };
    expect(await addDraftBaseKey(store, "a", "seen", "v1")).toBe(false);
    expect(inner.files.has("base:a")).toBe(false);
  });

  it("removes a base it cannot read, instead of failing the edit it belongs to", async () => {
    const store = memoryDraftStore();
    await addDraftBaseKey(store, "a", "seen", "v0");
    const failing = readsFail(store, "base:a");
    expect(await addDraftBaseKey(failing, "a", "seen", "v1")).toBe(false);
    expect(store.files.has("base:a")).toBe(false);
  });
});

/** `store` with every read of `key` failing, as the browser's does for a
 *  file that is there and cannot be read. */
function readsFail(store: DraftFileStore, key: string): DraftFileStore {
  const refuse = (): Promise<never> =>
    Promise.reject(new DOMException("the read failed", "NotReadableError"));
  return {
    ...store,
    getText: (k) => (k === key ? refuse() : store.getText(k)),
    getBlob: (k) => (k === key ? refuse() : store.getBlob(k)),
  };
}

describe("a draft file that cannot be read", () => {
  // Why: the file may hold the creator's work. Read as missing, the draft
  // looks spent and the open removes it, file and all; so each one costs
  // only itself and is named, and the caller keeps the draft and what is on
  // disk for that entry.
  async function fullDraft() {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, pin("a"));
    await writeDraftObject(store, photo("b"), new Blob([new Uint8Array([9])]));
    await writeDraftCodes(store, { level: null, levels: [] });
    return store;
  }

  it.each([
    [objectKey("a"), "a", ["b"]],
    [photoKey("b"), "b", ["a"]],
    [CODES_KEY, CODES_REJECTED, ["a", "b"]],
  ])("costs only itself and is named: %s", async (key, entry, left) => {
    const read = await readDraft(readsFail(await fullDraft(), key));
    expect(read?.unread).toEqual([entry]);
    expect(read?.draft.objects.map((o) => o.id)).toEqual(left);
  });

  it("names nothing for a missing file or one that does not parse", async () => {
    const store = await fullDraft();
    await store.remove(photoKey("b"));
    await store.put(objectKey("a"), "{ not json");
    expect((await readDraft(store))?.unread).toEqual([]);
  });
});

describe("copyDraftEntry", () => {
  // Why: the folder an entry is copied into may hold the creator's other
  // version of it. A read that fails, a full disk and a tab closed between
  // any two changes must leave one of the two, never neither and never a
  // mixture: an old base beside the copied record could call it replaced.
  const FILLS: Record<
    string,
    (s: DraftFileStore, whose: string) => Promise<unknown>
  > = {
    nothing: () => Promise.resolve(),
    "a pin": (s, whose) =>
      writeDraftEdit(s, withCaption(pin("x"), whose), undefined, whose),
    "a photo": (s, whose) =>
      writeDraftEdit(
        s,
        withCaption(photo("x"), whose),
        // One capture's bytes: the same in every version of its record.
        new Blob(["bytes"]),
        whose,
      ),
    "a deletion": async (s, whose) => {
      await writeDraftDeletion(s, "x");
      await addDraftBaseKey(s, "x", "seen", whose);
    },
  };
  const { nothing: _nothing, ...SOURCES } = FILLS;

  async function holding(kind: string, whose: string): Promise<DraftFileStore> {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await FILLS[kind]!(store, whose);
    return store;
  }

  /** The entry as the next open reads it, and the version its base names. */
  async function read(store: DraftFileStore) {
    const { draft, photos } = (await readDraft(store))!;
    const version = [
      ...draft.objects.map(captionOf),
      ...draft.deleted.map((id) => `deleted ${id}`),
      ...(await Promise.all([...photos.values()].map((b) => b.text()))),
    ].join();
    return { version, base: draft.bases?.get("x")?.seen.join() };
  }

  /** `store` whose changes stop taking effect after the first `count`. */
  function endsAfter(store: DraftFileStore, count: number) {
    let left = count;
    const counts = () => left-- > 0;
    return {
      ...store,
      /** Whether a change was refused or lost. */
      ended: () => left < 0,
      put: (key: string, data: string | Blob) =>
        counts() ? store.put(key, data) : Promise.resolve(false),
      remove: (key: string) =>
        counts() ? store.remove(key) : Promise.resolve(),
    };
  }

  it("is told apart by the fixture", async () => {
    const versions = async (kind: string) => [
      await read(await holding(kind, "own")),
      await read(await holding(kind, "copied")),
    ];
    expect(await versions("a pin")).toEqual([
      { version: "own", base: "own" },
      { version: "copied", base: "copied" },
    ]);
    expect(await versions("a photo")).toEqual([
      { version: "own,bytes", base: "own" },
      { version: "copied,bytes", base: "copied" },
    ]);
    expect(await versions("a deletion")).toEqual([
      { version: "deleted x", base: "own" },
      { version: "deleted x", base: "copied" },
    ]);
  });

  describe.each(Object.keys(SOURCES))("of %s", (source) => {
    it.each(Object.keys(FILLS))(
      "leaves one of the two versions wherever it ends, over %s",
      async (target) => {
        const from = await holding(source, "copied");
        const files = await from.keys();
        const copied = await read(from);
        const own = await read(await holding(target, "own"));
        // Nothing more is refused or lost once a copy took fewer changes.
        let ended = false;
        let last: unknown;
        for (let changes = 0; !ended; changes += 1) {
          expect(changes, "a copy that never ends").toBeLessThan(20);
          const to = await holding(target, "own");
          const ending = endsAfter(to, changes);
          const landed = await copyDraftEntry(from, ending, "x", files);
          const after = await read(to);
          expect(
            [
              { ...own },
              { ...own, base: undefined },
              copied,
              { ...copied, base: undefined },
            ],
            `ended after ${changes} changes`,
          ).toContainEqual(after);
          ended = !ending.ended();
          last = [landed, after];
        }
        expect(last).toEqual([true, copied]);
      },
    );

    it("leaves the other version alone when a file does not read", async () => {
      const from = await holding(source, "copied");
      const files = await from.keys();
      for (const key of files) {
        if (draftEntryOf(key) !== "x" || key.startsWith("base:")) continue;
        const to = await holding("a photo", "own");
        const own = await read(to);
        expect(await copyDraftEntry(readsFail(from, key), to, "x", files)).toBe(
          false,
        );
        expect(await read(to), key).toEqual(own);
      }
    });
  });

  // Why: the browser's store swallows a refused removal. A deletion left beside
  // the copied record hides it, and an old base could call it replaced: a
  // move that says it landed then costs the creator that work.
  describe.each(Object.keys(SOURCES))("of %s, a removal refused", (source) => {
    it.each(["a pin", "a photo", "a deletion"])(
      "never says it landed beside what is left of %s",
      async (target) => {
        const from = await holding(source, "copied");
        const files = await from.keys();
        const copied = await read(from);
        const refusals: boolean[] = [];
        for (const stuck of await (await holding(target, "own")).keys()) {
          if (draftEntryOf(stuck) !== "x") continue;
          const to = await holding(target, "own");
          const own = await read(to);
          const refusing = {
            ...to,
            remove: (key: string) =>
              key === stuck ? Promise.resolve() : to.remove(key),
          };
          const landed = await copyDraftEntry(from, refusing, "x", files);
          const after = await read(to);
          expect(landed ? after : copied, stuck).toEqual(copied);
          expect(stuck.startsWith("base:") ? after : own, stuck).toEqual(own);
          refusals.push(landed);
        }
        expect(refusals, "the base at least").toContain(false);
      },
    );
  });

  it("does not say it landed when it cannot tell whether a deletion went", async () => {
    const from = await holding("a pin", "copied");
    const to = await holding("a deletion", "own");
    const refusing = {
      ...readsFail(to, deletedKey("x")),
      remove: () => Promise.resolve(),
    };
    await to.remove("base:x");
    expect(await copyDraftEntry(from, refusing, "x", await from.keys())).toBe(
      false,
    );
  });

  // Why: a photo whose bytes never reached the disk has a record alone. The
  // bytes the other folder has for the same capture are what can still show
  // it; removed, neither version could be offered.
  it("keeps the other version's picture where its own has none", async () => {
    const from = await holding("a photo", "copied");
    await from.remove(photoKey("x"));
    const to = await holding("a photo", "own");
    expect(await copyDraftEntry(from, to, "x", await from.keys())).toBe(true);
    const { draft, photos } = (await readDraft(to))!;
    expect(draft.objects.map((o) => o.id)).toEqual(["x"]);
    expect(await photos.get("x")?.text()).toBe("bytes");
  });
});

describe("draftEntryOf and removeDraftEntry", () => {
  // Why: a rejection names an entry, and the sweep deletes that entry's
  // files. A key mapped to the wrong entry (or to none) leaves a file that
  // comes back once its rejection is dropped, or deletes another's.
  it("removes exactly the files a rejection of that entry covers", async () => {
    const keys = [
      ...[objectKey, photoKey, deletedKey, visitKey].map((k) => k("a:b")),
      "base:a:b",
      objectKey("other"),
      SETTINGS_KEY,
      CODES_KEY,
    ];
    for (const entry of ["a:b", "other", SETTINGS_REJECTED, CODES_REJECTED]) {
      const store = memoryDraftStore();
      for (const key of [...keys, META_KEY]) await store.put(key, "x");
      await removeDraftEntry(store, entry);
      expect([...store.files.keys()]).toEqual([
        ...keys.filter((key) => draftEntryOf(key) !== entry),
        META_KEY,
      ]);
      expect(store.files.size).toBeLessThan(keys.length + 1);
    }
  });

  it("has no entry for the meta, which no rejection covers", () => {
    expect(draftEntryOf(META_KEY)).toBeUndefined();
    expect(draftRecordOf(META_KEY)).toBeUndefined();
  });

  // Why this matters: a move replaces the other draft's version of every
  // entry named here. Bytes or a base left without a record are no version.
  it("names an entry by its records only", () => {
    const records = ["object:x", "deleted:x", "visit:x"];
    expect(records.map(draftRecordOf)).toEqual(["x", "x", "x"]);
    expect(["photo:x", "base:x"].map(draftRecordOf)).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe("parseDraftBase (M6 E2p)", () => {
  // Why: a base that does not read must behave as NO base - never
  // superseded - so a damaged file can only offer too much, never drop
  // the creator's work.
  it("reads a base and refuses everything else", () => {
    expect(parseDraftBase('{"seen":["k"],"written":[]}')).toEqual({
      seen: ["k"],
      written: [],
    });
    for (const bad of [
      undefined,
      "",
      "not json",
      "null",
      '"k"',
      '{"seen":"k","written":[]}',
      '{"seen":[1],"written":[]}',
      '{"seen":[],"written":[]}',
    ]) {
      expect(parseDraftBase(bad)).toBeUndefined();
    }
  });
});

describe("readDraft for the desktop editor (M6 E2c review #1)", () => {
  // Why: the editor's photo notes carry no bytes in the draft - they are
  // in the file it opened - and the phone's rule (a photo record without
  // its bytes is dropped) silently lost a moved photo note. The editor
  // reads with the rule off; the phone's read is unchanged.
  it("keeps a photo record without bytes when asked, and drops it otherwise", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftObject(store, photo("p"));
    expect((await readDraft(store))?.draft.objects).toEqual([]);
    const kept = await readDraft(store, { photoBytesRequired: false });
    expect(kept?.draft.objects.map((o) => o.id)).toEqual(["p"]);
    expect(kept?.photos.has("p")).toBe(false);
  });
});

describe("writeDraftBase (M6 E2c)", () => {
  // Why: the desktop editor's draft moves its records to a new namespace
  // when an in-place save changes the tour's key; a record moved without
  // its known versions would read every later file version as "made
  // elsewhere" - or, worse, lose its seen list and stop being protected.
  it("writes a whole base that reads back beside its record", async () => {
    const store = memoryDraftStore();
    await writeDraftMeta(store, META);
    await writeDraftEdit(store, pin("a"), undefined, undefined);
    expect(
      await writeDraftBase(store, "a", { seen: ["v0"], written: ["v1"] }),
    ).toBe(true);
    expect((await readDraft(store))?.draft.bases?.get("a")).toEqual({
      seen: ["v0"],
      written: ["v1"],
    });
  });
});

describe("a file brought into the tour", () => {
  const asset = { id: "bells", path: "content/bells.mp3", kind: "audio" };
  const file = {
    asset: { ...asset, kind: "audio" as const },
    blob: new Blob(["ding"], { type: "audio/mpeg" }),
    name: "church bells.mp3",
    posterId: "still",
  };
  async function draftWith(put: (store: DraftFileStore) => Promise<unknown>) {
    const store = memoryDraftStore();
    await writeDraftMeta(store, { tourUrl: "https://t.test", sizeM: 0.16 });
    await put(store);
    return { store, read: await readDraft(store) };
  }

  it("is read back whole", async () => {
    // Why this test matters: until the tour is saved this copy is the only
    // one, and the name is all a creator knows the file by.
    const { read } = await draftWith((s) => writeDraftFile(s, file));
    const [back] = read?.files ?? [];
    expect(back).toMatchObject({
      asset: file.asset,
      name: file.name,
      posterId: "still",
    });
    expect(await back?.blob.text()).toBe("ding");
    expect(back?.blob.type).toBe("audio/mpeg");
    expect(read?.bytesUnread).toBe(0);
    expect(read?.storedIds).toEqual(["bells"]);
  });

  it.each([
    ["no JSON", "{"],
    ["no asset", "{}"],
    ["another file's record", { asset: { ...asset, id: "x" } }],
    ["a path out of the folder", { asset: { ...asset, path: "../a.mp3" } }],
    ["a kind that is not the file's", { asset: { ...asset, kind: "image" } }],
  ])("costs itself alone when its record is %s", async (_what, record) => {
    // Why this test matters: what is read here goes into the tour file,
    // which a reader refuses as a whole for one bad entry.
    const { read } = await draftWith(async (s) => {
      await writeDraftFile(s, file);
      await s.put(
        fileKey("bells"),
        typeof record === "string" ? record : JSON.stringify(record),
      );
      await writeDraftObject(s, pin("a"));
    });
    expect(read?.files).toEqual([]);
    expect(read?.bytesUnread).toBe(1);
    expect(read?.draft.objects).toHaveLength(1);
  });

  it("costs itself alone without its bytes, and is not written without them", async () => {
    const { store, read } = await draftWith(async (s) => {
      await writeDraftFile(s, file);
      await s.remove(fileBytesKey("bells"));
    });
    expect(read?.files).toEqual([]);
    expect(read?.bytesUnread).toBe(1);
    const full: DraftFileStore = {
      ...store,
      put: (key, data) =>
        key === fileBytesKey("new")
          ? Promise.resolve(false)
          : store.put(key, data),
    };
    const more = { ...file, asset: { ...file.asset, id: "new" } };
    expect(await writeDraftFile(full, more)).toBe(false);
    expect(await store.keys()).not.toContain(fileKey("new"));
  });

  it("goes with a rejection and with a copy of the draft, as an object does", async () => {
    // Why this test matters: a first save can move the draft to another
    // folder, and a large file must not stay behind in either case.
    const { store } = await draftWith((s) => writeDraftFile(s, file));
    const to = memoryDraftStore();
    await writeDraftMeta(to, { tourUrl: "https://t.test", sizeM: 0.16 });
    expect(await copyDraftEntry(store, to, "bells", await store.keys())).toBe(
      true,
    );
    const [copy] = (await readDraft(to))?.files ?? [];
    expect(await copy?.blob.text()).toBe("ding");
    await writeDraftMeta(store, {
      ...{ tourUrl: "https://t.test", sizeM: 0.16 },
      rejected: ["bells"],
    });
    expect((await readDraft(store))?.files).toEqual([]);
    await removeDraftEntry(store, "bells");
    expect(await store.keys()).toEqual([META_KEY]);
  });
});
