/**
 * Shows the survey points of the store in the AR scene: a store listener
 * that draws the nearest ones again whenever the points, the GPS zero or
 * the last fix change.
 *
 * It reads the store only; nothing is dispatched.
 *
 * @see wire-survey-point-display.ts.md
 */
import type * as THREE from 'three';
import type { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectZeroReference,
} from 'gps-plus-slam-app-framework/state/app-selectors';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { RecorderStore } from '../state/recorder-store';
import { followRecordings } from '../state/recording-counter';
import { selectSurveyPoints } from '../state/survey-points-slice';
import { SurveyPointVisualizer } from '../visualization/survey-point-visualizer';
import { cameraInScene, groundHeight } from './ground-height';
import { nearestSurveyPoints } from './nearest-survey-points';

const log = createLogger('SurveyPoints');

export interface SurveyPointDisplayDeps {
  readonly store: RecorderStore;
  readonly scene: THREE.Scene;
  /** The live occupancy grid, for the floor under the user. */
  readonly getGrid: () => OccupancyGrid | null;
  /** The camera in the raw WebXR frame; null while tracking is lost. */
  readonly getCameraPosition: () => Vector3 | null;
}

/** Starts showing; the returned function removes everything. */
export function wireSurveyPointDisplay(
  deps: SurveyPointDisplayDeps
): () => void {
  return followRecordings(deps.store, (store) => attach({ ...deps, store }));
}

function attach({
  store,
  scene,
  getGrid,
  getCameraPosition,
}: SurveyPointDisplayDeps): () => void {
  const visualizer = new SurveyPointVisualizer(scene);
  let drawn: readonly unknown[] = [];
  let groundY: number | null = null;
  let camera: THREE.Vector3 | null = null;

  const draw = (): void => {
    const state = store.getState();
    const { points } = selectSurveyPoints(state);
    const zero = selectZeroReference(state);
    const fix = selectGpsPositions(state).at(-1);
    const inputs = [points, zero, fix];
    if (inputs.every((input, i) => input === drawn[i])) return;
    drawn = inputs;

    // Without a pose the last camera and height stay: the loss is short.
    const position = getCameraPosition();
    if (position) {
      camera = cameraInScene(position, selectAlignmentMatrix(state));
      groundY = groundHeight({
        cameraPosition: position,
        cameraSceneY: camera.y,
        grid: getGrid(),
        previous: groundY,
      });
    }
    if (!zero || !fix || !camera || groundY === null) {
      visualizer.clear();
      return;
    }
    visualizer.sync({
      points: nearestSurveyPoints(points, {
        lat: fix.latitude,
        lon: fix.longitude,
      }),
      zero,
      groundY,
      camera,
    });
  };

  const drawSafely = (): void => {
    // Redux calls this inside the dispatch that records a fix: a throw
    // would reach the recording.
    try {
      draw();
    } catch (err) {
      log.warn(
        `Drawing failed: ${err instanceof Error ? err.name : 'unknown'}`
      );
    }
  };
  drawSafely();
  const unsubscribe = store.subscribe(drawSafely);
  return () => {
    unsubscribe();
    visualizer.clear();
  };
}
