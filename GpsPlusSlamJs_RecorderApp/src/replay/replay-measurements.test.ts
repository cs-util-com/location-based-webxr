// @vitest-environment jsdom
/**
 * Why this test matters: a recording is the one place a measurement is kept,
 * and the replay is where it is looked at again. The real replay runs here;
 * only the reading of the zip and the picture are made up.
 */
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  endSession,
  startSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import { loadRecording } from '../storage/recording-loader';
import { pointActions } from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import { startReplayMode } from './replay-mode';

const world = vi.hoisted((): { group: unknown } => ({ group: null }));

vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  initReplayScene: () => {
    const scene = new THREE.Scene();
    const arWorldGroup = new THREE.Group();
    const arpose = new THREE.Object3D();
    scene.add(arWorldGroup.add(arpose));
    world.group = arWorldGroup;
    const camera = new THREE.PerspectiveCamera();
    return { scene, arWorldGroup, arpose, camera, renderer: {} };
  },
  disposeReplayScene: () => {},
  applyReplayAlignment: () => {},
  updateOrbitTarget: () => {},
}));
vi.mock('../storage/recording-loader', () => ({ loadRecording: vi.fn() }));
vi.mock('../storage/zip-frame-blob-source', () => ({
  createZipFrameBlobSource: () => Promise.reject(new Error('no frames')),
}));
vi.mock('../visualization/occupancy-stack', () => ({
  wireOccupancyStack: () => ({ grid: {}, dispose: () => {} }),
}));

it('brings the measurements of a recording back into the scene', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const actions = [
    startSession({ contextTag: 'T', sessionName: 's', startTime: 0 }),
    ...pointActions([0, 0, -4]),
    ...pointActions([2, 0, -4]),
    endSession(),
  ].map((action, i) => ({ index: i + 1, action }));
  vi.mocked(loadRecording).mockResolvedValue({
    actions,
  } as unknown as Awaited<ReturnType<typeof loadRecording>>);
  const controller = await startReplayMode(new Uint8Array(1), {
    container: document.createElement('div'),
    onProgress: () => {},
    onComplete: () => {},
    onError: (_, error) => {
      throw error;
    },
  });
  const drawn = () =>
    (world.group as THREE.Group).getObjectByName('measurements');
  expect(drawn()).toBeUndefined();
  await controller.play(10_000);
  const view = selectMeasurementsView(controller.getStore().getState());
  expect(view.measurements[0]!.totalM).toBeCloseTo(2, 6);
  expect(drawn()).toBeDefined();
  controller.dispose();
  expect(drawn()).toBeUndefined();
});
