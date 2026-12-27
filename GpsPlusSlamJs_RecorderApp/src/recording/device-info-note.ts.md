# `recording/device-info-note.ts`

## Purpose

The recording's `device-info` note: once, right after `startSession`, one
`diagnostics/note` saying which device, browser, XR session and build made
the recording, and which URL flags it ran with. The build fields make a zip
without `session.json` still name its build.

## Public API

- `DEVICE_INFO_KIND`: `'device-info'`.
- `URL_PARAM_VALUE_ALLOW_LIST`: the parameters whose values are kept:
  `debug`, `anchors`, `mesh`, `mapSize`, `record`, `nocache`, `sentry-test`,
  `devWorldJumpM`, `devWorldJumpDeg`, `surveyPoints` (the flags the Recorder, the Tour Viewer
  and the framework read).
- `prefetchUaCh(navigator): UaChPrefetch`: starts the UA-CH
  `getHighEntropyValues(['model', 'platformVersion'])` read; `read()` is
  null until it resolves, and stays null without `userAgentData`, after a
  rejection or a throw.
- `describeUrlParams(search)`: `url:<name>` with the value for each allowed
  parameter (cut to 32 characters, the last one wins when repeated), and the
  other names comma-joined in `urlOtherParams` (at most 12, then `...`;
  null when none).
- `buildDeviceInfoDetail(inputs)`: the flat detail from plain inputs. Pure.
- `readLiveDeviceInfo({ renderer, uaCh, getBuildInfo, nowEpochMs })`: the
  note for the page as it stands; `renderer` is null in the no-AR mode.
- Types: `UaChPrefetch`, `DeviceInfoInputs` and `LiveDeviceInfoDeps`; the
  session, renderer and UA-CH shapes they use stay internal.

## The note's detail

- The framework device probe (`utils/perf-device`): `userAgent`,
  `devicePixelRatio`, `screenCss`, `screenDevice`, `canvasCss`,
  `canvasDevice` (each `WxH` or null), `hardwareConcurrency`,
  `deviceMemoryGb`, `gpuRenderer`, `gpuVendor`, `pointer`.
- UA-CH: `model`, `platformVersion`.
- XR: `xrEnabledFeatures` (`session.enabledFeatures` comma-joined),
  `xrDepthUsage`, `xrDepthFormat`, `xrFramebufferWidth`,
  `xrFramebufferHeight` (the base layer's) and `xrNativeFramebufferScale`
  (`XRWebGLLayer.getNativeFramebufferScaleFactor`). The recorder requests
  the default scale 1.0, and in XR three.js sizes the canvas to the
  framebuffer, so the framebuffer size is the size actually rendered.
- Build: `buildCommit`, `appVersion`, `libraryVersion`, `frameworkVersion`,
  `buildTime` (`getBuildInfo()`).
- URL: see `describeUrlParams`.

## Invariants and defensive measures

- **Every missing API reads as null**: no session, no base layer, no
  `enabledFeatures`, no depth, no UA-CH, no renderer.
- **UA-CH is prefetched at app init and never awaited.** A recording started
  before it resolved gets null model fields; a note written later could land
  after a short recording had ended.
- **Privacy**: only allowed flags keep values, so a campaign or click id, a
  QR payload or a token in the address never enters a recording; other
  names are kept, bounded in count and length.
- The caller (`recording-session-handlers.ts`) catches a throw, so a broken
  device API costs the note and not the recording.

## Example

```ts
const uaCh = prefetchUaCh(navigator); // at app init
// right after startSession:
store.dispatch(
  recordDiagnostic(
    readLiveDeviceInfo({
      renderer: getRenderer(),
      uaCh,
      getBuildInfo,
      nowEpochMs: () => Date.now(),
    })
  )
);
```

## Tests

- `device-info-note.test.ts`: the detail without a session and with a full
  one, a session with each field absent, the URL allow-list (values only for
  flags, cut values, bounded names, empty query), the UA-CH prefetch before
  and after a late resolve and without the API, and the live read without a
  renderer.
- `device-info-note.property.test.ts`: for any query, only allowed names
  keep a value, a value appears only where an allowed flag carried it, and
  the detail stays flat and bounded.
