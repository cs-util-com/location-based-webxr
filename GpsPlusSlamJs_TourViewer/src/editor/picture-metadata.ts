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

import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";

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

/** Whether a kept APPn holds its fields and nothing after them: JFIF is
 *  14 bytes and its thumbnail's RGB pixels, Adobe 12 bytes. The ICC
 *  profile's length is its own. */
function appFits(marker: number, body: Uint8Array): boolean {
  if (marker === APP0)
    return body.length === 14 + 3 * (body[12] ?? 0) * (body[13] ?? 0);
  if (marker === APP14) return body.length === 12;
  return true;
}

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
      if (id !== undefined && startsWith(body, 0, id)) {
        if (!appFits(marker, body))
          return refused("a JPEG header is longer than its fields");
        // A JFIF thumbnail is a second, older picture of the scene (often
        // the uncropped one): the header goes back without it.
        parts.push(
          marker === APP0 && body.length > 14
            ? Uint8Array.of(0xff, APP0, 0, 16, ...body.subarray(0, 12), 0, 0)
            : whole,
        );
      } else if (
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

/** The lengths a kept chunk may have, [least, most], for every chunk
 *  whose fields fix them: anything past those fields would be a payload
 *  the strip cannot vouch for. iCCP, IDAT and fdAT hold compressed data
 *  of their own length. The palette and the colour chunks go by the
 *  header (`pngLengthFits`, `PNG_BY_COLOUR`). */
const PNG_LENGTHS = new Map<string, readonly [number, number]>([
  ["IHDR", [13, 13]],
  ["IEND", [0, 0]],
  ["gAMA", [4, 4]],
  ["cHRM", [32, 32]],
  ["sRGB", [1, 1]],
  ["cICP", [4, 4]],
  ["mDCV", [24, 24]],
  ["cLLI", [8, 8]],
  ["pHYs", [9, 9]],
  ["acTL", [8, 8]],
  ["fcTL", [26, 26]],
]);

/** The one length the colour type (IHDR) gives sBIT, bKGD and tRNS; a
 *  colour type missing from a row may not have that chunk. A palette's
 *  tRNS and hIST go by its entry count instead (`pngLengthFits`). */
const PNG_BY_COLOUR = new Map<string, Readonly<Record<number, number>>>([
  ["sBIT", { 0: 1, 2: 3, 3: 3, 4: 2, 6: 4 }],
  ["bKGD", { 0: 2, 2: 6, 3: 1, 4: 2, 6: 6 }],
  ["tRNS", { 0: 2, 2: 6 }],
]);

/** What a PNG's header and palette fix for the chunks after them. */
interface PngLayout {
  readonly colour: number;
  readonly depth: number;
  readonly entries: number;
}

function pngLengthFits(
  type: string,
  length: number,
  first: boolean,
  { colour, depth, entries }: PngLayout,
): boolean {
  if (type === "IHDR" && !first) return false; // one header, first
  // A palette for colour types 2, 3 and 6 only: 1 to 256 entries, and
  // for 3 no more than its bit depth can index.
  if (type === "PLTE")
    return (
      length >= 3 &&
      length <= 768 &&
      length % 3 === 0 &&
      (colour === 2 ||
        colour === 6 ||
        (colour === 3 && length / 3 <= 1 << depth))
    );
  if (type === "hIST") return entries > 0 && length === 2 * entries;
  if (type === "tRNS" && colour === 3) return length >= 1 && length <= entries;
  const byColour = PNG_BY_COLOUR.get(type);
  if (byColour !== undefined) return byColour[colour] === length;
  const range = PNG_LENGTHS.get(type);
  return range === undefined || (length >= range[0] && length <= range[1]);
}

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
  let entries = 0; // the palette's, once PLTE is read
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
    if (PNG_KEPT.has(type)) {
      // IHDR's bit depth and colour type are bytes 8 and 9 of its data
      // (file bytes 24 and 25).
      const layout = { colour: b[25] ?? 0, depth: b[24] ?? 0, entries };
      if (!pngLengthFits(type, length, at === 8, layout))
        return refused(`a PNG ${type} chunk is not the length it must be`);
      if (type === "PLTE") entries = length / 3;
      parts.push(b.subarray(at, end));
    } else if (type === "eXIf") {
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
  } else if (first.fourcc === "VP8X" && first.data.length === 10) {
    let image = false;
    let exif = false;
    for (const chunk of chunks.slice(1)) {
      const { fourcc, data } = chunk;
      if (fourcc === "ANIM" && data.length !== 6) {
        return refused("a WebP ANIM chunk is not the length it must be");
      }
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
 *  colour profile. Others (XMP among them) are dropped, as are comments
 *  and plain text. */
const GIF_KEPT_APPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"]);
const GIF_IMAGE = 0x2c;
const GIF_EXTENSION = 0x21;
const GIF_TRAILER = 0x3b;
const GIF_FRAME_CONTROL = 0xf9;
const GIF_APPLICATION = 0xff;
/** The loop count's application extensions: one sub-block of 3 bytes. */
const GIF_LOOP_APPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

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
      const app =
        label === GIF_APPLICATION && b[at + 2] === 11
          ? ascii(b, at + 3, 11)
          : "";
      // A plain text extension (0x01) is dropped: no browser draws it.
      keep = label === GIF_FRAME_CONTROL || GIF_KEPT_APPS.has(app);
      // The frame control and the loop count have fields of fixed size
      // and nothing after them.
      if (
        (label === GIF_FRAME_CONTROL && (b[at + 2] !== 4 || end !== at + 8)) ||
        (GIF_LOOP_APPS.has(app) && (b[at + 14] !== 3 || end !== at + 19))
      ) {
        return refused("a GIF extension is longer than its fields");
      }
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
 *  `moov`, a `uuid` box with XMP, a `free` box a tool retyped a metadata
 *  box to) is refused. */
const AVIF_TOP = new Set(["ftyp", "meta", "mdat"]);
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
]);
/** Item properties (`iprp`/`ipco`) of a still picture: its size, bit
 *  depth, codec setup, colour, aspect, crop, turn, mirror, auxiliary
 *  kind, HDR levels, operating point, layers. */
