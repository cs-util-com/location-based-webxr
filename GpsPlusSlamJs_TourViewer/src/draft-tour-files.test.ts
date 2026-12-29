/**
 * The files behind the items made on the phone, across the files a creator
 * opens one after another and across a disk that fills up.
 *
 * Why this suite matters: an item made of a file is two things on the disk,
 * and either can be there without the other: the file in the tour that was
 * opened then, not in the one opened now; the record written, the file
 * refused. The page once said that such an item was put back when it was not,
 * and every later save left it out.
 */
import type {
  TourAsset,
  TourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import {
  documentObjects,
  manifestNow,
  tourDocumentActions,
} from "./tour-document.js";
import { DRAFT_PART_UNREAD } from "./tour-document-draft.js";
import {
  type DesktopPage,
  FILE_KINDS,
  flush,
  MOVED,
  openDesktop,
  openedTour,
  openPhone,
  pin,
  type PhonePage,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { tourOf } from "./test-support/tour-of.js";

/** A tour with an id of its own: every file of it opens the same draft. */
async function opened(tourId = "tour-1"): Promise<SavedFile> {
  const tour: TourManifest = { ...openedTour(), tourId };
  return { file: await tourFile(tour), tour };
}

const idsOn = (page: PhonePage): string[] =>
  documentObjects(page.state()).map((o) => o.object.id);

/** The text of the item `id` as `page` holds it; undefined without it. */
const textOn = (page: PhonePage | DesktopPage, id: string) =>
  page
    .shape()
    .objects.map((o) => JSON.parse(o) as { id: string; caption?: string })
    .find((o) => o.id === id)?.caption;

/** A file of the tour, saved to put it in place by hand (a Finish, or the
 *  desktop's download). */
async function savedBy(page: PhonePage | DesktopPage): Promise<SavedFile> {
  if ("finish" in page) return page.finish();
  const saved = await page.save();
  await page.downloaded(saved);
  return saved;
}

const kindsOf = (tour: TourManifest): string[] =>
  tour.stations.flatMap((s) => s.children.map((c) => c.kind));

const assetOf = (tour: TourManifest | null, kind: TourAsset["kind"]) => {
  const found = tour?.assets.find(
    (a) => a.kind === kind && a.id !== "cast1" && !a.id.endsWith("-poster"),
  );
  if (found === undefined) throw new Error(`no ${kind} in the tour`);
  return found;
};

const posterOf = (tour: TourManifest | null): TourAsset | undefined =>
  tour?.assets.find((a) => a.id.endsWith("-poster"));

/** Every file kept for a tour, in all of the browser's drafts. */
const filesOnDisk = (browser: MemoryDraftStores): string[] =>
  [...browser.spaces.values()].flatMap((space) =>
    [...space.keys()].filter((key) => key.startsWith("file")),
  );

describe.each([
  ["phone", openPhone],
  ["desktop", openDesktop],
] as const)("the %s's draft over the files of one tour", (_name, open) => {
  /** The tour saved twice, the second time with one more pin. */
  async function savedTwice() {
    const browser = memoryDraftStores();
    const page = await open(browser, { saved: await opened() });
    await page.edit("b", "The well");
    const older = await savedBy(page);
    const id = await page.place(2);
    const newer = await savedBy(page);
    page.close();
    return { browser, older, newer, id };
  }

  // Why: an older file lacks the item, as if somebody had deleted it. Opening
  // it threw the change away, and the newer file then offered nothing.
  it("offers a change again after an older file was opened in between", async () => {
    const { browser, older, newer, id } = await savedTwice();
    const page = await open(browser, { saved: newer });
    await page.edit(id, "The gate");
    page.close();
    const between = await open(browser, { saved: older });
    expect(between.offer()).not.toBe("");
    await between.decline();
    between.close();
    const again = await open(browser, { saved: newer });
    expect(again.offer()).toContain("1 change");
    await again.restore();
    expect(textOn(again, id)).toBe("The gate");
  });

  // Why: the newer file has the item and its sound, and the older one neither.
  // Whatever the newer one's open tidied away was missing in the older one.
  it("keeps what one file holds for the file that lacks it", async () => {
    const browser = memoryDraftStores();
    const page = await open(browser, { saved: await opened() });
    await page.edit("b", "The well");
    const older = await savedBy(page);
    await page.add("audio");
    const newer = await savedBy(page);
    await page.edit("a", "The gate");
    page.close();
    const between = await open(browser, { saved: newer });
    expect(between.offer()).toContain("1 change");
    between.close();
    const again = await open(browser, { saved: older });
    await again.restore();
    expect(textOn(again, "a")).toBe("The gate");
    expect(kindsOf((await savedBy(again)).tour)).toContain("audio");
  });

  // Why: an item whose sound only the newer file holds cannot be shown over
  // the older one. It is still the creator's work.
  it("keeps an item whose file the opened tour lacks", async () => {
    const browser = memoryDraftStores();
    const page = await open(browser, { saved: await opened() });
    await page.edit("b", "The well");
    const older = await savedBy(page);
    const id = await page.add("audio");
    const newer = await savedBy(page);
    page.close();
    const next = await open(browser, { saved: newer });
    const sound = documentObjects(next.state()).find(
      (o) => o.object.id === id,
    )!.object;
    const geo = { ...sound.geo, alt: sound.geo.alt + 1 };
    const object = { ...sound, geo } as typeof sound;
    await next.act(tourDocumentActions.edited({ object, what: "a move" }));
    await next.edit("a", "The gate");
    next.close();
    const between = await open(browser, { saved: older });
    expect(between.offer()).toContain("1 change");
    // "Delete it" is about what was offered.
    await between.discard();
    between.close();
    const again = await open(browser, { saved: newer });
    expect(again.offer()).toContain("1 change");
    await again.restore();
    expect(textOn(again, "a")).toBe("pin a");
  });

  // Why: nothing is left to offer, in this file or another one.
  it("is gone once a file that holds all of it was opened", async () => {
    const { browser, older, newer } = await savedTwice();
    (await open(browser, { saved: newer })).close();
    const page = await open(browser, { saved: older });
    expect(page.offer()).toBe("");
  });

  // Why: nobody can say what such a record holds, so the file does not prove
  // that it carries the whole draft.
  it("stays whole while a record in it does not parse", async () => {
    const browser = memoryDraftStores();
    const page = await open(browser, { saved: await opened() });
    await page.edit("b", "The well");
    const older = await savedBy(page);
    await page.place(2);
    const newer = await savedBy(page);
    page.space().set("object:x", "{");
    page.close();
    const next = await open(browser, { saved: newer });
    expect(next.offer()).toBe("");
    expect(next.space().has("object:x")).toBe(true);
    next.close();
    const again = await open(browser, { saved: older });
    expect(again.offer()).not.toBe("");
  });
});

// Why: a save in place is the desktop's own proof. Left behind, what the file
// had already carried would come up again over every older copy.
it("the desktop's draft is gone once a save in place wrote the rest of it", async () => {
  const browser = memoryDraftStores();
  const page = await openDesktop(browser, { saved: await opened() });
  await page.moveStation("st-b", MOVED);
  await page.add("audio");
  const newer = await savedBy(page);
  await page.edit("a", "The gate");
  page.close();
  const next = await openDesktop(browser, { saved: newer });
  await next.restore();
  await next.writtenOver(await next.save({ inPlace: true }));
  await flush(browser);
  expect([...next.space().keys()]).toEqual(["meta"]);
});

describe("an item made of a file that only a newer file of the tour holds", () => {
  /** The tour finished twice, the second time with a file of `kind`; the
   *  newer one opened, and a second item made of its file. */
  async function madeOverTheNewer(kind: (typeof FILE_KINDS)[number]) {
    const browser = memoryDraftStores();
    const first = await openPhone(browser, { saved: await opened() });
    await first.edit("a", "The gate");
    const older = await first.finish();
    await first.add(kind);
    const newer = await first.finish();
    first.close();
    const page = await openPhone(browser, { saved: newer });
    expect(page.offer()).toBe("");
    const tour = page.written();
    const of = { picture: "image", video: "video", audio: "audio" } as const;
    const asset = assetOf(tour, kind === "model" ? "model" : of[kind]);
    const id = await page.addFrom(kind, asset, posterOf(tour));
    page.close();
    return { browser, older, newer, id };
  }

  // Why: "restored" was said of an item that was in neither the tour nor the
  // next file, and said again at every open.
  it.each(FILE_KINDS)(
    "a %s: the older file does not offer it and says that a part was left out",
    async (kind) => {
      const { browser, older } = await madeOverTheNewer(kind);
      const page = await openPhone(browser, { saved: older });
      expect(page.offer()).toBe("");
      expect(page.said()).toContain(DRAFT_PART_UNREAD);
      page.close();
    },
  );

  // Why: what the older file cannot show is still the creator's work, and
  // neither its Finish nor "Delete it" was about that item.
  async function comesBack(
    browser: MemoryDraftStores,
    newer: SavedFile,
    id: string,
  ): Promise<void> {
    const next = await openPhone(browser, { saved: newer });
    expect(next.offer()).toContain("1 thing you placed");
    await next.restore();
    expect(idsOn(next)).toContain(id);
    expect(
      kindsOf((await next.finish()).tour).filter((k) => k === "audio"),
    ).toHaveLength(2);
  }

  it("comes back with the newer file, after a Finish over the older one", async () => {
    const { browser, older, newer, id } = await madeOverTheNewer("audio");
    const page = await openPhone(browser, { saved: older });
    await page.edit("b", "The well");
    expect(kindsOf((await page.finish()).tour)).not.toContain("audio");
    page.close();
    await comesBack(browser, newer, id);
  });

  it("comes back with the newer file, after Delete it over the older one", async () => {
    const { browser, older, newer, id } = await madeOverTheNewer("audio");
    const first = await openPhone(browser, { saved: older });
    await first.edit("b", "The well");
    first.close();
    const page = await openPhone(browser, { saved: older });
    expect(page.offer()).toContain("1 change");
    expect(page.offer()).not.toContain("placed");
    await page.discard();
    page.close();
    await comesBack(browser, newer, id);
  });

  // Why: a sign placed in the same visit needs no file, and must not be held
  // back with the one that does.
  it("does not hold back what was placed beside it", async () => {
    const { browser, older, newer, id } = await madeOverTheNewer("audio");
    const page = await openPhone(browser, { saved: newer });
    await page.restore();
    const beside = await page.place(2);
    page.close();
    const next = await openPhone(browser, { saved: older });
    expect(next.offer()).toContain("1 thing you placed");
    await next.restore();
    expect(idsOn(next)).toContain(beside);
    expect(idsOn(next)).not.toContain(id);
  });
});

describe("a video whose poster the opened tour lost", () => {
  // Why: the poster lay in the draft, unread, because its video was in the
  // tour already, and the item that needs both was dropped for it.
  it("keeps the item the draft holds, with its poster", async () => {
    const browser = memoryDraftStores();
    const first = await openPhone(browser, { saved: await opened() });
    await first.add("video");
    const saved = await first.finish();
    const video = assetOf(first.written(), "video");
    const poster = posterOf(first.written())!;
    const id = await first.addFrom("video", video, poster);
    first.close();
    // Elsewhere the first item got another poster, and the old one went.
    const other: TourAsset = {
      ...poster,
      id: "other",
      path: "content/other.png",
    };
    const tour = JSON.parse(
      JSON.stringify({
        ...saved.tour,
        assets: saved.tour.assets.map((a) => (a.id === poster.id ? other : a)),
      }).replaceAll(`"poster":"${poster.id}"`, `"poster":"${other.id}"`),
    ) as TourManifest;
    expect(JSON.stringify(tour)).not.toContain(poster.id);
    const page = await openPhone(browser, {
      saved: { file: await tourFile(tour), tour },
    });
    expect(page.offer()).toContain("1 thing you placed");
    await page.restore();
    expect(idsOn(page)).toContain(id);
  });
});

describe("a file that found no room on the phone", () => {
  // Why: the disk was full for the file alone. Nothing wrote it again, so
  // every item made of it later was left out of the draft, without a word.
  it.each(FILE_KINDS)(
    "a %s is written again with the next item made of it, which then comes back",
    async (kind) => {
      const browser = memoryDraftStores();
      const page = await openPhone(browser, { saved: await opened() });
      browser.failPutsOf = /^file-bytes:/;
      const asset = await page.bring(kind);
      expect(page.saidNotKept()).toBe(true);
      browser.failPutsOf = null;
      const poster = page
        .state()
        .addedAssets.find((a) => a.id === `${asset.id}-poster`);
      const id = await page.addFrom(kind, asset, poster);
      page.close();
      const next = await openPhone(browser, { saved: await opened() });
      expect(next.offer()).toContain("1 thing you placed");
      await next.restore();
      expect(idsOn(next)).toContain(id);
    },
  );

  // Why: the warning was given at the file, maybe long ago. An item that is
  // not kept either is news.
  it("still full: the item made of it is said to be kept nowhere", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    browser.failPutsOf = /^file-bytes:/;
    const asset = await page.bring("audio");
    await page.add("sign");
    expect(page.said()).not.toContain("not saving a backup copy");
    await page.addFrom("audio", asset);
    expect(page.said()).toContain("not saving a backup copy");
    page.close();
    browser.failPutsOf = null;
    const next = await openPhone(browser, { saved: await opened() });
    expect(next.offer()).toContain("1 thing you placed");
  });

  // Why: the record waits for its file. A deletion made at once must not be
  // overtaken by it, or the deleted item is offered at the next open.
  it("an item made of it and deleted at once stays deleted", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    browser.failPutsOf = /^file-bytes:/;
    const asset = await page.bring("audio");
    browser.failPutsOf = null;
    browser.holdPutsOf = /^file-bytes:/;
    const id = await page.addFrom("audio", asset);
    await page.act(tourDocumentActions.deleted({ id, what: "" }));
    browser.releasePuts();
    await flush(browser);
    page.close();
    const next = await openPhone(browser, { saved: await opened() });
    expect(next.offer()).not.toContain("placed");
  });
});

