/**
 * Edits made after "Delete it", in every order the page can bring about.
 *
 * Why these tests matter: "Delete it" does not wait for the old files to go.
 * It writes their ids into the draft's meta as rejected and sweeps later. An
 * edit of such an id must take it off that list first. Written without that,
 * the edit is on the disk and hidden at the next open, and then swept: the
 * creator's work is lost with nothing said. Taken off too early or too often,
 * the thing the creator deleted comes back. Both can happen while the tour is
 * closed, opened again, exchanged for another one or saved, since a write may
 * run long after the tap that caused it.
 *
 * Only the exported functions of `creator-draft.ts` and the fake disk are
 * used. What a creator gets is read as a creator reads it: a new page opens
 * the tour on a copy of the disk and takes the offer.
 */
import { describe, expect, it } from "vitest";

import { draftKeyForTour } from "./authoring-draft.js";
import {
  CODES_KEY,
  CODES_REJECTED,
  META_KEY,
  objectKey,
  readDraft,
  SETTINGS_KEY,
  writeDraftDeletion,
  writeDraftObject,
  writeDraftVisit,
  removeDraftObject,
} from "./draft-persistence.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { tourOf } from "./test-support/tour-of.js";
import { DRAFT_PART_UNREAD } from "./tour-document-draft.js";
import {
  TOUR,
  OTHER,
  SAVED,
  LIMIT_MS,
  type Code,
  code,
  pin,
  photo,
  jpeg,
  FILE,
  flush,
  newPage,
  type Page,
  filesOf,
  type Meta,
  metaOf,
  type Found,
  NOTHING,
  nextOpen,
  firstOpen,
  copyOf,
  found,
  OLD_WORK,
  SAVED_WORK,
  diskWithDraft,
  diskWithTwoDrafts,
  NOT_META,
  OBJECTS,
  holdAllButMeta,
  openAndDelete,
  deleteWithSweepHeld,
  within,
  expectMetaKept,
  KINDS,
  KIND_NAMES,
  leftBy,
  EVERY_EDIT_LEFT,
  editAll,
  type Fault,
  failing,
} from "./test-support/creator-draft-run.js";

// --- The tests -------------------------------------------------------------

describe("the fixture", () => {
  // Why this matters: every test below rests on these two. A draft that never
  // held one of the parts would let its loss or return go unseen.
  it("leaves a draft with one of everything, and Delete it takes all of it", async () => {
    const disk = await diskWithDraft();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
    const page = newPage(disk);
    await openAndDelete(page);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    expectMetaKept(disk);
  });

  // Why this matters: the tests below hold the sweep to make an edit wait. If
  // an edit did not wait there, they would test the easy order only.
  it.each(KIND_NAMES)("holds back %s behind the sweep", async (name) => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    let done = false;
    const edit = KINDS[name]!.edit(page).then((ok) => {
      done = true;
      return ok;
    });
    await flush();
    expect(done).toBe(false);
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
  });
});

/** What the page does between the edit and the write it caused. */
const BETWEEN: Record<
  string,
  (page: Page, disk: MemoryDraftStores) => Promise<void> | void
> = {
  "the page stays": () => undefined,
  "the tour closes": (page) => {
    page.close();
  },
  "the tour closes and opens again": async (page) => {
    page.close();
    page.open(TOUR);
    await flush();
  },
  "the tour opens again and its first meta write waits too": async (
    page,
    disk,
  ) => {
    disk.holdPutsOf = /./;
    page.open(TOUR);
    await flush();
  },
  "the tour opens again and closes again": async (page) => {
    page.open(TOUR);
    await flush();
    page.close();
  },
  "another tour opens": async (page) => {
    page.open(OTHER);
    await flush();
  },
  "another tour opens and this one again": async (page) => {
    page.open(OTHER);
    await flush();
    page.open(TOUR);
    await flush();
  },
  "the other tour opens, closes, and this one opens twice": async (page) => {
    page.open(OTHER);
    page.close();
    page.open(TOUR);
    await flush();
    page.open(TOUR);
    await flush();
  },
};

describe("an edit made after Delete it, whose write still waits", () => {
  // Why this matters: the claim must follow the write to wherever the tour's
  // files are by then. Each row is a tap a creator makes within a second or
  // two on a slow phone.
  describe.each(Object.keys(BETWEEN))("%s", (between) => {
    it.each([...KIND_NAMES, "everything at once"])(
      "keeps %s, and nothing else",
      async (name) => {
        const disk = await diskWithDraft();
        const page = newPage(disk);
        await deleteWithSweepHeld(disk, page);
        const one = KINDS[name];
        const edit = one === undefined ? editAll(page) : one.edit(page);
        await BETWEEN[between]!(page, disk);
        disk.releasePuts();
        expect(await within(edit, "the edit")).toBe(true);
        await flush();
        page.close();
        await flush();

        expect(await nextOpen(disk)).toEqual(
          one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
        );
        expectMetaKept(disk);
      },
      LIMIT_MS,
    );
  });

  // Why this matters: here the reopened page has read the draft while the
  // edit still waited, so its own list rejects the edited thing. Its sweep
  // and its later meta writes must not take the edit after all.
  describe.each([
    "the tour closes and opens again",
    "the tour opens again and closes again",
    "another tour opens and this one again",
    "the other tour opens, closes, and this one opens twice",
  ])("%s, and the new page has read its draft", (between) => {
    it.each(["an object", "a photo", "a deletion"])(
      "keeps %s, and nothing else",
      async (name) => {
        const disk = await diskWithDraft();
        const page = newPage(disk);
        page.open(TOUR);
        await flush();
        disk.holdRemovesOf = OBJECTS;
        page.dom.draftDiscard.click();
        await flush();
        let done = false;
        const edit = KINDS[name]!.edit(page).then((ok) => {
          done = true;
          return ok;
        });
        await BETWEEN[between]!(page, disk);
        await flush();
        expect(done).toBe(false);
        disk.releasePuts();
        expect(await within(edit, "the edit")).toBe(true);
        await flush();
        expect(await nextOpen(disk)).toEqual(leftBy(name));
        await page.draft.saveMeta();
        page.close();
        await flush();
        expect(await nextOpen(disk)).toEqual(leftBy(name));
        expectMetaKept(disk);
      },
      LIMIT_MS,
    );
  });

  // Why this matters: a mint and a Finish write the meta too, and nobody
  // waits for them. One that was called before the edit's claim and runs
  // after it must not put the old list back.
  it.each([
    ["the page stays", false],
    ["the tour closed", true],
  ])(
    "keeps an object when an older meta write runs after its claim: %s",
    async (_what, closes) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      let letMeta = (): void => undefined;
      const metaWaits = new Promise<void>((resolve) => {
        letMeta = resolve;
      });
      disk.beforePut = (key) =>
        key === META_KEY ? metaWaits : Promise.resolve();
      const metas = [
        page.draft.saveMeta(),
        page.draft.saveMeta(),
        page.draft.saveMeta(),
      ];
      if (closes) page.close();
      // The edit gets as far as its claim, behind the first meta write.
      disk.releasePuts();
      await flush();
      letMeta();
      expect(await within(edit, "the edit")).toBe(true);
      await within(Promise.all(metas), "the meta writes");
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy("an object"));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: the second edit finds its id already claimed by the
  // first one's write. It must land, and it must land last.
  it.each([false, true])(
    "keeps the last of several edits of one thing (opened again: %s)",
    async (again) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const edits = [1, 2, 3].flatMap((n) => [
        page.draft.writeObject(pin("a", `a ${String(n)}`)),
        page.saveTitle(`Title ${String(n)}`),
        page.saveCode(`code-${String(n)}`),
      ]);
      page.close();
      if (again) page.open(TOUR);
      await flush();
      disk.releasePuts();
      const landed = await within(Promise.all(edits), "the edits");
      expect(landed.every(Boolean)).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a 3" },
        title: "Title 3",
        codes: ["code-1", "code-2", "code-3"],
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: an edit of the reopened page is newer than the closed
  // one's that still waits, and must not be overwritten by it.
  it(
    "lets the reopened page's edit win over the closed page's",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      let olderDone = false;
      const older = page.draft.writeObject(pin("a", "a older")).then((ok) => {
        olderDone = true;
        return ok;
      });
      page.open(TOUR);
      await flush();
      expect(page.takesEdits(), "the read waits for the older write").toBe(
        false,
      );
      const newer = page.draft.writeObject(pin("a", "a newer"));
      const next = page.draft.writeObject(pin("b", "b newer"));
      await flush();
      expect(olderDone).toBe(false);
      disk.releasePuts();
      expect(
        await within(Promise.all([older, newer, next]), "the edits"),
      ).toEqual([true, true, true]);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a newer", b: "b newer" },
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("two tours in turn", () => {
  // Why this matters: the lists of rejected ids are per tour, while ids and
  // the settings and codes entries are the same words in both. A claim for
  // one tour must neither free nor hide the other's.
  it.each([
    ["the first opens again before the writes run", true],
    ["both are closed when the writes run", false],
  ])(
    "keeps each tour's own edits: %s",
    async (_what, again) => {
      const disk = await diskWithDraft(TOUR, OTHER);
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page, TOUR);
      const edits = [
        page.draft.writeObject(pin("a", "a of the first")),
        page.saveTitle("First"),
      ];
      // Both tours' sweeps wait now.
      await deleteWithSweepHeld(disk, page, OTHER);
      edits.push(
        page.draft.writeObject(pin("b", "b of the other")),
        page.saveCode("other"),
      );
      page.close();
      if (again) page.open(TOUR);
      await flush();
      disk.releasePuts();
      expect(
        (await within(Promise.all(edits), "the edits")).every(Boolean),
      ).toBe(true);
      await flush();

      expect(await nextOpen(disk, TOUR)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, a: "a of the first" },
        title: "First",
      });
      expect(await nextOpen(disk, OTHER)).toEqual({
        ...NOTHING,
        objects: { ...NOTHING.objects, b: "b of the other" },
        codes: ["other"],
      });
      expectMetaKept(disk, TOUR);
      expectMetaKept(disk, OTHER);
    },
    LIMIT_MS,
  );

  it(
    "leaves the other tour's draft whole when the first is deleted and edited",
    async () => {
      const disk = await diskWithDraft(TOUR, OTHER);
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page, TOUR);
      const edit = editAll(page);
      page.open(OTHER);
      disk.releasePuts();
      expect(await within(edit, "the edits")).toBe(true);
      await flush();
      page.dom.draftDismiss.click();
      await flush();
      expect(await nextOpen(disk, OTHER)).toEqual(OLD_WORK);
      expect(await nextOpen(disk, TOUR)).toEqual(EVERY_EDIT_LEFT);
      expectMetaKept(disk, TOUR);
      expectMetaKept(disk, OTHER);
    },
    LIMIT_MS,
  );
});

