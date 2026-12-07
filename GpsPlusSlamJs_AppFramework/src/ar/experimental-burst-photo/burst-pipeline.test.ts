import { describe, expect, it } from 'vitest';

import { createFloatImage, gaussianBlur } from './burst-image.js';
import { psnr } from './burst-metrics.js';
import { mergeBurst, selectBurstFrames } from './burst-pipeline.js';
import { mulberry32 } from '../../utils/mulberry32.js';
import { renderTexture } from './burst-test-texture.js';
import type { BurstTransform } from './burst-transform.js';

const ID: BurstTransform = { dx: 0, dy: 0, rotationRad: 0 };

describe('selectBurstFrames', () => {
  // Why this test matters: the reference is the sharpest frame and the kept
  // set the sharpest fraction; a wrong order merges the blurred frames.
  it('takes the sharpest as reference and keeps the sharpest fraction', () => {
    expect(selectBurstFrames([3, 9, 1, 7], 0.5)).toEqual({
      reference: 1,
      kept: [1, 3],
    });
    expect(selectBurstFrames([3, 9, 1, 7], 0.01).kept).toEqual([1]);
    expect(selectBurstFrames([3, 9, 1, 7], 1).kept).toEqual([1, 3, 0, 2]);
  });

  // Why this test matters: a NaN score (a degenerate frame) must never win.
  it('ranks a non-finite score last and rejects an empty list', () => {
    expect(selectBurstFrames([NaN, 2], 1)).toEqual({
      reference: 1,
      kept: [1, 0],
    });
    expect(() => selectBurstFrames([], 1)).toThrow(RangeError);
  });

  // Why this test matters: a NaN share kept no frame but still named a
  // reference, so a caller would merge nothing and never notice. The share
  // must be refused outside (0, 1], as mergeBurst refuses it.
  it('refuses a keep fraction outside (0, 1]', () => {
    for (const fraction of [Number.NaN, 0, -0.5, 1.5, Infinity]) {
      expect(() => selectBurstFrames([3, 9], fraction)).toThrow(
        /selectBurstFrames: keepFraction/
      );
    }
    expect(selectBurstFrames([3, 9], 1).kept).toEqual([1, 0]);
  });
});

function burst(count: number, noiseSigma: number, seed: number) {
  const rng = mulberry32(seed);
  const truths: BurstTransform[] = [];
  const frames = [];
  for (let k = 0; k < count; k++) {
    const t = {
      dx: (rng() - 0.5) * 4,
      dy: (rng() - 0.5) * 4,
      rotationRad: (rng() - 0.5) * 0.004,
    };
    truths.push(t);
    frames.push({
      image: renderTexture(96, 96, t, { noiseSigma, rng }),
      seed: {
        dx: t.dx + (rng() - 0.5),
        dy: t.dy + (rng() - 0.5),
        rotationRad: t.rotationRad,
      },
    });
  }
  return { frames, truths };
}

