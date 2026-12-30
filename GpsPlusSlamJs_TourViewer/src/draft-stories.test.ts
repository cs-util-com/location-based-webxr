/**
 * Stories in a draft, on both pages and every way they save.
 *
 * Why this suite matters: an item in a story has no draft record of its own, it
 * stands in the station's part of the settings record. So a Restore can take a
 * story of the opened file away, and the creator has to be told before.
 */
import { describe, expect, it } from "vitest";

import {
  type DraftPage,
  flush,
  itemFromFile,
  openDesktop,
  openedTour,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { SAVING_KINDS } from "./test-support/saving-pages.js";
import { tourDocumentActions as act } from "./tour-document.js";

async function opened(): Promise<SavedFile> {
  const tour = { ...openedTour(), tourId: "tour-1" };
  return { file: await tourFile(tour), tour };
}
const renamed = (stationId: string, title: string) =>
  act.stationEdited({ stationId, edit: { title }, what: "" });

/** `saved` changed and saved on another device. */
async function elsewhere(
  saved: SavedFile,
  change: (page: DraftPage) => Promise<unknown>,
): Promise<SavedFile> {
  const other = await openDesktop(memoryDraftStores(), { saved });
  await change(other);
  const next = await other.save();
  other.close();
  return next;
}

/** The item `id` moved into the story "tale" of its station, a new one unless
 *  `added` is false. */
async function intoStory(
  page: DraftPage,
  stationId: string,
  id: string,
  added = true,
) {
  if (added) {
    await page.act(
      act.storyAdded({ stationId, id: "tale", title: "T", what: "" }),
    );
  }
  const to = { place: "story", story: "tale", index: 0 } as const;
  await page.act(act.childMoved({ id, to, what: "" }));
}

/** A tour's file, and a newer one with a sound in a story of `st-a`. */
async function withStory() {
  const older = await opened();
  const placed = await elsewhere(older, async (page) => {
    const asset = await page.bring("audio");
    const station = page.written()!.stations.find((s) => s.id === "st-a")!;
    const item = itemFromFile("audio", asset, "x", station);
    await page.act(
      act.placed({ object: { ...item, station: "st-a" }, what: "" }),
    );
  });
  const newer = await elsewhere(placed, (page) => intoStory(page, "st-a", "x"));
  return { older, newer };
}

describe.each(SAVING_KINDS)("%s: a story in the draft", (_n, kind) => {
  /** `st-a` renamed over `file` and left unsaved. */
  async function left(browser: MemoryDraftStores, file: SavedFile) {
    const { page } = await kind.open(browser, file);
    await page.act(renamed("st-a", "The hill"));
    await flush(browser);
    page.close();
  }

  // Why: a story of the newer file is not in the station the draft holds, and
  // the creator has to hear that before the answer.
  it("names the story that Restore removes", async () => {
    const { older, newer } = await withStory();
    const browser = memoryDraftStores();
    await left(browser, older);
    const { page } = await kind.open(browser, newer);
    expect(page.offer()).toContain("a story removed");
    // Its item goes with it, and is not named a second time.
    expect(page.offer()).not.toContain("item");
  });

  /** What the page offers over `file` for the draft in `browser`. */
  async function offered(browser: MemoryDraftStores, file: SavedFile) {
    const { page } = await kind.open(browser, file);
    const text = page.offer();
    page.close();
    return text;
  }

  // Why: the story itself stays, so "the details of a station" was all the
  // offer said while Restore took another device's items out of it.
  it("names the items that Restore removes from a story both have", async () => {
    const { newer } = await withStory();
    const browser = memoryDraftStores();
    await left(browser, newer);
    const one = await elsewhere(newer, (page) =>
      intoStory(page, "st-a", "a", false),
    );
    expect(await offered(browser, one)).toContain(
      "an item removed from a story",
    );
    const two = await elsewhere(one, async (page) => {
      const station = page.written()!.stations.find((s) => s.id === "st-a")!;
      const asset = await page.bring("audio");
      const item = itemFromFile("audio", asset, "y", station);
      await page.act(
        act.placed({ object: { ...item, station: "st-a" }, what: "" }),
      );
      await intoStory(page, "st-a", "y", false);
    });
    const text = await offered(browser, two);
    expect(text).toContain("2 items removed from stories");
    expect(text).not.toContain("story removed");
  });

  // Why: an item the creator moved is still in the tour after Restore; calling
  // it removed would make them refuse their own work.
  it.each([
    ["out of its story", { place: "free" }],
    ["to another story", { place: "story", story: "other", index: 0 }],
  ] as const)("does not name an item moved %s", async (_to, to) => {
    const { newer } = await withStory();
    const browser = memoryDraftStores();
    const { page } = await kind.open(browser, newer);
    await page.act(
      act.storyAdded({ stationId: "st-a", id: "other", title: "O", what: "" }),
    );
    await page.act(act.childMoved({ id: "x", to, what: "" }));
    await flush(browser);
    page.close();
    const text = await offered(browser, newer);
    expect(text).toContain("the details of a station");
    expect(text).not.toContain("removed");
  });
});
