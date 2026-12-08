/**
 * The revisit correction registry with the library's licence NOT activated.
 * Kept in its own file on purpose: it must not import `../test-setup`, and
 * the activation cannot be undone inside one test process.
 */
import { describe, expect, it } from 'vitest';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import {
  correctionOf,
  placedObject,
  probeDistance,
  rawProbes,
  sceneWithContainer,
} from '../test-utils/revisit-correction-fixtures';

describe('createRevisitCorrectionRegistry without an active licence', () => {
  // Why: the library's correction selectors refuse to answer before the
  // licence is activated. A tile must then stay at its raw pose, and the
  // refusal must not escape into the app's dispatch (a GPS fix, a frame).
  it('With the licence inactive, tiles stay raw.', () => {
    const { group, container } = sceneWithContainer();
    const correction = correctionOf([
      [10_000, 0, 0, 0, 0],
      [20_000, 0.8, 0.1, -0.5, 4],
      [30_000, 1.6, 0.3, -1.1, 9],
    ]);
    let state = {
      gpsData: { revisitCorrections: {} },
      odometryFrame: { moves: 0 },
    };
    const listeners: (() => void)[] = [];
    const store = {
      getState: () => state as never,
      subscribe: (l: () => void) => {
        listeners.push(l);
        return () => undefined;
      },
    };
    const placed: number[] = [];
    const registry = createRevisitCorrectionRegistry({
      group,
      onPlaced: (_object, t) => placed.push(t),
    });
    registry.attach(store);
    const tile = placedObject(container);
    const raw = rawProbes(tile, group);
    expect(() => registry.register(tile, 15_000)).not.toThrow();
    state = {
      gpsData: { revisitCorrections: { live: correction } },
      odometryFrame: { moves: 0 },
    };
    expect(() => listeners.forEach((l) => l())).not.toThrow();
    expect(probeDistance(raw, rawProbes(tile, group))).toBe(0);
    // The raw pose is still dated once, so the AR-space registry tracks it.
    expect(placed).toEqual([15_000]);
    registry.dispose();
  });
});
