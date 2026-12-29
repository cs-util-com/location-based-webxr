/**
 * A step made while a save builds that uses a file the tour lists and nothing
 * used until then: that save was to leave the file out, as one nobody uses.
 *
 * Why this suite matters: such a file arises by itself (the last item with it
 * deleted, the tour saved and opened again), and what followed was the loss of
 * later work, not of the file alone: every later save threw ("must name a model
 * asset"), and a closed tab lost the item. Listing the file again as the save
 * lands is not enough, since its bytes went with the save; so what is held here
 * is the bytes in each file saved, next to the item.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import type {
  TourAsset,
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { readStoredEntryBytes } from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import { describe, expect, it, vi } from "vitest";

import { manifestAsRead } from "./authoring-draft.js";
import type * as finishRebuild from "./finish-rebuild.js";
import {
  type DraftPage,
  fileText,
  flush,
  openDesktop,
  openedTour,
  pin,
  STATUE,
  type SavedFile,
  tourFile,
} from "./test-support/draft-pages.js";
import { memoryDraftStores } from "./test-support/memory-draft-stores.js";
import {
  SAVING_KINDS,
  type SavingKind,
  type SavingPage,
} from "./test-support/saving-pages.js";
import { storyOf } from "./test-support/station-content.js";
import { openTourFile } from "./tour-session.js";
import {
  nextStep,
  manifestToWrite,
  tourDocumentActions as act,
  tourDocumentReducer,
  unsavedEntries,
} from "./tour-document.js";

/** What each build of a save waits for, by the open tour's file; `n` counts
 *  that file's builds from 1. A rejection is the build's own failure. */
const builds = vi.hoisted(
  () => new WeakMap<object, (n: number) => Promise<void>>(),
);
const counted = vi.hoisted(() => new WeakMap<object, number>());

vi.mock("./finish-rebuild.js", async (original) => {
  const real = await original<typeof finishRebuild>();
  return {
    ...real,
    rebuildFinishedTour: async (
      input: Parameters<typeof real.rebuildFinishedTour>[0],
    ) => {
      // By the opened file's entries: a build may read other bytes than the
      // session's.
      const key = input.tour.entries;
      const n = (counted.get(key) ?? 0) + 1;
      counted.set(key, n);
      // The manifest is the build's from its start, as in the real one.
      const built = real.rebuildFinishedTour(input);
      built.catch(() => undefined);
      await builds.get(key)?.(n);
      return built;
    },
  };
});

// --- the tour ---------------------------------------------------------------

const image = (id: string): TourAsset => ({
  id,
  path: `content/${id}.png`,
  kind: "image",
  width: 4,
  height: 3,
});
const SHOWN = image("shown");
const PICTURE = image("picture");
const POSTER = image("poster");
const VOICE: TourAsset = {
  id: "voice",
  path: "content/voice.mp3",
  kind: "audio",
};
const CLIP: TourAsset = { id: "clip", path: "content/clip.mp4", kind: "video" };
/** A file no step uses: every save leaves it out. */
const SPARE = image("spare");
const UNUSED = [PICTURE, POSTER, VOICE, CLIP, STATUE, SPARE];

const item = (id: string, fields: object): TourObject => {
  const { caption: _none, ...at } = pin(id);
  return { ...at, station: "st-a", ...fields } as unknown as TourObject;
};
const pictureOf = (id: string, asset: TourAsset): TourObject =>
  item(id, {
    kind: "picture",
    view: "plane",
    image: asset.id,
    imageAsset: asset,
    widthM: 1,
  });

/** The opened file: a picture of `SHOWN` stands free and one in a story, and
 *  the files of `UNUSED` lie there with nothing using them. */
async function openedFile(): Promise<SavedFile> {
  const base = openedTour();
  const seated: TourManifest = {
    ...base,
    tourId: "tour-1",
    assets: [...base.assets, SHOWN, ...UNUSED],
    stations: base.stations.map((s) =>
      s.id === "st-b"
        ? {
            ...s,
            children: [
              storyOf("tale", [
                {
                  id: "told",
                  kind: "picture",
                  view: "card",
                  image: SHOWN.id,
                  widthM: 1,
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                } as never,
              ]),
              ...s.children,
            ],
          }
        : s,
    ),
  };
  const tour = manifestAsRead(seated);
  return { file: await tourFile(tour), tour };
}