describe("a second Delete it", () => {
  // Why this matters: the first claim took the id off the list. The second
  // deletion must put it back on, or the creator deletes the same thing for
  // ever.
  it.each([...KIND_NAMES, "everything at once"])(
    "takes %s, edited after the first one",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      const one = KINDS[name];
      expect(await (one === undefined ? editAll(page) : one.edit(page))).toBe(
        true,
      );
      await openAndDelete(page);
      expect(await nextOpen(disk)).toEqual(NOTHING);
      page.close();
      await flush();
      expect(await nextOpen(disk)).toEqual(NOTHING);
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it.each(KIND_NAMES)(
    "frees %s again for the edit after it, also once closed",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      expect(await page.draft.writeObject(pin("b", "b between"))).toBe(true);
      expect(await KINDS[name]!.edit(page)).toBe(true);
      await deleteWithSweepHeld(disk, page);
      const edit = KINDS[name]!.edit(page);
      page.close();
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it(
    "holds through three rounds of deleting and editing the same things",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      for (let round = 0; round < 3; round += 1) {
        await openAndDelete(page);
        expect(await nextOpen(disk)).toEqual(NOTHING);
        expect(await within(editAll(page), "the edits")).toBe(true);
        await flush();
        expect(await nextOpen(disk)).toEqual(EVERY_EDIT_LEFT);
      }
      expectMetaKept(disk);
    },
    LIMIT_MS * 2,
  );
});

describe("a Delete it that fails", () => {
  // Why this matters: the page says "it is still there". It must be, all of
  // it, and an edit made after that must not be mixed up with a deletion that
  // never happened.
  it("leaves the whole draft and its offer", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failMetaPuts = 1;
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(true);
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
  });

  it.each([...KIND_NAMES, "everything at once"])(
    "keeps the rest beside %s, edited after it",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.failMetaPuts = 1;
      page.dom.draftDiscard.click();
      await flush();
      // "Not now": the old draft stays, so its codes stay beside a new one.
      page.dom.draftDismiss.click();
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      page.close();
      expect(await within(edit, "the edit")).toBe(true);
      await flush();

      const left = one === undefined ? EVERY_EDIT_LEFT : one.left;
      const objects: Found["objects"] = {
        ...OLD_WORK.objects,
        ...left.objects,
      };
      if (left.objects !== undefined && left.objects["hosted"] !== undefined) {
        objects["hosted"] = "hosted old";
      }
      if (left.deleted?.includes("hosted") === true) delete objects["hosted"];
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        ...left,
        objects,
        codes: left.codes === undefined ? ["old"] : ["new", "old"],
      });
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  it("leaves the whole draft when it fails after the tour closed", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    disk.releasePuts(false);
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
    expectMetaKept(disk);
  });

  it("takes the whole draft at the second try", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failMetaPuts = 1;
    page.dom.draftDiscard.click();
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    expect(await KINDS["an object"]!.edit(page)).toBe(true);
    expect(await nextOpen(disk)).toEqual(leftBy("an object"));
    expectMetaKept(disk);
  });
});

describe("a claim whose meta write fails", () => {
  // Why this matters: the edit is on the disk but its id is still rejected,
  // so the next open hides it. The page may only stay silent when the work is
  // safe, so it must not call that saved, and the next edit must repair it.
  it.each(KIND_NAMES)(
    "never calls %s saved while it is hidden, and saves the next",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await openAndDelete(page);
      disk.failPutsOf = /^meta$/;
      const saved = await within(KINDS[name]!.edit(page), "the edit");
      const found = JSON.stringify(await nextOpen(disk));
      disk.failPutsOf = null;
      const offered = found === JSON.stringify(leftBy(name));
      expect({ saved, offered }).not.toEqual({ saved: true, offered: false });
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("a Finish between the edit and its write", () => {
  // Why this matters: the save moves the draft to the saved tour's own key.
  // The old lists move along; an edit that waited must be in the new place
  // and not hidden there, and nothing deleted may come along with it.
  it.each([...KIND_NAMES, "everything at once"])(
    "keeps %s in the saved tour's draft, and nothing else",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      page.close();
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual(
        one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
      );
      expect(metaOf(disk, SAVED)).toMatchObject({
        tourUrl: SAVED,
        sizeM: 0.31,
      });
    },
    LIMIT_MS,
  );

  it.each([...KIND_NAMES, "everything at once"])(
    "keeps %s edited while the move runs",
    async (name) => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const moved = page.draft.follow(SAVED);
      await flush();
      const one = KINDS[name];
      const edit = one === undefined ? editAll(page) : one.edit(page);
      disk.releasePuts();
      expect(await within(edit, "the edit")).toBe(true);
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual(
        one === undefined ? EVERY_EDIT_LEFT : leftBy(name),
      );
    },
    LIMIT_MS,
  );

  it(
    "keeps the edit when the tour closes during the move",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      await deleteWithSweepHeld(disk, page);
      const edit = editAll(page);
      disk.holdOpenOf.add(draftKeyForTour(SAVED));
      const moved = page.draft.follow(SAVED);
      await flush();
      page.close();
      disk.releaseOpens();
      disk.releasePuts();
      await within(moved, "the move");
      expect(await within(edit, "the edits")).toBe(true);
      await flush();
      // The move never started, so the draft is where it was.
      expect(await nextOpen(disk, TOUR)).toEqual(EVERY_EDIT_LEFT);
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );
});

describe("a Finish after the tour closed", () => {
  // Why this matters: a save may end when its tour is no longer the open one.
  // It must not move or mark a draft that is not its own.
  it("touches no draft while no tour is open", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edit = editAll(page);
    page.close();
    page.draft.finished(["a"], tourOf([pin("a", "a new")]));
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(filesOf(disk, SAVED).size).toBe(0);
    expect(await nextOpen(disk)).toEqual(EVERY_EDIT_LEFT);
    expectMetaKept(disk);
  });

  it("moves a tour that was opened again, once its claims ran", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edit = editAll(page);
    page.open(TOUR);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    await flush();
    if (page.offers()) page.dom.draftRestore.click();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await nextOpen(disk, SAVED)).toEqual(EVERY_EDIT_LEFT);
  });

  // Why this matters: work that is in the saved file must not be offered as
  // unsaved, and what was deleted before it must not take its place.
  it("offers nothing that the saved file holds", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await openAndDelete(page);
    expect(await KINDS["an object"]!.edit(page)).toBe(true);
    const saved = tourOf([pin("hosted", "hosted"), pin("a", "a new")]);
    page.draft.finished(["a"], saved);
    await flush();
    page.close();
    expect(await nextOpen(disk, TOUR, saved)).toEqual({
      ...NOTHING,
      objects: { hosted: "hosted", a: "a new" },
    });
  });
});

describe("an edit after a Finish that could not be noted", () => {
  const first = tourOf([pin("hosted", "first")]);

  // Why this matters: a Finish notes the version it wrote beside the edit. When
  // that one write failed, the next edit was noted without it: the page called
  // it saved, and the finished file took it for one replaced elsewhere.
  it("is offered on the finished file", async () => {
    const disk = memoryDraftStores();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    await page.draft.writeObject(pin("hosted", "first"));
    disk.failPutsOf = /^base:/;
    page.draft.finished(["hosted"], first);
    await flush();
    disk.failPutsOf = null;
    expect(await page.draft.writeObject(pin("hosted", "second"))).toBe(true);
    await flush();
    page.close();
    expect((await nextOpen(disk, TOUR, first)).objects).toEqual({
      hosted: "second",
    });
  });

  it("is offered on a file finished at an earlier visit", async () => {
    const disk = memoryDraftStores();
    const before = newPage(disk);
    before.open(TOUR);
    await flush();
    await before.draft.writeObject(pin("hosted", "first"));
    before.draft.finished(["hosted"], first);
    await flush();
    before.close();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.failPutsOf = /^base:/;
    page.draft.finished(["hosted"], tourOf([pin("hosted", "second")]));
    await flush();
    disk.failPutsOf = null;
    expect(await page.draft.writeObject(pin("hosted", "third"))).toBe(true);
    await flush();
    page.close();
    expect((await nextOpen(disk, TOUR, first)).objects).toEqual({
      hosted: "third",
    });
  });

  // Why this matters: an edit made while the Finish runs is on the disk before
  // the version is noted beside it. When that note fails and the older one
  // stays, the finished file takes the edit for one replaced elsewhere, though
  // the page called it saved.
  it.each([
    { older: "stays", keeps: false },
    { older: "went", keeps: true },
  ])(
    "is called unsaved only when the older note stays: it $older",
    async ({ keeps }) => {
      const disk = memoryDraftStores();
      const page = newPage({
        open: async (key) => {
          const store = await disk.open(key);
          return (
            store && {
              ...store,
              remove: (name) =>
                !keeps && name.startsWith("base:")
                  ? Promise.resolve()
                  : store.remove(name),
            }
          );
        },
      });
      page.open(TOUR);
      await flush();
      expect(await page.draft.writeObject(pin("hosted", "second"))).toBe(true);
      disk.failPutsOf = /^base:/;
      page.draft.finished(["hosted"], first);
      await flush();
      disk.failPutsOf = null;
      expect(page.draft.persists()).toBe(keeps);
      page.close();
      expect((await nextOpen(disk, TOUR, first)).objects).toEqual({
        hosted: keeps ? "second" : "first",
      });
    },
  );
});

