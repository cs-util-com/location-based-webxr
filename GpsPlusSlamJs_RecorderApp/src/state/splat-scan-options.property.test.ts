/**
 * Why this test matters: a new option of the recorder joins the scan without
 * anybody thinking of it. Whatever a user has set there, a scan for a splat
 * must stay the same on every phone.
 */
import { expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEFAULT_RECORDING_OPTIONS,
  validateRecordingOptions,
  type RecordingOptions,
} from './recording-options';
import { splatScanOptions } from './splat-scan-options';

/** Any value of the same kind for every switch and number, at any depth. */
function anyLike(value: unknown): fc.Arbitrary<unknown> {
  if (typeof value === 'boolean') return fc.boolean();
  if (typeof value === 'number') {
    return fc.oneof(
      fc.constant(value),
      fc.integer({ min: 0, max: 10_000 }),
      fc.double({ min: 0, max: 1, noNaN: true })
    );
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return fc.record(
      Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, anyLike(inner)])
      )
    );
  }
  return fc.constant(value);
}

it("takes nothing from the user's options but the crash workaround", () => {
  const usual = splatScanOptions(DEFAULT_RECORDING_OPTIONS);
  fc.assert(
    fc.property(anyLike(DEFAULT_RECORDING_OPTIONS), (any) => {
      const own = validateRecordingOptions(any as RecordingOptions);
      const { arCrashIsolation, ...scan } = splatScanOptions(own);
      expect({ ...scan, arCrashIsolation: usual.arCrashIsolation }).toEqual(
        usual
      );
      expect(arCrashIsolation).toEqual({
        ...own.arCrashIsolation,
        enableDepthSensingFeature: true,
      });
    })
  );
});