const placed = (object: TourObject): UnknownAction =>
  act.placed({ object, what: "a placement" });

/** Each way a step uses a file nothing used, and the files it needs. */
const USES: readonly (readonly [string, UnknownAction, TourAsset[]])[] = [
  ["a picture placed", placed(pictureOf("new", PICTURE)), [PICTURE]],
  [
    "a sound placed",
    placed(
      item("new", { kind: "audio", view: "spot", audio: VOICE.id, radiusM: 9 }),
    ),
    [VOICE],
  ],
  [
    "a video placed with its poster",
    placed(
      item("new", {
        kind: "video",
        view: "screen",
        video: CLIP.id,
        poster: POSTER.id,
        widthM: 1.2,
      }),
    ),
    [CLIP, POSTER],
  ],
  [
    "a model placed",
    placed(
      item("new", {
        kind: "model",
        view: "placed",
        asset: STATUE.id,
        sizeM: 1,
      }),
    ),
    [STATUE],
  ],
  [
    "a file replaced everywhere",
    act.fileReplaced({ from: SHOWN.id, to: PICTURE.id, what: "a replace" }),
    [PICTURE],
  ],
  [
    "the picture of a story",
    act.stationEdited({
      stationId: "st-b",
      edit: { storyFile: { block: "told", asset: PICTURE.id } },
      what: "a file",
    }),
    [PICTURE],
  ],
  [
    "a station's card",
    act.stationEdited({
      stationId: "st-a",
      edit: { image: PICTURE.id },
      what: "a card",
    }),
    [PICTURE],
  ],
  [
    "the cover",
    act.detailsChanged({ details: { cover: PICTURE.id }, what: "a cover" }),
    [PICTURE],
  ],
];
const MODEL = USES[3]!;

// --- a page and its saves ---------------------------------------------------

/** A save of `page` with `steps` made while it builds; from then on each
 *  build waits for `later` (none: for nothing). */
async function saveWhile(
  { page, save }: Pick<SavingPage, "page" | "save">,
  steps: () => Promise<unknown>,
  later: (n: number) => Promise<void> = () => Promise.resolve(),
): Promise<SavedFile> {
  const key = page.session.entries;
  const first = (counted.get(key) ?? 0) + 1;
  let goOn = (): void => undefined;
  const steady = new Promise<void>((resolve) => {
    goOn = resolve;
  });
  builds.set(key, (n) => (n === first ? steady : later(n - first)));
  try {
    const saving = save();
    saving.catch(() => undefined);
    await steps();
    goOn();
    return await saving;
  } finally {
    goOn();
    builds.delete(key);
  }
}

/** The tour a page shows, as its next save would write it. */
const shownBy = (page: DraftPage) => ({
  shape: page.shape(),
  extras: page.extras(),
  stations: page.written()?.stations,
});

/** Every id in a tour's stations, in order. */
const idsIn = (tour: TourManifest | null): string[] =>
  JSON.stringify(tour?.stations).match(/"id":"[^"]*"/g) ?? [];

/** A save with `step` made while it builds, and what the page showed then. */
async function savedOver(saving: SavingPage, step: UnknownAction) {
  let shown: ReturnType<typeof shownBy> | undefined;
  const saved = await saveWhile(saving, async () => {
    const before = shownBy(saving.page);
    await saving.page.act(step);
    shown = shownBy(saving.page);
    expect(shown).not.toEqual(before);
  });
  return { saved, shown: shown! };
}

/** `saved` lists each of `files` and holds its bytes, and nothing it lists is
 *  missing in it. */
async function holds(
  saved: SavedFile,
  files: readonly TourAsset[],
): Promise<void> {
  const zip = new Uint8Array(await saved.file.arrayBuffer());
  const read = await openTourFile(saved.file);
  try {
    const names = read.entries.map((e) => e.filename);
    const listed = saved.tour.assets;
    expect(names).toEqual(expect.arrayContaining(listed.map((a) => a.path)));
    for (const file of files) {
      expect(listed.map((a) => a.id)).toContain(file.id);
      expect(
        new TextDecoder().decode(readStoredEntryBytes(zip, file.path)),
      ).toBe(fileText(file));
    }
  } finally {
    await read.close();
  }
}

