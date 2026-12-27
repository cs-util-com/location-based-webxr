/**
 * The recording's `device-info` note: once, right after `startSession`, one
 * `diagnostics/note` that says which device, browser, XR session and build
 * made the recording, and which URL flags it ran with. A zip read on its own
 * (without `session.json`) still names its build.
 *
 * The note is built from plain inputs (`buildDeviceInfoDetail`), so each
 * missing API is testable; `readLiveDeviceInfo` gathers them on the page.
 *
 * @see device-info-note.ts.md
 */

import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import type { BuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import {
  readBrowserDevice,
  type PerfDevice,
  type PerfDeviceGl,
} from 'gps-plus-slam-app-framework/utils/perf-device';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('DeviceInfo');

export const DEVICE_INFO_KIND = 'device-info';

/**
 * URL parameters whose VALUES the note keeps: the flags the Recorder, the
 * Tour Viewer and the framework read. Every other parameter is kept by name
 * only, so a campaign or click id, or a payload, never enters a recording.
 */
export const URL_PARAM_VALUE_ALLOW_LIST: ReadonlySet<string> = new Set([
  'debug',
  'anchors',
  'mesh',
  'mapSize',
  'record',
  'nocache',
  'sentry-test',
  'devWorldJumpM',
  'devWorldJumpDeg',
  'surveyPoints',
]);
/** An allowed value longer than this is cut; a flag value is short. */
const MAX_PARAM_VALUE_CHARS = 32;
/** At most this many other parameter names, each at most this long. */
const MAX_OTHER_PARAM_NAMES = 12;
const MAX_PARAM_NAME_CHARS = 32;

type DetailFields = Record<string, number | string | boolean | null>;

/** The UA-CH high-entropy values the note keeps. */
interface UaChValues {
  readonly model: string | null;
  readonly platformVersion: string | null;
}

/** `navigator.userAgentData`, where the browser has it. */
interface UaChSource {
  readonly userAgentData?: {
    readonly getHighEntropyValues?: (
      hints: readonly string[]
    ) => Promise<{ model?: unknown; platformVersion?: unknown }>;
  };
}

/** A UA-CH read started early; `read()` is null until it has resolved. */
export interface UaChPrefetch {
  read(): UaChValues | null;
}

const stringOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/**
 * Starts the UA-CH read at app init. The call is async, and a recording
 * that started before it resolved gets null fields rather than waiting:
 * a note written later would land after a short recording ended.
 */
export function prefetchUaCh(nav: unknown): UaChPrefetch {
  let values: UaChValues | null = null;
  const getValues = (nav as UaChSource | null | undefined)?.userAgentData
    ?.getHighEntropyValues;
  if (typeof getValues === 'function') {
    try {
      getValues
        .call((nav as UaChSource).userAgentData, ['model', 'platformVersion'])
        .then(
          (result) => {
            values = {
              model: stringOrNull(result?.model),
              platformVersion: stringOrNull(result?.platformVersion),
            };
          },
          (err: unknown) => log.warn('UA-CH values unavailable:', err)
        );
    } catch (err) {
      log.warn('UA-CH values unavailable:', err);
    }
  }
  return { read: () => values };
}

/** The part of an `XRSession` the note reads. */
interface XrSessionLike {
  readonly enabledFeatures?: readonly string[] | null;
  readonly depthUsage?: string | null;
  readonly depthDataFormat?: string | null;
  readonly renderState?: {
    readonly baseLayer?: {
      readonly framebufferWidth?: number;
      readonly framebufferHeight?: number;
    } | null;
  } | null;
}

export interface DeviceInfoInputs {
  readonly device: PerfDevice;
  readonly uaCh: UaChValues | null;
  /** The live XR session, or null (no-AR mode, or no session yet). */
  readonly xrSession: XrSessionLike | null;
  /** `XRWebGLLayer.getNativeFramebufferScaleFactor(session)`, or null. */
  readonly nativeFramebufferScale: number | null;
  readonly build: BuildInfo;
  /** `location.search`. */
  readonly search: string;
}

const size = (s: PerfDevice['screenCss']): string | null =>
  s === null ? null : `${s.width}x${s.height}`;

const finiteOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * The URL's parameters: `url:<name>` with its value for each allowed
 * parameter, and the other names in `urlOtherParams` (null when none).
 */
export function describeUrlParams(search: string): DetailFields {
  const fields: DetailFields = {};
  const others: string[] = [];
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { urlOtherParams: null };
  }
  for (const [name, value] of params) {
    if (URL_PARAM_VALUE_ALLOW_LIST.has(name)) {
      fields[`url:${name}`] = value.slice(0, MAX_PARAM_VALUE_CHARS);
    } else {
      // Compared after the cut, so two long names sharing their first
      // characters are listed once.
      const cut = name.slice(0, MAX_PARAM_NAME_CHARS);
      if (!others.includes(cut)) others.push(cut);
    }
  }
  const kept = others.slice(0, MAX_OTHER_PARAM_NAMES);
  if (others.length > kept.length) kept.push('...');
  return { ...fields, urlOtherParams: kept.length ? kept.join(',') : null };
}

