import { describe, expect, it } from 'vitest';

import {
  fft2dInPlace,
  fftInPlace,
  ifft2dInPlace,
  largestPow2AtMost,
} from './fft2d.js';

describe('fftInPlace', () => {
  // Why this test matters: the blur metric and the burst registration both
  // read spectra from this one FFT; a wrong sign or bin order would move
  // every phase-correlation peak to the mirrored shift.
  it('puts a cosine of k cycles into bins k and n - k with the forward sign', () => {
    const n = 16;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.cos((2 * Math.PI * 3 * i) / n);
    fftInPlace(re, im);
    for (let k = 0; k < n; k++) {
      const expected = k === 3 || k === n - 3 ? n / 2 : 0;
      expect(re[k]).toBeCloseTo(expected, 9);
      expect(im[k]).toBeCloseTo(0, 9);
    }
  });

  // Why this test matters: a delayed impulse must carry the forward phase
  // e^(-2 pi i k d / n); phase correlation reads the shift from exactly this.
  it('gives a delayed impulse the forward phase ramp', () => {
    const n = 8;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re[1] = 1;
    fftInPlace(re, im);
    for (let k = 0; k < n; k++) {
      expect(re[k]).toBeCloseTo(Math.cos((-2 * Math.PI * k) / n), 9);
      expect(im[k]).toBeCloseTo(Math.sin((-2 * Math.PI * k) / n), 9);
    }
  });
});

describe('fft2dInPlace and ifft2dInPlace', () => {
  // Why this test matters: the registration transforms forward, multiplies
  // and transforms back; the round trip must return the input exactly.
  it('round-trips a random 8 x 4 buffer', () => {
    const w = 8;
    const h = 4;
    const re = new Float64Array(w * h);
    const im = new Float64Array(w * h);
    for (let i = 0; i < re.length; i++) re[i] = Math.sin(i * 1.7) * 10 + i;
    const original = Float64Array.from(re);
    fft2dInPlace(re, im, w, h);
    expect(re[0]).toBeCloseTo(
      original.reduce((a, b) => a + b, 0),
      9
    );
    ifft2dInPlace(re, im, w, h);
    for (let i = 0; i < re.length; i++) {
      expect(re[i]).toBeCloseTo(original[i]!, 9);
      expect(im[i]).toBeCloseTo(0, 9);
    }
  });
});

describe('largestPow2AtMost', () => {
  // Why this test matters: it sizes every FFT crop; a value above n would
  // read past the image.
  it('returns the largest power of two not above n, and 1 below 2', () => {
    expect(largestPow2AtMost(1)).toBe(1);
    expect(largestPow2AtMost(2)).toBe(2);
    expect(largestPow2AtMost(255)).toBe(128);
    expect(largestPow2AtMost(256)).toBe(256);
    expect(largestPow2AtMost(0)).toBe(1);
    expect(largestPow2AtMost(-5)).toBe(1);
  });

  // Why this test matters: Infinity would keep the doubling loop running
  // forever, and NaN has no power of two below it; both must be refused
  // rather than hang or pass for 1.
  it('refuses a value that is not finite', () => {
    for (const n of [Infinity, -Infinity, Number.NaN]) {
      expect(() => largestPow2AtMost(n)).toThrow(RangeError);
    }
  });
});
