/**
 * The draft's settings where a tour has several files, on both pages and every
 * way they save.
 *
 * Why this suite matters: a creator works with several files of one tour on two
 * devices. A change made over one file has to wait for that file, or one that
 * came after it, or it is lost. But it must hold nothing else back: saved work
 * that is offered over what the other device did since takes that away with a
 * Restore. And nothing may be offered for ever.
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import {
  CAST,
  type DraftPage,
  flush,
  itemFromFile,
  MOVED,
  openDesktop,
  openedTour,
  STATUE,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { SAVING_KINDS } from "./test-support/saving-pages.js";
import { SETTINGS_KEY } from "./tour-document-draft.js";
import {
  documentObjects,
  tourDocumentActions as act,
} from "./tour-document.js";

/** A file of the tour, `more` in it. */
async function opened(more: Partial<TourManifest> = {}): Promise<SavedFile> {
  const tour = { ...openedTour(), tourId: "tour-1", ...more };
  return { file: await tourFile(tour), tour };
}
const named = (title: string) =>
  act.detailsChanged({ details: { title }, what: "" });
const covered = (cover?: string) =>
  act.detailsChanged({
    details: { title: "Our walk", ...(cover === undefined ? {} : { cover }) },
    what: "",
  });
const renamed = (stationId: string, title: string) =>
  act.stationEdited({ stationId, edit: { title }, what: "" });
const deletion = (stationId: string) =>
  act.stationDeleted({ stationId, what: "" });
const further = { ...MOVED, lat: MOVED.lat + 0.001 };
const latOf = (page: DraftPage, id: string) =>
  page.written()?.stations.find((s) => s.id === id)?.geo.lat;
const stationIds = (page: DraftPage) =>
  page.written()?.stations.map((s) => s.id);
/** The settings record of the open file. */
const settingsOn = (page: DraftPage): string => {
  const text = page.space().get(SETTINGS_KEY);
  return typeof text === "string" ? text : "";
};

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
const restoreIf = async (page: DraftPage) => {
  if (page.offer() !== "") await page.restore();
};