describe("the tour's address and printed size", () => {
  // Why this matters: a claim rewrites the whole meta. The address is written
  // as the tour gave it, blanks included, and the size is the creator's own
  // measurement, which no later page can guess.
  it("survive a claim after the close, blanks and all", async () => {
    const padded = `  ${TOUR} `;
    const disk = await diskWithDraft(padded);
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page, padded);
    const edit = editAll(page);
    page.close();
    disk.releasePuts();
    expect(await within(edit, "the edits")).toBe(true);
    await flush();
    expect(metaOf(disk, TOUR)).toMatchObject({ tourUrl: padded, sizeM: 0.31 });
    expect(await nextOpen(disk, padded)).toEqual(EVERY_EDIT_LEFT);
  });
});

/** The closed page's edit runs while the reopened page reads or moves the
 *  draft with the list it had before the edit. */
describe("an edit of the closed page that lands while the reopened one works", () => {
  // Why this matters: the reopened page has read the list of rejected ids
  // before the claim changed it. Applied as read, that list hides the edit
  // the creator was told is saved, and the sweep removes it.
  it(
    "is kept when the reopened page is still reading its draft",
    async () => {
      const disk = await diskWithDraft();
      let letRead = (): void => undefined;
      const reading = new Promise<void>((resolve) => {
        letRead = resolve;
      });
      let slow = false;
      const page = newPage({
        open: async (key) => {
          const store = await disk.open(key);
          if (!slow || store === undefined) return store;
          return {
            ...store,
            keys: async () => {
              const keys = await store.keys();
              await reading;
              return keys;
            },
          };
        },
      });
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      slow = true;
      page.open(TOUR);
      await flush();
      disk.releasePuts();
      const saved = await within(edit, "the edit");
      await flush();
      letRead();
      await flush();
      const found = await nextOpen(disk);
      expect({ saved, found }).toEqual({
        saved: true,
        found: leftBy("an object"),
      });
    },
    LIMIT_MS,
  );

  // Why this matters: a Finish moves the reopened page's list to the saved
  // tour's key. The list must follow the claim made meanwhile by the write
  // of the closed page, or the saved tour's draft rejects that edit.
  it(
    "is kept when the reopened page began to move its draft",
    async () => {
      const disk = await diskWithDraft();
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.holdRemovesOf = OBJECTS;
      page.dom.draftDiscard.click();
      await flush();
      const edit = KINDS["an object"]!.edit(page);
      page.open(TOUR);
      await flush();
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releasePuts();
      const saved = await within(edit, "the edit");
      await within(moved, "the move");
      await flush();
      const found = await nextOpen(disk, SAVED);
      expect({ saved, found }).toEqual({
        saved: true,
        found: leftBy("an object"),
      });
    },
    LIMIT_MS,
  );
});

/** Reads of the meta that fail, as a browser's file read may at any time. */
function failingMetaReads(disk: MemoryDraftStores) {
  const reads = { failing: 0 };
  return {
    reads,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        getText: async (k: string) => {
          if (k === META_KEY && reads.failing > 0) {
            reads.failing -= 1;
            throw new DOMException("the read failed", "NotReadableError");
          }
          return store.getText(k);
        },
      };
    },
  };
}

describe("an open whose reads of the meta fail", () => {
  /** The first two: the look for an older format's draft, and the lists. */
  const FIRST = 2;

  // Why this matters: the open ended before the page had a place to write
  // to, and a page without one takes every edit for saved. The creator works
  // on for an hour, is told nothing, and the next open offers none of it.
  it.each([
    ["the first of them", FIRST],
    ["every one", Infinity],
  ])(
    "still backs up what is edited after it: %s",
    async (_which, failing) => {
      const disk = await diskWithDraft();
      const broken = failingMetaReads(disk);
      const page = newPage(broken);
      broken.reads.failing = failing;
      page.open(TOUR);
      await flush();
      broken.reads.failing = 0;
      if (page.offers()) page.dom.draftRestore.click();
      await flush();
      expect(page.takesEdits()).toBe(true);
      expect(await page.draft.writeObject(pin("own", "own new"))).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        objects: { ...OLD_WORK.objects, own: "own new" },
      });
    },
    LIMIT_MS,
  );

  /** "Delete it" landed, then the tab died before the old files went. */
  async function deletedButNotSwept(): Promise<MemoryDraftStores> {
    const disk = await diskWithDraft();
    await deleteWithSweepHeld(disk, newPage(disk));
    return copyOf(disk);
  }

  async function openedWithoutTheMeta(disk: MemoryDraftStores) {
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    broken.reads.failing = Infinity;
    page.open(TOUR);
    await flush();
    return { page, broken };
  }

  // Why this matters: the page does not know that the disk rejects the id. An
  // edit written without a look at the disk is called saved, hidden by the
  // next open and then removed by it.
  it.each(KIND_NAMES)(
    "takes %s off the disk's list before it writes it",
    async (name) => {
      const disk = await deletedButNotSwept();
      const { page, broken } = await openedWithoutTheMeta(disk);
      broken.reads.failing = 0;
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
      expectMetaKept(disk);
    },
    LIMIT_MS,
  );

  // Why this matters: an edit whose list could not be read may be hidden by
  // it. It is written all the same, and the creator must hear that it may not
  // be safe; the next edit repairs it.
  it.each(KIND_NAMES)(
    "does not call %s saved while the list cannot be read",
    async (name) => {
      const disk = await deletedButNotSwept();
      const { page, broken } = await openedWithoutTheMeta(disk);
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(false);
      broken.reads.failing = 0;
      expect(await within(KINDS[name]!.edit(page), "the edit")).toBe(true);
      await flush();
      expect(await nextOpen(disk)).toEqual(leftBy(name));
    },
    LIMIT_MS,
  );

  // Why this matters: a code or a poster size states the meta. Stated from
  // lists the page never read, it would bring the deleted draft back; and
  // over a list it cannot read it must not write at all.
  it("states no meta that forgets what was deleted", async () => {
    const disk = await deletedButNotSwept();
    const { page, broken } = await openedWithoutTheMeta(disk);
    expect(await page.draft.saveMeta()).toBe(false);
    expect(await nextOpen(disk)).toEqual(NOTHING);
    broken.reads.failing = 0;
    expect(await page.draft.saveMeta()).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  // Why this matters: a Finish copies the deleted files along, and the saved
  // tour's list must reject them there too. While that list cannot be read
  // the draft stays where it is, and the creator hears that it did.
  it("moves no deleted draft to the saved tour", async () => {
    const disk = await deletedButNotSwept();
    const { page, broken } = await openedWithoutTheMeta(disk);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect(filesOf(disk, SAVED).size).toBe(0);
    broken.reads.failing = 0;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await nextOpen(disk, SAVED)).toEqual(NOTHING);
  });
});

/** Another tab's "Delete it", or its edit of a deleted object. */
async function otherTab(
  disk: MemoryDraftStores,
  change: { rejects?: string; takesBack?: string },
  url = TOUR,
): Promise<void> {
  const store = await disk.open(draftKeyForTour(url));
  const meta = JSON.parse((await store.getText(META_KEY))!) as Meta;
  const { rejects, takesBack } = change;
  await store.put(
    META_KEY,
    JSON.stringify({
      ...meta,
      rejected: [
        ...(meta.rejected ?? []).filter((id) => id !== takesBack),
        ...(rejects === undefined ? [] : [rejects]),
      ],
    }),
  );
}

/** A pin's record as a page writes it, whatever the disk holds back for
 *  the closed page's writes. */
async function otherTabWrites(
  disk: MemoryDraftStores,
  id: string,
  caption: string,
  url = TOUR,
): Promise<void> {
  const own = memoryDraftStores();
  const store = await own.open(draftKeyForTour(url));
  await writeDraftObject(store, pin(id, caption));
  for (const [key, file] of filesOf(own, url)) {
    disk.spaces.get(draftKeyForTour(url))!.set(key, file);
  }
}

