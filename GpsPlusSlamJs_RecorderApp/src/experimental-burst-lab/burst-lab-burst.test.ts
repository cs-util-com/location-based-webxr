import { describe, expect, it, vi } from 'vitest';
import type { Pose } from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import {
  floatImageToRgba,
  rgbaToFloatImage,
  type FloatImage,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import type * as BurstImage from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import { denoiseSharpenSingle } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-denoise';
import {
  applyHomography,
  invertHomography,
  transformFromHomography,
  type Homography,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-homography';
import {
  burstTimingStats,
  createBurstCollector,
  formatFrameDiffLine,
  formatEdgeLine,
  formatPlacementLine,
  formatShiftSpreadLine,
  frameDifferenceStats,
  frameOfGrab,
  isDuplicateFrame,
  LAB_DENOISE_BYTES_PER_PIXEL,
  LAB_MERGE_BUDGET_BYTES,
  LAB_NOMINAL_WHOLE_FRAME,
  labPeakBytes,
  runLabMerge,
  subpixelShiftSpread,
  withinLabBudget,
  type LabCropSize,
  type LabFrame,
  type LabGrab,
} from './burst-lab-burst';

/** The mode of every float conversion, in call order (a pass-through spy). */
const floatConversions = vi.hoisted(() => [] as string[]);
vi.mock(
  'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image',
  async (importOriginal) => {
    const actual = await importOriginal<typeof BurstImage>();
    return {
      ...actual,
      rgbaToFloatImage: (
        ...args: Parameters<typeof actual.rgbaToFloatImage>
      ) => {
        floatConversions.push(args[1]);
        return actual.rgbaToFloatImage(...args);
      },
    };
  }
);

const STILL: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const INTRINSICS = { fx: 600, fy: 600, cx: 3, cy: 2 };

/** A w x h RGBA grab whose pixel (x, y) has red x, green y, blue 7. */
function rampGrab(w: number, h: number): LabGrab {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      data.set([x, y, 7, 255], (y * w + x) * 4);
    }
  }
  return {
    rgba: { data, width: w, height: h },
    pose: STILL,
    intrinsics: INTRINSICS,
    timeMs: 0,
    readbackMs: 1,
  };
}

/** The float RGB image of a frame, as the merges read it. */
const floatOf = (frame: LabFrame): FloatImage =>
  rgbaToFloatImage(frame.rgba, 'rgb');

/** Seeded uniform numbers in [0, 1). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function gaussian(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** A textured 64 x 64 scene (no randomness), RGB 0-255. */
function sceneValue(x: number, y: number, ch: number): number {
  return (
    128 +
    50 * Math.sin(0.9 * x + ch) * Math.cos(0.7 * y) +
    30 * Math.sin(0.31 * x - 0.23 * y + 2 * ch)
  );
}

/** One still frame of the scene with Gaussian noise of sigma 8, as a crop. */
function noisyFrame(rng: () => number, index: number): LabFrame {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let ch = 0; ch < 3; ch++) {
        data[(y * size + x) * 4 + ch] =
          sceneValue(x, y, ch) + 8 * gaussian(rng);
      }
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  return frameOfGrab(
    {
      rgba: { data, width: size, height: size },
      pose: STILL,
      intrinsics: { fx: 500, fy: 500, cx: 32, cy: 32 },
      timeMs: 33 * index,
      readbackMs: 4,
    },
    size
  );
}

/** A noiseless 64 x 64 crop of the scene, moved left by `shiftX` whole pixels. */
function sceneFrame(shiftX: number): LabFrame {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let ch = 0; ch < 3; ch++) {
        data[(y * size + x) * 4 + ch] = sceneValue(x + shiftX, y, ch);
      }
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  return frameOfGrab(
    {
      rgba: { data, width: size, height: size },
      pose: STILL,
      intrinsics: { fx: 500, fy: 500, cx: 32, cy: 32 },
      timeMs: 0,
      readbackMs: 1,
    },
    size
  );
}

/** Share of a pixel inside [lo, hi] with edges blurred over about 2 px. */
function coverage(t: number, lo: number, hi: number): number {
  const ramp = (v: number) => Math.min(1, Math.max(0, v / 2 + 0.5));
  return ramp(t - lo) * ramp(hi - t);
}

/**
 * A 64 x 64 crop of a bright square on a flat grey ground with soft edges
 * and Gaussian noise of `sigma`: flat areas for the noise measure, straight
 * edges for the edge width.
 */
function squareFrame(
  rng: () => number,
  index: number,
  sigma: number
): LabFrame {
  const size = 64;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v =
        70 + 110 * coverage(x + 0.5, 18, 46) * coverage(y + 0.5, 18, 46);
      for (let ch = 0; ch < 3; ch++) {
        data[(y * size + x) * 4 + ch] = v + sigma * gaussian(rng);
      }
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  return frameOfGrab(
    {
      rgba: { data, width: size, height: size },
      pose: STILL,
      intrinsics: { fx: 500, fy: 500, cx: 32, cy: 32 },
      timeMs: 33 * index,
      readbackMs: 4,
    },
    size
  );
}

function rmsAgainstScene(rgba: {
  data: ArrayLike<number>;
  width: number;
}): number {
  let s = 0;
  let n = 0;
  const w = rgba.width;
  for (let y = 4; y < w - 4; y++) {
    for (let x = 4; x < w - 4; x++) {
      for (let ch = 0; ch < 3; ch++) {
        s +=
          (rgba.data[(y * w + x) * 4 + ch]! -
            Math.min(255, Math.max(0, sceneValue(x, y, ch)))) **
          2;
        n += 1;
      }
    }
  }
  return Math.sqrt(s / n);
}

