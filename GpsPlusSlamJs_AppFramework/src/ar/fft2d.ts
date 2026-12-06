/**
 * Radix-2 FFT for power-of-two buffers: the one implementation behind the
 * frequency-domain blur metric (`image-quality.ts`) and the phase
 * correlation of the experimental burst merge.
 *
 * Sidecar: `fft2d.ts.md`.
 */

/**
 * Largest power of two not above n; 1 for any finite n below 2. Throws a
 * RangeError for NaN and the infinities (Infinity would never end the
 * doubling loop).
 */
export function largestPow2AtMost(n: number): number {
  if (!Number.isFinite(n)) {
    throw new RangeError(`largestPow2AtMost: n must be finite, got ${n}`);
  }
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

/**
 * In-place iterative radix-2 FFT (decimation-in-time), forward sign
 * `e^(-2 pi i k n / N)`, unscaled. `re`/`im` length must be a power of two
 * (the callers' crops guarantee it).
 */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let start = 0; start < n; start += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = start + k;
        const b = a + len / 2;
        const vRe = re[b]! * curRe - im[b]! * curIm;
        const vIm = re[b]! * curIm + im[b]! * curRe;
        re[b] = re[a]! - vRe;
        im[b] = im[a]! - vIm;
        re[a] = re[a]! + vRe;
        im[a] = im[a]! + vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

/** 2D forward FFT over a pw x ph row-major buffer: rows in place, then columns via scratch. */
export function fft2dInPlace(
  re: Float64Array,
  im: Float64Array,
  pw: number,
  ph: number
): void {
  for (let y = 0; y < ph; y++) {
    fftInPlace(
      re.subarray(y * pw, (y + 1) * pw),
      im.subarray(y * pw, (y + 1) * pw)
    );
  }
  const colRe = new Float64Array(ph);
  const colIm = new Float64Array(ph);
  for (let x = 0; x < pw; x++) {
    for (let y = 0; y < ph; y++) {
      colRe[y] = re[y * pw + x]!;
      colIm[y] = im[y * pw + x]!;
    }
    fftInPlace(colRe, colIm);
    for (let y = 0; y < ph; y++) {
      re[y * pw + x] = colRe[y]!;
      im[y * pw + x] = colIm[y]!;
    }
  }
}

/**
 * 2D inverse FFT, scaled by 1 / (pw * ph) so that it undoes
 * {@link fft2dInPlace} exactly: conjugate, forward transform, conjugate.
 */
export function ifft2dInPlace(
  re: Float64Array,
  im: Float64Array,
  pw: number,
  ph: number
): void {
  const n = pw * ph;
  for (let i = 0; i < n; i++) im[i] = -im[i]!;
  fft2dInPlace(re, im, pw, ph);
  for (let i = 0; i < n; i++) {
    re[i] = re[i]! / n;
    im[i] = -im[i]! / n;
  }
}