const AVIF_PROPERTIES = new Set([
  "ispe",
  "pixi",
  "av1C",
  "colr",
  "pasp",
  "clap",
  "irot",
  "imir",
  "auxC",
  "clli",
  "mdcv",
  "cclv",
  "amve",
  "a1op",
  "a1lx",
  "lsel",
  "rloc",
]);
/** Item types that are image data: an AV1 image, a grid or overlay of
 *  them, a derived identity image, a tone map (HDR gain map). An `Exif`
 *  or `mime` (XMP) item is refused. */
const AVIF_IMAGE_ITEMS = new Set(["av01", "grid", "iovl", "iden", "tmap"]);

/** The single child box of that type, or null when there is none or
 *  more than one. */
function only(list: readonly Box[], type: string): Box | null {
  const found = list.filter((x) => x.type === type);
  return found.length === 1 ? (found[0] ?? null) : null;
}

/** Where an item's bytes are: `method` 0 is a file offset (in an mdat),
 *  1 an offset in the `idat` box. */
interface Extent {
  readonly id: number;
  readonly method: number;
  readonly start: number;
  readonly length: number;
}

/** The extents an `iloc` box lists; null when it does not read or uses
 *  a form this check does not take (an extent "to the end", a data
 *  reference to another file, an item's bytes made of another item). */
function ilocExtents(b: Uint8Array, box: Box): Extent[] | null {
  const version = b[box.body] ?? 9;
  if (version > 2) return null;
  let at = box.body + 4;
  const read = (n: number): number | null => {
    if (at + n > box.end) return null;
    let v = 0;
    if (n === 2) v = u16be(b, at);
    else if (n === 4) v = u32be(b, at);
    else if (n === 8) v = u32be(b, at) === 0 ? u32be(b, at + 4) : -1;
    else if (n !== 0) v = -1;
    at += n;
    return v < 0 ? null : v;
  };
  const sizes = read(2);
  if (sizes === null) return null;
  const [offsetSize, lengthSize, baseSize, indexSize] = [
    sizes >> 12,
    (sizes >> 8) & 15,
    (sizes >> 4) & 15,
    version === 0 ? 0 : sizes & 15,
  ];
  const count = read(version < 2 ? 2 : 4);
  if (count === null) return null;
  const out: Extent[] = [];
  for (let item = 0; item < count; item++) {
    const id = read(version < 2 ? 2 : 4);
    if (id === null) return null;
    const method = version === 0 ? 0 : (read(2) ?? 9) & 15;
    const reference = read(2);
    const base = read(baseSize);
    const extents = read(2);
    if (method > 1 || reference !== 0 || base === null || extents === null)
      return null;
    for (let e = 0; e < extents; e++) {
      if (read(indexSize) === null) return null;
      const offset = read(offsetSize);
      const length = read(lengthSize);
      if (offset === null || length === null || length === 0) return null;
      out.push({ id, method, start: base + offset, length });
    }
  }
  return at === box.end ? out : null;
}

