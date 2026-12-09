import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../utils/mulberry32.js';
import { createFloatImage, type FloatImage } from './burst-image.js';
import { IDENTITY_HOMOGRAPHY } from './burst-homography.js';
import { renderTextureMapped } from './burst-test-texture.js';
import { estimateTileFlow, sampleFlow } from './burst-tile-flow.js';

const SIZE = 256;
const TILE = 64;

/** A smooth field, up to about 2.5 px, that the frame is rendered through. */
function shiftField(x: number, y: number): [number, number] {
  const k = (2 * Math.PI) / 1024;
  return [
    2 * Math.sin(k * x + 0.5) + 0.5 * Math.sin(k * y),
    1.5 * Math.cos(k * (x + y)),
  ];
}

/**
 * The residual flow d(p) with frame(p + d(p)) = reference(p), for a frame
 * rendered as frame(q) = texture(q + s(q)): d solves d = -s(p + d), found
 * by fixed-point iteration (s is smooth, so it converges fast).
 */
function truthAt(x: number, y: number): [number, number] {
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < 30; i++) {
    const [sx, sy] = shiftField(x + dx, y + dy);
    dx = -sx;
    dy = -sy;
  }
  return [dx, dy];
}

function addNoise(img: FloatImage, sigma: number, seed: number): FloatImage {
  const rng = mulberry32(seed);
  const out = createFloatImage(img.width, img.height, 1);
  for (let i = 0; i < img.data.length; i++) {
    const u1 = Math.max(rng(), 1e-12);
    out.data[i] =
      img.data[i]! +
      sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
  }
  return out;
}

function pair(): { reference: FloatImage; frame: FloatImage } {
  const reference = addNoise(
    renderTextureMapped(SIZE, SIZE, (x, y) => [x, y]),
    1,
    21
  );
  const clean = renderTextureMapped(SIZE, SIZE, (x, y) => {
    const [sx, sy] = shiftField(x, y);
    return [x + sx, y + sy];
  });
  return { reference, frame: addNoise(clean, 1, 22) };
}

/** RMS of the flow error over the pixels between the outermost tile centres. */
function flowRms(field: ReturnType<typeof estimateTileFlow>): number {
  const p = new Float64Array(2);
  let sum = 0;
  let n = 0;
  for (let y = TILE / 2; y <= SIZE - TILE / 2; y += 2) {
    for (let x = TILE / 2; x <= SIZE - TILE / 2; x += 2) {
      sampleFlow(field, x, y, p);
      const [tx, ty] = truthAt(x, y);
      sum += (p[0]! - tx) ** 2 + (p[1]! - ty) ** 2;
      n += 1;
    }
  }
  return Math.sqrt(sum / n);
}

describe('estimateTileFlow', () => {
  // Why this test matters: a homography cannot hold parallax or rolling
  // shutter; what is left is a smooth local shift of a pixel or two that
  // blurs a merge. Per-tile flow must recover such a field to 0.1 px RMS.
  it('recovers a known smooth shift field within 0.1 px RMS', () => {
    const { reference, frame } = pair();
    const field = estimateTileFlow(reference, frame, IDENTITY_HOMOGRAPHY, {
      gain: 1,
      offset: 0,
    });
    expect(field.cols).toBe(SIZE / TILE);
    expect(field.rows).toBe(SIZE / TILE);
    expect(flowRms(field)).toBeLessThan(0.1);
  });

  // Why this test matters: a flat tile (sky, a wall) has no shift to
  // measure; its LK solution is noise. It must be rejected and filled from
  // its neighbours, never trusted.
  it('rejects a tile with weak texture and fills it from its neighbours', () => {
    const { reference, frame } = pair();
    for (let y = 64; y < 128; y++) {
      for (let x = 64; x < 128; x++) {
        reference.data[y * SIZE + x] = 120;
        frame.data[y * SIZE + x] = 120;
      }
    }
    const field = estimateTileFlow(reference, frame, IDENTITY_HOMOGRAPHY, {
      gain: 1,
      offset: 0,
    });
    expect(field.measured[1 * field.cols + 1]).toBe(0);
    const p = new Float64Array(2);
    sampleFlow(field, 96, 96, p);
    const [tx, ty] = truthAt(96, 96);
    expect(Math.hypot(p[0]! - tx, p[1]! - ty)).toBeLessThan(0.3);
  });

  // Why this test matters: a tile that seems to move by more than a few
  // pixels after the homography is a moving object or a false match;
  // trusting it would tear the merge. It must be rejected.
  it('rejects a tile whose shift exceeds the maximum', () => {
    const { reference, frame } = pair();
    const moved = renderTextureMapped(SIZE, SIZE, (x, y) => [x + 6, y]);
    for (let y = 128; y < 192; y++) {
      for (let x = 128; x < 192; x++)
        frame.data[y * SIZE + x] = moved.data[y * SIZE + x]!;
    }
    const field = estimateTileFlow(reference, frame, IDENTITY_HOMOGRAPHY, {
      gain: 1,
      offset: 0,
    });
    expect(field.measured[2 * field.cols + 2]).toBe(0);
    const p = new Float64Array(2);
    sampleFlow(field, 160, 160, p);
    expect(Math.hypot(p[0]!, p[1]!)).toBeLessThan(3);
  });

  // Why this test matters: the flow is estimated after the homography and
  // the exposure match; it must not mistake a gain change for a shift.
  it('uses the photometric fit and the homography it is given', () => {
    const { reference } = pair();
    const shifted = renderTextureMapped(SIZE, SIZE, (x, y) => [x - 10, y + 4]);
    const frame = createFloatImage(SIZE, SIZE, 1);
    for (let i = 0; i < frame.data.length; i++)
      frame.data[i] = 1.3 * shifted.data[i]! + 7;
    const h = [1, 0, 10, 0, 1, -4, 0, 0, 1] as const;
    const field = estimateTileFlow(reference, frame, h, {
      gain: 1.3,
      offset: 7,
    });
    const p = new Float64Array(2);
    sampleFlow(field, 128, 128, p);
    expect(Math.hypot(p[0]!, p[1]!)).toBeLessThan(0.05);
    // The inner tiles map wholly inside the frame; the outer ones partly fall off it.
    for (const i of [5, 6, 9, 10]) expect(field.measured[i]).toBe(1);
  });
});
