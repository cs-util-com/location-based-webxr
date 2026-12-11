/**
 * EXPERIMENTAL burst photo merge: the float image type and the pixel helpers
 * every step of the merge shares (conversion from and to the RGBA camera
 * readback, bilinear sampling, bicubic upscale, crop, Gaussian blur, unsharp
 * mask).
 *
 * Coordinates: pixel (i, j) spans [i, i + 1) x [j, j + 1), its centre is
 * (i + 0.5, j + 0.5), origin top left, y down.
 *
 * Sidecar: `burst-image.ts.md`.
 */

/** A row-major float image with interleaved channels, values on a 0-255 scale. */
export interface FloatImage {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly data: Float32Array;
}

/** Top-left-origin RGBA pixels, as `CameraBlitCapture.captureToRgba` returns them. */
export interface RgbaPixels {
  readonly data: Uint8ClampedArray | Uint8Array;
  readonly width: number;
  readonly height: number;
}

function assertSize(width: number, height: number, what: string): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new RangeError(
      `${what}: width and height must be positive integers, got ${width} x ${height}`
    );
  }
}

/** A zero-filled image. Throws `RangeError` for a size that is not a positive integer or channels outside 1..4. */
export function createFloatImage(
  width: number,
  height: number,
  channels = 1
): FloatImage {
  assertSize(width, height, 'createFloatImage');
  if (!Number.isInteger(channels) || channels < 1 || channels > 4) {
    throw new RangeError(
      `createFloatImage: channels must be 1..4, got ${channels}`
    );
  }
  return {
    width,
    height,
    channels,
    data: new Float32Array(width * height * channels),
  };
}

const LUMA_R = 0.299;
const LUMA_G = 0.587;
const LUMA_B = 0.114;

/**
 * RGBA pixels to a float image: `'luma'` gives one Rec. 601 luma channel,
 * `'rgb'` three channels. Alpha is dropped. Throws `RangeError` when the
 * buffer is shorter than `width * height * 4`.
 */
export function rgbaToFloatImage(
  rgba: RgbaPixels,
  mode: 'luma' | 'rgb'
): FloatImage {
  assertSize(rgba.width, rgba.height, 'rgbaToFloatImage');
  const n = rgba.width * rgba.height;
  if (rgba.data.length < n * 4) {
    throw new RangeError(
      `rgbaToFloatImage: buffer holds ${rgba.data.length} bytes, needs ${n * 4}`
    );
  }
  const out = createFloatImage(
    rgba.width,
    rgba.height,
    mode === 'luma' ? 1 : 3
  );
  const src = rgba.data;
  const dst = out.data;
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    if (mode === 'luma') {
      dst[p] = LUMA_R * src[o]! + LUMA_G * src[o + 1]! + LUMA_B * src[o + 2]!;
    } else {
      dst[p * 3] = src[o]!;
      dst[p * 3 + 1] = src[o + 1]!;
      dst[p * 3 + 2] = src[o + 2]!;
    }
  }
  return out;
}

/** One luma channel: a copy for a one-channel image, Rec. 601 for three or more channels. */
export function luminance(img: FloatImage): FloatImage {
  const out = createFloatImage(img.width, img.height, 1);
  const n = img.width * img.height;
  if (img.channels < 3) {
    for (let p = 0; p < n; p++) out.data[p] = img.data[p * img.channels]!;
    return out;
  }
  const c = img.channels;
  for (let p = 0; p < n; p++) {
    const o = p * c;
    out.data[p] =
      LUMA_R * img.data[o]! +
      LUMA_G * img.data[o + 1]! +
      LUMA_B * img.data[o + 2]!;
  }
  return out;
}

/** Float image to RGBA bytes (rounded, clamped to 0-255, alpha 255); one or two channels show as gray. */
export function floatImageToRgba(img: FloatImage): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const n = img.width * img.height;
  const out = new Uint8ClampedArray(n * 4);
  const c = img.channels;
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    const s = p * c;
    if (c >= 3) {
      out[o] = Math.round(img.data[s]!);
      out[o + 1] = Math.round(img.data[s + 1]!);
      out[o + 2] = Math.round(img.data[s + 2]!);
    } else {
      const v = Math.round(img.data[s]!);
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
    }
    out[o + 3] = 255;
  }
  return { data: out, width: img.width, height: img.height };
}

