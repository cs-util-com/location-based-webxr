/**
 * Why these tests matter: nobody knows whether a phone keeps the camera view
 * open while a file is being chosen. A file that came after it closed must
 * not be lost, nor land somewhere the creator no longer stands; and one that
 * was refused must leave nothing behind that a later save would carry.
 */
import { Object3D, Mesh, BoxGeometry } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArAddHost, UnplacedItem } from "../ar-add-host.js";
import type { BroughtFile } from "../draft-persistence.js";
import { tourDocumentActions } from "../tour-document.js";
import { inspectorTour } from "../test-support/inspector-tour.js";
import { pngBlob } from "../test-support/png-blob.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import {
  createArBringFile,
  NOTHING_CHOSEN,
  PHONE_FILE_MAX_BYTES,
} from "./ar-bring-file.js";
import { tourFilesOf } from "./ar-tour-files.js";

const glb = (): Blob => {
  const text = new TextEncoder().encode(
    '{"asset":{"version":"2.0"}}'.padEnd(28),
  );
  return new Blob([
    Uint32Array.from([
      0x46546c67,
      2,
      20 + text.length,
      text.length,
      0x4e4f534a,
    ]),
    text,
  ]);
};
const FILES = {
  picture: () => new File([pngBlob(40, 30)], "old mill.png"),
  video: () => new File(["a film"], "clip.mp4"),
  audio: () => new File(["a sound"], "bells.mp3"),
  model: () => new File([glb()], "ferry.glb"),
} as const;

function setUp() {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  ctx.arSessionGeneration = 1;
  /** What the draft was handed, and whether it has room. */
  const drafted: BroughtFile[] = [];
  const page = {
    inAr: true,
    ring: true,
    whyNot: "Point the phone at a surface until the ring appears.",
    room: true,
    refuses: null as string | null,
  };
  const say = vi.fn<(text: string) => void>();
  const placed: { item: UnplacedItem; liftM: number | undefined }[] = [];
  const nothing = () => Promise.resolve(true);
  ctx.tourDocument.follow({
    saveObject: nothing,
    saveDeletion: nothing,
    forgetDeletion: nothing,
    forgetObject: () => Promise.resolve(),
    saveSettings: nothing,
    saveFiles: (files) => {
      if (page.room) drafted.push(...files);
      return Promise.resolve(page.room);
    },
  });
  const box = new BoxGeometry(1, 2, 1);
  let poster: Blob | null = pngBlob(16, 9);
  let whileLoading = (): void => undefined;
  const host: ArAddHost = {
    ctx,
    root: null as never,
    startText: vi.fn(),
    place: (item, liftM) => {
      if (!page.ring) return page.whyNot;
      placed.push({ item, liftM });
      return null;
    },
    say,
    inAr: () => page.inAr,
    refusesFiles: () => page.refuses,
    tourBytes: () => 1000,
    readFile: () => Promise.reject(new Error("none")),
    loadModel: () => {
      whileLoading();
      const model = new Object3D();
      model.add(new Mesh(box));
      return Promise.resolve(model);
    },
  };
  /** The pickers opened, each settled by hand. */
  const chosen: ((file: File | null) => void)[] = [];
  const smaller = vi.fn<(b: Blob) => Promise<Blob | null>>(() =>
    Promise.resolve(null),
  );
  const pick = vi.fn(
    () =>
      new Promise<File | null>((resolve) => {
        chosen.push(resolve);
      }),
  );
  const files = createArBringFile(host, {
    pick,
    smaller,
    videoLookOf: () => Promise.resolve({ poster, seconds: 3 }),
  });
  const added = () => ctx.tourDocument.state().addedAssets;
  const before = JSON.stringify(ctx.tourDocument.state());
  return {
    ...{ ctx, store, page, files, say, placed, drafted, smaller, pick, added },
    box,
    poster: (blob: Blob | null) => {
      poster = blob;
    },
    duringTheLoad: (run: () => void) => {
      whileLoading = run;
    },
    choose: (file: File | null, at = chosen.length - 1) => {
      chosen[at]?.(file);
    },
    untouched: () => JSON.stringify(ctx.tourDocument.state()) === before,
  };
}
let page: ReturnType<typeof setUp>;
beforeEach(() => {
  page = setUp();
});

