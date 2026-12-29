/**
 * Why these tests matter: a smaller file replaces an asset's bytes under
 * the same id (`swapAsset`), and the draft is what brings the work back
 * after a reload or a crash. It must keep the new bytes under a key of
 * their own, so the original stays readable until a save that wrote the
 * new file lands ("use the original"), write in an order a crash between
 * any two writes survives - every offered record's bytes are the bytes of
 * its path, never the other file's - and match what the file on disk
 * holds by id AND path, since the id alone no longer says which bytes a
 * written tour carries.
 */
import type {
  TourAsset,
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it } from "vitest";

import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";

import {
  freeLocks,
  memoryDraftStores,
  type MemoryDraftStores,
} from "../test-support/memory-draft-stores.js";
import { tourOf } from "../test-support/tour-of.js";
import {
  createEditorDraft,
  editorDraftKey,
  type EditorDraft,
} from "./editor-draft.js";

const ID = "a".repeat(64);
/** One Blob each, as the session hands the draft the very bytes it holds:
 *  the draft tells a file's own bytes from others by identity. */
const RIFF = new Blob(["RIFF"]);
const OGGS = new Blob(["OggS"]);
const WAV: TourAsset = { id: ID, path: `content/${ID}.wav`, kind: "audio" };
const OPUS: TourAsset = { id: ID, path: `content/${ID}.opus`, kind: "audio" };
const K1 = "local-file:00000000000000000000000000000001";
const K2 = "local-file:00000000000000000000000000000002";
const SPACE = editorDraftKey(K1);

const ESSAY: TourObject & { readonly kind: "longText" } = {
  id: "e",
  kind: "longText",
  view: "reading",
  title: "Essay",
  station: "st-a",
  body: "Typed here.",
  narration: { audio: ID, synthetic: false },
  createdAtIso: "2026-11-08T00:00:00.000Z",
  geo: { lat: 48.5, lon: 9.0, alt: 340, rotation: [0, 0, 0, 1] },
};

function draftOf(stores: {
  open: (key: string) => Promise<DraftFileStore | undefined>;
}): EditorDraft {
  return createEditorDraft({
    openStore: stores.open,
    holdLock: freeLocks,
    noBackup: () => undefined,
  });
}

/** The station "st-a" the essay stands in. */
const PIN: TourObject = {
  id: "a",
  kind: "shortText",
  view: "pin",
  caption: "Here.",
  createdAtIso: "2026-11-08T00:00:00.000Z",
  geo: { lat: 48.5, lon: 9.0, alt: 340, headingDeg: 0 },
};

function opened(...assets: TourAsset[]): TourManifest {
  return { ...tourOf([PIN]), assets };
}

/** An entry of the opened file as the page passes it: size and CRC-32. */
interface InFile {
  readonly size: number;
  readonly crc32: number;
}

/** The entry the opened file holds for `text`'s bytes at `path`. */
const entryAt =
  (path: string, text: string) =>
  (at: string): InFile | undefined => {
    const bytes = new TextEncoder().encode(text);
    return at === path
      ? { size: bytes.length, crc32: crc32(bytes) }
      : undefined;
  };

/** What a reload offers for the id: each record with its bytes as text,
 *  and whether the original is offered too. */
async function offeredAfterReload(
  stores: { open: MemoryDraftStores["open"] },
  manifest: TourManifest,
  key = K1,
  entryInFile?: (path: string) => InFile | undefined,
): Promise<{ path: string; text: string; original?: string }[]> {
  const again = draftOf(stores);
  const { offer } = await again.open(key, manifest, entryInFile);
  const files = offer?.files ?? [];
  const out = await Promise.all(
    files.map(async (f) => ({
      path: f.asset.path,
      text: await f.blob.text(),
      ...(f.original?.blob === undefined
        ? {}
        : { original: await f.original.blob.text() }),
    })),
  );
  await again.idle();
  again.close();
  return out;
}

/** A voice brought in, then made smaller. */
async function swapped(stores: MemoryDraftStores): Promise<EditorDraft> {
  const draft = draftOf(stores);
  await draft.open(K1, opened());
  expect(await draft.saveAsset(WAV, RIFF)).toBe(true);
  await draft.saveObject(ESSAY);
  expect(await draft.swapAsset(OPUS, OGGS)).toBe(true);
  await draft.idle();
  return draft;
}

