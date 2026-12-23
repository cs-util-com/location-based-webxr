# GpsPlusSlamJs_QrTrackingDemo

A standalone QR-tracking **debug/demo** app consuming
`gps-plus-slam-app-framework`. It carries the one check that proves marker
tracking works: a person on a device sees the axis overlay stay glued to a
printed code. The app runs on an Android phone with ARCore. Its Playwright test
drives the same page in a desktop browser with faked camera frames: it covers
the automated part of that check and does not replace it.

> **Live:** <https://gps.csutil.com/qr-demo/>

It needs WebXR immersive AR with depth sensing (Android Chrome). Without depth
sensing the app starts with a notice, but it cannot measure a code and so shows
no overlay. It is **GPS-free** and **level-file-free**: it casts no GPS vote and
only observes the framework's `qrDetected` slice.

## What it does

- Detects **any** printed QR (native `BarcodeDetector`).
- **Measures the QR's physical size from the depth map**, with no hand-authored
  `qr.physicalSizeM`. Each detection samples depth at the 4 corners + the
  centroid, unprojects to 3D, and feeds a robust running median
  (`estimateQrSizeFromDepth` + `createQrSizeAccumulator` from the framework).
- Solves the pose from the corner pixels with the framework's pure-JS planar PnP
  (depth supplies only the size) and glues a **3D axis** + a **semi-transparent
  cube** sized to the QR under `arWorldGroup`, so you can walk around and confirm
  they stay locked to the code.
- Shows the running median (cm), sample count, spread (mm), and lifecycle stage
  in a HUD: measure a freshly printed QR, then check it against a tape measure.
- Shows the fused pose (the joint rotation over several detections) and the
  code's **motion mode** - still, moving, turning, or both, with its speeds and
  a colour per mode - plus a ~2 s trail of the code's path, so a hand-held code
  can be told from a fixed one (the framework's QR motion detector).
- Debug flag `?qrperf=1` (plus `&baseline=1`, or `?qrperf=zxing`) shows
  per-stage capture/decode timings and a same-frame comparison with zxing-wasm;
  see `src/qrperf/*.md`. The zxing binary it loads is attributed in
  `THIRD_PARTY_NOTICES.md`, and its licences are served with the app's other
  libraries' in `third-party-licenses/`.

## Architecture

- **Tested pure logic** (`src/*.ts` + colocated `*.test.ts`), among it
  `capability`, `hud-view`, `demo-store`, `demo-controller`, `seams`.
- **Shared debug overlay**: the axis+cube view is the framework's
  `gps-plus-slam-app-framework/ar/qr/qr-debug-view` (the same one the Recorder
  renders), imported by `main.ts`. It is NOT a local module, so the demo and
  Recorder cannot drift apart in how a detected QR is visualized.
- **`main.ts`**: glue only (capability gate, boot, then per frame `offerFrame`
  and the HUD). Verified via the faked Playwright e2e and manually on a device.
- **`seams.ts`**: the device boundary. The PROD frame/depth source uses the
  framework's public image/depth capture callbacks and is the on-device-verified
  layer, while the e2e swaps a deterministic fake in via `window.__qrDemoSeams`.

## Develop / test

```bash
cd GpsPlusSlamJs_QrTrackingDemo   # from the repository root
pnpm test            # full gate: format + lint + checks + typecheck + unit + e2e
pnpm run test:unit   # vitest unit tests only
pnpm run test:e2e    # Playwright e2e only
pnpm dev             # run on a device (port 5185) for the manual check
```

Never call `vitest` or `playwright` directly; use the pnpm scripts.
