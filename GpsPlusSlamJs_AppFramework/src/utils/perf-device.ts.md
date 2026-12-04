# perf-device.ts

## Purpose

The one device probe for perf reports and recording diagnostics: user agent, device pixel ratio, screen and canvas sizes in CSS and device pixels, core count, device memory, GPU renderer and vendor, pointer kind. Null wherever the browser hides a fact. Used by the OsmDemo perf log and the Recorder's `device-info` diagnostics note, so both describe a device with the same fields and the same null rules. Deep-import it from `gps-plus-slam-app-framework/utils/perf-device`; it is not in the `/utils` barrel.

## Public API

- `readPerfDevice(env)` returns a `PerfDevice` from a structural `PerfDeviceEnv` (navigator, screen, device pixel ratio, canvas, WebGL context, `matchMedia`), so it runs in node with fakes.
- `readBrowserDevice(canvas, gl)` is `readPerfDevice` on the current page. `canvas` and `gl` may be null (a page without a renderer).
- Types: `PerfDevice`, `PerfDeviceEnv`, `PerfDeviceGl` (the WebGL calls the probe makes; a `WebGLRenderingContext` fits it).

## Invariants and defensive measures

- **GPU names:** the unmasked renderer and vendor from `WEBGL_debug_renderer_info` when the browser offers it, else the masked `RENDERER` and `VENDOR`, else null. Every GL call is guarded, since the extension is absent in some browsers and a lost context throws.
- **Hidden values read as null:** `deviceMemory` outside Chromium, and a zero, negative or non-finite core count or memory.
- **Pixel ratio:** a non-positive or non-finite ratio reads as 1. Device sizes are the CSS sizes times the ratio, rounded.
- **Pointer kind:** `coarse`, `fine`, `none`, or `unknown` when `matchMedia` throws or is missing.
- Reads only; it never writes to the page or the context.

## Examples

```ts
import { readBrowserDevice } from 'gps-plus-slam-app-framework/utils/perf-device';

const device = readBrowserDevice(renderer.domElement, renderer.getContext());
```

## Tests

- `perf-device.test.ts`: the unmasked names, the masked fallback, a throwing context, hidden values, a zero core count, and the current page with no canvas and no context.
- `perf-device.property.test.ts`: never throws on any reported numbers; the pixel ratio stays positive and finite; counts are positive or null; device sizes are the CSS sizes scaled by the ratio.
