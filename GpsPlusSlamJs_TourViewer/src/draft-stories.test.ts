/**
 * Stories in a draft, on both pages and every way they save.
 *
 * Why this suite matters: an item in a story has no draft record of its own, it
 * stands in the station's part of the settings record. So what the draft does
 * for a free item (keep its file, name it in the offer) has to be done for a
 * story too, or a Restore loses a station, or takes a story without a word.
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
import {
  documentObjects,
  tourDocumentActions as act,
} from "./tour-document.js";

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

/** The item `id` moved into a new story of its station. */
async function intoStory(page: DraftPage, stationId: string, id: string) {
  await page.act(
    act.storyAdded({ stationId, id: "tale", title: "T", what: "" }),
  );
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
  });

  // Why: the saved file has the sound, but the other device takes it out, and
  // the story is then the only thing that names it.
  it("keeps the file of a saved sound that moved into a story", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    const id = await page.addFrom("audio", await page.bring("audio"));
    const saved = await save();
    const station = documentObjects(page.state()).find(
      (o) => o.object.id === id,
    )!.object.station!;
    await intoStory(page, station, id);
    await page.act(renamed(station, "The hill"));
    await flush(browser);
    page.close();
    const without = await elsewhere(
      await elsewhere(saved, (p) => p.remove(id)),
      (p) => p.edit("b", "x"),
    );
    expect(without.tour.assets.some((a) => a.kind === "audio")).toBe(false);
    const { page: next } = await kind.open(browser, without);
    await next.restore();
    expect(JSON.stringify(next.written())).toContain("The hill");
  });
});