describe('frameOfGrab', () => {
  // Why this test matters: a square crop must be the centre of the camera
  // image and its intrinsics must move with it, or the pose seed points at
  // the wrong pixels. The frame stays 8-bit RGBA, a third of a float frame.
  it('takes the centre square as RGBA and shifts the principal point', () => {
    const frame = frameOfGrab(rampGrab(6, 4), 2);
    expect([frame.rgba.width, frame.rgba.height]).toEqual([2, 2]);
    expect(frame.rgba.data).toBeInstanceOf(Uint8ClampedArray);
    expect(frame.rgba.data).toHaveLength(2 * 2 * 4);
    // Columns 2-3, rows 1-2 of the ramp.
    expect(Array.from(frame.rgba.data.slice(0, 4))).toEqual([2, 1, 7, 255]);
    expect(Array.from(frame.rgba.data.slice(12, 16))).toEqual([3, 2, 7, 255]);
    expect(frame.intrinsics).toEqual({ fx: 600, fy: 600, cx: 1, cy: 1 });
    expect([frame.timeMs, frame.readbackMs]).toEqual([0, 1]);
  });

  // Why this test matters: a crop size larger than the camera image (a
  // setting chosen before the session told us the size) must not throw in
  // the middle of a burst.
  it('clamps the crop to the shorter image edge', () => {
    const frame = frameOfGrab(rampGrab(6, 4), 512);
    expect([frame.rgba.width, frame.rgba.height]).toEqual([4, 4]);
    expect(frame.intrinsics.cx).toBe(2);
  });

  // Why this test matters: the multi-frame merge works on the whole camera
  // image, which is not square. A whole frame keeps every pixel of the
  // grab, top-left, and the intrinsics of the uncropped image; a centre
  // crop or a moved principal point here would mislabel every export.
  it('keeps the whole non-square image and its uncropped intrinsics', () => {
    const grab = rampGrab(6, 4);
    const frame = frameOfGrab(grab, 'whole');
    expect([frame.rgba.width, frame.rgba.height]).toEqual([6, 4]);
    expect(Array.from(frame.rgba.data)).toEqual(Array.from(grab.rgba.data));
    expect(frame.intrinsics).toEqual(INTRINSICS);
    expect(frame.pose).toBe(grab.pose);
    expect([frame.timeMs, frame.readbackMs]).toEqual([0, 1]);
  });
});

describe('isDuplicateFrame', () => {
  const solidFrame = (value: number, timeMs: number): LabFrame => {
    const size = 8;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data.set([value, value, value, 255], i * 4);
    }
    return frameOfGrab(
      {
        rgba: { data, width: size, height: size },
        pose: STILL,
        intrinsics: INTRINSICS,
        timeMs,
        readbackMs: 1,
      },
      size
    );
  };

  // Why this test matters: WebXR exposes no camera image timestamp, so a
  // repeated camera image is caught only by comparing the crop's luma
  // against the last kept frame.
  it('treats a near-exact luma match as a duplicate', () => {
    const a = solidFrame(100, 0);
    const copy = solidFrame(100, 16);
    const distinct = solidFrame(105, 33);
    expect(isDuplicateFrame(a, copy)).toBe(true);
    expect(isDuplicateFrame(a, distinct)).toBe(false);
  });

  // Why this test matters: the 0.5 luma threshold is the whole duplicate
  // rule. A real camera frame differs from the last by sensor noise of
  // about 1 luma level or more, so a mean difference of 1 must count as a
  // new image, and 0.5 (half the pixels one level apart) as a repeat.
  it('puts the duplicate threshold between a 0.5 and a 1 luma difference', () => {
    const a = solidFrame(100, 0);
    expect(isDuplicateFrame(a, solidFrame(101, 33))).toBe(false);
    const halfOff = solidFrame(100, 33);
    const data = Uint8ClampedArray.from(halfOff.rgba.data);
    for (let p = 0; p < data.length / 4; p += 2) {
      data.fill(101, p * 4, p * 4 + 3);
    }
    const halfStep: LabFrame = {
      ...halfOff,
      rgba: { ...halfOff.rgba, data },
    };
    expect(isDuplicateFrame(a, halfStep)).toBe(true);
  });
});

describe('createBurstCollector', () => {
  const frameAt = (timeMs: number, luma: number): LabFrame => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) data.set([luma, luma, luma, 255], i * 4);
    return frameOfGrab(
      {
        rgba: { data, width: 4, height: 4 },
        pose: STILL,
        intrinsics: INTRINSICS,
        timeMs,
        readbackMs: 1,
      },
      2
    );
  };

  // Why this test matters: the session ends when the burst is full; the
  // collector must say so exactly once and keep no frame beyond the count.
  it('reports full at the count and ignores later frames', () => {
    const collector = createBurstCollector(2);
    expect(collector.add(frameAt(0, 10))).toBe(false);
    expect(collector.add(frameAt(33, 40))).toBe(true);
    expect(collector.add(frameAt(66, 80))).toBe(false);
    expect(collector.frames).toHaveLength(2);
    expect(collector.skippedDuplicates).toBe(0);
  });

  // Why this test matters: XR runs faster than the camera stream on many
  // phones, so consecutive grabs can return the same camera image. Skipping
  // and counting duplicates prevents a burst from filling with copies.
  it('skips duplicate frames and counts them without filling the burst', () => {
    const collector = createBurstCollector(3);
    expect(collector.add(frameAt(0, 10))).toBe(false);
    expect(collector.add(frameAt(16, 10))).toBe(false);
    expect(collector.add(frameAt(33, 10))).toBe(false);
    expect(collector.add(frameAt(50, 50))).toBe(false);
    expect(collector.add(frameAt(66, 50))).toBe(false);
    expect(collector.add(frameAt(83, 90))).toBe(true);
    expect(collector.frames).toHaveLength(3);
    expect(collector.frames.map((f) => f.timeMs)).toEqual([0, 50, 83]);
    expect(collector.skippedDuplicates).toBe(3);
  });

  // Why this test matters: frame spacing spreads a burst over natural hand
  // motion for sub-pixel diversity; frames arriving before the interval must
  // be skipped without inflating the duplicate count, and readyFor lets the
  // session avoid GPU readbacks during the wait.
  it('enforces minimum spacing between kept frames', () => {
    const collector = createBurstCollector(3, { spacingMs: 100 });
    expect(collector.readyFor(0)).toBe(true);
    expect(collector.add(frameAt(0, 10))).toBe(false);
    expect(collector.readyFor(50)).toBe(false);
    expect(collector.add(frameAt(50, 40))).toBe(false);
    expect(collector.skippedDuplicates).toBe(0);
    expect(collector.readyFor(100)).toBe(true);
    // Duplicate right at 100 ms: skipped as duplicate, spacing stays satisfied.
    expect(collector.add(frameAt(100, 10))).toBe(false);
    expect(collector.skippedDuplicates).toBe(1);
    expect(collector.readyFor(116)).toBe(true);
    expect(collector.add(frameAt(116, 40))).toBe(false);
    expect(collector.readyFor(200)).toBe(false);
    expect(collector.readyFor(216)).toBe(true);
    expect(collector.add(frameAt(216, 80))).toBe(true);
    expect(collector.frames.map((f) => f.timeMs)).toEqual([0, 116, 216]);
    expect(collector.skippedDuplicates).toBe(1);
  });

  // Why this test matters: a burst of one frame has nothing to merge, and a
  // negative or NaN spacing would make readyFor() always true or always
  // false; both must fail at the start, not as a stuck capture.
  it('rejects a count below two or a negative spacing', () => {
    expect(() => createBurstCollector(1)).toThrow(RangeError);
    expect(() => createBurstCollector(2, { spacingMs: -1 })).toThrow(
      RangeError
    );
    expect(() => createBurstCollector(2, { spacingMs: Number.NaN })).toThrow(
      RangeError
    );
  });
});

