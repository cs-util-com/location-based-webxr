/** Remove a plain background from decoded pixels. See cut-background.ts.md. */
import { lowerMedian } from './median.js';

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** `width * height * 4` bytes, R G B A per pixel. */
  readonly data: Uint8ClampedArray;
}

export interface BackgroundSettings {
  /** Largest channel distance from the border colour that still counts as
   *  background (flat-background pictures only). */
  readonly whiteTol: number;
  /** Also count light, colourless pixels as background (an image AI's soft
   *  ground shadow under each pose): every channel at least `shadowFloor`
   *  and the channels within `shadowSpread` of each other. */
  readonly shadowOn: boolean;
  readonly shadowFloor: number;
  readonly shadowSpread: number;
  /** A separate figure piece (8-connected) of fewer pixels than this is a
   *  speck and becomes background; 0 keeps every piece. */
  readonly islandMin: number;
  /** How far beyond half the tolerance an edge pixel's distance must be to
   *  be fully opaque (the edge ramp's width, in channel steps). */
  readonly edgeSoft: number;
  /** Alpha below this is background (pictures with real transparency). */
  readonly alphaThr: number;
}

export const BACKGROUND_SETTINGS: BackgroundSettings = {
  whiteTol: 28,
  shadowOn: true,
  shadowFloor: 170,
  shadowSpread: 20,
  islandMin: 64,
  edgeSoft: 96,
  alphaThr: 32,
};

export const BACKGROUND_RANGES = {
  whiteTol: [0, 255],
  shadowFloor: [0, 255],
  shadowSpread: [0, 255],
  islandMin: [0, 1e6],
  edgeSoft: [1, 255],
  alphaThr: [1, 255],
} as const;

export type BackgroundErrorCode = 'checkerboard' | 'busy' | 'empty';

/** A refusal with words for the author, and the step that refused. */
export class CutError<
  Phase extends string = 'background',
  Code extends string = BackgroundErrorCode,
> extends Error {
  readonly phase: Phase;
  readonly code: Code;
  readonly detail: Readonly<Record<string, unknown>>;
  constructor(
    phase: Phase,
    code: Code,
    message: string,
    detail: Readonly<Record<string, unknown>> = {}
  ) {
    super(message);
    this.name = 'CutError';
    this.phase = phase;
    this.code = code;
    this.detail = detail;
  }
}

function checkPixels(w: number, h: number, data: Uint8ClampedArray): void {
  if (
    !Number.isSafeInteger(w) ||
    w <= 0 ||
    !Number.isSafeInteger(h) ||
    h <= 0 ||
    !(data instanceof Uint8ClampedArray) ||
    data.length !== w * h * 4
  ) {
    throw new RangeError(
      'Expected positive integer dimensions and four RGBA bytes per pixel.'
    );
  }
}

function checkSettings(s: BackgroundSettings, known?: Rgb): void {
  if (typeof s.shadowOn !== 'boolean')
    throw new RangeError('Expected a boolean shadowOn.');
  for (const key of Object.keys(
    BACKGROUND_RANGES
  ) as (keyof typeof BACKGROUND_RANGES)[]) {
    const [lo, hi] = BACKGROUND_RANGES[key];
    const value = s[key];
    if (!Number.isFinite(value) || value < lo || value > hi)
      throw new RangeError('Invalid background setting ' + key);
  }
  if (
    known !== undefined &&
    (!Array.isArray(known) ||
      known.length !== 3 ||
      !Array.from(known).every((v) => Number.isFinite(v) && v >= 0 && v <= 255))
  )
    throw new RangeError('Expected three background channels from 0 to 255.');
}

/** The cut-out: one alpha per pixel, and the colours with the background
 *  taken out of the soft edge (no white halo). */
export interface Cut {
  readonly alpha: Uint8Array;
  readonly rgb: Uint8ClampedArray;
  readonly mode: 'alpha' | 'white';
  /** The border's median colour (flat-background pictures only). */
  readonly bg?: readonly [number, number, number];
  /** Separate figure specks the island filter turned into background. */
  readonly specks: number;
}