describe.each(["picture", "video", "audio", "model"] as const)(
  "a %s chosen in AR",
  (kind) => {
    it("stands at the ring when the camera view outlived the choice, its file kept first", async () => {
      const done = page.files.choose(kind);
      page.choose(FILES[kind]());
      await done;
      const item = page.placed[0]?.item ?? {};
      const name = FILES[kind]().name;
      expect(item).toMatchObject({
        kind,
        title: name.replace(/\.\w+$/, ""),
      });
      const ids = page.added().map((a) => a.id);
      expect(page.drafted.map((f) => f.asset.id)).toEqual(ids);
      const file = Object.values(item).find((v) => ids.includes(v as string));
      expect(file).toBeDefined();
      expect(page.ctx.tourDocument.pictureOf(file as string)?.size).toBe(
        FILES[kind]().size,
      );
      expect(page.say).not.toHaveBeenCalled();
    });

    // Why this test matters: "Start creating again" sends a creator who is
    // creating already out of the camera view.
    it.each([
      [
        "is over",
        () => (page.page.inAr = false),
        "Start creating again and place it with Add.",
      ],
      [
        "is another one",
        () => (page.ctx.arSessionGeneration = 2),
        "Place it with Add.",
      ],
    ])(
      "stays in the tour, unplaced and said, when the visit %s",
      async (_what, end, next) => {
        const done = page.files.choose(kind);
        end();
        page.choose(FILES[kind]());
        await done;
        expect(page.placed).toEqual([]);
        expect(page.drafted.length).toBeGreaterThan(0);
        expect(page.added()).toHaveLength(page.drafted.length);
        expect(page.say.mock.calls).toEqual([
          [`"${FILES[kind]().name}" is in your tour. ${next}`],
        ]);
      },
    );
  },
);