describe("a tour closed while a chosen file is written", () => {
  const elsewhere = async (): Promise<SavedFile> => {
    const tour: TourManifest = {
      ...tourOf([pin("z", "pin z", 48.6)]),
      tourId: "tour-2",
    };
    return { file: await tourFile(tour), tour };
  };

  // Why: the page says "Nothing was added.", so neither tour may have a part
  // of the file: the video once landed in the draft of the tour opened next,
  // its poster in the first one's.
  it.each([
    ["a sound", "audio", /^file-bytes:/],
    ["a video, at its poster", "video", /^file-bytes:.*-poster$/],
    ["a video, after its poster", "video", /^file-bytes:video-\d+$/],
  ] as const)("%s: leaves nothing in either draft", async (_what, kind, at) => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    browser.holdPutsOf = at;
    const bringing = page.bring(kind);
    await flush(browser);
    const opening = page.openNext(await elsewhere());
    browser.releasePuts();
    await Promise.all([bringing, opening]);
    await flush(browser);
    expect(filesOnDisk(browser)).toEqual([]);
    expect(manifestNow(page.state())?.assets).toEqual([]);
    page.close();
    const again = await openPhone(browser, { saved: await opened() });
    expect(again.offer()).toBe("");
  });

  // Why: what goes again is what this choice wrote. A video chosen a second
  // time was kept before, and an item of the draft may be made of it. When the
  // folder cannot be listed nobody knows, so nothing goes.
  it.each([
    ["was kept before", false],
    ["may have been, the folder cannot be listed", true],
  ])("leaves a file on the disk that %s", async (_what, failKeys) => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    await page.bring("video");
    const kept = filesOnDisk(browser);
    expect(kept).not.toEqual([]);
    browser.holdPutsOf = /^file-bytes:video-\d+$/;
    browser.failKeys = failKeys;
    const bringing = page.bring("video", true);
    await flush(browser);
    browser.failKeys = false;
    const opening = page.openNext(await elsewhere());
    browser.releasePuts();
    await Promise.all([bringing, opening]);
    await flush(browser);
    expect(filesOnDisk(browser)).toEqual(kept);
  });

  // Why: the same tour opened again reads the same folder. What it reads
  // there it offers, although the page said that nothing was added.
  it("is not offered by the same tour opened again meanwhile", async () => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    browser.holdPutsOf = /^file-bytes:video-\d+$/;
    const bringing = page.bring("video");
    await flush(browser);
    const opening = page.openNext(await opened());
    browser.releasePuts();
    await Promise.all([bringing, opening]);
    expect(page.offer()).toBe("");
    expect(filesOnDisk(browser)).toEqual([]);
  });
});
