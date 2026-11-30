# measure-worker-core.ts

## Purpose

What the measuring worker does with one request: decode both photos, cut and turn the squares of a rotation pair, run the ticked methods once with the photo test's settings, and answer with the results. The browser parts come in through `MeasureEnv`, so it runs in a unit test; `feature-match-measure.worker.ts` wires the real ones.

## Public API

- `MeasureEnv { decode, webgpu, build, now, kept, loadEngine? }`: the PNG decoder (`pngFrame`), the WebGPU probe of the worker (`webGpuProbe`; a dedicated worker has its own `navigator.gpu`), the method builder (`buildMethods(selection, deps, "worker")`), the clock and `kept` (`Map<string, Promise<MethodRunner | EngineLoaded>>`: the loaded methods by method id and the engine SIFT arms' load by `engineKeepId(backend)`, one map per worker); `loadEngine(backend)` loads the engine arms (`engine-sift-arms.ts`), absent where they are not offered.
- `measureMsOf(results)`: the time a pair took, in ms: for every size without an error, two extracts and one match (their medians). Downloads, session creation and failed sizes are left out, so it is the cost of one more pair; the end screen's estimate multiplies it.
- `handleMeasure(data, env, post)`: answers one message with progress lines and then `done` or `failed`. Never rejects: a throw outside the measuring (a post that cannot be sent) answers `failed` once more, and if that post throws too it is given up (the page's timeout ends the job).

## Invariants and defensive measures

- A message that fails `requestOf` but names a job id is answered `failed` ("malformed request"), so the page does not wait for it forever; one without a job is dropped.
- A photo that cannot be decoded answers `failed` ("a photo could not be decoded: ...").
- The settings are the photo test's protocol settings: `runSettings({ pair, backends: [], precisions: [], runs: 1 }, webgpu)`, so one run, no warm-up and the backend the probe allows; the settings line is the first progress line and goes into `done`.
- XFeat is always off in the worker (`xfeat: false`), whatever the request says.
- A rotation pair cuts A's centre square unturned and B's turned by `turn` (`rotationSquare`), as the PC side does.
- The photos are decoded one after the other and each decode is timed into `done.decodeMs`.
- **The engine SIFT arms** run after the ticked methods when the request has `engineSift`, on the backend the probe allows (WebGPU, else WASM); their five results are appended, their run time is added to `measureMs` (the load left out). Their load is kept like a model method's, beside one kept model method (logged "Engine SIFT arms: loading" and "Engine SIFT arms took N ms", worded apart from the pair's "done in" line); a load with any failure, or a pair where an arm failed, drops it so the next pair loads again; a pair without `engineSift` disposes it.
- Any throw after the decode answers `failed` with its text.
- **A method loads once per worker.** Its first load is kept in `kept`; later pairs reuse it with `initMs` 0 and the note "loaded for an earlier pair", and the per-pair dispose is a no-op. A phone log showed ALIKED + LightGlue spending about a second per pair building its ONNX sessions again.
- **At most one model method keeps its sessions, plus the engine arms.** A method that runs a model (it has a `backend`: ALIKED, SIFT + LightGlue, XFeat) disposes the other model methods' kept runners before it loads; sift.js and the engine arms' load stay. With the defaults (ALIKED and the engine arms ticked) both stay loaded across pairs, so neither rebuilds its sessions per pair, `load` shows on the first pair only and the estimate counts the measuring alone. Peak memory is then the ALIKED sessions plus the LightGlue sessions, about 110 MB of weights. What would reverse this: an out-of-memory crash or a WebGPU device loss in a phone log while both are kept; the arms would then go back to dropping the model method (and it them). Only the sessions are limited: the worker's fetch memo (`fetch-memo.ts`) keeps every fetched model's bytes for the worker's life, and a dispose may release its memory asynchronously (ALIKED's does), so the peak can exceed the largest model's sessions. Trade-off: with two model methods ticked, each pair builds both sessions again (the keeping only pays with one).
- **A wrapped method keeps its `backend`.** A failed load has no runner, so its result reports the backend the method asked for (`emptyResult` in `bench-run.ts`); the page restarts the worker only for a failure on WebGPU, so a lost `backend` (read as "-") would never restart it.
- A dispose that throws (a broken session) is swallowed: there is nothing more to free.
- **A failed load or pair drops the kept runner.** A load that rejects is forgotten, so the next pair tries again; a pair with a failed size disposes and drops that method's runner, so a broken session is loaded again for the next pair. A lost GPU device likely stays lost in this worker, so a new session would fail too: the page restarts the worker after a WebGPU error (`measure-queue.ts`). A method no longer built (unticked between pairs) has its kept runner disposed and dropped before the pair runs. A worker crash ends the worker and its map with it; the page's new worker loads afresh, so the crash count (`MAX_CRASHES`) is unaffected.

## Example

```ts
await handleMeasure(event.data, env, (answer) => self.postMessage(answer));
```

## Tests

`measure-worker-core.test.ts` (a fake decoder, probe and method): a pair measured with the photo test settings and posted, a rotation pair cut to centre squares with B turned, the load time left out of the measuring time, a decode failure, a malformed request with a job answered and one without dropped, and `measureMsOf` summing both extracts and the match of every size that ran; a method loaded once for two pairs and again with an empty kept map (`serveMeasureWorker` makes one per worker), a runner dropped after a failed pair, the kept runner of a method no longer built disposed, a failed load forgotten, a failed load reporting the backend asked for; one model method kept at a time beside SIFT; the engine arms appended after the bench results with the decode times, loaded once over two pairs on WASM, disposed when not asked for, loaded again after a failed load, and the engine kept beside one model method while two model methods still drop each other; a post that throws answered `failed`, every post throwing still resolving, and a dispose that throws swallowed. `measure-worker-core.property.test.ts`: over any run of good and failing pairs, loads are one plus one per failed pair before the last, and exactly the dropped runners are disposed; over any run of pairs with any model methods ticked, at most one model method stays kept, SIFT loads once, and every model load but the kept one is disposed.
