# `qr-detected-slice.ts`

## Purpose

Framework-level Redux slice that stores **what was detected, where, in 3D**, keyed by decoded payload — the decoupling seam between detection and the rest of the app. Overlay / trigger / AR-anchor consumers subscribe to this slice **independently of the GPS fusion**. Realizes Note 3 of [2026-06-15-1219-qr-tracking-generalization-overlay-and-north-followup.md](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-06-15-1219-qr-tracking-generalization-overlay-and-north-followup.md).

## Public API

- **State** `QrDetectedState = { maxHistory, frameEpoch?, markers: Record<payload, QrMarkerState> }`.
  - `QrMarkerState = { text, detections: QrDetectionEntry[] (ring, oldest→newest), size: QrSizeEstimate }`.
  - `QrDetectionEntry = { text, qrPoseWorld, qrPoseInCamera, reprojectionErrorPx, timestamp, corners?, cameraPose?, projectionMatrix?, imageWidth?, imageHeight?, intrinsics?, frameEpoch?, orderSource? }` — deliberately detection-agnostic (Note 1: generalizes to object detection). The trailing **RAW** fields (`corners…imageHeight`) are decision **D-A** of the recorder live-QR plan: the authoritative, algorithm-agnostic detector output from which size + pose are **derived on read**. They are **optional during the D-A-2 transition** (the demo still records the solved pose); once the producer dispatches raw-only (WS-3) the solved `qrPoseWorld`/`qrPoseInCamera`/`reprojectionErrorPx` are dropped and the raw fields become required. See [2026-06-17-1914-recorder-live-qr-detection-recording-plan.md](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-06-17-1914-recorder-live-qr-detection-recording-plan.md).
  - `QrSizeEstimate = { status: 'unknown'|'measuring'|'estimated', estimateM, sampleCount, spreadM }` — the Note 3 size lifecycle.
