// @vitest-environment jsdom
/**
 * "Import character..." as one flow for the maker and the editor: refused
 * in words, a name asked for where none came with the file, cancelled.
 *
 * Why these tests matter: the maker and the tour editor both import with
 * this flow; a refusal said nowhere, or a question that never resolves,
 * would leave a press with no outcome in either place.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  exchangeBytes,
  ImportRefusal,
  inspectExchange,
} from "./character-exchange.js";
import type { CharacterRecord } from "./character-record.js";
import {
  createImportFlow,
  IMPORT_MAX_BYTES,
  readCharacterFile,
  type AcceptedCharacter,
} from "./character-import.js";
import { actionSizes, type CharacterActions } from "./character-library.js";
import { stackRows } from "./character-rows.js";
import { readChunks } from "./png-text.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import {
  installPixelCanvas,
  pixelsOfPng,
  pngOfPixels,
} from "./test-support/pixel-canvas.js";
import { withLowerRowChunk } from "./test-support/png-file.js";

installPixelCanvas();

Element.prototype.scrollIntoView = function () {};
URL.createObjectURL = () => "blob:x";
URL.revokeObjectURL = () => {};

const picture = () => new Blob([new Uint8Array(8)], { type: "image/png" });
const character = (name: string): AcceptedCharacter => ({
  name,
  steady: true,
  describedAs: "",
  note: "",
  framesBlob: picture(),
  imageBlob: picture(),
});

function setup(read: (file: Blob) => Promise<AcceptedCharacter>) {
  document.body.innerHTML =
    '<div id="e" hidden></div><div id="a" hidden></div>';
  const errBox = document.getElementById("e") as HTMLElement;
  const askBox = document.getElementById("a") as HTMLElement;
  const toast = vi.fn();
  const chooseAgain = vi.fn();
  const phases: string[] = [];
  const flow = createImportFlow({
    errBox,
    askBox,
    chooseAgain,
    toast,
    read,
    during: (phase, work) => {
      phases.push(`${phase} start`);
      return work().finally(() => phases.push(`${phase} end`));
    },
  });
  return { errBox, askBox, toast, chooseAgain, flow, phases };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("createImportFlow", () => {
  it("a refusal draws its card and its toast, and resolves to nothing", async () => {
    const s = setup(() =>
      Promise.reject(new ImportRefusal("This is not a character", "No poses.")),
    );
    expect(await s.flow(picture())).toBeNull();
    expect(s.errBox.hidden).toBe(false);
    expect(s.errBox.textContent).toContain("This is not a character");
    expect(s.errBox.textContent).toContain("No poses.");
    expect(s.toast).toHaveBeenCalledWith(
      "Not imported: this is not a character",
      true,
    );
    s.errBox.querySelector<HTMLButtonElement>("[data-again]")?.click();
    expect(s.chooseAgain).toHaveBeenCalledOnce();
    s.errBox.querySelector<HTMLButtonElement>("[data-dismiss]")?.click();
    expect(s.errBox.hidden).toBe(true);
  });

  it("an unexpected error is still refused in words", async () => {
    const s = setup(() => Promise.reject(new Error("boom")));
    expect(await s.flow(picture())).toBeNull();
    expect(s.errBox.textContent).toContain("This file did not work");
  });

  it("escapes what it draws", async () => {
    const s = setup(() =>
      Promise.reject(new ImportRefusal("<b>x</b>", "<i>y</i>")),
    );
    await s.flow(picture());
    expect(s.errBox.querySelector("b, i")).toBeNull();
  });

  it("a named file is accepted at once", async () => {
    const s = setup(() => Promise.resolve(character("Rita")));
    expect((await s.flow(picture()))?.name).toBe("Rita");
    expect(s.askBox.hidden).toBe(true);
  });

  it("a file without a name asks for one, refuses an empty name, keeps the given one", async () => {
    const s = setup(() => Promise.resolve(character("")));
    const out = s.flow(picture());
    await tick();
    expect(s.askBox.hidden).toBe(false);
    const input = s.askBox.querySelector<HTMLInputElement>("[data-name]");
    const keep = s.askBox.querySelector<HTMLButtonElement>("[data-keep]");
    keep?.click();
    expect(s.askBox.querySelector<HTMLElement>("[data-msg]")?.hidden).toBe(
      false,
    );
    if (input) input.value = "  Max  ";
    keep?.click();
    expect((await out)?.name).toBe("Max");
    expect(s.askBox.hidden).toBe(true);
  });

  // Why this test matters: said after somebody typed the name, "its name could
  // not be read" sounds as if that name were lost. The lower row is, and who
  // hears of it before "Import it" can still ask for the original file.
  it("says of a file without a name what is missing, before it is taken", async () => {
    const whyNameless = "Its name could not be read.";
    const note = "Its lower row is missing.";
    const s = setup(() =>
      Promise.resolve({ ...character(""), whyNameless, note }),
    );
    const out = s.flow(picture());
    await tick();
    expect(s.askBox.textContent).toContain(whyNameless);
    expect(s.askBox.textContent).toContain(note);
    s.askBox.querySelector<HTMLInputElement>("[data-name]")!.value = "Max";
    s.askBox.querySelector<HTMLButtonElement>("[data-keep]")?.click();
    expect(await out).toMatchObject({ name: "Max", note });
  });

  it("Cancel imports nothing and says so", async () => {
    const s = setup(() => Promise.resolve(character("")));
    const out = s.flow(picture());
    await tick();
    s.askBox.querySelector<HTMLButtonElement>("[data-cancel]")?.click();
    expect(await out).toBeNull();
    expect(s.toast).toHaveBeenCalledWith("Not imported");
  });

  it("a second file cancels the open question", async () => {
    const s = setup(() => Promise.resolve(character("")));
    const first = s.flow(picture());
    await tick();
    void s.flow(picture());
    expect(await first).toBeNull();
  });
});

describe("the name question's own state", () => {
  // Why: the button said "Reading the file..." for as long as the name
  // question stood open, so the page claimed to be reading while it was
  // waiting for the author. The question is a phase of its own.
  it("reading and asking are separate phases, in that order", async () => {
    const s = setup(() => Promise.resolve(character("")));
    const out = s.flow(picture());
    await tick();
    expect(s.phases).toEqual(["reading start", "reading end", "asking start"]);
    s.askBox.querySelector<HTMLInputElement>("[data-name]")!.value = "Rita";
    s.askBox.querySelector<HTMLButtonElement>("[data-keep]")?.click();
    expect((await out)?.name).toBe("Rita");
    expect(s.phases.at(-1)).toBe("asking end");
  });

  // Why: a named file asks nothing, so no asking phase may show.
  it("a named file has only the reading phase", async () => {
    const s = setup(() => Promise.resolve(character("Max")));
    await s.flow(picture());
    expect(s.phases).toEqual(["reading start", "reading end"]);
  });

  // Why: the list or the maker's library may close while the question
  // stands; the question must settle then, or the Import button stays
  // disabled for good.
  it("cancel settles an open question with nothing, quietly", async () => {
    const s = setup(() => Promise.resolve(character("")));
    const out = s.flow(picture());
    await tick();
    s.flow.cancel();
    expect(await out).toBeNull();
    expect(s.askBox.hidden).toBe(true);
    expect(s.toast).not.toHaveBeenCalled();
    expect(s.phases.at(-1)).toBe("asking end");
    // nothing open: a cancel changes nothing
    s.flow.cancel();
  });
});

describe("readCharacterFile", () => {
  // Why: an exchange file has a largest size, even with no compression at
  // all. A larger file is refused by its size, before it is read into memory
  // whole.
  it("refuses a file larger than an exchange file can be, without reading it", async () => {
    const arrayBuffer = vi.fn();
    const big = {
      size: IMPORT_MAX_BYTES + 1,
      type: "image/png",
      arrayBuffer,
    } as unknown as Blob;
    await expect(readCharacterFile(big)).rejects.toBeInstanceOf(ImportRefusal);
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  // Why: the cap must leave room for any real exchange file.
  it("the cap is above the largest exchange file", () => {
    const rawRgba = 2048 * 3072 * 4 + 3072; // one filter byte per row
    expect(IMPORT_MAX_BYTES).toBeGreaterThan(rawRgba * 1.01 + 64 * 1024);
  });
});

/** A row of four figures, each of its own colour and with its own soft edge;
 *  the cells of `without` are empty. */