describe("a write of a closed tour that another tab opened meanwhile", () => {
  // Why this matters: the closed page's list is older than the disk's. Its
  // claim of one id, written from that list, brought back what the other tab
  // had deleted since.
  it("keeps what the other tab deleted deleted", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await deleteWithSweepHeld(disk, page);
    const edits = [
      KINDS["an object"]!.edit(page),
      KINDS["the settings"]!.edit(page),
    ];
    page.close();
    await otherTabWrites(disk, "c", "c of the other tab");
    await otherTab(disk, { rejects: "c" });
    disk.releasePuts();
    expect(await within(Promise.all(edits), "the edits")).toEqual([true, true]);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...leftBy("an object"),
      title: "New title",
    });
    expectMetaKept(disk);
  });

  // Why this matters: the same for a claim that began while the tour was open
  // and rewrites the list after the close: it looked at the disk before the
  // other tab changed it, or not at all.
  it("keeps it deleted when the claim was already running", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    await openAndDelete(page);
    holdAllButMeta(disk);
    const edit = KINDS["an object"]!.edit(page);
    await flush();
    page.close();
    await otherTabWrites(disk, "c", "c of the other tab");
    await otherTab(disk, { rejects: "c" });
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual(leftBy("an object"));
  });

  // Why this matters: a claim removes the old files and then reads the meta.
  // Ended by a read that fails, it left neither the old object nor the edit
  // on the disk. The edit is written, and not called saved.
  it("writes the edit when the claim cannot read the list", async () => {
    const disk = await diskWithDraft();
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    await openAndDelete(page);
    holdAllButMeta(disk);
    const edit = KINDS["an object"]!.edit(page);
    await flush();
    page.close();
    broken.reads.failing = Infinity;
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(false);
    await flush();
    expect(filesOf(disk, TOUR).get(objectKey("a"))).toContain("a new");
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  // Why this matters: the other direction. The other tab edited an object
  // after the deletion; the closed page's older list would reject it again,
  // and the next open would remove the edit.
  it("keeps what the other tab edited", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdRemovesOf = new RegExp(`^${objectKey("a")}$`);
    page.dom.draftDiscard.click();
    await flush();
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    await otherTab(disk, { takesBack: "b" });
    await otherTabWrites(disk, "b", "b of the other tab");
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...NOTHING,
      objects: { ...NOTHING.objects, a: "a new", b: "b of the other tab" },
    });
  });

  // Why this matters: the closed page's list names nothing, so its write went
  // out unclaimed: called saved, hidden by the other tab's deletion, and
  // removed at the next open.
  it("claims an id only the disk rejects", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const first = page.draft.writeObject(pin("a", "a first"));
    const second = page.draft.writeObject(pin("a", "a second"));
    page.close();
    await flush();
    await otherTab(disk, { rejects: "a" });
    disk.releasePuts();
    expect(await within(Promise.all([first, second]), "the edits")).toEqual([
      true,
      true,
    ]);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a second" },
    });
    expectMetaKept(disk);
  });
});

describe("a tour opened again after another tab deleted from its draft", () => {
  // Why this matters: the page still has the list of its last open. When the
  // new open cannot read the disk's, that older list says nothing of what the
  // other tab deleted, and an edit of it would be hidden and then removed.
  it("claims the id although this open could not read the list", async () => {
    const disk = await diskWithDraft();
    const broken = failingMetaReads(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.close();
    await otherTab(disk, { rejects: "a" });
    broken.reads.failing = Infinity;
    page.open(TOUR);
    await flush();
    broken.reads.failing = 0;
    expect(await within(KINDS["an object"]!.edit(page), "the edit")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a new" },
    });
  });
});

describe("a Finish whose saved file opens before its draft is copied", () => {
  /** A Finish whose copy waits at the objects; the draft was restored. */
  async function finishing() {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    return { disk, page, moved };
  }

  // Why this matters: the copy left the files without a meta, and a draft
  // without one is no draft. The creator opened the file just saved and was
  // offered none of the work that was not in it.
  it("offers the work in that same open", async () => {
    const { disk, page, moved } = await finishing();
    page.open(SAVED);
    page.codes.restored = [];
    await flush();
    disk.releasePuts();
    await within(moved, "the move");
    await flush();
    expect(page.offers()).toBe(true);
    expect(await found(page)).toEqual(OLD_WORK);
  });

  // Why this matters: the same with the tour only closed. The size is the
  // moved tour's: the field shows the next one's by the time the copy ends,
  // and a code solved with a wrong size puts everything in the wrong place.
  it.each([
    ["no tour", undefined],
    ["another tour", OTHER],
  ])(
    "offers it at the next open, with %s open meanwhile",
    async (_w, other) => {
      const { disk, page, moved } = await finishing();
      page.close();
      if (other !== undefined) page.open(other);
      await flush();
      disk.releasePuts();
      await within(moved, "the move");
      await flush();
      expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
      expect(metaOf(disk, SAVED)).toMatchObject({
        tourUrl: SAVED,
        sizeM: 0.31,
      });
      if (other !== undefined) expectMetaKept(disk, other);
    },
  );

  // Why this matters: a deletion that did not land was reported as failed. The
  // saved tour's list must not carry it out after all.
  it("does not carry out a Delete it that failed", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPutsOf = /^meta$/;
    page.dom.draftDiscard.click();
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts(false);
    await within(moved, "the move");
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
    await page.draft.saveMeta();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });

  // Why this matters: the same with the tap after the save, while the copy
  // still waits for an older write. The saved tour's first meta is written
  // before the deletion's own, and must not contain it.
  it("does not carry out one tapped during the move that then fails", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    const code = page.saveCode("old");
    const moved = page.draft.follow(SAVED);
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    disk.releasePuts();
    disk.holdPutsOf = /^meta$/;
    await flush();
    disk.releasePuts();
    disk.failPutsOf = /^meta$/;
    expect(await within(code, "the code")).toBe(true);
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.offers(), "the deletion failed").toBe(true);
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});

/** `disk` with the reads of what `reads.of` names failing or waiting. */
function brokenReads(disk: MemoryDraftStores) {
  const reads = {
    of: /./,
    failing: false,
    waiting: null as Promise<void> | null,
  };
  const read = async <T>(k: string, get: () => Promise<T>): Promise<T> => {
    if (!reads.of.test(k)) return get();
    if (reads.failing) {
      throw new DOMException("the read failed", "NotReadableError");
    }
    const got = await get();
    await reads.waiting;
    return got;
  };
  return {
    reads,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        getText: (k: string) => read(k, () => store.getText(k)),
        getBlob: (k: string) => read(k, () => store.getBlob(k)),
      };
    },
  };
}

/** A wait, and what ends it. */
function gateway() {
  let open = (): void => undefined;
  const shut = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { shut, open: () => open() };
}

/** `disk` refusing the next `refuse.times` writes that reject object a. */
function refusingDeletion(disk: MemoryDraftStores) {
  const refuse = { times: 0 };
  return {
    refuse,
    open: async (key: string) => {
      const store = await disk.open(key);
      return {
        ...store,
        put: async (k: string, data: unknown) => {
          const rejects =
            k === META_KEY &&
            (JSON.parse(data as string) as Meta).rejected?.includes("a");
          if (refuse.times > 0 && rejects === true) {
            refuse.times -= 1;
            return false;
          }
          return store.put(k, data as string);
        },
      };
    },
  };
}

describe("a Delete it tapped during a move that could not be written", () => {
  // Why this matters: the creator reads that the draft is still there and
  // will be offered again. Whatever the page writes next, a poster's size or
  // the save's own meta, must not carry the deletion out after all.
  it.each([
    ["once", 1],
    ["for good", Infinity],
  ])("stays undone when the disk refused it %s", async (_how, times) => {
    const disk = await diskWithDraft();
    const refusing = refusingDeletion(disk);
    const page = newPage(refusing);
    page.open(TOUR);
    await flush();
    disk.holdPuts = true;
    const saved = page.saveCode("old");
    const moved = page.draft.follow(SAVED);
    await flush();
    refusing.refuse.times = times;
    page.dom.draftDiscard.click();
    await flush();
    disk.releasePuts();
    expect(await within(Promise.all([saved, moved]), "the move")).toEqual([
      true,
      true,
    ]);
    await flush();
    expect(page.offers(), "the draft is still offered").toBe(true);
    refusing.refuse.times = 0;
    expect(await page.draft.saveMeta()).toBe(true);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});

describe("a poster size stated while the reopened draft is not read", () => {
  /** How the reopen's read ends, or that it has not yet. */
  const READS = ["failed", "is still running"] as const;

  async function reopened(
    disk: MemoryDraftStores,
    page: Page,
    broken: ReturnType<typeof brokenReads>,
    how: (typeof READS)[number],
  ): Promise<() => Promise<void>> {
    const gate = gateway();
    broken.reads.of = how === "failed" ? /^meta$/ : OBJECTS;
    if (how === "failed") broken.reads.failing = true;
    else broken.reads.waiting = gate.shut;
    page.open(TOUR);
    await flush();
    broken.reads.failing = false;
    broken.reads.waiting = null;
    return async () => {
      gate.open();
      await flush();
    };
  }

  // Why this matters: the page still knows what it deleted at its last visit.
  // Another tab has edited one of those since, and stated from the old list
  // the meta hides that edit, and the next open removes it.
  it.each(READS)("keeps what another tab edited: the read %s", async (how) => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    await openAndDelete(page);
    page.close();
    await flush();
    await otherTab(disk, { takesBack: "a" });
    await otherTabWrites(disk, "a", "a of the other tab");
    const letRead = await reopened(disk, page, broken, how);
    const saved = page.draft.saveMeta();
    await letRead();
    expect(await within(saved, "the size")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...NOTHING,
      objects: { ...NOTHING.objects, a: "a of the other tab" },
    });
  });

  // Why this matters: the other direction. The old list does not have what
  // the other tab deleted, and stated from it the meta brings that back.
  it.each(READS)("keeps what another tab deleted: the read %s", async (how) => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.close();
    await otherTab(disk, { rejects: "b" });
    const letRead = await reopened(disk, page, broken, how);
    const saved = page.draft.saveMeta();
    await letRead();
    expect(await within(saved, "the size")).toBe(true);
    await flush();
    const { b: _gone, ...left } = OLD_WORK.objects;
    expect(await nextOpen(disk)).toEqual({ ...OLD_WORK, objects: left });
  });
});

describe("an edit after an open that could not read the draft", () => {
  // Why this matters: the settings and the codes are one record each, and a
  // write replaces the whole of it. Nobody offered the creator the old one,
  // so one new setting must not cost the title and one new code the others.
  it("replaces no record that nobody was offered", async () => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    broken.reads.failing = true;
    page.open(TOUR);
    await flush();
    const { placementNote } = page.ctx;
    broken.reads.failing = false;
    // Not saved, and the creator is told: the old record is still the one.
    expect(await page.draft.saveSettings({ needsNoGps: true })).toBe(false);
    expect(await page.saveCode("new")).toBe(true);
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "old"],
    });
    expect(placementNote).toContain(DRAFT_PART_UNREAD);
  });

  // Why this matters: the same while the disk still fails. What cannot be
  // read may be there, so it is not written over, and that is not "saved".
  it("writes over nothing it still cannot read", async () => {
    const disk = await diskWithDraft();
    const broken = brokenReads(disk);
    const page = newPage(broken);
    broken.reads.failing = true;
    page.open(TOUR);
    await flush();
    expect(await page.saveTitle("New title")).toBe(false);
    expect(await page.saveCode("new")).toBe(false);
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });
});

