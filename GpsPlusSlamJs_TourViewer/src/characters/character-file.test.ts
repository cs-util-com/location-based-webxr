// @vitest-environment jsdom
/**
 * Why these tests matter: the file is the only copy of a character outside
 * this device, and both pages that give one away must put all of it in and say
 * the same about it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { madeSkeleton } from "../test-support/made-skeleton.js";
import { memoryStorage } from "../test-support/memory-storage.js";
import { characterFile, giveCharacterFile } from "./character-file.js";
import { inspectExchange, TEXT_KEY } from "./character-exchange.js";
import { createCharacterLibrary } from "./character-library.js";
import { canvasOf, pngOf } from "./maker-preview.js";
import { readChunks, readTextChunk } from "./png-text.js";
import { blankImage } from "./rgba-image.js";
import { memoryLibraryStore } from "./test-support/memory-library-store.js";
import {
  installPixelCanvas,
  pixelsOfPng,
} from "./test-support/pixel-canvas.js";

installPixelCanvas();

const picture = (w: number, h: number) => pngOf(canvasOf(blankImage(w, h)));
async function withOne() {
  const store = memoryLibraryStore();
  const library = createCharacterLibrary(store, undefined, memoryStorage());
  const action = { size: 0.9, picture: await picture(512, 512) };
  const rec = await library.save({
    ...{ name: "Pip", steady: true, describedAs: "a fox" },
    ...{ frames: await picture(2048, 1024), image: await picture(512, 1024) },
    bottom: { sizes: [1, null, 0.8, 1], picture: await picture(2048, 1024) },
    actions: [action, null, null, null, null, null, null, action],
    skeleton: madeSkeleton(),
  });
  return { store, library, rec };
}
const told: [string, boolean?][] = [];
const toast = (words: string, isError?: boolean) =>
  void told.push(isError ? [words, true] : [words]);
let isPhone = false;
const click = vi
  .spyOn(HTMLAnchorElement.prototype, "click")
  .mockImplementation(() => {});

beforeEach(() => {
  told.length = 0;
  click.mockClear();
  isPhone = false;
  vi.stubGlobal("matchMedia", () => ({ matches: isPhone }));
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
});
afterEach(() => vi.unstubAllGlobals());

describe("the file of a character", () => {
  it("has its rows, its drawings, its name and its skeleton", async () => {
    const { library, rec } = await withOne();
    const { file, isRowLost } = await characterFile(library, rec.libraryId);
    const info = inspectExchange(
      new Uint8Array(await file.arrayBuffer()),
      file.type,
    );
    expect(isRowLost).toBe(false);
    expect(info.name).toBe("Pip");
    expect(info.bottom?.sizes).toEqual([1, null, 0.8, 1]);
    expect(info.actions?.filter((size) => size !== null)).toEqual([0.9, 0.9]);
    expect(info.skeleton).toEqual(madeSkeleton());
  });

  // Why: what somebody left out must not go to others, neither to be seen in
  // the picture nor to be taken in again.
  it("has nothing of a drawing that was left out", async () => {
    const library = createCharacterLibrary(
      ...[memoryLibraryStore(), undefined, memoryStorage()],
    );
    const drawn = (w: number) => {
      const img = blankImage(w, w / (w > 512 ? 2 : 1));
      img.data.fill(255);
      return pngOf(canvasOf(img));
    };
    const action = { size: 1, picture: await drawn(512) };
    const { libraryId } = await library.save({
      ...{ name: "Pip", steady: true, describedAs: "" },
      ...{ frames: await drawn(2048), image: action.picture },
      bottom: { sizes: [1, 1, 1, 1], picture: await drawn(2048) },
      actions: Array<typeof action>(8).fill(action),
    });
    for (const index of [5, 9]) await library.leaveOut(libraryId, index, true);
    const { file } = await characterFile(library, libraryId);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { data, width } = pixelsOfPng(bytes);
    const alphaAt = (x: number, y: number) => data[(y * width + x) * 4 + 3];
    const lower = [0, 1, 2, 3].map((i) => alphaAt(512 * i + 511, 1500));
    expect(lower).toEqual([255, 0, 255, 255]);
    const below = [0, 1, 2, 3].map((i) => alphaAt(512 * i, 2100));
    expect(below).toEqual([255, 0, 255, 255]);
    const text = readTextChunk(readChunks(bytes), TEXT_KEY)!;
    expect(JSON.parse(text)).toMatchObject({ bottomRow: [1, null, 1, 1] });
    expect(text).not.toContain("leftOut");
  });

  it("is downloaded, and how to send it is said", async () => {
    const { library, rec } = await withOne();
    await giveCharacterFile(() => Promise.resolve(library), rec, toast);
    expect(click).toHaveBeenCalledOnce();
    expect(told).toEqual([
      [expect.stringMatching(/^Pip saved as a file.*not as a photo/)],
    ]);
  });

  // Why: words that it is saved, after a share that was closed, are not true.
  it("says nothing when the share sheet was closed", async () => {
    const { library, rec } = await withOne();
    isPhone = true;
    vi.stubGlobal("navigator", {
      canShare: () => true,
      share: () => Promise.reject(new DOMException("", "AbortError")),
    });
    await giveCharacterFile(() => Promise.resolve(library), rec, toast);
    expect(told).toEqual([]);
    expect(click).not.toHaveBeenCalled();
  });

  it("says that a row is missing, and why no file could be made", async () => {
    const { store, library, rec } = await withOne();
    store.files.delete(`${rec.libraryId}/bottom.png`);
    await giveCharacterFile(() => Promise.resolve(library), rec, toast);
    await library.remove(rec.libraryId);
    await giveCharacterFile(() => Promise.resolve(library), rec, toast);
    expect(told).toEqual([
      [expect.stringContaining("its lower row is missing"), true],
      [expect.stringContaining("no longer on this device"), true],
    ]);
  });
});
