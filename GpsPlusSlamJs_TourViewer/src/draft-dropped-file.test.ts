/**
 * An item placed while a save builds, showing a file that the tour lists and
 * nothing used until then: that save leaves the file out, as one nobody uses.
 *
 * Why this suite matters: such a file arises by itself (the last item with it
 * deleted, the tour saved and opened again), and what follows is the loss of
 * later work, not of the file alone.
 *
 * Both rows are known gaps, pinned as expected failures: each turns red (an
 * unexpected pass) once it is closed. Listing the file again as the save lands
 * is not enough. Its bytes went with the save, so the next one would write a
 * tour that names a file it does not hold: the landing also has to take the
 * bytes from the file the save was built from, and give them to the draft.
 */
import { describe, expect, it, vi } from "vitest";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { manifestAsRead } from "./authoring-draft.js";
import type * as finishRebuild from "./finish-rebuild.js";
import {
  type DesktopPage,
  flush,
  openDesktop,
  openedTour,
  pin,
  STATUE,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import { memoryDraftStores } from "./test-support/memory-draft-stores.js";
import { openTourFile } from "./tour-session.js";
import { tourDocumentActions } from "./tour-document.js";

/** The rebuild of a save waits for this. */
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

/** A save of `page` with `steps` made while it builds. */
async function saveWhile(
  page: DesktopPage,
  steps: () => Promise<unknown>,
  inPlace = false,
): Promise<SavedFile> {
  let goOn = (): void => undefined;
  build.waits = new Promise((resolve) => {
    goOn = resolve;
  });
  try {
    const saving = page.save({ inPlace });
    await steps();
    goOn();
    return await saving;
  } finally {
    goOn();
  }
}

/** `file` was written over the opened one, as the page notes it. */
async function writtenOver(page: DesktopPage, file: SavedFile): Promise<void> {
  await page.writtenOver(file);
  await page.act(
    tourDocumentActions.saveDelivered({ inPlace: true, name: "saved.zip" }),
  );
}

describe("a file nothing uses, shown by an item placed while a save builds", () => {
  // Why: the document names a file the saved tour no longer lists. The next save
  // throws ("must name a model asset"), and each one after it, until the item
  // is deleted.
  it.fails(
    "known gap: the next save writes the item with its file",
    async () => {
      const base = openedTour();
      const tour = manifestAsRead({
        ...base,
        tourId: "tour-1",
        assets: [...base.assets, STATUE],
      });
      const opened: SavedFile = { file: await tourFile(tour), tour };
      const page = await openDesktop(memoryDraftStores(), { saved: opened });
      const { caption: _none, ...at } = pin("m");
      const model: TourObject = {
        ...at,
        kind: "model",
        view: "placed",
        asset: STATUE.id,
        sizeM: 1,
        station: "st-a",
      } as unknown as TourObject;
      await saveWhile(page, () =>
        page.act(tourDocumentActions.placed({ object: model, what: "m" })),
      );
      const next = await page.save();
      expect(next.tour.assets.map((a) => a.id)).toContain(STATUE.id);
      const read = await openTourFile(next.file);
      expect(read.entries.map((e) => e.filename)).toContain(STATUE.path);
    },
  );

  // Why: brought in again, the picture is the opened file's own by its content,
  // so the draft holds no file of its own for it, and the file written over the
  // opened one lacks it. The offer then leaves the item out.
  it.fails(
    "known gap: a tab closed after the save brings the item back",
    async () => {
      const browser = memoryDraftStores();
      const first = await openDesktop(browser, {
        saved: { file: await tourFile(), tour: openedTour() },
      });
      await first.placePhoto("p");
      await first.save();
      await first.remove("p");
      const opened = await first.save();
      first.close();
      const page = await openDesktop(browser, { saved: opened });
      if (page.offer() !== "") await page.discard();
      expect(opened.tour.assets.map((a) => a.id)).toHaveLength(1);
      const saved = await saveWhile(
        page,
        async () => {
          const place = await page.bringPicture(1);
          await place();
        },
        true,
      );
      await writtenOver(page, saved);
      await flush(browser);
      const left = page.shape();
      expect(left.objects).toHaveLength(3);
      page.close();
      const next = await openDesktop(browser, { saved });
      if (next.offer() !== "") await next.restore();
      expect(next.shape()).toEqual(left);
    },
  );
});
