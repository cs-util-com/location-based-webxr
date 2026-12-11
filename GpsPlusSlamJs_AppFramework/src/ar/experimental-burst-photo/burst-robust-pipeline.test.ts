import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../utils/mulberry32.js';
import { createFloatImage, cropImage, type FloatImage } from './burst-image.js';
import type { BurstFrame } from './burst-pipeline.js';
import { mergeBurstRobust } from './burst-robust-pipeline.js';
import { renderDiscScene, smoothShiftField } from './burst-test-texture.js';
import { applyTransform, type BurstTransform } from './burst-transform.js';

const SIZE = 256;
const FRAMES = 8;

interface Burst {
  readonly frames: BurstFrame[];
  readonly truths: BurstTransform[];
}

/** Square of the moving object in frame k: x0, y0 (10 px edge). */
const squareAt = (k: number): [number, number] => [10 + 12 * k, 110];

/**
 * Eight frames of the disc scene, each moved by a small random rigid
 * transform (up to 2 px and 0.2 degrees), with Gaussian noise and a pose
 * seed off by up to half a pixel. With `movingSquare` a bright square
 * crosses the flat part of the scene, 12 px further in each frame.
 */
function discBurst(
  noiseSigma: number,
  seed: number,
  movingSquare = false
): Burst {
  const rng = mulberry32(seed);
  const frames: BurstFrame[] = [];
  const truths: BurstTransform[] = [];
  for (let k = 0; k < FRAMES; k++) {
    const t: BurstTransform = {
      dx: (rng() - 0.5) * 4,
      dy: (rng() - 0.5) * 4,
      rotationRad: (rng() - 0.5) * 0.007,
    };
    truths.push(t);
    const image = renderDiscScene(
      SIZE,
      SIZE,
      (x, y) => applyTransform(t, x, y, SIZE / 2, SIZE / 2),
      {
        noiseSigma,
        rng,
      }
    );
    if (movingSquare) {
      const [x0, y0] = squareAt(k);
      for (let y = y0; y < y0 + 10; y++) {
        for (let x = x0; x < x0 + 10; x++) image.data[y * SIZE + x] = 240;
      }
    }
    frames.push({
      image,
      seed: {
        dx: t.dx + (rng() - 0.5),
        dy: t.dy + (rng() - 0.5),
        rotationRad: 0,
      },
    });
  }
  return { frames, truths };
}

function cleanReference(burst: Burst, reference: number): FloatImage {
  const t = burst.truths[reference]!;
  return renderDiscScene(SIZE, SIZE, (x, y) =>
    applyTransform(t, x, y, SIZE / 2, SIZE / 2)
  );
}