/**
 * The value of `channel` at the continuous point (x, y), bilinear between
 * pixel centres; points outside the image take the nearest edge value.
 */
export function sampleBilinear(
  img: FloatImage,
  x: number,
  y: number,
  channel = 0
): number {
  const { width, height, channels, data } = img;
  let u = x - 0.5;
  let v = y - 0.5;
  if (u < 0) u = 0;
  else if (u > width - 1) u = width - 1;
  if (v < 0) v = 0;
  else if (v > height - 1) v = height - 1;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const x1 = x0 + 1 < width ? x0 + 1 : x0;
  const y1 = y0 + 1 < height ? y0 + 1 : y0;
  const fx = u - x0;
  const fy = v - y0;
  const a = data[(y0 * width + x0) * channels + channel]!;
  const b = data[(y0 * width + x1) * channels + channel]!;
  const c = data[(y1 * width + x0) * channels + channel]!;
  const d = data[(y1 * width + x1) * channels + channel]!;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Keys cubic convolution kernel, a = -0.5 (Catmull-Rom). */
function cubicWeight(t: number): number {
  const x = Math.abs(t);
  if (x < 1) return 1.5 * x * x * x - 2.5 * x * x + 1;
  if (x < 2) return -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2;
  return 0;
}

/**
 * Bicubic upscale by an integer `scale` (Keys, a = -0.5, edge clamped).
 * Output pixel u has its centre at (u + 0.5) / scale in input coordinates.
 * Scale 1 returns a copy. Throws `RangeError` for a scale that is not a
 * positive integer.
 */
export function resizeBicubic(img: FloatImage, scale: number): FloatImage {
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(
      `resizeBicubic: scale must be a positive integer, got ${scale}`
    );
  }
  if (scale === 1) {
    return { ...img, data: Float32Array.from(img.data) };
  }
  const { width, height, channels, data } = img;
  const out = createFloatImage(width * scale, height * scale, channels);
  const ow = out.width;
  // Taps and weights per output column and row, computed once.
  const taps = (outSize: number, inSize: number) => {
    const idx = new Int32Array(outSize * 4);
    const w = new Float64Array(outSize * 4);
    for (let u = 0; u < outSize; u++) {
      const x = (u + 0.5) / scale - 0.5;
      const x0 = Math.floor(x);
      for (let k = 0; k < 4; k++) {
        const xi = x0 - 1 + k;
        idx[u * 4 + k] = Math.min(inSize - 1, Math.max(0, xi));
        w[u * 4 + k] = cubicWeight(x - xi);
      }
    }
    return { idx, w };
  };
  const tx = taps(ow, width);
  const ty = taps(out.height, height);
  // The 4 x 4 taps of output pixel (u, v) in channel ch.
  const at = (u: number, v: number, ch: number) => {
    let sum = 0;
    for (let j = 0; j < 4; j++) {
      const row = ty.idx[v * 4 + j]! * width;
      const wy = ty.w[v * 4 + j]!;
      for (let i = 0; i < 4; i++) {
        sum +=
          wy *
          tx.w[u * 4 + i]! *
          data[(row + tx.idx[u * 4 + i]!) * channels + ch]!;
      }
    }
    return sum;
  };
  for (let v = 0; v < out.height; v++) {
    for (let u = 0; u < ow; u++) {
      for (let ch = 0; ch < channels; ch++) {
        out.data[(v * ow + u) * channels + ch] = at(u, v, ch);
      }
    }
  }
  return out;
}

/** A copy of the window at (x0, y0) of size w x h. Throws `RangeError` when it leaves the image. */
export function cropImage(
  img: FloatImage,
  x0: number,
  y0: number,
  w: number,
  h: number
): FloatImage {
  assertSize(w, h, 'cropImage');
  if (
    !Number.isInteger(x0) ||
    !Number.isInteger(y0) ||
    x0 < 0 ||
    y0 < 0 ||
    x0 + w > img.width ||
    y0 + h > img.height
  ) {
    throw new RangeError(
      `cropImage: window ${x0},${y0} ${w} x ${h} leaves the ${img.width} x ${img.height} image`
    );
  }
  const out = createFloatImage(w, h, img.channels);
  const c = img.channels;
  for (let y = 0; y < h; y++) {
    const start = ((y0 + y) * img.width + x0) * c;
    out.data.set(img.data.subarray(start, start + w * c), y * w * c);
  }
  return out;
}

