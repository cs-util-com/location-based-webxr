/**
 * Why these tests matter: a picture a creator adds is shared with every
 * player of the tour, and a phone photo carries where and when it was
 * taken in blocks nobody sees. The strip must take every such block out
 * of each format a tour carries, keep the bytes a decoder draws from
 * exactly as they were (a kept original must not be re-encoded), keep
 * the orientation so a photo still stands upright, and refuse a file it
 * cannot read rather than store it as it came. Every file is built here
 * from bytes (`test-support/metadata-pictures.ts`); its metadata blocks
 * hold a sentinel text the output must not.
 */
import { describe, expect, it } from "vitest";

import {
  avifWith,
  concat,
  exifTiff,
  gifWith,
  holdsSecret,
  imageDataOf,
  jpegWith,
  pngChunk,
  pngWith,
  riffChunk,
  webpWith,
} from "../test-support/metadata-pictures.js";
import {
  exifOrientation,
  orientationTiff,
  stripPictureMetadata,
  type PictureStrip,
} from "./picture-metadata.js";

function strippedOf(bytes: Uint8Array): Uint8Array {
  const out = stripPictureMetadata(bytes);
  if (!out.ok) throw new Error(`refused: ${out.reason}`);
  return out.bytes;
}

/** The strip kept the image data, dropped every sentinel and grew nothing. */
function expectClean(input: Uint8Array): Uint8Array {
  const out = strippedOf(input);
  expect(holdsSecret(out)).toBe(false);
  expect(imageDataOf(out)).toEqual(imageDataOf(input));
  expect(out.length).toBeLessThanOrEqual(input.length);
  return out;
}

/** How often `needle` occurs in `bytes`. */
function countOf(bytes: Uint8Array, needle: readonly number[]): number {
  let n = 0;
  for (let i = 0; i + needle.length <= bytes.length; i++)
    if (needle.every((v, k) => bytes[i + k] === v)) n++;
  return n;
}

const refusal = (bytes: Uint8Array): PictureStrip =>
  stripPictureMetadata(bytes);

describe("exifOrientation", () => {
  // Why: the orientation is the one Exif value a viewer needs; it is read
  // in either byte order, with or without the "Exif" header, and anything
  // that does not read is the upright default, never a throw.
  it("reads the tag in either byte order and falls back to upright", () => {
    for (const littleEndian of [false, true]) {
      for (const orientation of [1, 3, 6, 8]) {
        expect(exifOrientation(exifTiff({ orientation, littleEndian }))).toBe(
          orientation,
        );
      }
    }
    const prefixed = concat(
      [0x45, 0x78, 0x69, 0x66, 0, 0],
      exifTiff({ orientation: 5 }),
    );
    expect(exifOrientation(prefixed)).toBe(5);
    expect(exifOrientation(exifTiff({}))).toBe(1);
    expect(exifOrientation(exifTiff({ orientation: 9 }))).toBe(1);
    expect(exifOrientation(new Uint8Array([0x4d, 0x4d, 0, 42]))).toBe(1);
    expect(exifOrientation(new Uint8Array(0))).toBe(1);
  });

  it("writes an orientation body that reads back and holds 26 bytes", () => {
    for (let o = 1; o <= 8; o++) {
      expect(orientationTiff(o)).toHaveLength(26);
      expect(exifOrientation(orientationTiff(o))).toBe(o);
    }
  });
});

