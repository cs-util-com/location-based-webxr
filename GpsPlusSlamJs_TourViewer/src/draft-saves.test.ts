/**
 * The one rule both pages keep about a draft: a save marks what its file
 * carries with its id, and what is marked goes once a file is opened that names
 * the save (`TourManifest.saves`). Any other file is offered it.
 *
 * Why this suite matters: a creator goes back and forth between the phone and
 * the computer with one tour. Saved work that is offered over the file the other
 * device wrote since takes that device's work back with a Restore. And saved
 * work that left the draft with its save is gone when the creator opens the
 * file from before it: the download never arrived, or was not uploaded yet.
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { DraftFileStore } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it } from "vitest";

import {
  metaRejectedIds,
  readSettingsText,
  SETTINGS_REJECTED,
  writeDraftDeletion,
  writeDraftMeta,
  writeDraftObject,
  writeDraftVisit,
} from "./draft-persistence.js";
import { dropSaved, markDraftEntry } from "./draft-saves.js";
import {
  CAST,
  type DesktopPage,
  type DraftPage,
  flush,
  itemFromFile,
  MOVED,
  openDesktop,
  openedTour,
  openPhone,
  PAGES,
  pin,
  type PhonePage,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStore,
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { SAVING_KINDS } from "./test-support/saving-pages.js";
import {
  DRAFT_PART_UNREAD,
  parseSettingsRecord,
  SETTINGS_KEY,
} from "./tour-document-draft.js";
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

/** The tour as `page` shows it: its items by text, its stations and details. */
const shown = (page: DraftPage) => ({
  items: documentObjects(page.state())
    .map(({ object }) => [object.id, textOf(page, object.id) ?? object.kind])
    .sort(),
  stations: page.shape().stations,
  extras: page.extras(),
});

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

  // Why: whatever stays is offered over a file that was changed elsewhere, and
  // whatever goes too early is gone when the download never arrived. Without an
  // id in the file the save gives it one, and with it a new key.
  it.each([
    ["with an id", true],
    ["without an id yet", false],
  ])(
    "is offered whole over the file from before it, and leaves nothing once its own is opened: a tour %s",
    async (_what, named) => {
      const browser = memoryDraftStores();
      const first = await opened(named);
      const { page, save } = await kind.open(browser, first);
      await work(page);
      const was = shown(page);
      const saved = await save();
      await flush(browser);
      page.close();
      const { page: old } = await kind.open(browser, first);
      await old.restore();
      expect(shown(old)).toEqual(was);
      // Not saved again: the draft holds what the save has, and no more.
      old.close();
      const { page: next } = await kind.open(browser, saved);
      expect(next.offer()).toBe("");
      expect(shown(next)).toEqual(was);
    },
  );

  it("leaves no record once its own file is opened", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    await work(page);
    const saved = await save();
    page.close();
    const { page: next } = await kind.open(browser, saved);
    await flush(browser);
    expect(next.offer()).toBe("");
    expect(records(browser)).toEqual([]);
  });

  // Why: the tab dies often in AR, and a finished file waits for its upload.
  // The creator then opens the tour as it was: offered the later part alone, the
  // next Finish made a file without the first part.
  it("offers both what it wrote and what came after it, over the file from before it", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    const { page, save } = await kind.open(browser, first);
    await work(page);
    const saved = await save();
    await page.place(2);
    await page.add("audio");
    const was = shown(page);
    page.close();
    const copy = new Map(page.space());
    const { page: next } = await kind.open(browser, saved);
    // The later part alone.
    expect(next.offer()).toMatch(/: 2 (things you placed|changes)\. /);
    next.close();
    for (const [key, data] of copy) next.space().set(key, data);
    const { page: old } = await kind.open(browser, first);
    await old.restore();
    expect(shown(old)).toEqual(was);
  });

  // Why: a second save of one visit writes over what the first one wrote. A
  // draft that only the first one marked would offer the old name for good.
  it("leaves nothing after a second save of the same visit", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    await page.act(details("One"));
    await page.edit("a", "The well");
    await save();
    await page.act(details("Two"));
    const saved = await save();
    page.close();
    const { page: next } = await kind.open(browser, saved);
    await flush(browser);
    expect(next.offer()).toBe("");
    expect(records(browser)).toEqual([]);
  });

  // Why: the first file went to the other device, which goes on from it. What
  // it has is not newer for having been saved here once more.
  it("offers nothing that its first file had, over that one changed elsewhere", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    await page.act(details("One"));
    await page.edit("a", "The well");
    const saved = await save();
    await page.edit("b", "The gate");
    await save();
    page.close();
    const other = await openDesktop(memoryDraftStores(), { saved });
    await other.act(details("The other one"));
    await other.edit("a", "The old well");
    const { page: next } = await kind.open(browser, await other.save());
    expect(next.offer()).toContain("1 change.");
    await next.restore();
    expect([textOf(next, "a"), textOf(next, "b")]).toEqual([
      "The old well",
      "The gate",
    ]);
  });

  // Why: a step back to what the save wrote is no change of its file. The
  // file from before it still lacks the name.
  it("keeps a name that was changed after it and set back", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    const { page, save } = await kind.open(browser, first);
    await page.act(details("One"));
    await save();
    await page.act(details("Two"));
    await page.act(details("One"));
    page.close();
    const { page: old } = await kind.open(browser, first);
    expect(old.offer()).toContain("details (name)");
  });

  // Why: work restored from an old save is new work of this visit. Under the
  // old save's mark it would come up again over the file that has it.
  it("marks what was restored from a save whose file never arrived", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    const lost = await kind.open(browser, first);
    await work(lost.page);
    await lost.save();
    lost.page.close();
    const { page, save } = await kind.open(browser, first);
    await page.restore();
    const saved = await save();
    page.close();
    const { page: next } = await kind.open(browser, saved);
    await flush(browser);
    expect(next.offer()).toBe("");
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

describe.each(SAVING_KINDS)("%s: a file that a save wrote", (_n, kind) => {
  /** `saved` changed on another device: its sound taken out, and saved until
   *  the sound left the file (the first save keeps it for an undo). */
  async function withoutSound(saved: SavedFile): Promise<SavedFile> {
    const computer = await openDesktop(memoryDraftStores(), { saved });
    for (const { id, kind: what } of saved.tour.stations.flatMap(
      (s) => s.children,
    )) {
      if (what === "audio") await computer.remove(id);
    }
    const later = await openDesktop(memoryDraftStores(), {
      saved: await computer.save(),
    });
    await later.edit("b", "The bridge");
    const changed = await later.save();
    expect(changed.tour.assets.filter((a) => a.kind === "audio")).toEqual([]);
    return changed;
  }
  /** What a Restore over `saved` brings back. */
  async function backOver(browser: MemoryDraftStores, saved: SavedFile) {
    const { page } = await kind.open(browser, saved);
    await page.restore();
    return documentObjects(page.state()).map((o) => o.object.id);
  }

  // Why: the saved sound is in the tour, until somebody takes it out there. An
  // item made of it since would then have no sound at all.
  it.each([
    ["with an id", true],
    ["without an id yet", false],
  ])("stays for a later item that uses it: a tour %s", async (_what, named) => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened(named));
    const sound = await page.bring("audio");
    await page.addFrom("audio", sound);
    const saved = await save();
    const id = await page.addFrom("audio", sound);
    page.close();
    expect(await backOver(browser, await withoutSound(saved))).toContain(id);
  });

  // Why: the later item is saved then too, and its sound is work no more. Kept
  // as unsaved it would be offered over every file that lacks it.
  it("goes with the save that wrote the later item", async () => {
    const browser = memoryDraftStores();
    const { page, save } = await kind.open(browser, await opened());
    const sound = await page.bring("audio");
    await page.addFrom("audio", sound);
    await save();
    await page.addFrom("audio", sound);
    const saved = await save();
    page.close();
    const { page: next } = await kind.open(browser, await withoutSound(saved));
    await flush(browser);
    expect(next.offer()).toBe("");
    expect(records(browser)).toEqual([]);
  });
});

