/**
 * Why these tests matter: the example tests show each metadata block
 * leaving one hand-built file; a strip that holds for one layout and one
 * size can still copy a block through for another, grow a file, or throw
 * on a damaged one. These sweep the parameters the conclusions rest on:
 *
 * - the picture's size (JPEG width and height, WebP bitstream length
 *   with and without its pad byte, the count of scans and frames);
 * - the segment layout (every combination of metadata blocks, their
 *   place before or after the image data, both Exif byte orders, with
 *   and without the "Exif" header, every orientation 1 to 8 or none);
 * - an AVIF's layout (iloc version 0 to 2, base offsets, several extents
 *   per item, the image in the idat, several mdats);
 * - the filler image bytes (the seed);
 * - damaged input (every cut of a file, random byte changes, random
 *   bytes behind each format's signature).
 *
 * For a whole file the strip must drop every metadata block, keep the
 * image data byte for byte, never grow the file and give the same bytes
 * when run again. For a cut or changed file it must refuse or give a
 * file that holds to the same rules, and never throw.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  avifWith,
  concat,
  exifTiff,
  gifWith,
  holdsSecret,
  imageDataOf,
  jpegWith,
  pngWith,
  webpWith,
} from "../test-support/metadata-pictures.js";
import { exifOrientation, stripPictureMetadata } from "./picture-metadata.js";

const exifArb = fc.option(
  fc.record({
    orientation: fc.option(fc.integer({ min: 1, max: 8 }), {
      nil: undefined,
    }),
    littleEndian: fc.boolean(),
    gps: fc.boolean(),
  }),
  { nil: undefined },
);

const seed = fc.integer({ min: 1, max: 1_000_000 });

const jpegArb = fc
  .record({
    width: fc.integer({ min: 1, max: 4096 }),
    height: fc.integer({ min: 1, max: 4096 }),
    exif: exifArb,
    jfif: fc.boolean(),
    jfifThumbnail: fc.boolean(),
    xmp: fc.boolean(),
    iptc: fc.boolean(),
    comment: fc.boolean(),
    icc: fc.boolean(),
    adobe: fc.boolean(),
    vendor: fc.boolean(),
    mpf: fc.boolean(),
    scans: fc.integer({ min: 1, max: 5 }),
    trailer: fc.boolean(),
    fill: fc.boolean(),
    metadataBetweenScans: fc.boolean(),
    seed,
  })
  .map(({ exif, ...rest }) => ({
    orientation: exif?.orientation,
    bytes: jpegWith({ ...rest, exif: exif && exifTiff(exif) }),
  }));

const pngArb = fc
  .record({
    width: fc.integer({ min: 1, max: 4096 }),
    height: fc.integer({ min: 1, max: 4096 }),
    exif: exifArb,
    exifPrefixed: fc.boolean(),
    exifAfterData: fc.boolean(),
    text: fc.boolean(),
    xmp: fc.boolean(),
    rawProfile: fc.boolean(),
    time: fc.boolean(),
    unknown: fc.boolean(),
    icc: fc.boolean(),
    animated: fc.boolean(),
    trailer: fc.boolean(),
    seed,
  })
  .map(({ exif, ...rest }) => ({
    orientation: exif?.orientation,
    bytes: pngWith({ ...rest, exif: exif && exifTiff(exif) }),
  }));

const webpArb = fc
  .record({
    extended: fc.boolean(),
    exif: exifArb,
    exifPrefixed: fc.boolean(),
    xmp: fc.boolean(),
    icc: fc.boolean(),
    alpha: fc.boolean(),
    frames: fc.integer({ min: 0, max: 4 }),
    unknown: fc.boolean(),
    lossless: fc.boolean(),
    trailer: fc.boolean(),
    dataLength: fc.integer({ min: 10, max: 600 }),
    seed,
  })
  .map(({ exif, ...rest }) => ({
    // A simple WebP holds no Exif; only the extended format keeps one.
    orientation: rest.extended ? exif?.orientation : undefined,
    bytes: webpWith({ ...rest, exif: exif && exifTiff(exif) }),
  }));

const gifArb = fc
  .record({
    comment: fc.boolean(),
    xmp: fc.boolean(),
    loop: fc.boolean(),
    plainText: fc.boolean(),
    frames: fc.integer({ min: 1, max: 5 }),
    trailer: fc.boolean(),
    seed,
  })
  .map((options) => ({ orientation: undefined, bytes: gifWith(options) }));

const anyPicture = fc.oneof(jpegArb, pngArb, webpArb, gifArb);

const avifLayout = fc.record({
  ilocVersion: fc.constantFrom(0 as const, 1 as const, 2 as const),
  baseOffset: fc.boolean(),
  extents: fc.integer({ min: 1, max: 4 }),
  mdats: fc.integer({ min: 1, max: 3 }),
  idat: fc.boolean(),
  offsetSize: fc.constantFrom(4 as const, 8 as const),
  lengthSize: fc.constantFrom(4 as const, 8 as const),
  indexSize: fc.constantFrom(0 as const, 4 as const),
});

const avifArb = avifLayout.map((layout) => ({
  orientation: undefined,
  bytes: avifWith(layout),
}));

/** The strip's catch-all reason: a read it did not bound. */
const BACKSTOP = { ok: false, reason: "it could not be read" };