function xrFields(
  session: XrSessionLike | null,
  nativeFramebufferScale: number | null
): DetailFields {
  const features = session?.enabledFeatures;
  const layer = session?.renderState?.baseLayer ?? null;
  return {
    xrEnabledFeatures: Array.isArray(features) ? features.join(',') : null,
    xrDepthUsage: stringOrNull(session?.depthUsage),
    xrDepthFormat: stringOrNull(session?.depthDataFormat),
    xrFramebufferWidth: finiteOrNull(layer?.framebufferWidth),
    xrFramebufferHeight: finiteOrNull(layer?.framebufferHeight),
    xrNativeFramebufferScale: finiteOrNull(nativeFramebufferScale),
  };
}

/** The note's flat detail, from plain inputs. Pure. */
export function buildDeviceInfoDetail(inputs: DeviceInfoInputs): DetailFields {
  const { device, uaCh, build } = inputs;
  return {
    userAgent: device.userAgent,
    devicePixelRatio: device.devicePixelRatio,
    screenCss: size(device.screenCss),
    screenDevice: size(device.screenDevice),
    canvasCss: size(device.canvasCss),
    canvasDevice: size(device.canvasDevice),
    hardwareConcurrency: device.hardwareConcurrency,
    deviceMemoryGb: device.deviceMemoryGb,
    gpuRenderer: device.gpuRenderer,
    gpuVendor: device.gpuVendor,
    pointer: device.pointer,
    model: uaCh?.model ?? null,
    platformVersion: uaCh?.platformVersion ?? null,
    ...xrFields(inputs.xrSession, inputs.nativeFramebufferScale),
    buildCommit: build.commitHash,
    appVersion: build.appVersion,
    libraryVersion: build.libraryVersion,
    frameworkVersion: build.frameworkVersion,
    buildTime: build.buildTime,
    ...describeUrlParams(inputs.search),
  };
}

/** The renderer parts `readLiveDeviceInfo` reads (three.js `WebGLRenderer`). */
interface DeviceInfoRendererLike {
  readonly domElement: HTMLCanvasElement;
  getContext(): PerfDeviceGl;
  readonly xr: { getSession(): XrSessionLike | null };
}

export interface LiveDeviceInfoDeps {
  /** The renderer, or null in the no-AR mode. */
  readonly renderer: DeviceInfoRendererLike | null;
  readonly uaCh: UaChPrefetch;
  readonly getBuildInfo: () => BuildInfo;
  readonly nowEpochMs: () => number;
}

function nativeScaleOf(session: XrSessionLike | null): number | null {
  const layerClass = (
    globalThis as {
      XRWebGLLayer?: {
        getNativeFramebufferScaleFactor?: (s: unknown) => number;
      };
    }
  ).XRWebGLLayer;
  if (session === null || !layerClass?.getNativeFramebufferScaleFactor) {
    return null;
  }
  return layerClass.getNativeFramebufferScaleFactor(session);
}

/** The note for this page as it stands now. */
export function readLiveDeviceInfo(deps: LiveDeviceInfoDeps): DiagnosticNote {
  const { renderer } = deps;
  const xrSession = renderer?.xr.getSession() ?? null;
  return {
    kind: DEVICE_INFO_KIND,
    atMs: deps.nowEpochMs(),
    detail: buildDeviceInfoDetail({
      device: readBrowserDevice(
        renderer?.domElement ?? null,
        renderer?.getContext() ?? null
      ),
      uaCh: deps.uaCh.read(),
      xrSession,
      nativeFramebufferScale: nativeScaleOf(xrSession),
      build: deps.getBuildInfo(),
      search: globalThis.location?.search ?? '',
    }),
  };
}