/** Whether the extents fill [from, to) exactly: every one inside it and
 *  no byte of it outside them. */
function filledBy(extents: readonly Extent[], from: number, to: number) {
  const sorted = [...extents].sort((x, y) => x.start - y.start);
  let reached = from;
  for (const { start, length } of sorted) {
    if (start < from || start + length > to || start > reached) return false;
    reached = Math.max(reached, start + length);
  }
  return reached === to;
}

/** The `iprp` and `dinf` boxes hold what this check knows and nothing
 *  else; null when they do, else the reason to refuse. */
function avifInnerBoxes(b: Uint8Array, children: readonly Box[]) {
  const iprp = only(children, "iprp");
  const parts = iprp === null ? null : boxes(b, iprp.body, iprp.end);
  const ipco = parts === null ? null : only(parts, "ipco");
  if (parts === null || ipco === null)
    return "the AVIF's properties do not read";
  if (parts.some((x) => x.type !== "ipco" && x.type !== "ipma"))
    return "the AVIF's properties hold a box it does not know";
  const properties = boxes(b, ipco.body, ipco.end);
  const odd = properties?.find((x) => !AVIF_PROPERTIES.has(x.type));
  if (properties === null || odd !== undefined)
    return `the AVIF holds a ${odd?.type ?? "cut"} property`;
  const dinfs = children.filter((x) => x.type === "dinf");
  if (dinfs.length > 1) return "the AVIF has more than one data reference";
  const dinf = dinfs[0];
  if (dinf !== undefined) {
    // The data is in this file: one `url ` entry flagged self-contained.
    const dref = boxes(b, dinf.body, dinf.end);
    const ref = dref?.length === 1 ? dref[0] : undefined;
    const entries =
      ref?.type === "dref" ? boxes(b, ref.body + 8, ref.end) : null;
    const url = entries?.length === 1 ? entries[0] : undefined;
    if (
      url?.type !== "url " ||
      url.end - url.body !== 4 ||
      ((b[url.body + 3] ?? 0) & 1) === 0
    )
      return "the AVIF points at data outside the file";
  }
  return null;
}

/** `pitm` and `iref` name items and nothing more: one of each at most,
 *  each id one the item list holds, each box exactly as long as its ids
 *  (an id of no item could spell a payload as well as bytes behind). */
function avifReferencesFit(
  b: Uint8Array,
  children: readonly Box[],
  ids: ReadonlySet<number>,
): boolean {
  const idAt = (at: number, size: number) =>
    size === 2 ? u16be(b, at) : u32be(b, at);
  const pitm = children.filter((x) => x.type === "pitm");
  const iref = children.filter((x) => x.type === "iref");
  if (pitm.length > 1 || iref.length > 1) return false;
  for (const box of [...pitm, ...iref]) {
    const version = b[box.body] ?? 9;
    if (version > 1) return false;
    const size = version === 0 ? 2 : 4;
    if (box.type === "pitm") {
      if (box.end - box.body !== 4 + size) return false;
      if (!ids.has(idAt(box.body + 4, size))) return false;
      continue;
    }
    const refs = boxes(b, box.body + 4, box.end);
    if (refs === null) return false;
    for (const ref of refs) {
      if (ref.end - ref.body < 2 * size + 2) return false;
      const count = u16be(b, ref.body + size);
      if (ref.end - ref.body !== size + 2 + count * size) return false;
      const at = [ref.body];
      for (let k = 0; k < count; k++) at.push(ref.body + size + 2 + k * size);
      if (!at.every((x) => ids.has(idAt(x, size)))) return false;
    }
  }
  return true;
}

