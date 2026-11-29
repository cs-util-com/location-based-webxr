# scripts/sift-bin-order-probe.mjs

## Purpose

Shows which orientation-bin order the pinned sift.js writes, VLFeat's or COLMAP's UBC order, so the reorder in `src/checks/feature-match/sift-lightglue-io.ts` (`rootSiftFloat`) rests on a measurement, not only on reading the two sources. A shift or rotation probe cannot answer this: both frames get the same permutation, so matching works either way.

## Usage

```bash
node scripts/sift-bin-order-probe.mjs
```

It fetches the pinned file (needs the network), checks its SHA-256, and imports it from a `data:` URL. Exit 0 when every keypoint follows VLFeat's order, 1 otherwise. A manual investigation, not part of the unit suite.

## Method

- Synthetic 96 x 96 images: one bright quadrant meeting at the centre, in each of the four quadrant positions, at brightness 1, 0.5 and 0.2. The two edges' gradients point in known directions (atan2(gy, gx) with x right, y down): 0 or pi along x, pi/2 or -pi/2 along y.
- Each keypoint within 6 px of the corner gives its per-orientation energy (the squared RootSIFT bytes summed over the 16 cells; UBC only permutes bins within a cell, so the cells do not matter).
- Predictions: VLFeat puts a gradient at angle phi into bin `8 * mod(phi - theta, 2 pi) / (2 pi)`, split linearly between the two neighbours; UBC is that bin moved to `(8 - k) % 8`. The observed histogram is compared with each by cosine similarity.

## VLFeat's convention, from its source

`vl/sift.c` on VLFeat's master branch (commit `1b9075fc42fe54b42f0e937f8b9a230d8e2c7701`):

- the gradient: `gx = 0.5 * (src[+xo] - src[-xo])`, `gy = 0.5 * (src[+yo] - src[-yo])` (lines 1481 and 1495) and its angle `vl_mod_2pi_f (vl_fast_atan2_f (gy, gx) + 2*VL_PI)` (line 1467), with `xo = 2` and `yo = 2 * w` in `vl_sift_calc_keypoint_descriptor` (so x is the fast, column index and y grows down the rows);
- the descriptor: `theta = vl_mod_2pi_f (angle - angle0)` (line 2015), `nx = ( ct0 * dx + st0 * dy) / SBP`, `ny = (-st0 * dx + ct0 * dy) / SBP` (lines 2023 and 2024), `nt = NBO * theta / (2 * VL_PI)` (line 2025), stored with `binto = 1`, `binyo = NBO * NBP`, `binxo = NBO` (lines 1967 to 1969).

COLMAP 3.13.0 `src/colmap/feature/sift.cc` feeds VLFeat a row-major image (`bitmap.ConvertToRowMajorArray()`, line 161), so the same axes, and converts each descriptor with `TransformVLFeatToUBCFeatureDescriptors` (lines 93 to 109, `q = {0, 7, 6, 5, 4, 3, 2, 1}` per cell, applied at line 298).

sift.js's descriptor loop uses the same rotation (`u = ct*dx + st*dy`, `v = -st*dx + ct*dy`), the same angle (`atan2(gy, gx) - theta`) and the layout `acc[(vb * DW + ub) * DB + obn]`, which is VLFeat's.

## Result (2026-11-29)

Measured on the sift.js with SHA-256 `4c75e5a2110a046ba957f415696d63eada1b460f449098f96fc1a6bfa65b2f59` (the probe's `SIFT_SHA256`; `method-sift.test.ts` checks the two agree, so moving the pin means measuring again and updating this section).

24 of 24 keypoints (two per image, theta spread round the circle: about 11, 79, 101, 168, 191, 259, 281 and 348 deg) follow VLFeat's order: cosine about 0.956 to the VLFeat prediction, about 0.59 to the UBC one, at every brightness. So sift.js writes VLFeat's order and the reorder to UBC before LightGlue is needed.

## Invariants

- The URL is the one in `src/checks/feature-match/method-sift.ts` (`method-sift.test.ts` checks it), and the hash pins its content. The Result section records that same hash (`method-sift.test.ts` checks this too).
- Production code never imports this script.