// Why: a save of a large tour takes a while, and the editor stays in use. The
// save has the sound, but not the item made of it meanwhile.
it.each([
  ["with an id", true],
  ["without an id yet", false],
])(
  "the desktop keeps a sound for an item made while the save ran: a tour %s",
  async (_what, named) => {
    const browser = memoryDraftStores();
    const page = await openDesktop(browser, { saved: await opened(named) });
    const sound = await page.bring("audio");
    await page.addFrom("audio", sound);
    const saved = await page.save();
    const id = await page.addFrom("audio", sound);
    await page.downloaded(saved);
    await flush(browser);
    page.close();
    const copy = [...browser.spaces.values()].at(-1)!;
    expect(copy.get(`object:${id}`)).toBeDefined();
    expect(copy.get(`asset:${sound.id}`)).toBeDefined();
    expect(copy.get("assets")).not.toContain("savedIn");
  },
);

/** A file of the tour, saved over by hand: a Finish, or the desktop's save over
 *  its file. */
async function savedBy(page: DraftPage): Promise<SavedFile> {
  if (isPhone(page)) return page.finish();
  const desktop = page as DesktopPage;
  const saved = await desktop.save({ inPlace: true });
  await desktop.writtenOver(saved);
  return saved;
}
const isPhone = (page: DraftPage): page is PhonePage => "finish" in page;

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

  // Why: the station's code is measured on the phone alone, in a record that
  // all codes share. One measured after the Finish wrote the first one again.
  it("offers no code that was finished, after another one was measured", async () => {
    const phone = memoryDraftStores();
    const first = await openPhone(phone, { saved: await opened() });
    await first.moveStation("st-a", MOVED);
    const finished = await first.finish();
    await first.moveStation("st-b", { ...MOVED, lat: MOVED.lat + 0.001 });
    first.close();
    expect(first.space().get("codes")).toContain("code-st-a");
    const next = await openPhone(phone, { saved: finished });
    expect(next.offer()).toContain("the code's measured position");
    expect(next.space().get("codes")).toContain("code-st-b");
    expect(next.space().get("codes")).not.toContain("code-st-a");
  });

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

    // Why: a save over the older file writes a tour without the item too, and
    // so its file carries the deletion, which the newer one does not.
    it("keeps a deletion, also when the older file was saved then", async () => {
      const { browser, older, newer, id } = await twoFiles();
      const page = await open(browser, { saved: newer });
      await page.remove(id);
      page.close();
      const between = await open(browser, { saved: older });
      await between.edit("b", "The well");
      await savedBy(between);
      between.close();
      expect((await open(browser, { saved: newer })).offer()).toContain(
        "1 deletion",
      );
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

/** A file whose station `st-a` has a sound in a story. */
async function storyFile(older: SavedFile): Promise<SavedFile> {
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

describe.each(SAVING_KINDS)(
  "%s: over an older file of the tour",
  (_n, kind) => {
    // Why: the older file lacks the sound, so the station did not read there,
    // and the rest of the record is what that file says. A save over it took the
    // record with the new name.
    it("a save leaves a station that the older file could not show", async () => {
      const browser = memoryDraftStores();
      const older = await opened();
      const newer = await storyFile(older);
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

/**
 * Why: the name, the details and every station's changes are one stored
 * record, written whole. An edit made over the older file replaced the newer
 * file's record, and the newer file offered its changes no more: the creator's
 * work was gone from the only place it was in. Each file has a record of its
 * own, so what was changed over the older one waits there.
 */
describe.each(SAVING_KINDS)(
  "%s: the settings changed over an older file of the tour",
  (_n, kind) => {
    /** `change` made over the newer file, `between` over the older one, then
     *  the newer one opened again. */
    async function thenNewer(
      files: { readonly older: SavedFile; readonly newer: SavedFile },
      change: (page: DraftPage) => Promise<void>,
      between: (
        page: DraftPage,
        save: () => Promise<SavedFile>,
      ) => Promise<unknown>,
      browser = memoryDraftStores(),
    ): Promise<DraftPage> {
      const { page } = await kind.open(browser, files.newer);
      await change(page);
      page.close();
      const old = await kind.open(browser, files.older);
      await between(old.page, old.save);
      await flush(browser);
      old.page.close();
      return (await kind.open(browser, files.newer)).page;
    }
    const newName = (page: DraftPage) => page.act(details("Our walk"));
    /** The older file still offers the name given there, and that alone. */
    async function nameWaits(browser: MemoryDraftStores, older: SavedFile) {
      const { page } = await kind.open(browser, older);
      expect(page.offer()).toContain("details (name)");
      expect(page.offer()).not.toContain("station");
      page.close();
    }
    const title = (page: DraftPage, id: string) =>
      page.written()?.stations.find((s) => s.id === id)?.title;

    /** A newer file with a sound in a story of `st-a`. */
    async function withSound() {
      const older = await opened();
      return { older, newer: await storyFile(older) };
    }
    /** A newer file with a photo and a station more. */
    async function withMore() {
      const older = await opened();
      const made = await openDesktop(memoryDraftStores(), { saved: older });
      await made.place(2);
      await made.placePhoto("ph");
      const newer = await made.save();
      const known = new Set(older.tour.stations.map((s) => s.id));
      const station = newer.tour.stations.find((s) => !known.has(s.id))!.id;
      const photo = newer.tour.assets.find((a) => a.id !== CAST.id)!.id;
      return { older, newer, station, photo };
    }

    it("keeps the change of a station whose sound the older file lacks", async () => {
      const browser = memoryDraftStores();
      const files = await withSound();
      const next = await thenNewer(
        files,
        (page) => page.act(renamed("st-a", "The gate")),
        newName,
        browser,
      );
      expect(next.offer()).toContain("the details of a station");
      await next.restore();
      expect(title(next, "st-a")).toBe("The gate");
      next.close();
      await nameWaits(browser, files.older);
    });

    it("keeps a cover whose photo the older file lacks", async () => {
      const browser = memoryDraftStores();
      const files = await withMore();
      const next = await thenNewer(
        files,
        (page) => page.act(details(undefined, files.photo)),
        newName,
        browser,
      );
      expect(next.offer()).toContain("details (cover)");
      await next.restore();
      expect(next.written()?.cover).toBe(files.photo);
      next.close();
      await nameWaits(browser, files.older);
    });

    it("keeps the deletion of a station the older file lacks", async () => {
      const browser = memoryDraftStores();
      const files = await withMore();
      const next = await thenNewer(
        files,
        (page) =>
          page.act(act.stationDeleted({ stationId: files.station, what: "" })),
        newName,
        browser,
      );
      expect(next.offer()).toContain("a station deleted");
      await next.restore();
      expect(next.written()?.stations.map((s) => s.id)).not.toContain(
        files.station,
      );
      next.close();
      await nameWaits(browser, files.older);
    });

    it("keeps the new position and name of a station the older file lacks", async () => {
      const files = await withMore();
      const next = await thenNewer(
        files,
        async (page) => {
          await page.moveStation(files.station, MOVED);
          await page.act(renamed(files.station, "The hill"));
        },
        async (page) => {
          if (page.offer() !== "") await page.restore();
          await newName(page);
        },
      );
      expect(next.offer()).toContain("the position of a station");
      expect(next.offer()).toContain("the details of a station");
      await next.restore();
      expect(title(next, files.station)).toBe("The hill");
    });

    // Why: the two stations both files have stand as they did, so the older file
    // shows no new order.
    it("keeps the new place of a station the older file lacks", async () => {
      const files = await withMore();
      const next = await thenNewer(
        files,
        (page) => {
          const ids = files.newer.tour.stations.map((s) => s.id);
          const order = [...new Set([files.station, ...ids])];
          return page.act(act.stationsReordered({ order, what: "" }));
        },
        newName,
      );
      expect(next.offer()).toContain("the order of the stations");
    });

    // Why: the save's own file has the station as little as the one it was made
    // from. An open of it would remove a record that is marked as saved there.
    it("keeps the deletion also when the file saved over the older one was opened", async () => {
      const files = await withMore();
      const browser = memoryDraftStores();
      const { page } = await kind.open(browser, files.newer);
      await page.act(
        act.stationDeleted({ stationId: files.station, what: "" }),
      );
      page.close();
      const old = await kind.open(browser, files.older);
      await newName(old.page);
      const saved = await old.save();
      old.page.close();
      const again = await kind.open(browser, saved);
      expect(again.page.offer()).toBe("");
      again.page.close();
      const { page: next } = await kind.open(browser, files.newer);
      expect(next.offer()).toContain("a station deleted");
    });

    // Why: work that was offered and answered is the creator's to undo. Kept
    // for another file, it would come back at every open.
    it.each([
      ["restored and taken out again", true],
      ["deleted with the offer", false],
    ])("brings nothing back that was %s", async (_what, restored) => {
      const files = await withMore();
      const browser = memoryDraftStores();
      const { page } = await kind.open(browser, files.older);
      await page.act(
        act.stationAdded({ at: MOVED, stationId: "st-new", what: "" }),
      );
      await page.act(renamed("st-new", "The hill"));
      await page.act(renamed("st-b", "The gate"));
      page.close();
      const { page: again } = await kind.open(browser, files.older);
      if (restored) {
        await again.restore();
        await again.act(act.stationDeleted({ stationId: "st-new", what: "" }));
        const title = files.older.tour.stations.find((s) => s.id === "st-b")!;
        await again.act(renamed("st-b", title.title ?? ""));
      } else await again.discard();
      await newName(again);
      again.close();
      const { page: last } = await kind.open(browser, files.older);
      expect(last.offer()).toContain("details (name)");
      expect(last.offer()).not.toContain("station");
    });

    // Why: a station's change says nothing about the name, and what an open
    // did not say is taken from the stored record: here one that was deleted.
    it("brings no name back that was deleted with the offer", async () => {
      const browser = memoryDraftStores();
      const older = await opened();
      const { page } = await kind.open(browser, older);
      await newName(page);
      page.close();
      const { page: again } = await kind.open(browser, older);
      await again.discard();
      await again.act(renamed("st-b", "The gate"));
      again.close();
      const { page: last } = await kind.open(browser, older);
      expect(last.offer()).toContain("the details of a station");
      expect(last.offer()).not.toContain("(name)");
    });

    // Why: the older file's save has no such station either, which is no
    // answer to its deletion.
    it.each([
      ["an item", (page: DraftPage) => page.edit("b", "The well")],
      ["the name", newName],
    ])(
      "offers that deletion also when %s was changed and saved there",
      async (_what, change) => {
        const files = await withMore();
        const next = await thenNewer(
          files,
          (page) =>
            page.act(
              act.stationDeleted({ stationId: files.station, what: "" }),
            ),
          async (page, save) => {
            await change(page);
            await save();
          },
        );
        expect(next.offer()).toContain("a station deleted");
      },
    );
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

describe("dropSaved", () => {
  const saves = ["s1", "s2"];

  /** A draft whose deletion of `a` and change of `b` the save "s2" has. */
  async function marked() {
    const store = memoryDraftStore();
    await writeDraftDeletion(store, "a");
    await writeDraftObject(store, { ...pin("b"), station: "st-b" });
    for (const id of ["a", "b"]) await markDraftEntry(store, id, saves);
    return store;
  }

  it("takes what a named save has, and leaves it for a file that names none of them", async () => {
    const store = await marked();
    await dropSaved(store, ["s1", "s3"]);
    await dropSaved(store, undefined);
    expect([...store.files.keys()]).toEqual(["deleted:a", "object:b"]);
    await dropSaved(store, ["s2"]);
    expect(store.files.size).toBe(0);
  });

  // Why: the mark is the record's own field. A write that kept it would hand
  // the new version to the old save, and the next open would throw it away.
  it("leaves an item that was changed after its save", async () => {
    const store = await marked();
    await writeDraftObject(store, { ...pin("b", "new"), station: "st-b" });
    await dropSaved(store, saves);
    expect([...store.files.keys()]).toEqual(["object:b"]);
  });

  // Why: a save of an older branch may have the same text. The mark then names
  // a save this file came after, and must not move to one it did not.
  it("keeps the mark of a save that led to this one", async () => {
    const store = await marked();
    await markDraftEntry(store, "b", [...saves, "s3"]);
    await dropSaved(store, ["s2"]);
    expect([...store.files.keys()]).not.toContain("object:b");
  });

  // Why: a record the disk fails to read may hold work; the draft's own read
  // says so, and an open that removed it first would have nothing to say.
  it("leaves a record that cannot be read, and takes the others", async () => {
    const browser = memoryDraftStores();
    const store = await browser.open("k");
    for (const [key, data] of (await marked()).files) {
      await store.put(key, data);
    }
    browser.failReadsOf = /^object:b$/;
    await dropSaved(store, saves);
    expect([...browser.spaces.get("k")!.keys()]).toEqual(["object:b"]);
  });
});

describe("the phone", () => {
  // Why: a file that never arrived says nothing about what another device
  // changed. The button's save hands the same file over after all.
  it.each([
    ["marks nothing when the save was dismissed", false, /1 change/],
    ["marks all of it with the button's save", true, /^$/],
  ])("%s", async (_what, again, offers) => {
    const browser = memoryDraftStores();
    const page = await openPhone(browser, { saved: await opened() });
    await page.edit("a", "The well");
    const finished = await page.finish(() => false);
    if (again) await page.saveAgain();
    page.close();
    const computer = await openDesktop(memoryDraftStores(), {
      saved: finished,
    });
    await computer.edit("a", "The old well");
    const next = await openPhone(browser, { saved: await computer.save() });
    expect(next.offer()).toMatch(offers);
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
    page.close();
    const next = await openPhone(browser, { saved });
    expect(records(browser)).toEqual(["visit:page-1"]);
    expect(next.offer()).toContain("1 AR visit");
    expect(next.offer()).not.toContain("change");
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
    page.close();
    // The tab was closed before the draft was marked.
    for (const [key, data] of left) page.space().set(key, data);
    const next = await openPhone(browser, { saved });
    expect(next.said()).not.toContain(DRAFT_PART_UNREAD);
    expect(next.offer()).toBe("");
  });
});

describe("the settings record of the opened file", () => {
  /** A stored record made over the file whose newest save is `base`. */
  const record = (title: string, base?: string, savedIn?: string) =>
    JSON.stringify({ needsNoGps: false, details: { title }, base, savedIn });
  /** A browser's draft with a record over each file of `names`, as opens leave
   *  them: the last one in front. */
  async function draftWith(names: readonly (string | undefined)[]) {
    const browser = memoryDraftStores();
    const store = await browser.open("k");
    await writeDraftMeta(store, { tourUrl: "k", sizeM: 0.2 });
    for (const base of names) {
      await dropSaved(store, base === undefined ? [] : [base]);
      await store.put(SETTINGS_KEY, record(`over ${base ?? "none"}`, base));
    }
    return { browser, store, files: browser.spaces.get("k")! };
  }
  /** The title offered to a file of `saves`; undefined for none. */
  async function offered(store: DraftFileStore, saves: readonly string[]) {
    expect(await dropSaved(store, saves)).toBeDefined();
    return parseSettingsRecord(await readSettingsText(store))?.details?.title;
  }

  // Why: the file itself or one that came after it can show the change. An
  // older one, or one of another branch, may lack what it is about.
  it("is the newest one made over it or over a file it came from", async () => {
    const { store } = await draftWith(["s2", "s1", "x2"]);
    expect(await offered(store, ["s1", "s2", "s3"])).toBe("over s2");
    expect(await offered(store, ["s1"])).toBe("over s1");
    expect(await offered(store, ["s1", "x2"])).toBe("over x2");
    expect(await offered(store, ["s0"])).toBeUndefined();
    expect(await offered(store, ["s1", "s2"])).toBe("over s2");
  });

  // Why: files from before the save ids, and the records of an older version of
  // the app, name none. Kept for such files alone, that work would be lost with
  // the first save.
  it("is one without a base where no newer one belongs to the file", async () => {
    const { store } = await draftWith(["s2", undefined]);
    expect(await offered(store, [])).toBe("over none");
    expect(await offered(store, ["s1"])).toBe("over none");
    expect(await offered(store, ["s1", "s2"])).toBe("over s2");
  });

  // Why: a save marks the record it has, also one that was set aside since. It
  // came back over the later work of another device.
  it("is not one that a named save has", async () => {
    const { store } = await draftWith(["s2"]);
    await store.put(SETTINGS_KEY, record("saved", "s2", "s3"));
    expect(await offered(store, ["s1"])).toBeUndefined();
    expect(await offered(store, ["s1", "s2", "s3"])).toBeUndefined();
    expect(await store.keys()).toEqual(["meta"]);
  });

  // Why: "Delete it" was about the record of one file. The rejection stands in
  // the meta until the record is gone, and would hide the other file's.
  it("is offered though another file's was deleted", async () => {
    const { store } = await draftWith(["s2", "s1"]);
    await writeDraftMeta(store, {
      tourUrl: "k",
      sizeM: 0.2,
      rejected: [SETTINGS_REJECTED, "a"],
    });
    expect(await offered(store, ["s1", "s2"])).toBe("over s2");
    expect(await metaRejectedIds(store)).toEqual(["a"]);
    expect(await offered(store, ["s1"])).toBeUndefined();
  });

  // Why: the records change places at an open, and a tab dies at any moment.
  it("is there after a crash at any step, and so is every other", async () => {
    let steps = 0;
    for (; ; steps += 1) {
      const { browser, store } = await draftWith(["s2", "s1"]);
      browser.crashAfter = steps;
      await dropSaved(store, ["s1", "s2"]);
      const whole = browser.crashAfter !== 0;
      browser.crashAfter = null;
      expect(await offered(store, ["s1", "s2"]), `${steps}`).toBe("over s2");
      expect(await offered(store, ["s1"]), `${steps}`).toBe("over s1");
      expect(await offered(store, ["s1", "s2"]), `${steps}`).toBe("over s2");
      if (whole) break;
    }
    expect(steps).toBeGreaterThan(3);
  });

  // Why: with a full disk the record in front may be another file's. A page that
  // took it for its own would write over it.
  it("is not named while a record could not be moved", async () => {
    const { browser, store, files } = await draftWith(["s2", "s1"]);
    const before = new Map(files);
    browser.failPutsOf = /^settings/;
    expect(await dropSaved(store, ["s1", "s2"])).toBeUndefined();
    expect(new Map(files)).toEqual(before);
  });

  // Why: the save has the file, but another device may take it out of the tour,
  // and the record is then the only thing that names it.
  it("keeps a saved file that it names", async () => {
    const { store } = await draftWith(["s2", "s1"]);
    for (const id of ["named", "other"]) {
      await store.put(`file:${id}`, JSON.stringify({ savedIn: "s1" }));
    }
    const text = JSON.stringify({
      ...(JSON.parse(record("cover", "s1")) as object),
      details: { cover: "named" },
    });
    await store.put(SETTINGS_KEY, text);
    await dropSaved(store, ["s1", "s2"]);
    expect(await store.keys()).toContain("file:named");
    expect(await store.keys()).not.toContain("file:other");
  });
});