- **Actions**: `recordQrDetection(entry)`, `recordQrSizeEstimate({ text, estimate })`, `pruneQrDetections({ text, count })`, `clearQrMarker({ text })`, `clearAllQrMarkers()`, `setQrMaxHistory(n)`, `qrFrameChanged()`.
- **Frame epoch** (M3b b2, QR near-frontal pose plan §16 #4, §19): `state.frameEpoch` (absent = 0) counts odometry-frame changes; `recordQrDetection` STAMPS each entry's `frameEpoch` from it (a payload value is ignored, so a replay reproduces the live partition). `isQrFrameChangeAction(type)` names what moves it: the recorded `gpsData/odometryTrackingRestarted` and `gpsData/arLoopClosureDetected` (`SEGMENTING_ACTION_TYPES`, so recordings that CONTAIN them replay it), the session's `clearLastRestartedPayload` (dispatched after a restart into the store its phase subscription watches; matched by the action creator's `type`, never a literal), and `qrFrameChanged()` for apps with neither. **Which apps deliver a signal** (QR near-frontal pose plan §22, §24): the TourViewer does (its AR store is the tracking store); the recorder does since the rebind fix (the session's phase subscription moves with a store rebind, plan §24; `2026-07-11-1811-tracking-rebind-dormant-phase-subscription-followup.md`, resolved); the QR demo dispatches `qrFrameChanged()` from its `onFrameChanged` hook (b5). One restart may arrive as two of these; the epoch then moves twice with no detection in between, which partitions the detections the same way - but epoch NUMBERS are not comparable between a live run and its replay (which lacks the `tracking/*` actions). Clearing markers does not move it.
- **Reducer**: `qrDetectedReducer`. On the framework's `resetSlamAppState` it returns a fresh slice that keeps `maxHistory` (no markers, frame epoch 0), so an app that keeps this slice across a reset keeps the cap it set once at build.
- **Selectors**: `selectQrMarkers`, `selectQrMarker(state, text)`, `selectLatestQrDetection(state, text)`, `selectQrSize(state, text)`, `selectResolvedQrSizeM(state, text)` — over the minimal `RootWithQrDetected` shape.
  - `selectResolvedQrSizeM` returns the running-median `estimateM` once the size lifecycle is `'estimated'`, else `null`. It is the **vote bridge** (framework-wiring-options Part B, Option a): an app injects it as the QR controller's `resolveSizeM` — `resolveSizeM: (text) => selectResolvedQrSizeM(store.getState(), text)` — so a measured size drives the high-weight vote the moment it converges, without the `ar` controller importing this slice (which would close the `ar → state` cycle).
- **`selectQrFusedEntries(state, text)`** (M3b b3): the marker's detections of the CURRENT frame epoch as fused-window entries (`qr-fused-pose.ts`), oldest first - `intrinsics` from the entry (preferred) or derived from `projectionMatrix` + image size, `rawPose` from `qrPoseWorld` (null for a raw entry), `orderSource` when the entry has one (plan §54-§55; `selectQrRawObservations` keeps it too); entries without corners, camera pose or intrinsics are left out. After a frame change it is empty until the code is seen again (older epochs live in another frame). Cached per detections ARRAY and epoch (a `WeakMap`), so the same array comes back until a new detection arrives or the frame changes - the fused tracker caches on that identity and consumers read it on hot paths. `recordQrSizeEstimate` keeps the detections array for this reason.
- **Derived helper**: `medianQrPosition(entries)` → robust per-axis median world position (or `null`).
- **Pose-stability selectors** (sliding-window stabilization, see [2026-06-16-0858-qr-pose-stabilization-sliding-window-followup.md](../../../../gps-plus-slam/GpsPlusSlamJs_Docs/docs/2026-06-16-0858-qr-pose-stabilization-sliding-window-followup.md)):
  - `selectQrPoseStability(state, text, options?)` → `QrPoseStability` (`unknown | measuring | stable` + filtered pose + spreads), derived from the raw ring buffer via `ar/qr/qr-pose-aggregation.evaluateQrPoseStability`. Surfaces the lifecycle for the HUD, mirroring the size lifecycle's shape — but **derived, not stored** (the detections are the source of truth, unlike depth-measured size).
  - `selectStableQrPose(state, text, options?)` → `Pose | null`: the filtered pose **only** once `stable`, else `null`. The pose analogue of `selectResolvedQrSizeM` — the `resolveStablePose` bridge an app injects into the QR controller / demo (`resolveStablePose: (text) => selectStableQrPose(store.getState(), text)`) so the high-weight vote / smooth overlay consume the converged pose, never the raw latest one, without `ar` importing the slice. The TourViewer and the QR demo now use the FUSED pose instead (`createFusedQrPoseSource` over `selectQrFusedEntries`, QR near-frontal pose plan §60); the recorder still uses this until b6.
- **Derive-on-read selectors (decision D-A)**:
  - `selectSolvedQrPose(state, text, deps)` → `Pose | null`. Maps the marker's RAW observations (`toRawObservation` guard — skips solved-only transitional entries) and delegates to `ar/qr/qr-derived-pose.deriveSolvedQrPose`: accumulate size over the history against the injected `deps.resolveDepthAt` (the as-of depth join), then PnP-solve the latest. Runs identically live and on replay (only `resolveDepthAt` differs). Replaces the once-stored solved pose with a re-testable derivation. See [`qr-derived-pose.ts.md`](../ar/qr/qr-derived-pose.ts.md).
  - `selectDerivedQrPlacement(state, text, deps)` → `DerivedQrPlacement | null` (`{ pose, sizeM }`). Same derivation, but returns the solved pose AND the metric size that solved it in one history pass — the stateless full-replay variant (used for one-off / re-test derivation).
  - `selectQrRawObservations(state, text)` → `RawQrObservation[]` (oldest→newest, `toRawObservation`-guarded). The shared entry→observation mapping; exposed so a **stateful** consumer (the recorder's `qr-debug-controller`) can feed raw observations to `ar/createIncrementalQrPlacement` without re-implementing the guard. The recorder viz uses the incremental deriver (O(1)/detection), NOT `selectDerivedQrPlacement` (O(history)/call), to avoid the framerate regression — see the perf-degradation follow-up.
- **Constant**: `DEFAULT_QR_MAX_HISTORY = 32` (framework-wide default; a consumer that wants longer live trails calls `setQrMaxHistory(n)` itself — e.g. the Recorder sets 100).

## Invariants & assumptions

- **Bounded**: every marker's `detections` length is `≤ maxHistory` after any dispatch sequence (`recordQrDetection` caps; `setQrMaxHistory` re-trims existing markers). This is the no-leak guarantee a naive overlay relies on.
- **Newest-last**: the last array element is the most recent detection — `selectLatestQrDetection` is the natural overlay-persistence source (keep the last pose across detection misses; don't flicker).
- **Payload identity**: two physically-distinct markers sharing a payload merge by design; a moving marker with one payload accumulates a motion path (desired).
- **Readonly-tuple safety**: reducers return fresh state instead of mutating the immer draft, because `Pose` carries readonly `Vector3`/`Quaternion` tuples that `WritableDraft` rejects (same pattern as `tracking-slice.originReset`).
- **Opt-in**: not a built-in of `createSlamAppStore`; apps wire it via `extraReducers: { qrDetected: qrDetectedReducer }`. Framework consumers that never detect anything pay nothing.

## Examples

```ts
const store = createSlamAppStore({
  storageBackend,
  extraReducers: { qrDetected: qrDetectedReducer },
});
store.dispatch(
  recordQrDetection({
    text: 'https://x/y',
    qrPoseWorld,
    qrPoseInCamera,
    reprojectionErrorPx,
    timestamp: Date.now(),
  })
);
const latest = selectLatestQrDetection(store.getState(), 'https://x/y');
```

## Tests

- `qr-detected-slice.test.ts` — marker creation, payload keying, ring cap + re-trim, prune, size lifecycle, clears, readonly-Pose survival; the frame epoch (stamping, each frame-change action, a payload epoch ignored, deterministic stamping, a live stream and its replay partition alike, the real tracking action through a store holding both slices, a missing epoch as 0, clears keep it); `selectQrFusedEntries` (both entry kinds, skipping, same array until a detection, own intrinsics over the projection, the order source handed on, only the current epoch, the array kept through a size estimate). The reset keeps `maxHistory` and clears the markers and the frame epoch.
- `qr-detected-slice.property.test.ts` — ring buffer never exceeds `maxHistory` and latest-is-newest for arbitrary interleavings; `medianQrPosition` robustness; every entry's `frameEpoch` equals the count of frame changes dispatched before it.
