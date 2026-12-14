/**
 * Field parcels for the land-use ground tint: how one farmland polygon is cut
 * into strips and parcels, which tone each parcel takes, which tone a meadow
 * takes, and the default tones a colour scheme derives from its farmland and
 * meadow colours.
 *
 * THE LAYOUT IS THE FIELD'S OWN, NOT THE WINDOW'S. Its frame is anchored at
 * the first vertex of the polygon's outer ring, with u along the ring's
 * longest edge and v perpendicular to it; strip widths, parcel lengths and
 * tones come from a hash of (feature key, polygon, strip, parcel). So the
 * same field cuts the same way in every build window and every ENU frame,
 * and on every device.
 *
 * PER POLYGON ONCE, PER TEXEL ARITHMETIC. `parcelLayout` hashes each strip
 * and parcel once into flat tables; `paintParcelSpan` then costs, per texel,
 * a projection, four compares and a table read, with a short binary search
 * only where a row crosses a strip or parcel edge. No string hashing and no
 * distance test per texel.
 *
 * @see field-parcels.ts.md
 */

import { labToRgb, rgbToLab } from "./cielab.js";
import type { EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import { stableHash } from "./stable-jitter.js";

/** Field tones per scheme: a fixed count, as every look shares one raster. */
export const FIELD_TONE_COUNT = 10;

/** Meadow tones per scheme, fixed for the same reason. */
export const MEADOW_TONE_COUNT = 4;

/** Strip widths across u, metres (the map look prototype's range). */
const STRIP_MIN_M = 30;
const STRIP_SPAN_M = 90;
/** Parcel lengths along v, metres. */
const PARCEL_MIN_M = 120;
const PARCEL_SPAN_M = 320;

/** The hash salts: one per quantity, so a width never predicts a tone. */
const SALT_STRIP = 0x51;
const SALT_LENGTH = 0x4c;
const SALT_TONE = 0x54;
const SALT_MEADOW = 0x4d;
const SALT_PHASE = 0x50;

/**
 * A value in [0, 1) from a polygon seed, two integers and a salt: an
 * integer mix with MurmurHash3's fmix32 finaliser, so neighbouring strips
 * and parcels get unrelated values.
 */
function unitOf(seed: number, a: number, b: number, salt: number): number {
  let h =
    (seed ^
      Math.imul(a | 0, 0x9e3779b1) ^
      Math.imul(b | 0, 0x85ebca77) ^
      Math.imul(salt, 0xc2b2ae3d)) >>>
    0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 0x1_0000_0000;
}

/** The seed of polygon `index` of the feature `key`. */
function polygonSeed(key: string, index: number): number {
  return stableHash(`${key}#${index}`);
}

/** The width of strip `k`, metres. */
function stripWidth(seed: number, k: number): number {
  return STRIP_MIN_M + STRIP_SPAN_M * unitOf(seed, k, 0, SALT_STRIP);
}

/** The length of parcel `j` of strip `k`, metres. */
function parcelLength(seed: number, k: number, j: number): number {
  return PARCEL_MIN_M + PARCEL_SPAN_M * unitOf(seed, k, j, SALT_LENGTH);
}

/**
 * Where strip `k`'s parcel 0 starts in v, metres: a hashed phase over one
 * whole parcel length, so the parcel ends of neighbouring strips are
 * staggered and no edge runs across every strip.
 */
function parcelPhase(seed: number, k: number): number {
  return (PARCEL_MIN_M + PARCEL_SPAN_M) * unitOf(seed, k, 0, SALT_PHASE);
}

/** The tone index of parcel `j` of strip `k`, 0..FIELD_TONE_COUNT - 1. */
function parcelTone(seed: number, k: number, j: number): number {
  return Math.floor(FIELD_TONE_COUNT * unitOf(seed, k, j, SALT_TONE));
}

/**
 * The tone index (0..MEADOW_TONE_COUNT - 1) of polygon `index` of the meadow
 * `key`: one tone for the whole polygon.
 */
export function meadowTone(key: string, index: number): number {
  return Math.floor(
    MEADOW_TONE_COUNT * unitOf(polygonSeed(key, index), 0, 0, SALT_MEADOW),
  );
}

/** A range of u or v, metres, in the field's frame. */
interface Range {
  readonly lo: number;
  readonly hi: number;
}

/**
 * One farmland polygon's cut: its frame and flat tables. Strip `s` covers
 * `[stripEdges[s], stripEdges[s + 1])` in u; its parcels' edges are
 * `parcelEdges[parcelStart[s] + s .. parcelStart[s + 1] + s]` in v, and
 * parcel `p` of it has tone `tones[parcelStart[s] + p]`.
 */
export interface ParcelLayout {
  /** The anchor, ENU metres: the first vertex of the outer ring. */
  readonly ax: number;
  readonly ay: number;
  /** The u axis, a unit vector along the outer ring's longest edge. */
  readonly ux: number;
  readonly uy: number;
  readonly stripEdges: Float64Array;
  readonly parcelStart: Int32Array;
  readonly parcelEdges: Float64Array;
  readonly tones: Uint8Array;
}

/**
 * The edges from `origin` (in u or v) outward over `range`: index 0 the
 * first edge at or below `range.lo`, the last at or above `range.hi`, and
 * `first`, the hash index of the first piece. `size(i)` is piece i's extent;
 * piece i >= 0 starts at the origin going up, piece -1 ends there.
 */
function edgesOver(
  range: Range,
  size: (i: number) => number,
  origin = 0,
): { edges: number[]; first: number } {
  const up = [origin];
  for (let i = 0, e = origin; e < range.hi; i++) {
    e += size(i);
    up.push(e);
  }
  const down: number[] = [];
  let first = 0;
  for (let i = -1, e = origin; e > range.lo; i--) {
    e -= size(i);
    down.push(e);
    first = i;
  }
  return { edges: [...down.reverse(), ...up], first };
}

/**
 * Edges whose squared lengths are within this fraction of the longest count
 * as a tie. Rounding moves a length by about 1e-12 of itself when the frame
 * moves; a field whose two edges really differ by under 1e-9 is cut along
 * the first either way.
 */
const LONGEST_EDGE_TIE = 1e-9;

/**
 * The index of the ring's longest edge (from vertex i to vertex i + 1): the
 * first of those within `LONGEST_EDGE_TIE` of the longest, so rounding
 * cannot move the pick from one of two equal edges to the other.
 */
export function longestEdgeIndex(ring: readonly EnuPoint[]): number {
  const lengths = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length] as EnuPoint;
    return (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  });
  const longest = lengths.reduce((m, l) => Math.max(m, l), 0);
  return Math.max(
    0,
    lengths.findIndex((l) => l >= longest * (1 - LONGEST_EDGE_TIE)),
  );
}