/** A made model's level of detail as the shelf hands it over. */
const DETAIL = {
  share: 0.25,
  triangles: 2_500,
  trianglesBefore: 10_000,
  deviation: 0.009,
  size: 0.2,
  choices: [
    { share: 1, triangles: 10_000, deviation: 0 },
    { share: 0.25, triangles: 2_500, deviation: 0.009 },
  ],
};

describe("the draft of a smaller file", () => {
  it("keeps the new bytes beside the original, and a reload offers both", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    const keys = [...(stores.spaces.get(SPACE)?.keys() ?? [])];
    expect(keys).toContain(`asset:${ID}`);
    expect(keys).toContain(`asset:${ID}.opus`);
    expect(draft.holdsOriginal(ID)).toBe(true);
    draft.close();
    expect(await offeredAfterReload(stores, opened())).toEqual([
      { path: OPUS.path, text: "OggS", original: "RIFF" },
    ]);
  });

  // Why: a made model's level of detail (the slider's stops and the level
  // chosen) comes from the optimizer's report alone, which a reload does
  // not run again: the draft keeps it with the smaller file, or the slider
  // is gone after a reload. The draft keeps whatever level the shelf hands
  // it, whatever the file's kind. One that does not read when the list is
  // read back is dropped, and the file still comes back.
  it("keeps a made model's level of detail with its smaller file, and a reload offers it", async () => {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K1, opened());
    expect(await draft.saveAsset(WAV, RIFF)).toBe(true);
    await draft.saveObject(ESSAY);
    expect(await draft.swapAsset(OPUS, OGGS, false, DETAIL)).toBe(true);
    await draft.idle();
    draft.close();
    const again = draftOf(stores);
    const { offer } = await again.open(K1, opened());
    expect(offer?.files).toHaveLength(1);
    expect(offer?.files?.[0]).toMatchObject({ asset: OPUS, detail: DETAIL });
    await again.idle();
    again.close();

    const space = stores.spaces.get(SPACE)!;
    const list = JSON.parse(space.get("assets") as string) as object[];
    space.set(
      "assets",
      JSON.stringify(
        list.map((item) => ({ ...item, detail: { ...DETAIL, triangles: -1 } })),
      ),
    );
    const third = draftOf(stores);
    const read = await third.open(K1, opened());
    expect(read.offer?.files?.[0]?.asset).toEqual(OPUS);
    expect(read.offer?.files?.[0]?.detail).toBeUndefined();
    await third.idle();
    third.close();
  });

  // Why: the save that wrote the new file is the end of the original; it
  // must go from the draft then, and "use the original" with it.
  it("drops both once a save that wrote the new file landed", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    const written = { ...tourOf([PIN, ESSAY]), assets: [OPUS] };
    draft.writes().built(written);
    draft.writes().landed(written, K1, new Map([[ID, OGGS]]));
    await draft.idle();
    const keys = [...(stores.spaces.get(SPACE)?.keys() ?? [])];
    expect(keys.filter((k) => k.startsWith("asset"))).toEqual([]);
    expect(draft.holdsOriginal(ID)).toBe(false);
    draft.close();
    expect(await offeredAfterReload(stores, written)).toEqual([]);
  });

  // Why: a save already running when the swap landed wrote the ORIGINAL.
  // The id is listed, but at the other path: the swap is still pending,
  // and a reload against that file must still offer it.
  it("keeps the swap when the save that landed wrote the original", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    const written = { ...tourOf([PIN, ESSAY]), assets: [WAV] };
    draft.writes().built(written);
    draft.writes().landed(written, K1);
    await draft.idle();
    expect(draft.holdsOriginal(ID)).toBe(true);
    draft.close();
    expect(await offeredAfterReload(stores, written)).toEqual([
      { path: OPUS.path, text: "OggS", original: "RIFF" },
    ]);
  });

  it("goes back to the original as a plain file, the smaller bytes removed", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    expect(await draft.swapAsset(WAV, RIFF)).toBe(true);
    await draft.idle();
    const keys = [...(stores.spaces.get(SPACE)?.keys() ?? [])];
    expect(keys).toContain(`asset:${ID}`);
    expect(keys).not.toContain(`asset:${ID}.opus`);
    expect(draft.holdsOriginal(ID)).toBe(false);
    draft.close();
    expect(await offeredAfterReload(stores, opened())).toEqual([
      { path: WAV.path, text: "RIFF" },
    ]);
  });

  // Why: an asset the opened file already carries has its original in
  // that file, not in the draft; the draft keeps the smaller bytes only,
  // and offers no original of its own. Back to the original, it keeps the
  // bytes it was handed: a save writing the smaller file may still be
  // running and land over the file on disk, so that file cannot be
  // counted on to hold the original.
  it("keeps a smaller file for an asset of the opened file", async () => {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    const tour = opened(WAV);
    await draft.open(K1, tour);
    expect(await draft.swapAsset(OPUS, OGGS)).toBe(true);
    await draft.idle();
    expect(draft.holdsOriginal(ID)).toBe(false);
    draft.close();
    expect(await offeredAfterReload(stores, tour)).toEqual([
      { path: OPUS.path, text: "OggS" },
    ]);
    const back = draftOf(stores);
    await back.open(K1, tour);
    expect(await back.swapAsset(WAV, RIFF)).toBe(true);
    await back.idle();
    back.close();
    expect(await offeredAfterReload(stores, tour)).toEqual([
      { path: WAV.path, text: "RIFF" },
    ]);
  });

  // Why: "use the original" while an in-place save writing the smaller
  // file still runs. That save lands over the file on disk, so the
  // original's bytes exist only in the draft; a reload must offer them.
  it("keeps the original handed back while a save writing the smaller file lands", async () => {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K1, opened(WAV));
    expect(await draft.swapAsset(OPUS, OGGS)).toBe(true);
    expect(await draft.swapAsset(WAV, RIFF)).toBe(true);
    const written = { ...tourOf([PIN, ESSAY]), assets: [OPUS] };
    draft.writes().built(written);
    draft.writes().landed(written, K1, new Map([[ID, OGGS]]));
    await draft.idle();
    draft.close();
    expect(await offeredAfterReload(stores, written)).toEqual([
      { path: WAV.path, text: "RIFF" },
    ]);
  });

  // Why: a smaller file under the same path (a WebP made smaller as WebP)
  // is told from the file on disk by its bytes, not its path: a save that
  // started before it wrote the old bytes, and only a save that wrote these
  // spends it.
  it("keeps a swap at the same path until a save that wrote its bytes landed", async () => {
    const WEBP: TourAsset = {
      id: ID,
      path: `content/${ID}.webp`,
      kind: "image",
      width: 4,
      height: 4,
    };
    const SMALL = { ...WEBP, width: 2, height: 2 };
    const BYTES = new Blob(["RIFF-small-webp"]);
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    const tour = opened(WEBP);
    await draft.open(K1, tour);
    expect(await draft.swapAsset(SMALL, BYTES)).toBe(true);
    const stale = { ...tourOf([PIN]), assets: [WEBP] };
    draft.writes().built(stale);
    draft.writes().landed(stale, K1, new Map());
    await draft.idle();
    draft.close();
    expect(await offeredAfterReload(stores, tour)).toEqual([
      { path: WEBP.path, text: "RIFF-small-webp" },
    ]);
    // A save that wrote these bytes spends it.
    const fresh = memoryDraftStores();
    const later = draftOf(fresh);
    await later.open(K1, tour);
    expect(await later.swapAsset(SMALL, BYTES)).toBe(true);
    const written = { ...tourOf([PIN]), assets: [SMALL] };
    later.writes().built(written);
    later.writes().landed(written, K1, new Map([[ID, BYTES]]));
    await later.idle();
    later.close();
    expect(await offeredAfterReload(fresh, written)).toEqual([]);
  });

  /** A sound brought in and made smaller at the same path; "use the
   *  original" taken while the save of the smaller one ran; the tab closed.
   *  The file holds the smaller sound, the draft the original as a plain
   *  file. */
  async function originalInDraftOnly() {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    const small = new Blob(["RIF"]);
    await draft.open(K1, opened());
    await draft.saveAsset(WAV, RIFF);
    await draft.saveObject(ESSAY);
    await draft.swapAsset(WAV, small);
    await draft.swapAsset(WAV, RIFF, true);
    const tour = { ...tourOf([PIN, ESSAY]), assets: [WAV] };
    draft.writes().built(tour);
    draft.writes().landed(tour, K1, new Map([[ID, small]]));
    await draft.idle();
    draft.close();
    return { stores, tour, inFile: entryAt(WAV.path, "RIF") };
  }

  // Why: a tour saved with the smaller sound, then "use the original" (the
  // same path, a plain file), then the tab closed. The original is in the
  // draft alone. With the question still open the tour can be written (the
  // recording moved out of it), and that write carries none of these bytes:
  // it must not take the file the older draft holds, or nothing is left to
  // restore. A write into another file moves the draft, whole, with it.
  it.each([
    ["in place", K1],
    ["into another file", K2],
  ])(
    "a write %s while the older draft is undecided leaves that draft its file",
    async (_where, key) => {
      const { stores, tour, inFile } = await originalInDraftOnly();
      const looking = draftOf(stores);
      const { offer } = await looking.open(K1, tour, inFile);
      expect(offer?.files).toHaveLength(1);
      looking.writes().built(tour);
      looking.writes().landed(tour, key, new Map());
      await looking.idle();
      looking.close();

      expect(await offeredAfterReload(stores, tour, key, inFile)).toEqual([
        { path: WAV.path, text: "RIFF" },
      ]);
    },
  );

  /** The stores, with the first rejection written to K1's meta held until
   *  `finish` lands or refuses it: "Delete it" on its way to the disk. A
   *  rejection written to a namespace in `refuseIn` never lands. */
  function heldRejection(stores: MemoryDraftStores, refuseIn: string[] = []) {
    let finish: (ok: boolean) => void = () => undefined;
    let isHeld: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      isHeld = resolve;
    });
    let armed = true;
    const open = async (key: string): Promise<DraftFileStore | undefined> => {
      const store = await stores.open(key);
      return {
        ...store,
        put: async (k, data) => {
          const rejects =
            k === "meta" &&
            typeof data === "string" &&
            data.includes(`"${ESSAY.id}"`);
          if (rejects && refuseIn.includes(key)) return false;
          if (!rejects || !armed || key !== SPACE) return store.put(k, data);
          armed = false;
          const ok = new Promise<boolean>((resolve) => {
            finish = resolve;
          });
          isHeld();
          return (await ok) ? store.put(k, data) : false;
        },
      };
    };
    return { open, held, finish: (ok: boolean) => finish(ok) };
  }

  /** `originalInDraftOnly` with the essay's text changed there too, and new
   *  details: an offer of each kind of record. */
  async function undecidedWork() {
    const { stores, tour, inFile } = await originalInDraftOnly();
    const draft = draftOf(stores);
    await draft.open(K1, tour, inFile);
    await draft.saveObject({ ...ESSAY, title: "Earlier" });
    await draft.saveSettings({
      needsNoGps: false,
      details: { title: "Earlier tour" },
    });
    await draft.idle();
    draft.close();
    return { stores, tour, inFile };
  }

  /** What a reload offers, all of it. */
  async function wholeOffer(
    stores: MemoryDraftStores,
    tour: TourManifest,
    key: string,
    inFile: (path: string) => InFile | undefined,
  ) {
    const again = draftOf(stores);
    const { offer } = await again.open(key, tour, inFile);
    await again.idle();
    again.close();
    return offer === null
      ? null
      : {
          objects: offer.objects.map((o) => ("title" in o ? o.title : o.id)),
          title: offer.settings?.details?.title,
          files: await Promise.all(
            (offer.files ?? []).map((f) => f.blob.text()),
          ),
        };
  }

  // Why: a tour can be written while "Delete it" is on its way to the disk.
  // When the deletion then fails, the page says the work is still there and
  // asks again: it has to be true, for the file and the records, where the
  // draft was and where that write took it.
  it.each([
    ["in place", K1],
    ["into another file", K2],
  ])(
    "a write %s while a deletion runs that then fails leaves the draft whole",
    async (_where, key) => {
      const { stores, tour, inFile } = await undecidedWork();
      const slow = heldRejection(stores);
      const looking = draftOf(slow);
      expect((await looking.open(K1, tour, inFile)).offer).not.toBeNull();
      const deleting = looking.discard();
      await slow.held;
      looking.writes().built(tour);
      looking.writes().landed(tour, key, new Map());
      slow.finish(false);
      expect(await deleting).toBe(false);
      await looking.idle();
      looking.close();

      expect(await wholeOffer(stores, tour, key, inFile)).toEqual({
        objects: ["Earlier"],
        title: "Earlier tour",
        files: ["RIFF"],
      });
    },
  );

  // Why: the other way round: the write carries the draft along, and the
  // deletion lands. What was deleted must be gone where it was carried to,
  // and where it had been, or the next open offers it again.
  it.each([
    ["in place", K1, "landed"],
    ["into another file", K2, "landed"],
    ["as a download", K2, "moved"],
  ] as const)(
    "a write %s while a deletion runs that lands: nothing is offered again",
    async (_where, key, how) => {
      const { stores, tour, inFile } = await undecidedWork();
      const slow = heldRejection(stores);
      const looking = draftOf(slow);
      await looking.open(K1, tour, inFile);
      const deleting = looking.discard();
      await slow.held;
      looking.writes().built(tour);
      if (how === "landed") looking.writes().landed(tour, key, new Map());
      else looking.writes().moved(key);
      slow.finish(true);
      expect(await deleting).toBe(true);
      await looking.idle();
      looking.close();

      expect(await wholeOffer(stores, tour, key, inFile)).toBeNull();
      expect(await wholeOffer(stores, tour, K1, inFile)).toBeNull();
    },
  );

  // Why: the tour can be closed while the deletion is on its way. It lands
  // all the same, and must take the draft's file with it: a file the tour
  // lists is offered on its own, without any record naming it.
  it("a tour closed while a deletion runs that lands: nothing is offered again", async () => {
    const { stores, tour, inFile } = await undecidedWork();
    const slow = heldRejection(stores);
    const looking = draftOf(slow);
    await looking.open(K1, tour, inFile);
    const deleting = looking.discard();
    await slow.held;
    looking.close();
    slow.finish(true);
    expect(await deleting).toBe(true);
    await looking.idle();
    expect(await wholeOffer(stores, tour, K1, inFile)).toBeNull();
    expect([...(stores.spaces.get(SPACE)?.keys() ?? [])]).not.toContain(
      `asset:${ID}`,
    );
  });

  // Why: the draft was carried into the new file's place, and the deletion
  // lands in the old one only. The page then says it failed: all of it must
  // still be there to choose again.
  it("a deletion that lands only where the draft was says it failed, and keeps it whole", async () => {
    const { stores, tour, inFile } = await undecidedWork();
    const slow = heldRejection(stores, [editorDraftKey(K2)]);
    const looking = draftOf(slow);
    await looking.open(K1, tour, inFile);
    const deleting = looking.discard();
    await slow.held;
    looking.writes().built(tour);
    looking.writes().landed(tour, K2, new Map());
    slow.finish(true);
    expect(await deleting).toBe(false);
    await looking.idle();
    looking.close();
    expect(await wholeOffer(stores, tour, K2, inFile)).toEqual({
      objects: ["Earlier"],
      title: "Earlier tour",
      files: ["RIFF"],
    });
  });

  // Why: the file is held back only while the question is open. Restored
  // and written, it is the file's own, and must not be offered again.
  it("a write after Restore spends the restored file", async () => {
    const { stores, tour, inFile } = await originalInDraftOnly();
    const again = draftOf(stores);
    const { offer } = await again.open(K1, tour, inFile);
    const blob = offer?.files?.[0]?.blob;
    expect(blob).toBeDefined();
    again.restored();
    again.writes().built(tour);
    again.writes().landed(tour, K1, new Map([[ID, blob!]]));
    await again.idle();
    again.close();
    expect(await offeredAfterReload(stores, tour)).toEqual([]);
  });

  it("carries the smaller file and the original when a download moves the key", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    draft.writes().moved(K2);
    await draft.idle();
    draft.close();
    expect(await offeredAfterReload(stores, opened(), K2)).toEqual([
      { path: OPUS.path, text: "OggS", original: "RIFF" },
    ]);
  });

  // Why: a save by download writes the smaller file into a NEW file and
  // lands nothing in place, so the draft keeps the entry. Opening the
  // downloaded file must not offer it again on every reload: the file
  // lists it at its path with bytes of its size, so it is the file's own.
  // The path alone is no proof - a file at the same path with bytes of
  // another size (the original, or another swap) keeps the entry - and
  // without sizes the entry is kept, as before.
  it("lets go of a smaller file the opened file holds at its path with its size", async () => {
    const stores = memoryDraftStores();
    const draft = await swapped(stores);
    draft.close();
    const downloaded = { ...tourOf([PIN, ESSAY]), assets: [OPUS] };
    expect(
      await offeredAfterReload(
        stores,
        downloaded,
        K1,
        entryAt(OPUS.path, "OggS-and-more"),
      ),
    ).toEqual([{ path: OPUS.path, text: "OggS", original: "RIFF" }]);
    expect(await offeredAfterReload(stores, downloaded, K1)).toEqual([
      { path: OPUS.path, text: "OggS", original: "RIFF" },
    ]);
    // Another smaller file of the same size (one made again after "use
    // the original"): its size agrees, its bytes do not - kept.
    expect(
      await offeredAfterReload(
        stores,
        downloaded,
        K1,
        entryAt(OPUS.path, "OggT"),
      ),
    ).toEqual([{ path: OPUS.path, text: "OggS", original: "RIFF" }]);
    expect(
      await offeredAfterReload(
        stores,
        downloaded,
        K1,
        entryAt(OPUS.path, "OggS"),
      ),
    ).toEqual([]);
    // Let go for good: the next open finds nothing, sizes or not.
    expect(await offeredAfterReload(stores, downloaded, K1)).toEqual([]);
    expect([...(stores.spaces.get(SPACE)?.keys() ?? [])]).not.toContain(
      `asset:${ID}`,
    );
  });

  // Why: a save can land other bytes at a brought-in file's path than the
  // draft holds - a smaller WAV at the same path, when the creator then
  // chose the original while that save ran. The path alone would drop the
  // draft's file and lose the original the creator chose; its size tells.
  it("keeps a brought-in file the opened file lists at its path with other bytes", async () => {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K1, opened());
    await draft.saveAsset(WAV, RIFF);
    await draft.saveObject(ESSAY);
    await draft.idle();
    draft.close();
    const saved = { ...tourOf([PIN, ESSAY]), assets: [WAV] };
    expect(
      await offeredAfterReload(stores, saved, K1, entryAt(WAV.path, "RIFF-x")),
    ).toEqual([{ path: WAV.path, text: "RIFF" }]);
    // A WAV of the same length with other bytes: the size alone is no
    // proof, the bytes are - kept.
    expect(
      await offeredAfterReload(stores, saved, K1, entryAt(WAV.path, "RIFX")),
    ).toEqual([{ path: WAV.path, text: "RIFF" }]);
    expect(
      await offeredAfterReload(stores, saved, K1, entryAt(WAV.path, "RIFF")),
    ).toEqual([]);
  });

  // Why: an open's tidy removes the bytes of a file the file on disk now
  // holds before it rewrites the list, so a reload between the two finds
  // the list naming bytes that are gone. With the entry sizes passed in
  // those bytes are read, and their absence must not be said as a draft
  // that did not read: the file on disk carries that file at its path. A
  // file the disk does not hold there is still said lost.
  it("says nothing lost for bytes tidied away that the file on disk holds", async () => {
    const stores = memoryDraftStores();
    const draft = draftOf(stores);
    await draft.open(K1, opened());
    await draft.saveAsset(WAV, RIFF);
    await draft.saveObject(ESSAY);
    await draft.idle();
    draft.close();
    const unread = async (
      manifest: TourManifest,
      entryInFile: (path: string) => InFile | undefined,
    ): Promise<number> => {
      stores.spaces.get(SPACE)?.delete(`asset:${ID}`);
      let said = 0;
      const again = createEditorDraft({
        openStore: stores.open,
        holdLock: freeLocks,
        noBackup: () => undefined,
        unreadDraft: () => {
          said += 1;
        },
      });
      await again.open(K1, manifest, entryInFile);
      await again.idle();
      again.close();
      return said;
    };
    const saved = { ...tourOf([PIN, ESSAY]), assets: [WAV] };
    expect(await unread(saved, () => undefined)).toBe(1);
    expect(await unread(saved, entryAt(WAV.path, "RIFF"))).toBe(0);
  });

  // Why: another tour can be opened while the bytes of the last one's file
  // are still compared with the file on disk. That file belongs to the draft
  // it was read from: taken along, it would be offered with the next tour's
  // draft and listed there, a file its creator never brought in.
  it("keeps a file out of the tour that is opened while its bytes are compared", async () => {
    const stores = memoryDraftStores();
    const earlier = draftOf(stores);
    await earlier.open(K1, opened());
    await earlier.saveAsset(WAV, RIFF);
    await earlier.saveObject(ESSAY);
    await earlier.idle();
    await earlier.open(K2, opened());
    await earlier.saveObject({ ...PIN, caption: "Edited." });
    await earlier.idle();
    earlier.close();
    const draft = draftOf(stores);
    let next: ReturnType<EditorDraft["open"]> | undefined;
    await draft.open(K1, opened(WAV), () => {
      next ??= draft.open(K2, opened());
      // The same size, other bytes: the draft's file is not the one there.
      return { size: RIFF.size, crc32: 0 };
    });
    const offer = (await next)?.offer;
    expect(offer?.objects.map((o) => o.id)).toEqual([PIN.id]);
    expect(offer?.files).toBeUndefined();
    await draft.idle();
    const listed = stores.spaces.get(editorDraftKey(K2))?.get("assets");
    expect(listed ?? "").not.toContain(ID);
    draft.close();
    // Its own draft still has it.
    expect(await offeredAfterReload(stores, opened())).toEqual([
      { path: WAV.path, text: "RIFF" },
    ]);
  });

  // Why: a tab closed between any two of the draft's writes must leave a
  // namespace that reads - every record offered with the bytes of its own
  // path, the id offered once - and the next open tidies what is stray.
  it("survives a crash between each pair of its writes", async () => {
    const stores = memoryDraftStores();
    const snapshots: Map<string, Blob | string>[] = [];
    let recording = false;
    const spy = {
      open: async (key: string): Promise<DraftFileStore | undefined> => {
        const store = await stores.open(key);
        if (store === undefined) return undefined;
        const snap = (): void => {
          if (recording && key === SPACE) {
            snapshots.push(new Map(stores.spaces.get(SPACE)));
          }
        };
        return {
          ...store,
          put: async (k, data) => {
            const ok = await store.put(k, data);
            snap();
            return ok;
          },
          remove: async (k) => {
            await store.remove(k);
            snap();
          },
        };
      },
    };
    const draft = draftOf(spy);
    await draft.open(K1, opened());
    await draft.saveAsset(WAV, RIFF);
    await draft.saveObject(ESSAY);
    await draft.idle();
    recording = true;
    snapshots.push(new Map(stores.spaces.get(SPACE)));
    await draft.swapAsset(OPUS, OGGS);
    await draft.swapAsset(
      { ...OPUS, path: `content/${ID}.mp3` },
      new Blob(["ID3"]),
    );
    await draft.swapAsset(WAV, RIFF);
    await draft.idle();
    recording = false;
    draft.close();
    expect(snapshots.length).toBeGreaterThan(4);
    const bytesOf: Record<string, string> = {
      [WAV.path]: "RIFF",
      [OPUS.path]: "OggS",
      [`content/${ID}.mp3`]: "ID3",
    };
    for (const [i, snapshot] of snapshots.entries()) {
      const crashed = memoryDraftStores();
      crashed.spaces.set(SPACE, new Map(snapshot));
      const offered = await offeredAfterReload(crashed, opened());
      expect(offered, `after write ${String(i)}`).toHaveLength(1);
      const [file] = offered;
      expect(file?.text, `after write ${String(i)}`).toBe(
        bytesOf[file?.path ?? ""],
      );
      // A kept original always reads as the original bytes.
      expect(file?.original ?? "RIFF").toBe("RIFF");
      // The open tidied: no key is left that the list does not name.
      const left = [...(crashed.spaces.get(SPACE)?.keys() ?? [])].filter((k) =>
        k.startsWith("asset:"),
      );
      const named = new Set([
        `asset:${ID}`,
        ...(file?.path === WAV.path
          ? []
          : [`asset:${ID}.${file?.path.split(".").pop() ?? ""}`]),
      ]);
      for (const k of left)
        expect(named.has(k), `${k} after write ${String(i)}`).toBe(true);
    }
  });
});