describe("codes that did not read when the tour was opened", () => {
  // Why this matters: a code is measured by standing at the poster again.
  // The offer said nothing of this one, since its read had failed, so taking
  // the offer brings it back nowhere. The next measured code replaces the
  // whole record, and the one nobody was told about must still be in it.
  it("are still there after a Restore and the next measured code", async () => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times: 1 };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    expect((await found(page)).codes, "not offered").toEqual([]);
    await flush();
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "old"],
    });
  });

  // Why this matters: the same, with a code measured before the answer. Its
  // write finds the old codes readable and takes them along; the Restore that
  // follows must not count them as brought back.
  it("are still there when a code was measured before the Restore", async () => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times: Infinity };
    page.open(TOUR);
    await flush();
    broken.mend();
    expect(await page.saveCode("new")).toBe(true);
    expect((await found(page)).codes, "not offered").toEqual([]);
    await flush();
    expect(await page.saveCode("newer")).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      codes: ["new", "newer", "old"],
    });
  });

  // Why this matters: a code can be measured while the question waits, and
  // its write can still be queued when Restore is tapped. The codes file is
  // written whole, so that write must name the draft's codes too: the tab may
  // close before the next one.
  it("stay beside a code whose write is still queued at the Restore", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.holdPutsOf = /^meta$/;
    void page.draft.saveMeta();
    const saved = page.saveCode("new");
    await flush();
    page.dom.draftRestore.click();
    disk.releasePuts();
    expect(await within(saved, "the code")).toBe(true);
    expect((await nextOpen(disk)).codes).toEqual(["new", "old"]);
  });
});

describe("a code measured again while the draft's own is undecided", () => {
  const drafted = { id: "old", json: '{"code":"drafted"}' };
  /** A draft with that code, opened; the first `times` reads of it fail. */
  async function openedWithDrafted(times: number) {
    const disk = await diskWithDraft();
    filesOf(disk, TOUR).set(
      CODES_KEY,
      JSON.stringify({ level: drafted, levels: [drafted] }),
    );
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of: /^codes$/, times };
    page.open(TOUR);
    await flush();
    const levels = (url: string) =>
      (
        JSON.parse(filesOf(disk, url).get(CODES_KEY) as string) as {
          levels: Code[];
        }
      ).levels;
    return { levels, page, broken };
  }

  // Why this matters: the draft's measurement was not offered, or not answered.
  // An undo takes the page's newer one back, and then the draft's is the only
  // one there is: it must be offered at the next open, whether or not the
  // open could read it.
  it.each([
    ["read", 0],
    ["did not read", 1],
  ])("leaves the draft's once undone: it %s", async (_how, times) => {
    const { levels, page } = await openedWithDrafted(times);
    expect(await page.saveCode("old")).toBe(true);
    expect(levels(TOUR)).toEqual([code("old")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(levels(TOUR)).toEqual([code("new"), drafted]);
  });

  // Why this matters: a Finish moves the unread version along, and in the new
  // folder it must not pass for an older one the draft was moved beside.
  it("leaves the draft's once undone: it moved before it was read", async () => {
    const { levels, page, broken } = await openedWithDrafted(Infinity);
    expect(await page.saveCode("old"), "it still does not read").toBe(false);
    broken.mend();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(await page.saveCode("old")).toBe(true);
    expect(levels(SAVED)).toEqual([code("old")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(levels(SAVED)).toEqual([code("new"), drafted]);
  });
});

describe("a move that breaks off, into a folder with a draft of its own", () => {
  // Why this matters: the saved file was opened before and has work of its
  // own waiting. The move may replace it by the moved version, but where that
  // version never arrives, the creator must not be left with neither.
  it("leaves the other draft its version of what cannot be read", async () => {
    const disk = await diskWithTwoDrafts();
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    broken.faults.reads = { of: /^(object:a|photo:ph)$/, times: 2 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, a: "a saved", ph: "ph saved" },
      photo: "JPEG saved",
      codes: ["old", "saved"],
    });
  });

  it("leaves the other draft as it was when the disk is full", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failPutsOf = NOT_META;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(SAVED_WORK);
  });

  // Why this matters: a new picture's bytes land before its record. When the
  // record then fails, the page says so and the bytes alone are left; they are
  // no version that could take the place of the other draft's.
  it("leaves the other draft its photo when only bytes came along", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(OTHER);
    await flush();
    disk.failPutsOf = OBJECTS;
    expect(
      await page.draft.writeObject(photo("ph", "new"), jpeg("JPEG new")),
    ).toBe(false);
    disk.failPutsOf = null;
    expect([...filesOf(disk, OTHER).keys()]).toContain("photo:ph");
    await within(page.draft.follow(SAVED), "the move");
    expect(await firstOpen(disk, SAVED)).toEqual(SAVED_WORK);
  });

  // Why this matters: the tab can close between any two changes. The files of
  // both drafts are of different kinds: a pin where the other has a photo, and
  // an object where the other has its deletion.
  it("leaves one of the two versions wherever the tab closes", async () => {
    const start = await diskWithTwoDrafts();
    await otherTabWrites(start, "ph", "ph saved", SAVED);
    const saved = await start.open(draftKeyForTour(SAVED));
    await writeDraftDeletion(saved, "hosted");
    const outcomes = new Set<string>();
    let whole = false;
    for (let changes = 0; !whole; changes += 1) {
      expect(changes, "a move that never ends").toBeLessThan(60);
      const disk = copyOf(start);
      const page = newPage(disk);
      page.open(TOUR);
      await flush();
      disk.crashAfter = changes;
      whole = await within(page.draft.follow(SAVED), "the move");
      await flush();
      disk.crashAfter = null;
      const after = await firstOpen(disk, SAVED);
      const { a, b, ph, hosted } = after.objects;
      const where = `closed after ${changes} changes`;
      expect(["a old", "a saved"], where).toContain(a);
      expect(["b old", "b saved"], where).toContain(b);
      expect(["ph old", "ph saved"], where).toContain(ph);
      const bare = ph === "ph old" && after.photo !== "JPEG old";
      expect(bare, where).toBe(false);
      expect(["Old title", "Saved title"], where).toContain(after.title);
      expect(["saved", "old,saved"], where).toContain(after.codes.join());
      const kept = after.deleted.includes("hosted") ? "deleted" : hosted;
      expect(["hosted old", "deleted"], where).toContain(kept);
      outcomes.add(JSON.stringify(after));
    }
    expect(outcomes.size, "it was closed midway").toBeGreaterThan(3);
  });

  // Why this matters: the settings and the codes are one record each. The
  // page never offered the ones it finds in the saved file's folder, so after
  // a move that did not get as far as them they are as unknown as before it.
  it.each([
    ["the files cannot be listed", { of: /^the listing$/, times: 1 }],
    ["the deletions cannot be read", { of: /^meta$/, times: 1, after: 1 }],
  ])("replaces no record nobody was offered: %s", async (_why, fault) => {
    const disk = await diskWithTwoDrafts();
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    broken.faults.reads = { ...fault };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect(await page.saveTitle("New title")).toBe(false);
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    const after = await firstOpen(disk, SAVED);
    expect(after.title).toBe("Saved title");
    expect(after.codes).toEqual(expect.arrayContaining(["new", "saved"]));
  });
});

describe("whether the page's work is backed up", () => {
  // Why this matters: the question before the tab closes is asked only where
  // no backup holds the work. A write on its way is not one: a photo still
  // being written, or everything behind a write that never ends, went with
  // the tab and nobody was asked.
  it("is no while a write is on its way, and yes once it landed", async () => {
    const disk = memoryDraftStores();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(page.draft.persists()).toBe(true);
    disk.holdPutsOf = /^photo:/;
    const picture = page.draft.writeObject(photo("ph", "ph"), jpeg("JPEG"));
    const behind = page.draft.writeObject(pin("a", "a"));
    expect(page.draft.persists(), "just asked for").toBe(false);
    await flush();
    expect(page.draft.persists(), "the photo does not end").toBe(false);
    disk.releasePuts();
    expect(await Promise.all([picture, behind])).toEqual([true, true]);
    await flush();
    expect(page.draft.persists()).toBe(true);
  });

  it("is no while the draft moves to the saved file's folder", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(page.draft.persists()).toBe(true);
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    expect(page.draft.persists()).toBe(false);
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.draft.persists()).toBe(true);
  });
});