// Why: a JPEG decoder needs its frame, tables and scans, the JFIF header,
// the colour profile and Adobe's colour transform; every other APPn is a
// place for metadata (Exif, XMP, MPF, a vendor's), and so are comments
// and the bytes after the end (a motion photo's video).
describe("JPEG", () => {
  it("drops Exif with GPS, XMP, IPTC, comments, vendor and multi-picture segments and the bytes after the end", () => {
    const photo = jpegWith({
      exif: exifTiff({ orientation: 6 }),
      xmp: true,
      iptc: true,
      comment: true,
      vendor: true,
      mpf: true,
      trailer: true,
    });
    const out = expectClean(photo);
    expect(out.subarray(out.length - 2)).toEqual(Uint8Array.of(0xff, 0xd9));
  });

  it("keeps the orientation in a minimal Exif segment, and writes none for an upright photo", () => {
    for (const littleEndian of [false, true]) {
      const out = expectClean(
        jpegWith({ exif: exifTiff({ orientation: 8, littleEndian }) }),
      );
      const app1 = out.indexOf(0xe1);
      expect(out[app1 - 1]).toBe(0xff);
      expect(exifOrientation(out.subarray(app1 + 3))).toBe(8);
    }
    const upright = expectClean(
      jpegWith({ exif: exifTiff({ orientation: 1 }) }),
    );
    expect(upright.includes(0xe1)).toBe(false);
  });

  it("keeps the JFIF header, the colour profile and Adobe's colour transform", () => {
    const plain = jpegWith({ jfif: true, icc: true, adobe: true });
    expect(strippedOf(plain)).toEqual(plain);
  });

  // Why: a JFIF thumbnail is a second, older picture of the scene (often
  // the uncropped one); the header is written back without it.
  it("writes the JFIF header back without its thumbnail", () => {
    const input = jpegWith({ jfifThumbnail: true });
    const out = expectClean(input);
    const at = out.indexOf(0xe0, 2);
    expect([...out.subarray(at - 1, at + 3)]).toEqual([0xff, 0xe0, 0, 16]);
    // The 12 header bytes before the thumbnail size are the input's own.
    const from = input.indexOf(0xe0, 2) + 3;
    expect([...out.subarray(at + 3, at + 15)]).toEqual([
      ...input.subarray(from, from + 12),
    ]);
    expect([...out.subarray(at + 15, at + 17)]).toEqual([0, 0]);
  });

  it("walks a progressive file's scans, with metadata and fill bytes between them", () => {
    const out = expectClean(
      jpegWith({
        progressive: true,
        scans: 3,
        metadataBetweenScans: true,
        fill: true,
        comment: true,
      }),
    );
    expect(countOf(out, [0xff, 0xda])).toBe(3);
    expect(countOf(out, [0xff, 0xc2])).toBe(1);
  });

  // Why: a damaged or unknown structure could hide a metadata block the
  // strip would copy as image data, so it is refused, never stored.
  it("refuses a file it cannot read to its end", () => {
    const photo = jpegWith({ exif: exifTiff({ orientation: 6 }) });
    const eoi = photo.length - 2;
    expect(refusal(photo.subarray(0, eoi))).toMatchObject({ ok: false });
    expect(refusal(photo.subarray(0, 30))).toMatchObject({ ok: false });
    // A segment that is no table where a table is expected.
    const badTable = Uint8Array.from(photo);
    const dqt = badTable.indexOf(0xdb, 4);
    badTable[dqt + 2] = (badTable[dqt + 2] ?? 0) + 1;
    expect(refusal(badTable)).toMatchObject({ ok: false });
    // An end marker before any image data.
    expect(refusal(Uint8Array.of(0xff, 0xd8, 0xff, 0xd9))).toMatchObject({
      ok: false,
    });
    // A marker outside every known kind (JPG extension 0xF0).
    const odd = concat(
      Uint8Array.of(0xff, 0xd8, 0xff, 0xf0, 0, 4, 1, 2),
      photo.subarray(2),
    );
    expect(refusal(odd)).toMatchObject({ ok: false });
  });
});

