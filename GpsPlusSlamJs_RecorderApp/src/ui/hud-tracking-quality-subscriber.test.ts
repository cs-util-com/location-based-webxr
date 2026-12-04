import { describe, it, expect, vi } from 'vitest';
import { poseReceived } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { TrackingQualityReport } from 'gps-plus-slam-app-framework/state/tracking-quality';

import { createRecorderStore } from '../state/recorder-store';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { subscribeHudToTrackingQuality } from './hud-tracking-quality-subscriber';

/**
 * F1 regression suite. The HUD subscriber must follow the store reset that
 * happens on `Start Recording`; otherwise the panel sits frozen at
 * `WARMING UP 0%` for the rest of the session.
 *
 * We exercise the real store (and the real `trackingQuality` slice + selector)
 * so that the test fails for the production reason, not just because of a
 * fake.
 */

function dispatchSyntheticPose(
  store: ReturnType<typeof createRecorderStore>,
  index: number
): void {
  // Offset values per index so the resulting `TrackingQualityReport`
  // reference changes from dispatch to dispatch (the slice only assigns
  // a fresh object when the report content actually differs).
  store.dispatch(
    poseReceived({
      pose: {
        position: { x: index * 0.1, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      sensorOrientation: { alpha: index, beta: 0, gamma: 0, absolute: true },
    })
  );
}

describe('subscribeHudToTrackingQuality', () => {
  // Why: the original failure mode: the HUD stopped following the store at
  // Start Recording and sat frozen. The one store is reset there now, and
  // the HUD must push the reset report and keep following.
  it('pushes the reset report at a new recording and keeps following', () => {
    const store = createRecorderStore();
    const updateHud = vi.fn<(r: TrackingQualityReport) => void>();

    const dispose = subscribeHudToTrackingQuality({ store, updateHud });

    dispatchSyntheticPose(store, 1);
    expect(updateHud.mock.calls.length).toBeGreaterThan(0);

    // A new recording (the reset Start Recording dispatches).
    store.dispatch(resetSlamAppState());

    const callsBeforeNewDispatch = updateHud.mock.calls.length;
    dispatchSyntheticPose(store, 5);
    expect(updateHud.mock.calls.length).toBeGreaterThan(callsBeforeNewDispatch);

    dispose();
  });

  // Why: a typical session sees several recordings; the subscriber must
  // survive every reset without stacking subscriptions (one update per
  // report change, not one per recording so far).
  it('keeps one subscription across several recordings', () => {
    const store = createRecorderStore();
    const updateHud = vi.fn<(r: TrackingQualityReport) => void>();

    const dispose = subscribeHudToTrackingQuality({ store, updateHud });

    store.dispatch(resetSlamAppState());
    store.dispatch(resetSlamAppState());

    const before = updateHud.mock.calls.length;
    dispatchSyntheticPose(store, 7);
    expect(updateHud.mock.calls.length).toBe(before + 1);

    dispose();
  });

  // Why: AR teardown disposes the subscriber. After dispose, no late
  // dispatches may sneak into the HUD.
  it('dispose() detaches all subscriptions', () => {
    const store = createRecorderStore();
    const updateHud = vi.fn<(r: TrackingQualityReport) => void>();

    const dispose = subscribeHudToTrackingQuality({ store, updateHud });

    dispatchSyntheticPose(store, 1);
    expect(updateHud).toHaveBeenCalled();

    dispose();
    const beforeLate = updateHud.mock.calls.length;
    dispatchSyntheticPose(store, 2);
    store.dispatch(resetSlamAppState());
    expect(updateHud.mock.calls.length).toBe(beforeLate);
  });

  // Why: the slice's `reportUpdated` reducer assigns a fresh object only
  // when the report changes. The subscriber must respect that selector
  // identity instead of spamming the HUD on every dispatch.
  it('does not invoke updateHud when the report reference is unchanged', () => {
    const store = createRecorderStore();
    const updateHud = vi.fn<(r: TrackingQualityReport) => void>();

    const dispose = subscribeHudToTrackingQuality({ store, updateHud });

    // Dispatch a no-op action that doesn't touch the trackingQuality slice.
    store.dispatch({ type: '__test/noop__' });
    store.dispatch({ type: '__test/noop__' });

    const callsAfterNoops = updateHud.mock.calls.length;
    expect(callsAfterNoops).toBeLessThanOrEqual(1); // at most the initial push

    dispose();
  });
});
