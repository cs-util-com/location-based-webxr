// @vitest-environment jsdom
/**
 * Why these tests matter: who mends a drawing of a character has put hours
 * into its points and has no other copy of it. Whatever fails on the way, the
 * character is there afterwards, once, with its name and its points.
 */
import { describe, expect, it, vi } from "vitest";

import { characterFile } from "../../characters/character-file";
import { readCharacterFile } from "../../characters/character-import";
import { createCharacterLibrary } from "../../characters/character-library";
import { canvasOf } from "../../characters/maker-preview";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { memoryLibraryStore } from "../../characters/test-support/memory-library-store";
import {
  installPixelCanvas,
  pixelsOfPng,
} from "../../characters/test-support/pixel-canvas";
import { cutOf } from "../../test-support/made-cut";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { memoryStorage } from "../../test-support/memory-storage";
import {
  keepSkeleton,
  keptSkeleton,
  savedFigure,
} from "../../theater/kept-skeleton";
import type { Skeleton } from "../../theater/skeleton";
import type { DrawnFigureSheet } from "./figure-drawings";
import { createPictureFigures } from "./picture-figures";

installPixelCanvas();

const BACK = 4;
const STEP = 5;
/** The figure is 20 high. A back reaches 20 above its head. */
function figureWith(hasBack: boolean): DrawnFigureSheet {
  const height = hasBack ? 40 : 20;
  const data = new Uint8ClampedArray(10 * height * 4);
  data.fill(255, 10 * (height - 20) * 4);
  const idle = canvasOf({ width: 10, height, data });
  return {
    ...{ sheet: { pictures: { idle } }, sure: "neck" },
  } as unknown as DrawnFigureSheet;
}
const handAt = (y: number, x = -0.1): Skeleton => ({
  ...madeSkeleton(),
  points: { ...madeSkeleton().points, handR: [x, y] },
});
/** In the picture with the back, and on the same pixel without it. */
const [WITH, WITHOUT] = [handAt(0.75), handAt(0.5, -0.2)];
const handOf = (skeleton: Skeleton | null) => skeleton?.points.handR;

function pageOn(store = memoryLibraryStore(), skeletons = memoryStorage()) {
  const library = createCharacterLibrary(store, undefined, skeletons);
  const figures = createPictureFigures({
    cutter: { cut: () => Promise.resolve(cutOf(16)) },
    library: () => Promise.resolve(library),
    ...{ storage: skeletons, accept: readCharacterFile, say: () => {} },
    figureOf: ({ bottom, leftOut = [] }) =>
      Promise.resolve(figureWith(!!bottom && !leftOut.includes(BACK))),
    savedFigureOf: (_id, leftOut) =>
      Promise.resolve(figureWith(!leftOut.includes(BACK))),
  });
  return {
    ...{ store, skeletons, library, figures },
    all: async () => (await library.list()).entries,
    skeletonOf: (id: string) => keptSkeleton(savedFigure(id), skeletons),
  };
}
type Page = ReturnType<typeof pageOn>;

/** A page with a sheet of 16 that has a name and a corrected hand. */
async function rita(skeleton: Skeleton | null = WITH) {
  const page = pageOn();
  const file = new File(["a sheet"], "guard.png");
  const found = (await page.figures.open(file).load(() => {}))!;
  const libraryId = found.libraryId!;
  await page.library.rename(libraryId, "Rita");
  keepSkeleton(savedFigure(libraryId), skeleton, page.skeletons);
  const [record] = await page.all();
  return { ...page, libraryId, record: record! };
}
async function bytesOf({ store }: Page, id: string) {
  const files = ["frames.png", "bottom.png", "action-1.png", "image.png"];
  const all = files.map(async (file) => {
    const blob = await store.read(id, file as "frames.png");
    return Buffer.from(await blob!.arrayBuffer()).toString("base64");
  });
  return Promise.all(all);
}
/** How the sheet talks, and where its first drawing was before. */
const STEADY = { talk: "steady", before: cutOf(16).first } as const;
const settled = () => new Promise((done) => setTimeout(done, 20));
/** Another cut, whose mouths are of another red. */
function otherCut(poses: 4 | 8 | 16 = 16, h = 8): SheetAnalysis {
  const cut = cutOf(poses, h);
  for (const { data } of [...cut.frames, ...cut.steadyFrames]) {
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) data[i + 1] = 77;
  }
  return cut;
}

