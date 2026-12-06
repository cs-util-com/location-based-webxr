import { describe, expect, it } from 'vitest';

import { sharpnessScore } from '../image-quality.js';
import {
  createFloatImage,
  resizeBicubic,
  type FloatImage,
} from './burst-image.js';
import { psnr } from './burst-metrics.js';
import {
  makeScene,
  renderFrame,
  runBurstExperiment,
} from './burst-synthetic.js';
import { mulberry32 } from '../../utils/mulberry32.js';
import { renderTexture } from './burst-test-texture.js';

const ID = { dx: 0, dy: 0, rotationRad: 0 };

function boxDown2(img: FloatImage): FloatImage {
  const out = createFloatImage(img.width / 2, img.height / 2, 1);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const i = 2 * y * img.width + 2 * x;
      out.data[y * out.width + x] =
        (img.data[i]! +
          img.data[i + 1]! +
          img.data[i + img.width]! +
          img.data[i + img.width + 1]!) /
        4;
    }
  }
  return out;
}

describe('the synthetic burst scene', () => {
  const scene = makeScene({
    width: 48,
    height: 48,
    opticalSigma: 0.4,
    seed: 1,
  });

  // Why this test matters: the 2x truth must be the same camera at twice the
  // resolution; box-averaging it must give the 1x frame exactly, or the
  // super-resolution numbers compare against a different picture.
  it('renders a 2x truth that box-averages to the 1x frame', () => {
    const lr = renderFrame(scene, {
      toScene: ID,
      subsamples: 4,
      quantize: false,
    });
    const hr = renderFrame(scene, {
      toScene: ID,
      scale: 2,
      subsamples: 2,
      quantize: false,
    });
    expect(hr.width).toBe(96);
    const down = boxDown2(hr);
    for (let i = 0; i < lr.data.length; i++) {
      expect(down.data[i]).toBeCloseTo(lr.data[i]!, 3);
    }
  });

  // Why this test matters: the transform convention of the generator must
  // match the merge's (pixel p shows the scene at T(p)), or every
  // registration error is measured against a wrong truth.
  it('shows the scene at T(p): a 3 px shift moves the picture by 3 columns', () => {
    const a = renderFrame(scene, { toScene: ID, quantize: false });
    const b = renderFrame(scene, {
      toScene: { dx: 3, dy: 0, rotationRad: 0 },
      quantize: false,
    });
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 45; x++) {
        expect(b.data[y * 48 + x]).toBeCloseTo(a.data[y * 48 + x + 3]!, 3);
      }
    }
  });

  // Why this test matters: noise and 8-bit quantisation are what averaging
  // removes; their size must be what the sweep says it is.
  it('adds Gaussian noise of the given sigma and quantises to 8 bits', () => {
    const clean = renderFrame(scene, { toScene: ID, quantize: false });
    const noisy = renderFrame(scene, {
      toScene: ID,
      noiseSigma: 6,
      rng: mulberry32(4),
    });
    let s = 0;
    for (let i = 0; i < clean.data.length; i++) {
      const v = noisy.data[i]!;
      expect(Number.isInteger(v) && v >= 0 && v <= 255).toBe(true);
      s += (v - clean.data[i]!) ** 2;
    }
    expect(Math.sqrt(s / clean.data.length)).toBeGreaterThan(5.4);
    expect(Math.sqrt(s / clean.data.length)).toBeLessThan(6.6);
  });

  // Why this test matters: motion blur is what frame selection must detect.
  it('makes a frame less sharp with motion blur', () => {
    const sharp = renderFrame(scene, { toScene: ID });
    const blurred = renderFrame(scene, {
      toScene: ID,
      blurLength: 3,
      blurAngle: 0.4,
    });
    expect(sharpnessScore(blurred.data, 48, 48)).toBeLessThan(
      0.6 * sharpnessScore(sharp.data, 48, 48)
    );
  });

  // Why this test matters: the super-resolution question is empty unless
  // the scene holds detail a 1x frame cannot show. With a sharp lens the
  // bicubic upscale of the 1x truth must miss the 2x truth clearly; lens
  // blur must take that detail away (the sweep's optical axis).
  it('holds detail above the 1x Nyquist limit unless the lens blurs it', () => {
    const upscaleError = (opticalSigma: number) => {
      const s = makeScene({ width: 48, height: 48, opticalSigma, seed: 1 });
      const lr = renderFrame(s, { toScene: ID, quantize: false });
      const hr = renderFrame(s, { toScene: ID, scale: 2, quantize: false });
      return psnr(resizeBicubic(lr, 2), hr, { margin: 8 });
    };
    expect(upscaleError(0)).toBeLessThan(33);
    expect(upscaleError(0.6)).toBeGreaterThan(upscaleError(0) + 10);
  });
});

