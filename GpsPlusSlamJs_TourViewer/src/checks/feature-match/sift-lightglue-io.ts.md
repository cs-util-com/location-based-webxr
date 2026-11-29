# sift-lightglue-io.ts

## Purpose

The pure conversion between sift.js results and the inputs of COLMAP's `sift-lightglue.onnx` (LightGlue trained on SIFT), so the model sees exactly what it was exported for.

## Public API

- `SiftKeypoints`: the sift.js result fields read here (count, positions, scales, orientations, uint8 descriptors).
- `LIGHTGLUE_SIFT_INPUTS`: the model's ten input names in order (keypoints, descriptors, scales and orientations of each image, plus the image sizes).
- `rootSiftFloat(desc, n)`: sift.js already outputs RootSIFT scaled by 512 as uint8; this undoes the quantization with an L2 normalization only (no second square root) and moves the bins from VLFeat's layout, which sift.js writes, into COLMAP's UBC layout, which the model was fed: within each of the 16 cells bin k moves to (8 - k) % 8, the cells keep their order. An all-zero row stays zero. `RangeError` for a buffer shorter than `n` rows.
- `wrapAngle(a)`: an angle into (-pi, pi], as the model's training data had it; `RangeError` for a non-finite angle.
- `LightGlueSiftFrame` and `lightGlueSiftFrame(r, max, width, height)`: one frame's inputs, cut to the first `max` keypoints (sift.js orders them strongest first), positions kept as they are (pixel centres at integers). Throws naming the field for a missing or short buffer, `RangeError` for a `max` that is not a whole number from 1 (`Infinity` keeps every keypoint).
- `FloatFeed` and `lightGlueSiftFeeds(a, b)`: the ten feeds with batch-1 shapes.

## Invariants and assumptions

- Descriptors are 128 floats per keypoint, every non-zero row unit length and non-negative.
- The descriptor layout matches COLMAP 3.13.0: its SIFT extractor converts VLFeat descriptors with `TransformVLFeatToUBCFeatureDescriptors` (bins reversed per cell, `q = {0, 7, 6, 5, 4, 3, 2, 1}`) before storing them, and its LightGlue matcher only casts them to float and L2-normalizes. sift.js accumulates `acc[(vb * DW + ub) * DB + obn]` with orientations from `atan2(gy, gx)` in image coordinates, VLFeat's layout.
- Every feed's data length is exactly the product of its dims.

## Example

```ts
const fa = lightGlueSiftFrame(siftResultA, 512, w, h);
const fb = lightGlueSiftFrame(siftResultB, 512, w, h);
const feeds = lightGlueSiftFeeds(fa, fb);
```

## Tests

`sift-lightglue-io.test.ts`: the RootSIFT round trip and zero rows, the VLFeat to UBC bin reorder on a hand-built row (with a property that each row is the reversed-bin permutation of its normalized input), angle wrapping (with properties), positions and the keypoint cut, malformed results, the feed order and shapes (with a property on the data lengths). A known-shift probe in Node (WASM, one thread) matched 139 of 139 correctly for a shift of (13, 7) and 104 of 104 for a 29 deg rotation; raw uint8 descriptors gave 4 matches and shuffled descriptors 0 correct, which is why the normalization matters. Those figures were measured before the VLFeat to UBC bin reorder was added. A shift or rotation probe cannot tell the two bin orders apart (both frames get the same permutation), so the reorder does not rest on it but on reading COLMAP's `sift.cc` (`TransformVLFeatToUBCFeatureDescriptors`) and sift.js's descriptor loop (`u = ct*dx + st*dy`, `v = -st*dx + ct*dy`, angle `atan2(gy, gx) - theta`, the same sense as VLFeat's `vl_sift_calc_keypoint_descriptor`), and on `scripts/sift-bin-order-probe.mjs`: synthetic corners with known gradient directions put their energy where VLFeat's convention predicts in 24 of 24 keypoints (cosine about 0.96, against about 0.59 for the UBC order), so sift.js writes VLFeat's order.