describe('burst diagnostics', () => {
  // Why this test matters: the timing summary tells a tester whether the
  // burst actually spanned the requested spacing or finished in a few ms,
  // and how many camera images were duplicates.
  it('computes burst span, mean gap, max gap and skipped duplicates', () => {
    const rng = lcg(3);
    const times = [100, 200, 350, 450];
    const frames = times.map((timeMs, i) => ({
      ...noisyFrame(rng, i),
      timeMs,
    }));
    const stats = burstTimingStats(frames, 5);
    expect(stats).toEqual({
      spanMs: 350,
      meanGapMs: 350 / 3,
      maxGapMs: 150,
      skippedDuplicates: 5,
    });
  });

  // Why this test matters: fractional pixel shifts wrap at integer
  // boundaries (-0.01 and +0.01 are 0.02 px apart, not 0.98 px). Measuring
  // circular spread prevents tiny jitter from looking like full diversity.
  it('measures sub-pixel shift spread modulo 1 without wrap-around inflation', () => {
    expect(
      subpixelShiftSpread([
        { dx: 0, dy: 0, rotationRad: 0 },
        { dx: 0, dy: 0, rotationRad: 0 },
      ])
    ).toEqual({ spreadX: 0, spreadY: 0 });

    const jitter = subpixelShiftSpread([
      { dx: 0, dy: 0, rotationRad: 0 },
      { dx: -0.01, dy: 0.01, rotationRad: 0 },
      { dx: 0.01, dy: -0.01, rotationRad: 0 },
    ]);
    expect(jitter.spreadX).toBeCloseTo(0.02, 5);
    expect(jitter.spreadY).toBeCloseTo(0.02, 5);

    const diverse = subpixelShiftSpread([
      { dx: 0, dy: 0, rotationRad: 0 },
      { dx: 0.25, dy: 0.5, rotationRad: 0 },
      { dx: 0.5, dy: 0, rotationRad: 0 },
      { dx: 0.75, dy: 0.5, rotationRad: 0 },
    ]);
    expect(diverse.spreadX).toBeCloseTo(0.75, 5);
    expect(diverse.spreadY).toBeCloseTo(0.5, 5);
  });

  // Why this test matters: a tester on a phone needs to tell identical
  // camera copies (zero luma difference, zero shift spread) from genuinely
  // distinct frames.
  it('reports zero luma difference and zero shift spread for identical copies', () => {
    const f0 = noisyFrame(lcg(11), 0);
    const copies = Array.from({ length: 4 }, (_, i) => ({
      ...f0,
      timeMs: i * 100,
    }));
    const result = runLabMerge(copies, { scale: 2, skippedDuplicates: 2 });
    expect(result.diagnostics.frameDiff.perFrame).toHaveLength(3);
    expect(result.diagnostics.frameDiff.min).toBeCloseTo(0, 6);
    expect(result.diagnostics.frameDiff.max).toBeCloseTo(0, 6);
    expect(result.diagnostics.shiftSpread.spreadX).toBeCloseTo(0, 4);
    expect(result.diagnostics.shiftSpread.spreadY).toBeCloseTo(0, 4);
    const text = result.lines.join('\n');
    expect(text).toContain('2 duplicates skipped');
    expect(text).toContain('frame diff to ref (luma MAD): min 0.00, max 0.00');
    expect(text).toContain('sub-pixel shift spread: x 0.00 px, y 0.00 px');
    expect(text).toMatch(
      /noise: single [\d.]+ grey levels, merge [\d.]+ \(reduction [\d.]+x\)/
    );
    expect(text).not.toContain('sharpness');
  });

  // Why this test matters: frameDifferenceStats must measure luma MAD after
  // placement and exposure gain (matching drizzle) and ignore unplaced
  // frames so auto-exposure drift or failed registration does not distort it.
  it('applies exposure gain and ignores unplaced frames in luma MAD', () => {
    const base = floatOf(noisyFrame(lcg(17), 0));
    const halfBright: FloatImage = {
      ...base,
      data: base.data.map((v) => v * 0.5),
    };
    const gainMatched = frameDifferenceStats([base, halfBright], 0, [
      {
        index: 0,
        method: 'reference',
        transform: { dx: 0, dy: 0, rotationRad: 0 },
        gain: 1,
      },
      {
        index: 1,
        method: 'image',
        transform: { dx: 0, dy: 0, rotationRad: 0 },
        gain: 2,
      },
    ]);
    expect(gainMatched.min).toBeCloseTo(0, 5);
    expect(gainMatched.max).toBeCloseTo(0, 5);

    const diff = frameDifferenceStats([base, base], 0, [
      {
        index: 0,
        method: 'reference',
        transform: { dx: 0, dy: 0, rotationRad: 0 },
        gain: 1,
      },
      {
        index: 1,
        method: 'none',
        transform: { dx: 5, dy: 5, rotationRad: 0 },
        gain: 1,
      },
    ]);
    expect(diff).toEqual({ min: 0, max: 0, perFrame: [] });
  });

  // Why this test matters: the difference is measured after placement. A
  // frame that shows the scene one whole pixel to the left is a copy once
  // placed with its registered shift, and far from one with the shift's
  // sign flipped; a measure that ignored the transform would see neither.
  it('measures the luma difference after applying the placement shift', () => {
    const ref = floatOf(sceneFrame(0));
    const shifted = floatOf(sceneFrame(1));
    const placed = (dx: number) =>
      frameDifferenceStats([ref, shifted], 0, [
        {
          index: 0,
          method: 'reference',
          transform: { dx: 0, dy: 0, rotationRad: 0 },
          gain: 1,
        },
        {
          index: 1,
          method: 'image',
          transform: { dx, dy: 0, rotationRad: 0 },
          gain: 1,
        },
      ]);
    expect(placed(1).max).toBeLessThan(1e-3);
    expect(placed(-1).min).toBeGreaterThan(5);
  });

  // Why this test matters: the robust merge aligns each frame by a
  // homography, so its frame difference must be measured through that
  // homography. Its rigid read-back drops scale and perspective and would
  // report a well-placed frame as misplaced.
  it('measures a robust frame through its homography', () => {
    const size = 64;
    const smooth = (x: number, y: number, ch: number) =>
      128 +
      60 * Math.sin(0.2 * x + 0.1 * y + ch) +
      40 * Math.cos(0.15 * y - 0.07 * x);
    // Reference to frame: 3 % larger about the centre, with a little perspective.
    const c = size / 2;
    const refToFrame: Homography = [
      1.03,
      0,
      c - 1.03 * c,
      0,
      1.03,
      c - 1.03 * c,
      2e-4,
      0,
      1 - 2e-4 * c,
    ];
    const frameToRef = invertHomography(refToFrame)!;
    const render = (warp: boolean): FloatImage => {
      const data = new Float32Array(size * size * 3);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const [u, v] = warp
            ? applyHomography(frameToRef, x + 0.5, y + 0.5)
            : [x + 0.5, y + 0.5];
          for (let ch = 0; ch < 3; ch++) {
            data[(y * size + x) * 3 + ch] = smooth(u - 0.5, v - 0.5, ch);
          }
        }
      }
      return { width: size, height: size, channels: 3, data };
    };
    const rigid = transformFromHomography(refToFrame, size, size)!;
    const placements = (withHomography: boolean) => [
      {
        index: 0,
        method: 'reference' as const,
        transform: { dx: 0, dy: 0, rotationRad: 0 },
        gain: 1,
      },
      {
        index: 1,
        method: 'image' as const,
        transform: rigid,
        gain: 1,
        ...(withHomography ? { refToFrame } : {}),
      },
    ];
    const frames = [render(false), render(true)];
    expect(frameDifferenceStats(frames, 0, placements(true)).max).toBeLessThan(
      1
    );
    expect(
      frameDifferenceStats(frames, 0, placements(false)).max
    ).toBeGreaterThan(3);
  });

  // Why this test matters: when no non-reference frame was placed, printing
  // "min 0.00, max 0.00" or "x 0.00 px, y 0.00 px" is indistinguishable from
  // identical camera copies; the summary must state that no other frame was placed.
  it('distinguishes no placed frames from zero-difference copies in summary lines', () => {
    expect(formatFrameDiffLine({ perFrame: [], min: 0, max: 0 })).toBe(
      'frame diff to ref (luma MAD): no placed frame'
    );
    expect(formatShiftSpreadLine({ spreadX: 0, spreadY: 0 }, 1)).toBe(
      'sub-pixel shift spread: n/a (fewer than 2 placed frames)'
    );
    expect(formatFrameDiffLine({ perFrame: [0], min: 0, max: 0 })).toBe(
      'frame diff to ref (luma MAD): min 0.00, max 0.00'
    );
    expect(formatShiftSpreadLine({ spreadX: 0, spreadY: 0 }, 2)).toBe(
      'sub-pixel shift spread: x 0.00 px, y 0.00 px'
    );
  });

  // Why this test matters: the robust merge fits a brightness offset as
  // well as a gain (the frame is about reference / gain + offset). A
  // difference measure that ignored the offset would read an exposure
  // change as a misplaced frame.
  it('undoes the fitted brightness offset as well as the gain', () => {
    const base = floatOf(noisyFrame(lcg(19), 0));
    const shiftedExposure: FloatImage = {
      ...base,
      data: base.data.map((v) => v / 2 + 10),
    };
    const still = { dx: 0, dy: 0, rotationRad: 0 };
    const stats = frameDifferenceStats([base, shiftedExposure], 0, [
      { index: 0, method: 'reference', transform: still, gain: 1, offset: 0 },
      { index: 1, method: 'image', transform: still, gain: 2, offset: 10 },
    ]);
    expect(stats.max).toBeCloseTo(0, 4);
  });

  // Why this test matters: a frame that registration could not place gets
  // weight 0 in drizzle and is not merged; reporting it in "N merged"
  // overstated how many frames contributed.
  it('counts only placed frames in the merged count when a frame is unplaced', () => {
    const line = formatPlacementLine(
      ['reference', 'image', 'seed', 'none'],
      2,
      0
    );
    expect(line).toBe(
      '3 merged (4 selected) at 2x, reference frame 1; placed by image 1, by pose 1, unplaced 1'
    );
  });

  // Why this test matters: the unsharp mask can lift edges past the width
  // and contrast limits, so the merge before it may have no edge in common
  // with the single frame while the sharpened merge has. The line must then
  // say the change is not measured, not print "NaN %", and each change must
  // name the edges it rests on.
  it('prints n/a, not NaN, for a change before the mask that has no edge', () => {
    const quality = {
      noiseSingle: 4,
      noiseMerged: 2,
      noiseReduction: 2,
      edgeWidthSingle: 2.5,
      edgeWidthMerged: 2.2,
      edgeWidthChange: -0.12,
      edgePairs: 40,
      edgesLost: 1,
      edgeWidthChangeUnsharpened: Number.NaN,
      edgePairsUnsharpened: 0,
    };
    expect(formatEdgeLine(quality, true)).toBe(
      '10-90 % edge width: single 2.50 px, merge 2.20 px (-12.0 %, 40 edges, 1 lost in the merge); before the unsharp mask n/a (0 edges)'
    );
    expect(
      formatEdgeLine(
        {
          ...quality,
          edgeWidthChangeUnsharpened: 0.02,
          edgePairsUnsharpened: 38,
        },
        true
      )
    ).toMatch(/; before the unsharp mask \+2\.0 % \(38 edges\)$/);
  });
});

