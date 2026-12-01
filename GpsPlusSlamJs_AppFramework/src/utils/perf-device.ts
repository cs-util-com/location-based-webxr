/**
 * The device facts a perf report or a recording carries: user agent, pixel
 * ratio, screen and canvas sizes, cores, memory, GPU names and pointer kind,
 * null wherever the browser hides one.
 *
 * WHY IT IS IN THE FRAMEWORK. Both the OsmDemo perf log and the Recorder's
 * diagnostics notes describe the device a measurement came from; one probe
 * keeps their fields and their null rules the same.
 *
 * `readPerfDevice` reads a structural environment so it runs in node with
 * fakes; `readBrowserDevice` is that probe on the current page.
 *
 * @see perf-device.ts.md
 */

/** A width and height, in CSS or device pixels as the field name says. */
interface PerfDeviceSize {
  readonly width: number;
  readonly height: number;
}

/** What the page can learn about the device, null where it is hidden. */
export interface PerfDevice {
  readonly userAgent: string;
  readonly devicePixelRatio: number;
  readonly screenCss: PerfDeviceSize | null;
  readonly screenDevice: PerfDeviceSize | null;
  readonly canvasCss: PerfDeviceSize | null;
  readonly canvasDevice: PerfDeviceSize | null;
  readonly hardwareConcurrency: number | null;
  readonly deviceMemoryGb: number | null;
  readonly gpuRenderer: string | null;
  readonly gpuVendor: string | null;
  readonly pointer: 'coarse' | 'fine' | 'none' | 'unknown';
}

/** The WebGL calls the probe makes, structurally (a fake in unit tests). */
export interface PerfDeviceGl {
  readonly RENDERER: number;
  readonly VENDOR: number;
  getExtension(name: string): unknown;
  getParameter(parameter: number): unknown;
}

/** What the device probe reads, structurally, so it runs in node. */
export interface PerfDeviceEnv {
  readonly navigator: {
    readonly userAgent: string;
    readonly hardwareConcurrency?: number | undefined;
    /** Chromium only: `navigator.deviceMemory` in GB. */
    readonly deviceMemory?: number | undefined;
  };
  readonly screen: { readonly width: number; readonly height: number } | null;
  readonly devicePixelRatio: number;
  readonly canvas: {
    readonly clientWidth: number;
    readonly clientHeight: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly gl: PerfDeviceGl | null;
  readonly matchMedia: (query: string) => { readonly matches: boolean };
}

const positive = (value: number | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;

const scaled = (
  css: PerfDeviceSize | null,
  ratio: number
): PerfDeviceSize | null =>
  css === null
    ? null
    : {
        width: Math.round(css.width * ratio),
        height: Math.round(css.height * ratio),
      };

/** `WEBGL_debug_renderer_info`'s constants, unchecked until read. */
interface DebugRendererInfo {
  readonly UNMASKED_RENDERER_WEBGL?: unknown;
  readonly UNMASKED_VENDOR_WEBGL?: unknown;
}

/** A GL string, or null when the context refuses or returns another type. */
function glString(gl: PerfDeviceGl, parameter: number): string | null {
  try {
    const value = gl.getParameter(parameter);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

function gpuNames(gl: PerfDeviceGl | null): {
  renderer: string | null;
  vendor: string | null;
} {
  if (gl === null) return { renderer: null, vendor: null };
  let ext: DebugRendererInfo | null;
  try {
    ext = gl.getExtension(
      'WEBGL_debug_renderer_info'
    ) as DebugRendererInfo | null;
  } catch {
    ext = null;
  }
  const unmasked = (key: unknown, masked: number): string | null =>
    (typeof key === 'number' ? glString(gl, key) : null) ??
    glString(gl, masked);
  return {
    renderer: unmasked(ext?.UNMASKED_RENDERER_WEBGL, gl.RENDERER),
    vendor: unmasked(ext?.UNMASKED_VENDOR_WEBGL, gl.VENDOR),
  };
}

function pointerKind(
  matchMedia: PerfDeviceEnv['matchMedia']
): PerfDevice['pointer'] {
  try {
    if (matchMedia('(pointer: coarse)').matches) return 'coarse';
    if (matchMedia('(pointer: fine)').matches) return 'fine';
    return 'none';
  } catch {
    return 'unknown';
  }
}

/** The device facts; null wherever the browser hides one. */
export function readPerfDevice(env: PerfDeviceEnv): PerfDevice {
  const ratio = positive(env.devicePixelRatio) ?? 1;
  const screenCss =
    env.screen === null
      ? null
      : { width: env.screen.width, height: env.screen.height };
  const gpu = gpuNames(env.gl);
  return {
    userAgent: env.navigator.userAgent,
    devicePixelRatio: ratio,
    screenCss,
    screenDevice: scaled(screenCss, ratio),
    canvasCss:
      env.canvas === null
        ? null
        : { width: env.canvas.clientWidth, height: env.canvas.clientHeight },
    canvasDevice:
      env.canvas === null
        ? null
        : { width: env.canvas.width, height: env.canvas.height },
    hardwareConcurrency: positive(env.navigator.hardwareConcurrency),
    deviceMemoryGb: positive(env.navigator.deviceMemory),
    gpuRenderer: gpu.renderer,
    gpuVendor: gpu.vendor,
    pointer: pointerKind(env.matchMedia),
  };
}

/**
 * `readPerfDevice` on this page: the browser's navigator, screen and
 * pointer, with the 3D view's canvas and WebGL context (either may be null,
 * as in a page without a renderer).
 */
export function readBrowserDevice(
  canvas: HTMLCanvasElement | null,
  gl: PerfDeviceGl | null
): PerfDevice {
  return readPerfDevice({
    navigator,
    screen: window.screen,
    devicePixelRatio: window.devicePixelRatio,
    canvas,
    gl,
    matchMedia: (query) => window.matchMedia(query),
  });
}
