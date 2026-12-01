// @vitest-environment jsdom
/**
 * Why these tests matter: the device probe is what a perf report or a
 * recording's diagnostics say about the phone a measurement came from. A
 * browser hides some facts and a lost WebGL context throws; the probe must
 * still answer, with null where a fact is hidden, never fail the report.
 *
 * @see perf-device.ts.md
 */
import { describe, expect, it } from 'vitest';

import {
  readBrowserDevice,
  readPerfDevice,
  type PerfDeviceEnv,
} from './perf-device.js';

function env(overrides: Partial<PerfDeviceEnv> = {}): PerfDeviceEnv {
  return {
    navigator: {
      userAgent: 'UA',
      hardwareConcurrency: 8,
      deviceMemory: 4,
    },
    screen: { width: 400, height: 800 },
    devicePixelRatio: 2.5,
    canvas: { clientWidth: 400, clientHeight: 600, width: 1000, height: 1500 },
    gl: {
      RENDERER: 1,
      VENDOR: 2,
      getExtension: () => ({
        UNMASKED_RENDERER_WEBGL: 10,
        UNMASKED_VENDOR_WEBGL: 11,
      }),
      getParameter: (p: number) =>
        p === 10 ? 'Real GPU' : p === 11 ? 'Real Vendor' : 'Masked',
    },
    matchMedia: (query) => ({ matches: query === '(pointer: coarse)' }),
    ...overrides,
  };
}

describe('readPerfDevice', () => {
  it('reads the device, the unmasked GPU and the pointer kind', () => {
    expect(readPerfDevice(env())).toEqual({
      userAgent: 'UA',
      devicePixelRatio: 2.5,
      screenCss: { width: 400, height: 800 },
      screenDevice: { width: 1000, height: 2000 },
      canvasCss: { width: 400, height: 600 },
      canvasDevice: { width: 1000, height: 1500 },
      hardwareConcurrency: 8,
      deviceMemoryGb: 4,
      gpuRenderer: 'Real GPU',
      gpuVendor: 'Real Vendor',
      pointer: 'coarse',
    });
  });

  // The debug extension is absent in some browsers and may throw in others;
  // the report must still be built, with the masked names or none.
  it('falls back to the masked names, and to null when WebGL throws', () => {
    const masked = readPerfDevice(
      env({ gl: { ...env().gl!, getExtension: () => null } })
    );
    expect(masked.gpuRenderer).toBe('Masked');
    const broken = readPerfDevice(
      env({
        gl: {
          RENDERER: 1,
          VENDOR: 2,
          getExtension: () => {
            throw new Error('lost');
          },
          getParameter: () => {
            throw new Error('lost');
          },
        },
      })
    );
    expect(broken.gpuRenderer).toBeNull();
    expect(broken.gpuVendor).toBeNull();
  });

  it('reads what a browser hides as null', () => {
    const device = readPerfDevice(
      env({
        navigator: { userAgent: 'UA' },
        gl: null,
        canvas: null,
        matchMedia: () => ({ matches: false }),
      })
    );
    expect(device.hardwareConcurrency).toBeNull();
    expect(device.deviceMemoryGb).toBeNull();
    expect(device.gpuRenderer).toBeNull();
    expect(device.canvasCss).toBeNull();
    expect(device.pointer).toBe('none');
  });

  it('reads a zero core count as hidden', () => {
    const device = readPerfDevice(
      env({ navigator: { userAgent: 'UA', hardwareConcurrency: 0 } })
    );
    expect(device.hardwareConcurrency).toBeNull();
  });

  // A page without a renderer (the Recorder's no-AR mode) still has a
  // device to describe; jsdom has no matchMedia, as some embedded views lack
  // it, so the pointer kind reads as unknown instead of throwing.
  it('reads the current page without a canvas or a WebGL context', () => {
    const device = readBrowserDevice(null, null);
    expect(device.userAgent).toBe(navigator.userAgent);
    expect(device.canvasCss).toBeNull();
    expect(device.gpuRenderer).toBeNull();
    expect(device.pointer).toBe('unknown');
  });
});
