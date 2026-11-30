# engine-sift-arms.ts

## Purpose

The engine SIFT arms of the photo test, run by the measuring worker on every captured pair when `#m-engine` is ticked. They answer whether SIFT with the tracking engine's settings, matched by plain nearest neighbour or by LightGlue, with or without a CLAHE front end, finds enough matches on real phone photos, and what each stage costs on the phone. The arms report raw matches, like every other method; checking them against the scene's geometry is the PC's job, from the run zip's matches JSON (both keypoint sets at the computed size, in saved-frame pixels, and the matched pairs of every arm and bar).

## The arms

One `MethodResult` each, in this order:

- `engine-sift-nn` ("Engine SIFT + NN 0.8", backend `js (worker)`): mutual nearest neighbour with the ratio test 0.8 both ways, at long edges 480 and 640.
- `engine-sift-lg-0.1-<backend>` and `engine-sift-lg-0.2-<backend>`: SIFT at 640, LightGlue with all keypoints in, matches kept when their score is above 0.1 or 0.2. One model run gives both bars.
- `engine-sift-clahe-lg-0.1-<backend>` and `engine-sift-clahe-lg-0.2-<backend>`: the same on a CLAHE front end (`CLAHE_T8C2`, tiles 8, clip 2); the arms without CLAHE are its control.

## Public API

- Constants: `ENGINE_ID_PREFIX` (`engine-sift-`), `engineKeepId(backend)`. Module-private: the long edges 480 and 640 of the nearest neighbour arm, 640 of the LightGlue arms, 2000 keypoints, the ratio 0.8 and the score bars 0.1 and 0.2.
- `EngineTools { detect }` and `engineToolsOf(sift)`: sift.js's `detectSift`, imported at run time and checked to exist.
- `ratioMatches(a, nA, b, nB, ratio, dim)`: the mutual nearest neighbour pairs passing the ratio on L2 distances both ways (strictly below, compared as `sqrt(d1) < ratio * sqrt(d2)`: the squared ratio rounds 0.8 x 0.8 up and would let 4 against 5 pass), as `[ia, ib, ...]`; a frame with one keypoint has no second best, so the test passes. Throws `RangeError` on a buffer shorter than its count.
- `pairsAboveScore(out, nA, nB, bar)`: LightGlue's `matches0` pairs whose score is strictly above `bar`, in range only; throws when the model gave no scores (an export without `mscores0` cannot take a bar).
- `EngineLoaded { backend, tools, toolsMs, toolDownloads, lightGlue, failed, dispose }`: `tools` and `lightGlue` each hold the loaded value or why it failed.
- `loadEngine(backend, deps, loadModel?)`: imports sift.js and loads the LightGlue model (`loadSiftLightGlueModel`, from the Cache API when a checked copy is there). Never rejects: each failure is kept in the result.
- `runEngineArms(loaded, a, b, now, fresh)`: the five results, each size with its stage times and its raw matches.

## Stage timing

Every size of every arm carries `stages` (`StageTiming` in `bench-run.ts`): resize and grey, CLAHE per frame (null without), extraction per frame, keypoints per frame, matching and matches. The model load (`LoadTiming`: cache or network, read time, bytes, sha256 time, session time) and the session time (`initMs`) are on the first LightGlue arm of the pair that loaded it (the other arms of that pair have `initMs` 0); later pairs carry the note "loaded for an earlier pair". The photos' decode is timed by the worker core (`decodeMs`).

## Invariants and assumptions

- Grey pipeline: `resizeFrame` to the long edge, `toGrayBytes` (Rec. 601, rounded to whole levels), then CLAHE when the arm uses it, then 0..1 floats for sift.js. CLAHE thus runs on the same 8-bit grey an engine would see.
- No geometric check runs on the phone: every size's `sample` keeps both keypoint sets and the pairs, which `matchesInfo` (`bench-export.ts`) writes into the matches JSON.
- sift.js (Splat.js, MIT) is loaded at run time from the pinned jsDelivr commit, as `method-sift.ts` does; nothing is bundled.
- Tools failing to load errors all five arms; the model failing errors the four LightGlue arms while the nearest neighbour arm still runs; a model run failing is a size error on that front end's two arms.
- `failed` makes the worker load again on the next pair.

## Example

```ts
const loaded = await loadEngine("wasm", deps);
const results = await runEngineArms(loaded, frameA, frameB, now, true);
```

## Tests

- `engine-sift-arms.test.ts`: `runEngineArms` giving the five arms in order with their sizes, every stage recorded, the matches above each bar, the load and the session time reported once on the first pair, the load failures split between the arms and a failed model run kept as the LightGlue arms' size error, and the matches JSON carrying both keypoint sets at the computed size and the pairs of every arm and bar; `ratioMatches` dropping an ambiguous match, refusing a best exactly at the ratio (distances 4 and 5 at 0.8), passing a single candidate and refusing short buffers; `pairsAboveScore` strict at the bar and refusing an output without scores; `loadEngine` keeping the tools when the model fails, naming a missing export, loading everything and disposing quietly (one `session.release()`); `engineToolsOf` naming sift.js when `detectSift` is missing.
- `engine-sift-arms.property.test.ts`: `ratioMatches` equals the pair-by-pair definition on small random descriptors (ties common), and `pairsAboveScore` is monotone in the bar and stays in range.
