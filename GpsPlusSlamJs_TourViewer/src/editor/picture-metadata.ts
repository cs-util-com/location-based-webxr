/**
 * Takes the metadata out of a picture file before a tour stores it: the
 * place and time a photo was taken (Exif GPS, XMP, IPTC), text chunks,
 * comments, unknown blocks and whatever follows the file's end (a motion
 * photo's video). The image data is copied byte for byte, never decoded
 * or re-encoded, so a picture the editor keeps as it is keeps its pixels.
 *
 * Fail-closed: a file whose structure it cannot walk to the end is
 * refused, never stored as it came, since a file nobody could read cannot
 * be said to hold no location. Pure and dependency-free.
 *
 * @see picture-metadata.ts.md
 */

import { crc32 } from "../characters/png-text.js";

/** The strip's answer: the stored bytes, or why the file was refused. */
export type PictureStrip =
  | { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly reason: string };

/**
 * `bytes` without their metadata, by the format their first bytes name
 * (JPEG, PNG, WebP, GIF; an AVIF is checked and kept as it is). Never
 * throws: anything it cannot read is `{ ok: false, reason }`.
 */
export function stripPictureMetadata(bytes: Uint8Array): PictureStrip {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return stripJpeg(bytes);
    }
    if (startsWith(bytes, 0, PNG_SIGNATURE)) return stripPng(bytes);
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
      return stripWebp(bytes);
    }
    if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") {
      return stripGif(bytes);
    }
    if (ascii(bytes, 4, 4) === "ftyp") return checkAvif(bytes);
    return refused("it is no JPEG, PNG, WebP, GIF or AVIF picture");
  } catch {
    // Every read below is bounds-checked; this is the fail-closed backstop.
    return refused("it could not be read");
  }
}

// ------------------------------------------------------------- helpers

type Bytes = Uint8Array<ArrayBuffer>;

const refused = (reason: string): PictureStrip => ({ ok: false, reason });
const kept = (parts: readonly Uint8Array[]): PictureStrip => ({
  ok: true,
  bytes: concat(parts),
});

function concat(parts: readonly Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** `n` bytes at `at` as Latin-1 text; shorter when the file ends. */
function ascii(bytes: Uint8Array, at: number, n: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + n));
}

function startsWith(
  bytes: Uint8Array,
  at: number,
  prefix: readonly number[],
): boolean {
  return (
    at + prefix.length <= bytes.length &&
    prefix.every((b, i) => bytes[at + i] === b)
  );
}

const codes = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