describe("a drawing that is left out", () => {
  it("is taken in again with the same bytes and the same points", async () => {
    const page = await rita();
    const { figures, libraryId, skeletonOf } = page;
    const before = await bytesOf(page, libraryId);
    const which = { libraryId, index: BACK };
    const out = await figures.leaveOut({
      ...{ ...which, skeleton: WITH, isOut: true },
    });
    expect(out.rec.bottomRow![0]).toBeNull();
    expect(out.figure!.sheet.pictures.idle.height).toBe(20);
    expect(handOf(skeletonOf(libraryId))).toEqual([-0.2, 0.5]);
    // Another visit: only what is on the device counts.
    const later = pageOn(page.store, page.skeletons);
    const skeleton = later.skeletonOf(libraryId);
    const back = await later.figures.leaveOut({
      ...{ ...which, skeleton, isOut: false },
    });
    expect(back.rec).toEqual(page.record);
    expect(handOf(skeletonOf(libraryId))).toEqual([-0.1, 0.75]);
    expect(await bytesOf(page, libraryId)).toEqual(before);
  });

  it("leaves the points alone when the edge does not come from it", async () => {
    const { figures, libraryId, skeletonOf } = await rita();
    for (const index of [STEP, 8]) {
      const { figure } = await figures.leaveOut({
        ...{ libraryId, index, skeleton: WITH, isOut: true },
      });
      expect(figure === null).toBe(index === STEP);
      expect(skeletonOf(libraryId)).toEqual(WITH);
    }
  });

  it("changes nothing when the record cannot be written", async () => {
    const { figures, libraryId, skeletonOf, store, record, all } = await rita();
    store.failNextWriteOf("character.json");
    const work = figures.leaveOut({
      ...{ libraryId, index: BACK, skeleton: WITH, isOut: true },
    });
    await expect(work).rejects.toThrow("no room");
    expect(await all()).toEqual([record]);
    expect(skeletonOf(libraryId)).toEqual(WITH);
  });

  // Why: the page saves what is on the canvas after it wrote the mark. Two
  // taps, one after the other, must not mix up which edge a point belongs to.
  it("and one tapped before it is ready both come out right", async () => {
    const { figures, libraryId, skeletonOf, all } = await rita();
    const which = { libraryId, index: BACK, skeleton: WITH };
    await Promise.all([
      figures.leaveOut({ ...which, isOut: true }),
      figures.leaveOut({ ...which, index: STEP, isOut: true }),
    ]);
    expect((await all())[0]!.bottomRow!.slice(0, 2)).toEqual([null, null]);
    expect(handOf(skeletonOf(libraryId))).toEqual([-0.2, 0.5]);
  });
});

