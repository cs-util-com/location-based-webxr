/**
 * The odometry selector's fallback when the library cannot correct: the
 * raw record, and one warning in the log, not one per call.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('gps-plus-slam-js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getCorrectedOdometryPositions: () => {
    throw new Error('boom');
  },
}));

import { selectOdometryPositions } from './app-selectors';
import { clearLogBuffer, getLogBuffer } from '../utils/logger';

describe('selectOdometryPositions when the library throws', () => {
  // Why: the drawn path, the tracking-quality report and the tour placement
  // read this selector. A throw silently gives them the raw record while the
  // alignment may have been solved on the corrected one; the log export must
  // show it. Once is enough: the selector runs on every dispatch.
  it('returns the raw record and warns once', () => {
    clearLogBuffer();
    const raw: [number, number, number][] = [[1, 2, 3]];
    const state = {
      gpsData: { gpsEvents: { odometryPositions: raw } },
    } as never;
    expect(selectOdometryPositions(state)).toBe(raw);
    expect(selectOdometryPositions(state)).toBe(raw);
    const warnings = getLogBuffer().filter(
      (e) => e.tag === 'AppSelectors' && /boom/.test(e.message)
    );
    expect(warnings).toHaveLength(1);
  });
});