// Why: a PNG's critical chunks and its colour and animation chunks are
// what a decoder draws; text chunks carry XMP and hex Exif, eXIf the
// location. The orientation must stay where it was, so the new eXIf takes
// the old one's place with a checksum a strict reader accepts.
describe("PNG", () => {
  it("drops eXIf, every text chunk, the time and unknown chunks, and the bytes after the end", () => {
    const out = expectClean(
      pngWith({
        exif: exifTiff({ orientation: 3 }),
        text: true,
        xmp: true,
        rawProfile: true,
        time: true,
        unknown: true,
        trailer: true,
      }),
    );
    const exifAt = String.fromCharCode(...out).indexOf("eXIf");
    expect(exifOrientation(out.subarray(exifAt + 4))).toBe(3);
  });

  it("keeps an animation, the colour profile, and an eXIf after the image data in its place", () => {
    const animated = expectClean(
      pngWith({
        animated: true,
        icc: true,
        exif: exifTiff({ orientation: 6 }),
        exifAfterData: true,
      }),
    );
    const text = String.fromCharCode(...animated);
    expect(text).toContain("acTL");
    expect(text).toContain("iCCP");
    expect(text.indexOf("eXIf")).toBeGreaterThan(text.indexOf("IDAT"));
    expectClean(
      pngWith({ exif: exifTiff({ orientation: 6 }), exifPrefixed: true }),
    );
  });

  it("writes a new eXIf whose checksum is right", () => {
    const out = strippedOf(pngWith({ exif: exifTiff({ orientation: 6 }) }));
    const at = String.fromCharCode(...out).indexOf("eXIf") - 4;
    const expected = pngChunk("eXIf", orientationTiff(6));
    expect(out.subarray(at, at + expected.length)).toEqual(expected);
  });

  it("refuses a cut file, an unknown critical chunk and a file not starting with its header", () => {
    const png = pngWith({ text: true });
    expect(refusal(png.subarray(0, png.length - 1))).toMatchObject({
      ok: false,
    });
    const critical = concat(
      png.subarray(0, 33),
      pngChunk("ZZZZ", [1]),
      png.subarray(33),
    );
    expect(refusal(critical)).toMatchObject({ ok: false });
    const headless = concat(png.subarray(0, 8), pngChunk("IEND", []));
    expect(refusal(headless)).toMatchObject({ ok: false });
  });
});

