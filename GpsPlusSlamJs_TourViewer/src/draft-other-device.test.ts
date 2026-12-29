/**
 * The phone's draft once another device changed the tour: what was deleted
 * there stays deleted, and what this phone itself wrote out of a file and
 * brought back is never taken for such a deletion.
 *
 * Why this suite matters: the draft offers an item that the opened file lacks
 * only while that file may be the phone's own. The mark that says so
 * (`WRITTEN_AWAY`) works both ways: kept too long, an item somebody deleted
 * comes back; dropped too early, the creator's own work is thrown away as
 * replaced. Each test opens the files one after another in one browser, as a
 * creator does over days.
 */
import { describe, expect, it, vi } from "vitest";

import { manifestAsRead } from "./authoring-draft.js";
import { leftOutLine } from "./left-out.js";
import type * as finishRebuild from "./finish-rebuild.js";
import {
  type DraftPage,
  NORTH,
  openDesktop,
  openedTour,
  openPhone,
  type PhonePage,
  pin,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { tourDocumentActions } from "./tour-document.js";

/** The rebuild of a Finish waits for this: the steps made meanwhile come
 *  while the file is built. */
const build = vi.hoisted(() => ({ waits: Promise.resolve() }));

vi.mock("./finish-rebuild.js", async (original) => {
  const real = await original<typeof finishRebuild>();
  return {
    ...real,
    rebuildFinishedTour: async (
      input: Parameters<typeof real.rebuildFinishedTour>[0],
    ) => {
      await build.waits;
      return real.rebuildFinishedTour(input);
    },
  };
});

/** The tour with the pins a and b, whose file names its id: every file made
 *  from it opens the same draft. */
async function hostedFile(): Promise<SavedFile> {
  const tour = manifestAsRead({ ...openedTour(), tourId: "tour-1" });
  return { file: await tourFile(tour), tour };
}

/** `file` once another device deleted the item `id` from it. */
async function deletedElsewhere(
  file: SavedFile,
  id: string,
): Promise<SavedFile> {
  const other = await openDesktop(memoryDraftStores(), { saved: file });
  await other.remove(id);
  const saved = await other.save();
  other.close();
  return saved;
}

/** A Finish with `steps` made while its file is built. */
async function finishWhile(
  page: PhonePage,
  steps: () => Promise<void>,
): Promise<SavedFile> {
  let goOn = (): void => undefined;
  build.waits = new Promise((resolve) => {
    goOn = resolve;
  });
  try {
    const finished = page.finish();
    await steps();
    goOn();
    return await finished;
  } finally {
    goOn();
  }
}

/** The item with its text, as the page holds it; undefined without it. */
function textOf(page: DraftPage, id: string): string | undefined {
  const items = page
    .shape()
    .objects.map((o) => JSON.parse(o) as { id: string; caption?: string });
  return items.find((o) => o.id === id)?.caption;
}

const undone = tourDocumentActions.undone();

/** Pin a deleted and written so, then brought back with a new text: the page,
 *  still open, and the file without a. */
async function writtenAwayAndBack(browser: MemoryDraftStores): Promise<{
  page: PhonePage;
  opened: SavedFile;
  without: SavedFile;
}> {
  const opened = await hostedFile();
  const page = await openPhone(browser, { saved: opened });
  await page.remove("a");
  const without = await page.finish();
  await page.act(undone);
  await page.edit("a", "The gate");
  return { page, opened, without };
}

/** What the phone says and offers as it opens `file`, on which the item `id`
 *  was deleted elsewhere, and what a Restore leaves of it. */
async function openedAfterDelete(
  browser: MemoryDraftStores,
  file: SavedFile,
  id: string,
) {
  const page = await openPhone(browser, { saved: file });
  const said = page.said();
  const offer = page.offer();
  await page.restore();
  return { said, offer, item: textOf(page, id), other: textOf(page, "b") };
}

/** The item stays deleted, and the creator hears that it is not in this file;
 *  the edit of pin b
 *  beside it is offered and comes back. */
const STAYS_DELETED = {
  said: leftOutLine("gone", 1),
  offer:
    "Unsaved work from this tour is still on this device: 1 change. Add it back?",
  item: undefined,
  other: "The well",
};

describe("an item deleted on another device stays deleted", () => {
  // Why: a file without the item was this phone's once. After a later file
  // with it was seen hosted, a file that lacks it was made elsewhere, and
  // offering the item undoes that deletion behind the other creator's back.
  it("after it was written away here, brought back, and seen in the uploaded file", async () => {
    const browser = memoryDraftStores();
    const { page } = await writtenAwayAndBack(browser);
    const uploaded = await page.finish();
    await page.edit("b", "The well");
    page.close();
    const again = await openPhone(browser, { saved: uploaded });
    await again.restore();
    await again.edit("a", "The old gate");
    again.close();
    const file = await deletedElsewhere(uploaded, "a");
    expect(await openedAfterDelete(browser, file, "a")).toEqual(STAYS_DELETED);
  });

  // Why: the creator's "yes, I uploaded it" is the same proof as an open of
  // that file, and is all there is when the tour is not opened in between.
  it("after it was written away here, brought back, and its upload was confirmed", async () => {
    const browser = memoryDraftStores();
    const { page } = await writtenAwayAndBack(browser);
    const uploaded = await page.finish();
    await page.sayUploaded();
    await page.edit("b", "The well");
    await page.edit("a", "The old gate");
    page.close();
    const file = await deletedElsewhere(uploaded, "a");
    expect(await openedAfterDelete(browser, file, "a")).toEqual(STAYS_DELETED);
  });

  // Why: with its first text the item reads the same in the file from before
  // and in the uploaded one, so its version proves nothing. The answer does: it
  // names one file, which the page built after the one without the item.
  it("after it came back with its first text and its upload was confirmed", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await hostedFile() });
    await page.remove("a");
    await page.finish();
    await page.act(undone);
    await page.edit("b", "The spring");
    const uploaded = await page.finish();
    await page.sayUploaded();
    await page.edit("b", "The well");
    await page.edit("a", "The old gate");
    page.close();
    const file = await deletedElsewhere(uploaded, "a");
    expect(await openedAfterDelete(browser, file, "a")).toEqual(STAYS_DELETED);
  });

  // Why: an item placed while a Finish builds is in no file yet. It did not
  // leave that file, and noting so hid every later deletion elsewhere.
  it("after it was placed here while a Finish was built", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await hostedFile() });
    await page.edit("a", "The gate");
    await finishWhile(page, () =>
      page.act(
        tourDocumentActions.placed({
          object: pin("x", "new", NORTH),
          what: "a pin",
          newStationId: "st-x",
        }),
      ),
    );
    const uploaded = await page.finish();
    await page.edit("b", "The well");
    page.close();
    const again = await openPhone(browser, { saved: uploaded });
    await again.decline();
    again.close();
    const file = await deletedElsewhere(uploaded, "x");
    expect(await openedAfterDelete(browser, file, "x")).toEqual(STAYS_DELETED);
  });
});

