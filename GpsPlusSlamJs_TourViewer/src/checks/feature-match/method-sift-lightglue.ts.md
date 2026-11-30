# method-sift-lightglue.ts

## Purpose

A bench method: SIFT keypoints from the plain-JS sift.js matched by LightGlue, COLMAP's `sift-lightglue.onnx` export run by onnxruntime-web on WebGPU or WASM. Used by the benchmark (unticked by default, `#m-siftlg`) and by the speed test.

## Public API

- `SIFT_LIGHTGLUE_PATH` (`/api/model/sift-lightglue-3.13.0.onnx`, the site worker's mirror of the COLMAP 3.13.0 release asset, 45,806,253 bytes) and `SIFT_LIGHTGLUE_SHA256`. Keypoints per frame default to 512. The option `place` (`main thread` by default, or `worker`) names where its SIFT half runs in the note (`sift.js, worker`).
- `sha256Hex(bytes)`: lower-case hex via `crypto.subtle`.
- `loadSiftLightGlueModel(backend, deps, { modelUrl?, sha256? })` -> `{ ort, session, load, downloads, notes }`: loads the ORT runtime, reads the model through `cachedModelBytes` (`model-cache.ts`: the Cache API when a copy there passes the sha256 check, else the network, by default the mirror route on the page's origin, then stored), checks its sha256 before any session is created (an error names the URL and both hashes), and creates the session. `load` (`LoadTiming`) says cache or network, the read time, the bytes, the hash time and the session time; `notes` what went wrong with the cache.
- `runSiftLightGlue(model, a, b)` -> `{ matches0, mscores0 | null }`: one model run on two frames with keypoints; `mscores0` is null when the export has no second output. Throws when there is no `matches0`.
- `siftLightGlueMethod(backend, deps, { modelUrl?, sha256?, maxFeatures? })`: a `BenchMethod` with `backend` set to the one asked for. `init()` loads sift.js and the model (`loadSiftLightGlueModel`); `initMs` is the session time, and a note gives where the model came from and the read and hash times (neither in init). `extract` runs sift.js on the main thread and converts with `sift-lightglue-io.ts`; `match` feeds both frames and reads `matches0` (int64, -1 for none). A frame with no keypoints gives no matches without running the model.

## Invariants and assumptions

- The model is fetched only from the same origin: GitHub release downloads send no CORS headers, and Cloudflare static assets are limited to 25 MiB.
- Licences: LightGlue Apache-2.0, COLMAP BSD-3. Nothing of it is bundled; the page loads it at run time.
- Production code stays dependency-free: onnxruntime-web comes from the pinned jsDelivr URL of `method-aliked.ts`.

## Example

```ts
const m = siftLightGlueMethod("wasm", browserDeps, { maxFeatures: 1024 });
const runner = await m.init();
```

## Tests

`method-sift-lightglue.test.ts` with a fake runtime: the hash check, the ten inputs and the matches kept, a wrong sha256 refused before any session, no model run for an empty frame, and the empty-input digest; `loadSiftLightGlueModel` with a fake Cache API fetching once and reading the second load from the cache, and `runSiftLightGlue` returning both outputs (null scores without a second one).