/** The unit direction of edge `i` of the ring ((1, 0) for a zero edge). */
function edgeDirection(
  ring: readonly EnuPoint[],
  i: number,
): { readonly x: number; readonly y: number } {
  const a = ring[i] as EnuPoint;
  const b = ring[(i + 1) % ring.length] as EnuPoint;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.hypot(dx, dy);
  return n > 0 ? { x: dx / n, y: dy / n } : { x: 1, y: 0 };
}

/** The u and v range of `points` in the frame at (ax, ay) along (ux, uy). */
function rangesOf(
  points: Iterable<EnuPoint>,
  ax: number,
  ay: number,
  ux: number,
  uy: number,
): { u: Range; v: Range } {
  let uLo = Infinity;
  let uHi = -Infinity;
  let vLo = Infinity;
  let vHi = -Infinity;
  for (const p of points) {
    const dx = p.x - ax;
    const dy = p.y - ay;
    const u = dx * ux + dy * uy;
    const v = dy * ux - dx * uy;
    uLo = Math.min(uLo, u);
    uHi = Math.max(uHi, u);
    vLo = Math.min(vLo, v);
    vHi = Math.max(vHi, v);
  }
  return { u: { lo: uLo, hi: uHi }, v: { lo: vLo, hi: vHi } };
}

function intersect(a: Range, b: Range): Range {
  return { lo: Math.max(a.lo, b.lo), hi: Math.min(a.hi, b.hi) };
}

/**
 * The parcel cut of polygon `index` of the farmland `key`, over the part of
 * the polygon inside `window` (ENU corners; the cut itself never depends on
 * it, only how much of it is tabled). `outer` is the polygon's outer ring:
 * it gives the anchor and the axis, edge `axisEdge` (by default the longest
 * in these coordinates; a caller whose frame may scale the field picks it
 * in a frame of the field's own). Undefined for a ring under 3 points or
 * one that misses the window.
 */
