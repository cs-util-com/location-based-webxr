/**
 * The one rule both pages keep about a draft: a save that arrived clears what
 * its file carries, and opening a file clears nothing.
 *
 * Why this suite matters: a creator goes back and forth between the phone and
 * the computer with one tour. Work that stayed in the draft after its save
 * comes up again as "1 change" over the file the other device wrote since, and
 * a Restore then takes that device's work back. And work that an open threw
 * away is gone, whatever the creator opens next.
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { writeDraftVisit } from "./draft-persistence.js";
import {
  CAST,
  type DraftPage,
  flush,
  itemFromFile,
  MOVED,
  openDesktop,
  openedTour,
  openPhone,
  PAGES,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { SAVING_KINDS } from "./test-support/saving-pages.js";
import { DRAFT_PART_UNREAD } from "./tour-document-draft.js";
import { documentObjects, tourDocumentActions } from "./tour-document.js";

const act = tourDocumentActions;

/** The opened tour's file; `named`: with an id of its own, by which every
 *  file of it opens the same draft. */
async function opened(named = true): Promise<SavedFile> {
  const tour: TourManifest = {
    ...openedTour(),
    ...(named ? { tourId: "tour-1" } : {}),
  };
  return { file: await tourFile(tour), tour };
}

const textOf = (page: DraftPage, id: string): string | undefined => {
  const object = documentObjects(page.state()).find(
    (o) => o.object.id === id,
  )?.object;
  return object?.kind === "shortText" ? object.caption : undefined;
};

const details = (title?: string, cover?: string) =>
  act.detailsChanged({
    details: {
      ...(title === undefined ? {} : { title }),
      ...(cover === undefined ? {} : { cover }),
    },
    what: "",
  });
const renamed = (stationId: string, title: string) =>
  act.stationEdited({ stationId, edit: { title }, what: "" });

/** The records on the disk, in all of the browser's drafts. */
const records = (browser: MemoryDraftStores): string[] =>
  [...browser.spaces.values()]
    .flatMap((space) => [...space.keys()])
    .filter((key) => key !== "meta");

describe.each(SAVING_KINDS)("%s: a save that arrived", (_name, kind) => {
  /** Every kind of record a draft has. */
  async function work(page: DraftPage): Promise<void> {
    await page.edit("a", "The well");
    await page.remove("b");
    await page.place(1);
    await page.placePhoto("ph");
    await page.add("audio");
    await page.add("video");
    await page.moveStation("st-a", MOVED);
    await page.act(details("Our walk", CAST.id));
  }

  // Why: whatever stays is offered over a file that was changed elsewhere.
  // Without an id in the file the save gives it one, and with it a new key.
  it.each([
    ["with an id", true],
    ["without an id yet", false],
  ])("leaves nothing in the draft of a tour %s", async (_what, named) => {
    const browser = memoryDraftStores();
    const first = await opened(named);
    const { page, save } = await kind.open(browser, first);
    await work(page);
    const saved = await save();
    await flush(browser);
    expect(records(browser)).toEqual([]);
    page.close();
    for (const file of [saved, first]) {
      const { page: next } = await kind.open(browser, file);
      expect(next.offer()).toBe("");
      next.close();
    }
  });

  // Why: a second save of one visit writes over what the first one wrote. A
  // draft measured against the first one would keep the new name for good.
  it("leaves nothing after a second save of the same visit", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    await page.act(details("One"));
    await save();
    await page.act(details("Two"));
    await save();
    await flush(browser);
    expect(records(browser)).toEqual([]);
  });

  // Why: the first save gave the tour its id, and what was made meanwhile went
  // to the new key and stayed under the old one. The next save has it.
  it("leaves nothing under the key the tour had before its first save, after the next one", async () => {
    const browser = memoryDraftStores();
    const first = await opened(false);
    const { page, save } = await kind.open(browser, first);
    await page.edit("a", "The well");
    const saving = save();
    await page.act(
      act.edited({ object: textEdit(page, "b", "The gate"), what: "" }),
    );
    await saving;
    await save();
    await flush(browser);
    expect(records(browser)).toEqual([]);
  });

  // Why: these are in no file, so the draft alone has them. The cover is of a
  // photo that the file has not either: the file's own cover is no answer.
  it.each([
    ["with an id", true],
    ["without an id yet", false],
  ])(
    "keeps what was made while it ran and after it, for a tour %s",
    async (_what, named) => {
      const browser = memoryDraftStores();
      const { page, save } = await kind.open(browser, await opened(named));
      await page.edit("a", "The well");
      const saving = save();
      await page.act(
        act.edited({ object: textEdit(page, "a", "The gate"), what: "" }),
      );
      const saved = await saving;
      await page.edit("b", "The bridge");
      await flush(browser);
      page.close();
      const { page: next } = await kind.open(browser, saved);
      expect(next.offer()).toContain("2 changes");
      await next.restore();
      expect([textOf(next, "a"), textOf(next, "b")]).toEqual([
        "The gate",
        "The bridge",
      ]);
    },
  );

  it("keeps the cover chosen while it ran, of a photo placed then", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    await page.act(details("Our walk"));
    const saving = save();
    await page.placePhoto("ph");
    const image = documentObjects(page.state()).flatMap(({ object }) =>
      object.kind === "picture" ? [object.image] : [],
    )[0]!;
    await page.act(details("Our walk", image));
    await saving;
    await flush(browser);
    expect([...page.space().keys()]).toContain("settings");
  });

  // Why: the everyday order over two files of one tour. The older one has
  // nothing to say about work it does not know.
  it("clears a change that an older file was opened over, and only then", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    const { page, save } = await kind.open(browser, first);
    const id = await page.place(2);
    const second = await save();
    await page.edit(id, "The gate");
    page.close();
    (await kind.open(browser, first)).page.close();
    const { page: again, save: saveAgain } = await kind.open(browser, second);
    expect(again.offer()).toContain("1 change");
    await again.restore();
    expect(textOf(again, id)).toBe("The gate");
    const third = await saveAgain();
    again.close();
    const { page: last } = await kind.open(browser, third);
    expect(last.offer()).toBe("");
  });
});