async function opened(
  kind: SavingKind,
  browser = memoryDraftStores(),
): Promise<SavingPage> {
  const saving = await kind.open(browser, await openedFile());
  // The phone saves only when something is unsaved.
  await saving.page.edit("a", "before the save");
  return saving;
}

describe.each(SAVING_KINDS)("%s: a file nothing used", (_name, kind) => {
  // Why: the document named a file the saved tour no longer listed, so the
  // next save threw, and each one after it. The file nobody uses still goes: a
  // visitor downloads every file a tour lists.
  it.concurrent.each(USES)(
    "is in the save and the next one after %s while it builds",
    async (_what, step, files) => {
      const saving = await opened(kind);
      const { page } = saving;
      const { saved, shown } = await savedOver(saving, step);
      await holds(saved, files);
      expect(saved.tour.assets.map((a) => a.id)).not.toContain(SPARE.id);
      expect(shownBy(page)).toEqual(shown);
      await page.edit("b", "after the save");
      const next = await saving.save();
      await holds(next, files);
      expect(unsavedEntries(page.state())).toEqual([]);
      expect(idsIn(next.tour)).toEqual(idsIn(page.written()));
      expect(page.shape().objects).toHaveLength(shown.shape.objects.length);
      page.close();
    },
  );

  // Why: the step is in the draft alone, and the draft holds no bytes of a file
  // the opened tour had. The next open reads the saved file.
  it.concurrent.each(USES)(
    "comes back with a tab closed after the save: %s while it builds",
    async (_what, step) => {
      const browser = memoryDraftStores();
      const saving = await opened(kind, browser);
      const { saved, shown } = await savedOver(saving, step);
      await flush(browser);
      saving.page.close();
      const { page: again } = await kind.open(browser, saved);
      expect(again.offer()).not.toBe("");
      await again.restore();
      expect(shownBy(again)).toEqual(shown);
      again.close();
    },
  );

  // Why: the step back takes the file's one use away, and the step forward
  // brings it again, also across a save made between the two.
  it("is there for a redo of the placement across a save", async () => {
    const saving = await opened(kind);
    const { page } = saving;
    const [, step, files] = MODEL;
    const { shown } = await savedOver(saving, step);
    await page.act(act.undone());
    expect(page.shape()).not.toEqual(shown.shape);
    if (kind.needsWork) {
      await page.act(act.redone());
      await page.act(act.undone());
    } else {
      await saving.save();
    }
    expect(nextStep(page.state(), "redo")).toBeDefined();
    await page.act(act.redone());
    expect(shownBy(page)).toEqual(shown);
    await holds(await saving.save(), files);
    page.close();
  });

  // Why: the build that keeps the first file takes its time too, and a step
  // made then may use another file it leaves out.
  it("is kept for a step made while the file is built again", async () => {
    const saving = await opened(kind);
    const { page } = saving;
    let again = 0;
    const saved = await saveWhile(
      saving,
      () => page.act(MODEL[1]),
      async (n) => {
        again = n;
        if (n === 1) await page.act(placed(pictureOf("late", PICTURE)));
      },
    );
    expect(again).toBe(2);
    await holds(saved, [STATUE, PICTURE]);
    page.close();
  });

  // Why: only a file a step needs costs a second build, which on a large tour
  // takes as long as the save itself.
  it("costs no second build while no step uses it", async () => {
    const saving = await opened(kind);
    const { page } = saving;
    let again = 0;
    const saved = await saveWhile(
      saving,
      () => page.act(placed({ ...pin("plain"), station: "st-a" })),
      (n) => {
        again = n;
        return Promise.resolve();
      },
    );
    expect(again).toBe(0);
    expect(saved.tour.assets.map((a) => a.id)).not.toContain(STATUE.id);
    page.close();
  });
});