const u16be = (b: Uint8Array, i: number): number =>
  ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32be = (b: Uint8Array, i: number): number =>
  ((b[i] ?? 0) * 0x1000000 +
    (((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>>
  0;
const u32le = (b: Uint8Array, i: number): number =>
  ((b[i + 3] ?? 0) * 0x1000000 +
    (((b[i + 2] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i] ?? 0))) >>>
  0;
const be32 = (v: number): number[] => [
  (v >>> 24) & 255,
  (v >>> 16) & 255,
  (v >>> 8) & 255,
  v & 255,
];
const le32 = (v: number): number[] => be32(v).reverse();

// --------------------------------------------------------- orientation

const EXIF_HEADER = codes("Exif\0\0");
const ORIENTATION_TAG = 0x0112;
const TIFF_SHORT = 3;

/**
 * The Orientation tag (1 to 8) of IFD0 in an Exif body (a TIFF
 * structure, after any "Exif\0\0"); 1, the upright default, for a body
 * without it or one that does not read. Only an IFD0 that fits whole,
 * its next-IFD link included, counts, so the minimal body written back
 * (`orientationTiff`, 26 bytes) is never longer than the one it replaces.
 */
export function exifOrientation(exif: Uint8Array): number {
  const t = startsWith(exif, 0, EXIF_HEADER) ? exif.subarray(6) : exif;
  const little = t[0] === 0x49 && t[1] === 0x49;
  if (!little && !(t[0] === 0x4d && t[1] === 0x4d)) return 1;
  const u16 = (i: number) =>
    little ? (t[i] ?? 0) | ((t[i + 1] ?? 0) << 8) : u16be(t, i);
  const u32 = (i: number) => (little ? u32le(t, i) : u32be(t, i));
  if (u16(2) !== 42) return 1;
  const ifd = u32(4);
  if (ifd < 8 || ifd + 2 > t.length) return 1;
  const count = u16(ifd);
  if (count === 0 || ifd + 2 + count * 12 + 4 > t.length) return 1;
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (
      u16(entry) === ORIENTATION_TAG &&
      u16(entry + 2) === TIFF_SHORT &&
      u32(entry + 4) === 1
    ) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** An Exif body holding the orientation and nothing else: a big-endian
 *  TIFF header, IFD0 with one SHORT entry, no next IFD (26 bytes). */
export function orientationTiff(orientation: number): Bytes {
  return Uint8Array.from([
    0x4d,
    0x4d,
    0,
    42,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    TIFF_SHORT,
    0,
    0,
    0,
    1,
    0,
    orientation & 0xff,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}

// ---------------------------------------------------------------- JPEG

const SOS = 0xda;
const EOI = 0xd9;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;
const COM = 0xfe;
const DHT = 0xc4;
const DAC = 0xcc;
const DQT = 0xdb;
const DNL = 0xdc;
const DRI = 0xdd;
/** The frame headers SOF0-SOF15, less DHT, JPG and DAC. */
const isFrame = (m: number) =>
  m >= 0xc0 && m <= 0xcf && m !== DHT && m !== 0xc8 && m !== DAC;

/** APPn segments kept, by the identifier their body starts with: the
 *  JFIF header, the ICC colour profile and Adobe's colour transform
 *  (which a decoder needs). Every other APPn is metadata and is dropped. */
const KEPT_APP = new Map<number, number[]>([
  [APP0, codes("JFIF\0")],
  [APP2, codes("ICC_PROFILE\0")],
  [APP14, codes("Adobe")],
]);

/** Whether a table or header segment's length is what its own fields
 *  say, so a damaged marker cannot pass metadata off as a table. */
function tableFits(marker: number, body: Uint8Array): boolean {
  const n = body.length;
  if (isFrame(marker)) return n >= 6 && n === 6 + 3 * (body[5] ?? 0);
  if (marker === SOS) return n >= 1 && n === 4 + 2 * (body[0] ?? 0);
  if (marker === DRI || marker === DNL) return n === 2;
  if (marker === DAC) return n % 2 === 0;
  if (marker === DQT) {
    let at = 0;
    while (at < n) at += 1 + ((body[at] ?? 0) >> 4 === 0 ? 64 : 128);
    return at === n && n > 0;
  }
  if (marker === DHT) {
    let at = 0;
    while (at + 17 <= n) {
      let symbols = 0;
      for (let i = 1; i <= 16; i++) symbols += body[at + i] ?? 0;
      at += 17 + symbols;
    }
    return at === n && n > 0;
  }
  return false;
}

function stripJpeg(b: Uint8Array): PictureStrip {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let at = 2;
  let frame = false;
  let scan = false;
  let exifSeen = false;
  for (;;) {
    if (at >= b.length) return refused("the JPEG ends before its end marker");
    if (b[at] !== 0xff)
      return refused("a JPEG segment starts without a marker");
    while (b[at] === 0xff) at += 1; // fill bytes
    if (at >= b.length) return refused("the JPEG ends before its end marker");
    const marker = b[at] ?? 0;
    at += 1;
    if (marker === EOI) {
      if (!scan) return refused("the JPEG has no image data");
      // Whatever follows the end marker (a second image, a motion
      // photo's video) is left out.
      parts.push(Uint8Array.of(0xff, EOI));
      return kept(parts);
    }
    if (at + 2 > b.length) return refused("a JPEG segment is cut short");
    const length = u16be(b, at);
    const end = at + length;
    if (length < 2 || end > b.length) {
      return refused("a JPEG segment is cut short");
    }
    const body = b.subarray(at + 2, end);
    const whole = b.subarray(at - 2, end); // 0xFF, the marker, the segment
    at = end;
    if (marker >= APP0 && marker <= 0xef) {
      const id = KEPT_APP.get(marker);
      if (id !== undefined && startsWith(body, 0, id)) parts.push(whole);
      else if (
        marker === APP1 &&
        !exifSeen &&
        startsWith(body, 0, EXIF_HEADER)
      ) {
        exifSeen = true;
        const orientation = exifOrientation(body.subarray(6));
        if (orientation !== 1) {
          const exif = [...EXIF_HEADER, ...orientationTiff(orientation)];
          parts.push(
            Uint8Array.from([0xff, APP1, 0, exif.length + 2, ...exif]),
          );
        }
      }
      continue;
    }
    if (marker === COM) continue;
    if (!(isFrame(marker) || [DHT, DAC, DQT, DNL, DRI, SOS].includes(marker))) {
      return refused(
        `the JPEG holds a marker it cannot read (0x${marker.toString(16)})`,
      );
    }
    if (!tableFits(marker, body)) {
      return refused("a JPEG table does not match its length");
    }
    parts.push(whole);
    if (isFrame(marker)) frame = true;
    if (marker !== SOS) continue;
    if (!frame) return refused("the JPEG has image data before its frame");
    // The scan's entropy-coded data runs to the next marker: a 0xFF
    // followed by neither a stuffed zero nor a restart marker.
    let i = at;
    for (;;) {
      i = b.indexOf(0xff, i);
      if (i < 0 || i + 1 >= b.length) {
        return refused("the JPEG ends inside its image data");
      }
      const next = b[i + 1] ?? 0;
      if (next === 0 || (next >= 0xd0 && next <= 0xd7)) i += 2;
      else break;
    }
    parts.push(b.subarray(at, i));
    at = i;
    scan = true;
  }
}

// ---------------------------------------------------------------- PNG

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Chunks that hold the image or describe how to draw it: the critical
 *  four, transparency, colour (gamma, primaries, profile, colour coding,
 *  HDR levels), significant bits, background, histogram, pixel density
 *  and an animation's control and frames. Every other ancillary chunk is
 *  dropped: text (tEXt, zTXt, iTXt, where XMP and hex Exif live), eXIf,
 *  tIME and chunks no reader knows (content credentials among them). */
const PNG_KEPT = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "cHRM",
  "gAMA",
  "iCCP",
  "sBIT",
  "sRGB",
  "cICP",
  "mDCV",
  "cLLI",
  "bKGD",
  "hIST",
  "pHYs",
  "acTL",
  "fcTL",
  "fdAT",
]);

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

function pngChunk(type: string, data: Uint8Array): Bytes {
  const body = concat([Uint8Array.from(codes(type)), data]);
  return concat([
    Uint8Array.from(be32(data.length)),
    body,
    Uint8Array.from(be32(crc32(body))),
  ]);
}

function stripPng(b: Uint8Array): PictureStrip {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let at = 8;
  let exifSeen = false;
  for (;;) {
    if (at + 12 > b.length) return refused("the PNG ends before its end chunk");
    const length = u32be(b, at);
    const end = at + 12 + length;
    if (length > 0x7fffffff || end > b.length) {
      return refused("a PNG chunk is cut short");
    }
    if (![0, 1, 2, 3].every((k) => isLetter(b[at + 4 + k] ?? 0))) {
      return refused("a PNG chunk has no name");
    }
    const type = ascii(b, at + 4, 4);
    if (at === 8 && (type !== "IHDR" || length !== 13)) {
      return refused("the PNG does not start with its header");
    }
    if (PNG_KEPT.has(type)) parts.push(b.subarray(at, end));
    else if (type === "eXIf") {
      if (!exifSeen) {
        exifSeen = true;
        const orientation = exifOrientation(b.subarray(at + 8, end - 4));
        if (orientation !== 1) {
          parts.push(pngChunk("eXIf", orientationTiff(orientation)));
        }
      }
    } else if (((b[at + 4] ?? 0) & 0x20) === 0) {
      // A critical chunk (upper-case first letter) no decoder skips.
      return refused(`the PNG holds a chunk it cannot read (${type})`);
    }
    at = end;
    // Whatever follows IEND is left out.
    if (type === "IEND") return kept(parts);
  }
}

// ---------------------------------------------------------------- WebP

interface RiffChunk {
  readonly fourcc: string;
  readonly data: Uint8Array;
}

/** The chunks from `from` to `to`, each padded to an even length; null
 *  when one runs past `to`. */
function riffChunks(
  b: Uint8Array,
  from: number,
  to: number,
): RiffChunk[] | null {
  const chunks: RiffChunk[] = [];
  let at = from;
  while (at < to) {
    if (at + 8 > to) return null;
    const size = u32le(b, at + 4);
    const end = at + 8 + size;
    if (end + (size % 2) > to) return null;
    chunks.push({ fourcc: ascii(b, at, 4), data: b.subarray(at + 8, end) });
    at = end + (size % 2);
  }
  return chunks;
}

function riffChunk(fourcc: string, data: Uint8Array): Bytes {
  return concat([
    Uint8Array.from([...codes(fourcc), ...le32(data.length)]),
    data,
    data.length % 2 === 1 ? Uint8Array.of(0) : new Uint8Array(0),
  ]);
}

const WEBP_BITSTREAMS = new Set(["VP8 ", "VP8L"]);
/** The VP8X flags for Exif and XMP. */
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function stripWebp(b: Uint8Array): PictureStrip {
  const size = u32le(b, 4);
  const riffEnd = 8 + size;
  if (size < 4 || riffEnd > b.length) return refused("the WebP is cut short");
  const chunks = riffChunks(b, 12, riffEnd);
  const first = chunks?.[0];
  if (chunks === null || first === undefined) {
    return refused("a WebP chunk is cut short");
  }
  const out: Uint8Array[] = [];
  if (WEBP_BITSTREAMS.has(first.fourcc)) {
    // The simple format: one bitstream, which holds no metadata.
    out.push(riffChunk(first.fourcc, first.data));
  } else if (first.fourcc === "VP8X" && first.data.length >= 10) {
    let image = false;
    let exif = false;
    for (const chunk of chunks.slice(1)) {
      const { fourcc, data } = chunk;
      if (
        WEBP_BITSTREAMS.has(fourcc) ||
        ["ALPH", "ICCP", "ANIM"].includes(fourcc)
      ) {
        out.push(riffChunk(fourcc, data));
        image ||= WEBP_BITSTREAMS.has(fourcc);
      } else if (fourcc === "ANMF") {
        const frame = animationFrame(data);
        if (frame === null)
          return refused("a WebP animation frame does not read");
        out.push(riffChunk("ANMF", frame));
        image = true;
      } else if (fourcc === "EXIF" && !exif) {
        exif = true;
        const orientation = exifOrientation(data);
        if (orientation !== 1)
          out.push(riffChunk("EXIF", orientationTiff(orientation)));
      }
      // XMP, a second EXIF and chunks no reader knows are left out.
    }
    if (!image) return refused("the WebP has no image data");
    const header = Uint8Array.from(first.data);
    const wroteExif = out.some((c) => ascii(c, 0, 4) === "EXIF");
    header[0] =
      ((header[0] ?? 0) & ~(VP8X_EXIF | VP8X_XMP)) |
      (wroteExif ? VP8X_EXIF : 0);
    out.unshift(riffChunk("VP8X", header));
  } else {
    return refused("the WebP does not start with an image chunk");
  }
  const body = concat([Uint8Array.from(codes("WEBP")), ...out]);
  // Whatever follows the RIFF's own length is left out.
  return kept([
    Uint8Array.from([...codes("RIFF"), ...le32(body.length)]),
    body,
  ]);
}

/** An ANMF frame's data with only its image chunks (alpha and
 *  bitstream) after its 16-byte header; null when it does not read. */
function animationFrame(data: Uint8Array): Bytes | null {
  if (data.length < 16) return null;
  const inner = riffChunks(data, 16, data.length);
  if (inner === null) return null;
  const image = inner.filter(
    (c) => c.fourcc === "ALPH" || WEBP_BITSTREAMS.has(c.fourcc),
  );
  if (!image.some((c) => WEBP_BITSTREAMS.has(c.fourcc))) return null;
  return concat([
    data.subarray(0, 16),
    ...image.map((c) => riffChunk(c.fourcc, c.data)),
  ]);
}

// ---------------------------------------------------------------- GIF

/** Application extensions kept: the loop count (two spellings) and the
 *  colour profile. Others (XMP among them) are dropped, as are comments. */
const GIF_KEPT_APPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"]);
const GIF_IMAGE = 0x2c;
const GIF_EXTENSION = 0x21;
const GIF_TRAILER = 0x3b;
const GIF_FRAME_CONTROL = 0xf9;
const GIF_PLAIN_TEXT = 0x01;
const GIF_APPLICATION = 0xff;

/** The size of a colour table a packed field announces (0 for none). */
const colourTable = (packed: number) =>
  packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0;

/** The end of the data sub-blocks starting at `at`, past their
 *  terminator; -1 when the file ends first. */
function subBlocksEnd(b: Uint8Array, at: number): number {
  let i = at;
  for (;;) {
    if (i >= b.length) return -1;
    const n = b[i] ?? 0;
    i += 1;
    if (n === 0) return i;
    i += n;
  }
}

function stripGif(b: Uint8Array): PictureStrip {
  let at = 13 + colourTable(b[10] ?? 0);
  if (at > b.length) return refused("the GIF is cut short");
  const parts: Uint8Array[] = [b.subarray(0, at)];
  let images = 0;
  for (;;) {
    if (at >= b.length) return refused("the GIF ends before its trailer");
    const kind = b[at];
    if (kind === GIF_TRAILER) {
      if (images === 0) return refused("the GIF has no image");
      parts.push(Uint8Array.of(GIF_TRAILER)); // what follows is left out
      return kept(parts);
    }
    let end: number;
    let keep: boolean;
    if (kind === GIF_IMAGE) {
      const data = at + 10 + colourTable(b[at + 9] ?? 0) + 1;
      end = data > b.length ? -1 : subBlocksEnd(b, data);
      keep = true;
      images += 1;
    } else if (kind === GIF_EXTENSION) {
      const label = b[at + 1];
      end = subBlocksEnd(b, at + 2);
      keep =
        label === GIF_FRAME_CONTROL ||
        label === GIF_PLAIN_TEXT ||
        (label === GIF_APPLICATION &&
          b[at + 2] === 11 &&
          GIF_KEPT_APPS.has(ascii(b, at + 3, 11)));
    } else {
      return refused("the GIF holds a block it cannot read");
    }
    if (end < 0) return refused("a GIF block is cut short");
    if (keep) parts.push(b.subarray(at, end));
    at = end;
  }
}

// ---------------------------------------------------------------- AVIF

interface Box {
  readonly type: string;
  readonly body: number;
  readonly end: number;
}

/** The boxes from `from` to `to`; null when one runs past `to`. */
function boxes(b: Uint8Array, from: number, to: number): Box[] | null {
  const out: Box[] = [];
  let at = from;
  while (at < to) {
    if (at + 8 > to) return null;
    let size = u32be(b, at);
    let body = at + 8;
    if (size === 1) {
      if (at + 16 > to || u32be(b, at + 8) !== 0) return null;
      size = u32be(b, at + 12);
      body = at + 16;
    } else if (size === 0) size = to - at;
    const end = at + size;
    if (end < body || end > to) return null;
    out.push({ type: ascii(b, at + 4, 4), body, end });
    at = end;
  }
  return out;
}

/** Top-level boxes of a still AVIF; anything else (an animation's
 *  `moov`, a `uuid` box with XMP) is refused. */
const AVIF_TOP = new Set(["ftyp", "meta", "mdat", "free", "skip"]);
/** The children of its `meta` box. */
const AVIF_META = new Set([
  "hdlr",
  "pitm",
  "iloc",
  "iinf",
  "iref",
  "iprp",
  "idat",
  "dinf",
  "grpl",
]);
/** Item types that are image data: an AV1 image, a grid or overlay of
 *  them, a derived identity image, a tone map (HDR gain map). An `Exif`
 *  or `mime` (XMP) item is refused. */
const AVIF_IMAGE_ITEMS = new Set(["av01", "grid", "iovl", "iden", "tmap"]);

/**
 * An AVIF is not rewritten (its item locations are absolute offsets):
 * it is kept as it is when its boxes hold image items only, and refused
 * when it carries an Exif or XMP item or a box this check does not know.
 */
function checkAvif(b: Uint8Array): PictureStrip {
  const top = boxes(b, 0, b.length);
  if (top === null || top[0]?.type !== "ftyp")
    return refused("the AVIF is cut short");
  const unknown = top.find((x) => !AVIF_TOP.has(x.type));
  if (unknown !== undefined)
    return refused(`the AVIF holds a ${unknown.type} box`);
  const metas = top.filter((x) => x.type === "meta");
  const meta = metas[0];
  if (meta === undefined || metas.length > 1)
    return refused("the AVIF has no single item list");
  const children = boxes(b, meta.body + 4, meta.end);
  if (children === null) return refused("the AVIF's items are cut short");
  const odd = children.find((x) => !AVIF_META.has(x.type));
  if (odd !== undefined) return refused(`the AVIF holds a ${odd.type} box`);
  // Its image data sits in an `mdat` box or in the item list's `idat`;
  // a file with neither was cut before it.
  if (
    !top.some((x) => x.type === "mdat") &&
    !children.some((x) => x.type === "idat")
  )
    return refused("the AVIF has no image data");
  const lists = children.filter((x) => x.type === "iinf");
  const list = lists[0];
  if (list === undefined || lists.length > 1)
    return refused("the AVIF has no single item list");
  const count = b[list.body] === 0 ? 2 : 4;
  const entries = boxes(b, list.body + 4 + count, list.end);
  if (entries === null) return refused("the AVIF's items are cut short");
  for (const entry of entries) {
    const version = b[entry.body] ?? 0;
    if (entry.type !== "infe" || version < 2)
      return refused("an AVIF item does not read");
    const typeAt = entry.body + 4 + (version === 2 ? 4 : 6);
    if (typeAt + 4 > entry.end) return refused("an AVIF item does not read");
    const type = ascii(b, typeAt, 4);
    if (!AVIF_IMAGE_ITEMS.has(type))
      return refused(`the AVIF carries a ${type} item`);
  }
  return kept([b]);
}
