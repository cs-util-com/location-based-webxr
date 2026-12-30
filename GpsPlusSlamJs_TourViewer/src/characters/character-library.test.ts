import { describe, expect, it } from "vitest";

import {
  createCharacterLibrary,
  UNFINISHED_AGE_MS,
} from "./character-library.js";
import { newLibraryId } from "./character-record.js";
import { memoryLibraryStore } from "./test-support/memory-library-store.js";

const png = (tag: string): Blob => new Blob([tag], { type: "image/png" });

function library() {
  const store = memoryLibraryStore();
  let t = Date.parse("2026-11-10T08:00:00.000Z");
  let r = 0;
  const lib = createCharacterLibrary(store, {
    now: () => (t += 60_000),
    random: () => (r = (r + 0.137) % 1),
  });
  return {
    store,
    lib,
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
      const { store, lib, later } = library();
      const { libraryId } = await lib.save({ ...SAVE, bottom, actions });
      const before = new Map(store.files);
      store.failNextWriteOf(name);
      await expect(lib.save({ ...SAVE, bottom, actions })).rejects.toThrow();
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
    const { store, lib, later } = library();
    store.failNextWriteOf("character.json");
    await expect(lib.save(SAVE)).rejects.toThrow("the page closed");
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
    const { store, lib, later } = library();
    store.failNextWriteOf("character.json");
    await expect(lib.save(SAVE)).rejects.toThrow();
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
