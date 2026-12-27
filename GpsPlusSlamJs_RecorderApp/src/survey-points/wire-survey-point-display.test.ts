// @vitest-environment jsdom
/**
 * Why these tests matter: a symbol that stays behind, or stands where the
 * mark is not, makes the user search at the wrong place. The listener also
 * runs inside the dispatch that records a GPS fix.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as floorEstimator from 'gps-plus-slam-app-framework/ar/floor-estimator';
import type { FloorEstimate } from 'gps-plus-slam-app-framework/ar/floor-estimator';
import { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import {
  calcRelativeCoordsInMeters,
  type Vector3,
} from 'gps-plus-slam-app-framework/core';
import {
  resetSlamAppState,
  type LatLong,
} from 'gps-plus-slam-app-framework/state';
import {
  createSurveyPointTestStore,
  recordFix,
  startTestRecording,
} from '../test-utils/survey-point-store';
import type { RecorderStore } from '../state/recorder-store';
import { loadStarted, loadSucceeded } from '../state/survey-points-slice';
import type { SurveyPoint } from './survey-point-source';
import { wireSurveyPointDisplay } from './wire-survey-point-display';

vi.mock('gps-plus-slam-app-framework/ar/floor-estimator', { spy: true });

const DEG_PER_M = 1 / 111_320;
const HERE = { lat: 50, lon: 9 };
const north = (meters: number) => ({ lat: 50 + meters * DEG_PER_M, lon: 9 });
const mark = (id: string, meters: number): SurveyPoint => ({
  id,
  ...north(meters),
  markCode: 1000,
});

let store: RecorderStore;
let scene: THREE.Scene;
let camera: Vector3 | null;
let grid: OccupancyGrid | null;
let dispose: () => void;
/** Undefined: the zero the store holds. */
let zero: LatLong | null | undefined;

function setZero(next: LatLong | null): void {
  zero = next;
  store.dispatch({ type: 'test/zeroChanged' });
}

const show = (points: readonly SurveyPoint[]): void => {
  const cell = 'x/0/0';
  store.dispatch(loadStarted({ sourceId: 'x', cell, at: 0 }));
  store.dispatch(loadSucceeded({ cell, points, incomplete: false }));
};
const symbols = () => scene.children.filter((c) => c instanceof THREE.Mesh);
const symbol = (id: string) => scene.getObjectByName(`survey-point-${id}`)!;
const label = () => scene.getObjectByName('survey-point-label')!;

beforeEach(() => {
  store = createSurveyPointTestStore();
  startTestRecording(store);
  scene = new THREE.Scene();
  camera = [0, 1.5, 0];
  grid = null;
  zero = undefined;
  dispose = wireSurveyPointDisplay({
    store: {
      ...store,
      getState: () => {
        const state = store.getState();
        return zero === undefined || !state.gpsData
          ? state
          : ({ ...state, gpsData: { ...state.gpsData, zero } } as typeof state);
      },
    },
    scene,
    getGrid: () => grid,
    getCameraPosition: () => camera,
  });
});
afterEach(() => {
  dispose();
  vi.mocked(floorEstimator.estimateFloor).mockReset();
});

