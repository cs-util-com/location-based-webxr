import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../utils/mulberry32.js';
import { createFloatImage, type FloatImage } from './burst-image.js';
import { renderDiscScene } from './burst-test-texture.js';
import {
  compareQuality,
  estimateNoiseSigma,
  findEdgeSites,
  measureEdgeWidths,
  noiseSigmaInBlocks,
  selectFlatBlocks,
} from './burst-quality.js';

const SIZE = 256;

/**
 * The disc scene: a shallow ramp (half the area flat) and discs whose
 * edges are a Gaussian blur of `edgeSigma` px, so their 10-90 % width is
 * 2.563 * edgeSigma.
 */
function discScene(
  edgeSigma: number,
  noiseSigma: number,
  seed: number
): FloatImage {
  return renderDiscScene(SIZE, SIZE, (x, y) => [x, y], {
    edgeSigma,
    noiseSigma,
    rng: mulberry32(seed),
  });
}

describe('noise estimate', () => {
  // Why this test matters: the merge is judged by how much noise it
  // removes, and the gate skips it when there is too little noise to
  // remove. Both need the noise of a textured photo, so the flat blocks
  // must be found and known Gaussian noise read back within 15 %.
  it('reads known Gaussian noise back within 15 %', () => {
    for (const sigma of [0.5, 3]) {
      const est = estimateNoiseSigma(discScene(1, sigma, 3));
      expect(Math.abs(est.sigma / sigma - 1)).toBeLessThan(0.15);
    }
  });

  // Why this test matters: the merged image must be measured where the
  // single frame was, or a different choice of flat blocks would make the
  // noise reduction meaningless.
  it('measures a second image on the same flat blocks', () => {
    const noisy = discScene(1, 3, 4);
    const quiet = discScene(1, 1, 5);
    const blocks = selectFlatBlocks(noisy);
    expect(blocks.length).toBeGreaterThan(20);
    const ratio =
      noiseSigmaInBlocks(noisy, blocks) / noiseSigmaInBlocks(quiet, blocks);
    expect(Math.abs(ratio / 3 - 1)).toBeLessThan(0.15);
  });

  // Why this test matters: warped frames carry noise that the
  // interpolation has low-passed. A high-pass estimator reads such noise
  // far too low and so overstates a merge's noise reduction; the flat-patch
  // standard deviation must read its true level.
  it('reads low-passed noise at its true standard deviation', () => {
    const rng = mulberry32(8);
    const white = createFloatImage(SIZE, SIZE, 1);
    for (let i = 0; i < white.data.length; i++) {
      const u1 = Math.max(rng(), 1e-12);
      white.data[i] =
        4 * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
    }
    // Separable [1 2 1] / 4 smoothing: the standard deviation becomes 4 * 0.375.
    const soft = discScene(1, 0, 9);
    for (let y = 1; y < SIZE - 1; y++) {
      for (let x = 1; x < SIZE - 1; x++) {
        let v = 0;
        for (let j = -1; j <= 1; j++) {
          for (let k = -1; k <= 1; k++) {
            v +=
              ((2 - Math.abs(j)) *
                (2 - Math.abs(k)) *
                white.data[(y + j) * SIZE + x + k]!) /
              16;
          }
        }
        soft.data[y * SIZE + x] = soft.data[y * SIZE + x]! + v;
      }
    }
    const est = estimateNoiseSigma(soft);
    expect(Math.abs(est.sigma / (4 * 0.375) - 1)).toBeLessThan(0.15);
  });
});

describe('edge width', () => {
  // Why this test matters: the Laplacian variance rose with noise as well
  // as with sharpness, so it could not tell a sharper merge from a
  // noisier one. The 10-90 % edge width is the honest sharpness number;
  // it must read a known blurred edge and the change between two images.
  it('reads the 10-90 % width of a known blurred edge and its change', () => {
    const sharp = discScene(1, 1, 6);
    const soft = discScene(1.5, 1, 7);
    const sites = findEdgeSites(sharp);
    expect(sites.length).toBeGreaterThan(10);
    const w = measureEdgeWidths(sharp, soft, sites);
    expect(Math.abs(w.first / (2.563 * 1) - 1)).toBeLessThan(0.05);
    expect(Math.abs(w.second / (2.563 * 1.5) - 1)).toBeLessThan(0.05);
    expect(w.pairs).toBeGreaterThan(10);
  });

  // Why this test matters: the single frame is noisy and the merge is not;
  // a width read that noise narrows would report a sharp merge as a
  // blurred one. A noisy edge must read its true width within 5 %.
  it('reads the width of a noisy edge without bias', () => {
    const noisy = discScene(1, 4, 10);
    const clean = discScene(1, 0, 11);
    const w = measureEdgeWidths(noisy, clean, findEdgeSites(noisy));
    expect(Math.abs(w.first / 2.563 - 1)).toBeLessThan(0.05);
    expect(Math.abs(w.first / w.second - 1)).toBeLessThan(0.05);
  });

  // Why this test matters: a flat image has no edges; the width must say
  // so (NaN, no pairs) rather than report a number from noise.
  it('reports no width for an image without edges', () => {
    const flat = createFloatImage(64, 64, 1);
    flat.data.fill(100);
    const sites = findEdgeSites(flat);
    expect(sites.length).toBe(0);
    const w = measureEdgeWidths(flat, flat, sites);
    expect(w.pairs).toBe(0);
    expect(Number.isNaN(w.first)).toBe(true);
  });
});