/** Share of every seventh pixel that is not opaque: over 1 % means the
 *  picture has real transparency. */
function hasTransparency(d: Uint8ClampedArray): boolean {
  let sampled = 0;
  let transparent = 0;
  for (let i = 3; i < d.length; i += 4 * 7) {
    sampled++;
    if (d[i]! < 250) {
      transparent++;
    }
  }
  return sampled > 0 && transparent / sampled > 0.01;
}

function emptyFigure(): CutError {
  return new CutError(
    'background',
    'empty',
    'No figure was found in this picture.'
  );
}

function checkForeground(fg: number, n: number): void {
  if (fg / n < 0.005) {
    throw emptyFigure();
  }
  if (fg / n > 0.85) {
    throw new CutError(
      'background',
      'busy',
      'The background could not be separated from the figures.'
    );
  }
}

function cutByAlpha(img: RgbaImage, s: BackgroundSettings): Cut {
  const d = img.data;
  const n = img.width * img.height;
  const alpha = new Uint8Array(n);
  let fg = 0;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3]!;
    // A figure's alpha can top out just under 255 (253 in a real AI
    // output): near-opaque snaps to opaque.
    const v = a < s.alphaThr ? 0 : a >= 240 ? 255 : a;
    alpha[i] = v;
    if (v > 0) {
      fg++;
    }
  }
  checkForeground(fg, n);
  return { alpha, rgb: new Uint8ClampedArray(d), mode: 'alpha', specks: 0 };
}

/** Indices of every border pixel (each once). */
function borderIndices(w: number, h: number): Int32Array {
  const out: number[] = [];
  for (let x = 0; x < w; x++) {
    out.push(x, (h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    out.push(y * w, y * w + w - 1);
  }
  return Int32Array.from(out);
}

type Rgb = readonly [number, number, number];

/** Largest channel distance of pixel `i` from `bg`. */
function distance(d: Uint8ClampedArray, i: number, bg: Rgb): number {
  const p = i * 4;
  return Math.max(
    Math.abs(d[p]! - bg[0]),
    Math.abs(d[p + 1]! - bg[1]),
    Math.abs(d[p + 2]! - bg[2])
  );
}

/** Refuses a border that is not one flat colour, naming a checkerboard
 *  painted as fake transparency when that is what it is. */
function checkFlatBorder(
  d: Uint8ClampedArray,
  border: Int32Array,
  bg: Rgb,
  tol: number
): void {
  const others: number[] = [];
  for (const i of border) {
    if (distance(d, i, bg) > tol) {
      others.push(i);
    }
  }
  const share = 1 - others.length / border.length;
  if (share >= 0.7) {
    return;
  }
  const lum = (i: number): number =>
    0.3 * d[i * 4]! + 0.59 * d[i * 4 + 1]! + 0.11 * d[i * 4 + 2]!;
  const otherLum = lowerMedian(others.map(lum));
  const bgLum = 0.3 * bg[0] + 0.59 * bg[1] + 0.11 * bg[2];
  if (others.length / border.length > 0.2 && otherLum > 140 && bgLum > 140) {
    throw new CutError(
      'background',
      'checkerboard',
      'The background is a grey and white checkerboard drawn into the picture, not real transparency.'
    );
  }
  throw new CutError(
    'background',
    'busy',
    'The background is not one flat colour, so the figures cannot be cut out.',
    { share }
  );
}

/** Flood fill from the border through every pixel `passes` accepts: what
 *  it reaches is background (1). Light pixels the fill cannot reach (eye
 *  whites, teeth inside a figure's outline) stay figure. */
function floodBackground(
  w: number,
  h: number,
  border: Int32Array,
  passes: (i: number) => boolean
): Uint8Array {
  const n = w * h;
  const bgMask = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const push = (i: number): void => {
    if (bgMask[i] === 0 && passes(i)) {
      bgMask[i] = 1;
      queue[tail++] = i;
    }
  };
  for (const i of border) {
    push(i);
  }
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % w;
    if (x > 0) {
      push(i - 1);
    }
    if (x < w - 1) {
      push(i + 1);
    }
    if (i >= w) {
      push(i - w);
    }
    if (i < n - w) {
      push(i + w);
    }
  }
  return bgMask;
}

function touchesBackground(bgMask: Uint8Array, i: number, w: number): boolean {
  const x = i % w;
  return (
    (x > 0 && bgMask[i - 1] === 1) ||
    (x < w - 1 && bgMask[i + 1] === 1) ||
    (i >= w && bgMask[i - w] === 1) ||
    (i + w < bgMask.length && bgMask[i + w] === 1)
  );
}

/** Softens the cut edge: an edge pixel's alpha follows its distance from
 *  the background, and the background colour is taken out of it. */
function softenEdge(
  img: RgbaImage,
  bgMask: Uint8Array,
  alpha: Uint8Array,
  rgb: Uint8ClampedArray,
  bg: Rgb,
  s: BackgroundSettings
): void {
  const d = img.data;
  const tol = s.whiteTol;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] === 0 || !touchesBackground(bgMask, i, img.width)) {
      continue;
    }
    const p = i * 4;
    const a = Math.min(
      1,
      Math.max(0.08, (distance(d, i, bg) - tol * 0.5) / s.edgeSoft)
    );
    alpha[i] = Math.round(a * 255);
    for (let c = 0; c < 3; c++) {
      rgb[p + c] = (d[p + c]! - bg[c]! * (1 - a)) / a;
    }
  }
}

