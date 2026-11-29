/**
 * Why these properties matter: the probe runs on whatever a browser reports,
 * including zero, negative or non-finite numbers and a WebGL context that
 * throws. Whatever comes in, the probe must return a usable record: a
 * positive pixel ratio, device sizes that are the CSS sizes scaled by it,
 * and null (never zero or NaN) for a hidden count.
 *
 * @see perf-device.ts.md
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { readPerfDevice, type PerfDeviceEnv } from './perf-device.js';

const anyNumber = fc.oneof(
  fc.double(),
  fc.integer({ min: -4, max: 64 }),
  fc.constant(undefined)
);

const anyEnv: fc.Arbitrary<PerfDeviceEnv> = fc.record({
  navigator: fc.record({
    userAgent: fc.string(),
    hardwareConcurrency: anyNumber,
    deviceMemory: anyNumber,
  }),
  screen: fc.option(
    fc.record({
      width: fc.integer({ min: 0, max: 8000 }),
      height: fc.integer({ min: 0, max: 8000 }),
    }),
    { nil: null }
  ),
  devicePixelRatio: fc.double(),
  canvas: fc.constant(null),
  gl: fc.option(
    fc.record({
      RENDERER: fc.constant(1),
      VENDOR: fc.constant(2),
      getExtension: fc.constant((): unknown => {
        throw new Error('lost');
      }),
      getParameter: fc.constant((): unknown => {
        throw new Error('lost');
      }),
    }),
    { nil: null }
  ),
  matchMedia: fc.constant(() => ({ matches: false })),
});

describe('readPerfDevice (properties)', () => {
  it('never throws and keeps every number positive and finite or null', () => {
    fc.assert(
      fc.property(anyEnv, (env) => {
        const device = readPerfDevice(env);
        expect(device.devicePixelRatio).toBeGreaterThan(0);
        expect(Number.isFinite(device.devicePixelRatio)).toBe(true);
        for (const value of [
          device.hardwareConcurrency,
          device.deviceMemoryGb,
        ]) {
          // Null, or a positive finite number: never 0, NaN or Infinity.
          expect(value === null || (Number.isFinite(value) && value > 0)).toBe(
            true
          );
        }
        expect(device.gpuRenderer).toBeNull();
      })
    );
  });

  it('scales the screen to device pixels by the pixel ratio it reports', () => {
    fc.assert(
      fc.property(anyEnv, (env) => {
        const device = readPerfDevice(env);
        const css = device.screenCss;
        expect(device.screenDevice).toEqual(
          css === null
            ? null
            : {
                width: Math.round(css.width * device.devicePixelRatio),
                height: Math.round(css.height * device.devicePixelRatio),
              }
        );
      })
    );
  });
});