describe('mergeBurst', () => {
  // Why this test matters: the noise half of the hypothesis. Eight aligned
  // noisy frames averaged must beat the best single frame against the
  // noise-free truth by a clear margin (white noise: about 9 dB for 8).
  it('beats the best single frame on noise at scale 1', () => {
    const { frames, truths } = burst(8, 8, 1);
    const result = mergeBurst(frames, {
      keepFraction: 1,
      scale: 1,
      pixfrac: 1,
    });
    const truth = renderTexture(96, 96, truths[result.reference]!);
    const single = psnr(frames[result.reference]!.image, truth, { margin: 8 });
    const merged = psnr(result.image, truth, { margin: 8 });
    expect(result.kept).toHaveLength(8);
    expect(merged - single).toBeGreaterThan(4);
  });

  // Why this test matters: selection is the motion-blur half; a burst with
  // one sharp frame among blurred ones must take the sharp one as
  // reference.
  it('takes the unblurred frame as reference', () => {
    const { frames } = burst(5, 0, 2);
    const blurred = frames.map((f, k) =>
      k === 3 ? f : { ...f, image: gaussianBlur(f.image, 1.5) }
    );
    const result = mergeBurst(blurred, { keepFraction: 0.2 });
    expect(result.reference).toBe(3);
    expect(result.kept).toEqual([3]);
  });

  // Why this test matters: 'pose-only' must use the pose seeds unrefined,
  // 'pose-seeded' must refine them, and both must report it per frame.
  it('reports per frame how it was placed for each registration mode', () => {
    const { frames, truths } = burst(4, 0, 4);
    const poseOnly = mergeBurst(frames, {
      keepFraction: 1,
      registration: 'pose-only',
    });
    const seeded = mergeBurst(frames, {
      keepFraction: 1,
      registration: 'pose-seeded',
    });
    const ref = seeded.reference;
    expect(seeded.frames.find((f) => f.index === ref)?.method).toBe(
      'reference'
    );
    for (const f of seeded.frames.filter((g) => g.index !== ref)) {
      expect(f.method).toBe('image');
      const rt = truths[ref]!;
      const t = truths[f.index]!;
      // truth relative to the reference: inverse(ref) after frame
      const c = Math.cos(-rt.rotationRad);
      const s = Math.sin(-rt.rotationRad);
      const ex = c * (t.dx - rt.dx) - s * (t.dy - rt.dy);
      const ey = s * (t.dx - rt.dx) + c * (t.dy - rt.dy);
      expect(Math.abs(f.transform.dx - ex)).toBeLessThan(0.1);
      expect(Math.abs(f.transform.dy - ey)).toBeLessThan(0.1);
    }
    expect(
      poseOnly.frames
        .filter((f) => f.index !== poseOnly.reference)
        .every((f) => f.method === 'seed')
    ).toBe(true);
  });

  // Why this test matters: a frame without a pose must still be merged,
  // registered from the image alone.
  it('registers frames without a seed from the image', () => {
    const { frames } = burst(3, 0, 5);
    const noSeeds = frames.map((f) => ({ image: f.image }));
    const result = mergeBurst(noSeeds, {
      keepFraction: 1,
      registration: 'pose-only',
    });
    expect(result.frames.filter((f) => f.method === 'image')).toHaveLength(2);
  });

  // Why this test matters: the lab page states the time per stage; the
  // timings must be measured with the injected clock and add up.
  it('measures each stage with the injected clock', () => {
    const { frames } = burst(3, 0, 6);
    let t = 0;
    const result = mergeBurst(frames, { now: () => (t += 1) });
    const { select, register, merge, sharpen, total } = result.timingsMs;
    expect([select, register, merge, sharpen].every((v) => v > 0)).toBe(true);
    expect(total).toBeGreaterThanOrEqual(select + register + merge + sharpen);
  });

  // Why this test matters: the output size and channel count are what the
  // page draws; a 2x merge of RGB frames must be RGB at twice the size.
  it('keeps the channels and scales the size', () => {
    const rgb = [0, 1, 2].map((k) => {
      const img = createFloatImage(32, 32, 3);
      const luma = renderTexture(32, 32, {
        dx: k * 0.5,
        dy: 0,
        rotationRad: 0,
      });
      for (let p = 0; p < 32 * 32; p++) {
        img.data[p * 3] = luma.data[p]!;
        img.data[p * 3 + 1] = luma.data[p]! * 0.5;
        img.data[p * 3 + 2] = 20;
      }
      return { image: img };
    });
    const result = mergeBurst(rgb, { scale: 2, keepFraction: 1 });
    expect(result.image.width).toBe(64);
    expect(result.image.channels).toBe(3);
  });

  // Why this test matters: frames from a capture loop can differ in size
  // after a resize; merging them would misplace every pixel.
  it('rejects an empty burst, mixed sizes and bad options', () => {
    expect(() => mergeBurst([])).toThrow(RangeError);
    const a = { image: createFloatImage(8, 8) };
    const b = { image: createFloatImage(8, 9) };
    expect(() => mergeBurst([a, b])).toThrow(RangeError);
    expect(() => mergeBurst([a], { keepFraction: 0 })).toThrow(RangeError);
    expect(() => mergeBurst([a], { scale: 1.5 })).toThrow(RangeError);
    expect(mergeBurst([{ image: renderTexture(16, 16, ID) }]).kept).toEqual([
      0,
    ]);
  });
});

describe('mergeBurst with a frame it cannot place', () => {
  // Why this test matters: a frame that neither the image nor a pose can
  // place (a pan mid-burst, a garbage readback) is not a view of the
  // reference scene. Merged at the identity it would lay a ghost over the
  // result, so it must be left out, and reported as unplaced.
  it('leaves an unplaced frame out of the merge', () => {
    const { frames, truths } = burst(4, 4, 21);
    const unseeded = frames.map((f) => ({ image: f.image }));
    const smooth = createFloatImage(96, 96, 1);
    for (let i = 0; i < smooth.data.length; i++) {
      smooth.data[i] = 60 + 0.8 * (i % 96);
    }
    const good = mergeBurst(unseeded, { keepFraction: 1 });
    const withBad = mergeBurst([...unseeded, { image: smooth }], {
      keepFraction: 1,
    });
    expect(withBad.frames.find((f) => f.index === 4)?.method).toBe('none');
    const truth = renderTexture(96, 96, truths[good.reference]!);
    expect(withBad.reference).toBe(good.reference);
    expect(psnr(withBad.image, truth, { margin: 8 })).toBeGreaterThan(
      psnr(good.image, truth, { margin: 8 }) - 0.1
    );
  });
});

describe('mergeBurst window size', () => {
  // Why this test matters: the option is checked with the others before any
  // work, so a bad window fails fast with the merge's own message.
  it('refuses a window size that is not finite or below 8', () => {
    const { frames } = burst(2, 0, 3);
    for (const windowSize of [Number.NaN, Infinity, 0, -16, 4]) {
      expect(() => mergeBurst(frames, { windowSize })).toThrow(
        /mergeBurst: windowSize/
      );
    }
  });
});
