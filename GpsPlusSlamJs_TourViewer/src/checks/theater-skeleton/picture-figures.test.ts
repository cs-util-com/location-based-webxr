// @vitest-environment jsdom
/**
 * Why these tests matter: a person who opens a sheet has nothing else than the
 * page that keeps it. A picture that is lost on its way, saved twice, or saved
 * without the points that were corrected is work that is gone.
 */
import { describe, expect, it, vi } from "vitest";

import { characterFile } from "../../characters/character-file";
import { readCharacterFile } from "../../characters/character-import";
import {
  createCharacterLibrary,
  type SaveRequest,
} from "../../characters/character-library";
import type { CharacterRecord } from "../../characters/character-record";
import { CutFailed, type CutClient } from "../../characters/cut-client";
import { canvasOf, pngOf } from "../../characters/maker-preview";
import { withoutChunks } from "../../characters/png-text";
import { blankImage, type RgbaImage } from "../../characters/rgba-image";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { memoryLibraryStore } from "../../characters/test-support/memory-library-store";
import {
  installPixelCanvas,
  pixelsOfPng,
} from "../../characters/test-support/pixel-canvas";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { memoryStorage } from "../../test-support/memory-storage";
import {
  keepSkeleton,
  keptSkeleton,
  savedFigure,
} from "../../theater/kept-skeleton";
import { cutOf } from "../../test-support/made-cut";
import type { Skeleton } from "../../theater/skeleton";
import type { DrawnFigureSheet } from "./figure-drawings";
import type { FoundFigure } from "./figure-source";
import { createPictureFigures } from "./picture-figures";

installPixelCanvas();

const FIGURE = { sheet: {}, sure: "neck" } as unknown as DrawnFigureSheet;
const FILE = new File(["a sheet"], "guard.png", { lastModified: 7 });
const KEY = `sheet:guard.png:${FILE.size}:7`;
const corrected = (x = -0.3): Skeleton => ({
  ...madeSkeleton(),
  points: { ...madeSkeleton().points, handR: [x, 0.5] },
});

function page({
  store = memoryLibraryStore(),
  skeletons = memoryStorage(),
} = {}) {
  const library = createCharacterLibrary(store, undefined, skeletons);
  const said: string[] = [];
  const cut = vi.fn<CutClient["cut"]>(() => Promise.resolve(cutOf(16)));
  const saved = vi.fn<(rec: CharacterRecord, key: string) => void>();
  const figures = createPictureFigures({
    cutter: { cut },
    library: () => Promise.resolve(library),
    storage: skeletons,
    accept: readCharacterFile,
    ...{ say: (words) => void said.push(words), saved },
    figureOf: () => Promise.resolve(FIGURE),
    alone: (file) =>
      Promise.resolve({ ...FIGURE, key: `file:${file.name}`, name: "alone" }),
  });
  const told: string[] = [];
  return {
    ...{ store, skeletons, library, said, cut, figures, told, saved },
    open: (file = FILE): Promise<FoundFigure | null> =>
      figures.open(file).load((words) => void told.push(words)),
    names: async () => (await library.list()).entries.map(({ name }) => name),
    skeletonOf: (id: string) => keptSkeleton(savedFigure(id), skeletons),
  };
}
/** One that another device gave away. */
async function givenAway(poses: 4 | 8 | 16, name = "Rita"): Promise<File> {
  const { frames, bottom, actions } = cutOf(poses, 1024);
  const wide = async (all: readonly RgbaImage[]) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [2048, 1024];
    const pen = canvas.getContext("2d")!;
    all.forEach((one, i) => pen.drawImage(canvasOf(one), 512 * i, 0));
    return pngOf(canvas);
  };
  const request: SaveRequest = {
    ...{ name, steady: false, describedAs: "a ranger" },
    frames: await wide(frames),
    image: await pngOf(canvasOf(frames[0]!)),
    ...(bottom && {
      bottom: { sizes: bottom.sizes, picture: await wide(bottom.frames) },
    }),
    ...(actions && {
      actions: await Promise.all(
        actions.frames.map(async (one, i) => ({
          size: actions.sizes[i]!,
          picture: await pngOf(canvasOf(one)),
        })),
      ),
    }),
    skeleton: corrected(),
  };
  const other = createCharacterLibrary(
    ...[memoryLibraryStore(), undefined, memoryStorage()],
  );
  const { libraryId } = await other.save(request);
  return (await characterFile(other, libraryId)).file;
}
const settled = () => new Promise((done) => setTimeout(done, 5));

