/**
 * An older file of the tour opened between a change and the file it was made
 * over, in one browser.
 *
 * Why this suite matters: every file of a tour opens the same draft, and the
 * draft drops what the opened file already has or what was replaced elsewhere.
 * An older file looks just like that: it lacks the items, stations and files
 * that came later, and holds the texts from before. Opening it once deleted
 * changes that were saved nowhere else. Each row makes one change over the
 * newer file, opens the older one, does what a creator may do there, and opens
 * the newer one again: the change is offered and comes back whole.
 */
import {
  parseTourManifest,
  serializeTourManifest,
  type TourAsset,
  type TourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import {
  isTourFolder,
  tourStories,
} from "gps-plus-slam-app-framework/ar/tour-story";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  CAST,
  type DesktopPage,
  type DraftPage,
  flush,
  itemFromFile,
  MOVED,
  type OpenPage,
  openPhone,
  PAGES,
  type PhonePage,
  pin,
  type SavedFile,
  STATUE,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";
import { META_KEY } from "./draft-persistence.js";
import { leftOutLine } from "./left-out.js";
import { openTourFile } from "./tour-session.js";
import { storyOf } from "./test-support/station-content.js";
import { captionOf, tourOf } from "./test-support/tour-of.js";
import { tourDocumentActions as act } from "./tour-document.js";

const POSE = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;

const LATER: TourAsset = {
  id: "later",
  path: "content/later.png",
  kind: "image",
  width: 4,
  height: 3,
};

/** The file of the sound `z`, which only the newer file holds. */
const SONG: TourAsset = {
  id: "song",
  path: "content/song.mp3",
  kind: "audio",
};

const asRead = (tour: TourManifest): TourManifest =>
  parseTourManifest(JSON.parse(serializeTourManifest(tour)));

async function saved(tour: TourManifest): Promise<SavedFile> {
  return { file: await tourFile(tour), tour };
}

const told = (id: string, image: string) => ({
  id,
  kind: "picture" as const,
  view: "card" as const,
  image,
  widthM: 1,
  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
});

/** The tour with the pins a, b and c. */
function olderTour(): TourManifest {
  const base = tourOf([
    pin("a"),
    pin("b", "pin b", 48.5202),
    pin("c", "c", 48.53),
  ]);
  return asRead({
    ...base,
    tourId: "tour-1",
    assets: [CAST],
    stations: base.stations.map((s) =>
      s.id === "st-a"
        ? {
            ...s,
            children: [
              storyOf("tale", [told("t1", CAST.id) as never]),
              ...s.children,
            ],
          }
        : s,
    ),
  });
}

/** The same tour after more work: pin a has another text, its story shows one
 *  picture more, and the station `st-x` came, with a pin and a folder. */
function newerTour(): TourManifest {
  const older = olderTour();
  const added = tourOf([pin("x", "pin x", 48.56)]).stations[0]!;
  return asRead({
    ...older,
    assets: [CAST, LATER, SONG, STATUE],
    stations: [
      ...older.stations.map((s) => {
        if (s.id !== "st-a") return s;
        return {
          ...s,
          children: [
            storyOf("tale", [
              told("t1", CAST.id) as never,
              told("t2", LATER.id) as never,
            ]),
            ...s.children
              .filter((c) => c.id === "a")
              .map((c) => ({ ...c, caption: "The gate" }) as typeof c),
          ],
        };
      }),
      {
        ...added,
        title: "The spring",
        children: [
          ...added.children,
          {
            id: "z",
            kind: "audio",
            view: "spot",
            audio: SONG.id,
            radiusM: 9,
            createdAtIso: "2026-11-21T00:00:00.000Z",
            pose: { position: [2, 0, 0], rotation: [0, 0, 0, 1] },
          } as never,
          {
            id: "s",
            kind: "model",
            view: "placed",
            asset: STATUE.id,
            sizeM: 2,
            createdAtIso: "2026-11-21T00:00:00.000Z",
            pose: { position: [3, 0, 0], rotation: [0, 0, 0, 1] },
          } as never,
          {
            id: "box",
            kind: "folder",
            title: "Benches",
            pose: { ...POSE },
            children: [
              {
                id: "y",
                kind: "shortText",
                view: "pin",
                caption: "pin y",
                createdAtIso: "2026-11-21T00:00:00.000Z",
                pose: { position: [1, 0, 0], rotation: [0, 0, 0, 1] },
              },
            ],
          } as never,
        ],
      },
    ],
  });
}

const textOf = (tour: TourManifest, id: string): string | undefined => {
  const found = tourObjects(tour).find((o) => o.id === id);
  return found === undefined ? undefined : captionOf(found);
};
const stationOf = (tour: TourManifest, id: string) =>
  tour.stations.find((s) => s.id === id);

/** A change over the newer file, and what shows that it is there. */
interface Change {
  readonly what: string;
  readonly make: (page: DraftPage) => Promise<void>;
  readonly read: (tour: TourManifest) => unknown;
}

const CHANGES: readonly Change[] = [
  {
    what: "the text of an item the older file lacks",
    make: (page) => page.edit("x", "The well"),
    read: (tour) => textOf(tour, "x"),
  },
  {
    what: "the text of an item the older file has in an older version",
    make: (page) => page.edit("a", "The old gate"),
    read: (tour) => textOf(tour, "a"),
  },
  {
    what: "a text taken back to the one of the older file",
    make: (page) => page.edit("a", "pin a"),
    read: (tour) => textOf(tour, "a"),
  },
  {
    what: "the deletion of an item the older file lacks",
    make: (page) => page.remove("x"),
    read: (tour) => tourObjects(tour).some((o) => o.id === "x"),
  },
  {
    what: "the place of a station the older file lacks",
    make: (page) => page.moveStation("st-x", MOVED),
    read: (tour) => stationOf(tour, "st-x")?.geo,
  },
  {
    what: "the title of a station the older file lacks",
    make: (page) =>
      page.act(
        act.stationEdited({
          stationId: "st-x",
          edit: { title: "The source" },
          what: "",
        }),
      ),
    read: (tour) => stationOf(tour, "st-x")?.title,
  },
  {
    what: "the deletion of a station the older file lacks",
    make: (page) =>
      page.act(act.stationDeleted({ stationId: "st-x", what: "" })),
    read: (tour) => tour.stations.map((s) => s.id),
  },
  {
    what: "the order of stations of which the older file lacks one",
    make: (page) =>
      page.act(
        act.stationsReordered({
          order: ["st-x", "st-a", "st-b", "st-c"],
          what: "",
        }),
      ),
    read: (tour) => tour.stations.map((s) => s.id),
  },
  {
    what: "the title of a station whose story shows a picture the older file lacks",
    make: (page) =>
      page.act(
        act.stationEdited({
          stationId: "st-a",
          edit: { title: "The tower" },
          what: "",
        }),
      ),
    read: (tour) => [
      stationOf(tour, "st-a")?.title,
      tourStories(stationOf(tour, "st-a")!).map((s) =>
        s.children.map((c) => c.id),
      ),
    ],
  },
  {
    what: "a step of a story taken out, which the older file never had",
    make: (page) => page.act(act.storyChildDeleted({ child: "t2", what: "" })),
    read: (tour) =>
      tourStories(stationOf(tour, "st-a")!).map((s) =>
        s.children.map((c) => c.id),
      ),
  },
  {
    what: "the title of a folder the older file lacks",
    make: (page) =>
      page.act(
        act.folderRenamed({
          stationId: "st-x",
          folderId: "box",
          title: "Seats",
          what: "",
        }),
      ),
    read: (tour) =>
      stationOf(tour, "st-x")?.children.flatMap((c) =>
        isTourFolder(c) ? [c.title] : [],
      ),
  },
  {
    what: "the text of an item in a folder the older file lacks",
    make: (page) => page.edit("y", "The bench"),
    read: (tour) => textOf(tour, "y"),
  },
  {
    what: "a cover the older file has no picture of",
    make: (page) =>
      page.act(act.detailsChanged({ details: { cover: LATER.id }, what: "" })),
    read: (tour) => tour.cover,
  },
];

/** What a creator does over the older file before the newer one is opened. */
interface Meanwhile {
  readonly what: string;
  /** Another change made beside the row's own, which the older file offers. */
  readonly beside?: true;
  readonly act: (page: DraftPage) => Promise<void>;
}

const saveOf = async (page: DraftPage): Promise<SavedFile> => {
  const pages = page as Partial<PhonePage> & Partial<DesktopPage>;
  if (pages.finish !== undefined) return pages.finish();
  const file = await pages.save!();
  await pages.downloaded!(file);
  return file;
};

const MEANWHILE: readonly Meanwhile[] = [
  { what: "nothing", act: () => Promise.resolve() },
  {
    what: "an item and a station changed and saved",
    act: async (page) => {
      if (page.offer() !== "") await page.restore();
      await page.edit("c", "The chapel");
      await page.act(
        act.stationEdited({
          stationId: "st-b",
          edit: { title: "The bridge" },
          what: "",
        }),
      );
      await saveOf(page);
    },
  },
  {
    what: "another change of the draft restored",
    beside: true,
    act: (page) => page.restore(),
  },
  {
    what: "another change of the draft deleted",
    beside: true,
    act: (page) => page.discard(),
  },
];

const besideIt = async (page: DraftPage): Promise<void> => {
  await page.edit("b", "The bridge");
  await page.act(
    act.stationEdited({
      stationId: "st-c",
      edit: { title: "The chapel" },
      what: "",
    }),
  );
};

/** The change made over the newer file, the older one opened and left again:
 *  the newer one as it opens then, and what the change reads as. */
async function throughTheOlder(
  open: OpenPage,
  change: Change,
  meanwhile: Meanwhile,
): Promise<{ page: DraftPage; made: unknown }> {
  const browser: MemoryDraftStores = memoryDraftStores();
  const newer = await saved(newerTour());
  const first = await open(browser, { saved: newer });
  if (meanwhile.beside === true) await besideIt(first);
  await change.make(first);
  const made = change.read(first.written()!);
  expect(made).not.toEqual(change.read(newer.tour));
  first.close();
  const older = await open(browser, { saved: await saved(olderTour()) });
  await meanwhile.act(older);
  older.close();
  return { page: await open(browser, { saved: newer }), made };
}

describe.each(PAGES)(
  "the %s page, an older file opened in between",
  (_n, open) => {
    describe.each(MEANWHILE.map((m) => [m.what, m] as const))(
      "%s there",
      (_what, meanwhile) => {
        it.each(CHANGES.map((c) => [c.what, c] as const))(
          "keeps %s",
          async (_name, change) => {
            const { page, made } = await throughTheOlder(
              open,
              change,
              meanwhile,
            );
            expect(page.offer()).not.toBe("");
            await page.restore();
            expect(change.read(page.written()!)).toEqual(made);
          },
          30_000,
        );
      },
    );
  },
);

/** What the draft of `browser` holds on the disk, but for its own meta. */
const onDisk = (browser: MemoryDraftStores): string[] =>
  [...browser.spaces.values()].flatMap((space) =>
    [...space.keys()].filter((key) => key !== META_KEY),
  );

describe("two files of one tour, both made on the phone", () => {
  // Why: these are the steps in which the change was first seen to go, with the
  // files as two Finishes write them.
  it("keeps the new text of an item that came with the second Finish", async () => {
    const browser = memoryDraftStores();
    const first = await openPhone(browser, { saved: await saved(olderTour()) });
    await first.edit("b", "The bridge");
    const one = await first.finish();
    const id = await first.place(2);
    const two = await first.finish();
    first.close();
    const second = await openPhone(browser, { saved: two });
    expect(second.offer()).toBe("");
    await second.edit(id, "The well");
    second.close();
    const older = await openPhone(browser, { saved: one });
    expect(older.offer()).toBe("");
    expect(older.said()).toBe(leftOutLine("gone", 1));
    older.close();
    const newer = await openPhone(browser, { saved: two });
    expect(newer.offer()).toContain("1 change");
    await newer.restore();
    expect(textOf(newer.written()!, id)).toBe("The well");
  });
});

describe.each(PAGES)("the files of what the %s page keeps", (name, open) => {
  // Why: the record alone is worth nothing. Its file is in the draft only, no
  // offer of the older file names it, and every clean-up there would take it.
  it.each(MEANWHILE.map((m) => [m.what, m] as const))(
    "a new sound of an item the older file lacks is saved, after %s there",
    async (_what, meanwhile) => {
      const browser = memoryDraftStores();
      const newer = await saved(newerTour());
      const first = await open(browser, { saved: newer });
      if (meanwhile.beside === true) await besideIt(first);
      const asset = await first.bring("audio");
      await first.act(
        act.fileReplaced({ from: SONG.id, to: asset.id, what: "" }),
      );
      first.close();
      const older = await open(browser, { saved: await saved(olderTour()) });
      expect(older.offer()).not.toContain("file you chose");
      await meanwhile.act(older);
      older.close();
      const page = await open(browser, { saved: newer });
      await page.restore();
      const file = await openTourFile((await saveOf(page)).file);
      expect(
        file.entries.find((e) => e.filename === asset.path)?.size,
      ).toBeGreaterThan(0);
    },
    30_000,
  );

  // Why: one file, two items: the older file offers the one and keeps the other.
  // "Delete it" is about the first, and took the file of both.
  it("a file that a deleted item of the offer used too stays for the kept one", async () => {
    const browser = memoryDraftStores();
    const newer = await saved(newerTour());
    const first = await open(browser, { saved: newer });
    const asset = await first.bring("audio");
    await first.act(
      act.fileReplaced({ from: SONG.id, to: asset.id, what: "" }),
    );
    const station = stationOf(newer.tour, "st-b")!;
    await first.act(
      act.placed({
        object: itemFromFile("audio", asset, "second", station),
        what: "",
      }),
    );
    first.close();
    const older = await open(browser, { saved: await saved(olderTour()) });
    expect(older.offer()).not.toBe("");
    await older.discard();
    older.close();
    const page = await open(browser, { saved: newer });
    await page.restore();
    const file = await openTourFile((await saveOf(page)).file);
    expect(
      file.entries.find((e) => e.filename === asset.path)?.size,
    ).toBeGreaterThan(0);
  });

  // Why: no record names a smaller file, and the older one lacks the model it
  // was made for: nothing there told it from a file nobody uses.
  it.runIf(name === "desktop")(
    "a smaller file made for a model the older file lacks is offered again",
    async () => {
      const browser = memoryDraftStores();
      const newer = await saved(newerTour());
      const first = (await open(browser, { saved: newer })) as DesktopPage;
      await first.shrinkStatue();
      first.close();
      (await open(browser, { saved: await saved(olderTour()) })).close();
      const page = await open(browser, { saved: newer });
      expect(page.offer()).toContain("1 change");
    },
  );
});

describe.each(PAGES)("what the %s page says and cleans up", (_n, open) => {
  // Why: work that does not show and is not spoken of reads as lost.
  it("says why a change does not show, at every open of the older file", async () => {
    const browser = memoryDraftStores();
    const first = await open(browser, { saved: await saved(newerTour()) });
    await first.edit("x", "The well");
    await first.edit("a", "The old gate");
    first.close();
    for (let i = 0; i < 2; i += 1) {
      const older = await open(browser, { saved: await saved(olderTour()) });
      expect(older.offer()).toBe("");
      expect(older.said()).toBe(
        `${leftOutLine("gone", 1)} ${leftOutLine("changed", 1)}`,
      );
      older.close();
    }
  });

  // Why: the older file is seen again at every open. Noted as the newest
  // version seen, its text would make the change back to it look saved.
  it("keeps a text taken back to the older file's when that is opened twice", async () => {
    const browser = memoryDraftStores();
    const newer = await saved(newerTour());
    const first = await open(browser, { saved: newer });
    await first.edit("a", "pin a");
    await first.edit("b", "The bridge");
    first.close();
    for (const answer of ["decline", "discard"] as const) {
      const older = await open(browser, { saved: await saved(olderTour()) });
      expect(older.offer()).toContain("1 change");
      await older[answer]();
      older.close();
    }
    const next = await open(browser, { saved: newer });
    await next.restore();
    expect(textOf(next.written()!, "a")).toBe("pin a");
  });

  // Why: a settings record that reads the same once the save landed is not
  // written again by itself, so the save has to note it.
  it("keeps nothing of a station's move alone once its saved file is open", async () => {
    const browser = memoryDraftStores();
    const first = await open(browser, { saved: await saved(newerTour()) });
    await first.moveStation("st-b", MOVED);
    const file = await saveOf(first);
    first.close();
    (await open(browser, { saved: file })).close();
    await flush(browser);
    expect(onDisk(browser).filter((key) => key !== "codes")).toEqual([]);
  });

  // Why: a change that a save wrote and that its file shows is done. Kept too,
  // every tour would drag its whole history along and offer it over old copies.
  it("keeps nothing of what a save wrote once its file is open", async () => {
    const browser = memoryDraftStores();
    const newer = await saved(newerTour());
    const first = await open(browser, { saved: newer });
    await first.edit("a", "The old gate");
    await first.remove("x");
    await first.moveStation("st-b", MOVED);
    await first.act(act.stationDeleted({ stationId: "st-c", what: "" }));
    const file = await saveOf(first);
    first.close();
    const next = await open(browser, { saved: file });
    expect(next.offer()).toBe("");
    expect(next.said()).toBe("");
    await flush(browser);
    expect(onDisk(browser).filter((key) => key !== "codes")).toEqual([]);
  });
});

// --- any mix of them ----------------------------------------------------------

/** Changes of which one can be made beside one of every other row. */
const TOGETHER: readonly (readonly string[])[] = [
  [
    "the text of an item the older file lacks",
    "the deletion of an item the older file lacks",
  ],
  [
    "the text of an item the older file has in an older version",
    "a text taken back to the one of the older file",
  ],
  [
    "the place of a station the older file lacks",
    "the title of a station the older file lacks",
    "the title of a folder the older file lacks",
  ],
  ["the order of stations of which the older file lacks one"],
  [
    "the title of a station whose story shows a picture the older file lacks",
    "a step of a story taken out, which the older file never had",
  ],
  ["the text of an item in a folder the older file lacks"],
  ["a cover the older file has no picture of"],
];

const OPENS = [
  "the older file",
  "the older file, changed",
  "the older file, saved",
  "the older file, restored",
  "the newer file",
  "the newer file, restored",
] as const;

const RUNS = Number(process.env["DRAFT_SAVE_RUNS"] ?? 8);
const SEED = Number(process.env["DRAFT_SAVE_SEED"] ?? 1);

describe.each(PAGES)("the %s page, any changes and any opens", (_n, open) => {
  // Why: the parts of one settings record are kept, offered and written beside
  // each other, and what one open writes is what the next one reads. The table
  // above has one change and one open of the older file.
  it("keeps every change until the newer file is open", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.tuple(
          ...TOGETHER.map((row) =>
            fc.option(fc.constantFrom(...row), { nil: undefined, freq: 2 }),
          ),
        ),
        fc.array(fc.constantFrom(...OPENS), {
          minLength: 1,
          maxLength: 5,
          size: "max",
        }),
        async (picked, opens) => {
          const changes = CHANGES.filter((c) => picked.includes(c.what));
          fc.pre(changes.length > 0);
          const browser = memoryDraftStores();
          const newer = await saved(newerTour());
          const older = await saved(olderTour());
          let page = await open(browser, { saved: newer });
          for (const change of changes) await change.make(page);
          const made = changes.map((c) => c.read(page.written()!));
          let texts = 0;
          for (const what of opens) {
            page.close();
            const old = what.startsWith("the older");
            page = await open(browser, { saved: old ? older : newer });
            const offers = page.offer() !== "";
            if (offers && !what.endsWith("file")) await page.restore();
            if (/changed|saved/.test(what)) {
              texts += 1;
              await page.edit("c", `text ${String(texts)}`);
              await page.act(
                act.stationEdited({
                  stationId: "st-b",
                  edit: { title: `Title ${String(texts)}` },
                  what: "",
                }),
              );
            }
            if (what.endsWith("saved")) await saveOf(page);
          }
          page.close();
          page = await open(browser, { saved: newer });
          if (page.offer() !== "") await page.restore();
          expect(changes.map((c) => c.read(page.written()!))).toEqual(made);
          page.close();
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  }, 120_000);
});

// --- deleting what is kept ------------------------------------------------------

describe.each(PAGES)("what the %s page keeps, deleted", (_n, open) => {
  const counts = (page: DraftPage) =>
    page.question().kept.map(({ kind, count }) => [kind, count]);

  /** Four changes over the newer file: of an item the older one lacks, of one
   *  it has, of a station it lacks, and one it offers. */
  async function overTheOlder(browser: MemoryDraftStores) {
    const newer = await saved(newerTour());
    const first = await open(browser, { saved: newer });
    await first.edit("x", "The well");
    await first.edit("a", "The old gate");
    await first.edit("b", "The bridge");
    await first.act(
      act.stationEdited({
        stationId: "st-x",
        edit: { title: "The source" },
        what: "",
      }),
    );
    first.close();
    const page = await open(browser, { saved: await saved(olderTour()) });
    return { page, newer };
  }

  // Why: a kept change is told at every open. Without a way to end that, only
  // clearing the browser's storage helps, which takes all other work along. And
  // a button that took other work with it would be the loss this suite is about.
  it("deletes the one kind asked for, for good, and nothing else", async () => {
    const browser = memoryDraftStores();
    const { page, newer } = await overTheOlder(browser);
    expect(counts(page)).toEqual([
      ["gone", 1],
      ["changed", 1],
      ["stations", 1],
    ]);
    expect(page.offer()).toContain("1 change");
    expect(await page.deleteKept("gone")).toBe(true);
    page.close();
    const again = await open(browser, { saved: await saved(olderTour()) });
    expect(counts(again)).toEqual([
      ["changed", 1],
      ["stations", 1],
    ]);
    again.close();
    const next = await open(browser, { saved: newer });
    await next.restore();
    const tour = next.written()!;
    expect(["x", "a", "b"].map((id) => textOf(tour, id))).toEqual([
      "pin x",
      "The old gate",
      "The bridge",
    ]);
    expect(stationOf(tour, "st-x")?.title).toBe("The source");
  });

  // Why: "deleted" said of a change that comes back later is worse than an
  // error. The change stays whole and can be deleted again.
  it("says so when the deletion did not land, and keeps the change", async () => {
    const browser = memoryDraftStores();
    const { page, newer } = await overTheOlder(browser);
    browser.failMetaPuts = 1;
    expect(await page.deleteKept("gone")).toBe(false);
    page.close();
    const next = await open(browser, { saved: newer });
    await next.restore();
    expect(textOf(next.written()!, "x")).toBe("The well");
  });

  // Why: an item changed here since is the creator's newest work. The button
  // is about the older change, which that one took the place of.
  it("does not delete a change made to the same item over this file", async () => {
    const browser = memoryDraftStores();
    const { page } = await overTheOlder(browser);
    await page.restore();
    await page.edit("a", "The new gate");
    expect(counts(page)).toEqual([
      ["gone", 1],
      ["stations", 1],
    ]);
    expect(await page.deleteKept("changed")).toBe(true);
    page.close();
    const next = await open(browser, { saved: await saved(olderTour()) });
    await next.restore();
    expect(textOf(next.written()!, "a")).toBe("The new gate");
  });
});
