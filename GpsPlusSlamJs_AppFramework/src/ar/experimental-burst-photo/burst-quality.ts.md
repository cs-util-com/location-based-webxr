# burst-quality.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The quality numbers the lab
reports in place of the Laplacian variance. That variance rose with noise
as well as with sharpness, so it could not tell a sharper merge from a
noisier one. A merge should remove noise and keep edges, so the report
gives both:

- the noise standard deviation of the single frame and of the merge,
  read on the same flat blocks, and their ratio (the noise reduction);
- the 10-90 % edge width of the single frame and of the merge, read at
  the same edge sites, and its change.

## Public API

- `selectFlatBlocks(luma)` - the flattest quarter of the 16 x 16 blocks
  (at least one), as indices `by * cols + bx`.
- `noiseSigmaInBlocks(luma, blocks)` - the noise standard deviation on
  those blocks, grey levels; NaN with no usable block.
- `estimateNoiseSigma(luma)` - `{ sigma, blocks }` on the image's own
  flattest blocks.
- `findEdgeSites(luma)` - `EdgeSite[]` `{ x, y, nx, ny, strength }`: per
  block the pixel of largest Sobel magnitude, if at least 48, with the
  unit gradient direction; the 256 strongest are kept.
- `measureEdgeWidths(first, second, sites)` - `{ first, second, pairs, lost }`:
  the median 10-90 % widths over the sites measured in both images, px;
  NaN and 0 pairs when none is. `lost` counts the sites measured in the
  first image but not in the second (a site the first cannot measure is
  skipped).
- `compareQuality(single, merged, singleNoise?, singleSites?)` - `QualityComparison`
  `{ noiseSingle, noiseMerged, noiseReduction, edgeWidthSingle,
edgeWidthMerged, edgeWidthChange, edgePairs, edgesLost }`: the merge
  measured on the single frame's flat blocks and edge sites.
  `noiseReduction` is single over merged (2 means half the noise);
  `edgeWidthChange` is merged over single minus 1 (negative is sharper);
  `edgesLost` counts the single frame's edges the merge no longer has as
  one step, such as an edge a ghost doubled. Pass the single frame's
  `estimateNoiseSigma` result and `findEdgeSites` when they are already
  known.
- All take one-channel luma (else `RangeError`). `compareQuality` and
  `measureEdgeWidths` take two images of one size, and
  `noiseSigmaInBlocks` takes integer block indices inside the grid (else
  `RangeError`), so a mismatch fails loudly instead of reading the wrong
  pixels.

## How it works

- Flat blocks: the image is blurred (sigma 2) so the noise does not rank
  the blocks, then blocks are ranked by mean squared gradient.
- Noise: per block, the standard deviation about its least-squares plane
  (so a gentle ramp does not count as noise); sigma is the root of the
  median block variance, so a block that holds a little texture does not
  pull it up. The plane fit reads any noise spectrum at its true level.
  A high-pass mask (Immerkaer's) does not: it reads noise that the warp
  has low-passed at about a sixth of its level, so a merge of warped
  frames would look far cleaner than it is.
- Edge width: the profile along the gradient from -6 to 6 px in 0.25 px
  steps, sampled with lanczos3 (bilinear would widen a 2.6 px edge by
  about 7 %) and averaged over five parallel lines 1 px apart. A blurred
  step `lo + (hi - lo) * Phi((t - c) / s)` is fitted to it
  (damped Gauss-Newton) and the width is 2.563 s. The fit, not the 10 %
  and 90 % crossings, gives the width: a single frame's noise cuts the
  crossings short (about 10 % narrow at 4 grey levels), which would make
  a clean merge look blurred. A site counts when the plateaus (medians at
  |t| >= 4) differ by at least 30 grey levels, the fit settles with its
  centre within 2 px of the site, and the width is at most 8 px. A ghost
  doubles an edge into two smaller steps; the fit then settles off the
  site or not at all, and the site counts as lost.

## Invariants & assumptions

- Pure.
- The same blocks and sites must be used for both images (the lab picks
  them on the single frame), or the comparison measures different places.
- The noise needs flat areas: on a scene textured everywhere the flattest
  quarter still holds texture, and both readings include it. The
  reduction then mixes noise removal with texture loss: a merge that
  blurs the texture reads as a larger reduction than the noise alone
  gives. A scene-cancelling estimator (the noise from the difference of
  two half-burst merges) is a follow-up; see
  [half-burst noise follow-up](../../../docs/2026-12-09-0605-burst-noise-half-burst-difference-followup.md).
- The width of a sharpened edge is that of the fitted step, which ignores
  the overshoot of the unsharp mask.
- Edge sites lie at least 11 px inside the image, so the profile and its
  parallel lines never sample beyond it.
- The thresholds are absolute (a Sobel magnitude of at least 48, a width
  of at most 8 px), so on a 2x drizzle image, where an edge spans twice
  as many pixels, fewer sites count and the edge line reads `n/a` more
  often.

## Tests

- `burst-quality.test.ts` - known Gaussian noise (0.5 and 3 grey levels)
  read back within 15 % on a scene half flat and half edges, a second
  image measured on the first's blocks, low-passed noise read at its true
  standard deviation, the width of edges blurred by sigma 1 and 1.5
  (2.563 sigma) within 5 %, a noisy edge's width without bias, and no
  width for a flat image; a merge with half the noise compared with
  its single frame; the edges a ghost doubles counted as lost (a clean
  comparison loses almost none); images of two sizes and block indices outside the
  grid refused, and edge sites kept 11 px inside the image.
