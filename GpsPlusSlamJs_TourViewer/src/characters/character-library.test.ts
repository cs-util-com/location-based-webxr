import { describe, expect, it } from "vitest";

import {
  createCharacterLibrary,
  UNFINISHED_AGE_MS,
} from "./character-library.js";
import { leftOutOf, newLibraryId } from "./character-record.js";
import {
  keepSkeleton,
  keptSkeleton,
  savedFigure,
} from "../theater/kept-skeleton.js";
import { madeSkeleton } from "../test-support/made-skeleton.js";
import { memoryStorage } from "../test-support/memory-storage.js";
import type { Skeleton } from "../theater/skeleton.js";
import { memoryLibraryStore } from "./test-support/memory-library-store.js";

const png = (tag: string): Blob => new Blob([tag], { type: "image/png" });

function library() {
  const store = memoryLibraryStore();
  const skeletons = memoryStorage();
  let t = Date.parse("2026-11-10T08:00:00.000Z");
  let r = 0;
  const lib = createCharacterLibrary(
    store,
    {
      now: () => (t += 60_000),
      random: () => (r = (r + 0.137) % 1),
    },
    skeletons,
  );
  return {
    store,
    lib,
    skeletons,
    /** The one that the page of the skeletons would show. */
    skeletonOf: (id: string) => keptSkeleton(savedFigure(id), skeletons),
    /** Moves the clock on, as a page left open would see it. */
    later: (ms: number) => (t += ms),
    /** The clock's reading without moving it. */
    at: () => t,
  };
}

const SAVE = {
  name: "Pip",
  steady: false,
  describedAs: "a fox",
  frames: png("frames"),
  image: png("image"),
};