/** Separable Gaussian blur, edge clamped, kernel radius ceil(3 sigma). Sigma 0 or less returns a copy. */
export function gaussianBlur(img: FloatImage, sigma: number): FloatImage {
  if (!(sigma > 0) || !Number.isFinite(sigma)) {
    return { ...img, data: Float32Array.from(img.data) };
  }
  const kernel = gaussianKernel(sigma);
  return convolve1d(convolve1d(img, kernel, 1, 0), kernel, 0, 1);
}

/**
 * Normalised Gaussian kernel of radius max(1, ceil(3 sigma)), sigma > 0.
 * The centre tap is 1 before normalising: for a sigma so small that
 * 2 sigma^2 underflows to 0 the formula gives 0 / 0 there.
 */
function gaussianKernel(sigma: number): Float64Array {
  const r = Math.max(1, Math.ceil(3 * sigma));
  const kernel = new Float64Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = i === 0 ? 1 : Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] = kernel[i]! / sum;
  return kernel;
}

/** Convolve with an odd kernel along (dx, dy), one of (1, 0) or (0, 1), edge clamped. */
function convolve1d(
  img: FloatImage,
  kernel: Float64Array,
  dx: number,
  dy: number
): FloatImage {
  const { width, height, channels: c, data } = img;
  const r = (kernel.length - 1) / 2;
  const out = createFloatImage(width, height, c);
  // Line length, line count, element stride along a line, and between
  // the starts of two lines.
  const g =
    dx === 1 && dy === 0
      ? { len: width, lines: height, step: c, lineStep: width * c }
      : { len: height, lines: width, step: width * c, lineStep: c };
  // One line at a time, padded with its edge values: the same sums in the
  // same order as clamping every tap, without a clamp per tap.
  const buf = new Float64Array(g.len + 2 * r);
  for (let line = 0; line < g.lines; line++) {
    for (let ch = 0; ch < c; ch++) {
      const base = line * g.lineStep + ch;
      loadPaddedLine(buf, data, base, g.step, g.len, r);
      for (let i = 0; i < g.len; i++) {
        let acc = 0;
        for (let k = 0; k < kernel.length; k++) acc += kernel[k]! * buf[i + k]!;
        out.data[base + i * g.step] = acc;
      }
    }
  }
  return out;
}

/** Copy one line into `buf` from index `r`, then repeat its end values `r` times on each side. */
function loadPaddedLine(
  buf: Float64Array,
  data: Float32Array,
  base: number,
  step: number,
  len: number,
  r: number
): void {
  for (let i = 0; i < len; i++) buf[i + r] = data[base + i * step]!;
  buf.fill(buf[r]!, 0, r);
  buf.fill(buf[r + len - 1]!, r + len);
}

/**
 * The unsharp mask the burst results share: amount 0.5, sigma 1 px. It
 * narrows a blurred synthetic edge by about 15 %; after the merge or the
 * bilateral denoise it gave daylight phone bursts narrower edges than
 * their best single frame.
 */
export const DEFAULT_UNSHARP = { amount: 0.5, sigma: 1 } as const;

/**
 * Unsharp mask: `img + amount * (img - gaussianBlur(img, sigma))`, not
 * clamped (the RGBA conversion clamps). Amount 0 or less returns a copy.
 */
export function unsharpMask(
  img: FloatImage,
  amount: number,
  sigma = 1
): FloatImage {
  if (!(amount > 0) || !Number.isFinite(amount)) {
    return { ...img, data: Float32Array.from(img.data) };
  }
  const blurred = gaussianBlur(img, sigma);
  const out = createFloatImage(img.width, img.height, img.channels);
  for (let i = 0; i < out.data.length; i++) {
    out.data[i] = img.data[i]! + amount * (img.data[i]! - blurred.data[i]!);
  }
  return out;
}