describe('mergeBurstRobust', { timeout: 60_000 }, () => {
  // Why this test matters: the merge exists to cut noise without blurring.
  // On a burst with known noise and sub-pixel motion it must place every
  // frame by the image, cut the noise by about two, and keep the edges
  // within 5 % of the single frame's width.
  it('cuts the noise and keeps the edges on a registered burst', () => {
    const burst = discBurst(4, 41);
    const r = mergeBurstRobust(burst.frames, { sharpenAmount: 0 });
    expect(r.kept.length).toBe(FRAMES);
    expect(
      r.frames.every((f) => f.method === 'reference' || f.method === 'image')
    ).toBe(true);
    expect(r.quality.gate).toBe('merged');
    expect(r.quality.noiseReduction).toBeGreaterThan(1.8);
    expect(Math.abs(r.quality.edgeWidthChange)).toBeLessThan(0.05);
    expect(r.quality.edgePairs).toBeGreaterThan(10);
  });

  // Why this test matters: a moving object must not leave a ghost; the
  // default trimmed mean drops it where it crossed the other frames.
  it('leaves no ghost of an object that moves through the burst', () => {
    const burst = discBurst(4, 42, true);
    const r = mergeBurstRobust(burst.frames, { sharpenAmount: 0 });
    const clean = cleanReference(burst, r.reference);
    let worst = 0;
    for (let k = 0; k < FRAMES; k++) {
      if (k === r.reference) continue;
      const [x0, y0] = squareAt(k);
      for (let y = y0 + 3; y < y0 + 7; y++) {
        for (let x = x0 + 3; x < x0 + 7; x++) {
          // Only where the reference shows background, not its own square.
          const [rx0] = squareAt(r.reference);
          if (x >= rx0 - 3 && x < rx0 + 13) continue;
          worst = Math.max(
            worst,
            Math.abs(r.image.data[y * SIZE + x]! - clean.data[y * SIZE + x]!)
          );
        }
      }
    }
    // 4 sigma of the merged noise (4 / 2 grey levels): no ghost above it.
    expect(worst).toBeLessThan(8);
  });

  // Why this test matters: a caller with frames that need no merge can set
  // a noise gate; below it the merge must be skipped and say so,
  // returning the reference frame untouched.
  it('skips the merge below the noise gate', () => {
    const burst = discBurst(0.4, 43);
    const r = mergeBurstRobust(burst.frames, { noiseGate: 1 });
    expect(r.quality.gate).toBe('skipped');
    expect(r.quality.noiseSingle).toBeLessThan(1);
    expect(r.kept).toEqual([r.reference]);
    expect(r.frames.map((f) => [f.index, f.method])).toEqual([
      [r.reference, 'reference'],
    ]);
    expect(Array.from(r.image.data)).toEqual(
      Array.from(burst.frames[r.reference]!.image.data)
    );
  });

  // Why this test matters: the merge's lower noise leaves room to sharpen.
  // The optional unsharp mask must give a narrower edge than the single
  // frame at no more noise, and must not be applied when it would raise
  // the noise above the single frame's.
  it('sharpens the merge to narrower edges than the single frame at no more noise', () => {
    const burst = discBurst(4, 44);
    const r = mergeBurstRobust(burst.frames, {
      sharpenAmount: 0.5,
      sharpenSigma: 1,
    });
    expect(r.quality.sharpened).toBe(true);
    expect(r.quality.edgeWidthMerged).toBeLessThan(r.quality.edgeWidthSingle);
    expect(r.quality.noiseMerged).toBeLessThanOrEqual(r.quality.noiseSingle);
    const strong = mergeBurstRobust(burst.frames, {
      sharpenAmount: 6,
      sharpenSigma: 1,
    });
    expect(strong.quality.sharpened).toBe(false);
    expect(strong.quality.noiseMerged).toBeLessThanOrEqual(
      strong.quality.noiseSingle
    );
  });

  // Why this test matters: the unsharp mask narrows edges by about 15 %,
  // enough to hide a merge that blurred them by as much. The report must
  // also give the edge width change of the merge before the mask, equal to
  // that of the same merge run without sharpening.
  it('reports the edge width change before the unsharp mask', () => {
    const burst = discBurst(4, 44);
    const sharp = mergeBurstRobust(burst.frames);
    const plain = mergeBurstRobust(burst.frames, { sharpenAmount: 0 });
    expect(sharp.quality.sharpened).toBe(true);
    expect(sharp.quality.edgeWidthChangeUnsharpened).toBeCloseTo(
      plain.quality.edgeWidthChange,
      9
    );
    expect(sharp.quality.edgeWidthChange).toBeLessThan(
      sharp.quality.edgeWidthChangeUnsharpened - 0.05
    );
    expect(plain.quality.edgeWidthChangeUnsharpened).toBe(
      plain.quality.edgeWidthChange
    );
    // The change before the mask rests on its own pairs, reported with it.
    expect(sharp.quality.edgePairsUnsharpened).toBe(plain.quality.edgePairs);
    expect(plain.quality.edgePairsUnsharpened).toBe(plain.quality.edgePairs);
    expect(sharp.quality.edgePairsUnsharpened).toBeGreaterThan(20);
  });

  // Why this test matters: a gate set by the caller compares the measured
  // noise with its value: a burst just below one grey level must keep the
  // single frame and one just above it must merge.
  it('gates at the noise level the caller sets', () => {
    const below = mergeBurstRobust(discBurst(0.8, 48).frames, {
      noiseGate: 1,
    });
    expect(below.quality.noiseSingle).toBeGreaterThan(0.7);
    expect(below.quality.gate).toBe('skipped');
    const above = mergeBurstRobust(discBurst(1.3, 49).frames, {
      noiseGate: 1,
    });
    expect(above.quality.noiseSingle).toBeLessThan(1.45);
    expect(above.quality.gate).toBe('merged');
  });

  // Why this test matters: phone frames come out of the camera's image
  // processor already denoised, and their noise reads about 0.8 to 0.9
  // grey levels; there the merge still cut the noise by about half and
  // narrowed the edges. A default gate at one grey level skipped every
  // such burst, so by default the merge must run at that noise level.
  it('merges a burst at phone-like noise below one grey level by default', () => {
    const r = mergeBurstRobust(discBurst(0.8, 48).frames);
    expect(r.quality.noiseSingle).toBeLessThan(1);
    expect(r.quality.gate).toBe('merged');
    expect(r.kept).toHaveLength(FRAMES);
  });

  // Why this test matters: a gate of 0 disables the gate. A frame too
  // small for a 16 px noise block has no noise reading (NaN), and NaN is
  // not at or above any gate, so an unguarded comparison skipped the merge
  // even with the gate off.
  it('merges frames too small to measure their noise when the gate is off', () => {
    const tiny = discBurst(4, 50).frames.map((f) => ({
      image: cropImage(f.image, 100, 100, 12, 12),
      seed: f.seed ?? null,
    }));
    const r = mergeBurstRobust(tiny, { noiseGate: 0, tileFlow: false });
    expect(Number.isNaN(r.quality.noiseSingle)).toBe(true);
    expect(r.quality.gate).toBe('merged');
  });

  // Why this test matters: with the gate off, frames without an interior
  // pixel (one pixel wide or high) also reach the registration, which
  // must find no samples there and leave them unplaced, not throw.
  it('merges a burst of frames without interior pixels without throwing', () => {
    const frames: BurstFrame[] = [0, 1].map((k) => {
      const image = createFloatImage(1, 3, 1);
      image.data.set([10 + k, 20, 30]);
      return { image, seed: null };
    });
    const r = mergeBurstRobust(frames, { tileFlow: false });
    expect(r.image.width).toBe(1);
    expect(r.image.height).toBe(3);
    expect(Array.from(r.image.data).every(Number.isFinite)).toBe(true);
  });

  // Why this test matters: a homography cannot hold parallax or rolling
  // shutter, and the tile flow is what corrects the rest in the warp. On a
  // burst whose frames are bent by a smooth field half a period across the
  // image, half one way and half the other, the merge with the flow must
  // keep the edges within 5 % and the merge without it must blur them.
  it('applies the tile flow in the warp', () => {
    const rng = mulberry32(51);
    const frames: BurstFrame[] = Array.from({ length: FRAMES }, (_, k) => {
      const a = k % 2 === 0 ? 0.7 : -0.7;
      const image = renderDiscScene(
        SIZE,
        SIZE,
        (x, y) => {
          const [sx, sy] = smoothShiftField(2 * x, 2 * y);
          return [x + a * sx, y + a * sy];
        },
        { noiseSigma: 3, rng, edgeSigma: 0.6 }
      );
      return { image, seed: { dx: 0, dy: 0, rotationRad: 0 } };
    });
    const withFlow = mergeBurstRobust(frames, { sharpenAmount: 0 });
    const without = mergeBurstRobust(frames, {
      sharpenAmount: 0,
      tileFlow: false,
    });
    expect(withFlow.frames.filter((f) => f.method === 'image')).toHaveLength(
      FRAMES - 1
    );
    expect(Math.abs(withFlow.quality.edgeWidthChange)).toBeLessThan(0.05);
    expect(without.quality.edgeWidthChange).toBeGreaterThan(0.07);
    expect(without.quality.edgeWidthChange).toBeGreaterThan(
      2 * Math.abs(withFlow.quality.edgeWidthChange) + 0.02
    );
  });

  // Why this test matters: the lab logs the time of each stage; every
  // stage must be timed and the stages must add up to the total.
  it('times each stage', () => {
    let clock = 0;
    const burst = discBurst(4, 45);
    const r = mergeBurstRobust(burst.frames.slice(0, 3), {
      now: () => (clock += 1),
    });
    const t = r.timingsMs;
    for (const v of [
      t.select,
      t.gate,
      t.register,
      t.flow,
      t.merge,
      t.sharpen,
      t.report,
    ]) {
      expect(v).toBeGreaterThan(0);
    }
    expect(
      t.select + t.gate + t.register + t.flow + t.merge + t.sharpen + t.report
    ).toBeCloseTo(t.total, 6);
  });

  // Why this test matters: colour frames merge channel by channel with the
  // same frames kept per pixel; the output keeps the channel count.
  it('merges colour frames', () => {
    const burst = discBurst(4, 46);
    const colour = burst.frames.slice(0, 4).map((f) => {
      const img = createFloatImage(SIZE, SIZE, 3);
      for (let i = 0; i < SIZE * SIZE; i++) {
        const v = f.image.data[i]!;
        img.data.set([v, 0.8 * v, 0.5 * v], 3 * i);
      }
      return { image: img, seed: f.seed ?? null };
    });
    const r = mergeBurstRobust(colour, { sharpenAmount: 0 });
    expect(r.image.channels).toBe(3);
    const i = 3 * (60 * SIZE + 60);
    expect(r.image.data[i + 1]! / r.image.data[i]!).toBeCloseTo(0.8, 2);
  });

  // Why this test matters: bad options must fail loudly, not merge wrongly.
  it('refuses options out of range and mismatched frames', () => {
    const burst = discBurst(4, 47);
    const two = burst.frames.slice(0, 2);
    expect(() => mergeBurstRobust([])).toThrow(RangeError);
    expect(() => mergeBurstRobust(two, { keepFraction: 0 })).toThrow(
      RangeError
    );
    expect(() => mergeBurstRobust(two, { trimFraction: 0.6 })).toThrow(
      RangeError
    );
    expect(() => mergeBurstRobust(two, { sharpenAmount: -1 })).toThrow(
      RangeError
    );
    expect(() => mergeBurstRobust(two, { tileSize: 4 })).toThrow(RangeError);
    expect(() =>
      mergeBurstRobust([two[0]!, { image: createFloatImage(8, 8, 1) }])
    ).toThrow(RangeError);
  });
});