/** Item `id` as `page` has it, with another text. */
function textEdit(page: DraftPage, id: string, caption: string) {
  const { object } = documentObjects(page.state()).find(
    (o) => o.object.id === id,
  )!;
  return { ...object, caption } as typeof object;
}

describe("a tour that goes from one device to the other", () => {
  // Why: the phone offered its old text as "1 change", and Restore took the
  // computer's change back. The station and the name stand in the settings.
  it.each([
    ["over the file", true],
    ["by download", false],
  ])(
    "offers nothing on the phone after the computer changed it and saved %s",
    async (_how, inPlace) => {
      const phone = memoryDraftStores();
      const first = await openPhone(phone, { saved: await opened() });
      const id = await first.place(1);
      await first.edit(id, "The well");
      await first.moveStation("st-b", MOVED);
      await first.act(details("Our walk"));
      const finished = await first.finish();
      first.close();
      const browser = memoryDraftStores();
      const computer = await openDesktop(browser, { saved: finished });
      await computer.edit(id, "The old well");
      await computer.act(details("Our long walk"));
      const saved = await computer.save({ inPlace });
      await (inPlace
        ? computer.writtenOver(saved)
        : computer.downloaded(saved));
      const next = await openPhone(phone, { saved });
      expect(next.offer()).toBe("");
      expect(textOf(next, id)).toBe("The old well");
    },
  );

  it("offers nothing on the computer after its download was changed on the phone", async () => {
    const browser = memoryDraftStores();
    const computer = await openDesktop(browser, { saved: await opened() });
    await computer.edit("a", "The well");
    await computer.act(details("Our walk"));
    const saved = await computer.save();
    await computer.downloaded(saved);
    computer.close();
    const phone = await openPhone(memoryDraftStores(), { saved });
    await phone.edit("a", "The old well");
    await phone.act(details("Our long walk"));
    const next = await openDesktop(browser, { saved: await phone.finish() });
    expect(next.offer()).toBe("");
    expect(textOf(next, "a")).toBe("The old well");
  });
});

describe.each(PAGES)(
  "the %s: opening an older file of the tour",
  (_n, open) => {
    /** T1 as opened, T2 with a photo and a pin more, each opened by itself. */
    async function twoFiles() {
      const browser = memoryDraftStores();
      const older = await opened();
      const made = await openDesktop(memoryDraftStores(), { saved: older });
      const id = await made.place(2);
      await made.placePhoto("ph");
      return { browser, older, newer: await made.save(), id };
    }

    async function overTheOlder(
      change: (page: DraftPage, id: string, image: string) => Promise<void>,
    ): Promise<string> {
      const { browser, older, newer, id } = await twoFiles();
      const page = await open(browser, { saved: newer });
      const image = newer.tour.assets.find((a) => a.id !== CAST.id)!.id;
      await change(page, id, image);
      page.close();
      (await open(browser, { saved: older })).close();
      return (await open(browser, { saved: newer })).offer();
    }

    // Why: the older file lacks the item, and was taken for one that carries its
    // deletion. The item then stood in the newer file again, without a word.
    it("keeps a deletion", async () => {
      const offer = await overTheOlder((page, id) => page.remove(id));
      expect(offer).toContain("1 deletion");
    });

    // Why: the older file has no such photo, so the cover could not be shown
    // over it, and the rest was in that file.
    it("keeps a new cover", async () => {
      const offer = await overTheOlder((page, _id, image) =>
        page.act(details(undefined, image)),
      );
      expect(offer).toContain("cover");
    });
  },
);

