/**
 * An older copy of a tour opened while a newer one has unsaved settings, on
 * both pages and every way they save.
 *
 * Why this suite matters: a tour's settings are one draft record for all its
 * files. A change made over an older copy replaces what the older copy cannot
 * show, and that work is gone. The page has to say so before the first edit,
 * and never where nothing can be lost, or creators learn to skip it.
 */
import { describe, expect, it } from "vitest";

import { OLDER_COPY } from "./draft-saves.js";
import {
  type DraftPage,
  flush,
  openDesktop,
  openedTour,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import { memoryDraftStores } from "./test-support/memory-draft-stores.js";
import { SAVING_KINDS } from "./test-support/saving-pages.js";
import { tourDocumentActions as act } from "./tour-document.js";

const renamed = (stationId: string, title: string) =>
  act.stationEdited({ stationId, edit: { title }, what: "" });

/** A copy of the tour that no save led to. */
async function unsaved(): Promise<SavedFile> {
  const tour = { ...openedTour(), tourId: "tour-1" };
  return { file: await tourFile(tour), tour };
}

/** `from` changed and saved on another device. */
async function elsewhere(
  from: SavedFile,
  change: (page: DraftPage) => Promise<unknown>,
): Promise<SavedFile> {
  const other = await openDesktop(memoryDraftStores(), { saved: from });
  await change(other);
  const next = await other.save();
  other.close();
  return next;
}
const saved = (from: SavedFile, title: string) =>
  elsewhere(from, (page) => page.act(renamed("st-b", title)));

describe.each(SAVING_KINDS)("%s: an older copy", (_n, kind) => {
  /** One browser that opens copies of the tour, one after the other. */
  function device() {
    const browser = memoryDraftStores();
    return {
      /** `change` made over `file`; what was saved last, if anything. */
      visit: async <T>(
        file: SavedFile,
        change: (page: DraftPage, save: () => Promise<SavedFile>) => Promise<T>,
      ): Promise<T> => {
        const { page, save } = await kind.open(browser, file);
        const result = await change(page, () => save());
        await flush(browser);
        page.close();
        return result;
      },
      /** What the page says once `file` is open, before any edit. */
      says: async (file: SavedFile) => {
        const { page } = await kind.open(browser, file);
        const said = { offer: page.offer(), note: page.said() };
        page.close();
        return said;
      },
    };
  }

  // Why: the case the message is for; the changes stand in the newer copy, a
  // save of this page's own or one it opened.
  it("is named with the draft question", async () => {
    const older = await saved(await unsaved(), "one");
    const own = device();
    await own.visit(older, async (page, save) => {
      await page.act(renamed("st-a", "saved"));
      await save();
      await page.act(renamed("st-a", "not saved"));
    });
    expect((await own.says(older)).offer).toContain(OLDER_COPY);

    const other = device();
    const newer = await saved(older, "two");
    await other.visit(newer, (page) => page.act(renamed("st-a", "x")));
    expect((await other.says(older)).offer).toContain(OLDER_COPY);
  });

  // Why: where the older copy can show nothing of the changes there is no
  // question, and the first edit would replace them without a word.
  it("is named also where the draft has no question", async () => {
    const older = await saved(await unsaved(), "one");
    const newer = await elsewhere(older, (page) => page.place(2));
    const added = newer.tour.stations.find(
      (s) => !older.tour.stations.some((o) => o.id === s.id),
    )!;
    const own = device();
    await own.visit(newer, (page) =>
      page.act(
        act.stationEdited({
          stationId: added.id,
          edit: { foundRadiusM: 33 },
          what: "",
        }),
      ),
    );
    const { offer, note } = await own.says(older);
    expect(offer).toBe("");
    expect(note).toContain(OLDER_COPY);
  });

  // Why: these are the everyday opens, where nothing can be lost.
  it("is not said of the same copy, a newer one, or one without saves", async () => {
    const first = await unsaved();
    const file = await saved(first, "one");
    const own = device();
    await own.visit(file, (page) => page.act(renamed("st-a", "x")));
    const newer = await saved(file, "two");
    for (const copy of [file, newer, first]) {
      const { offer, note } = await own.says(copy);
      expect(offer).toContain("the details of");
      expect(offer + note).not.toContain(OLDER_COPY);
    }
    // Made over a copy that no save led to: the record notes none.
    const early = device();
    await early.visit(first, (page) => page.act(renamed("st-a", "x")));
    const { offer, note } = await early.says(file);
    expect(offer).toContain("the details of");
    expect(offer + note).not.toContain(OLDER_COPY);
  });

  // Why: what a save has is safe in its file, so there is nothing to go back
  // for.
  it("is not said of changes that a save has", async () => {
    const older = await saved(await unsaved(), "one");
    const newer = await saved(older, "two");
    const own = device();
    await own.visit(newer, async (page, save) => {
      await page.act(renamed("st-a", "x"));
      await save();
    });
    const { offer, note } = await own.says(older);
    expect(offer).toContain("the details of");
    expect(offer + note).not.toContain(OLDER_COPY);
  });

  // Why: a change taken back leaves a record in the phone's draft, and there is
  // no unsaved work to go back for.
  it("is not said of a change that was taken back", async () => {
    const older = await saved(await unsaved(), "one");
    const newer = await saved(older, "two");
    const own = device();
    await own.visit(newer, async (page) => {
      await page.act(renamed("st-a", "x"));
      await page.act(act.undone());
    });
    const { offer, note } = await own.says(older);
    expect(offer + note).not.toContain(OLDER_COPY);
  });
});