function rowOf(colour: number, without: readonly number[] = []): RgbaImage {
  const img = blankImage(2048, 1024);
  for (let k = 0; k < 4; k++) {
    if (without.includes(k)) continue;
    for (let y = 60 + k; y < 983; y++) {
      for (let x = k * 512 + 150; x < k * 512 + 350; x++) {
        const alpha = x === k * 512 + 150 ? 90 + k : 255;
        img.data.set([colour + k, 60, 20, alpha], (y * 2048 + x) * 4);
      }
    }
  }
  return img;
}
/** What stands in each cell, row by row: the colour of its figure, or null. */
function coloursIn(img: RgbaImage): (number | null)[] {
  const found: (number | null)[] = [];
  for (let y = 0; y < img.height; y += 1024) {
    for (let x = 0; x < img.width; x += 512) {
      const seen = new Set<number>();
      for (let i = 0; i < 1024 * 512; i++) {
        const p = ((y + (i >> 9)) * img.width + x + (i & 511)) * 4;
        if (img.data[p + 3]! > 0) seen.add(img.data[p]!);
      }
      expect(seen.size).toBeLessThan(2);
      found.push([...seen][0] ?? null);
    }
  }
  return found;
}
const fileOf = (bytes: Uint8Array): Blob =>
  new Blob([new Uint8Array(bytes)], { type: "image/png" });