/** A light, colourless pixel: a soft ground shadow on a light background
 *  (every channel at least `shadowFloor`, channels within `shadowSpread`). */
function shadowy(
  d: Uint8ClampedArray,
  i: number,
  s: BackgroundSettings
): boolean {
  const p = i * 4;
  const r = d[p]!;
  const g = d[p + 1]!;
  const b = d[p + 2]!;
  const lo = Math.min(r, g, b);
  return lo >= s.shadowFloor && Math.max(r, g, b) - lo <= s.shadowSpread;
}

/** Marks the 8-connected piece around `start` as seen; returns its first
 *  `min` pixels, so a shorter answer means the whole piece is smaller. */
function takePiece(
  seen: Uint8Array,
  stack: Int32Array,
  start: number,
  w: number,
  min: number
): number[] {
  const h = seen.length / w;
  const piece: number[] = [];
  let top = 0;
  stack[top++] = start;
  seen[start] = 1;
  while (top > 0) {
    const i = stack[--top]!;
    if (piece.length < min) piece.push(i);
    const x = i % w;
    const y = (i - x) / w;
    const right = Math.min(w - 1, x + 1);
    const bottom = Math.min(h - 1, y + 1);
    for (let ny = Math.max(0, y - 1); ny <= bottom; ny++) {
      for (let nx = Math.max(0, x - 1); nx <= right; nx++) {
        const j = ny * w + nx;
        if (seen[j] === 1) continue;
        seen[j] = 1;
        stack[top++] = j;
      }
    }
  }
  return piece;
}

/** Turns every separate figure piece (8-connected) of fewer than `min`
 *  pixels into background; returns how many pieces it removed. Pieces
 *  inside a figure (eye whites) belong to the figure's piece and stay. */
function dropIslands(bgMask: Uint8Array, w: number, min: number): number {
  if (min <= 0) return 0;
  // Background counts as seen: a piece never grows into it.
  const seen = Uint8Array.from(bgMask);
  const stack = new Int32Array(bgMask.length);
  let removed = 0;
  for (let start = 0; start < bgMask.length; start++) {
    if (seen[start] === 1) continue;
    const piece = takePiece(seen, stack, start, w, min);
    if (piece.length < min) {
      for (const i of piece) bgMask[i] = 1;
      removed++;
    }
  }
  return removed;
}