/** A tour's file, and a newer one with a station and a photo more. */
async function withMore(more: Partial<TourManifest> = {}) {
  const older = await opened({ saves: ["s0"], ...more });
  const newer = await elsewhere(older, async (page) => {
    await page.place(2);
    await page.placePhoto("ph");
  });
  const known = new Set(older.tour.stations.map((s) => s.id));
  return {
    older,
    newer,
    station: newer.tour.stations.find((s) => !known.has(s.id))!.id,
    photo: newer.tour.assets.find((a) => a.id !== CAST.id)!.id,
  };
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

/** The item `id` moved into a new story of its station. */
async function intoStory(page: DraftPage, stationId: string, id: string) {
  await page.act(
    act.storyAdded({ stationId, id: "tale", title: "T", what: "" }),
  );
  const to = { place: "story", story: "tale", index: 0 } as const;
  await page.act(act.childMoved({ id, to, what: "" }));
}

describe.each(SAVING_KINDS)("%s: a record per file", (_n, kind) => {
  // Why: both copies changed the same station, and one record for the whole
  // tour held only the later word. The newer copy's was gone.
  it("offers each file the change made over it, the older one's after the save", async () => {
    const browser = memoryDraftStores();
    const { older, newer } = await withMore();
    for (const [file, title] of [
      [newer, "The gate"],
      [older, "The hill"],
    ] as const) {
      const { page } = await kind.open(browser, file);
      await page.act(renamed("st-a", title));
      await flush(browser);
      page.close();
    }
    const titleOf = (page: DraftPage) =>
      page.written()?.stations.find((s) => s.id === "st-a")?.title;
    const { page, save } = await kind.open(browser, newer);
    await page.restore();
    expect(titleOf(page)).toBe("The gate");
    const saved = await save();
    await flush(browser);
    page.close();
    // Nobody has answered the other one yet.
    const { page: next } = await kind.open(browser, saved);
    expect(next.offer()).toContain("the details of a station");
    await next.discard();
    await flush(browser);
    next.close();
    const { page: last } = await kind.open(browser, saved);
    expect(last.offer()).toBe("");
  });
});

describe("the desktop editor: the files that a waiting record names", () => {
  // Why: "Delete it" over the older file takes the draft's files. The newer
  // file's cover would then have no picture anywhere.
  it("stay when the older file's offer is deleted", async () => {
    const browser = memoryDraftStores();
    const older = await opened({ saves: ["s0"] });
    const newer = await elsewhere(older, (page) => page.place(2));
    const page = await openDesktop(browser, { saved: newer });
    await page.placePhoto("ph");
    const picture = page.written()!.assets.find((a) => a.id !== CAST.id)!;
    await page.act(covered(picture.id));
    await flush(browser);
    page.close();
    const old = await openDesktop(browser, { saved: older });
    expect(old.offer()).not.toContain("cover");
    await old.discard();
    await flush(browser);
    old.close();
    const last = await openDesktop(browser, { saved: newer });
    await last.restore();
    expect(last.written()?.cover).toBe(picture.id);
  });

  // Why: the older file has the model itself. Its smaller copy, kept for the
  // newer file's story, would be offered again after every "Delete it".
  it("are deleted where the older file has them itself", async () => {
    const browser = memoryDraftStores();
    const first = await opened({
      saves: ["s0"],
      assets: [...openedTour().assets, STATUE],
    });
    let id = "";
    const older = await elsewhere(first, async (page) => {
      id = await page.addFrom("model", STATUE);
    });
    const station = older.tour.stations.find((s) =>
      s.children.some((c) => c.id === id),
    )!.id;
    const newer = await elsewhere(older, (page) =>
      intoStory(page, station, id),
    );
    const page = await openDesktop(browser, { saved: newer });
    await page.act(renamed(station, "The gate"));
    expect(settingsOn(page)).toContain(STATUE.id);
    page.close();
    const old = await openDesktop(browser, { saved: older });
    await old.shrinkStatue();
    await flush(browser);
    old.close();
    const again = await openDesktop(browser, { saved: older });
    expect(again.offer()).not.toBe("");
    await again.discard();
    await flush(browser);
    again.close();
    const last = await openDesktop(browser, { saved: older });
    expect(last.offer()).toBe("");
  });
});

describe.each(SAVING_KINDS)("%s: a save beside what waits", (_n, kind) => {
  /** `change` made over `file` and left unsaved. */
  async function left(
    browser: MemoryDraftStores,
    file: SavedFile,
    change: (page: DraftPage) => Promise<unknown>,
  ) {
    const { page } = await kind.open(browser, file);
    await change(page);
    await flush(browser);
    page.close();
  }
  /** `file` opened, its draft restored, named "Our walk" and saved. */
  async function namedAndSaved(browser: MemoryDraftStores, file: SavedFile) {
    const { page, save } = await kind.open(browser, file);
    await restoreIf(page);
    await page.act(named("Our walk"));
    const saved = await save();
    await flush(browser);
    page.close();
    return saved;
  }
  const renamedElsewhere = (file: SavedFile) =>
    elsewhere(file, (page) => page.act(named("Our long walk")));

  // Why: the other station's position was all that waited, and the saved one
  // came back over the place the other device gave it.
  it("does not offer a saved position over the other device's later one", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    await left(browser, first, (page) => page.moveStation("st-a", MOVED));
    const second = await elsewhere(first, (page) => page.act(deletion("st-b")));
    const third = await namedAndSaved(browser, second);
    const fourth = await elsewhere(third, (page) =>
      page.moveStation("st-a", further),
    );
    const { page } = await kind.open(browser, fourth);
    await restoreIf(page);
    expect(latOf(page, "st-a")).toBeCloseTo(further.lat, 6);
  });

  // Why: a deletion made on both devices is done, and it held back the name.
  it("offers no saved name when both devices deleted a station", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    await left(browser, first, (page) => page.act(deletion("st-b")));
    const second = await elsewhere(first, (page) => page.act(deletion("st-b")));
    const third = await namedAndSaved(browser, second);
    const { page } = await kind.open(browser, await renamedElsewhere(third));
    expect(page.offer()).toBe("");
  });

  // Why: nothing of an item taken out again may count as work that waits.
  it("offers no saved name after a pin was placed and deleted", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    await left(browser, first, async (page) => {
      await page.remove(await page.place(2));
    });
    const third = await namedAndSaved(browser, first);
    const { page } = await kind.open(browser, await renamedElsewhere(third));
    expect(page.offer()).toBe("");
  });

  // Why: the position of a station that only the draft knew outlived it.
  it("offers no saved name after a restored station was deleted", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    await left(browser, first, async (page) => {
      await page.act(
        act.stationAdded({ at: MOVED, stationId: "st-new", what: "" }),
      );
      await page.moveStation("st-new", further);
    });
    const { page: again } = await kind.open(browser, first);
    await again.restore();
    await again.act(deletion("st-new"));
    expect(settingsOn(again)).not.toContain("st-new");
    again.close();
    const third = await namedAndSaved(browser, first);
    const { page } = await kind.open(browser, await renamedElsewhere(third));
    expect(page.offer()).toBe("");
  });

  // Why: the two halves have two ends. The name went with its save, the
  // deletion is still nowhere but here.
  it("offers no name saved over the older file, and still the deletion that waits", async () => {
    const { newer, older, station } = await withMore();
    const browser = memoryDraftStores();
    await left(browser, newer, (page) => page.act(deletion(station)));
    const saved = await namedAndSaved(browser, older);
    const last = await kind.open(browser, await renamedElsewhere(saved));
    expect(last.page.offer()).toBe("");
    last.page.close();
    const { page } = await kind.open(browser, newer);
    expect(page.offer()).toContain("a station deleted");
    expect(page.offer()).not.toContain("(name)");
  });

  // Why: a step back is the creator's word too.
  it("keeps no name that was restored and undone", async () => {
    const browser = memoryDraftStores();
    const first = await opened();
    await left(browser, first, (page) => page.act(named("Our walk")));
    const { page: again } = await kind.open(browser, first);
    await again.restore();
    // The phone has no undo for it.
    if (!(await again.undo())) return;
    await again.act(renamed("st-b", "The gate"));
    again.close();
    const { page } = await kind.open(browser, first);
    expect(page.offer()).toContain("the details of a station");
    expect(page.offer()).not.toContain("(name)");
  });

  // Why: "Delete it" is the answer to what was named, not to the rest.
  it("leaves what the deleted offer did not name", async () => {
    const { older, newer, station } = await withMore();
    const browser = memoryDraftStores();
    await left(browser, newer, async (page) => {
      await page.act(deletion(station));
      await page.act(named("Our walk"));
      await page.edit("a", "The well");
    });
    const { page: old } = await kind.open(browser, older);
    expect(old.offer()).not.toContain("deleted");
    await old.discard();
    await flush(browser);
    await old.act(renamed("st-b", "The gate"));
    await flush(browser);
    old.close();
    const { page: again } = await kind.open(browser, older);
    expect(again.offer()).toContain("the details of a station");
    expect(again.offer()).not.toContain("(name)");
    again.close();
    const { page } = await kind.open(browser, newer);
    // The name was changed over this file too, and no offer has named it yet.
    expect(page.offer()).toContain("a station deleted");
    expect(page.offer()).toContain("(name)");
  });

  // Why: a story of the newer file is not in the station the draft holds, and
  // the creator has to hear that before the answer.
  it("names the story that Restore removes", async () => {
    const { older, newer } = await withStory();
    const browser = memoryDraftStores();
    await left(browser, older, (page) => page.act(renamed("st-a", "The hill")));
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

  /** One change of `station`, which another device then deletes. */
  const CHANGES = [
    ["position", (page: DraftPage, id: string) => page.moveStation(id, MOVED)],
    ["name", (page: DraftPage, id: string) => page.act(renamed(id, "Hill"))],
    ["deletion", (page: DraftPage, id: string) => page.act(deletion(id))],
  ] as const;

  // Why: that file came after the one the change was made over, so the station
  // is gone for good. Kept, its change would wait for ever, and come back over
  // the other device's work once that one takes its deletion back.
  it.each(CHANGES)(
    "ends the %s of a station that another device deleted",
    async (what, change) => {
      const browser = memoryDraftStores();
      // Without an item: that one would be offered on its own.
      const first = await elsewhere(await opened(), async (page) => {
        await page.act(renamed("st-b", "The mill"));
        await page.remove("b");
      });
      await left(browser, first, (page) => change(page, "st-b"));
      const other = await openDesktop(memoryDraftStores(), { saved: first });
      await other.act(deletion("st-b"));
      const without = await other.save();
      const { page } = await kind.open(browser, without);
      // A station with a new name is the creator's work, so it is offered, and
      // ends with the answer.
      expect(page.offer().includes("a station added")).toBe(what === "name");
      if (what === "name") {
        await page.discard();
        await flush(browser);
      }
      // The phone offers the code it measured, and no more.
      expect(page.offer()).not.toContain("station");
      await restoreIf(page);
      expect(stationIds(page)).not.toContain("st-b");
      await page.act(renamed("st-a", "The gate"));
      await flush(browser);
      expect(settingsOn(page)).not.toContain("st-b");
      page.close();
      await other.undo();
      const back = await other.save();
      const { page: last } = await kind.open(browser, back);
      expect(stationIds(last)).toContain("st-b");
      expect(last.offer()).toContain("the details of a station");
      expect(last.offer()).not.toMatch(/deleted|positions? of|added/);
    },
  );

  // Why: the same for a change that waited over an older file meanwhile. A new
  // name does not wait there: that file is offered the station itself.
  it.each(CHANGES.filter(([what]) => what !== "name"))(
    "ends the %s of a station that waited when a later file lacks it",
    async (_what, change) => {
      const { older, newer, station } = await withMore();
      const browser = memoryDraftStores();
      await left(browser, newer, (page) => change(page, station));
      const { page: old } = await kind.open(browser, older);
      await restoreIf(old);
      await old.act(renamed("st-a", "The gate"));
      await flush(browser);
      old.close();
      const later = await elsewhere(newer, (page) =>
        page.act(deletion(station)),
      );
      const { page } = await kind.open(browser, later);
      await restoreIf(page);
      expect(stationIds(page)).not.toContain(station);
      await page.act(named("Our walk"));
      await flush(browser);
      expect(settingsOn(page)).toContain("Our walk");
      expect(settingsOn(page)).not.toContain(station);
    },
  );

  // Why: the older file lacks one of the stations, so its creator would see
  // only a part of the new order, and an answer there would end all of it.
  it("keeps a new order for the file it was made over", async () => {
    const { older, newer, station } = await withMore();
    const browser = memoryDraftStores();
    await left(browser, newer, (page) => {
      const order = [station, "st-b", "st-a"];
      return page.act(act.stationsReordered({ order, what: "" }));
    });
    const { page: old } = await kind.open(browser, older);
    expect(old.offer()).not.toContain("order");
    old.close();
    const { page } = await kind.open(browser, newer);
    expect(page.offer()).toContain("the order of the stations");
    await page.restore();
    expect(stationIds(page)).toEqual([station, "st-b", "st-a"]);
  });

  // Why: a cover chosen over the older file is no word about the newer one's,
  // whose photo the older file does not even have.
  it.each([
    ["the first one again", CAST.id],
    ["none", undefined],
  ])(
    "keeps the newer file's cover when another, then %s was chosen over the older one",
    async (_w, to) => {
      const { older, newer, photo } = await withMore(
        to === undefined ? {} : { cover: to },
      );
      const browser = memoryDraftStores();
      await left(browser, newer, (page) => page.act(covered(photo)));
      const { page: old } = await kind.open(browser, older);
      await restoreIf(old);
      await old.placePhoto("ph2");
      const other = old.written()!.assets.find((a) => a.id !== CAST.id)!.id;
      await old.act(covered(other));
      await old.act(covered(to));
      await flush(browser);
      expect(settingsOn(old)).not.toContain(photo);
      old.close();
      const { page } = await kind.open(browser, newer);
      await page.restore();
      expect(page.written()?.cover).toBe(photo);
    },
  );
});