describe("an object whose draft version did not read", () => {
  /** What takes the place of the object's record, or removes it. */
  const CHANGES: Record<string, (page: Page) => Promise<unknown>> = {
    "an edit": ({ draft }) => draft.writeObject(pin("hosted", "hosted new")),
    "a deletion": ({ draft }) =>
      draft.write("hosted", (s) => writeDraftDeletion(s, "hosted")),
    "an undo": ({ draft }) => draft.forgetObject("hosted"),
  };

  async function openedUnread(of: RegExp, given?: MemoryDraftStores) {
    const disk = given ?? (await diskWithDraft());
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of, times: 1 };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    return { disk, page };
  }

  // Why this matters: the page shows the file's version of the object, and
  // the creator changes that one. The older change was never offered, so
  // nobody decided against it. It stays for the next open, and the new change
  // is not called saved.
  it.each(Object.keys(CHANGES))("is not replaced by %s", async (name) => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    expect(await CHANGES[name]!(page)).not.toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });

  it("is not replaced where only its picture did not read", async () => {
    const { disk, page } = await openedUnread(/^photo:ph$/);
    expect(await KINDS["a photo"]!.edit(page)).toBe(false);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(OLD_WORK);
  });

  it("is not replaced after the draft moved with a Finish", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(await CHANGES["an edit"]!(page)).toBe(false);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });

  // Why this matters: when the draft's list cannot be read, the page does not
  // even know which objects it holds. Whatever has a file may be such work;
  // an object without one is saved, as often as it is edited, and undone.
  it.each(Object.keys(CHANGES))(
    "is not replaced by %s when the whole draft did not read",
    async (name) => {
      const { disk, page } = await openedUnread(/^the listing$/);
      expect(page.offers()).toBe(false);
      expect(await CHANGES[name]!(page)).not.toBe(true);
      expect(await page.draft.writeObject(pin("own", "own 1"))).toBe(true);
      expect(await page.draft.writeObject(pin("own", "own 2"))).toBe(true);
      expect(await page.draft.writeObject(pin("undone", "undone"))).toBe(true);
      await page.draft.forgetObject("undone");
      page.close();
      await flush();
      expect(await nextOpen(disk)).toEqual({
        ...OLD_WORK,
        objects: { ...OLD_WORK.objects, own: "own 2" },
      });
    },
  );

  it("is not brought back over its deletion when the whole draft did not read", async () => {
    const disk = await diskWithDraft();
    const store = await disk.open(draftKeyForTour(TOUR));
    await writeDraftDeletion(store, "hosted");
    const before = await nextOpen(disk);
    expect(before.deleted).toEqual(["hosted"]);
    const { page } = await openedUnread(/^the listing$/, disk);
    expect(await CHANGES["an edit"]!(page)).toBe(false);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual(before);
  });

  // Why this matters: a file another tab removed since holds nothing.
  it("can be written again once its file is gone", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    page.dom.draftRestore.click();
    await flush();
    const store = await disk.open(draftKeyForTour(TOUR));
    await removeDraftObject(store, "hosted");
    expect(await CHANGES["an edit"]!(page)).toBe(true);
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, hosted: "hosted new" },
    });
  });

  // Why this matters: the question named the rest of the draft, and the page
  // said that a part could not be read. "Delete it" is no word about that
  // part: it stays, is not written over, and the next open offers it.
  it.each([
    ["an object", /^object:hosted$/, { hosted: "hosted old" }],
    ["a photo", /^photo:ph$/, { ph: "ph old" }],
  ])("is left by Delete it: %s", async (_what, of, objects) => {
    const { disk, page } = await openedUnread(of);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    for (const id of Object.keys(objects)) {
      expect(await page.draft.writeObject(pin(id, "new"))).toBe(false);
    }
    page.close();
    await flush();
    const left = await nextOpen(disk);
    expect(left).toMatchObject({
      deleted: [],
      title: NOTHING.title,
      codes: [],
    });
    expect(left.objects).toEqual({ ...NOTHING.objects, ...objects });
    // It read this time, so it was offered, and can be deleted.
    await openAndDelete(newPage(disk));
    expect(await nextOpen(disk)).toEqual(NOTHING);
  });

  it("is left by Delete it: a visit", async () => {
    const disk = await diskWithDraft();
    const store = await disk.open(draftKeyForTour(TOUR));
    const visit = {
      visitId: "page-1",
      atMs: 1,
      gpsAccuracyM: 3,
      baselineM: 10,
      gps: [],
      fused: [],
      codes: [],
    };
    await writeDraftVisit(store, visit);
    const { page } = await openedUnread(/^visit:/, disk);
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    await flush();
    expect((await readDraft(store))?.visits).toMatchObject([
      { visitId: "page-1" },
    ]);
  });

  it("is left by a Delete it tapped after its draft moved", async () => {
    const { disk, page } = await openedUnread(/^object:hosted$/);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    page.dom.draftDiscard.click();
    await flush();
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).objects).toEqual({
      ...NOTHING.objects,
      hosted: "hosted old",
    });
  });
});

describe("the printed size of a draft nobody decided on", () => {
  /** A page that shows its own default size, not the draft's. */
  async function openedWithDefault(faults?: RegExp) {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    if (faults !== undefined) broken.faults.reads = { of: faults, times: 1 };
    const page = newPage(broken);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(page.offers()).toBe(faults === undefined);
    return { disk, page };
  }

  // Why this matters: the field shows the page's default until a Restore. If
  // the open writes that into the draft, "Not now" and a reload offer the
  // work with the wrong poster size, and every pose is scaled by it.
  it("stays what it was after an open that was left unanswered", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.draftDismiss.click();
    await flush();
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  // Why this matters: a code measured, and a Finish, record the size too, and
  // the creator can do both with the question still open.
  it.each([
    ["the offer waits", undefined],
    ["the draft did not read", /^the listing$/],
  ])("stays what it was through a Finish while %s", async (_which, faults) => {
    const { disk, page } = await openedWithDefault(faults);
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: what "Delete it" leaves was never offered, and the next
  // open offers it with the size its meta states. The page's default would
  // scale every pose of it.
  it.each([
    ["the codes", /^codes$/],
    ["the settings", /^settings$/],
    ["an object", /^object:hosted$/],
  ])("stays what it was when Delete it leaves %s", async (_what, of) => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    broken.faults.reads = { of, times: 1 };
    const page = newPage(broken);
    page.open(TOUR, FILE, "16");
    await flush();
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  it("stays what it was when Delete it leaves the saved file's codes", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    page.dom.draftDiscard.click();
    await flush();
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: with the whole draft gone the stored size is a deleted
  // draft's. A record that the folder might have held, and does not, keeps
  // nothing.
  it.each([false, true])(
    "goes with a draft that Delete it leaves nothing of (moved: %s)",
    async (moves) => {
      const disk = await diskWithDraft();
      filesOf(disk, TOUR).delete(SETTINGS_KEY);
      const page = newPage(disk);
      page.open(TOUR, FILE, "16");
      await flush();
      const landed =
        !moves || (await within(page.draft.follow(SAVED), "the move"));
      expect(landed).toBe(true);
      page.dom.draftDiscard.click();
      await flush();
      const url = moves ? SAVED : TOUR;
      expect(metaOf(disk, url).sizeM).toBe(0.16);
      expect(await page.draft.saveMeta()).toBe(true);
      expect(metaOf(disk, url).sizeM).toBe(0.16);
    },
  );

  // Why this matters: a size the creator typed is theirs, whatever waits.
  it("gives way to a size typed since", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.17);
    page.dom.sizeInput.type("18");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.18);
  });

  // Why this matters: the poster really is 16 cm, the field's first value. A
  // size typed away and back is a size typed: with the other one stored,
  // every pose solved at the next visit is scaled by it.
  it("gives way to the first size typed again, after another was stored", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("16");
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.16);
  });

  it("gives way to the first size typed again, before a Finish", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type("20");
    page.dom.sizeInput.type("16");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.16);
  });

  it("gives way to the first size typed again while the draft is read", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    page.dom.sizeInput.type("20");
    page.dom.sizeInput.type("16");
    await flush();
    expect(page.offers()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });

  // Why this matters: a measured size the creator accepts is set by the page,
  // and the meta is written after it. Accepted twice, back to the first one,
  // it is as much their word as a typed one.
  it("gives way to a size the page was told to take, and to the next", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.value = "17";
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.17);
    page.dom.sizeInput.value = "16";
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });

  // Why this matters: a field emptied, or half typed, states no size. The
  // page's default would stand in for it, and that is nobody's word.
  it.each(["", "0", "-"])("stays with the field at %j", async (text) => {
    const { disk, page } = await openedWithDefault();
    page.dom.sizeInput.type(text);
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: what was typed for one tour says nothing of the next.
  it("stays what it was where the size was typed for the tour before", async () => {
    const disk = await diskWithDraft(TOUR, OTHER);
    const page = newPage(disk);
    page.open(OTHER, FILE, "16");
    await flush();
    page.dom.sizeInput.type("17");
    page.open(TOUR, FILE, "17");
    await flush();
    expect(await page.draft.saveMeta()).toBe(true);
    expect(metaOf(disk, TOUR).sizeM).toBe(0.31);
  });

  // Why this matters: with the old work gone, the field is all there is.
  it("goes with a deletion", async () => {
    const { disk, page } = await openedWithDefault();
    page.dom.draftDiscard.click();
    await flush();
    expect(metaOf(disk, TOUR).sizeM).toBe(0.16);
  });
});

describe("the printed size once nothing is left to decide", () => {
  /** What the opened tour's folder and the saved file's say after a Finish. */
  async function sizesAfterFinish(disk: MemoryDraftStores, page: Page) {
    expect(await page.draft.saveMeta()).toBe(true);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    return [metaOf(disk, TOUR).sizeM, metaOf(disk, SAVED).sizeM];
  }

  async function restoredAt31() {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(page.dom.sizeInput.value).toBe("31");
    return { disk, page };
  }

  // Why this matters: only the start of AR refuses a field without a size, so
  // a creator who emptied it can still finish at the desk. The page's default
  // stored then is a size nobody stated, and every pose of the next visit to
  // the 31 cm poster is scaled by it.
  it.each(["", "0", "-"])(
    "stays the restored one with the field at %j",
    async (text) => {
      const { disk, page } = await restoredAt31();
      page.dom.sizeInput.type(text);
      expect(await sizesAfterFinish(disk, page)).toEqual([0.31, 0.31]);
    },
  );

  // Why this matters: the move states the size on its own, so it must not
  // depend on a write of the meta just before it.
  it("stays the restored one through a move alone", async () => {
    const { disk, page } = await restoredAt31();
    page.dom.sizeInput.type("");
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(metaOf(disk, SAVED).sizeM).toBe(0.31);
  });

  // Why this matters: the same loss with no older draft. The size recorded
  // with a measured code is the one its pose was solved at.
  it("stays the typed one that was recorded, with the field emptied", async () => {
    const disk = memoryDraftStores();
    const page = newPage(disk);
    page.open(TOUR, FILE, "16");
    await flush();
    expect(page.offers()).toBe(false);
    page.dom.sizeInput.type("17");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("");
    expect(await sizesAfterFinish(disk, page)).toEqual([0.17, 0.17]);
  });

  // Why this matters: the kept size must not outlive the next one stated.
  it("gives way to the next size typed after the field was emptied", async () => {
    const { disk, page } = await restoredAt31();
    page.dom.sizeInput.type("");
    expect(await page.draft.saveMeta()).toBe(true);
    page.dom.sizeInput.type("16");
    expect(await sizesAfterFinish(disk, page)).toEqual([0.16, 0.16]);
  });
});