/** The orientation the strip wrote back, read where each format keeps it. */
function writtenOrientation(out: Uint8Array): number {
  const text = String.fromCharCode(...out);
  for (const [name, skip] of [
    ["Exif\0\0", 6],
    ["eXIf", 4],
    ["EXIF", 8],
  ] as const) {
    const at = text.indexOf(name);
    if (at >= 0) return exifOrientation(out.subarray(at + skip));
  }
  return 1;
}

/** A strip result holds to the rules: no sentinel, no growth, stable. */
function expectSound(input: Uint8Array, out: Uint8Array): void {
  expect(holdsSecret(out)).toBe(false);
  expect(out.length).toBeLessThanOrEqual(input.length);
  expect(stripPictureMetadata(out)).toEqual({ ok: true, bytes: out });
}

describe("strip of a whole picture, any layout and size", () => {
  it("drops every metadata block, keeps the image data and orientation, grows nothing and is stable", () => {
    fc.assert(
      fc.property(anyPicture, ({ bytes, orientation }) => {
        const out = stripPictureMetadata(bytes);
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        expectSound(bytes, out.bytes);
        const imageData = imageDataOf(bytes);
        expect(imageData.length).toBeGreaterThan(0);
        expect(imageDataOf(out.bytes)).toEqual(imageData);
        expect(writtenOrientation(out.bytes)).toBe(orientation ?? 1);
      }),
      { numRuns: 400 },
    );
    // Many runs: slow on a loaded machine, not stuck.
  }, 30_000);

  // Why: an AVIF is kept byte for byte, so the check must read every
  // layout a muxer writes; one it misreads is refused or let through.
  it("keeps an AVIF with no metadata item as it is, in any layout", () => {
    fc.assert(
      fc.property(avifLayout, (layout) => {
        const avif = avifWith(layout);
        expect(stripPictureMetadata(avif)).toEqual({ ok: true, bytes: avif });
      }),
      { numRuns: 200 },
    );
  });

  it("refuses an AVIF with a metadata item or unclaimed bytes, in any layout", () => {
    fc.assert(
      fc.property(
        avifLayout,
        fc.constantFrom(
          { exifItem: true },
          { xmpItem: true },
          { exifWithoutInfe: true },
          { orphanBytes: true },
        ),
        (layout, metadata) => {
          const out = stripPictureMetadata(
            avifWith({ ...layout, ...metadata }),
          );
          expect(out.ok).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("strip of a damaged picture", () => {
  // Why: a cut file is the common damage (an upload or copy that stopped);
  // without its trailer every cut loses the format's end, so every cut
  // must be refused rather than stored half-read.
  it("refuses every cut of a file without bytes after its end", () => {
    const files = [
      jpegWith({ exif: exifTiff({ orientation: 6 }), xmp: true, scans: 2 }),
      pngWith({ exif: exifTiff({ orientation: 3 }), text: true }),
      webpWith({ extended: true, exif: exifTiff({}), xmp: true, frames: 2 }),
      webpWith({ dataLength: 21 }),
      gifWith({ comment: true, xmp: true, frames: 2 }),
      avifWith({}),
      avifWith({ ilocVersion: 1, baseOffset: true, extents: 3, mdats: 2 }),
    ];
    for (const file of files) {
      for (let end = 0; end < file.length; end++) {
        const cut = stripPictureMetadata(file.subarray(0, end));
        expect(cut.ok, `cut at ${end} of ${file.length}`).toBe(false);
      }
    }
  });

  // Why: the catch-all turns a throw into a refusal, so "never throws"
  // only means something when the catch-all is never what answers.
  it("never throws on changed bytes, and what it keeps holds to the rules", () => {
    fc.assert(
      fc.property(
        fc.oneof(anyPicture, avifArb),
        fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), {
          minLength: 1,
          maxLength: 8,
        }),
        ({ bytes }, changes) => {
          const changed = Uint8Array.from(bytes);
          for (const [at, value] of changes)
            changed[at % changed.length] = value;
          const out = stripPictureMetadata(changed);
          expect(out).not.toEqual(BACKSTOP);
          // A refusal is its own fixed point; a kept file strips to itself.
          const again = out.ok ? stripPictureMetadata(out.bytes) : out;
          expect(again).toEqual(out);
          expect(out.ok ? out.bytes.length : 0).toBeLessThanOrEqual(
            changed.length,
          );
        },
      ),
      { numRuns: 600 },
    );
    // Many runs: slow on a loaded machine, not stuck.
  }, 30_000);

  it("never throws on random bytes behind each signature", () => {
    const signatures = [
      [0xff, 0xd8, 0xff],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
      [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
      [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70],
      [],
    ];
    fc.assert(
      fc.property(
        fc.constantFrom(...signatures),
        fc.uint8Array({ maxLength: 300 }),
        (signature, tail) => {
          const bytes = concat(signature, tail);
          const out = stripPictureMetadata(bytes);
          expect(out).not.toEqual(BACKSTOP);
          expect(out.ok ? out.bytes.length : 0).toBeLessThanOrEqual(
            bytes.length,
          );
        },
      ),
      { numRuns: 2000 },
    );
    // Many runs: slow on a loaded machine, not stuck.
  }, 30_000);
});