describe("a new cut of a character", () => {
  it("has its name, its time, its marks and its points, and is there alone", async () => {
    const page = await rita();
    const { figures, libraryId, record, all, skeletonOf, library } = page;
    await library.leaveOut(libraryId, STEP, true);
    const found = await figures.recut({
      ...{
        libraryId,
        skeleton: WITH,
        cut: otherCut(),
        ...STEADY,
        talk: "drawn",
      },
    });
    const [now, ...others] = await all();
    expect(others).toEqual([]);
    expect(now!.libraryId).not.toBe(libraryId);
    expect(now).toMatchObject({
      ...{ name: "Rita", autoName: false, steady: false },
      ...{
        createdAtIso: record.createdAtIso,
        leftOut: record
          .actions!.concat([0, 0, 0, 0])
          .map((_, i) => (i === 1 ? 1 : null)),
      },
    });
    expect(now!.bottomRow).toEqual([1, null, 1, 1]);
    expect(skeletonOf(now!.libraryId)).toEqual(WITH);
    expect(skeletonOf(libraryId)).toBeNull();
    expect(found).toMatchObject({
      ...{ name: "Rita", libraryId: now!.libraryId, skeleton: WITH },
      replaces: { key: savedFigure(libraryId), isStillThere: false },
    });
    // As drawn: not the mouths of the steady body.
    const { frames } = await library.files(now!.libraryId);
    const { data } = pixelsOfPng(new Uint8Array(await frames.arrayBuffer()));
    expect([...data.slice((6 * 16 + 1) * 4, (6 * 16 + 1) * 4 + 2)]).toEqual([
      10, 77,
    ]);
  });

  it("without a back carries the points to the other edge", async () => {
    const { figures, libraryId, all, skeletonOf } = await rita();
    await figures.recut({
      ...{ libraryId, skeleton: WITH, cut: otherCut(4), ...STEADY },
    });
    const [now] = await all();
    expect(now!.bottomRow).toBeUndefined();
    expect(handOf(skeletonOf(now!.libraryId))).toEqual([-0.2, 0.5]);
  });

  // Why: a sheet whose last rows are not found any more is still a character.
  // The mark of a drawing that is gone must not stand in the way of its save.
  it("goes without a drawing that was left out and is not in it", async () => {
    const { figures, libraryId, all } = await rita();
    const which = { libraryId, skeleton: WITH };
    await figures.leaveOut({ ...which, index: 8, isOut: true });
    await figures.leaveOut({ ...which, index: STEP, isOut: true });
    await figures.recut({ ...which, cut: otherCut(8), ...STEADY });
    const [now] = await all();
    expect(now!.actions).toBeUndefined();
    expect(now!.bottomRow).toEqual([1, null, 1, 1]);
    expect(now!.leftOut!.filter((size) => size !== null)).toEqual([1]);
  });

  it("follows a back that was left out just before it", async () => {
    const { figures, libraryId, all, skeletonOf } = await rita();
    const which = { libraryId, skeleton: WITH };
    await Promise.all([
      figures.leaveOut({ ...which, index: BACK, isOut: true }),
      figures.recut({ ...which, cut: otherCut(), ...STEADY }),
    ]);
    const [now] = await all();
    expect(now!.bottomRow![0]).toBeNull();
    expect(handOf(skeletonOf(now!.libraryId))).toEqual([-0.2, 0.5]);
  });

  // Why: a plume that the cut brings back is a new crown, and not a taller body.
  it("leaves a point on its pixel when the drawing has another edge", async () => {
    const { figures, libraryId, all, skeletonOf } = await rita();
    const first = { x0: 0, x1: 9, y0: 0, y1: 19 };
    const found = await figures.recut({
      ...{ libraryId, skeleton: WITH, cut: { ...otherCut(), first } },
      ...{ ...STEADY, before: { ...first, y0: 10 } },
    });
    const [now] = await all();
    // Half way between the crown of before, at 0.75, and the feet.
    expect(handOf(skeletonOf(now!.libraryId))![1]).toBeCloseTo(0.875, 9);
    expect(handOf(found.skeleton!)![1]).toBeCloseTo(0.875, 9);
    expect(found.replaces!.rest).toMatchObject({ crown: 0.75, feet: 1 });
  });

  // Why: the save takes seconds, and who waits goes on correcting.
  it("has a point that was corrected while it was saved", async () => {
    const page = await rita();
    const { figures, libraryId, all, skeletonOf, store } = page;
    const write = store.write.bind(store);
    vi.spyOn(store, "write").mockImplementation((id, file, blob) => {
      if (file === "image.png") figures.keep(savedFigure(libraryId), WITHOUT);
      return write(id, file, blob);
    });
    const found = await figures.recut({
      ...{ libraryId, skeleton: WITH, cut: otherCut(), ...STEADY },
    });
    const [now] = await all();
    expect(skeletonOf(now!.libraryId)).toEqual(WITHOUT);
    expect(found.skeleton).toEqual(WITHOUT);
    expect(skeletonOf(libraryId)).toBeNull();
  });

  // Why: the small storage has room for one skeleton only. The old one goes
  // when the new character is there, and then the points fit.
  it("has its points also when they find room only after the old one went", async () => {
    const { figures, libraryId, skeletons, all, skeletonOf } = await rita();
    const write = skeletons.setItem.bind(skeletons);
    skeletons.setItem = (key, value) => {
      const has = [...skeletons.all.keys()];
      if (has.some((one) => one !== key)) throw new DOMException("full");
      write(key, value);
    };
    const { news } = await figures.recut({
      ...{ libraryId, skeleton: WITH, cut: otherCut(), ...STEADY },
    });
    const [now] = await all();
    expect(skeletonOf(now!.libraryId)).toEqual(WITH);
    expect(news).toBe("Saved with the new cut: Rita");
  });

  const files = [
    ...["frames.png", "bottom.png"],
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `action-${n}.png`),
    ...["image.png", "character.json"],
  ];
  it.each(files)(
    "leaves the old one whole when the page closes at %s",
    async (at) => {
      const page = await rita();
      page.store.closeAtWriteOf(at);
      void page.figures.recut({
        ...{ libraryId: page.libraryId, skeleton: WITH },
        ...{ cut: otherCut(), ...STEADY },
      });
      await settled();
      const later = pageOn(page.store, page.skeletons);
      expect(await later.all()).toEqual([page.record]);
      expect(later.skeletonOf(page.libraryId)).toEqual(WITH);
    },
  );

  it.each(files)(
    "leaves the old one as it was when %s cannot be written",
    async (at) => {
      const page = await rita();
      const { libraryId, store, record, all, skeletonOf, figures } = page;
      const before = await bytesOf(page, libraryId);
      const which = { libraryId, skeleton: WITH };
      const again = () =>
        figures.recut({ ...which, cut: otherCut(), ...STEADY });
      store.failNextWriteOf(at);
      await expect(again()).rejects.toThrow("no room");
      expect(await all()).toEqual([record]);
      expect(await bytesOf(page, libraryId)).toEqual(before);
      expect(skeletonOf(libraryId)).toEqual(WITH);
      // The next try has all that it needs.
      await again();
      expect((await all()).map(({ name }) => name)).toEqual(["Rita"]);
    },
  );

  it("says so when the old one cannot be removed, which keeps its points", async () => {
    const page = await rita();
    const { figures, libraryId, store, all, skeletonOf } = page;
    vi.spyOn(store, "remove").mockRejectedValueOnce(new Error("in use"));
    const { news, replaces } = await figures.recut({
      ...{ libraryId, skeleton: WITH, cut: otherCut(), ...STEADY },
    });
    expect(news).toContain("still there");
    expect(replaces!.isStillThere).toBe(true);
    expect(await all()).toHaveLength(2);
    expect(skeletonOf(libraryId)).toEqual(WITH);
  });

  it("does not bring back one that was deleted meanwhile", async () => {
    const { figures, libraryId, library, all } = await rita();
    await library.remove(libraryId);
    const work = figures.recut({
      ...{ libraryId, skeleton: WITH, cut: otherCut(), ...STEADY },
    });
    await expect(work).rejects.toThrow("no longer");
    expect(await all()).toEqual([]);
  });

  it("is given away as one without the drawing that is left out", async () => {
    const { figures, libraryId, library, all, skeletonOf } = await rita();
    const which = { libraryId, skeleton: WITH };
    await figures.leaveOut({ ...which, index: BACK, isOut: true });
    // As large as a file has to have them.
    const cut = otherCut(16, 1024);
    const moved = skeletonOf(libraryId);
    await figures.recut({
      libraryId,
      skeleton: moved,
      cut,
      talk: "steady",
      before: cut.first,
    });
    const [now] = await all();
    const { file } = await characterFile(library, now!.libraryId);
    const { skeleton, bottom } = await readCharacterFile(file);
    expect(bottom!.sizes[0]).toBeNull();
    expect(handOf(skeleton ?? null)).toEqual([-0.2, 0.5]);
  });
});
