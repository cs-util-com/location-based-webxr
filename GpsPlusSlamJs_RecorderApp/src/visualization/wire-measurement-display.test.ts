// @vitest-environment jsdom
/**
 * Why these tests matter: the marks hang on the store that records. They must
 * follow it, stay right over a relocalization, and never break a dispatch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { wireArSpaceCorrection } from '../ar/wire-ar-space-correction';
import type { RecorderStore } from '../state/recorder-store';
import { pointActions } from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import { createSurveyPointTestStore } from '../test-utils/survey-point-store';
import { wireMeasurementDisplay } from './wire-measurement-display';

const MARK: Vector3 = [1, 0, -4];

let store: RecorderStore;
let group: THREE.Group;

beforeEach(() => {
  store = createSurveyPointTestStore();
  group = new THREE.Group();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

const measure = (mark: Vector3, options?: Parameters<typeof pointActions>[1]) =>
  pointActions(mark, options).forEach((action) => store.dispatch(action));

/** Where the points stand in the AR world group. */
function shownPlaces(): THREE.Vector3[] {
  const places: THREE.Vector3[] = [];
  group.updateMatrixWorld(true);
  group.traverse((thing) => {
    if (thing instanceof THREE.Sprite && thing.renderOrder === 4) {
      places.push(thing.getWorldPosition(new THREE.Vector3()));
    }
  });
  return places;
}
const isAt = (place: THREE.Vector3, mark: Vector3) =>
  place.distanceTo(new THREE.Vector3(...webxrToNUE(mark))) < 1e-6;

describe('wireMeasurementDisplay', () => {
  it('follows the store, starts empty with each recording, and goes', () => {
    const dispose = wireMeasurementDisplay(store, group);
    measure(MARK);
    expect(shownPlaces()).toHaveLength(1);
    store.dispatch(resetSlamAppState());
    expect(shownPlaces()).toHaveLength(0);
    measure(MARK);
    expect(shownPlaces()).toHaveLength(1);
    dispose();
    expect(group.children).toHaveLength(0);
  });

  // Why: the node corrects what hangs under it, and the places are already
  // the corrected ones. Both together would move a mark twice.
  it.each([true, false])(
    'keeps a mark on its place over a relocalization (correction: %s)',
    (enabled) => {
      const correction = wireArSpaceCorrection({
        arWorldGroup: group,
        store,
        enabled,
      });
      wireMeasurementDisplay(store, correction.arContent ?? group);
      measure(MARK);
      // The phone believes from now on that it is 3 m further to the right.
      store.dispatch(
        relocalizationObserved({
          t: 2000,
          tLast: 1990,
          lastPose: { position: [0, 1, 0], rotation: [0, 0, 0, 1] },
          tPrev: null,
          prevPose: null,
          newPose: { position: [3, 1, 0], rotation: [0, 0, 0, 1] },
        })
      );
      expect(shownPlaces().map((p) => isAt(p, [4, 0, -4]))).toEqual([true]);
      measure([5, 0, -4], { frame: 1, capturedAt: 3000 });
      expect(shownPlaces().map((p) => p.z)).toHaveLength(2);
      expect(shownPlaces().some((p) => isAt(p, [4, 0, -4]))).toBe(true);
      expect(shownPlaces().some((p) => isAt(p, [5, 0, -4]))).toBe(true);
    }
  );

  // Why: the listener runs inside the dispatch that records.
  it('never throws into a dispatch', () => {
    wireMeasurementDisplay(store, group);
    vi.spyOn(group, 'add').mockImplementation(() => {
      throw new Error('no scene');
    });
    expect(() => measure(MARK)).not.toThrow();
    expect(store.getState().measurements.measurements).toHaveLength(1);
  });
});
