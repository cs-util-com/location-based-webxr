/**
 * The bend of a phone camera's lens. The trainer draws with a pinhole only,
 * so photos trained on corrected camera positions are first freed from the
 * bend those positions were solved with: each as a pinhole would have taken
 * it, at the same size. Done on the trainer library's own copies, one after
 * the other, because a way over new JPEG files would lose the mark for "the
 * photo shows nothing here" and train black borders.
 *
 * @see camera-lens.ts.md
 */

import type { SplatCameraEntry } from "./splat-js.js";

/** In pixels; pixel x covers [x, x + 1], so its centre is x + 0.5. */
export interface Pinhole {
  readonly fx: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
}

/** A place at (x, y) of the straight view, over depth, lies in the photo at
 *  (x, y) times `1 + k r^2 + k2 r^4`. */
export interface LensBend {
  readonly k: number;
  readonly k2: number;
}

/** How the pinned Splat.js reads "no photo here": it leaves such a pixel out
 *  of the training and of its scores. */
const NO_PHOTO = -1;

const stretch = (b: LensBend, r2: number): number => 1 + r2 * (b.k + r2 * b.k2);
/** How fast the bent radius grows with the straight one. */
const slope = (b: LensBend, r2: number): number =>
  1 + r2 * (3 * b.k + 5 * r2 * b.k2);

/** Where the pixel position (u, v) of the straight view lies in the photo. */
export function bentPosition(
  K: Pinhole,
  bend: LensBend,
  u: number,
  v: number,
): [number, number] {
  const x = (u - K.cx) / K.fx;
  const y = (v - K.cy) / K.fy;
  const s = stretch(bend, x * x + y * y);
  return [x * s * K.fx + K.cx, y * s * K.fy + K.cy];
}

/**
 * Why photos of `width` x `height` cannot be freed from this lens, or null.
 * One that folds back shows two places of the view at one place of the photo.
 */
export function whyLensUnusable(
  K: Pinhole,
  bend: LensBend,
  width: number,
  height: number,
): string | null {
  if (
    ![K.fx, K.fy, K.cx, K.cy, bend.k, bend.k2].every(Number.isFinite) ||
    !(K.fx > 0 && K.fy > 0)
  ) {
    return "the lens has a value that is no number";
  }
  const corner = Math.hypot(
    Math.max(K.cx, width - K.cx) / K.fx,
    Math.max(K.cy, height - K.cy) / K.fy,
  );
  const STEPS = 1000;
  for (let i = 0; i <= STEPS; i++) {
    const r = (i / STEPS) * corner;
    if (!(slope(bend, r * r) > 0)) {
      return "the lens folds back inside the picture";
    }
  }
  return null;
}

/** The weights of the four pixels around a position `t` past the second
 *  (Catmull-Rom): sharper than a straight mean, exact on a pixel's centre. */
function weigh(out: Float64Array, t: number): void {
  const t2 = t * t;
  const t3 = t2 * t;
  out[0] = (-t3 + 2 * t2 - t) / 2;
  out[1] = (3 * t3 - 5 * t2 + 2) / 2;
  out[2] = (-3 * t3 + 4 * t2 + t) / 2;
  out[3] = (t3 - t2) / 2;
}

/** Rounding dust off, so that a pixel's centre gives its own value. */
function snap(a: number): number {
  const whole = Math.round(a);
  return Math.abs(a - whole) < 1e-9 ? whole : a;
}

/**
 * `rgb` (row by row, three channels, 0 to 1) as the pinhole `K` would have
 * taken it: same size, 0 to 1, and {@link NO_PHOTO} where the photo shows
 * nothing. `tall` is how much taller the photo's pixels count than the
 * pinhole's (see `freeFrames`).
 */
export function freePhoto(
  rgb: Float32Array,
  width: number,
  height: number,
  K: Pinhole,
  bend: LensBend,
  tall = 1,
): Float32Array {
  const out = new Float32Array(width * height * 3).fill(NO_PHOTO);
  const wx = new Float64Array(4);
  const wy = new Float64Array(4);
  let o = -3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      o += 3;
      const [u, v] = bentPosition(K, bend, x + 0.5, y + 0.5);
      const px = snap(u - 0.5);
      const py = snap(v * tall - 0.5);
      // Only between the outermost centres is there a photo on every side.
      if (!(px >= 0 && py >= 0 && px <= width - 1 && py <= height - 1)) {
        continue;
      }
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      weigh(wx, px - x0);
      weigh(wy, py - y0);
      let [r, g, b] = [0, 0, 0];
      for (let j = 0; j < 4; j++) {
        const row = Math.min(height - 1, Math.max(0, y0 - 1 + j)) * width;
        for (let i = 0; i < 4; i++) {
          const w = (wx[i] ?? 0) * (wy[j] ?? 0);
          const at = (row + Math.min(width - 1, Math.max(0, x0 - 1 + i))) * 3;
          r += w * (rgb[at] ?? 0);
          g += w * (rgb[at + 1] ?? 0);
          b += w * (rgb[at + 2] ?? 0);
        }
      }
      // The weights overshoot at an edge; below 0 would read as no photo.
      out[o] = Math.min(1, Math.max(0, r));
      out[o + 1] = Math.min(1, Math.max(0, g));
      out[o + 2] = Math.min(1, Math.max(0, b));
    }
  }
  return out;
}

/** What is written to of a photo the library loaded: its colours at the size
 *  it trains at. */
interface LoadedPhoto {
  readonly name: string;
  readonly tw: number;
  readonly th: number;
  readonly rgb: Float32Array;
}

function isLoadedPhoto(f: unknown): f is LoadedPhoto {
  if (typeof f !== "object" || f === null) return false;
  const { name, tw, th, rgb } = f as Partial<LoadedPhoto>;
  return (
    typeof name === "string" &&
    Number.isInteger(tw) &&
    Number.isInteger(th) &&
    rgb instanceof Float32Array &&
    rgb.length > 0 &&
    rgb.length === Number(tw) * Number(th) * 3
  );
}

/**
 * Writes the freed colours over those of every photo in `frames` (a session's,
 * after its load and before its seeding), with the lens of its camera in
 * `cameras` at the size the photo has there. Written into the library's own
 * array, because the library holds on to it: a new one in its place would keep
 * every photo in memory twice.
 *
 * The library scales a camera by the photo's width alone, although the height
 * is rounded on its own; the freed photo is laid out as that camera sees it.
 *
 * Returns null, or why they are not all freed: the library does not keep its
 * photos as expected. They must then not be trained with these cameras.
 */
export function freeFrames(
  frames: unknown,
  cameras: readonly SplatCameraEntry[],
  bend: LensBend,
): string | null {
  if (!Array.isArray(frames) || frames.length === 0) {
    return "the trainer library shows no loaded photos";
  }
  const byName = new Map(cameras.map((c) => [c.image, c]));
  const pairs: [LoadedPhoto, SplatCameraEntry][] = [];
  for (const f of frames as unknown[]) {
    if (!isLoadedPhoto(f)) {
      return "the trainer library keeps its photos in another form";
    }
    const camera = byName.get(f.name);
    if (camera === undefined) {
      return "the trainer library holds a photo without a camera";
    }
    pairs.push([f, camera]);
  }
  for (const [f, c] of pairs) {
    const s = f.tw / c.width;
    const tall = f.th / c.height / s;
    const K = { fx: c.fx * s, fy: c.fy * s, cx: c.cx * s, cy: c.cy * s };
    f.rgb.set(freePhoto(f.rgb, f.tw, f.th, K, bend, tall));
  }
  return null;
}