describe("an edit that lands after the tour was opened again", () => {
  // Why this matters: the reopened page reads the older text and offers it.
  // Its Restore writes what it restores, so a read that did not wait for the
  // edit puts the old text over the new one, which was reported saved.
  it("is what the reopened page restores", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    page.open(TOUR);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect(page.offers()).toBe(true);
    page.dom.draftRestore.click();
    await flush();
    page.close();
    await flush();
    expect((await nextOpen(disk)).objects["a"]).toBe("a new");
  });

  // Why this matters: the same through a Finish: the edit is made while the
  // draft is being copied, and the creator opens the file just saved.
  it("is what the saved file restores after a Finish", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    disk.holdPutsOf = OBJECTS;
    const moved = page.draft.follow(SAVED);
    await flush();
    const edit = KINDS["an object"]!.edit(page);
    page.open(SAVED);
    await flush();
    disk.releasePuts();
    await within(Promise.all([moved, edit]), "the move");
    await flush();
    expect(page.offers()).toBe(true);
    page.dom.draftRestore.click();
    await flush();
    page.close();
    await flush();
    expect((await nextOpen(disk, SAVED)).objects["a"]).toBe("a new");
  });
});

/** A file that has object a itself, and a draft that says nothing more. */
const WITH_A = tourOf([pin("hosted", "hosted"), pin("a", "a old")]);

async function diskWithSpentDraft(): Promise<MemoryDraftStores> {
  const disk = memoryDraftStores();
  const page = newPage(disk);
  page.open(TOUR, WITH_A);
  await flush();
  await page.draft.writeObject(pin("a", "a old"));
  await page.draft.saveMeta();
  page.close();
  await flush();
  return disk;
}

describe("a draft with nothing the file does not have", () => {
  // Why this matters: the reopened page finds the draft used up and removes
  // it. The edit that was still on its way is not used up: the file does not
  // have it, and removed with the rest it is gone without a word.
  it("keeps the edit that was on its way when it was opened", async () => {
    const disk = await diskWithSpentDraft();
    const page = newPage(disk);
    page.open(TOUR, WITH_A);
    await flush();
    await page.draft.writeObject(pin("a", "a old"));
    disk.holdPutsOf = OBJECTS;
    const edit = KINDS["an object"]!.edit(page);
    page.close();
    page.open(TOUR, WITH_A);
    await flush();
    disk.releasePuts();
    expect(await within(edit, "the edit")).toBe(true);
    await flush();
    expect((await nextOpen(disk, TOUR, WITH_A)).objects["a"]).toBe("a new");
  });

  // Why this matters: the save arrived while the draft was still being read.
  // Its end cleaned up in the saved tour's folder under the old address, and
  // the edit the creator made meanwhile was hidden there.
  it("keeps an edit made during its read when a save moves it", async () => {
    const disk = await diskWithSpentDraft();
    const broken = brokenReads(disk);
    const gate = gateway();
    broken.reads.of = OBJECTS;
    broken.reads.waiting = gate.shut;
    const page = newPage(broken);
    page.open(TOUR, WITH_A);
    await flush();
    page.ctx.tourDocument.edit(pin("a", "a new"), "the text");
    const moved = page.draft.follow(SAVED);
    await flush();
    gate.open();
    broken.reads.waiting = null;
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.takesEdits()).toBe(true);
    expect(metaOf(disk, SAVED).tourUrl).toBe(SAVED);
    expect((await nextOpen(disk, SAVED, WITH_A)).objects["a"]).toBe("a new");
  });
});

describe("a save that lands while the draft is still being opened", () => {
  // Why this matters: a code measured before the draft was open is written by
  // the open itself. When the save had moved the draft away by then, the code
  // went into the folder of the file the creator no longer opens.
  it.each(["the folder opens", "the draft is read"])(
    "takes the code measured before along: %s",
    async (still) => {
      const disk = await diskWithDraft();
      const broken = brokenReads(disk);
      const gate = gateway();
      const opening = still === "the folder opens";
      if (opening) disk.holdOpenOf.add(draftKeyForTour(TOUR));
      else {
        broken.reads.of = OBJECTS;
        broken.reads.waiting = gate.shut;
      }
      const page = newPage(broken);
      page.open(TOUR);
      expect(await page.saveCode("new")).toBe(true);
      await flush();
      const moved = page.draft.follow(SAVED);
      await flush();
      disk.releaseOpens();
      gate.open();
      broken.reads.waiting = null;
      expect(await within(moved, "the move")).toBe(true);
      await flush();
      expect(await nextOpen(disk, SAVED)).toEqual({
        ...OLD_WORK,
        codes: ["new", "old"],
      });
    },
  );
});

describe("a Finish while a Delete it is being written", () => {
  // Why this matters: the tour is the same one under the saved file's name.
  // An edit that waited for the answer must go on once the answer is given;
  // it and all that followed waited for good, and went with the tour.
  it("lets the waiting edit go on", async () => {
    const disk = await diskWithDraft();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.ctx.tourDocument.edit(pin("hosted", "hosted new"), "the text");
    disk.holdPutsOf = /^meta$/;
    page.dom.draftDiscard.click();
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await flush();
    expect(page.ctx.store.draftGate.holding()).toBe(false);
    expect(page.takesEdits()).toBe(true);
    expect(await nextOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      objects: { hosted: "hosted new" },
    });
  });
});