const bytesOf = async (blob: Blob): Promise<Uint8Array> =>
  new Uint8Array(await blob.arrayBuffer());
/** By `Buffer`: `toEqual` walks eight million pixels one by one. */
const areSame = (a: ArrayBufferView, b: ArrayBufferView): boolean => {
  const [x, y] = [a, b].map((v) =>
    Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  );
  return x!.equals(y!);
};
const pictureOf = async (blob: Blob): Promise<RgbaImage> =>
  pixelsOfPng(await bytesOf(blob));

describe("a character file there and back", () => {
  const record: CharacterRecord = {
    ...{ format: 1, libraryId: "c1", name: "Pip", autoName: false },
    ...{ createdAtIso: "2026-11-10T08:00:00.000Z", steady: false },
    ...{ describedAs: "", tool: "character maker" },
  };
  const upper = rowOf(10);
  const upperPng = pngOfPixels(upper);
  const saved = async (lower: RgbaImage, bottomRow: (number | null)[]) =>
    exchangeBytes(
      await bytesOf(
        await stackRows(fileOf(upperPng), fileOf(pngOfPixels(lower))),
      ),
      { ...record, bottomRow },
    );

  // Why this test matters: who looks at the file sees all that is in it, and
  // who opens it gets the same eight, each in its place.
  it("shows eight figures in its picture and gives them back", async () => {
    const lower = rowOf(50);
    const sizes = [1, 0.9, 0.8, 1];
    const file = await saved(lower, sizes);
    const picture = pixelsOfPng(file);
    expect([picture.width, picture.height]).toEqual([2048, 2048]);
    expect(coloursIn(picture)).toEqual([10, 11, 12, 13, 50, 51, 52, 53]);

    const taken = await readCharacterFile(fileOf(file));
    expect([taken.name, taken.note]).toEqual(["Pip", ""]);
    expect(taken.bottom?.sizes).toEqual(sizes);
    // The library keeps two pictures of one row, to the last soft pixel.
    expect(areSame((await pictureOf(taken.framesBlob)).data, upper.data)).toBe(
      true,
    );
    expect(
      areSame((await pictureOf(taken.bottom!.picture)).data, lower.data),
    ).toBe(true);
    expect(coloursIn(await pictureOf(taken.imageBlob))).toEqual([10]);
  });

  // Why this test matters: an empty cell is a drawing that the author did not
  // want. It is no fault of the file, and not a figure somewhere else.
  it("leaves the cell of a drawing empty that was left out", async () => {
    const file = await saved(rowOf(50, [1]), [1, null, 0.8, 1]);
    const eight = [10, 11, 12, 13, 50, null, 52, 53];
    expect(coloursIn(pixelsOfPng(file))).toEqual(eight);
    const { bottom } = await readCharacterFile(fileOf(file));
    expect(bottom?.sizes).toEqual([1, null, 0.8, 1]);
    expect(coloursIn(await pictureOf(bottom!.picture))).toEqual(eight.slice(4));
  });

  // Why this test matters: a tour is made with the four poses, and whoever
  // loads it would get a second row of drawings that nothing there reads.
  it("opens a file with the lower row in a chunk, and takes the chunk out", async () => {
    const lower = pngOfPixels(rowOf(50));
    const bottomRow = [1, 1, 0.8, 1];
    // The record with a row, as it stands in such a file.
    const told = exchangeBytes(pngOfPixels(blankImage(2048, 2048)), {
      ...record,
      bottomRow,
    });
    const text = readChunks(told).find((c) => c.type === "tEXt")!;
    const sheet = new Uint8Array([
      ...upperPng.subarray(0, -12),
      ...told.subarray(text.start, text.start + 12 + text.data.length),
      ...upperPng.subarray(-12),
    ]);
    const taken = await readCharacterFile(
      fileOf(withLowerRowChunk(sheet, lower)),
    );
    expect([taken.name, taken.note]).toEqual(["Pip", ""]);
    expect(areSame(await bytesOf(taken.framesBlob), sheet)).toBe(true);
    expect(taken.bottom?.sizes).toEqual(bottomRow);
    expect(areSame(await bytesOf(taken.bottom!.picture), lower)).toBe(true);
  });

  // Why this test matters: a character of one row is a file as it always was,
  // and its picture is not written anew.
  it("keeps a file without a lower row byte for byte", async () => {
    const plain = exchangeBytes(upperPng, record);
    const taken = await readCharacterFile(fileOf(plain));
    expect(areSame(await bytesOf(taken.framesBlob), plain)).toBe(true);
    expect([taken.note, taken.bottom]).toEqual(["", undefined]);
    expect(inspectExchange(plain, "image/png").isTall).toBe(false);
  });

  // Why this test matters: a messenger that drops the record leaves the
  // picture. The four upper poses are a whole character, and the person has
  // to hear why the back is not there, though the picture shows one.
  it("takes the upper four of a tall picture without its record", async () => {
    const both = await stackRows(
      fileOf(upperPng),
      fileOf(pngOfPixels(rowOf(50))),
    );
    const taken = await readCharacterFile(both);
    expect(taken.bottom).toBeUndefined();
    expect(taken.note).toContain("upper four poses");
    expect(areSame((await pictureOf(taken.framesBlob)).data, upper.data)).toBe(
      true,
    );
  });

  // Why this test matters: each half is a row of its own. A fault in the lower
  // one is as much a fault as one in the upper, and it is refused, not lost.
  it("refuses a tall file with a fault in either half", async () => {
    const refused = async (lower: RgbaImage, sizes: (number | null)[]) =>
      readCharacterFile(fileOf(await saved(lower, sizes))).then(
        () => "taken",
        (e: unknown) => (e as ImportRefusal).title,
      );
    // A figure that the record tells of is not there.
    expect(await refused(rowOf(50, [1]), [1, 1, 1, 1])).toBe(
      "This is not a character sheet",
    );
    const opaque = blankImage(2048, 1024);
    opaque.data.fill(255);
    expect(await refused(opaque, [1, 1, 1, 1])).toBe(
      "This copy lost its transparency",
    );
    // Something is where the upper row should be, but it is no row of four.
    const bytes = await bytesOf(
      await stackRows(
        fileOf(pngOfPixels(rowOf(10, [2]))),
        fileOf(pngOfPixels(rowOf(50))),
      ),
    );
    await expect(readCharacterFile(fileOf(bytes))).rejects.toMatchObject({
      title: "This is not a character sheet",
    });
  });

  /** The eight drawings below, each of its own colour, without the fourth. */
  const actions: CharacterActions = [80, 81, 82, 0, 84, 85, 86, 87].map((c) => {
    if (c === 0) return null;
    const img = blankImage(512, 512);
    // Lying: as wide as the frame allows, and low.
    for (let y = 420; y < 492; y++) {
      for (let x = 20; x < 492; x++) {
        img.data.set([c, 60, 20, x === 20 ? 90 : 255], (y * 512 + x) * 4);
      }
    }
    return { size: c === 82 ? 0.7 : 1, picture: fileOf(pngOfPixels(img)) };
  });
  const sixteen = async (bottomRow?: (number | null)[]) => {
    const lower = bottomRow && fileOf(pngOfPixels(rowOf(50)));
    const all = await stackRows(fileOf(upperPng), lower, actions);
    return exchangeBytes(await bytesOf(all), {
      ...record,
      ...(bottomRow && { bottomRow }),
      ...actionSizes(actions),
    });
  };

  // Why this test matters: the same for a sheet of 16. Whoever looks at the
  // picture sees all that is in it, and each drawing comes back to the pixel.
  it("shows the eight drawings below in its picture and gives them back", async () => {
    const file = await sixteen([1, 1, 1, 1]);
    const picture = pixelsOfPng(file);
    expect([picture.width, picture.height]).toEqual([2048, 3072]);
    const colourAt = (i: number) =>
      picture.data[
        ((2048 + 512 * (i >> 2) + 450) * 2048 + (i % 4) * 512 + 256) * 4
      ];
    const seen = [80, 81, 82, 0, 84, 85, 86, 87];
    expect(seen.map((_, i) => colourAt(i))).toEqual(seen);

    const taken = await readCharacterFile(fileOf(file));
    expect([taken.name, taken.note]).toEqual(["Pip", ""]);
    expect(taken.bottom?.sizes).toEqual([1, 1, 1, 1]);
    expect(actionSizes(taken.actions!)).toEqual(actionSizes(actions));
    for (const [i, one] of actions.entries()) {
      const back = taken.actions![i];
      expect(back === null).toBe(one === null);
      if (!one || !back) continue;
      const [a, b] = [
        await pictureOf(one.picture),
        await pictureOf(back.picture),
      ];
      expect(areSame(a.data, b.data)).toBe(true);
    }
  });

  // Why this test matters: who leaves out the whole lower row still has the
  // others, and nothing was lost on the way.
  it("may have those without a lower row", async () => {
    const taken = await readCharacterFile(fileOf(await sixteen()));
    expect([taken.note, taken.bottom]).toEqual(["", undefined]);
    expect(actionSizes(taken.actions!)).toEqual(actionSizes(actions));
  });

  // Why this test matters: as with two rows, a messenger that drops the record
  // leaves four whole poses, and the person hears of the others.
  it("takes the upper four of a picture of 16 without its record", async () => {
    const all = await stackRows(fileOf(upperPng), undefined, actions);
    const taken = await readCharacterFile(all);
    expect([taken.bottom, taken.actions]).toEqual([undefined, undefined]);
    expect(taken.note).toContain("upper four poses");
    expect(areSame((await pictureOf(taken.framesBlob)).data, upper.data)).toBe(
      true,
    );
  });

  it("refuses a tall file that is cut off or does not decode", async () => {
    const file = await saved(rowOf(50), [1, 1, 1, 1]);
    await expect(
      readCharacterFile(fileOf(file.subarray(0, file.length - 40))),
    ).rejects.toMatchObject({ title: "This file is damaged" });
    // Whole chunks, but not the pixels that its header promises.
    const short = pngOfPixels(blankImage(2048, 2048));
    const lying = pngOfPixels(blankImage(2048, 1024));
    const both = new Uint8Array([
      ...short.subarray(0, 33),
      ...lying.subarray(33),
    ]);
    await expect(readCharacterFile(fileOf(both))).rejects.toMatchObject({
      title: "This picture could not be opened",
    });
  });
});