describe("choosing a file in AR", () => {
  it("leaves nothing behind when it is cancelled, and says so", async () => {
    const done = page.files.choose("audio");
    page.choose(null);
    await done;
    expect(page.say.mock.calls).toEqual([[NOTHING_CHOSEN]]);
    expect(page.untouched()).toBe(true);
    expect(page.drafted).toEqual([]);
  });

  it.each([
    [
      "another kind",
      "audio",
      () => FILES.picture(),
      /is not one this tour can/,
    ],
    [
      "a broken model",
      "model",
      () => new File(["x"], "a.glb"),
      /cannot be used/,
    ],
    [
      "a broken picture",
      "picture",
      () => new File(["x"], "a.png"),
      /not added/,
    ],
  ] as const)(
    "refuses %s in words and leaves nothing behind",
    async (_what, kind, file, words) => {
      const done = page.files.choose(kind);
      page.choose(file());
      await done;
      expect(page.say).toHaveBeenCalledOnce();
      expect(page.say.mock.calls[0]?.[0]).toMatch(words);
      expect(page.say.mock.calls[0]?.[0]).toMatch(/Nothing was added\.$/);
      expect(page.untouched()).toBe(true);
      expect(page.drafted).toEqual([]);
    },
  );

  it.each(["video", "audio", "model"] as const)(
    "refuses a %s over the phone's limit before it is read",
    async (kind) => {
      // Why this test matters: reading it is what would end the page.
      const file = FILES[kind]();
      Object.defineProperty(file, "size", { value: PHONE_FILE_MAX_BYTES + 1 });
      const read = vi.spyOn(file, "arrayBuffer");
      const done = page.files.choose(kind);
      page.choose(file);
      await done;
      expect(page.say.mock.calls[0]?.[0]).toMatch(/too large.*at most 64/);
      expect(read).not.toHaveBeenCalled();
      expect(page.untouched()).toBe(true);
    },
  );

  it("takes a picture in its smaller form, under its own name", async () => {
    page.smaller.mockResolvedValue(pngBlob(20, 15));
    // A picture is told by its bytes, a step's answer by its name: this one
    // answers with a PNG where the page's own writes WebP.
    const done = page.files.choose("picture");
    page.choose(FILES.picture());
    await done;
    const [asset] = page.added();
    expect(asset).toMatchObject({ width: 20, height: 15 });
    expect(asset?.path).toMatch(/\.webp$/);
    expect(page.ctx.tourDocument.broughtFile(asset!.id)?.name).toBe(
      "old mill.png",
    );
    // Half its height over the ground: its pose is its middle.
    expect(page.placed[0]?.liftM).toBeCloseTo(0.375);
  });

  it("uses a file the tour has already, and keeps no second copy", async () => {
    for (let i = 0; i < 2; i++) {
      const done = page.files.choose("audio");
      page.choose(FILES.audio());
      await done;
    }
    expect(page.placed).toHaveLength(2);
    expect(page.added()).toHaveLength(1);
    expect(page.drafted).toHaveLength(1);
  });

  it("says a file that found no surface is in the tour, waiting", async () => {
    page.page.ring = false;
    const done = page.files.choose("audio");
    page.choose(FILES.audio());
    await done;
    expect(page.added()).toHaveLength(1);
    expect(page.say.mock.calls[0]?.[0]).toMatch(
      /^"bells.mp3" is in your tour, but not placed yet\. Point the phone/,
    );
  });

  // Why this test matters: the ring takes no item for several reasons, and
  // the wrong one sends the creator looking for a surface while the tour is
  // being saved.
  it("gives the page's own reason when the ring takes no item", async () => {
    page.page.ring = false;
    page.page.whyNot = "Wait until the zip is rebuilt.";
    const done = page.files.choose("audio");
    page.choose(FILES.audio());
    await done;
    expect(page.say.mock.calls).toEqual([
      [
        '"bells.mp3" is in your tour, but not placed yet. Wait until the zip is rebuilt.',
      ],
    ]);
  });

  /** The video chosen again, its poster made anew with other bytes. */
  const again = async () => {
    page.poster(pngBlob(20, 9));
    page.page.inAr = false;
    const done = page.files.choose("video");
    page.choose(FILES.video());
    await done;
  };

  // Why this test matters: another browser makes another poster of the same
  // video. Added beside the first it belonged to nothing, and the list
  // offered it as a picture that nobody chose.
  it("keeps the poster of a video the tour has", async () => {
    const done = page.files.choose("video");
    page.choose(FILES.video());
    await done;
    const before = page.added();
    await again();
    expect(page.added()).toEqual(before);
    page.page.inAr = true;
    const third = page.files.choose("video");
    page.choose(FILES.video());
    await third;
    const [first, last] = page.placed.map((p) => p.item);
    expect(last).toMatchObject({
      poster: (first as { poster: string }).poster,
    });
  });

  // Why this test matters: a video that came in without a poster gets one
  // now, and the two have to know of each other, placed or not.
  it("gives a video without a poster its first one, which is no picture of its own", async () => {
    page.poster(null);
    const done = page.files.choose("video");
    page.choose(FILES.video());
    await done;
    expect(page.added()).toHaveLength(1);
    await again();
    expect(page.added()).toHaveLength(2);
    const offered = (kind: "picture" | "video") =>
      tourFilesOf(
        kind,
        page.ctx.tourDocument.state(),
        page.ctx.tourDocument.broughtFile,
      );
    expect(offered("picture").map((f) => f.name)).not.toContain("clip.mp4");
    expect(
      offered("video").find((f) => f.name === "clip.mp4")?.poster?.width,
    ).toBe(20);
  });

  // Why this test matters: the model is loaded once only to be measured. On a
  // phone that draws the camera at the same time its buffers are missed.
  it("frees the model it measured", async () => {
    const freed = vi.fn();
    page.box.addEventListener("dispose", freed);
    const done = page.files.choose("model");
    page.choose(FILES.model());
    await done;
    expect(page.placed).toHaveLength(1);
    expect(freed).toHaveBeenCalledOnce();
  });

  // Why this test matters: a file that waits in the tour with no copy on the
  // phone is gone with the page. Of a placed one the placement speaks.
  it("says that a copy found no room on the phone, unless its item is placed", async () => {
    page.page.room = false;
    for (const inAr of [true, false]) {
      page.page.inAr = inAr;
      const done = page.files.choose("audio");
      page.choose(inAr ? FILES.audio() : new File(["other"], "b.mp3"));
      await done;
      expect(page.placed).toHaveLength(1);
      expect(page.say).toHaveBeenCalledTimes(inAr ? 0 : 1);
    }
    expect(page.say.mock.calls[0]?.[0]).toMatch(/could not keep a copy/);
  });

  // Why this test matters: a save leaves out a file nothing uses. One chosen
  // again while such a save lands was said to be in the tour, and was not.
  it("adds a file of the tour again that a save left out while it was read", async () => {
    const tour = page.ctx.tourDocument.manifest()!;
    const first = page.files.choose("model");
    page.choose(FILES.model());
    await first;
    const { asset } = page.placed[0]!.item as { asset: string };
    const spare = page.added().find((a) => a.id === asset)!;
    page.ctx.tourDocument.open({ ...tour, assets: [...tour.assets, spare] });
    page.drafted.length = 0;
    page.duringTheLoad(() => {
      page.ctx.store.dispatch(
        tourDocumentActions.saved({
          generation: page.ctx.tourDocument.state().generation,
          written: tour,
          appliedDeletions: [],
          stationsAtStart: page.ctx.tourDocument.state().stations,
        }),
      );
    });
    const done = page.files.choose("model");
    page.choose(FILES.model());
    await done;
    expect(page.added()).toEqual([spare]);
    expect(page.drafted.map((f) => f.asset)).toEqual([spare]);
    expect(page.placed).toHaveLength(2);
  });

  describe("while a save runs that began before the choice", () => {
    /** The tour with a model nothing uses, a save of it running, and that
     *  model chosen again: listed still, so it is not added. */
    async function chosenDuringTheSave() {
      const tour = page.ctx.tourDocument.manifest()!;
      const first = page.files.choose("model");
      page.choose(FILES.model());
      await first;
      const spare = page.added().at(-1)!;
      page.ctx.tourDocument.open({ ...tour, assets: [...tour.assets, spare] });
      page.drafted.length = 0;
      page.say.mockClear();
      const { generation, stations } = page.ctx.tourDocument.state();
      const { dispatch } = page.ctx.store;
      dispatch(tourDocumentActions.saveStarted({ generation }));
      const done = page.files.choose("model");
      page.choose(FILES.model());
      await done;
      return {
        spare,
        lands: async () => {
          dispatch(
            tourDocumentActions.saved({
              generation,
              written: tour,
              appliedDeletions: [],
              stationsAtStart: stations,
            }),
          );
          dispatch(tourDocumentActions.saveEnded({ generation }));
          await settled();
        },
        fails: async () => {
          dispatch(
            tourDocumentActions.saveEnded({ generation, error: "no room" }),
          );
          await settled();
        },
      };
    }
    const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
    const listed = () =>
      page.ctx.tourDocument.manifest()?.assets.map((a) => a.id) ?? [];

    // Why this test matters: the page says that the file is in the tour, and
    // to place it later. The save was made without it and leaves out what
    // nothing used when it began, so later it was not there.
    it("keeps a file it says is in the tour, once the save left it out", async () => {
      page.page.inAr = false;
      const { spare, lands } = await chosenDuringTheSave();
      expect(page.say.mock.lastCall?.[0]).toContain("is in your tour");
      expect(page.drafted).toEqual([]);
      await lands();
      expect(listed()).toContain(spare.id);
      expect(page.added()).toEqual([spare]);
      expect(page.drafted.map((f) => f.asset)).toEqual([spare]);
    });

    it("says when there is no room for it then", async () => {
      page.page.ring = false;
      const { lands } = await chosenDuringTheSave();
      page.page.room = false;
      await lands();
      expect(page.say.mock.lastCall?.[0]).toMatch(/could not keep a copy/);
    });

    // Why: a save that failed left nothing out, and another tour never had it.
    it("adds nothing once the save failed, or another tour is open", async () => {
      page.page.inAr = false;
      const { fails } = await chosenDuringTheSave();
      await fails();
      expect(page.added()).toEqual([]);
      const { lands } = await chosenDuringTheSave();
      page.ctx.tourDocument.open(inspectorTour());
      await lands();
      expect(page.added()).toEqual([]);
      expect(page.drafted).toEqual([]);
    });
  });

  it("asks for no file while earlier work waits for its answer, and takes none that comes then", async () => {
    // Why this test matters: "Delete it" takes every file of the draft away,
    // one brought in under the open question with them.
    page.page.refuses = "Answer first.";
    await page.files.choose("audio");
    expect(page.pick).not.toHaveBeenCalled();
    page.page.refuses = null;
    const done = page.files.choose("audio");
    page.page.refuses = "Answer first.";
    page.choose(FILES.audio());
    await done;
    expect(page.say.mock.calls).toEqual([
      ["Answer first."],
      ["Answer first. Nothing was added."],
    ]);
    expect(page.untouched()).toBe(true);
  });

  it("adds nothing to another tour that was opened meanwhile", async () => {
    const done = page.files.choose("audio");
    page.ctx.tourDocument.open(inspectorTour());
    page.choose(FILES.audio());
    await done;
    expect(page.added()).toEqual([]);
    expect(page.drafted).toEqual([]);
    expect(page.say.mock.calls).toEqual([
      ["The tour was closed meanwhile. Nothing was added."],
    ]);
  });

  it("says nothing of a choice that another one took the place of", async () => {
    const first = page.files.choose("audio");
    const second = page.files.choose("model");
    page.choose(null, 0);
    page.choose(FILES.model(), 1);
    await Promise.all([first, second]);
    expect(page.placed).toHaveLength(1);
    expect(page.say).not.toHaveBeenCalled();
  });

  it("is seen as reading until it ended", async () => {
    const reading = () => page.store.getState().creatorAdd.reading;
    const done = page.files.choose("audio");
    expect(reading()).toBe(false);
    page.choose(FILES.audio());
    await Promise.resolve();
    await Promise.resolve();
    expect(reading()).toBe(true);
    await done;
    expect(reading()).toBe(false);
  });
});