describe('wireSurveyPointDisplay', () => {
  // Why: a new zero moves the whole scene; what is not converted again
  // stays off by the distance between the zeros. The library keeps its zero
  // for a recording, so the test puts another one into the state it reads.
  it('moves the symbols and the label with a new zero, and shows none without', () => {
    recordFix(store, HERE);
    const point = mark('a', 5);
    show([point]);
    const east = { ...north(-7), lon: 9 - 3 * DEG_PER_M };
    for (const next of [HERE, east]) {
      setZero(next);
      const [x, , z] = calcRelativeCoordsInMeters(next, point, 0, 0);
      expect(symbol('a').position.x).toBeCloseTo(x, 6);
      expect(symbol('a').position.z).toBeCloseTo(z, 6);
      expect(label().position.x).toBeCloseTo(x, 6);
      expect(label().position.z).toBeCloseTo(z, 6);
    }
    expect(symbol('a').position.x).toBeCloseTo(12, 0);
    expect(symbol('a').position.z).toBeGreaterThan(1);
    setZero(null);
    expect(scene.children).toHaveLength(0);
  });

  // Why: without a zero there is no place in the scene to put them.
  it('shows nothing before there is a zero', () => {
    show([mark('a', 5)]);
    expect(scene.children).toHaveLength(0);
    recordFix(store, HERE);
    expect(symbols()).toHaveLength(1);
  });

  // Why: the user walks through a full town box; the marks ahead must
  // appear and those behind go.
  it('always shows the nearest 200 of a walk', () => {
    const points = Array.from({ length: 300 }, (_, i) => mark(`m${i}`, i));
    recordFix(store, HERE);
    show(points);
    for (const at of [0, 60, 150, 240, 299]) {
      recordFix(store, north(at + 0.2));
      const first = Math.min(Math.max(at - 99, 0), 100);
      expect(new Set(symbols().map((s) => s.name))).toEqual(
        new Set(
          points.slice(first, first + 200).map((p) => `survey-point-${p.id}`)
        )
      );
    }
  });

  // Why: symbols stand on the ground under the phone, in scene height: the
  // alignment lifts the scene to the altitude of the fixes.
  it('stands the symbols 1.5 m below the phone and follows it', () => {
    const lift = () => store.getState().gpsData!.gpsEvents.alignmentMatrix[13];
    recordFix(store, HERE);
    show([mark('a', 5)]);
    expect(lift()).toBeGreaterThan(50);
    expect(symbol('a').position.y).toBeCloseTo(lift(), 6);
    camera = [0, 4, 0];
    recordFix(store, HERE);
    expect(symbol('a').position.y).toBeCloseTo(2.5 + lift(), 6);
  });

  // Why: a phone with depth measures the floor; without this the symbols
  // would stand at the usual height of a hand on every phone.
  it('stands the symbols on the floor of the live grid', () => {
    const measured = { heightAboveFloorM: 0.9, confidence: 1 };
    const estimate = vi
      .mocked(floorEstimator.estimateFloor)
      .mockReturnValue(measured as FloorEstimate);
    grid = new OccupancyGrid();
    recordFix(store, HERE);
    expect(estimate).toHaveBeenLastCalledWith(grid, camera);
    show([mark('a', 5)]);
    const lift = store.getState().gpsData!.gpsEvents.alignmentMatrix[13];
    expect(symbol('a').position.y).toBeCloseTo(lift + 1.5 - 0.9, 4);
  });

  // Why: the label names the mark the user stands at, not the one nearest to
  // the start.
  it('labels the mark nearest to the camera as the user walks', () => {
    recordFix(store, HERE);
    show([mark('a', 2), mark('b', 14)]);
    const labelledAt = (id: string) =>
      label().position.x === symbol(id).position.x;
    expect(labelledAt('a')).toBe(true);
    // Raw WebXR: north is -z.
    camera = [0, 1.5, -14];
    recordFix(store, HERE);
    expect(labelledAt('b')).toBe(true);
  });

  // Why: a short tracking loss must not make every symbol vanish.
  it('keeps the symbols while there is no pose', () => {
    recordFix(store, HERE);
    show([mark('a', 5)]);
    camera = null;
    recordFix(store, north(1));
    expect(symbols()).toHaveLength(1);
  });

  // Why: the next recording has its own zero and heights.
  it('empties the scene for a new recording', () => {
    recordFix(store, HERE);
    show([mark('a', 5)]);
    store.dispatch(resetSlamAppState());
    expect(scene.children).toHaveLength(0);
    startTestRecording(store);
    recordFix(store, HERE);
    show([mark('b', 5)]);
    expect(symbols().map((s) => s.name)).toEqual(['survey-point-b']);
  });

  it('leaves nothing in the scene after a detach', () => {
    recordFix(store, HERE);
    show([mark('a', 5)]);
    expect(scene.children.length).toBeGreaterThan(1);
    dispose();
    expect(scene.children).toHaveLength(0);
    recordFix(store, HERE);
    expect(scene.children).toHaveLength(0);
  });

  // Why: survey points must never reach the alignment or the user's own
  // reference points.
  it('leaves gpsData and refPoints as they are', () => {
    recordFix(store, HERE);
    const { gpsData, refPoints } = store.getState();
    show([mark('a', 5)]);
    expect(symbols()).toHaveLength(1);
    expect(store.getState().gpsData).toBe(gpsData);
    expect(store.getState().refPoints).toBe(refPoints);
  });

  // Why: a throw would travel into the GPS handler and cost the recording.
  it('never throws into the dispatch that records a fix', () => {
    dispose();
    dispose = wireSurveyPointDisplay({
      store,
      scene,
      getGrid: () => null,
      getCameraPosition: () => {
        throw new Error('broken');
      },
    });
    expect(() => recordFix(store, HERE)).not.toThrow();
  });
});
