/**
 * The revisit correction registry when the library has no map for an
 * object's time (`getRevisitCorrectionAt` gives null). Its own file: the
 * library module is mocked here.
 */
import '../test-setup';
import { describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  revisitCorrectionReceived,
  setZeroPos,
} from 'gps-plus-slam-js';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import {
  correctionOf,
  placedObject,
  probeDistance,
  rawProbes,
  sceneWithContainer,
} from '../test-utils/revisit-correction-fixtures';

vi.mock('gps-plus-slam-js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRevisitCorrectionAt: () => null,
}));

describe('createRevisitCorrectionRegistry without a map for t1', () => {
  // Why: where the library has no correction for a pose's time, the
  // content belongs at its raw pose; keeping an older correction's
  // placement would leave it where no current map puts it.
  it('puts the object back at its raw pose', () => {
    const { group, container } = sceneWithContainer();
    const registry = createRevisitCorrectionRegistry({ group });
    const store = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
      middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
    });
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
    registry.attach(store);
    const tile = placedObject(container);
    const raw = rawProbes(tile, group);
    registry.register(tile, 15_000);
    store.dispatch(
      revisitCorrectionReceived(
        correctionOf([
          [10_000, 0, 0, 0, 0],
          [20_000, 0.8, 0.1, -0.5, 4],
          [30_000, 1.6, 0.3, -1.1, 9],
        ])
      )
    );
    expect(probeDistance(raw, rawProbes(tile, group))).toBeGreaterThan(0.5);
    // The same segment's next correction starts after the tile's time.
    store.dispatch(
      revisitCorrectionReceived(
        correctionOf(
          [
            [18_000, 0, 0, 0, 0],
            [30_000, 0.5, 0, 0.2, 3],
          ],
          { generation: 2 }
        )
      )
    );
    expect(probeDistance(raw, rawProbes(tile, group))).toBeLessThan(1e-9);
    expect(registry.has(tile)).toBe(true);
  });
});