describe("a sheet that is opened", () => {
  it("is a character of this device before it is shown", async () => {
    const { open, names, told, library } = page();
    const found = (await open())!;
    expect(await names()).toEqual(["Guide 1"]);
    expect(found).toMatchObject({
      ...{ key: savedFigure(found.libraryId!), name: "Guide 1" },
      news: "Saved on this device: Guide 1",
    });
    expect(told.at(-1)).toBe("Saving…");
    const { record, frames } = await library.files(found.libraryId!);
    expect(record).toMatchObject({ autoName: true, steady: true });
    expect(record.bottomRow).toHaveLength(4);
    expect(record.actions).toHaveLength(8);
    // The steady mouths: what is said of the body is what was saved.
    const { data } = pixelsOfPng(new Uint8Array(await frames.arrayBuffer()));
    expect(data[(6 * 16 + 1) * 4]).toBe(20);
  });

  // Why: a device can have a skeleton under the key of a file whose sheet is no
  // character: hours of somebody's work, which nothing else would find.
  it("takes the skeleton over that was kept for its file", async () => {
    const { open, skeletons, skeletonOf } = page();
    keepSkeleton(KEY, corrected(), skeletons);
    const found = (await open())!;
    expect(skeletonOf(found.libraryId!)).toEqual(corrected());
    expect(found.skeleton).toEqual(corrected());
    expect(keptSkeleton(KEY, skeletons)).toBeNull();
  });

  it("keeps that skeleton where it was when there is no room for it", async () => {
    const { open, skeletons } = page();
    keepSkeleton(KEY, corrected(), skeletons);
    skeletons.isFull = true;
    const found = (await open())!;
    expect(keptSkeleton(KEY, skeletons)).toEqual(corrected());
    expect(found.skeleton).toEqual(corrected());
    expect(found.news).toContain("could not be kept");
  });

  // Why: a phone closes a page whenever it likes. Whatever file it is at,
  // there is afterwards a whole character or none, and never without the
  // corrected point.
  const files = [
    ...["frames.png", "bottom.png"],
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `action-${n}.png`),
    ...["image.png", "character.json"],
  ];
  it.each(files)(
    "can be opened again when the page closes at %s",
    async (at) => {
      const store = memoryLibraryStore();
      const skeletons = memoryStorage();
      keepSkeleton(KEY, corrected(), skeletons);
      store.closeAtWriteOf(at);
      void page({ store, skeletons }).open();
      await settled();
      const { open, names, skeletonOf } = page({ store, skeletons });
      expect(await names()).toEqual([]);
      const found = (await open())!;
      expect(await names()).toEqual(["Guide 1"]);
      expect(skeletonOf(found.libraryId!)).toEqual(corrected());
    },
  );

  it("is shown with the reason when it cannot be saved, and saved once by the next try", async () => {
    const { open, store, names, figures, skeletonOf, skeletons } = page();
    store.failNextWriteOf("image.png");
    const found = (await open())!;
    expect(found).toMatchObject({
      ...{ key: KEY, name: "guard" },
      unsaved: { reason: "no room" },
    });
    expect(found.libraryId).toBeUndefined();
    expect(await names()).toEqual([]);
    // Corrected meanwhile, and kept under the file as long as it is unsaved.
    keepSkeleton(KEY, corrected(), skeletons);
    const { request } = found.unsaved!;
    const rec = await figures.saveAgain(KEY, request, corrected());
    expect(await names()).toEqual(["Guide 1"]);
    expect(skeletonOf(rec.libraryId)).toEqual(corrected());
    expect(keptSkeleton(KEY, skeletons)).toBeNull();
  });

  it("is not saved when nobody can be seen in it", async () => {
    const { names, library, cut } = page();
    const figures = createPictureFigures({
      ...{ cutter: { cut }, library: () => Promise.resolve(library) },
      ...{ storage: null, accept: readCharacterFile, say: () => {} },
      figureOf: () => Promise.reject(new Error("the picture is empty")),
    });
    await expect(figures.open(FILE).load(() => {})).rejects.toThrow("empty");
    expect(await names()).toEqual([]);
  });
});