describe('runLabMerge', () => {
  // Why this test matters: the lab page exists to show the merge beating
  // one frame on the phone. On a still, noisy synthetic burst the merged
  // picture must be closer to the clean scene than the sharpest single one.
  it('merges a noisy still burst closer to the scene than one frame', () => {
    const rng = lcg(5);
    const frames = Array.from({ length: 8 }, (_, i) => noisyFrame(rng, i));
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    expect(result.merged.width).toBe(64);
    expect(rmsAgainstScene(result.merged)).toBeLessThan(
      0.75 * rmsAgainstScene(result.single)
    );
  });

  // Why this test matters: the page states what the merge cost on the
  // phone; the summary must carry the burst, readback and stage timings.
  it('summarises the burst and the time each stage took', () => {
    const rng = lcg(9);
    const frames = Array.from({ length: 4 }, (_, i) => noisyFrame(rng, i));
    let clock = 0;
    const result = runLabMerge(frames, {
      scale: 2,
      now: () => (clock += 10),
    });
    expect([result.single.width, result.merged.width]).toEqual([128, 128]);
    const text = result.lines.join('\n');
    expect(text).toContain('4 frames over 99 ms');
    expect(text).toContain('readback 4.0 ms per frame');
    expect(text).toMatch(/merge \d+ ms on this device/);
    expect(text).toContain('4 merged (4 selected) at 2x');
  });

  // Why this test matters: the timing line is read on a phone; "1
  // duplicates skipped" reads as a slip and hides the count.
  it('writes one skipped duplicate in the singular', () => {
    const rng = lcg(13);
    const frames = Array.from({ length: 2 }, (_, i) => noisyFrame(rng, i));
    const one = runLabMerge(frames, { scale: 1, skippedDuplicates: 1 });
    expect(one.lines[0]).toContain('; 1 duplicate skipped)');
    const two = runLabMerge(frames, { scale: 1, skippedDuplicates: 2 });
    expect(two.lines[0]).toContain('; 2 duplicates skipped)');
  });

  it('needs at least two frames', () => {
    expect(() => runLabMerge([noisyFrame(lcg(1), 0)], { scale: 1 })).toThrow(
      RangeError
    );
  });

  // Why this test matters: measured on three phone bursts, the robust
  // merge failed on the one of a dark scene (ghosting, about 15 % less
  // Tenengrad in the centre) while the denoised single frame passed on
  // all three, so the single frame is the 1x default, filtered with the
  // fixed range sigma of 1.5 grey levels.
  it('denoises the sharpest single frame at 1x by default, range sigma 1.5', () => {
    const rng = lcg(59);
    const frames = Array.from({ length: 4 }, (_, i) =>
      squareFrame(rng, i, 1.2)
    );
    const result = runLabMerge(frames, { scale: 1 });
    expect(result.method).toBe('denoise');
    expect(result.lines.join('\n')).toContain(
      'range sigma 1.5 grey levels, spatial sigma 1 px; then unsharp mask 0.5, sigma 1 px'
    );
  });

  // Why this test matters: the robust merge stays a choice at 1x, and a
  // tester comparing it with the single frame on the phone has to know
  // which one ran and what each stage cost.
  it('runs the robust merge at 1x when picked and times each stage', () => {
    const rng = lcg(29);
    const frames = Array.from({ length: 4 }, (_, i) => squareFrame(rng, i, 8));
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    expect(result.method).toBe('robust');
    expect(Object.keys(result.diagnostics.stagesMs)).toEqual([
      'select',
      'gate',
      'register',
      'flow',
      'merge',
      'sharpen',
      'report',
      'total',
    ]);
    expect(result.lines.join('\n')).toMatch(
      /merge \d+ ms on this device \(robust: select \d+ ms, gate \d+ ms, register \d+ ms, flow \d+ ms, merge \d+ ms, sharpen \d+ ms, report \d+ ms\)/
    );
  });

  // Why this test matters: the drizzle merge is the only one that adds
  // pixels, so 2x runs it whatever the 1x choice is; at 1x it was softer
  // than the best single frame on phone bursts and is no longer offered.
  it('runs the drizzle merge at 2x whatever the 1x choice', () => {
    const rng = lcg(31);
    const frames = Array.from({ length: 4 }, (_, i) => squareFrame(rng, i, 8));
    for (const merge of ['robust', 'denoise'] as const) {
      const at2x = runLabMerge(frames, { scale: 2, merge });
      expect(at2x.method).toBe('drizzle');
      expect(at2x.merged.width).toBe(128);
      expect(Object.keys(at2x.diagnostics.stagesMs)).toEqual([
        'select',
        'register',
        'drizzle',
        'report',
        'total',
      ]);
      expect(at2x.lines.join('\n')).toMatch(
        /merge \d+ ms on this device \(drizzle: select \d+ ms, register \d+ ms, drizzle \d+ ms, report \d+ ms\)/
      );
    }
  });

  // Why this test matters: the single-frame choice is compared with the
  // merge on the same burst. It must take the sharpest frame (the one the
  // Single view shows), cut its noise without widening its edges, say
  // which filter settings ran and what each stage cost, and record no
  // other frame as placed.
  it('denoises and sharpens the sharpest single frame at 1x', () => {
    const rng = lcg(53);
    const frames = Array.from({ length: 4 }, (_, i) =>
      squareFrame(rng, i, 1.2)
    );
    const result = runLabMerge(frames, { scale: 1, merge: 'denoise' });
    expect(result.method).toBe('denoise');
    const q = result.diagnostics.quality;
    expect(q.noiseReduction).toBeGreaterThan(1.3);
    expect(q.edgeWidthChange).toBeLessThan(0);
    expect(result.diagnostics.sharpened).toBe(true);
    expect(
      result.frames.map((f) => f.method).filter((m) => m !== 'unselected')
    ).toEqual(['reference']);
    expect(result.frames[result.reference]!.method).toBe('reference');
    expect(Object.keys(result.diagnostics.stagesMs)).toEqual([
      'select',
      'denoise',
      'sharpen',
      'report',
      'total',
    ]);
    const text = result.lines.join('\n');
    expect(text).toContain(
      `single frame ${result.reference + 1} denoised: bilateral, range sigma `
    );
    expect(text).toMatch(
      /range sigma [\d.]+ grey levels, spatial sigma 1 px; then unsharp mask 0\.5, sigma 1 px/
    );
    expect(text).toMatch(
      /merge \d+ ms on this device \(denoise: select \d+ ms, denoise \d+ ms, sharpen \d+ ms, report \d+ ms\)/
    );
    expect(text).not.toContain('merged (');
    expect(text).not.toContain('frame diff to ref');
  });

  // Why this test matters: a Laplacian variance rises with noise, so it
  // would praise a merge that only added grain. The page states the noise
  // reduction and the 10-90 % edge width change against the single frame;
  // on a still burst of 8 frames with noise of 8 grey levels the noise
  // must drop by about the square root of the kept frames while the edges
  // do not widen, before the unsharp mask as well as after it, and no
  // edge may be lost in the merge.
  it('reports the noise reduction and the edge width change', () => {
    const rng = lcg(37);
    const frames = Array.from({ length: 8 }, (_, i) => squareFrame(rng, i, 8));
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    const q = result.diagnostics.quality;
    // Independent noise of 8 per channel is 8 * |(0.299, 0.587, 0.114)| in luma.
    const lumaSigma = 8 * Math.hypot(0.299, 0.587, 0.114);
    expect(Math.abs(q.noiseSingle / lumaSigma - 1)).toBeLessThan(0.15);
    expect(q.noiseReduction).toBeGreaterThan(1.8);
    expect(q.edgePairs).toBeGreaterThan(0);
    // The merge keeps the width within a few %, and the unsharp mask then
    // narrows it by about 15 %; the change before the mask is what shows
    // a blurring merge.
    expect(result.diagnostics.sharpened).toBe(true);
    expect(Math.abs(q.edgeWidthChangeUnsharpened)).toBeLessThan(0.08);
    expect(q.edgeWidthChange).toBeLessThan(q.edgeWidthChangeUnsharpened);
    expect(q.edgesLost).toBe(0);
    expect(result.diagnostics.gate).toBe('merged');
    const text = result.lines.join('\n');
    expect(text).toMatch(
      /noise: single [\d.]+ grey levels, merge [\d.]+ \(reduction [\d.]+x\)/
    );
    expect(text).toMatch(
      /10-90 % edge width: single [\d.]+ px, merge [\d.]+ px \([+-][\d.]+ %, \d+ edges?, 0 lost in the merge\); before the unsharp mask [+-][\d.]+ % \(\d+ edges?\)/
    );
    expect(text).toContain('unsharp mask applied');
  });

  // Why this test matters: phone frames come out of the camera's image
  // processor already denoised, and their noise reads about 0.8 to 0.9
  // grey levels. A noise gate at one grey level skipped the merge on every
  // such burst, so the lab showed the single frame as the "merge". The
  // lab's robust merge runs with the gate off: a burst whose noise reads
  // below one grey level must merge every frame.
  it('merges a burst whose noise reads below one grey level', () => {
    const rng = lcg(41);
    const frames = Array.from({ length: 4 }, (_, i) =>
      squareFrame(rng, i, 1.2)
    );
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    expect(result.diagnostics.quality.noiseSingle).toBeLessThan(1);
    expect(result.diagnostics.gate).toBe('merged');
    expect(result.frames.filter((f) => f.method !== 'unselected')).toHaveLength(
      4
    );
  });

  // Why this test matters: burst.json records the robust merge's fitted
  // brightness per frame; the drizzle-only registration peak has no
  // meaning there and must read null, not a made-up number.
  it('records the fitted gain and offset per robust frame', () => {
    const rng = lcg(43);
    const frames = Array.from({ length: 4 }, (_, i) => squareFrame(rng, i, 8));
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    const placed = result.frames.filter((f) => f.method !== 'unselected');
    expect(placed).toHaveLength(4);
    for (const f of placed) {
      expect(f.peak).toBeNull();
      expect(Number.isFinite(f.gain)).toBe(true);
      expect(Number.isFinite(f.offset)).toBe(true);
    }
  });

  // Why this test matters: the fit gives the frame's gain against the
  // reference, and burst.json records the factor that brings the frame
  // back (its inverse). A slip in that inversion would record 1.2 for a
  // frame exposed 1.2x and the export would read the exposure backwards.
  it('records the inverse gain of a frame exposed 1.2x', () => {
    const rng = lcg(47);
    const frames = Array.from({ length: 4 }, (_, i) => squareFrame(rng, i, 6));
    const bright = frames[2]!;
    frames[2] = {
      ...bright,
      rgba: { ...bright.rgba, data: bright.rgba.data.map((v) => 1.2 * v) },
    };
    const result = runLabMerge(frames, { scale: 1, merge: 'robust' });
    const gains = result.frames.map((f) => f.gain!);
    const others = gains.filter((_, i) => i !== 2);
    // Against every other frame, so it holds whichever frame is the reference.
    for (const g of others) expect(gains[2]! / g).toBeCloseTo(1 / 1.2, 2);
  });

  // Why this test matters: the burst is held as 8-bit RGBA, and the
  // single-frame denoise picks its frame one at a time instead of turning
  // the whole burst into float. It must still pick the frame and give the
  // picture the framework's denoise gives on the float burst.
  it('denoises the same frame as the framework does on the float burst', () => {
    const rng = lcg(61);
    const frames = Array.from({ length: 5 }, (_, i) =>
      squareFrame(rng, i, 1 + i)
    );
    const result = runLabMerge(frames, { scale: 1, merge: 'denoise' });
    const expected = denoiseSharpenSingle(frames.map(floatOf));
    expect(result.reference).toBe(expected.reference);
    expect(Array.from(result.merged.data)).toEqual(
      Array.from(floatImageToRgba(expected.image).data)
    );
  });

  // Why this test matters: the WebXR camera image is not square. A merge
  // of whole frames must keep their width and height and say both, or the
  // result would be cut or stretched.
  it('keeps the size of whole non-square frames', () => {
    const rng = lcg(67);
    const frames = Array.from({ length: 3 }, (_, i) => {
      const w = 48;
      const h = 96;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let p = 0; p < w * h; p++) {
        const x = p % w;
        const y = Math.floor(p / w);
        for (let ch = 0; ch < 3; ch++) {
          data[p * 4 + ch] = sceneValue(x, y, ch) + 2 * gaussian(rng);
        }
        data[p * 4 + 3] = 255;
      }
      return frameOfGrab(
        {
          rgba: { data, width: w, height: h },
          pose: STILL,
          intrinsics: { fx: 500, fy: 500, cx: 24, cy: 48 },
          timeMs: 33 * i,
          readbackMs: 4,
        },
        'whole'
      );
    });
    for (const scale of [1, 2]) {
      const result = runLabMerge(frames, { scale });
      expect([result.merged.width, result.merged.height]).toEqual([
        48 * scale,
        96 * scale,
      ]);
      expect([result.single.width, result.single.height]).toEqual([
        48 * scale,
        96 * scale,
      ]);
      expect(result.lines[0]).toContain('48 x 96 px frames');
    }
  });

  // Why this test matters: the size of the WebXR camera image depends on
  // the device and its orientation. A burst whose frames differ in size
  // (the phone turned mid-burst) cannot be merged pixel by pixel; it must
  // be refused with a message, not merged into garbage.
  it('refuses a burst whose frames differ in size', () => {
    const a = frameOfGrab(rampGrab(6, 4), 'whole');
    const b = frameOfGrab(rampGrab(4, 6), 'whole');
    expect(() => runLabMerge([a, a, b], { scale: 1 })).toThrow(
      /frames differ in size: 6 x 4 px and 4 x 6 px/
    );
  });
});