export function parcelLayout(
  key: string,
  index: number,
  outer: readonly EnuPoint[],
  window: readonly EnuPoint[],
  axisEdge = longestEdgeIndex(outer),
): ParcelLayout | undefined {
  const anchor = outer[0];
  if (anchor === undefined || outer.length < 3) return undefined;
  const seed = polygonSeed(key, index);
  const { x: ux, y: uy } = edgeDirection(outer, axisEdge % outer.length);
  const ax = anchor.x;
  const ay = anchor.y;
  const own = rangesOf(outer, ax, ay, ux, uy);
  const seen = rangesOf(window, ax, ay, ux, uy);
  const u = intersect(own.u, seen.u);
  const v = intersect(own.v, seen.v);
  if (!(u.lo <= u.hi && v.lo <= v.hi)) return undefined;
  const strips = edgesOver(u, (k) => stripWidth(seed, k));
  const stripCount = strips.edges.length - 1;
  const parcelStart = new Int32Array(stripCount + 1);
  const parcelEdges: number[] = [];
  const tones: number[] = [];
  for (let s = 0; s < stripCount; s++) {
    const k = strips.first + s;
    const parcels = edgesOver(
      v,
      (j) => parcelLength(seed, k, j),
      parcelPhase(seed, k),
    );
    parcelStart[s] = tones.length;
    parcelEdges.push(...parcels.edges);
    for (let p = 0; p + 1 < parcels.edges.length; p++) {
      tones.push(parcelTone(seed, k, parcels.first + p));
    }
  }
  parcelStart[stripCount] = tones.length;
  return {
    ax,
    ay,
    ux,
    uy,
    stripEdges: Float64Array.from(strips.edges),
    parcelStart,
    parcelEdges: Float64Array.from(parcelEdges),
    tones: Uint8Array.from(tones),
  };
}

/** The last index i in [lo, hi) with `edges[i] <= x` (lo when none). */
function pieceOf(
  edges: Float64Array,
  lo: number,
  hi: number,
  x: number,
): number {
  let a = lo;
  let b = hi - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if ((edges[m] as number) <= x) a = m;
    else b = m - 1;
  }
  return a;
}

/** Where a point falls in a layout: its strip, parcel, tone and edges. */
export interface ParcelHit {
  readonly strip: number;
  /** The parcel's index into `tones`. */
  readonly parcel: number;
  readonly tone: number;
  /** Whether the point lies within `halfWidthM` of a strip or parcel edge. */
  readonly onEdge: boolean;
}

/**
 * The parcel at ENU point (x, y), and whether it lies in the band
 * `[edge - halfWidthM, edge + halfWidthM)` of one of its strip's or parcel's
 * edges. A point outside the tabled range takes the nearest strip or parcel.
 */
export function parcelAt(
  layout: ParcelLayout,
  x: number,
  y: number,
  halfWidthM: number,
): ParcelHit {
  const dx = x - layout.ax;
  const dy = y - layout.ay;
  return hitAt(
    layout,
    dx * layout.ux + dy * layout.uy,
    dy * layout.ux - dx * layout.uy,
    halfWidthM,
  );
}

function hitAt(
  layout: ParcelLayout,
  u: number,
  v: number,
  halfWidthM: number,
): ParcelHit {
  const { stripEdges, parcelStart, parcelEdges, tones } = layout;
  const strip = pieceOf(stripEdges, 0, stripEdges.length - 1, u);
  const first = (parcelStart[strip] as number) + strip;
  const last = (parcelStart[strip + 1] as number) + strip;
  const p = pieceOf(parcelEdges, first, last, v);
  const parcel = (parcelStart[strip] as number) + (p - first);
  const onEdge =
    nearSide(
      u,
      stripEdges[strip] as number,
      stripEdges[strip + 1] as number,
      halfWidthM,
    ) ||
    nearSide(
      v,
      parcelEdges[p] as number,
      parcelEdges[p + 1] as number,
      halfWidthM,
    );
  return { strip, parcel, tone: tones[parcel] as number, onEdge };
}

/**
 * Whether x lies in the band `[edge - halfWidthM, edge + halfWidthM)` of
 * `lo` or of `hi`. Both bounds of each band are tested, so a value far
 * beyond the table (which takes the outermost piece) is on no edge.
 */
function nearSide(
  x: number,
  lo: number,
  hi: number,
  halfWidthM: number,
): boolean {
  return (
    (x - lo < halfWidthM && lo - x <= halfWidthM) ||
    (hi - x <= halfWidthM && x - hi < halfWidthM)
  );
}

/**
 * Paints columns `c0..c1` of a row, `classes[rowStart + c]`, the texel
 * centres at ENU (`originX + (c + 0.5) * texelM`, y): a texel on an edge
 * band takes `boundary`, any other `toneBase` plus its parcel's tone. The
 * same answer as `parcelAt` at each centre (each centre is projected as
 * `parcelAt` projects it, not summed, so the two agree to the bit), but the
 * strip and parcel are kept from texel to texel and searched again only
 * when u or v leaves them (a parcel spans tens of texels), and nothing is
 * allocated per texel.
 */