// Why: a save takes seconds, and whoever waits for it goes on correcting. The
// character that comes of it has to have the last state, not that of the tap.
describe("a point that is corrected while its sheet is saved again", () => {
  /** A page whose first save failed, with a corrected point. */
  async function failed() {
    const all = page();
    all.store.failNextWriteOf("image.png");
    const { request } = (await all.open())!.unsaved!;
    all.figures.keep(KEY, corrected());
    return { ...all, request };
  }
  /** `act` is done when all but the record is written. */
  function duringSave(
    { store }: ReturnType<typeof page>,
    act: () => void,
    isFull = false,
  ): void {
    const write = store.write.bind(store);
    vi.spyOn(store, "write").mockImplementation((id, file, blob) => {
      if (file !== "character.json") return write(id, file, blob);
      act();
      return isFull
        ? Promise.reject(new Error("no room"))
        : write(id, file, blob);
    });
  }

  it("goes with the character, also when another figure is shown by then", async () => {
    const all = await failed();
    duringSave(all, () => all.figures.keep(KEY, corrected(-0.1)));
    const rec = await all.figures.saveAgain(KEY, all.request, corrected());
    expect(all.skeletonOf(rec.libraryId)).toEqual(corrected(-0.1));
    expect(keptSkeleton(KEY, all.skeletons)).toBeNull();
  });

  it("goes with it from the tap on, not only from its turn", async () => {
    const all = await failed();
    let ready!: (cut: SheetAnalysis) => void;
    all.cut.mockReturnValueOnce(new Promise((done) => (ready = done)));
    const before = all.open(new File(["x"], "other.png"));
    const saving = all.figures.saveAgain(KEY, all.request, corrected());
    all.figures.keep(KEY, corrected(-0.1));
    ready(cutOf(4));
    await before;
    const { libraryId } = await saving;
    expect(all.skeletonOf(libraryId)).toEqual(corrected(-0.1));
  });

  it("goes with it too while the room for it is waited for", async () => {
    const all = await failed();
    let isFree!: () => void;
    const room = new Promise<void>((done) => (isFree = done));
    const { saveAgain, keep } = all.figures;
    const saving = saveAgain(KEY, all.request, corrected(), room);
    await settled();
    expect(await all.names()).toEqual([]);
    // Another picture does not have to wait for that.
    expect((await all.open(new File(["x"], "other.png")))!.name).toBe(
      "Guide 1",
    );
    keep(KEY, corrected(-0.1));
    isFree();
    expect(all.skeletonOf((await saving).libraryId)).toEqual(corrected(-0.1));
  });

  // Why: whoever waits may open the file once more. That fails too, and the
  // save that still waits is of the same sheet.
  it("goes with a save that waits while its file is opened again", async () => {
    const all = await failed();
    let isFree!: () => void;
    const room = new Promise<void>((done) => (isFree = done));
    const { saveAgain, keep } = all.figures;
    const saving = saveAgain(KEY, all.request, corrected(), room);
    keep(KEY, corrected(-0.1));
    all.store.failNextWriteOf("image.png");
    expect((await all.open())!.unsaved).toBeDefined();
    isFree();
    expect(all.skeletonOf((await saving).libraryId)).toEqual(corrected(-0.1));
  });

  it("stays where it was when there is no room for it with the character", async () => {
    const all = await failed();
    duringSave(all, () => {
      all.figures.keep(KEY, corrected(-0.1));
      all.skeletons.isFull = true;
    });
    const rec = await all.figures.saveAgain(KEY, all.request, corrected());
    expect(rec.isSkeletonLost).toBe(true);
    expect(keptSkeleton(KEY, all.skeletons)).toEqual(corrected(-0.1));
  });

  it("gives way to the guess when that was taken last", async () => {
    const all = await failed();
    duringSave(all, () => all.figures.keep(KEY, null));
    const rec = await all.figures.saveAgain(KEY, all.request, corrected());
    expect(all.skeletonOf(rec.libraryId)).toBeNull();
  });

  // Why: the failed sheet is still on the canvas while its file is opened
  // again, and is replaced by what comes of it.
  it.each([
    ["a new place", corrected(-0.1)],
    ["the guess", null],
  ])("is shown and kept when the file is opened again: %s", async (_, own) => {
    const all = await failed();
    duringSave(all, () => all.figures.keep(KEY, own));
    const found = (await all.open())!;
    expect(found.skeleton).toEqual(own);
    expect(all.skeletonOf(found.libraryId!)).toEqual(own);
    expect(keptSkeleton(KEY, all.skeletons)).toBeNull();
  });

  // Why: the page puts the figure on the canvas onto the character then, so
  // that what is corrected from now on is kept with it.
  it("is with the character when the page hears of that", async () => {
    const all = await failed();
    duringSave(all, () => all.figures.keep(KEY, corrected(-0.1)));
    let kept: Skeleton | null = null;
    all.saved.mockImplementation((rec, key) => {
      expect(key).toBe(KEY);
      kept = all.skeletonOf(rec.libraryId);
    });
    await all.open();
    expect(kept).toEqual(corrected(-0.1));
  });

  // Why: the import failed, the person went back to the guess, and that is what
  // the canvas shows from then on. The skeleton inside of the file must not
  // come back on the device alone.
  it("stays the guess when the file with its own skeleton is opened again", async () => {
    const all = page();
    const file = await givenAway(4);
    const key = `sheet:${file.name}:${file.size}:${file.lastModified}`;
    all.store.failNextWriteOf("image.png");
    expect((await all.open(file))!.skeleton).toEqual(corrected());
    all.figures.keep(key, null);
    const found = (await all.open(file))!;
    expect(found.skeleton).toBeNull();
    expect(all.skeletonOf(found.libraryId!)).toBeNull();
  });

  // Why: the canvas shows the corrected point after that, so the page has to
  // say that the device does not have it.
  it("is said to be lost when the small storage was full all along", async () => {
    const all = await failed();
    all.skeletons.isFull = true;
    keepSkeleton(KEY, null, all.skeletons);
    all.figures.keep(KEY, corrected(-0.1));
    const found = (await all.open())!;
    expect(found.skeleton).toEqual(corrected(-0.1));
    expect(found.news).toContain("skeleton could not be kept");
  });

  // Why: what was chosen for a sheet counts until that sheet is a character.
  // A later one of the same file begins anew.
  it("does not go on to the next character of the same file", async () => {
    const all = await failed();
    await all.figures.saveAgain(KEY, all.request, corrected());
    const found = (await all.open())!;
    expect(all.skeletonOf(found.libraryId!)).toBeNull();
    // One that was chosen while it was saved.
    duringSave(all, () => all.figures.keep(KEY, corrected()));
    await all.open();
    vi.restoreAllMocks();
    const third = (await all.open())!;
    expect(all.skeletonOf(third.libraryId!)).toBeNull();
  });

  it("is on the figure when that save fails as well", async () => {
    const all = await failed();
    duringSave(all, () => all.figures.keep(KEY, corrected(-0.1)), true);
    const found = (await all.open())!;
    expect(found.unsaved).toBeDefined();
    expect(found.skeleton).toEqual(corrected(-0.1));
    expect(keptSkeleton(KEY, all.skeletons)).toEqual(corrected(-0.1));
  });
});