function cutFlat(img: RgbaImage, s: BackgroundSettings, known?: Rgb): Cut {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const border = borderIndices(w, h);
  const channel = (c: number): number[] =>
    Array.from(border, (i) => d[i * 4 + c]!);
  const bg: Rgb = known ?? [
    lowerMedian(channel(0)),
    lowerMedian(channel(1)),
    lowerMedian(channel(2)),
  ];
  const tol = s.whiteTol;
  if (known === undefined) {
    checkFlatBorder(d, border, bg, tol);
  }
  const bgMask = floodBackground(
    w,
    h,
    border,
    (i) => distance(d, i, bg) <= tol || (s.shadowOn && shadowy(d, i, s))
  );
  const specks = dropIslands(bgMask, w, s.islandMin);
  const alpha = new Uint8Array(n);
  let fg = 0;
  for (let i = 0; i < n; i++) {
    if (bgMask[i] === 0) {
      alpha[i] = 255;
      // A hole that the caller's picture has is no part of the figure.
      if (known === undefined || d[i * 4 + 3]! >= s.alphaThr) {
        fg++;
      }
    }
  }
  const rgb = new Uint8ClampedArray(d);
  softenEdge(img, bgMask, alpha, rgb, bg, s);
  checkForeground(fg, n);
  return { alpha, rgb, mode: 'white', bg, specks };
}

/** Cuts the background away: real transparency where the picture has it
 *  (colour under alpha 0 is ignored), else a flat background flood-filled
 *  from the border. Throws `CutError` for a busy background, a painted
 *  checkerboard, or nothing (or nearly everything) left as figure.
 *
 *  `known` is the background's colour where the caller has found it: then
 *  that is flood-filled, and neither the border nor the alpha is judged. */
export function cutBackground(
  img: RgbaImage,
  s: BackgroundSettings = BACKGROUND_SETTINGS,
  known?: readonly [number, number, number]
): Cut {
  checkPixels(img.width, img.height, img.data);
  checkSettings(s, known);
  return known === undefined && hasTransparency(img.data)
    ? cutByAlpha(img, s)
    : cutFlat(img, s, known);
}

/** Join the cut colours and alpha in a fresh picture. */
export function cutImage(cut: Cut, width: number, height: number) {
  checkPixels(width, height, cut.rgb);
  if (!(cut.alpha instanceof Uint8Array) || cut.alpha.length !== width * height)
    throw new RangeError('Expected one alpha byte per pixel.');
  const data = new Uint8ClampedArray(cut.rgb);
  for (let i = 0; i < cut.alpha.length; i++) data[i * 4 + 3] = cut.alpha[i]!;
  return { width, height, data };
}

/** The smallest rectangle containing all nonzero alpha, including soft edges. */
function cropped(img: RgbaImage) {
  let left = img.width,
    top = img.height,
    right = -1,
    bottom = -1;
  for (let i = 0; i < img.width * img.height; i++) {
    if (img.data[i * 4 + 3] === 0) continue;
    const x = i % img.width,
      y = Math.floor(i / img.width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = y;
  }
  if (right < 0) throw emptyFigure();
  const width = right - left + 1,
    height = bottom - top + 1;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = ((top + y) * img.width + left) * 4;
    data.set(img.data.subarray(start, start + width * 4), y * width * 4);
  }
  return { width, height, data };
}

/** Cut one picture, optionally trimming the transparent margins. */
export function cutPicture(
  img: RgbaImage,
  {
    settings,
    known,
    crop = false,
  }: { settings?: BackgroundSettings; known?: Rgb; crop?: boolean } = {}
) {
  const cut = cutBackground(img, settings, known);
  if (known !== undefined) {
    // A known colour forces a flat cut. Keep the picture's own transparency too.
    for (let i = 0; i < cut.alpha.length; i++) {
      cut.alpha[i] = Math.round((cut.alpha[i]! * img.data[i * 4 + 3]!) / 255);
    }
  }
  const result = cutImage(cut, img.width, img.height);
  return crop ? cropped(result) : result;
}
