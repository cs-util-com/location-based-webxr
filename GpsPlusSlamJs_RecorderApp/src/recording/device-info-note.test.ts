/**
 * Why these tests matter: the device-info note is what tells a reader of a
 * zip which phone, browser, XR session and build made it. Each browser API
 * it reads can be absent, and a missing one must read as null rather than
 * break the note. The URL part is a privacy boundary: only the apps' own
 * flags keep their values.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import type { PerfDevice } from 'gps-plus-slam-app-framework/utils/perf-device';
import {
  DEVICE_INFO_KIND,
  buildDeviceInfoDetail,
  describeUrlParams,
  prefetchUaCh,
  readLiveDeviceInfo,
  type DeviceInfoInputs,
} from './device-info-note';

const DEVICE: PerfDevice = {
  userAgent: 'TestAgent/1.0',
  devicePixelRatio: 2.5,
  screenCss: { width: 412, height: 915 },
  screenDevice: { width: 1030, height: 2288 },
  canvasCss: null,
  canvasDevice: null,
  hardwareConcurrency: 8,
  deviceMemoryGb: null,
  gpuRenderer: null,
  gpuVendor: null,
  pointer: 'coarse',
};

const BUILD: BuildInfo = {
  commitHash: 'abc1234',
  appVersion: '1.2.3',
  libraryVersion: '4.5.6',
  frameworkVersion: '7.8.9',
  buildTime: '2026-01-01T00:00:00Z',
};

const inputs = (over: Partial<DeviceInfoInputs> = {}): DeviceInfoInputs => ({
  device: DEVICE,
  uaCh: null,
  xrSession: null,
  nativeFramebufferScale: null,
  build: BUILD,
  search: '',
  ...over,
});

describe('buildDeviceInfoDetail', () => {
  it('writes the probe, the build and null XR fields without a session', () => {
    const detail = buildDeviceInfoDetail(inputs());
    expect(detail).toMatchObject({
      userAgent: 'TestAgent/1.0',
      devicePixelRatio: 2.5,
      screenCss: '412x915',
      screenDevice: '1030x2288',
      canvasCss: null,
      hardwareConcurrency: 8,
      deviceMemoryGb: null,
      pointer: 'coarse',
      model: null,
      platformVersion: null,
      xrEnabledFeatures: null,
      xrDepthUsage: null,
      xrDepthFormat: null,
      xrFramebufferWidth: null,
      xrNativeFramebufferScale: null,
      buildCommit: 'abc1234',
      appVersion: '1.2.3',
      frameworkVersion: '7.8.9',
      urlOtherParams: null,
    });
    // Flat, as a diagnostics note must be.
    for (const value of Object.values(detail)) {
      expect(['string', 'number', 'boolean']).toContain(
        value === null ? 'boolean' : typeof value
      );
    }
  });

  it('writes the XR session features, depth and framebuffer', () => {
    const detail = buildDeviceInfoDetail(
      inputs({
        uaCh: { model: 'Pixel 9', platformVersion: '15.0.0' },
        xrSession: {
          enabledFeatures: ['local-floor', 'depth-sensing', 'camera-access'],
          depthUsage: 'cpu-optimized',
          depthDataFormat: 'luminance-alpha',
          renderState: {
            baseLayer: { framebufferWidth: 1080, framebufferHeight: 2400 },
          },
        },
        nativeFramebufferScale: 1,
      })
    );
    expect(detail).toMatchObject({
      model: 'Pixel 9',
      platformVersion: '15.0.0',
      xrEnabledFeatures: 'local-floor,depth-sensing,camera-access',
      xrDepthUsage: 'cpu-optimized',
      xrDepthFormat: 'luminance-alpha',
      xrFramebufferWidth: 1080,
      xrFramebufferHeight: 2400,
      xrNativeFramebufferScale: 1,
    });
  });

  it('reads a session without enabledFeatures, depth or a base layer as null', () => {
    const detail = buildDeviceInfoDetail(inputs({ xrSession: {} }));
    expect(detail).toMatchObject({
      xrEnabledFeatures: null,
      xrDepthUsage: null,
      xrDepthFormat: null,
      xrFramebufferWidth: null,
      xrFramebufferHeight: null,
    });
  });
});

describe('describeUrlParams', () => {
  it('keeps values only for the apps own flags, names only for the rest', () => {
    expect(
      describeUrlParams(
        '?debug=1&utm_source=mail&anchors=ab&gclid=XYZ123&qr=payload'
      )
    ).toEqual({
      'url:debug': '1',
      'url:anchors': 'ab',
      urlOtherParams: 'utm_source,gclid,qr',
    });
  });

  // Why: a recording made with survey points on screen was walked
  // differently; whoever reads it must be able to tell. The flag is all it
  // says about them.
  it('says that survey points were on', () => {
    expect(describeUrlParams('?surveyPoints=1')).toEqual({
      'url:surveyPoints': '1',
      urlOtherParams: null,
    });
  });

  it('never writes a value that is not on the allow-list', () => {
    const detail = describeUrlParams('?secret=hunter2&token=abc');
    expect(JSON.stringify(detail)).not.toContain('hunter2');
    expect(JSON.stringify(detail)).not.toContain('abc');
  });

  it('cuts long values and bounds the other names', () => {
    const many = Array.from({ length: 20 }, (_, i) => `p${i}=x`).join('&');
    const detail = describeUrlParams(`?debug=${'x'.repeat(100)}&${many}`);
    expect(detail['url:debug']).toHaveLength(32);
    const names = String(detail['urlOtherParams']).split(',');
    expect(names).toHaveLength(13);
    expect(names.at(-1)).toBe('...');
  });

  // Why: names are compared after the cut, so two long names that share
  // their first characters are one entry, not two identical ones.
  it('lists two long names that share their cut once', () => {
    const stem = 'n'.repeat(40);
    const detail = describeUrlParams(`?${stem}a=1&${stem}b=2`);
    expect(detail['urlOtherParams']).toBe('n'.repeat(32));
  });

  it('writes null for an empty query', () => {
    expect(describeUrlParams('')).toEqual({ urlOtherParams: null });
  });
});

describe('prefetchUaCh', () => {
  it('reads null until the values resolve, then the values', async () => {
    let resolve!: (v: { model: string; platformVersion: string }) => void;
    const getHighEntropyValues = vi.fn(
      () =>
        new Promise<{ model: string; platformVersion: string }>((r) => {
          resolve = r;
        })
    );
    const prefetch = prefetchUaCh({ userAgentData: { getHighEntropyValues } });
    expect(getHighEntropyValues).toHaveBeenCalledWith([
      'model',
      'platformVersion',
    ]);
    // A recording started before the resolve gets null, not a wait.
    expect(prefetch.read()).toBeNull();
    resolve({ model: 'Pixel 9', platformVersion: '15.0.0' });
    await Promise.resolve();
    expect(prefetch.read()).toEqual({
      model: 'Pixel 9',
      platformVersion: '15.0.0',
    });
  });

  it('reads null without userAgentData, after a rejection or a throw', async () => {
    expect(prefetchUaCh({}).read()).toBeNull();
    expect(prefetchUaCh(undefined).read()).toBeNull();
    const rejected = prefetchUaCh({
      userAgentData: {
        getHighEntropyValues: () => Promise.reject(new Error('denied')),
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(rejected.read()).toBeNull();
    const throwing = prefetchUaCh({
      userAgentData: {
        getHighEntropyValues: () => {
          throw new Error('sync');
        },
      },
    });
    expect(throwing.read()).toBeNull();
  });
});

describe('readLiveDeviceInfo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('writes a device-info note without a renderer (the no-AR mode)', () => {
    vi.stubGlobal('window', {
      screen: { width: 400, height: 800 },
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: false }),
    });
    const note = readLiveDeviceInfo({
      renderer: null,
      uaCh: { read: () => null },
      getBuildInfo: () => BUILD,
      nowEpochMs: () => 1_700_000_000_000,
    });
    expect(note.kind).toBe(DEVICE_INFO_KIND);
    expect(note.atMs).toBe(1_700_000_000_000);
    expect(note.detail).toMatchObject({
      buildCommit: 'abc1234',
      screenCss: '400x800',
      canvasCss: null,
      xrEnabledFeatures: null,
    });
  });
});