// Why: a WebP's EXIF and XMP are chunks of its RIFF, announced again in
// the VP8X flags; dropping a chunk without fixing the flags and the RIFF
// length makes a file some readers refuse.
describe("WebP", () => {
  it("leaves a simple lossy or lossless file's bitstream and drops what follows it", () => {
    for (const lossless of [false, true]) {
      for (const dataLength of [20, 21]) {
        const out = expectClean(
          webpWith({ lossless, dataLength, unknown: true, trailer: true }),
        );
        expect(new DataView(out.buffer).getUint32(4, true)).toBe(
          out.length - 8,
        );
      }
    }
  });

  it("drops EXIF, XMP and unknown chunks of an extended file and fixes its flags and length", () => {
    const input = webpWith({
      extended: true,
      alpha: true,
      icc: true,
      exif: exifTiff({ orientation: 6 }),
      xmp: true,
      unknown: true,
    });
    const out = expectClean(input);
    const flags = out[20] ?? 0;
    expect(flags & 0x04).toBe(0);
    expect(flags & 0x08).toBe(0x08);
    expect(flags & 0x30).toBe(0x30);
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
    const exifAt = String.fromCharCode(...out).indexOf("EXIF");
    expect(exifOrientation(out.subarray(exifAt + 8))).toBe(6);
  });

  it("clears the Exif flag when the photo is upright, and cleans every animation frame", () => {
    const upright = strippedOf(
      webpWith({
        extended: true,
        exif: exifTiff({ orientation: 1 }),
        exifPrefixed: true,
      }),
    );
    expect((upright[20] ?? 0) & 0x08).toBe(0);
    expectClean(
      webpWith({ extended: true, frames: 3, exif: exifTiff({}), xmp: true }),
    );
  });

  it("refuses a RIFF longer than the file, a chunk past its end and a file without image data", () => {
    const webp = webpWith({ extended: true, exif: exifTiff({}) });
    expect(refusal(webp.subarray(0, webp.length - 2))).toMatchObject({
      ok: false,
    });
    const bodyless = concat(
      [0x52, 0x49, 0x46, 0x46, 22, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
      riffChunk("VP8X", new Uint8Array(10)),
    );
    expect(refusal(bodyless)).toMatchObject({ ok: false });
  });
});

describe("GIF", () => {
  // Why: a GIF has no Exif, but an XMP packet rides in an application
  // extension and text in a comment; the loop count must stay.
  it("drops comments, XMP and the bytes after the trailer, and keeps the loop and every frame", () => {
    const out = expectClean(
      gifWith({
        comment: true,
        xmp: true,
        loop: true,
        frames: 3,
        trailer: true,
      }),
    );
    expect(String.fromCharCode(...out)).toContain("NETSCAPE2.0");
  });

  // Why: no browser draws a plain text extension, so its text is stored
  // but never seen: as hidden as a comment.
  it("drops a plain text extension", () => {
    const input = gifWith({ plainText: true });
    const out = expectClean(input);
    expect(countOf(out, [0x21, 0x01])).toBe(0);
    expect(countOf(input, [0x21, 0x01])).toBe(1);
  });

  it("refuses a file without its trailer or an image, or with a block it does not know", () => {
    const gif = gifWith({});
    expect(refusal(gif.subarray(0, gif.length - 1))).toMatchObject({
      ok: false,
    });
    expect(refusal(concat(gif.subarray(0, 19), [0x3b]))).toMatchObject({
      ok: false,
    });
    expect(
      refusal(concat(gif.subarray(0, 19), [0x99], gif.subarray(19))),
    ).toMatchObject({ ok: false });
  });
});

describe("AVIF", () => {
  it("keeps a still picture of image items as it is", () => {
    const avif = avifWith({});
    expect(strippedOf(avif)).toEqual(avif);
  });

  // Why: an AVIF's item locations are absolute offsets, so it is not
  // rewritten: one that carries metadata, or a box this check does not
  // know, is refused instead of stored.
  it("refuses one with an Exif or XMP item, an animation or a uuid box", () => {
    for (const options of [
      { exifItem: true },
      { xmpItem: true },
      { moov: true },
      { uuid: true },
      { nestedUuid: true },
    ]) {
      expect(refusal(avifWith(options))).toMatchObject({ ok: false });
    }
    const avif = avifWith({});
    expect(refusal(avif.subarray(0, avif.length - 1))).toMatchObject({
      ok: false,
    });
  });

  // Why: a tool that "removes" metadata from an AVIF without moving its
  // offsets retypes the box to free, or drops the item and leaves its
  // bytes in the media data; either way the bytes are still in the file.
  it("refuses one with a free box or media data no item points at", () => {
    expect(refusal(avifWith({ free: true }))).toMatchObject({ ok: false });
    expect(refusal(avifWith({ orphanBytes: true }))).toMatchObject({
      ok: false,
    });
  });
});

// Why: a header of a fixed size that declares more than its fields is
// a hidden payload: the strip cannot vouch for those bytes, so a file
// with one is refused like any other damage.
describe("a kept header longer than its fields", () => {
  it("is refused in a JPEG's JFIF or Adobe segment", () => {
    for (const options of [{ jfif: true }, { adobe: true, jfif: false }]) {
      expect(
        refusal(jpegWith({ ...options, paddedHeaders: true })),
      ).toMatchObject({ ok: false });
    }
  });

  it("is refused in a PNG chunk whose length its type fixes", () => {
    expect(refusal(pngWith({ paddedHeaders: true }))).toMatchObject({
      ok: false,
    });
    const png = pngWith({});
    const secret = new TextEncoder().encode("SECRET-PLACE");
    for (const [type, size] of [
      ["gAMA", 4],
      ["cHRM", 32],
      ["sRGB", 1],
      ["cICP", 4],
      ["pHYs", 9],
      ["mDCV", 24],
      ["cLLI", 8],
      ["acTL", 8],
      ["sBIT", 4],
      ["bKGD", 6],
      ["IHDR", 13],
    ] as const) {
      const padded = concat(
        png.subarray(0, 33),
        pngChunk(type, concat(new Uint8Array(size), secret)),
        png.subarray(33),
      );
      expect(refusal(padded), type).toMatchObject({ ok: false });
    }
    // The first header itself, padded (not a second one after it).
    const longHeader = concat(
      png.subarray(0, 8),
      pngChunk("IHDR", concat(png.subarray(16, 29), secret)),
      png.subarray(33),
    );
    expect(refusal(longHeader)).toMatchObject({ ok: false });
  });

  // Why: tRNS, bKGD, sBIT and hIST have one length per colour type (and
  // palette size); the widest range over all of them would let the
  // surplus of a narrower one through.
  it("is refused in a PNG colour chunk whose length its colour type fixes", () => {
    const rgba = pngWith({});
    const withChunk = (type: string, size: number) =>
      concat(
        rgba.subarray(0, 33),
        pngChunk(type, new Uint8Array(size)),
        rgba.subarray(33),
      );
    for (const [type, size] of [
      ["tRNS", 6],
      ["tRNS", 256],
      ["bKGD", 2],
      ["sBIT", 1],
      ["hIST", 2],
    ] as const) {
      expect(refusal(withChunk(type, size)), type).toMatchObject({
        ok: false,
      });
    }
    for (const [type, size] of [
      ["bKGD", 6],
      ["sBIT", 4],
    ] as const) {
      expect(stripPictureMetadata(withChunk(type, size)).ok, type).toBe(true);
    }
    // A two-colour palette picture: tRNS up to 2 entries, hIST exactly 2.
    const palette = (...chunks: Uint8Array[]) =>
      concat(
        rgba.subarray(0, 8),
        pngChunk("IHDR", [0, 0, 0, 4, 0, 0, 0, 3, 8, 3, 0, 0, 0]),
        pngChunk("PLTE", new Uint8Array(6)),
        ...chunks,
        pngChunk("IEND", []),
      );
    for (const chunk of [
      pngChunk("tRNS", new Uint8Array(2)),
      pngChunk("hIST", new Uint8Array(4)),
      pngChunk("bKGD", new Uint8Array(1)),
    ]) {
      expect(stripPictureMetadata(palette(chunk)).ok).toBe(true);
    }
    for (const chunk of [
      pngChunk("tRNS", new Uint8Array(3)),
      pngChunk("hIST", new Uint8Array(6)),
      pngChunk("bKGD", new Uint8Array(2)),
    ]) {
      expect(refusal(palette(chunk))).toMatchObject({ ok: false });
    }
  });

  // Why: a palette belongs to colour types 2, 3 and 6 only and holds at
  // most 2^bit depth entries; anything more is bytes no pixel uses, and
  // it would widen tRNS and hIST with it.
  it("is refused in a PNG palette its header does not allow", () => {
    const sig = pngWith({}).subarray(0, 8);
    const file = (colour: number, depth: number, entries: number) =>
      concat(
        sig,
        pngChunk("IHDR", [0, 0, 0, 4, 0, 0, 0, 3, depth, colour, 0, 0, 0]),
        pngChunk("PLTE", new Uint8Array(3 * entries)),
        pngChunk("IEND", []),
      );
    expect(stripPictureMetadata(file(3, 1, 2)).ok).toBe(true);
    expect(stripPictureMetadata(file(2, 8, 256)).ok).toBe(true);
    expect(stripPictureMetadata(file(6, 8, 256)).ok).toBe(true);
    expect(stripPictureMetadata(file(3, 4, 16)).ok).toBe(true);
    for (const [colour, depth, entries] of [
      [2, 8, 257],
      [6, 8, 10_000],
      [2, 8, 0],
      [3, 8, 0],
      [0, 8, 2],
      [4, 8, 2],
      [3, 1, 3],
      [3, 4, 17],
    ] as const) {
      expect(
        refusal(file(colour, depth, entries)),
        `colour ${String(colour)}`,
      ).toMatchObject({ ok: false });
    }
  });

  // Why: every row of the colour-chunk table is a length a valid file of
  // that colour type has; a wrong number would refuse a camera's file.
  it("takes each colour chunk at its colour type's length, and one more is refused", () => {
    const sig = pngWith({}).subarray(0, 8);
    const file = (colour: number, type: string, size: number) =>
      concat(
        sig,
        pngChunk("IHDR", [0, 0, 0, 4, 0, 0, 0, 3, 8, colour, 0, 0, 0]),
        colour === 3 ? pngChunk("PLTE", new Uint8Array(6)) : [],
        pngChunk(type, new Uint8Array(size)),
        pngChunk("IEND", []),
      );
    const lengths: Record<string, Record<number, number | null>> = {
      sBIT: { 0: 1, 2: 3, 3: 3, 4: 2, 6: 4 },
      bKGD: { 0: 2, 2: 6, 3: 1, 4: 2, 6: 6 },
      tRNS: { 0: 2, 2: 6, 3: 2, 4: null, 6: null },
    };
    for (const [type, row] of Object.entries(lengths)) {
      for (const [colour, size] of Object.entries(row)) {
        const label = `${type} colour ${colour}`;
        const c = Number(colour);
        expect(stripPictureMetadata(file(c, type, size ?? 1)).ok, label).toBe(
          size !== null,
        );
        expect(refusal(file(c, type, (size ?? 1) + 1)), label).toMatchObject({
          ok: false,
        });
      }
    }
  });

  // Each case pads one header alone, so the check it names is the one
  // that refuses (a padded header earlier in the file would refuse first).
  it("is refused in a WebP's VP8X or ANIM chunk", () => {
    expect(
      refusal(webpWith({ extended: true, paddedHeaders: true })),
    ).toMatchObject({ ok: false });
    expect(
      refusal(webpWith({ extended: true, frames: 2, paddedAnim: true })),
    ).toMatchObject({ ok: false, reason: expect.stringContaining("ANIM") });
  });

  it("is refused in a GIF's loop or frame control extension", () => {
    expect(refusal(gifWith({ loop: true, paddedHeaders: true }))).toMatchObject(
      { ok: false },
    );
    // Without a loop extension the frame control is the first padded one.
    expect(refusal(gifWith({ paddedHeaders: true }))).toMatchObject({
      ok: false,
    });
  });

  it("is refused in an AVIF's file type box", () => {
    expect(refusal(avifWith({ paddedFtyp: true }))).toMatchObject({
      ok: false,
    });
  });

  // Why: an item whose entry was deleted from the item list but whose
  // location and bytes remain is an Exif or XMP block all the same.
  it("is refused when its locations name an item the list does not hold", () => {
    expect(refusal(avifWith({ exifWithoutInfe: true }))).toMatchObject({
      ok: false,
    });
  });

  // Why: the data reference is checked to say "this file"; a second one
  // after it would be copied unchecked, so one at most is taken.
  it("is refused with more than one data reference", () => {
    const one = avifWith({ dinf: 1 });
    expect(stripPictureMetadata(one)).toEqual({ ok: true, bytes: one });
    expect(refusal(avifWith({ dinf: 2 }))).toMatchObject({ ok: false });
  });

  // Why: an AVIF is kept byte for byte, so its item references (pitm,
  // iref) must hold item ids and nothing else; ids of no item could
  // spell a payload as well as bytes behind them.
  it("is refused in an AVIF's item references", () => {
    const valid = avifWith({ iref: "valid" });
    expect(stripPictureMetadata(valid)).toEqual({ ok: true, bytes: valid });
    for (const options of [
      { iref: "padded" },
      { iref: "hidden" },
      { paddedPitm: true },
    ] as const) {
      expect(refusal(avifWith(options)), JSON.stringify(options)).toMatchObject(
        { ok: false },
      );
    }
  });
});

describe("any other bytes", () => {
  it("refuses what is no picture, empty bytes and a bare JPEG start", () => {
    expect(refusal(new Uint8Array(0))).toMatchObject({ ok: false });
    expect(refusal(new TextEncoder().encode("not a picture"))).toMatchObject({
      ok: false,
    });
    expect(refusal(Uint8Array.of(0xff, 0xd8))).toMatchObject({ ok: false });
  });
});