describe("a picture that is no sheet", () => {
  it("of one figure is shown and not saved", async () => {
    const { open, names, cut } = page();
    cut.mockRejectedValue(new CutFailed("poses", "missing", "one", {}));
    const news = expect.stringContaining("not saved");
    expect(await open()).toMatchObject({ name: "alone", news });
    expect(await names()).toEqual([]);
  });

  // Why: whoever has a picture of one figure must not go and ask for 16.
  it("but a broken one says so, and that one figure alone is fine", async () => {
    const { open, names, cut } = page();
    cut.mockRejectedValue(
      new CutFailed("poses", "cell-crossed", "10 is out", {}),
    );
    await expect(open()).rejects.toThrow(
      /10 is out.*A picture of one figure alone is fine/s,
    );
    expect(await names()).toEqual([]);
  });
});

describe("the file of a character", () => {
  // Why: cut as a sheet it comes without its name, and the skeleton that
  // somebody corrected is gone without a word.
  it.each([4, 8, 16] as const)(
    "of %i drawings opens as that character, with its skeleton",
    async (poses) => {
      const { open, library, cut, skeletonOf } = page();
      const found = (await open(await givenAway(poses)))!;
      expect(cut).not.toHaveBeenCalled();
      expect(found).toMatchObject({
        ...{ name: "Rita", news: "Imported Rita onto this device" },
        skeleton: corrected(),
      });
      const { record } = await library.files(found.libraryId!);
      expect(record).toMatchObject({ steady: false, autoName: false });
      expect(record.bottomRow?.length ?? 0).toBe(poses > 4 ? 4 : 0);
      expect(record.actions?.length ?? 0).toBe(poses > 8 ? 8 : 0);
      expect(skeletonOf(found.libraryId!)).toEqual(corrected());
    },
  );

  // Why: many ways of sending a picture drop what it says beside its pixels.
  // Cut as a sheet, three small figures over one another are one drawing.
  it("of 16 drawings is one also when it lost its record", async () => {
    const { open, cut } = page();
    const whole = new Uint8Array(await (await givenAway(16)).arrayBuffer());
    const bare = new File(
      [new Uint8Array(withoutChunks(whole, "tEXt"))],
      "a.png",
    );
    const { news } = (await open(bare))!;
    expect(cut).not.toHaveBeenCalled();
    expect(news).toMatch(/^Imported .*Only its upper four poses were taken/);
  });

  // Why: 2:3 is what an image AI draws, and a program that enlarges makes it as
  // large as a character's file. Such a sheet has to become all 16.
  it.each(
    [
      [768, 768, 768, 768],
      [1024, 1024, 512, 512],
      [900, 900, 636, 636],
    ].flatMap((rows) =>
      [0.88, 0.92, 0.95, 0.97, 0.99].map((feet) => ({ rows, feet })),
    ),
  )(
    "is not a sheet of its size with rows of $rows and feet at $feet",
    async ({ rows, feet }) => {
      const { open, cut } = page();
      const image = blankImage(2048, 3072);
      let top = 0;
      for (const high of rows) {
        for (let y = top + high * 0.05; y < top + high * feet; y++) {
          for (let x = 0; x < 2048; x++) {
            // The middle third of each cell.
            const i = (Math.floor(y) * 2048 + x) * 4;
            if (Math.abs((x % 512) - 256) < 85) image.data.fill(255, i, i + 4);
          }
        }
        top += high;
      }
      const sheet = await pngOf(canvasOf(image));
      await open(new File([sheet], "sheet.png"));
      expect(cut).toHaveBeenCalledTimes(1);
    },
  );

  // Why: that correction was made on this device, after the file came here.
  it("goes with the skeleton that was corrected here since", async () => {
    const { open, skeletons, skeletonOf } = page();
    const file = await givenAway(4);
    const key = `sheet:${file.name}:${file.size}:${file.lastModified}`;
    keepSkeleton(key, corrected(-0.2), skeletons);
    const found = (await open(file))!;
    expect(skeletonOf(found.libraryId!)).toEqual(corrected(-0.2));
  });

  it("is nothing at all when the question for its name is called off", async () => {
    const { library, names, cut } = page();
    const figures = createPictureFigures({
      ...{ cutter: { cut }, library: () => Promise.resolve(library) },
      ...{ storage: null, say: () => {}, accept: () => Promise.resolve(null) },
    });
    const file = await givenAway(4);
    expect(await figures.open(file).load(() => {})).toBeNull();
    expect(await names()).toEqual([]);
  });
});