export function paintParcelSpan(
  classes: Uint8Array,
  rowStart: number,
  c0: number,
  c1: number,
  originX: number,
  y: number,
  texelM: number,
  layout: ParcelLayout,
  toneBase: number,
  boundary: number,
  halfWidthM: number,
): void {
  const { tones, ax, ux, uy } = layout;
  const dy = y - layout.ay;
  const yu = dy * uy;
  const yv = dy * ux;
  const at = new ParcelCursor(layout);
  for (let c = c0; c <= c1; c++) {
    const dx = originX + (c + 0.5) * texelM - ax;
    const u = dx * ux + yu;
    const v = yv - dx * uy;
    at.seek(u, v);
    classes[rowStart + c] = at.onEdge(u, v, halfWidthM)
      ? boundary
      : toneBase + (tones[at.p - at.strip] as number);
  }
}

/**
 * The strip and parcel `pieceOf` finds for (u, v), kept while u and v stay
 * in them (the first and the last piece reach out to cover values beyond
 * the table), so a row searches again only where it crosses an edge.
 */
class ParcelCursor {
  strip = -1;
  p = -1;
  private uLo = 0;
  private uHi = 0;
  private vLo = 0;
  private vHi = 0;
  private first = 0;
  private last = 0;
  private readonly lastStrip: number;
  private readonly layout: ParcelLayout;

  constructor(layout: ParcelLayout) {
    this.layout = layout;
    this.lastStrip = layout.stripEdges.length - 2;
  }

  seek(u: number, v: number): void {
    if (!this.holdsU(u)) this.seekStrip(u);
    if (!this.holdsV(v)) this.seekParcel(v);
  }

  /** Whether (u, v) lies within `halfWidthM` of the current piece's sides. */
  onEdge(u: number, v: number, halfWidthM: number): boolean {
    return (
      nearSide(u, this.uLo, this.uHi, halfWidthM) ||
      nearSide(v, this.vLo, this.vHi, halfWidthM)
    );
  }

  private holdsU(u: number): boolean {
    const s = this.strip;
    return (
      s >= 0 &&
      (s === 0 || u >= this.uLo) &&
      (s === this.lastStrip || u < this.uHi)
    );
  }

  private holdsV(v: number): boolean {
    const p = this.p;
    return (
      p >= 0 &&
      (p === this.first || v >= this.vLo) &&
      (p === this.last - 1 || v < this.vHi)
    );
  }

  private seekStrip(u: number): void {
    const { stripEdges, parcelStart } = this.layout;
    const s = pieceOf(stripEdges, 0, this.lastStrip + 1, u);
    this.strip = s;
    this.uLo = stripEdges[s] as number;
    this.uHi = stripEdges[s + 1] as number;
    this.first = (parcelStart[s] as number) + s;
    this.last = (parcelStart[s + 1] as number) + s;
    this.p = -1;
  }

  private seekParcel(v: number): void {
    const { parcelEdges } = this.layout;
    const p = pieceOf(parcelEdges, this.first, this.last, v);
    this.p = p;
    this.vLo = parcelEdges[p] as number;
    this.vHi = parcelEdges[p + 1] as number;
  }
}

/** Lightness offsets, L*, of the derived field and meadow tones. */
const FIELD_L_SPREAD = 6;
const MEADOW_L_SPREAD = 4;
/** How much darker, L*, a derived boundary is than the farmland. */
const BOUNDARY_L_DROP = 9;

/** `count` tones of `rgb`'s hue and chroma, L* spread evenly over +-spread. */
function lightnessLadder(rgb: Rgb, count: number, spread: number): Rgb[] {
  const lab = rgbToLab(rgb);
  return Array.from({ length: count }, (_, i) =>
    labToRgb({
      ...lab,
      l: lab.l - spread + (2 * spread * i) / Math.max(1, count - 1),
    }),
  );
}

/**
 * `FIELD_TONE_COUNT` field tones from a farmland colour: its hue and chroma
 * in L*a*b*, lightness varied only (+-6 L*), so a scheme's parcels read as
 * its own farmland.
 */
export function deriveFieldTones(farmland: Rgb): Rgb[] {
  return lightnessLadder(farmland, FIELD_TONE_COUNT, FIELD_L_SPREAD);
}

/** `MEADOW_TONE_COUNT` meadow tones from a meadow colour (+-4 L*). */
export function deriveMeadowTones(meadow: Rgb): Rgb[] {
  return lightnessLadder(meadow, MEADOW_TONE_COUNT, MEADOW_L_SPREAD);
}

/** A field boundary from a farmland colour: the same hue, 9 L* darker. */
export function deriveFieldBoundary(farmland: Rgb): Rgb {
  const lab = rgbToLab(farmland);
  return labToRgb({ ...lab, l: lab.l - BOUNDARY_L_DROP });
}
