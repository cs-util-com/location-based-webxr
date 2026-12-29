/**
 * Picture files with metadata, built from bytes for the tests of the
 * metadata strip (`editor/picture-metadata.ts`) and of the paths that
 * bring a picture into a tour. No real photo: every file is assembled
 * here, its image data is filler of the right shape, and every metadata
 * block (Exif GPS, XMP, IPTC, text chunks, comments, unknown chunks, the
 * bytes after a file's end) carries the text `SECRET`, so a test asks one
 * question of any output: does `SECRET` survive?
 *
 * `imageDataOf` is the tests' own reader of the parts a decoder draws
 * from (JPEG tables, frame and scans; PNG header, palette and data; WebP
 * bitstreams; GIF images): a strip must leave them byte-identical. It is
 * written apart from the strip on purpose, so the two do not share a bug.
 */
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";

/** The text every metadata block of these files holds. */
const SECRET = "SECRET-PLACE";

type Bytes = Uint8Array<ArrayBuffer>;
type Part = Uint8Array | readonly number[];

const latin1 = (text: string): number[] =>
  [...text].map((c) => c.charCodeAt(0) & 0xff);

export function concat(...parts: readonly Part[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const be16 = (v: number): number[] => [(v >>> 8) & 255, v & 255];
const be32 = (v: number): number[] => [
  (v >>> 24) & 255,
  (v >>> 16) & 255,
  (v >>> 8) & 255,
  v & 255,
];
const le32 = (v: number): number[] => be32(v).reverse();
const le24 = (v: number): number[] => [
  v & 255,
  (v >>> 8) & 255,
  (v >>> 16) & 255,
];

/** Whether `bytes` still hold `SECRET` anywhere. */
export function holdsSecret(bytes: Uint8Array): boolean {
  const needle = latin1(SECRET);
  outer: for (let i = 0; i + needle.length <= bytes.length; i++) {
    for (let k = 0; k < needle.length; k++) {
      if (bytes[i + k] !== needle[k]) continue outer;
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- Exif

export interface ExifOptions {
  /** The Orientation tag's value; absent: no such tag. */
  readonly orientation?: number | undefined;
  /** Intel byte order ("II") instead of Motorola ("MM"). */
  readonly littleEndian?: boolean;
  /** A GPS IFD (latitude reference and an area text holding SECRET). */
  readonly gps?: boolean;
}

/**
 * An Exif body (a TIFF structure): IFD0 with the orientation and the GPS
 * pointer, then the GPS IFD, then its text.
 */
export function exifTiff(options: ExifOptions = {}): Bytes {
  const { orientation, littleEndian = false, gps = true } = options;
  const u16 = (v: number) => (littleEndian ? be16(v).reverse() : be16(v));
  const u32 = (v: number) => (littleEndian ? le32(v) : be32(v));
  const entries: number[][] = [];
  const ifd0Count = (orientation === undefined ? 0 : 1) + (gps ? 1 : 0) || 1;
  const gpsAt = 8 + 2 + ifd0Count * 12 + 4;
  const secret = latin1(SECRET);
  const textAt = gpsAt + 2 + 2 * 12 + 4;
  if (orientation !== undefined) {
    entries.push([
      ...u16(0x0112),
      ...u16(3),
      ...u32(1),
      ...u16(orientation),
      0,
      0,
    ]);
  }
  if (gps) entries.push([...u16(0x8825), ...u16(4), ...u32(1), ...u32(gpsAt)]);
  if (entries.length === 0) {
    // ImageDescription, so IFD0 is never empty; its text holds SECRET too.
    entries.push([
      ...u16(0x010e),
      ...u16(2),
      ...u32(secret.length),
      ...u32(gpsAt),
    ]);
  }
  const ifd0 = [...u16(entries.length), ...entries.flat(), ...u32(0)];
  const gpsIfd = gps
    ? [
        ...u16(2),
        ...u16(0x0001),
        ...u16(2),
        ...u32(2),
        0x4e,
        0,
        0,
        0,
        ...u16(0x001c),
        ...u16(7),
        ...u32(secret.length),
        ...u32(textAt),
        ...u32(0),
      ]
    : [];
  return concat(
    littleEndian ? [0x49, 0x49] : [0x4d, 0x4d],
    u16(42),
    u32(8),
    ifd0,
    gpsIfd,
    secret,
  );
}

const XMP_PACKET = latin1(
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description exif:GPSLatitude="${SECRET}"/></x:xmpmeta>`,
);

// ---------------------------------------------------------------- JPEG

export interface JpegOptions {
  readonly width?: number;
  readonly height?: number;
  /** An Exif APP1 with this body (`exifTiff`). */
  readonly exif?: Uint8Array | undefined;
  readonly jfif?: boolean;
  readonly xmp?: boolean;
  /** A Photoshop APP13 (IPTC). */
  readonly iptc?: boolean;
  readonly comment?: boolean;
  readonly icc?: boolean;
  readonly adobe?: boolean;
  /** An APPn of a camera vendor (APP6 here). */
  readonly vendor?: boolean;
  /** A Multi-Picture APP2. */
  readonly mpf?: boolean;
  /** How many scans (a progressive file has several); default 1. */
  readonly scans?: number;
  /** A progressive frame (SOF2): a DC scan of all components, then
   *  one-component AC scans. Default: a baseline frame (SOF0). */
  readonly progressive?: boolean;
  /** Bytes after the end marker (a motion photo's video). */
  readonly trailer?: boolean;
  /** Fill bytes (0xFF) before a marker. */
  readonly fill?: boolean;
  /** Metadata between two scans (allowed by the format). */
  readonly metadataBetweenScans?: boolean;
  /** Filler image data: the same seed gives the same bytes. */
  readonly seed?: number;
  /** SECRET after the fields of the kept JFIF and Adobe segments. */
  readonly paddedHeaders?: boolean;
  /** A JFIF thumbnail (its pixels spell SECRET). */
  readonly jfifThumbnail?: boolean;
}

function segment(marker: number, body: Part): number[] {
  return [0xff, marker, ...be16(body.length + 2), ...body];
}

/** Entropy-coded filler: no 0xFF except a stuffed one and a restart. */
function scanData(seed: number, length: number): number[] {
  const out: number[] = [];
  let x = seed * 2654435761 + 1;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out.push((x >>> 16) % 0xff);
  }
  return [...out, 0xff, 0x00, 0x12, 0xff, 0xd0, 0x34, 0x56];
}

/** A baseline or progressive JPEG with the asked metadata. */
export function jpegWith(options: JpegOptions = {}): Bytes {
  const { width = 16, height = 8, scans = 1, seed = 1 } = options;
  const meta: number[] = [];
  const pad = options.paddedHeaders === true ? latin1(SECRET) : [];
  if (options.jfif !== false) {
    const thumbnail = options.jfifThumbnail === true;
    meta.push(
      ...segment(0xe0, [
        ...latin1("JFIF\0"),
        ...[1, 1, 0, 0, 1, 0, 1],
        ...(thumbnail ? [SECRET.length, 1] : [0, 0]),
        ...(thumbnail ? latin1(SECRET.repeat(3)) : []),
        ...pad,
      ]),
    );
  }
  if (options.exif !== undefined) {
    meta.push(...segment(0xe1, [...latin1("Exif\0\0"), ...options.exif]));
  }
  if (options.xmp === true) {
    meta.push(
      ...segment(0xe1, [
        ...latin1("http://ns.adobe.com/xap/1.0/\0"),
        ...XMP_PACKET,
      ]),
    );
  }
  if (options.icc === true) {
    meta.push(
      ...segment(0xe2, [
        ...latin1("ICC_PROFILE\0"),
        1,
        1,
        ...latin1("a colour profile"),
      ]),
    );
  }
  if (options.mpf === true) {
    meta.push(...segment(0xe2, [...latin1("MPF\0"), ...latin1(SECRET)]));
  }
  if (options.vendor === true) {
    meta.push(...segment(0xe6, [...latin1("GoPro\0"), ...latin1(SECRET)]));
  }
  if (options.iptc === true) {
    meta.push(
      ...segment(0xed, [
        ...latin1("Photoshop 3.0\0"),
        ...latin1(`8BIM${SECRET}`),
      ]),
    );
  }
  if (options.adobe === true) {
    meta.push(
      ...segment(0xee, [...latin1("Adobe"), 0, 100, 0, 0, 0, 0, 1, ...pad]),
    );
  }
  if (options.comment === true) meta.push(...segment(0xfe, latin1(SECRET)));
  const fill = options.fill === true ? [0xff, 0xff] : [];
  const dqt = segment(0xdb, [
    0x00,
    ...Array.from({ length: 64 }, (_, i) => (i % 50) + 1),
  ]);
  const progressive = options.progressive === true;
  const sof = segment(progressive ? 0xc2 : 0xc0, [
    8,
    ...be16(height),
    ...be16(width),
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    0,
    3,
    0x11,
    0,
  ]);
  const dht = segment(0xc4, [
    0x00,
    1,
    ...Array.from({ length: 15 }, () => 0),
    0x05,
  ]);
  const sos = (s: number) =>
    segment(
      0xda,
      !progressive
        ? [3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0]
        : s === 0
          ? [3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 0, 0x01]
          : [1, ((s - 1) % 3) + 1, 0x00, 1, 63, 0],
    );
  const body: number[] = [...dqt, ...sof, ...dht];
  for (let s = 0; s < scans; s++) {
    if (s > 0 && options.metadataBetweenScans === true) {
      body.push(...segment(0xfe, latin1(SECRET)));
    }
    if (s > 0) body.push(...dht);
    body.push(...fill, ...sos(s), ...scanData(seed + s, 40 + s));
  }
  return concat(
    [0xff, 0xd8],
    meta,
    body,
    fill,
    [0xff, 0xd9],
    options.trailer === true ? latin1(`ftypmp42${SECRET}`) : [],
  );
}

// ---------------------------------------------------------------- PNG

export interface PngOptions {
  readonly width?: number;
  readonly height?: number;
  /** An eXIf chunk with this body; `exifPrefixed` puts "Exif\0\0" first. */
  readonly exif?: Uint8Array | undefined;
  readonly exifPrefixed?: boolean;
  /** The eXIf chunk after the image data instead of before it. */
  readonly exifAfterData?: boolean;
  readonly text?: boolean;
  readonly xmp?: boolean;
  /** ImageMagick's hex Exif in a zTXt chunk. */
  readonly rawProfile?: boolean;
  readonly time?: boolean;
  /** An ancillary chunk no reader knows (a content credential, say). */
  readonly unknown?: boolean;
  readonly icc?: boolean;
  /** An animated PNG (acTL, fcTL, fdAT). */
  readonly animated?: boolean;
  readonly trailer?: boolean;
  readonly seed?: number;
  /** SECRET inside the end chunk, whose length must be 0. */
  readonly paddedHeaders?: boolean;
}

export function pngChunk(type: string, data: Part): Bytes {
  const body = concat(latin1(type), data);
  return concat(be32(data.length), body, be32(crc32(body)));
}

/** A PNG with the asked metadata; its data chunks are filler. */
export function pngWith(options: PngOptions = {}): Bytes {
  const { width = 4, height = 3, seed = 1 } = options;
  const chunks: Bytes[] = [
    pngChunk("IHDR", [...be32(width), ...be32(height), 8, 6, 0, 0, 0]),
  ];
  const exif =
    options.exif === undefined
      ? null
      : pngChunk(
          "eXIf",
          concat(
            options.exifPrefixed === true ? latin1("Exif\0\0") : [],
            options.exif,
          ),
        );
  if (options.icc === true) {
    chunks.push(pngChunk("iCCP", [...latin1("profile\0"), 0, 1, 2, 3]));
  }
  if (exif !== null && options.exifAfterData !== true) chunks.push(exif);
  if (options.text === true)
    chunks.push(pngChunk("tEXt", latin1(`Comment\0${SECRET}`)));
  if (options.xmp === true) {
    chunks.push(
      pngChunk("iTXt", [
        ...latin1("XML:com.adobe.xmp\0\0\0\0\0"),
        ...XMP_PACKET,
      ]),
    );
  }
  if (options.rawProfile === true) {
    chunks.push(
      pngChunk("zTXt", [
        ...latin1("Raw profile type exif\0"),
        0,
        ...latin1(SECRET),
      ]),
    );
  }
  if (options.time === true)
    chunks.push(pngChunk("tIME", [7, 234, 12, 5, 10, 0, 0]));
  if (options.unknown === true) chunks.push(pngChunk("caBX", latin1(SECRET)));
  if (options.animated === true) {
    chunks.push(pngChunk("acTL", [...be32(2), ...be32(0)]));
    chunks.push(
      pngChunk("fcTL", [
        ...be32(0),
        ...be32(width),
        ...be32(height),
        ...Array.from({ length: 14 }, () => 0),
      ]),
    );
  }
  chunks.push(pngChunk("IDAT", scanData(seed, 24)));
  if (options.animated === true) {
    chunks.push(
      pngChunk("fcTL", [
        ...be32(1),
        ...be32(width),
        ...be32(height),
        ...Array.from({ length: 14 }, () => 0),
      ]),
    );
    chunks.push(pngChunk("fdAT", [...be32(2), ...scanData(seed + 1, 12)]));
  }
  if (exif !== null && options.exifAfterData === true) chunks.push(exif);
  chunks.push(
    pngChunk("IEND", options.paddedHeaders === true ? latin1(SECRET) : []),
  );
  return concat(
    [137, 80, 78, 71, 13, 10, 26, 10],
    ...chunks,
    options.trailer === true ? latin1(SECRET) : [],
  );
}

// ---------------------------------------------------------------- WebP

export interface WebpOptions {
  /** The extended format (a VP8X chunk); needed for every option below. */
  readonly extended?: boolean;
  readonly exif?: Uint8Array | undefined;
  readonly exifPrefixed?: boolean;
  readonly xmp?: boolean;
  readonly icc?: boolean;
  readonly alpha?: boolean;
  /** Animation frames, each with an unknown chunk inside. */
  readonly frames?: number;
  /** A chunk no reader knows. */
  readonly unknown?: boolean;
  /** A lossless bitstream (VP8L) instead of a lossy one. */
  readonly lossless?: boolean;
  readonly trailer?: boolean;
  /** The bitstream's length (an odd one needs a pad byte). */
  readonly dataLength?: number;
  readonly seed?: number;
  /** SECRET after the fields of VP8X (10 bytes) and ANIM (6 bytes). */
  readonly paddedHeaders?: boolean;
  /** SECRET after the fields of ANIM alone. */
  readonly paddedAnim?: boolean;
}

export function riffChunk(fourcc: string, data: Part): Bytes {
  return concat(
    latin1(fourcc),
    le32(data.length),
    data,
    data.length % 2 === 1 ? [0] : [],
  );
}

/** A WebP (simple or extended) with the asked metadata; its bitstreams
 *  are filler. */
export function webpWith(options: WebpOptions = {}): Bytes {
  const { seed = 1, dataLength = 21 } = options;
  const bitstream = riffChunk(
    options.lossless === true ? "VP8L" : "VP8 ",
    scanData(seed, dataLength),
  );
  const chunks: Bytes[] = [];
  if (options.extended === true) {
    const frames = options.frames ?? 0;
    const flags =
      (options.icc === true ? 0x20 : 0) |
      (options.alpha === true ? 0x10 : 0) |
      (options.exif !== undefined ? 0x08 : 0) |
      (options.xmp === true ? 0x04 : 0) |
      (frames > 0 ? 0x02 : 0);
    const pad = options.paddedHeaders === true ? latin1(SECRET) : [];
    chunks.push(
      riffChunk("VP8X", [flags, 0, 0, 0, ...le24(15), ...le24(7), ...pad]),
    );
    if (options.icc === true)
      chunks.push(riffChunk("ICCP", latin1("a colour profile")));
    if (frames > 0) {
      chunks.push(
        riffChunk("ANIM", [
          ...[0, 0, 0, 0, 0, 0],
          ...pad,
          ...(options.paddedAnim === true ? latin1(SECRET) : []),
        ]),
      );
      for (let f = 0; f < frames; f++) {
        chunks.push(
          riffChunk(
            "ANMF",
            concat(
              Array.from({ length: 16 }, (_, i) => (i === 15 ? 0 : f)),
              riffChunk("ALPH", scanData(seed + f, 5)),
              riffChunk("VP8 ", scanData(seed + f, 9)),
              riffChunk("ZZZZ", latin1(SECRET)),
            ),
          ),
        );
      }
    } else {
      if (options.alpha === true)
        chunks.push(riffChunk("ALPH", scanData(seed, 7)));
      chunks.push(bitstream);
    }
    if (options.exif !== undefined) {
      chunks.push(
        riffChunk(
          "EXIF",
          concat(
            options.exifPrefixed === true ? latin1("Exif\0\0") : [],
            options.exif,
          ),
        ),
      );
    }
    if (options.xmp === true) chunks.push(riffChunk("XMP ", XMP_PACKET));
    if (options.unknown === true)
      chunks.push(riffChunk("ZZZZ", latin1(SECRET)));
  } else {
    chunks.push(bitstream);
    if (options.unknown === true)
      chunks.push(riffChunk("ZZZZ", latin1(SECRET)));
  }
  const body = concat(latin1("WEBP"), ...chunks);
  return concat(
    latin1("RIFF"),
    le32(body.length),
    body,
    options.trailer === true ? latin1(SECRET) : [],
  );
}

// ---------------------------------------------------------------- GIF

export interface GifOptions {
  readonly comment?: boolean;
  readonly xmp?: boolean;
  readonly loop?: boolean;
  readonly frames?: number;
  readonly trailer?: boolean;
  readonly seed?: number;
  /** A plain text extension (text drawn over the picture) with SECRET. */
  readonly plainText?: boolean;
  /** SECRET in a sub-block after the fields of the loop and frame
   *  control extensions. */
  readonly paddedHeaders?: boolean;
}

function subBlocks(data: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.length; i += 255) {
    const part = data.slice(i, i + 255);
    out.push(part.length, ...part);
  }
  return [...out, 0];
}

/** A GIF with the asked metadata; its image data is filler. */
export function gifWith(options: GifOptions = {}): Bytes {
  const { frames = 1, seed = 1 } = options;
  const out: number[] = [
    ...latin1("GIF89a"),
    4,
    0,
    3,
    0,
    0x80,
    0,
    0,
    0,
    0,
    0,
    255,
    255,
    255,
  ];
  const pad =
    options.paddedHeaders === true ? [SECRET.length, ...latin1(SECRET)] : [];
  if (options.loop === true) {
    out.push(0x21, 0xff, 11, ...latin1("NETSCAPE2.0"), 3, 1, 0, 0, ...pad, 0);
  }
  if (options.plainText === true) {
    out.push(
      0x21,
      0x01,
      12,
      ...Array.from({ length: 12 }, () => 0),
      ...subBlocks(latin1(SECRET)),
    );
  }
  if (options.xmp === true) {
    out.push(
      0x21,
      0xff,
      11,
      ...latin1("XMP DataXMP"),
      ...subBlocks(XMP_PACKET),
    );
  }
  if (options.comment === true)
    out.push(0x21, 0xfe, ...subBlocks(latin1(SECRET)));
  for (let f = 0; f < frames; f++) {
    out.push(0x21, 0xf9, 4, 0, 10, 0, 0, ...pad, 0);
    out.push(
      0x2c,
      0,
      0,
      0,
      0,
      4,
      0,
      3,
      0,
      0,
      2,
      ...subBlocks(scanData(seed + f, 300)),
    );
  }
  out.push(0x3b);
  return concat(out, options.trailer === true ? latin1(SECRET) : []);
}

// ---------------------------------------------------------------- AVIF

function box(type: string, body: Part): Bytes {
  return concat(be32(body.length + 8), latin1(type), body);
}

function fullBox(type: string, version: number, body: Part): Bytes {
  return box(type, concat([version, 0, 0, 0], body));
}

export interface AvifOptions {
  /** An Exif item (with SECRET in its data). */
  readonly exifItem?: boolean;
  /** An XMP item (`mime`). */
  readonly xmpItem?: boolean;
  /** A top-level box no still picture needs (`uuid`, holding SECRET). */
  readonly uuid?: boolean;
  /** An animated AVIF's `moov`. */
  readonly moov?: boolean;
  /** A `free` box holding SECRET (how a tool "removes" a box in place). */
  readonly free?: boolean;
  /** A `uuid` box with SECRET among the item properties. */
  readonly nestedUuid?: boolean;
  /** SECRET in the media data where no item points. */
  readonly orphanBytes?: boolean;
  /** SECRET (and a byte, so no whole brand) after the ftyp's brands. */
  readonly paddedFtyp?: boolean;
  /** An item reference box: `valid` names the one item; `padded` has
   *  SECRET after its ids; `hidden` spells SECRET in ids no item has. */
  readonly iref?: "valid" | "padded" | "hidden" | undefined;
  /** SECRET after the primary item's id. */
  readonly paddedPitm?: boolean;
  /** An Exif item's location and data, its item entry deleted. */
  readonly exifWithoutInfe?: boolean;
  /** The `iloc` box's version (0 to 2); 1 at least with `idat`. */
  readonly ilocVersion?: 0 | 1 | 2 | undefined;
  /** Offsets given from a base offset (the first mdat's body). */
  readonly baseOffset?: boolean;
  /** How many extents each item's data is cut into; default 1. */
  readonly extents?: number;
  /** How many mdat boxes the extents are dealt round; default 1. */
  readonly mdats?: number;
  /** The image's data in the `idat` box (construction method 1). */
  readonly idat?: boolean;
  /** How many `dinf` boxes, each saying "the data is in this file". */
  readonly dinf?: number;
  /** `iloc`'s offset field size in bytes; default 4. */
  readonly offsetSize?: 4 | 8 | undefined;
  /** `iloc`'s length field size in bytes; default 4. */
  readonly lengthSize?: 4 | 8 | undefined;
  /** `iloc`'s extent index size (written from version 1); default 0. */
  readonly indexSize?: 0 | 4 | undefined;
}

/** An `iref` with one auxiliary-image reference from item 1. */
function irefBox(kind: "valid" | "padded" | "hidden"): Bytes {
  const secret = latin1(`${SECRET}${SECRET.length % 2 === 0 ? "" : "!"}`);
  const to = kind === "hidden" ? secret : be16(1);
  return fullBox(
    "iref",
    0,
    box(
      "auxl",
      concat(
        be16(1),
        be16(to.length / 2),
        to,
        kind === "padded" ? latin1(SECRET) : [],
      ),
    ),
  );
}

/** An AVIF's box structure: ftyp, meta (with its item list, item
 *  locations and properties), one or more mdats. Each item's data sits
 *  where `iloc` points at it: in its extents, dealt round the mdats in
 *  turn, or in the `idat` for the image when asked. */
export function avifWith(options: AvifOptions = {}): Bytes {
  const infe = (id: number, type: string) =>
    fullBox("infe", 2, [...be16(id), 0, 0, ...latin1(type), 0]);
  const image = scanData(1, 30);
  const items: Bytes[] = [infe(1, "av01")];
  /** Item id and its data, in mdat order. */
  const data: [number, readonly number[]][] = [[1, image]];
  if (options.exifItem === true || options.exifWithoutInfe === true) {
    if (options.exifItem === true) items.push(infe(2, "Exif"));
    data.push([2, [0, 0, 0, 0, ...latin1(SECRET)]]);
  }
  if (options.xmpItem === true) {
    items.push(infe(3, "mime"));
    data.push([3, XMP_PACKET]);
  }
  const inIdat = options.idat === true;
  const version = Math.max(options.ilocVersion ?? 0, inIdat ? 1 : 0);
  const pieces = Math.max(1, options.extents ?? 1);
  const mdatCount = Math.max(1, options.mdats ?? 1);
  const bodies: number[][] = Array.from({ length: mdatCount }, () => []);
  const bodyOf = (k: number): number[] => {
    const body = bodies[k];
    if (body === undefined) throw new Error(`no mdat ${String(k)}`);
    return body;
  };
  const idatBody: number[] = [];
  interface Placed {
    readonly id: number;
    readonly method: number;
    readonly extents: { mdat: number; at: number; length: number }[];
  }
  const placed: Placed[] = [];
  let dealt = 0;
  for (const [id, d] of data) {
    const method = inIdat && id === 1 ? 1 : 0;
    const extents: Placed["extents"] = [];
    const size = Math.ceil(d.length / pieces);
    for (let from = 0; from < d.length; from += size) {
      const part = d.slice(from, from + size);
      if (method === 1) {
        extents.push({ mdat: -1, at: idatBody.length, length: part.length });
        idatBody.push(...part);
      } else {
        const k = dealt++ % mdatCount;
        const body = bodyOf(k);
        extents.push({ mdat: k, at: body.length, length: part.length });
        body.push(...part);
      }
    }
    placed.push({ id, method, extents });
  }
  if (options.orphanBytes === true)
    bodyOf(mdatCount - 1).push(...latin1(SECRET));
  const withBase = options.baseOffset === true;
  const count = (n: number) => (version < 2 ? be16(n) : be32(n));
  const offsetSize = options.offsetSize ?? 4;
  const lengthSize = options.lengthSize ?? 4;
  const indexSize = version >= 1 ? (options.indexSize ?? 0) : 0;
  /** A field of 4 or 8 bytes; an 8-byte one with a zero high word. */
  const field = (size: 4 | 8, v: number) =>
    size === 8 ? [...be32(0), ...be32(v)] : be32(v);
  const iloc = (starts: readonly number[]) => {
    const entries: number[] = [];
    for (const { id, method, extents } of placed) {
      const base = withBase && method === 0 ? (starts[0] ?? 0) : 0;
      entries.push(...count(id));
      if (version >= 1) entries.push(...be16(method));
      entries.push(...be16(0));
      if (withBase) entries.push(...be32(base));
      entries.push(...be16(extents.length));
      for (const e of extents) {
        const at = e.mdat < 0 ? e.at : (starts[e.mdat] ?? 0) + e.at;
        if (indexSize === 4) entries.push(...be32(0));
        entries.push(
          ...field(offsetSize, at - base),
          ...field(lengthSize, e.length),
        );
      }
    }
    return fullBox("iloc", version, [
      (offsetSize << 4) | lengthSize,
      (withBase ? 0x40 : 0) | indexSize,
      ...count(placed.length),
      ...entries,
    ]);
  };
  const meta = (starts: readonly number[]) =>
    fullBox(
      "meta",
      0,
      concat(
        fullBox("hdlr", 0, [
          0,
          0,
          0,
          0,
          ...latin1("pict"),
          ...Array.from({ length: 13 }, () => 0),
        ]),
        fullBox(
          "pitm",
          0,
          concat(be16(1), options.paddedPitm === true ? latin1(SECRET) : []),
        ),
        iloc(starts),
        fullBox("iinf", 0, concat(be16(items.length), ...items)),
        options.iref === undefined ? [] : irefBox(options.iref),
        box(
          "iprp",
          concat(
            box(
              "ipco",
              concat(
                fullBox("ispe", 0, [...be32(4), ...be32(3)]),
                options.nestedUuid === true
                  ? box("uuid", latin1(`0123456789abcdef${SECRET}`))
                  : [],
              ),
            ),
            fullBox("ipma", 0, [...be32(1), ...be16(1), 1, 0x81]),
          ),
        ),
        inIdat ? box("idat", idatBody) : [],
        ...Array.from({ length: options.dinf ?? 0 }, () =>
          box(
            "dinf",
            fullBox("dref", 0, concat(be32(1), box("url ", [0, 0, 0, 1]))),
          ),
        ),
      ),
    );
  const before = (starts: readonly number[]) =>
    concat(
      box(
        "ftyp",
        concat(
          latin1("avifmif1miafavif"),
          options.paddedFtyp === true ? latin1(`${SECRET}!`) : [],
        ),
      ),
      meta(starts),
      options.moov === true ? box("moov", latin1(SECRET)) : [],
      options.uuid === true
        ? box("uuid", latin1(`0123456789abcdef${SECRET}`))
        : [],
      options.free === true ? box("free", latin1(SECRET)) : [],
    );
  // The boxes before the mdats have the same size whatever offsets
  // `iloc` holds, so a first build places the mdats' bodies for the
  // second.
  const starts: number[] = [];
  let at = before(bodies.map(() => 0)).length + 8;
  for (const body of bodies) {
    starts.push(at);
    at += body.length + 8;
  }
  return concat(before(starts), ...bodies.map((body) => box("mdat", body)));
}

// ---------------------------------------------------- the image data

/**
 * The parts of a picture a decoder draws from, in order: what a metadata
 * strip must leave byte-identical. JPEG: every marker segment that is no
 * APPn or comment, and every scan's data; PNG: IHDR, PLTE, tRNS, IDAT,
 * acTL, fcTL, fdAT; WebP: VP8, VP8L, ALPH and ANIM (an animation frame's
 * header and bitstreams too); GIF: the screen, palettes, frame controls
 * and images. Throws on a file it cannot walk (these tests build them).
 */
export function imageDataOf(bytes: Uint8Array): Bytes {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegImageData(bytes);
  if (bytes[0] === 137 && bytes[1] === 80) return pngImageData(bytes);
  if (String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
    return webpImageData(
      bytes.subarray(
        8,
        8 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true),
      ),
    );
  }
  if (bytes[0] === 0x47) return gifImageData(bytes);
  throw new Error("no picture these tests build");
}

function jpegImageData(b: Uint8Array): Bytes {
  const parts: Uint8Array[] = [];
  let at = 2;
  for (;;) {
    // A strip that lost the end marker fails here instead of hanging.
    if (at >= b.length) throw new Error("the JPEG has no end marker");
    while (b[at] === 0xff && b[at + 1] === 0xff) at++;
    const marker = b[at + 1] ?? 0;
    if (marker === 0xd9) return concat(...parts);
    const end = at + 2 + (((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0));
    const isMeta = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!isMeta) parts.push(b.subarray(at + 1, end));
    at = end;
    if (marker === 0xda) {
      let i = at;
      while (!(
        b[i] === 0xff &&
        b[i + 1] !== 0 &&
        !((b[i + 1] ?? 0) >= 0xd0 && (b[i + 1] ?? 0) <= 0xd7)
      )) {
        if (i >= b.length) throw new Error("the JPEG scan has no end");
        i++;
      }
      parts.push(b.subarray(at, i));
      at = i;
    }
  }
}

function pngImageData(b: Uint8Array): Bytes {
  const keep = new Set([
    "IHDR",
    "PLTE",
    "tRNS",
    "IDAT",
    "acTL",
    "fcTL",
    "fdAT",
  ]);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Uint8Array[] = [];
  let at = 8;
  while (at < b.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (keep.has(type)) parts.push(b.subarray(at, at + 12 + length));
    at += 12 + length;
    if (type === "IEND") return concat(...parts);
  }
  // A strip that lost the end chunk fails here, not as a whole file.
  throw new Error("the PNG has no end chunk");
}

function webpImageData(body: Uint8Array): Bytes {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const parts: Part[] = [];
  let at = 4;
  while (at + 8 <= body.length) {
    const fourcc = String.fromCharCode(...body.subarray(at, at + 4));
    const size = view.getUint32(at + 4, true);
    const data = body.subarray(at + 8, at + 8 + size);
    if (["VP8 ", "VP8L", "ALPH", "ANIM"].includes(fourcc))
      parts.push(latin1(fourcc), data);
    if (fourcc === "ANMF") {
      parts.push(
        data.subarray(0, 16),
        webpImageData(concat(latin1("WEBP"), data.subarray(16))),
      );
    }
    at += 8 + size + (size % 2);
  }
  return concat(...parts);
}

function gifImageData(b: Uint8Array): Bytes {
  const parts: Uint8Array[] = [];
  const table = (packed: number) =>
    packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0;
  let at = 13 + table(b[10] ?? 0);
  parts.push(b.subarray(6, at));
  const blocks = (from: number) => {
    let i = from;
    while ((b[i] ?? 0) !== 0) {
      i += (b[i] ?? 0) + 1;
      if (i >= b.length) throw new Error("a GIF block has no end");
    }
    return i + 1;
  };
  for (;;) {
    if (at >= b.length) throw new Error("the GIF has no trailer");
    const kind = b[at];
    if (kind === 0x3b) return concat(...parts);
    if (kind === 0x2c) {
      const end = blocks(at + 10 + table(b[at + 9] ?? 0) + 1);
      parts.push(b.subarray(at, end));
      at = end;
    } else {
      const end = blocks(at + 2);
      if (b[at + 1] === 0xf9) parts.push(b.subarray(at, end));
      at = end;
    }
  }
}