describe("a second picture", () => {
  // Why: two saves at the same time would both be "Guide 1", and the figure of
  // the one could go with the skeleton of the other.
  it("waits for the cut and the save of the first, and says so", async () => {
    const { open, names, cut, told, skeletons, skeletonOf } = page();
    let ready!: (cut: SheetAnalysis) => void;
    cut.mockReturnValueOnce(new Promise((done) => (ready = done)));
    keepSkeleton(KEY, corrected(), skeletons);
    const other = new File(["another"], "other.png", { lastModified: 8 });
    const [first, second] = [open(), open(other)];
    await settled();
    expect(told).toEqual(["The picture before this one comes first…"]);
    expect(cut).toHaveBeenCalledOnce();
    ready(cutOf(4));
    const [a, b] = await Promise.all([first, second]);
    expect([a!.name, b!.name]).toEqual(["Guide 1", "Guide 2"]);
    expect(await names()).toHaveLength(2);
    expect(skeletonOf(a!.libraryId!)).toEqual(corrected());
    expect(skeletonOf(b!.libraryId!)).toBeNull();
  });

  // Why: a page that is taken away before that loses the second one.
  it("is waited for by whoever wants to leave", async () => {
    const { open, names, figures } = page();
    await figures.idle();
    void open();
    void open(new File(["b"], "second.png", { lastModified: 2 }));
    await figures.idle();
    expect(await names()).toHaveLength(2);
  });

  it("comes also after one that failed", async () => {
    const { open, cut } = page();
    cut.mockRejectedValueOnce(new CutFailed("poses", "cell-crossed", "x", {}));
    const [first, second] = [open(), open()];
    await expect(first).rejects.toThrow();
    expect((await second)!.name).toBe("Guide 1");
  });

  it("says what became of the first", async () => {
    const { figures, said, store, open } = page();
    const { late } = figures.open(FILE);
    late!.found((await open())!);
    store.failNextWriteOf("frames.png");
    late!.found((await open())!);
    late!.found({ ...FIGURE, key: "file:x", name: "alone" });
    expect(said).toEqual([
      "Saved on this device: Guide 1. You find it in your characters.",
      "guard was not saved: no room. Open it again.",
      // Nobody chose another figure when several files are dropped at once.
      "alone is one figure alone, which is not saved. Open it by itself to see it.",
    ]);
  });

  // Why: of several that fail each has to be known by its name, the last one
  // too, which is told in another place.
  it("is named with the reason when it cannot be opened", async () => {
    const { figures, said, open, cut } = page();
    cut.mockRejectedValue(new CutFailed("poses", "cell-crossed", "x", {}));
    await expect(open()).rejects.toThrow(/^guard\.png was not opened: /);
    figures.open(FILE).late!.failed("guard.png was not opened: It is broken.");
    expect(said).toEqual(["guard.png was not opened: It is broken."]);
  });

  // Why: where the browser keeps nothing, whoever does as told opens the file
  // again and again.
  it("asks for another try only where that can help", async () => {
    const { cut } = page();
    const said: string[] = [];
    const figures = createPictureFigures({
      cutter: { cut },
      library: () => Promise.reject(new Error("This browser keeps nothing.")),
      ...{ storage: null, accept: readCharacterFile },
      say: (words) => void said.push(words),
      figureOf: () => Promise.resolve(FIGURE),
    });
    const { load, late } = figures.open(FILE);
    late!.found((await load(() => {}))!);
    expect(said).toEqual(["guard was not saved: This browser keeps nothing."]);
  });

  it("has one full stop after a reason that ends with one", async () => {
    const { figures, said, store } = page();
    vi.spyOn(store, "write").mockRejectedValue(new Error("The disk is full."));
    const { load, late } = figures.open(FILE);
    late!.found((await load(() => {}))!);
    expect(said).toEqual([
      "guard was not saved: The disk is full. Open it again.",
    ]);
  });
});