describe("an item this phone wrote away and brought back is its own work", () => {
  // Why: the opened file holds the item too, but it is older than the file
  // without it. Seeing it once more proves nothing about that file, which the
  // creator may still upload: the item would then be thrown away as deleted
  // elsewhere.
  it("when the file from before is opened again, then the one without it", async () => {
    const browser = memoryDraftStores();
    const { page, opened, without } = await writtenAwayAndBack(browser);
    page.close();
    const before = await openPhone(browser, { saved: opened });
    await before.decline();
    before.close();
    const next = await openPhone(browser, { saved: without });
    expect(next.offer()).toContain("1 thing you placed");
    await next.restore();
    expect(textOf(next, "a")).toBe("The gate");
  });

  // Why: the same with the text the opened file has. Its version is then one
  // this phone wrote after the file without it, so the order in which the
  // versions were written does not tell the two files apart.
  it("when it came back with the text of the file from before", async () => {
    const browser = memoryDraftStores();
    const opened = await hostedFile();
    const page = await openPhone(browser, { saved: opened });
    await page.remove("a");
    const without = await page.finish();
    await page.act(undone);
    await page.edit("b", "The well");
    await page.finish();
    await page.edit("a", "The gate");
    page.close();
    const before = await openPhone(browser, { saved: opened });
    await before.decline();
    before.close();
    const next = await openPhone(browser, { saved: without });
    await next.restore();
    expect(textOf(next, "a")).toBe("The gate");
  });

  // Why: written away twice, the later file without the item is newer than the
  // one that held it in between.
  it("when it was written away once more after the file that holds it", async () => {
    const browser = memoryDraftStores();
    const { page } = await writtenAwayAndBack(browser);
    const between = await page.finish();
    await page.remove("a");
    const without = await page.finish();
    await page.act(undone);
    await page.edit("a", "The old gate");
    page.close();
    const seen = await openPhone(browser, { saved: between });
    await seen.decline();
    seen.close();
    const next = await openPhone(browser, { saved: without });
    await next.restore();
    expect(textOf(next, "a")).toBe("The old gate");
  });

  // Why: the answer about an upload can come after a later Finish left the
  // item out again; that file is still this phone's own.
  it("when an upload is confirmed and the file without it comes after", async () => {
    const browser = memoryDraftStores();
    const { page } = await writtenAwayAndBack(browser);
    await page.finish();
    await page.sayUploaded();
    await page.remove("a");
    const without = await page.finish();
    await page.act(undone);
    await page.edit("a", "The old gate");
    page.close();
    const next = await openPhone(browser, { saved: without });
    await next.restore();
    expect(textOf(next, "a")).toBe("The old gate");
  });
});