describe('the lab merges and the float burst', () => {
  // Why this test matters: a whole frame in float RGB is 20 MB, so a
  // denoise that converted the whole burst would hold 16 of them and break
  // the memory budget the page trusts. The single-frame denoise converts
  // only its reference frame (and reuses it for the single); the
  // multi-frame merges convert each frame once.
  it('converts only the reference to float RGB for the denoise, each frame once for the multi-frame merges', () => {
    const frames = Array.from({ length: 8 }, (_, i) =>
      noisyFrame(lcg(40 + i), i)
    );
    const rgbConversions = (run: () => void): number => {
      floatConversions.length = 0;
      run();
      return floatConversions.filter((mode) => mode === 'rgb').length;
    };
    expect(
      rgbConversions(() => runLabMerge(frames, { scale: 1, merge: 'denoise' }))
    ).toBe(1);
    expect(
      rgbConversions(() => runLabMerge(frames, { scale: 1, merge: 'robust' }))
    ).toBe(8);
    expect(rgbConversions(() => runLabMerge(frames, { scale: 2 }))).toBe(8);
  });
});

describe('the lab memory budget', () => {
  const overBudget = (merge: 'robust' | 'denoise'): string[] => {
    const crops: LabCropSize[] = [256, 512, 768, 'whole'];
    const over: string[] = [];
    for (const frames of [8, 16]) {
      for (const cropSize of crops) {
        for (const scale of [1, 2]) {
          if (!withinLabBudget({ frames, cropSize, scale, merge })) {
            over.push(`${frames}/${cropSize}/${scale}x`);
          }
        }
      }
    }
    return over;
  };

  // Why this test matters: a tab that runs out of memory on the phone loses
  // the burst. The cap counts the peak of what is live: the 8-bit burst,
  // held from capture to the next capture, plus the larger of the merge's
  // buffers and Save's. The default, whole frames with the single-frame
  // denoise at 1x, must stay on at 8 and 16 frames; the multi-frame merges
  // of whole frames and 16 frames at 768 px and 2x are off.
  it('caps exactly the combinations whose peak exceeds the budget', () => {
    expect(LAB_MERGE_BUDGET_BYTES).toBe(300e6);
    expect(overBudget('robust')).toEqual([
      '8/whole/1x',
      '8/whole/2x',
      '16/768/2x',
      '16/whole/1x',
      '16/whole/2x',
    ]);
    expect(overBudget('denoise')).toEqual([
      '8/whole/2x',
      '16/768/2x',
      '16/whole/2x',
    ]);
  });

  // Why this test matters: the budget is a single number, so keeping the
  // default on (16 whole frames with the denoise, about 259 MB) keeps on
  // every setting whose peak is lower. That re-enables two settings an
  // earlier, merge-only budget capped: 8 frames at 768 px and 2x (about
  // 217 MB) and 16 frames at 768 px with the robust merge at 1x (about
  // 219 MB). Any budget from the default's peak up to the next setting
  // (16 frames at 768 px and 2x, about 311 MB) caps the same set, so a
  // phone run that moves the budget inside that band changes nothing,
  // and one that drops it under 259 MB caps the default too.
  it('keeps on every setting whose peak is under the default whole-frame denoise', () => {
    const peak = (
      frames: 8 | 16,
      cropSize: 768 | 'whole',
      scale: 1 | 2,
      merge: 'denoise' | 'robust'
    ) => labPeakBytes({ frames, cropSize, scale, merge });
    const defaultPeak = peak(16, 'whole', 1, 'denoise');
    const reEnabled = [peak(8, 768, 2, 'robust'), peak(16, 768, 1, 'robust')];
    const nextOver = peak(16, 768, 2, 'robust');
    expect(Math.round(defaultPeak / 1e6)).toBe(259);
    expect(reEnabled.map((b) => Math.round(b / 1e6))).toEqual([217, 219]);
    expect(Math.round(nextOver / 1e6)).toBe(311);
    for (const bytes of reEnabled) expect(bytes).toBeLessThan(defaultPeak);
    expect(defaultPeak).toBeLessThanOrEqual(LAB_MERGE_BUDGET_BYTES);
    expect(nextOver).toBeGreaterThan(LAB_MERGE_BUDGET_BYTES);
  });

  // Why this test matters: the single-frame denoise holds one frame's
  // buffers whatever the burst length: the selection luma, the reference
  // in float RGB and its luma, the bilateral guide and output, the blur
  // and unsharp images, two lumas for the report, the bicubic single and
  // the two RGBA outputs. Their sum bounds its peak. On top, the 8-bit
  // burst is live (4 bytes per burst pixel). The whole-frame budget uses a
  // nominal phone camera image of 886 x 1920 px.
  it('counts the 8-bit burst and one frame of denoise buffers', () => {
    const rgbF32 = 3 * 4;
    const lumaF32 = 4;
    const rgba8 = 4;
    const perPixel =
      lumaF32 + // selection luma, one frame at a time
      rgbF32 + // reference in float
      lumaF32 + // reference luma
      lumaF32 + // bilateral guide
      rgbF32 + // bilateral output
      rgbF32 + // blur
      rgbF32 + // unsharp output
      2 * lumaF32 + // report lumas
      rgbF32 + // bicubic single
      2 * rgba8; // single and merged RGBA
    expect(LAB_DENOISE_BYTES_PER_PIXEL).toBe(perPixel);
    expect(LAB_NOMINAL_WHOLE_FRAME).toEqual({ width: 886, height: 1920 });
    const px = 886 * 1920;
    for (const frames of [8, 16]) {
      expect(
        labPeakBytes({ frames, cropSize: 'whole', scale: 1, merge: 'denoise' })
      ).toBe(frames * px * rgba8 + px * perPixel);
    }
    expect(
      labPeakBytes({
        frames: 16,
        cropSize: 'whole',
        scale: 1,
        merge: 'denoise',
      })
    ).toBeLessThan(LAB_MERGE_BUDGET_BYTES);
  });

  // Why this test matters: the cap trusts this model, so it pins which
  // buffers the model counts: a float32 RGB frame and its float32 luma per
  // burst pixel, and per output pixel the drizzle's float64 RGB sums, its
  // float32 weight, the float32 RGB bicubic fill and the float32 RGB
  // output, on top of the 8-bit burst. A buffer added to or dropped from
  // the merge must change this.
  it('counts the 8-bit burst and the multi-frame merge buffers', () => {
    const rgba8 = 4;
    const rgbF32 = 3 * 4;
    const lumaF32 = 4;
    const perBurstPixel = rgbF32 + lumaF32;
    const sumsF64 = 3 * 8;
    const weightF32 = 4;
    const bicubicFill = rgbF32;
    const output = rgbF32;
    const perOutputPixel = sumsF64 + weightF32 + bicubicFill + output;
    expect([perBurstPixel, perOutputPixel]).toEqual([16, 52]);

    const c = 768;
    expect(
      labPeakBytes({ frames: 16, cropSize: c, scale: 2, merge: 'denoise' })
    ).toBe(16 * c * c * (rgba8 + perBurstPixel) + 4 * c * c * perOutputPixel);
    expect(
      labPeakBytes({ frames: 8, cropSize: 512, scale: 1, merge: 'robust' })
    ).toBe(
      8 * 512 * 512 * (rgba8 + perBurstPixel) + 512 * 512 * perOutputPixel
    );
    // Whole frames count width x height, not a square.
    const px = 886 * 1920;
    expect(
      labPeakBytes({ frames: 8, cropSize: 'whole', scale: 1, merge: 'robust' })
    ).toBe(8 * px * (rgba8 + perBurstPixel) + px * perOutputPixel);
  });

  // Why this test matters: Save runs after the merge's buffers are gone,
  // with the 8-bit burst still live. It holds the single and merged RGBA
  // (4 bytes per output pixel each), the stored ZIP (an RGB PNG of 3
  // bytes per pixel for every frame, the single and the merged) and the
  // one PNG being written. For a long burst this outgrows the denoise's
  // buffers, and the peak must be the larger of the two, not their sum.
  it('counts Save as the peak when it outgrows the merge', () => {
    const px = 886 * 1920;
    const frames = 64;
    const save = 2 * px * 4 + (frames + 2) * px * 3 + px * 3;
    expect(save).toBeGreaterThan(px * LAB_DENOISE_BYTES_PER_PIXEL);
    expect(
      labPeakBytes({ frames, cropSize: 'whole', scale: 1, merge: 'denoise' })
    ).toBe(frames * px * 4 + save);
    // At the default, the denoise's buffers are the larger: no sum.
    expect(
      labPeakBytes({
        frames: 16,
        cropSize: 'whole',
        scale: 1,
        merge: 'denoise',
      })
    ).toBe(16 * px * 4 + px * LAB_DENOISE_BYTES_PER_PIXEL);
  });

  // Why this test matters: the page decides with the nominal whole frame,
  // but the session knows the real size once the first frame arrives. A
  // larger camera image must count its own pixels, or a burst the cap was
  // meant to stop runs over it unseen.
  it('counts a given whole-frame size instead of the nominal one', () => {
    const settings = {
      frames: 16,
      cropSize: 'whole',
      scale: 1,
      merge: 'denoise',
    } as const;
    const big = { width: 1080, height: 2400 };
    const perPixel = 16 * 4 + LAB_DENOISE_BYTES_PER_PIXEL;
    expect(labPeakBytes(settings, big)).toBe(1080 * 2400 * perPixel);
    expect(withinLabBudget(settings)).toBe(true);
    expect(withinLabBudget(settings, big)).toBe(false);
    expect(withinLabBudget({ ...settings, frames: 8 }, big)).toBe(false);
    // A square crop is its own size whatever the camera image is.
    expect(labPeakBytes({ ...settings, cropSize: 512 }, big)).toBe(
      512 * 512 * perPixel
    );
  });
});