describe.each(SAVING_KINDS)(
  "%s: over an older file of the tour",
  (_n, kind) => {
    /** A file whose station `st-a` has a sound in a story. */
    async function withStory(older: SavedFile): Promise<SavedFile> {
      const made = await openDesktop(memoryDraftStores(), { saved: older });
      const asset = await made.bring("audio");
      const station = made.written()!.stations.find((s) => s.id === "st-a")!;
      const item = itemFromFile("audio", asset, "x", station);
      await made.act(
        act.placed({ object: { ...item, station: "st-a" }, what: "" }),
      );
      // A story takes an item whose file is saved.
      const told = await openDesktop(memoryDraftStores(), {
        saved: await made.save(),
      });
      await told.act(
        act.storyAdded({ stationId: "st-a", id: "tale", title: "T", what: "" }),
      );
      const to = { place: "story", story: "tale", index: 0 } as const;
      await told.act(act.childMoved({ id: "x", to, what: "" }));
      return told.save();
    }

    // Why: the older file lacks the sound, so the station did not read there,
    // and the rest of the record is what that file says. A save over it took the
    // record with the new name.
    it("a save leaves a station that the older file could not show", async () => {
      const browser = memoryDraftStores();
      const older = await opened();
      const newer = await withStory(older);
      const { page } = await kind.open(browser, newer);
      await page.act(renamed("st-a", "The gate"));
      page.close();
      const between = await kind.open(browser, older);
      await between.page.edit("b", "The well");
      await between.save();
      between.page.close();
      const { page: next } = await kind.open(browser, newer);
      expect(next.offer()).toContain("the details of a station");
    });
  },
);

// Why: the older file has no such photo, so the rest of the details was all it
// could be asked about. The phone's creator chooses no cover.
it("the desktop's save over an older file leaves a cover that the file has no photo for", async () => {
  const browser = memoryDraftStores();
  const older = await opened();
  const made = await openDesktop(memoryDraftStores(), { saved: older });
  await made.placePhoto("ph");
  const newer = await made.save();
  const image = newer.tour.assets.find((a) => a.id !== CAST.id)!.id;
  const page = await openDesktop(browser, { saved: newer });
  await page.act(details(undefined, image));
  page.close();
  const between = await openDesktop(browser, { saved: older });
  await between.edit("b", "The well");
  await between.writtenOver(await between.save({ inPlace: true }));
  between.close();
  const next = await openDesktop(browser, { saved: newer });
  expect(next.offer()).toContain("cover");
});

describe("the phone", () => {
  // Why: no file arrived, so the draft is all there is.
  it("clears nothing when the save was dismissed, and all of it with the button's save", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    await page.edit("a", "The well");
    await page.finish(() => false);
    expect(records(browser)).toEqual(["object:a"]);
    await page.saveAgain();
    expect(records(browser)).toEqual([]);
  });

  // Why: a visit is in no file, so it stays for the summary. It once kept
  // every saved record with it.
  it("keeps an AR visit, and nothing of what was saved beside it", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    await writeDraftVisit(await browser.open(page.session.archive.url), {
      visitId: "page-1",
      atMs: 1,
      gpsAccuracyM: 3,
      baselineM: 10,
      gps: [],
      fused: [],
      codes: [],
    });
    await page.edit("a", "The well");
    const saved = await page.finish();
    expect(records(browser)).toEqual(["visit:page-1"]);
    page.close();
    const next = await openPhone(browser, { saved });
    expect(next.offer()).toContain("1 AR visit");
    expect(next.offer()).not.toContain("change");
  });

  // Why: a tab closed as the first Finish was handed over leaves its code in
  // the draft, and every write of the codes says again what the draft held.
  it("says no saved code again with the next one measured", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    await page.moveStation("st-a", MOVED);
    const left = new Map(page.space());
    const saved = await page.finish();
    page.close();
    for (const [key, data] of left) page.space().set(key, data);
    const next = await openPhone(browser, { saved });
    await next.edit("b", "The well");
    await next.finish();
    expect(records(browser)).toEqual([]);
    await next.moveStation("st-b", { ...MOVED, lat: MOVED.lat + 0.001 });
    expect(next.space().get("codes")).toContain("code-st-b");
    expect(next.space().get("codes")).not.toContain("code-st-a");
  });

  // Why: the photo is in the tour, whole. The page said at every open that a
  // part of the draft could not be read, and had nothing to delete.
  it("says nothing about a finished photo whose picture found no room in the draft", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    browser.failPutsOf = /^photo:/;
    await page.placePhoto("ph");
    browser.failPutsOf = null;
    const left = new Map(page.space());
    const saved = await page.finish();
    expect(records(browser)).toEqual([]);
    page.close();
    // The tab was closed before the draft was cleared.
    for (const [key, data] of left) page.space().set(key, data);
    const next = await openPhone(browser, { saved });
    expect(next.said()).not.toContain(DRAFT_PART_UNREAD);
    expect(next.offer()).toBe("");
  });
});