/**
 * An AVIF is not rewritten (its item locations are absolute offsets):
 * it is kept as it is when its boxes hold image items only and every
 * byte of its media data belongs to one, and refused when it carries an
 * Exif or XMP item, a box this check does not know, or bytes no item
 * points at.
 */
function checkAvif(b: Uint8Array): PictureStrip {
  const top = boxes(b, 0, b.length);
  if (top === null || top[0]?.type !== "ftyp")
    return refused("the AVIF is cut short");
  // One file type box: a major brand, a version and whole 4-byte brands,
  // so no payload rides behind them.
  const ftyp = only(top, "ftyp");
  const brands = ftyp === null ? -1 : ftyp.end - ftyp.body;
  if (brands < 8 || brands % 4 !== 0)
    return refused("the AVIF's file type box is not one list of brands");
  const unknown = top.find((x) => !AVIF_TOP.has(x.type));
  if (unknown !== undefined)
    return refused(`the AVIF holds a ${unknown.type} box`);
  const meta = only(top, "meta");
  if (meta === null) return refused("the AVIF has no single item list");
  const children = boxes(b, meta.body + 4, meta.end);
  if (children === null) return refused("the AVIF's items are cut short");
  const odd = children.find((x) => !AVIF_META.has(x.type));
  if (odd !== undefined) return refused(`the AVIF holds a ${odd.type} box`);
  const inner = avifInnerBoxes(b, children);
  if (inner !== null) return refused(inner);
  const list = only(children, "iinf");
  if (list === null) return refused("the AVIF has no single item list");
  const count = b[list.body] === 0 ? 2 : 4;
  const entries = boxes(b, list.body + 4 + count, list.end);
  if (entries === null) return refused("the AVIF's items are cut short");
  const ids = new Set<number>();
  for (const entry of entries) {
    const version = b[entry.body] ?? 0;
    if (entry.type !== "infe" || version < 2)
      return refused("an AVIF item does not read");
    ids.add(
      version === 2 ? u16be(b, entry.body + 4) : u32be(b, entry.body + 4),
    );
    const typeAt = entry.body + 4 + (version === 2 ? 4 : 6);
    if (typeAt + 4 > entry.end) return refused("an AVIF item does not read");
    const type = ascii(b, typeAt, 4);
    if (!AVIF_IMAGE_ITEMS.has(type))
      return refused(`the AVIF carries a ${type} item`);
  }
  if (!avifReferencesFit(b, children, ids))
    return refused("the AVIF's item references hold more than item ids");
  // Every byte of the media data (`mdat`, `idat`) belongs to an item: a
  // tool that dropped an item but left its bytes is caught here, and so
  // is a file cut before its data.
  const iloc = only(children, "iloc");
  const extents = iloc === null ? null : ilocExtents(b, iloc);
  if (extents === null) return refused("the AVIF's item locations do not read");
  // An item whose entry was taken from the list but whose bytes stay
  // (an Exif block "deleted" by its entry alone) is refused.
  if (extents.some((x) => !ids.has(x.id)))
    return refused("the AVIF locates an item its list does not hold");
  const mdats = top.filter((x) => x.type === "mdat");
  const idats = children.filter((x) => x.type === "idat");
  if (mdats.length + idats.length === 0 || idats.length > 1)
    return refused("the AVIF has no image data");
  const inFile = extents.filter((x) => x.method === 0);
  const inIdat = extents.filter((x) => x.method === 1);
  const idat = idats[0];
  const mdatsFilled = mdats.every((m) =>
    filledBy(
      inFile.filter((x) => x.start >= m.body && x.start < m.end),
      m.body,
      m.end,
    ),
  );
  const outside = inFile.filter(
    (x) => !mdats.some((m) => x.start >= m.body && x.start < m.end),
  );
  const idatFilled =
    idat === undefined
      ? inIdat.length === 0
      : filledBy(inIdat, 0, idat.end - idat.body);
  if (!mdatsFilled || outside.length > 0 || !idatFilled)
    return refused("the AVIF holds bytes no item points at");
  return kept([b]);
}