describe("a save that fails, and a second one at once", () => {
  const failing = (): Promise<void> => Promise.reject(new Error("disk full"));

  // Why: a failed save wrote nothing, so the opened file still holds the bytes;
  // the next save must find them, whichever of the two builds failed.
  it.each([
    ["the first build", 0],
    ["the build that keeps the file", 1],
  ])("keeps the item and its file when %s fails", async (_what, at) => {
    const page = await openDesktop(memoryDraftStores(), {
      saved: await openedFile(),
    });
    const [, step, files] = MODEL;
    const save = () => page.save();
    const failed =
      at === 1
        ? saveWhile({ page, save }, () => page.act(step), failing)
        : (async () => {
            builds.set(page.session.entries, failing);
            const saving = save();
            saving.catch(() => undefined);
            await page.act(step);
            return saving;
          })();
    await expect(failed).rejects.toThrow("disk full");
    builds.delete(page.session.entries);
    expect(page.state().save.error).toBe("disk full");
    await holds(await page.save(), files);
    page.close();
  });

  // Why: the second save starts from the first one's file as soon as that one
  // lands, with no step in between that could bring the file back.
  it("gives both saves the file when the second waits for the first", async () => {
    const page = await openDesktop(memoryDraftStores(), {
      saved: await openedFile(),
    });
    const [, step, files] = MODEL;
    let second: Promise<SavedFile> | undefined;
    const first = await saveWhile({ page, save: () => page.save() }, () => {
      second = page.save();
      return page.act(step);
    });
    await holds(first, files);
    const next = await second!;
    await holds(next, files);
    expect(JSON.stringify(next.tour.stations)).toContain('"new"');
    page.close();
  });
});

describe("a file with bytes of its own around the save", () => {
  // Why: a photo deleted before the save takes its picture with it, by a rule
  // of its own beside "nothing uses it". A story made to show that picture while
  // the save builds needs it all the same.
  it("keeps the picture of a deleted photo that a story shows since", async () => {
    const { file: _none, tour } = await openedFile();
    const own = image("snap");
    const photo = pictureOf(own.id, own);
    const withPhoto = manifestAsRead(
      manifestToWrite(
        tourDocumentReducer(
          tourDocumentReducer(undefined, act.opened({ manifest: tour })),
          placed(photo),
        ),
      )!,
    );
    expect(withPhoto.assets.map((a) => a.id)).toContain(own.id);
    const page = await openDesktop(memoryDraftStores(), {
      saved: { file: await tourFile(withPhoto), tour: withPhoto },
    });
    await page.remove(own.id);
    const { saved } = await savedOver(
      { page, save: () => page.save() },
      act.stationEdited({
        stationId: "st-b",
        edit: { storyFile: { block: "told", asset: own.id } },
        what: "a file",
      }),
    );
    await holds(saved, [own]);
    await holds(await page.save(), [own]);
    page.close();
  });

  // Why: made smaller while the save builds, the file has new bytes that only
  // the next save writes; until then the old ones have to stay.
  it("keeps a file made smaller and used while the save builds, and writes the smaller one next", async () => {
    const page = await openDesktop(memoryDraftStores(), {
      saved: await openedFile(),
    });
    const saved = await saveWhile(
      { page, save: () => page.save() },
      async () => {
        await page.shrinkStatue();
        await page.act(MODEL[1]);
      },
    );
    await holds(saved, [STATUE]);
    const next = await page.save();
    const zip = new Uint8Array(await next.file.arrayBuffer());
    expect(
      new TextDecoder().decode(readStoredEntryBytes(zip, STATUE.path)),
    ).toBe("glTF");
    page.close();
  });
});

describe("a picture brought in again while a save leaves it out", () => {
  // Why: by its content it is the opened file's own, so the draft holds no
  // bytes of its own for it, and the offer after a closed tab left the item out.
  it.each([
    ["a download", false],
    ["a save over the file", true],
  ])("comes back with a tab closed after %s", async (_what, inPlace) => {
    const browser = memoryDraftStores();
    const first = await openDesktop(browser, {
      saved: { file: await tourFile(), tour: openedTour() },
    });
    await first.placePhoto("p");
    await first.save();
    await first.remove("p");
    const file = await first.save();
    first.close();
    const page = await openDesktop(browser, { saved: file });
    if (page.offer() !== "") await page.discard();
    expect(file.tour.assets.map((a) => a.id)).toHaveLength(1);
    const saved = await saveWhile(
      { page, save: () => page.save({ inPlace }) },
      async () => {
        const place = await page.bringPicture(1);
        await place();
      },
    );
    await (inPlace ? page.writtenOver(saved) : page.downloaded(saved));
    await page.act(act.saveDelivered({ inPlace, name: "saved.zip" }));
    await flush(browser);
    const left = page.shape();
    expect(left.objects).toHaveLength(3);
    page.close();
    const next = await openDesktop(browser, { saved });
    if (next.offer() !== "") await next.restore();
    expect(next.shape()).toEqual(left);
    next.close();
  });
});