describe('compareQuality', () => {
  // Why this test matters: the lab reports every merge, the drizzle one
  // included, by the same two numbers. Halving the noise must read as a
  // reduction of about 2 with the edges unchanged, measured where the
  // single frame is flat and where it has edges.
  it('reports the noise reduction and the edge width change against the single frame', () => {
    const single = discScene(1, 4, 61);
    const merged = discScene(1, 2, 62);
    const q = compareQuality(single, merged);
    expect(q.noiseSingle).toBeGreaterThan(3.4);
    expect(q.noiseReduction).toBeGreaterThan(2 / 1.15);
    expect(q.noiseReduction).toBeLessThan(2 * 1.15);
    expect(Math.abs(q.edgeWidthChange)).toBeLessThan(0.05);
    expect(q.edgePairs).toBeGreaterThan(20);
  });

  // Why this test matters: a ghost or a misregistered frame doubles an
  // edge, and a doubled edge no longer fits one blurred step. Pairing only
  // the sites measured in both images would drop exactly those edges and
  // report the rest as unchanged, so the edges the merge lost must be
  // counted and shown.
  it('counts the edges a ghost doubles as lost in the merge', () => {
    const single = discScene(1, 1, 71);
    const moved = renderDiscScene(SIZE, SIZE, (x, y) => [x - 7, y]);
    const ghosted = discScene(1, 1, 72);
    for (let i = 0; i < ghosted.data.length; i++)
      ghosted.data[i] = 0.5 * (ghosted.data[i]! + moved.data[i]!);
    const q = compareQuality(single, ghosted);
    const sites = findEdgeSites(single).length;
    // The ghost lies 7 px along x, so only edges that face along x double.
    expect(q.edgesLost).toBeGreaterThan(0.2 * sites);
    expect(q.edgesLost + q.edgePairs).toBeLessThanOrEqual(sites);
    const clean = compareQuality(single, discScene(1, 0.5, 73));
    expect(clean.edgesLost).toBeLessThan(0.1 * clean.edgePairs);
    const w = measureEdgeWidths(single, ghosted, findEdgeSites(single));
    expect(w.lost).toBe(q.edgesLost);
  });
});

describe('the quality inputs', () => {
  // Why this test matters: the comparison reads the single frame's blocks
  // and edge sites in the merge. Two images of different sizes would put
  // those indices and sites on unrelated places and still print a
  // plausible report, so a mismatch must fail loudly.
  it('refuses images of different sizes and block indices outside the image', () => {
    const a = createFloatImage(64, 64);
    const b = createFloatImage(48, 64);
    expect(() => compareQuality(a, b)).toThrow(RangeError);
    expect(() => measureEdgeWidths(a, b, [])).toThrow(RangeError);
    // 64 px holds 4 x 4 blocks: index 16 is past the last one.
    expect(() => noiseSigmaInBlocks(a, [16])).toThrow(RangeError);
    expect(() => noiseSigmaInBlocks(a, [-1])).toThrow(RangeError);
  });

  // Why this test matters: an edge profile reads lanczos3 samples up to
  // 6 px along and 2 px across the edge, each with taps 3 px further out.
  // A site closer to the border than that reads repeated edge pixels as
  // part of its plateau, which bends the fitted width.
  it('keeps edge sites far enough inside for the whole sample support', () => {
    const size = 64;
    const img = createFloatImage(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // An edge near the border above, and one in the middle below so
        // the test cannot pass by finding no site at all.
        const step = y < 32 ? 10 : 32;
        img.data[y * size + x] = x < step ? 50 : 150;
      }
    }
    const sites = findEdgeSites(img);
    expect(sites.length).toBeGreaterThan(0);
    for (const s of sites) {
      expect(s.x).toBeGreaterThanOrEqual(11);
      expect(s.y).toBeGreaterThanOrEqual(11);
      expect(s.x).toBeLessThan(size - 11);
      expect(s.y).toBeLessThan(size - 11);
    }
  });
});
