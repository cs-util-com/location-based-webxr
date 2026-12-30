import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  checkSheetPixels,
  exchangeBytes,
  exchangeFileName,
  ImportRefusal,
  inspectExchange,
  isCharacterFile,
  TEXT_KEY,
} from "./character-exchange.js";
import type { CharacterRecord } from "./character-record.js";
import { madeSkeleton } from "../test-support/made-skeleton.js";
import { readChunks, readTextChunk } from "./png-text.js";
import { blankImage, type RgbaImage } from "./rgba-image.js";
import { chunk, png, withLowerRowChunk } from "./test-support/png-file.js";

const text = (json: string): Uint8Array =>
  chunk("tEXt", new TextEncoder().encode(`${TEXT_KEY}\0${json}`));

function refusal(fn: () => unknown): ImportRefusal {
  try {
    fn();
  } catch (e) {
    if (e instanceof ImportRefusal) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("character-exchange", () => {
  describe("the file's header", () => {
    // Why: a messenger turns the sheet into a JPEG and fills the
    // see-through background; the import says so instead of guessing.
    it("refuses a JPEG as having lost its transparency", () => {
      const r = refusal(() =>
        inspectExchange(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"),
      );
      expect(r.title).toBe("This copy lost its transparency");
    });

    it("refuses a PNG without alpha", () => {
      expect(
        refusal(() => inspectExchange(png(2048, 1024, 2), "image/png")).title,
      ).toBe("This copy lost its transparency");
    });

    // Why: a resized copy has the right shape but the wrong size, and gets
    // its own words; any other shape is not a sheet.
    it("refuses the wrong shape or size", () => {
      expect(
        refusal(() => inspectExchange(png(1536, 1024), "image/png")).title,
      ).toBe("This is not a character sheet");
      const small = refusal(() => inspectExchange(png(1024, 512), "image/png"));
      expect(small.title).toBe("This is not a character sheet");
      expect(small.words).toContain("made smaller on the way");
    });

    // Why: a finished character that is brought to the maker as a new drawing
    // must get other advice than a drawing that cannot be cut.
    it("knows the file of a character from any other", () => {
      const record = text('{"format":1,"name":"Pip"}');
      expect(isCharacterFile(png(2048, 2048, 6, [record]))).toBe(true);
      expect(isCharacterFile(png(64, 64, 6, [text("{nope")]))).toBe(true);
      expect(isCharacterFile(png(2048, 2048))).toBe(false);
      expect(isCharacterFile(png(64, 64, 6, [record]).slice(0, 60))).toBe(
        false,
      );
      expect(isCharacterFile(new Uint8Array(0))).toBe(false);
    });

    // Why: a character of eight poses is a square picture, and so are most
    // icons and photos; one of 16 has the shape of many photos. Only the record
    // tells a copy made smaller from those.
    it.each([
      [512, 512, "two rows of four poses"],
      [1600, 1600, "two rows of four poses"],
      [4096, 4096, "two rows of four poses"],
      [1024, 1536, "sixteen drawings"],
      [4096, 6144, "sixteen drawings"],
    ])(
      "says of a picture of %i x %i without a record what holds for a copy made smaller and for any other",
      (width, height, shown) => {
        const plain = refusal(() =>
          inspectExchange(png(width, height), "image/png"),
        );
        expect(plain.title).toBe("This is not a character sheet");
        expect(plain.words).toContain(`If it shows ${shown}`);
        expect(plain.words).toContain("ask for the original file");
        for (const record of ['{"format":1,"name":"Pip"}', "{nope"]) {
          const file = png(width, height, 6, [text(record)]);
          const ours = refusal(() => inspectExchange(file, "image/png"));
          expect(ours.title).toBe("This is not a character sheet");
          expect(ours.words).toContain("It has the right shape");
        }
      },
    );

    it("refuses what is no picture, and a damaged PNG", () => {
      expect(
        refusal(() => inspectExchange(new Uint8Array([1, 2, 3]), "text/plain"))
          .title,
      ).toBe("This file is not a picture");
      const whole = png(2048, 1024);
      expect(
        refusal(() =>
          inspectExchange(whole.subarray(0, whole.length - 5), "image/png"),
        ).title,
      ).toBe("This file is damaged");
    });

    // Why: the record's format gates the reader.
    it("refuses a record from a newer version", () => {
      const f = png(2048, 1024, 6, [text('{"format":2,"name":"Pip"}')]);
      expect(refusal(() => inspectExchange(f, "image/png")).title).toBe(
        "This character was made by a newer version",
      );
    });

    // Why: a sheet without its record is accepted; the name is asked for.
    it("accepts a sheet without a record, or with one that does not read", () => {
      expect(inspectExchange(png(2048, 1024), "image/png")).toEqual({
        name: "",
        steady: false,
        describedAs: "",
        note: "",
        isTall: false,
      });
      for (const broken of ["{nope", '{"name":"Pip"}']) {
        const file = png(2048, 1024, 6, [text(broken)]);
        const { note, whyNameless } = inspectExchange(file, "image/png");
        expect(whyNameless).toBe("Its name could not be read.");
        // It is not for after the import: a name was given then.
        expect(note).toBe("");
      }
    });

    it("reads the record's name", () => {
      const f = png(2048, 1024, 6, [
        text('{"format":1,"name":"Pip","steady":true}'),
      ]);
      expect(inspectExchange(f, "image/png")).toMatchObject({
        name: "Pip",
        steady: true,
      });
    });
  });

  describe("the pixels", () => {
    function sheet(fillCell: (k: number, img: RgbaImage) => void): RgbaImage {
      const img = blankImage(2048, 1024);
      for (let k = 0; k < 4; k++) fillCell(k, img);
      return img;
    }
    function box(
      img: RgbaImage,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ): void {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          img.data[(y * img.width + x) * 4 + 3] = 255;
    }

    it("accepts one figure per cell on transparency", () => {
      expect(() =>
        checkSheetPixels(
          sheet((k, img) => box(img, k * 512 + 180, 300, k * 512 + 330, 980)),
        ),
      ).not.toThrow();
    });

    // Why: a drawing that was left out is an empty cell, and only that.
    it("lets the cells be empty that are said to be", () => {
      const three = sheet(
        (k, img) => k !== 2 && box(img, k * 512 + 180, 300, k * 512 + 330, 980),
      );
      expect(() => checkSheetPixels(three, (k) => k !== 2)).not.toThrow();
      expect(() => checkSheetPixels(three, (k) => k !== 1)).toThrow();
    });

    // Why: an opaque sheet (a flattened copy saved as PNG) lost its
    // transparency even though its header still says alpha.
    it("refuses a fully opaque sheet", () => {
      expect(
        refusal(() =>
          checkSheetPixels(
            sheet((k, img) => box(img, k * 512, 0, k * 512 + 512, 1024)),
          ),
        ).title,
      ).toBe("This copy lost its transparency");
    });

    // Why: an empty cell, or a figure running over the cell's edge, is not
    // a sheet the maker made.
    it("refuses an empty cell or a figure across the cell edge", () => {
      expect(
        refusal(() =>
          checkSheetPixels(
            sheet(
              (k, img) =>
                k !== 2 && box(img, k * 512 + 180, 300, k * 512 + 330, 980),
            ),
          ),
        ).title,
      ).toBe("This is not a character sheet");
      expect(
        refusal(() =>
          checkSheetPixels(
            sheet((k, img) =>
              box(img, k * 512 + (k === 1 ? 0 : 180), 300, k * 512 + 330, 980),
            ),
          ),
        ).title,
      ).toBe("This is not a character sheet");
    });
  });

  describe("writing the file", () => {
    // Why: the exchange file is the sheet with the record inside; the
    // library id names a folder on one device only and is left out.
    it("puts the record, without its library id, into the sheet", () => {
      const out = exchangeBytes(png(2048, 1024), {
        format: 1,
        libraryId: "c1",
        name: "Grüne Füchsin",
        autoName: false,
        createdAtIso: "2026-11-10T08:00:00.000Z",
        steady: true,
        describedAs: "a fox",
        tool: "character maker",
      });
      const rec = JSON.parse(
        readTextChunk(readChunks(out), TEXT_KEY)!,
      ) as Record<string, unknown>;
      expect(rec.libraryId).toBeUndefined();
      expect(rec.name).toBe("Grüne Füchsin");
      expect(inspectExchange(out, "image/png")).toMatchObject({
        name: "Grüne Füchsin",
        steady: true,
      });
    });

    // Why: a character without the drawings of a sheet of 16 is the file it was
    // before there were such sheets, so that every page can read it.
    it("is byte for byte the same file for one row and for two", () => {
      const record: CharacterRecord = {
        ...{ format: 1, libraryId: "c1", name: "Pip", autoName: false },
        ...{ createdAtIso: "2026-11-10T08:00:00.000Z", steady: false },
        ...{ describedAs: "a fox", tool: "character maker" },
      };
      const hashOf = (file: Uint8Array): string =>
        createHash("sha256").update(file).digest("hex").slice(0, 16);
      expect(hashOf(exchangeBytes(png(2048, 1024), record))).toBe(
        "f8c2b0c7389ac542",
      );
      const both = { ...record, bottomRow: [1, null, 0.8, 1] };
      expect(hashOf(exchangeBytes(png(2048, 2048), both))).toBe(
        "5cb87f19f7f992f7",
      );
    });

    // Why: it is in no other place that a person could send, and a page that
    // does not know it must still open the file.
    it("carries a skeleton in the record, whose format stays 1", () => {
      const record: CharacterRecord = {
        ...{ format: 1, libraryId: "c1", name: "Pip", autoName: false },
        ...{ createdAtIso: "2026-11-10T08:00:00.000Z", steady: false },
        ...{ describedAs: "", tool: "character maker" },
      };
      const sheet = png(2048, 1024);
      const plain = exchangeBytes(sheet, record);
      const file = exchangeBytes(sheet, record, madeSkeleton());
      const told = (bytes: Uint8Array): unknown =>
        JSON.parse(readTextChunk(readChunks(bytes), TEXT_KEY)!);
      expect(told(file)).toEqual({
        ...(told(plain) as object),
        skeleton: { version: 2, ...madeSkeleton() },
      });
      expect(told(file)).toMatchObject({ format: 1 });
      expect(inspectExchange(file, "image/png").skeleton).toEqual(
        madeSkeleton(),
      );
      expect(inspectExchange(plain, "image/png")).not.toHaveProperty(
        "skeleton",
      );
      // Written over the old file it is as if there had never been one.
      expect(exchangeBytes(file, record)).toEqual(plain);
    });

    // Why: a character that is sent on would lose its back, and nobody would
    // see it before a play turns the figure round.
    describe("with a lower row", () => {
      const record: CharacterRecord = {
        ...{ format: 1, libraryId: "c1", name: "Pip", autoName: false },
        ...{ createdAtIso: "2026-11-10T08:00:00.000Z", steady: false },
        ...{ describedAs: "", tool: "character maker" },
        bottomRow: [1, null, 0.8, 1],
      };
      const tall = png(2048, 2048);

      it("is one picture of eight poses, without a chunk of its own", () => {
        const out = exchangeBytes(tall, record);
        expect(readChunks(out).map((c) => c.type)).toEqual([
          ...["IHDR", "tEXt", "IEND"],
        ]);
        expect(inspectExchange(out, "image/png")).toEqual({
          ...{ name: "Pip", steady: false, describedAs: "", note: "" },
          ...{ isTall: true, bottom: { sizes: [1, null, 0.8, 1] } },
        });
      });

      // Why: a record that tells of a row which is not in the picture would
      // have the reader say that something was lost.
      it("promises none that is not in the picture", () => {
        const out = exchangeBytes(png(2048, 1024), record);
        const { bottomRow: _none, ...without } = record;
        expect(out).toEqual(exchangeBytes(png(2048, 1024), without));
        expect(inspectExchange(out, "image/png")).toMatchObject({
          ...{ note: "", isTall: false },
        });
      });

      // Why: without its record nobody knows how large the lower drawings
      // are. The upper four are a character all the same.
      it("is not taken from a tall picture whose record says nothing of it", () => {
        for (const extra of [
          [],
          [text("{nope")],
          [text('{"name":"Pip"}')],
          [text('{"format":1,"name":"Pip"}')],
          [text('{"format":1,"name":"Pip","bottomRow":[1,2]}')],
        ]) {
          const file = png(2048, 2048, 6, extra);
          const read = inspectExchange(file, "image/png");
          expect([read.isTall, read.bottom]).toEqual([true, undefined]);
          expect(read.note).toContain("Only its upper four poses were taken");
          expect(read.note).toContain("back");
        }
      });
    });

    // Why: people have files of this form, and all eight poses are in them.
    describe("with the lower row in a chunk", () => {
      const lower = png(2048, 1024, 6, [chunk("teSt", new Uint8Array(5))]);
      const told = text('{"format":1,"name":"Pip","bottomRow":[1,null,0.8,1]}');
      const sheet = png(2048, 1024, 6, [told]);

      it("gives it back byte for byte", () => {
        const file = withLowerRowChunk(sheet, lower);
        const read = inspectExchange(file, "image/png");
        expect(read).toMatchObject({ name: "Pip", note: "", isTall: false });
        expect(read.bottom?.sizes).toEqual([1, null, 0.8, 1]);
        expect(read.bottom?.png).toEqual(lower);
      });

      it("says when it did not come along", () => {
        const read = inspectExchange(sheet, "image/png");
        expect(read.bottom).toBeUndefined();
        expect(read.note).toContain("Only its upper four poses were taken");
        // Whatever else is wrong with the record.
        for (const without of [[], [text("{nope")]]) {
          const plain = png(2048, 1024, 6, without);
          const file = withLowerRowChunk(plain, lower);
          const { bottom, note } = inspectExchange(file, "image/png");
          expect([bottom, note]).toEqual([undefined, read.note]);
        }
      });

      it("refuses one that is broken or no such row", () => {
        for (const bad of [
          new Uint8Array([1, 2, 3]),
          lower.subarray(0, 40),
          png(50_000, 50_000),
          png(2048, 1024, 2),
        ]) {
          const file = withLowerRowChunk(sheet, bad);
          expect(refusal(() => inspectExchange(file, "image/png")).title).toBe(
            "This file is damaged",
          );
        }
      });
    });

    it("names the file after the character", () => {
      expect(exchangeFileName("Ranger Rita!")).toBe("Ranger Rita.png");
      expect(exchangeFileName("???")).toBe("character.png");
    });
  });
});