/** What a page does until it closes at `file`. */
async function closedAt(
  { store, lib }: ReturnType<typeof library>,
  file: string,
  request: Parameters<typeof lib.save>[0] = SAVE,
): Promise<void> {
  store.closeAtWriteOf(file);
  void lib.save(request);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("character-library", () => {
  // Why: the record's presence is the sign that an entry is complete, so it
  // must be the last file written.
  it("writes the pictures first and the record last", async () => {
    const { store, lib } = library();
    const rec = await lib.save(SAVE);
    expect(store.writes).toEqual([
      `${rec.libraryId}/frames.png`,
      `${rec.libraryId}/image.png`,
      `${rec.libraryId}/character.json`,
    ]);
    expect(rec).toMatchObject({
      format: 1,
      name: "Pip",
      autoName: false,
      tool: "character maker",
    });
  });

  // Why: tours and everybody else read the first four poses as they always
  // did, and a lower row must never be promised by a record without one.
  it("keeps a lower row beside the four poses, and tells of it", async () => {
    const { store, lib } = library();
    const bottom = { sizes: [1, null, 0.8, 1], picture: png("lower") };
    const rec = await lib.save({ ...SAVE, bottom });
    expect(store.writes.map((name) => name.split("/")[1])).toEqual([
      "frames.png",
      "bottom.png",
      "image.png",
      "character.json",
    ]);
    const files = await lib.files(rec.libraryId);
    expect(files.frames).toBe(SAVE.frames);
    expect(files.bottom).toEqual(bottom);
    expect((await lib.rename(rec.libraryId, "Rita")).bottomRow).toEqual(
      bottom.sizes,
    );
    // Its picture is gone: a character of four poses.
    store.files.delete(`${rec.libraryId}/bottom.png`);
    expect(await lib.files(rec.libraryId)).not.toHaveProperty("bottom");
    const plain = await lib.save(SAVE);
    expect(plain).not.toHaveProperty("bottomRow");
    expect(await lib.files(plain.libraryId)).not.toHaveProperty("bottom");
  });

  const actions = [1, 1, 0.7, null, 1, 1, 1, 1].map((size, i) =>
    size === null ? null : { size, picture: png(`action ${i}`) },
  );
  const bottom = { sizes: [1, 1, 1, 1], picture: png("lower") };

  // Why: the eight drawings cost memory only when somebody asks for one, so
  // `files` has none of them, and one that was left out has no file.
  it("keeps the drawings of a sheet of 16 one by one", async () => {
    const { store, lib } = library();
    const { libraryId } = await lib.save({ ...SAVE, bottom, actions });
    expect(store.writes.map((name) => name.split("/")[1])).toEqual([
      ...["frames.png", "bottom.png"],
      ...[1, 2, 3, 5, 6, 7, 8].map((n) => `action-${n}.png`),
      ...["image.png", "character.json"],
    ]);
    await lib.rename(libraryId, "Rita");
    for (const [i, one] of actions.entries()) {
      expect(await lib.action(libraryId, i)).toEqual(one);
    }
    const { record, ...pictures } = await lib.files(libraryId);
    expect(record.actions).toEqual([1, 1, 0.7, null, 1, 1, 1, 1]);
    expect(Object.keys(pictures)).toEqual(["frames", "image", "bottom"]);
    const plain = await lib.save({ ...SAVE, bottom });
    expect(await lib.action(plain.libraryId, 0)).toBeNull();
  });

  // Why: a page can close between any two files. What was there stays as it
  // was, and half a character is never shown as one.
  it("leaves nothing worse when the page closes at any file of a save", async () => {
    const all = library();
    await all.lib.save({ ...SAVE, bottom, actions });
    const names = all.store.writes.map((name) => name.split("/")[1]!);
    expect(names).toHaveLength(11);
    for (const name of names) {
      const all = library();
      const { store, lib, later } = all;
      const { libraryId } = await lib.save({ ...SAVE, bottom, actions });
      const before = new Map(store.files);
      await closedAt(all, name, { ...SAVE, bottom, actions });
      const { entries } = await lib.list();
      expect(entries.map((e) => e.libraryId)).toEqual([libraryId]);
      later(UNFINISHED_AGE_MS);
      await lib.tidy();
      expect(store.files).toEqual(before);
      // The one write there is into a character that is saved.
      store.failNextWriteOf("character.json");
      await expect(lib.rename(libraryId, "Rita")).rejects.toThrow();
      expect(store.files).toEqual(before);
    }
  });

  // Why: a character without them is stored as it was before there were sheets
  // of 16, so that an older page in another tab finds nothing it does not know.
  it("stores a character without them byte for byte as before", async () => {
    const textOf = async (more: object): Promise<string> => {
      const store = memoryLibraryStore();
      const clock = { now: () => 1.8e12, random: () => 0.5 };
      const lib = createCharacterLibrary(store, clock);
      const { libraryId } = await lib.save({ ...SAVE, ...more });
      return store.files.get(`${libraryId}/character.json`)!.text();
    };
    const plain =
      '{"format":1,"libraryId":"cmywpiww0i00000","name":"Pip","autoName":false,"createdAtIso":"2027-01-15T08:00:00.000Z","steady":false,"describedAs":"a fox","tool":"character maker"';
    expect(await textOf({})).toBe(`${plain}}`);
    const lower = { sizes: [1, null, 0.8, 1], picture: png("lower") };
    expect(await textOf({ bottom: lower })).toBe(
      `${plain},"bottomRow":[1,null,0.8,1]}`,
    );
  });

  // Why: a save interrupted before its record (a closed page) leaves a
  // folder the list must skip and count, and the next save tidies it.
  it("skips and later tidies an interrupted save", async () => {
    const all = library();
    const { lib, later } = all;
    await closedAt(all, "character.json");
    later(UNFINISHED_AGE_MS);
    expect(await lib.list()).toEqual({ entries: [], interrupted: 1 });
    await lib.save({ ...SAVE, name: "Rosa" });
    const after = await lib.list();
    expect(after.interrupted).toBe(0);
    expect(after.entries.map((e) => e.name)).toEqual(["Rosa"]);
  });

  // Why: "Tidy up now" removes the unfinished saves at once, and keeps a
  // record that only does not read (it may be from a newer version).
  it("tidies unfinished saves on request and keeps unreadable records", async () => {
    const all = library();
    const { store, lib, later } = all;
    await closedAt(all, "character.json");
    later(UNFINISHED_AGE_MS);
    await store.write("cbroken", "character.json", new Blob(["{nope"]));
    await lib.tidy();
    expect(await lib.list()).toEqual({ entries: [], interrupted: 1 });
    expect(await store.ids()).toEqual(["cbroken"]);
  });

  // Why: a damaged record counts as interrupted instead of breaking the list.
  it("counts an unreadable record as interrupted", async () => {
    const { store, lib } = library();
    await store.write("cbroken", "character.json", new Blob(["{nope"]));
    await lib.save(SAVE);
    const { entries, interrupted } = await lib.list();
    expect(entries).toHaveLength(1);
    expect(interrupted).toBe(1);
  });

  // Why: the format refuses an empty name, so a character saved without one
  // gets the first free "Guide N", marked so the list can ask for a name.
  it("names an unnamed character Guide N", async () => {
    const { lib } = library();
    const a = await lib.save({ ...SAVE, name: "  " });
    const b = await lib.save({ ...SAVE, name: "" });
    expect([a.name, a.autoName, b.name]).toEqual(["Guide 1", true, "Guide 2"]);
  });

  // Why: the newest character comes first, which is the one an author just made.
  it("lists newest first", async () => {
    const { lib } = library();
    await lib.save({ ...SAVE, name: "First" });
    await lib.save({ ...SAVE, name: "Second" });
    expect((await lib.list()).entries.map((e) => e.name)).toEqual([
      "Second",
      "First",
    ]);
  });

  // Why: rename refuses with the words the field shows, and clears the
  // "no name yet" mark.
  it("renames, and refuses a bad name with words", async () => {
    const { lib } = library();
    const rec = await lib.save({ ...SAVE, name: "" });
    await expect(lib.rename(rec.libraryId, " ")).rejects.toThrow(
      "A name needs at least one letter.",
    );
    const renamed = await lib.rename(rec.libraryId, " Rita ");
    expect([renamed.name, renamed.autoName]).toEqual(["Rita", false]);
    await expect(lib.rename("cmissing", "X")).rejects.toThrow(
      "This character is no longer on this device.",
    );
  });

  // Why: files() hands the pictures and the record to the exchange file and
  // the editor; remove() takes the whole folder.
  it("reads and removes an entry", async () => {
    const { lib } = library();
    const rec = await lib.save(SAVE);
    const f = await lib.files(rec.libraryId);
    expect(await f.frames.text()).toBe("frames");
    expect(await f.image.text()).toBe("image");
    expect(f.record.name).toBe("Pip");
    await lib.remove(rec.libraryId);
    expect((await lib.list()).entries).toEqual([]);
    await expect(lib.files(rec.libraryId)).rejects.toThrow(
      "no longer on this device",
    );
  });

  // Why: names are capped at the field's 40 letters before they are stored.
  it("caps a long name", async () => {
    const { lib } = library();
    expect(
      (await lib.save({ ...SAVE, name: "z".repeat(55) })).name,
    ).toHaveLength(40);
  });
});

describe("the tidy-up spares a save in flight", () => {
  // Why: another tab (the maker beside the editor) may be saving right
  // now; its folder has no record YET. Only a folder older than
  // UNFINISHED_AGE_MS, judged by the time in its id, is an interrupted
  // save. Swept over ages from a moment to an hour around the cap, and
  // into the future: a folder dated ahead of this clock (the other tab's
  // clock runs ahead) is younger than the cap, so it is kept.
  const MIN = 60_000;
  const ages = [
    -60 * MIN,
    -11 * MIN,
    -1_000,
    0,
    1_000,
    30_000,
    2 * MIN,
    9 * MIN,
    9.9 * MIN,
    10.1 * MIN,
    11 * MIN,
    60 * MIN,
  ];
  for (const age of ages) {
    const old = age >= UNFINISHED_AGE_MS;
    it(`a folder ${String(age / 1000)} s old is ${old ? "removed" : "kept"}`, async () => {
      const { store, lib, at } = library();
      // the clock moves 60 s on each read: the folder is dated from the
      // moment the tidy-up will read
      const id = newLibraryId(at() + 60_000 - age, () => 0.5);
      await store.write(id, "frames.png", png("frames"));
      await lib.tidy();
      expect(await store.ids()).toEqual(old ? [] : [id]);
    });
  }

  // Why: a save here must not remove the other tab's folder either.
  it("a save keeps another tab's folder that is still being written", async () => {
    const { store, lib, at } = library();
    const other = newLibraryId(at(), () => 0.25);
    await store.write(other, "frames.png", png("frames"));
    await lib.save(SAVE);
    expect(await store.ids()).toContain(other);
    expect((await lib.list()).interrupted).toBe(0);
  });

  // Why: a folder whose id holds no time cannot be in flight from this
  // code; it is left over, so it goes.
  it("a folder whose id holds no time is removed", async () => {
    const { store, lib } = library();
    await store.write("junk", "frames.png", png("frames"));
    await lib.tidy();
    expect(await store.ids()).toEqual([]);
  });

  it("the age is ten minutes", () => {
    expect(UNFINISHED_AGE_MS).toBe(10 * 60_000);
  });
});

/** One that a person corrected, told apart by the crown. */
const corrected = (crown: number): Skeleton => {
  const made = madeSkeleton();
  return { ...made, points: { ...made.points, crown: [0, crown] } };
};

describe("a character's skeleton", () => {
  const bottom = { sizes: [1, 1, 1, 1], picture: png("lower") };
  const actions = Array.from({ length: 8 }, (_, i) => ({
    size: 1,
    picture: png(`action ${i}`),
  }));
  const whole = { ...SAVE, bottom, actions, skeleton: corrected(0.07) };

  // Why: a person set it by hand, and it is in no other place of this device.
  it("is kept under the new id, and handed out with the files", async () => {
    const { lib, store, skeletonOf } = library();
    const rec = await lib.save({ ...SAVE, skeleton: corrected(0.07) });
    expect(rec).not.toHaveProperty("isSkeletonLost");
    expect(skeletonOf(rec.libraryId)).toEqual(corrected(0.07));
    expect((await lib.files(rec.libraryId)).skeleton).toEqual(corrected(0.07));
    // It is no part of the record: there would be two that can differ.
    const text = await store.files
      .get(`${rec.libraryId}/character.json`)!
      .text();
    expect(text).not.toContain("keleton");
    const plain = await lib.save(SAVE);
    expect(skeletonOf(plain.libraryId)).toBeNull();
    expect(await lib.files(plain.libraryId)).not.toHaveProperty("skeleton");
  });

  // Why: a file is made of what the page of the skeletons shows now, not of
  // what once came with the character.
  it("is the corrected one after a change, and none after the way back", async () => {
    const { lib, skeletons } = library();
    const { libraryId } = await lib.save({
      ...SAVE,
      skeleton: corrected(0.07),
    });
    keepSkeleton(savedFigure(libraryId), corrected(0.09), skeletons);
    expect((await lib.files(libraryId)).skeleton).toEqual(corrected(0.09));
    keepSkeleton(savedFigure(libraryId), null, skeletons);
    expect(await lib.files(libraryId)).not.toHaveProperty("skeleton");
  });

  // Why: a page that closes in between must not leave a character that lost
  // its skeleton without a word. The other way round nobody is listed yet, and
  // the tidying takes what is left.
  it("is there before the record, wherever the page closes", async () => {
    for (const file of [
      "frames.png",
      "action-8.png",
      "image.png",
      "character.json",
    ]) {
      const all = library();
      const other = await all.lib.save(whole);
      await closedAt(all, file, { ...whole, skeleton: corrected(0.09) });
      expect((await all.lib.list()).entries).toHaveLength(1);
      expect(all.skeletons.all.size).toBe(file === "character.json" ? 2 : 1);
      all.later(UNFINISHED_AGE_MS);
      await all.lib.tidy();
      expect(all.skeletons.all.size).toBe(1);
      expect(all.skeletonOf(other.libraryId)).toEqual(corrected(0.07));
    }
  });

  // Why: hardly anybody taps "Tidy up now"; the next save does the same, and
  // nobody would ever find a skeleton that it left behind.
  it("goes with an interrupted save that the next save tidies", async () => {
    const all = library();
    await closedAt(all, "character.json", whole);
    expect(all.skeletons.all.size).toBe(1);
    all.later(UNFINISHED_AGE_MS);
    await all.lib.save(SAVE);
    expect(all.skeletons.all.size).toBe(0);
  });

  // Why: with a full storage the pictures can still have room. The character
  // counts more than its skeleton, and the page has to say what is missing.
  it("does not stop the save when the browser cannot keep it, and the page hears of it", async () => {
    const { lib, skeletons, skeletonOf } = library();
    skeletons.isFull = true;
    const rec = await lib.save({ ...SAVE, skeleton: corrected(0.07) });
    expect(rec.isSkeletonLost).toBe(true);
    expect(skeletonOf(rec.libraryId)).toBeNull();
    expect((await lib.list()).entries.map((e) => e.name)).toEqual(["Pip"]);
    // Nothing is lost of one that had none.
    expect(await lib.save(SAVE)).not.toHaveProperty("isSkeletonLost");
  });

  // Why: who deletes a character does not want its rest to stay, and the
  // skeletons of all others were set by hand.
  it("goes with its character, and only with that one", async () => {
    const { lib, skeletons, skeletonOf } = library();
    const a = await lib.save({ ...SAVE, skeleton: corrected(0.07) });
    const b = await lib.save({ ...SAVE, skeleton: corrected(0.09) });
    keepSkeleton("builtin:king", corrected(0.11), skeletons);
    await lib.remove(a.libraryId);
    expect(skeletonOf(a.libraryId)).toBeNull();
    expect(skeletonOf(b.libraryId)).toEqual(corrected(0.09));
    expect(keptSkeleton("builtin:king", skeletons)).toEqual(corrected(0.11));
    expect(skeletons.all.size).toBe(2);
  });

  // Why: after a removal that failed the character is still in the list.
  it("stays when the removal fails", async () => {
    const { lib, store, skeletonOf } = library();
    const { libraryId } = await lib.save({
      ...SAVE,
      skeleton: corrected(0.07),
    });
    store.remove = () => Promise.reject(new Error("in use"));
    await expect(lib.remove(libraryId)).rejects.toThrow("in use");
    expect(skeletonOf(libraryId)).toEqual(corrected(0.07));
    expect((await lib.files(libraryId)).skeleton).toEqual(corrected(0.07));
  });

  // Why: on a full device each failed try left its pictures behind for ten
  // minutes, so that the next one had still less room.
  it("leaves nothing of a save that fails at any file, and the others whole", async () => {
    const names = [
      ...["frames.png", "bottom.png"],
      ...actions.map((_, i) => `action-${i + 1}.png`),
      ...["image.png", "character.json"],
    ];
    const count = library();
    await count.lib.save(whole);
    expect(count.store.writes.map((name) => name.split("/")[1])).toEqual(names);
    for (const name of names) {
      const { lib, store, skeletons } = library();
      await lib.save(whole);
      const files = new Map(store.files);
      const kept = new Map(skeletons.all);
      store.failNextWriteOf(name);
      await expect(
        lib.save({ ...whole, skeleton: corrected(0.09) }),
      ).rejects.toThrow("no room");
      expect(store.files).toEqual(files);
      expect(skeletons.all).toEqual(kept);
    }
  });

  // Why: the first error says what is wrong ("no room"); one of the cleaning up
  // would send the person after something else.
  it("throws the error of the write, also when the cleaning up fails", async () => {
    const { lib, store, later, skeletons } = library();
    const { remove } = store;
    store.remove = () => Promise.reject(new Error("in use"));
    store.failNextWriteOf("character.json");
    await expect(lib.save(whole)).rejects.toThrow("no room");
    // What could not be removed goes with the next tidying.
    store.remove = remove;
    later(UNFINISHED_AGE_MS);
    await lib.tidy();
    expect([store.files.size, skeletons.all.size]).toEqual([0, 0]);
  });
});

const ROW = { sizes: [1, 0.9, 0.8, 1], picture: png("lower") };
const EIGHT = [1, 1, 0.7, null, 1, 1, 1, 1].map((size, i) =>
  size === null ? null : { size, picture: png(`action ${i}`) },
);
const FULL = { ...SAVE, bottom: ROW, actions: EIGHT };

describe("a drawing that is left out", () => {
  const bytesOf = async ({ store }: ReturnType<typeof library>) =>
    Object.fromEntries(
      await Promise.all(
        [...store.files]
          .filter(([name]) => !name.endsWith("character.json"))
          .map(async ([name, blob]) => [name, await blob.text()] as const),
      ),
    );

  // Why: whoever leaves a drawing out by mistake gets it back, and that rests
  // on nothing but the record having changed.
  it("changes only the record, and comes back as it was", async () => {
    const all = library();
    const before = await all.lib.save(FULL);
    const id = before.libraryId;
    const pictures = await bytesOf(all);
    all.store.writes.length = 0;
    for (const index of [4, 5, 6, 7, 8])
      await all.lib.leaveOut(id, index, true);
    expect(new Set(all.store.writes)).toEqual(
      new Set([`${id}/character.json`]),
    );
    expect(await bytesOf(all)).toEqual(pictures);
    // As every reader sees it: one that has no such drawing.
    expect(await all.lib.files(id)).not.toHaveProperty("bottom");
    expect(await all.lib.action(id, 0)).toBeNull();
    // Whoever opens the page anew finds them.
    const again = createCharacterLibrary(all.store, undefined, all.skeletons);
    expect(await again.leftOut(id, 5)).toEqual({
      size: 0.9,
      picture: ROW.picture,
    });
    expect(await again.leftOut(id, 8)).toEqual(EIGHT[0]);
    expect(await again.leftOut(id, 9)).toBeNull();
    for (const index of [8, 6, 4, 7, 5]) await again.leaveOut(id, index, false);
    expect((await again.files(id)).record).toEqual(before);
    expect((await again.files(id)).bottom).toEqual(ROW);
    expect(await again.action(id, 0)).toEqual(EIGHT[0]);
    expect(await bytesOf(all)).toEqual(pictures);
  });

  // Why: both read the record and write it back. Side by side the one that ends
  // last would take the change of the other away.
  it("goes along with a name that is given at the same moment", async () => {
    const { lib } = library();
    const { libraryId: id } = await lib.save(FULL);
    await Promise.all([
      lib.leaveOut(id, 4, true),
      lib.rename(id, "Rita"),
      lib.leaveOut(id, 8, true),
    ]);
    const { record } = await lib.files(id);
    expect(record.name).toBe("Rita");
    expect(leftOutOf(record)).toEqual([4, 8]);
  });

  // Why: a full device, or a character that is gone, must not end in silence or
  // block what comes after it.
  it("rejects when it is not written, and the next change is made", async () => {
    const { store, lib } = library();
    const before = await lib.save(FULL);
    const id = before.libraryId;
    store.failNextWriteOf("character.json");
    await expect(lib.leaveOut(id, 4, true)).rejects.toThrow("no room");
    expect((await lib.files(id)).record).toEqual(before);
    await expect(lib.leaveOut(id, 0, true)).rejects.toThrow("does not have");
    expect(leftOutOf(await lib.leaveOut(id, 4, true))).toEqual([4]);
    await expect(lib.leaveOut("c0", 4, true)).rejects.toThrow("no longer");
  });
});

describe("a new cut of a character", () => {
  const NEW = {
    ...{ ...FULL, name: "", describedAs: "", steady: true },
    frames: png("new frames"),
  };
  async function withOld() {
    const all = library();
    const old = await all.lib.save({
      ...{ ...FULL, name: "", skeleton: madeSkeleton() },
    });
    const other = await all.lib.save({ ...SAVE, name: "Other" });
    const listed = async () => (await all.lib.list()).entries;
    return { ...all, old, other, listed };
  }

  // Why: to the person it is the same character, so its name, whether that was
  // given, its place in the list and its skeleton are those it had.
  it("has the name, the time and the description of the old one, which goes", async () => {
    const { lib, listed, old, other, skeletonOf } = await withOld();
    const skeleton = { ...madeSkeleton(), held: {} };
    const { libraryId } = await lib.save({
      ...{ ...NEW, replaces: old.libraryId, skeleton },
    });
    expect(libraryId).not.toBe(old.libraryId);
    expect(await listed()).toEqual([
      other,
      { ...old, libraryId, steady: true },
    ]);
    expect(await (await lib.files(libraryId)).frames.text()).toBe("new frames");
    expect(skeletonOf(libraryId)).toEqual(skeleton);
    expect(skeletonOf(old.libraryId)).toBeNull();
  });

  // Why: a name can be given while the pictures are written.
  it("takes the name that the old one has when it is complete", async () => {
    const { store, lib, listed, old } = await withOld();
    const write = store.write.bind(store);
    store.write = async (id, file, blob) => {
      if (file === "image.png") {
        store.write = write;
        await lib.rename(old.libraryId, "Rita");
      }
      await write(id, file, blob);
    };
    const rec = await lib.save({ ...NEW, replaces: old.libraryId });
    expect(rec).toMatchObject({ name: "Rita", autoName: false });
    expect((await listed())[1]).toEqual(rec);
  });

  // Why: what was left out has its pictures cut anew as well, so it can still
  // be taken in, and nobody has to leave it out once more.
  it("still leaves out what was left out", async () => {
    const { lib, old } = await withOld();
    const { libraryId: id } = await lib.save({
      ...{ ...NEW, replaces: old.libraryId, leftOut: [4, 8] },
    });
    const { record, bottom } = await lib.files(id);
    expect(leftOutOf(record)).toEqual([4, 8]);
    expect(bottom!.sizes).toEqual([null, 0.9, 0.8, 1]);
    expect(await lib.action(id, 0)).toBeNull();
    const back = await lib.leaveOut(id, 8, false);
    expect(back.actions).toEqual([1, 1, 0.7, null, 1, 1, 1, 1]);
  });

  // Why: at no moment may the person be without the character. Both of them are
  // there only between the last write and the removal.
  it("leaves one character with its name and skeleton wherever the page closes", async () => {
    const all = await withOld();
    all.store.writes.length = 0;
    await all.lib.save({ ...NEW, replaces: all.old.libraryId });
    const names = all.store.writes.map((name) => name.split("/")[1]!);
    expect(names).toHaveLength(11);
    for (const file of names) {
      const one = await withOld();
      const { libraryId } = one.old;
      await closedAt(one, file, {
        ...{ ...NEW, replaces: libraryId, skeleton: madeSkeleton() },
      });
      expect(await one.listed()).toEqual([one.other, one.old]);
      expect(one.skeletonOf(libraryId)).toEqual(madeSkeleton());
      expect(await (await one.lib.files(libraryId)).frames.text()).toBe(
        "frames",
      );
    }
    const one = await withOld();
    one.store.remove = () => new Promise(() => {});
    void one.lib.save({
      ...{ ...NEW, replaces: one.old.libraryId, skeleton: madeSkeleton() },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [, ...both] = await one.listed();
    expect(both.map(({ name }) => name)).toEqual(["Guide 1", "Guide 1"]);
    for (const { libraryId } of both) {
      expect(one.skeletonOf(libraryId)).toEqual(madeSkeleton());
    }
  });

  // Why: a full device keeps the old cut, whole.
  it("leaves the old one when any file of it cannot be written", async () => {
    for (const file of ["frames.png", "action-8.png", "character.json"]) {
      const one = await withOld();
      const files = new Map(one.store.files);
      one.store.failNextWriteOf(file);
      await expect(
        one.lib.save({ ...NEW, replaces: one.old.libraryId }),
      ).rejects.toThrow("no room");
      expect(one.store.files).toEqual(files);
      expect(one.skeletonOf(one.old.libraryId)).toEqual(madeSkeleton());
    }
  });

  // Why: whoever deletes a character while its new cut is saved wants neither.
  it("is not made of one that was removed meanwhile", async () => {
    const { store, lib, listed, old, other } = await withOld();
    await lib.remove(old.libraryId);
    await expect(lib.save({ ...NEW, replaces: old.libraryId })).rejects.toThrow(
      "no longer on this device",
    );
    expect(await listed()).toEqual([other]);
    expect(await store.ids()).toEqual([other.libraryId]);
  });

  // Why: two with one name would puzzle whoever is not told.
  it("tells when the old one could not be removed", async () => {
    const { store, lib, old, listed } = await withOld();
    const remove = store.remove.bind(store);
    store.remove = (id) =>
      id === old.libraryId ? Promise.reject(new Error("in use")) : remove(id);
    const rec = await lib.save({ ...NEW, replaces: old.libraryId });
    expect(rec.isOldThere).toBe(true);
    expect(await listed()).toHaveLength(3);
    const [, , kept] = await listed();
    expect(kept).not.toHaveProperty("isOldThere");
  });
});
