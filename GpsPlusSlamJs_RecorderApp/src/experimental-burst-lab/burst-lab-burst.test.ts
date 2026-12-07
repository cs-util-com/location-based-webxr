import { describe, expect, it } from 'vitest';
import type { Pose } from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import {
  createBurstCollector,
  cropGrab,
  LAB_MERGE_BUDGET_BYTES,
  labMergeBytes,
  runLabMerge,
  withinLabBudget,
  type LabFrame,
  type LabGrab,
} from './burst-lab-burst';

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
  return cropGrab(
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

describe('cropGrab', () => {
  // Why this test matters: the merge sees only the crop, so the crop must be
  // the centre of the camera image and its intrinsics must move with it, or
  // the pose seed points at the wrong pixels.
  it('takes the centre square as RGB and shifts the principal point', () => {
    const frame = cropGrab(rampGrab(6, 4), 2);
    expect([
      frame.image.width,
      frame.image.height,
      frame.image.channels,
    ]).toEqual([2, 2, 3]);
    // Columns 2-3, rows 1-2 of the ramp.
    expect(Array.from(frame.image.data.slice(0, 3))).toEqual([2, 1, 7]);
    expect(Array.from(frame.image.data.slice(9, 12))).toEqual([3, 2, 7]);
    expect(frame.intrinsics).toEqual({ fx: 600, fy: 600, cx: 1, cy: 1 });
    expect([frame.timeMs, frame.readbackMs]).toEqual([0, 1]);
  });

  // Why this test matters: a crop size larger than the camera image (a
  // setting chosen before the session told us the size) must not throw in
  // the middle of a burst.
  it('clamps the crop to the shorter image edge', () => {
    const frame = cropGrab(rampGrab(6, 4), 512);
    expect([frame.image.width, frame.image.height]).toEqual([4, 4]);
    expect(frame.intrinsics.cx).toBe(2);
  });
});

describe('createBurstCollector', () => {
  // Why this test matters: the session ends when the burst is full; the
  // collector must say so exactly once and keep no frame beyond the count.
  it('reports full at the count and ignores later frames', () => {
    const collector = createBurstCollector(2);
    const f = cropGrab(rampGrab(4, 4), 2);
    expect(collector.add(f)).toBe(false);
    expect(collector.add(f)).toBe(true);
    expect(collector.add(f)).toBe(false);
    expect(collector.frames).toHaveLength(2);
  });

  it('rejects a count below two', () => {
    expect(() => createBurstCollector(1)).toThrow(RangeError);
  });
});

describe('runLabMerge', () => {
  // Why this test matters: the lab page exists to show the merge beating
  // one frame on the phone. On a still, noisy synthetic burst the merged
  // picture must be closer to the clean scene than the sharpest single one.
  it('merges a noisy still burst closer to the scene than one frame', () => {
    const rng = lcg(5);
    const frames = Array.from({ length: 8 }, (_, i) => noisyFrame(rng, i));
    const result = runLabMerge(frames, { scale: 1 });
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
    expect(text).toContain('4 merged at 2x');
  });

  it('needs at least two frames', () => {
    expect(() => runLabMerge([noisyFrame(lcg(1), 0)], { scale: 1 })).toThrow(
      RangeError
    );
  });
});

describe('the lab memory budget', () => {
  // Why this test matters: a 16-frame 768 px burst at 2x held about 300 MB
  // in Node, enough to kill a phone tab mid-merge. The cap is measured over
  // the whole settings grid; exactly the three largest combinations are
  // over it, and every other one must stay selectable.
  it('caps exactly the combinations whose buffers exceed the budget', () => {
    expect(LAB_MERGE_BUDGET_BYTES).toBe(160e6);
    const over: string[] = [];
    for (const frames of [8, 16]) {
      for (const cropSize of [256, 512, 768]) {
        for (const scale of [1, 2]) {
          if (!withinLabBudget({ frames, cropSize, scale })) {
            over.push(`${frames}/${cropSize}/${scale}x`);
          }
        }
      }
    }
    expect(over).toEqual(['8/768/2x', '16/768/1x', '16/768/2x']);
  });

  // Why this test matters: the model is what the cap trusts; it counts the
  // float burst and luma per frame pixel and the drizzle buffers per
  // output pixel, which the measured peaks track within about 40 MB.
  it('counts the burst and the drizzle buffers', () => {
    const c = 768;
    expect(labMergeBytes({ frames: 16, cropSize: c, scale: 2 })).toBe(
      16 * c * c * 16 + 2 * c * (2 * c) * 52
    );
    expect(labMergeBytes({ frames: 8, cropSize: 512, scale: 1 })).toBe(
      8 * 512 * 512 * 16 + 512 * 512 * 52
    );
  });
});
