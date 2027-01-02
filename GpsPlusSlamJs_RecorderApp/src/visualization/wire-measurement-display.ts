/**
 * Shows the measurements of the store in a scene, live and in a replay: a
 * store listener that draws again when they change.
 *
 * It reads the store only; nothing is dispatched.
 *
 * @see wire-measurement-display.ts.md
 */
import type * as THREE from 'three';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  selectMeasurementsView,
  type MeasurementsView,
} from 'gps-plus-slam-app-framework/state/measurements-view';
import { selectMeasuringMode } from '../state/measuring-mode-slice';
import type { RecorderStore } from '../state/recorder-store';
import { followRecordings } from '../state/recording-counter';
import { MeasurementVisualizer } from './measurement-visualizer';

const log = createLogger('MeasurementDisplay');

/** @param parent its local space is the odometry frame: the node whose
 *  content a relocalization corrects, or the AR world group itself. */
export function wireMeasurementDisplay(
  mainStore: RecorderStore,
  parent: THREE.Object3D
): () => void {
  return followRecordings(mainStore, (store) => {
    const visualizer = new MeasurementVisualizer({
      parent,
      isAiming: () => selectMeasuringMode(store.getState()).isOpen,
    });
    let drawn: MeasurementsView | null = null;
    const drawSafely = (): void => {
      // Redux calls this inside the dispatch that records something: a throw
      // would reach the recording.
      try {
        const view = selectMeasurementsView(store.getState());
        if (view === drawn) return;
        drawn = view;
        visualizer.show(view);
      } catch (error) {
        log.warn('Drawing the measurements failed:', error);
      }
    };
    drawSafely();
    const unsubscribe = store.subscribe(drawSafely);
    return () => {
      unsubscribe();
      visualizer.dispose();
    };
  });
}