describe("a move between two folders that both hold codes", () => {
  const savedCodes = (disk: MemoryDraftStores) =>
    (
      JSON.parse(filesOf(disk, SAVED).get(CODES_KEY) as string) as {
        levels: Code[];
      }
    ).levels;
  /** The opened tour's draft moved beside another one, as a Finish does. */
  async function movedBeside(answer: "restored" | "undecided") {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    if (answer === "restored") page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    return { disk, page };
  }

  // Why this matters: a code is measured by standing at the poster again.
  // Both drafts hold one that no file has, and the codes are one record: the
  // moved one must not take the place of the one nobody was offered.
  it.each(["restored", "undecided"] as const)(
    "keeps the codes of both: the moved draft %s",
    async (answer) => {
      const { disk } = await movedBeside(answer);
      expect(await firstOpen(disk, SAVED)).toEqual({
        ...OLD_WORK,
        codes: ["old", "saved"],
      });
    },
  );

  // Why this matters: the page writes its codes as a whole record after the
  // move too, and it knows only those it measured or was offered.
  it.each(["restored", "undecided"] as const)(
    "keeps them through the next measured code: the moved draft %s",
    async (answer) => {
      const { disk, page } = await movedBeside(answer);
      expect(await page.saveCode("new")).toBe(true);
      page.close();
      await flush();
      expect((await firstOpen(disk, SAVED)).codes).toEqual([
        "new",
        "old",
        "saved",
      ]);
    },
  );

  // Why this matters: a Restore after the move brings back what the offer
  // named, and it named nothing of the other draft.
  it("keeps them through a Restore after the move", async () => {
    const { disk, page } = await movedBeside("undecided");
    expect((await found(page)).codes, "offered").toEqual(["old"]);
    await flush();
    expect(await page.saveCode("new")).toBe(true);
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "old",
      "saved",
    ]);
  });

  // Why this matters: a poster measured again has the same id. The moved
  // measurement is the one the creator worked with, and once the page no
  // longer keeps it (the hosted file holds it), the other one is stale.
  it("keeps the moved version of a code both have, for good", async () => {
    const disk = await diskWithTwoDrafts();
    const stale = { id: "old", json: '{"code":"stale"}' };
    filesOf(disk, SAVED).set(
      CODES_KEY,
      JSON.stringify({ level: stale, levels: [stale, code("saved")] }),
    );
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("old"), code("saved")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("new"), code("saved")]);
  });

  const stale = { id: "old", json: '{"code":"stale"}' };
  /** The opened tour's draft, and one in the saved file's folder that holds
   *  an older version of the same code. */
  async function besideAStaleOne() {
    const disk = await diskWithTwoDrafts();
    filesOf(disk, SAVED).set(
      CODES_KEY,
      JSON.stringify({ level: stale, levels: [stale, code("saved")] }),
    );
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    return { disk, page, broken };
  }

  // Why this matters: the same where the codes of the move did not land. The
  // page's next write brings the two together then, and the version it wrote
  // over must not come back once the page no longer keeps that code.
  it.each([
    ["the read of the codes", "before", "reads", /^codes$/],
    ["the write of the codes", "before", "writes", /^codes$/],
    ["the listing", "before", "reads", /^the listing$/],
    ["the read of the codes", "after", "reads", /^codes$/],
  ] as const)(
    "keeps the page's version for good: %s fails, restored %s the move",
    async (_what, restored, op, of) => {
      const { disk, page, broken } = await besideAStaleOne();
      if (restored === "before") page.dom.draftRestore.click();
      await flush();
      broken.faults[op] = { of, times: 1 };
      expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
      expect(savedCodes(disk)).toEqual([stale, code("saved")]);
      if (restored === "after") page.dom.draftRestore.click();
      await flush();
      expect(await page.saveCode("new")).toBe(true);
      expect(savedCodes(disk)).toEqual([
        code("old"),
        code("new"),
        code("saved"),
      ]);
      page.codes.kept.clear();
      expect(await page.saveCode("newer")).toBe(true);
      expect(savedCodes(disk)).toEqual([code("newer"), code("saved")]);
    },
  );

  // Why this matters: a code first measured after such a move is no version
  // the draft moved with. The one in the saved file's folder was never
  // offered, and once the page's is undone it is the only one there is.
  it("keeps the other version of a code measured only after such a move", async () => {
    const { disk, page, broken } = await besideAStaleOne();
    page.dom.draftRestore.click();
    await flush();
    const other = { id: "saved", json: '{"code":"saved"}' };
    broken.faults.reads = { of: /^codes$/, times: 1 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    page.codes.kept.set("saved", { id: "saved", json: '{"code":"again"}' });
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).not.toContainEqual(other);
    page.codes.kept.delete("saved");
    expect(await page.saveCode("newer")).toBe(true);
    expect(savedCodes(disk)).toContainEqual(other);
  });

  // Why this matters: the same loss by another way. Codes that cannot be read
  // cannot be kept in a new record, so the old record has to stay.
  it("replaces no codes it cannot read, and says so", async () => {
    const disk = await diskWithTwoDrafts();
    // The saved file's record only: the opened tour's reads.
    let failsThere = true;
    const page = newPage({
      open: async (key) => {
        const store = await disk.open(key);
        return {
          ...store,
          getText: (k: string) =>
            failsThere && k === CODES_KEY && key === draftKeyForTour(SAVED)
              ? Promise.reject(new DOMException("no", "NotReadableError"))
              : store.getText(k),
        };
      },
    });
    page.open(TOUR);
    await flush();
    page.dom.draftRestore.click();
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["saved"]);
    expect(await page.saveCode("new")).toBe(false);
    failsThere = false;
    expect(await page.saveCode("newer")).toBe(true);
    page.close();
    await flush();
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "newer",
      "old",
      "saved",
    ]);
  });

  it("leaves the other draft its codes when the merged record does not land", async () => {
    const disk = await diskWithTwoDrafts();
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    disk.failPutsOf = new RegExp(`^${CODES_KEY}$`);
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    disk.failPutsOf = null;
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["saved"]);
    expect(await page.saveCode("new")).toBe(true);
    expect((await firstOpen(disk, SAVED)).codes).toEqual([
      "new",
      "old",
      "saved",
    ]);
  });

  // Why this matters: "Delete it" is about the version that was offered. The
  // move never brought the codes, so the saved file's own measurement of the
  // same poster is still there, and nobody was asked about it.
  it.each(["before", "after"])(
    "leaves the other version of a code to Delete it, with one measured %s it",
    async (when) => {
      const { disk, page, broken } = await besideAStaleOne();
      broken.faults.reads = { of: /^the listing$/, times: 1 };
      expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
      if (when === "before") page.codes.kept.set("new", code("new"));
      page.dom.draftDiscard.click();
      await flush();
      expect(page.offers()).toBe(false);
      expect(await page.saveCode("new")).toBe(true);
      expect(savedCodes(disk)).toEqual([code("new"), stale, code("saved")]);
    },
  );

  // Why this matters: the page's own newer measurement of that poster went
  // along with the move. The deletion is no word about it, so the older one
  // in the folder stays the older one.
  it("keeps the page's version of a code over the other one after Delete it", async () => {
    const { disk, page, broken } = await besideAStaleOne();
    const again = { id: "old", json: '{"code":"again"}' };
    page.codes.kept.set("old", again);
    broken.faults.reads = { of: /^the listing$/, times: 1 };
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(false);
    page.dom.draftDiscard.click();
    await flush();
    expect(savedCodes(disk)).toEqual([again, code("saved")]);
    page.codes.kept.clear();
    expect(await page.saveCode("new")).toBe(true);
    expect(savedCodes(disk)).toEqual([code("new"), code("saved")]);
  });

  // Why this matters: codes the creator deleted there, not swept yet, must
  // not come back because another draft moved in.
  it("does not bring back codes that were deleted there", async () => {
    const disk = await diskWithTwoDrafts();
    await otherTab(disk, { rejects: CODES_REJECTED }, SAVED);
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    expect((await firstOpen(disk, SAVED)).codes).toEqual(["old"]);
  });
});

describe("Delete it after a move beside another draft", () => {
  /** The opened tour's draft, not answered, beside the saved file's. */
  async function movedBeside(leaves?: string, fault?: Fault) {
    const disk = await diskWithTwoDrafts();
    if (leaves !== undefined) filesOf(disk, TOUR).delete(leaves);
    const broken = failing(disk);
    const page = newPage(broken);
    page.open(TOUR);
    await flush();
    if (fault !== undefined) broken.faults.reads = fault;
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(
      fault === undefined,
    );
    return { disk, page };
  }
  async function deleteIt(page: Page): Promise<void> {
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
  }

  // Why this matters: the saved file was opened before and has a measured code
  // of its own waiting. The offer named the opened tour's draft only, so its
  // answer is no word about that code, and measuring it again means standing
  // at the poster again.
  it("leaves the saved file its own codes", async () => {
    const { disk, page } = await movedBeside();
    await deleteIt(page);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      codes: ["saved"],
    });
  });

  it.each(["before", "after"])(
    "leaves them beside a code measured %s it",
    async (when) => {
      const { disk, page } = await movedBeside();
      const saved = when === "before" ? await page.saveCode("new") : undefined;
      await deleteIt(page);
      expect(saved ?? (await page.saveCode("new"))).toBe(true);
      page.close();
      await flush();
      expect(await firstOpen(disk, SAVED)).toEqual({
        ...NOTHING,
        codes: ["new", "saved"],
      });
    },
  );

  // Why this matters: the tab can close right after the deletion landed. What
  // was not offered is there then too.
  it("leaves them when the tab closes right after it", async () => {
    const { disk, page } = await movedBeside();
    holdAllButMeta(disk);
    await deleteIt(page);
    expect((await firstOpen(disk, SAVED)).codes).toContain("saved");
  });

  // Why this matters: the settings are one record. The moved draft had none,
  // so the one in the folder is the saved file's own.
  it("leaves the saved file its own settings", async () => {
    const { disk, page } = await movedBeside(SETTINGS_KEY);
    await deleteIt(page);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      title: "Saved title",
      codes: ["saved"],
    });
  });

  // Why this matters: a move that broke off brought neither record, so both in
  // the folder are the saved file's own. Codes the page measured are written
  // into the same record, and must not take their place.
  it.each([false, true])(
    "leaves it both when the move broke off (a code measured: %s)",
    async (measured) => {
      const { disk, page } = await movedBeside(undefined, {
        of: /^the listing$/,
        times: 1,
      });
      if (measured) page.codes.kept.set("new", code("new"));
      await deleteIt(page);
      page.close();
      await flush();
      const { title, codes } = await firstOpen(disk, SAVED);
      expect({ title, codes }).toEqual({
        title: "Saved title",
        codes: measured ? ["new", "saved"] : ["saved"],
      });
    },
  );

  // Why this matters: what was offered is gone for good, in a folder with a
  // record of its own as in any other.
  it("takes the moved settings, and the next ones are saved", async () => {
    const { disk, page } = await movedBeside();
    await deleteIt(page);
    expect(await page.saveTitle("New title")).toBe(true);
    page.close();
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...NOTHING,
      title: "New title",
      codes: ["saved"],
    });
  });
});

describe("Delete it where a whole record did not read", () => {
  // Why this matters: the page says that a part could not be read, and offers
  // the rest. The answer is about the rest: the part is offered once it reads.
  it.each([
    ["the settings", /^settings$/, { title: "Old title" }],
    ["the codes", /^codes$/, { codes: ["old"] }],
  ])("leaves %s for the next open", async (_what, of, left) => {
    const disk = await diskWithDraft();
    const broken = failing(disk);
    const page = newPage(broken);
    broken.faults.reads = { of, times: Infinity };
    page.open(TOUR);
    await flush();
    expect(page.ctx.placementNote).toContain(DRAFT_PART_UNREAD);
    page.dom.draftDiscard.click();
    await flush();
    expect(page.offers()).toBe(false);
    broken.mend();
    page.close();
    await flush();
    expect(await nextOpen(disk)).toEqual({ ...NOTHING, ...left });
  });
});

describe("a move into a folder that has a draft of its own", () => {
  // Why this matters: what the saved tour's folder had deleted is a matter of
  // that folder. A late write there must not mark the moved work as deleted.
  it("keeps the moved work that the other draft had deleted", async () => {
    const disk = await diskWithDraft(TOUR, SAVED);
    const page = newPage(disk);
    page.open(SAVED);
    await flush();
    disk.holdPutsOf = OBJECTS;
    const late = [
      page.draft.writeObject(pin("c", "c first")),
      page.draft.writeObject(pin("c", "c last")),
    ];
    page.close();
    await flush();
    await otherTab(disk, { rejects: "b" }, SAVED);
    page.open(TOUR);
    await flush();
    const moved = page.draft.follow(SAVED);
    await flush();
    disk.releasePuts();
    expect(await within(moved, "the move")).toBe(true);
    await within(Promise.all(late), "the late writes");
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual({
      ...OLD_WORK,
      objects: { ...OLD_WORK.objects, c: "c last" },
    });
  });

  // Why this matters: the reverse. What was deleted there and not swept yet
  // must not come back because another draft moved in.
  it("does not bring back what was deleted there", async () => {
    const disk = await diskWithDraft(TOUR, SAVED);
    await otherTabWrites(disk, "c", "c deleted", SAVED);
    await otherTab(disk, { rejects: "c" }, SAVED);
    const page = newPage(disk);
    page.open(TOUR);
    await flush();
    expect(await within(page.draft.follow(SAVED), "the move")).toBe(true);
    await flush();
    expect(await firstOpen(disk, SAVED)).toEqual(OLD_WORK);
  });
});