describe('runBurstExperiment', () => {
  // Why this test matters: the sweep compares runs across parameters; a
  // run must be repeatable from its seed and report every measure.
  it('is repeatable from its seed and reports every measure', () => {
    const config = { width: 48, height: 48, frames: 4, seed: 7 };
    const a = runBurstExperiment(config);
    const b = runBurstExperiment(config);
    expect(a.merged1x.psnr).toBe(b.merged1x.psnr);
    for (const key of [
      'first',
      'single',
      'merged1x',
      'bicubic2x',
      'drizzle2x',
    ] as const) {
      expect(Number.isFinite(a[key].psnr)).toBe(true);
      expect(a[key].ssim).toBeGreaterThan(0);
      expect(a[key].ssim).toBeLessThanOrEqual(1);
    }
    expect(a.registrationErrorPx).toBeGreaterThanOrEqual(0);
    expect(a.kept).toBe(2);
  });
});

describe('the fixtures stay deterministic', () => {
  // Why this test matters: the sweep's means rest on every frame being
  // repeatable from its seed. Noise without a seeded rng must be an error,
  // not a silent fall back to Math.random.
  it('refuses noise without an rng', () => {
    const scene = makeScene({ width: 16, height: 16, seed: 2 });
    expect(() => renderFrame(scene, { toScene: ID, noiseSigma: 2 })).toThrow(
      RangeError
    );
    expect(() => renderTexture(16, 16, ID, { noiseSigma: 2 })).toThrow(
      RangeError
    );
    expect(renderFrame(scene, { toScene: ID }).width).toBe(16);
  });
});

describe('runBurstExperiment roll error', () => {
  // Why this test matters: the seed's roll is never refined, and roll moves
  // a pixel in proportion to its distance from the centre. The roll error
  // must be a knob of its own, and the placement must be measured where
  // roll shows (the corners), or a roll-limited merge looks perfectly
  // placed.
  it('measures seed roll error at the corners, apart from the shift error', () => {
    const run = (seedRollErrorRad: number) =>
      runBurstExperiment({
        width: 64,
        height: 64,
        frames: 4,
        keepFraction: 1,
        registration: 'pose-only',
        poseErrorPx: 0,
        seedRollErrorRad,
      });
    const clean = run(0);
    const rolled = run(0.004);
    expect(clean.cornerErrorPx).toBeLessThan(1e-6);
    expect(rolled.registrationErrorPx).toBeLessThan(0.02);
    expect(rolled.cornerErrorPx).toBeGreaterThan(0.08);
  });

  // Why this test matters: 0 is a real roll error ("the seed's roll is
  // exact"), not "unset". If it fell back to the coupled default, every
  // zero-roll row of the sweep would carry 1 mrad of roll. Without roll
  // error the corners are placed as well as the centre.
  it('takes a seed roll error of 0 as exact, not as unset', () => {
    const r = runBurstExperiment({
      width: 64,
      height: 64,
      frames: 4,
      keepFraction: 1,
      registration: 'pose-only',
      poseErrorPx: 1,
      seedRollErrorRad: 0,
    });
    expect(r.cornerErrorPx).toBeCloseTo(r.registrationErrorPx, 6);
  });
});
