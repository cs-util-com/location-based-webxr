/**
 * EXPERIMENTAL burst photo merge: the direct per-pixel merge of frames
 * already warped onto the reference grid at 1x. The default rule is a
 * trimmed mean, which drops what moves through the burst (it sits at a
 * pixel in only a frame or two) instead of smearing it into a ghost.
 * Sidecar: `burst-stack-merge.ts.md`.
 */

import { createFloatImage, type FloatImage } from './burst-image.js';

/** `trimmed`: drop the brightest and darkest share by luma, then average; `mean`: average all. */
export type MergeRule = 'trimmed' | 'mean';

/** One frame on the reference grid; the frame is about `gain * scene + offset`. */
export interface StackSample {
  readonly image: FloatImage;
  /** 1 where the sample exists; all present when absent. */
  readonly valid?: Uint8Array;
  readonly gain?: number;
  readonly offset?: number;
}

export interface StackMergeOptions {
  /** Default `trimmed`. */
  readonly rule?: MergeRule;
  /** Share trimmed at each end (default 0.25), as floor(fraction * n) samples. */
  readonly trimFraction?: number;
}

export interface StackMerge {
  readonly image: FloatImage;
  /** Samples averaged per pixel, after the trim. */
  readonly count: Uint8Array;
}

/** Rec. 601 luma weights for ranking samples; a one- or two-channel image ranks by its first channel. */
function lumaOf(data: Float32Array, base: number, channels: number): number {
  if (channels < 3) return data[base]!;
  return (
    0.299 * data[base]! + 0.587 * data[base + 1]! + 0.114 * data[base + 2]!
  );
}

function assertSamples(samples: readonly StackSample[]): FloatImage {
  const first = samples[0]?.image;
  if (!first) throw new RangeError('mergeStack: needs at least one sample');
  if (samples.length > 255)
    throw new RangeError(
      `mergeStack: at most 255 samples, got ${samples.length}`
    );
  for (const s of samples) {
    const ok =
      s.image.width === first.width &&
      s.image.height === first.height &&
      s.image.channels === first.channels &&
      (!s.valid || s.valid.length === first.width * first.height);
    if (!ok)
      throw new RangeError(
        'mergeStack: samples must share size and channel count'
      );
  }
  return first;
}

/**
 * Merge `samples` per pixel. Each value is corrected to `(v - offset) / gain`
 * first. With the `trimmed` rule the present samples are ranked by
 * corrected luma and floor(trimFraction * n) are dropped at each end (the
 * same frames for every channel); at least one is always kept. A pixel
 * with no sample is 0 with count 0. Throws `RangeError` for no samples,
 * more than 255, or samples of different shapes.
 */
export function mergeStack(
  samples: readonly StackSample[],
  options: StackMergeOptions = {}
): StackMerge {
  const first = assertSamples(samples);
  const trimmed = (options.rule ?? 'trimmed') === 'trimmed';
  const trim = Math.min(0.5, Math.max(0, options.trimFraction ?? 0.25));
  const c = first.channels;
  const px = first.width * first.height;
  const image = createFloatImage(first.width, first.height, c);
  const count = new Uint8Array(px);
  const stack: Stack = {
    samples,
    c,
    gains: samples.map((s) => positiveOr1(s.gain)),
    offsets: samples.map((s) => finiteOr0(s.offset)),
    order: new Int32Array(samples.length),
    keys: new Float64Array(samples.length),
  };
  for (let i = 0; i < px; i++) {
    const n = gatherPresent(stack, i, trimmed);
    if (n === 0) continue;
    const cut = trimmed && n > 2 ? trimCount(stack, n, trim) : 0;
    averageKept(stack, i * c, cut, n - cut, image.data);
    count[i] = n - 2 * cut;
  }
  return { image, count };
}

/** The samples and the per-pixel scratch of one merge. */
interface Stack {
  readonly samples: readonly StackSample[];
  readonly c: number;
  readonly gains: readonly number[];
  readonly offsets: readonly number[];
  /** Present sample indices of the current pixel, ranked when trimming. */
  readonly order: Int32Array;
  /** Their corrected luma, the ranking key. */
  readonly keys: Float64Array;
}

const positiveOr1 = (g: number | undefined): number =>
  g !== undefined && Number.isFinite(g) && g > 0 ? g : 1;

const finiteOr0 = (v: number | undefined): number =>
  v !== undefined && Number.isFinite(v) ? v : 0;

/** List the samples present at pixel `i` in `order` (with their corrected luma when `keyed`); returns how many. */
function gatherPresent(st: Stack, i: number, keyed: boolean): number {
  const base = i * st.c;
  let n = 0;
  for (let s = 0; s < st.samples.length; s++) {
    const sample = st.samples[s]!;
    if (sample.valid && !sample.valid[i]) continue;
    st.order[n] = s;
    if (keyed) {
      st.keys[n] =
        (lumaOf(sample.image.data, base, st.c) - st.offsets[s]!) / st.gains[s]!;
    }
    n += 1;
  }
  return n;
}

/** Rank the `n` present samples by key (insertion sort: n is small) and return how many to drop at each end. */
function trimCount(st: Stack, n: number, trim: number): number {
  const { keys, order } = st;
  for (let a = 1; a < n; a++) {
    const k = keys[a]!;
    const o = order[a]!;
    let b = a - 1;
    while (b >= 0 && keys[b]! > k) {
      keys[b + 1] = keys[b]!;
      order[b + 1] = order[b]!;
      b -= 1;
    }
    keys[b + 1] = k;
    order[b + 1] = o;
  }
  return Math.min(Math.floor(trim * n), Math.floor((n - 1) / 2));
}

/** Mean of the corrected samples `order[lo..hi)` per channel into `out` at `base`. */
function averageKept(
  st: Stack,
  base: number,
  lo: number,
  hi: number,
  out: Float32Array
): void {
  for (let ch = 0; ch < st.c; ch++) {
    let sum = 0;
    for (let a = lo; a < hi; a++) {
      const s = st.order[a]!;
      sum +=
        (st.samples[s]!.image.data[base + ch]! - st.offsets[s]!) / st.gains[s]!;
    }
    out[base + ch] = sum / (hi - lo);
  }
}
