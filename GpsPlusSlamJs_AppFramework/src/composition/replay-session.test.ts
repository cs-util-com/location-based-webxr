/**
 * @vitest-environment jsdom
 *
 * Tests for `startReplaySession` — the framework composer for desktop replay.
 *
 * Why this test matters:
 * This is the "replay in a handful of lines" entry point a fresh consumer (the
 * PhysicsDemo) builds on. The composition must actually connect the replayed
 * `recordDepthSample` stream to the occupancy grid and its cube visualizer (the
 * "replay reconstructs the live mesh" promise), expose the pieces a physics
 * consumer needs (store, scene, grid, occlusion mesh), and tear everything down
 * on dispose — including restoring the GPS-marker singleton's scene source so a
 * later AR session is unaffected. The WebGL scene (`initReplayScene`) and
 * `webxr-session` are mocked (jsdom has no GL); everything else is the real
 * composition.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import type * as StoreSubscribersModule from './store-subscribers';

// The desktop scene creates a real WebGLRenderer — mock it for jsdom. Return
// value is configured per-test (below) where THREE is in scope.
vi.mock('../ar/replay-scene', () => ({
  initReplayScene: vi.fn(),
  disposeReplayScene: vi.fn(),
  updateOrbitTarget: vi.fn(),
  applyReplayAlignment: vi.fn(),
}));
// The real bridge runs; the spy only lets a test read the deps it was given.
vi.mock('./store-subscribers', async (importOriginal) => {
  const actual = await importOriginal<typeof StoreSubscribersModule>();
  return {
    ...actual,
    wireStoreSubscribers: vi.fn(actual.wireStoreSubscribers),
  };
});
// Stub the heavy webxr-session module: gps-event-markers (pulled in
// transitively) needs getScene/getArWorldGroup. The NUE→WebXR pose converters
// are NOT stubbed — replay-session calls the library's nueToWebXR /
// nueQuaternionToWebXR directly now, and they are pure swizzles that no test
// here asserts on, so the real ones run.
vi.mock('../ar/webxr-session', () => ({
  getScene: vi.fn(),
  getArWorldGroup: vi.fn(),
}));

import { startReplaySession } from './replay-session';
import {
  initReplayScene,
  disposeReplayScene,
  applyReplayAlignment,
} from '../ar/replay-scene';
import { wireStoreSubscribers } from './store-subscribers';
import { OccupancyGrid } from '../ar/occupancy-grid';
import { OccupancyCubesVisualizer } from '../visualization/occupancy-cubes-visualizer';
import { OcclusionMesh } from '../visualization/occlusion-mesh';
import { gpsEventVisualizer } from '../visualization/gps-event-markers';
import { recordDepthSample } from '../state/recording-slice';
import type { DepthSample } from '../types/ar-types';

function makeSceneRefs() {
  return {
    scene: new THREE.Scene(),
    arWorldGroup: new THREE.Group(),
    arpose: new THREE.Object3D(),
    camera: new THREE.PerspectiveCamera(),
    renderer: {} as unknown as THREE.WebGLRenderer,
  };
}

function makeSample(x: number): DepthSample {
  return {
    timestamp: x,
    cameraPos: [x, 1.5, 0],
    cameraRot: [0, 0, 0, 1],
    points: [],
  };
}

describe('startReplaySession', () => {
  let container: HTMLElement;

  beforeEach(() => {
    // Reset module-mock call counts (initReplayScene/disposeReplayScene persist
    // across tests) before re-establishing this test's scene.
    vi.clearAllMocks();
    container = document.createElement('div');
    vi.mocked(initReplayScene).mockReturnValue(makeSceneRefs());
  });

  afterEach(() => {
    gpsEventVisualizer.setSceneSource(null);
    vi.restoreAllMocks();
  });

  it('exposes a controller with the full replay + physics-consumer surface', () => {
    const session = startReplaySession({ actions: [], container });
    for (const method of [
      'play',
      'pause',
      'resume',
      'setSpeed',
      'getState',
      'getStore',
      'getScene',
      'getOccupancyGrid',
      'getCubesVisualizer',
      'getOcclusionMesh',
      'getActionCount',
      'dispose',
    ]) {
      expect(
        typeof (session as unknown as Record<string, unknown>)[method]
      ).toBe('function');
    }
    // Occupancy on by default → grid + cubes + occlusion mesh built and exposed.
    expect(session.getOccupancyGrid()).toBeInstanceOf(OccupancyGrid);
    expect(session.getCubesVisualizer()).not.toBeNull();
    expect(session.getOcclusionMesh()).not.toBeNull();
    expect(session.getActionCount()).toBe(0);
    session.dispose();
  });

  /**
   * Why this test matters:
   * Replay lands each alignment exactly, in the frame it arrives, through the
   * scene's direct apply; no smoothing step may sit between the store and
   * the group (the exactness itself is pinned in replay-scene.test.ts).
   */
  it('routes the alignment straight to the replay scene, with no smoothing step', () => {
    const session = startReplaySession({ actions: [], container });
    const deps = vi.mocked(wireStoreSubscribers).mock.calls[0]![1];
    expect(deps.applyAlignmentMatrix).toBe(applyReplayAlignment);
    session.dispose();
  });

  it('folds a replayed depth sample into the grid and refreshes the cubes', () => {
    const addSampleSpy = vi.spyOn(OccupancyGrid.prototype, 'addSample');
    const refreshSpy = vi.spyOn(OccupancyCubesVisualizer.prototype, 'refresh');

    const session = startReplaySession({ actions: [], container });

    // Dispatching the recorded action into the session's OWN store must drive
    // the occupancy subscriber synchronously (leading-edge refresh).
    session.getStore().dispatch(recordDepthSample(makeSample(1)));

    expect(addSampleSpy).toHaveBeenCalledTimes(1);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    // The cube refresh received the sample's head pose for over-cap ranking.
    expect(refreshSpy.mock.calls[0]?.[1]).toEqual({
      cameraPos: [1, 1.5, 0],
      cameraRot: [0, 0, 0, 1],
    });
    session.dispose();
  });

  it('paces the replay by the timestamp reader it is given', async () => {
    // Why: a consumer replaying recordings with timed actions of its own
    // (the PhysicsDemo replays Recorder recordings) passes a reader here;
    // the session must hand it to its engine, or the real gap around each
    // such action is skipped.
    vi.useFakeTimers();
    try {
      const onProgress = vi.fn();
      const session = startReplaySession({
        actions: [
          { type: 'app/mark', payload: { timestamp: 1_000 } },
          { type: 'app/mark', payload: { timestamp: 3_000 } },
        ],
        container,
        occupancy: { enabled: false },
        timestampOf: (action) =>
          (action.payload as { timestamp: number }).timestamp,
        onProgress,
      });
      void session.play(1);
      await vi.advanceTimersByTimeAsync(1999);
      expect(onProgress).toHaveBeenLastCalledWith(1, 2);
      await vi.advanceTimersByTimeAsync(1);
      expect(onProgress).toHaveBeenLastCalledWith(2, 2);
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("wires a consumer's layers on the replay scene; their marker parent and map overlay reach the session", () => {
    // Why: an app adds layers of its own on the session's scene (frame
    // tiles, a group that corrects content, a 2D map). The GPS markers must
    // land under the layer's parent and the bridge must feed the layer's map,
    // or the app has to rebuild this composition itself. The layers are wired
    // before the bridge, so their store subscribers run first on a dispatch.
    const markerParent = new THREE.Group();
    const mapOverlay = { setGpsPosition: vi.fn() };
    const wireLayers = vi.fn(() => ({
      markerParent,
      mapOverlay,
      dispose: vi.fn(),
    }));
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');

    const session = startReplaySession({ actions: [], container, wireLayers });

    expect(wireLayers).toHaveBeenCalledTimes(1);
    expect(wireLayers).toHaveBeenCalledWith(session.getScene());
    expect(wireLayers.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(wireStoreSubscribers).mock.invocationCallOrder[0]!
    );
    const source = setSceneSourceSpy.mock.calls[0]![0]!;
    expect(source.getScene()).toBe(session.getScene().scene);
    expect(source.getArWorldGroup()).toBe(markerParent);
    const deps = vi.mocked(wireStoreSubscribers).mock.calls[0]![1];
    expect(deps.mapOverlay).toBe(mapOverlay);
    session.dispose();
  });

  it("hands each fused marker to the layers' onFusedPlaced", () => {
    // Why: an app re-places content placed before a drift correction (the
    // revisit correction) through this hook; without it the fused markers
    // of a replay stay where they were put while live they move.
    const onFusedPlaced = vi.fn();
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({ onFusedPlaced, dispose: vi.fn() }),
    });
    const source = setSceneSourceSpy.mock.calls[0]![0]!;
    expect(source.onFusedPlaced).toBe(onFusedPlaced);
    session.dispose();
  });

  it('gives the GPS markers no fused hook when the layers give none', () => {
    // Why: a scene source with an undefined hook key is not the same as
    // none under exactOptionalPropertyTypes, and the visualizer skips the
    // hook call only when it is absent.
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({ dispose: vi.fn() }),
    });
    const source = setSceneSourceSpy.mock.calls[0]![0]!;
    expect('onFusedPlaced' in source).toBe(false);
    session.dispose();
  });

  it('parents the GPS markers under arWorldGroup when the layers give no marker parent', () => {
    // Why: a layer that corrects content may be switched off and give no
    // group; the markers must then fall back to the aligned world group.
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({ markerParent: null, dispose: vi.fn() }),
    });
    const source = setSceneSourceSpy.mock.calls[0]![0]!;
    expect(source.getArWorldGroup()).toBe(session.getScene().arWorldGroup);
    session.dispose();
  });

  it("disposes the consumer's layers once, after restoring the marker scene source and before the scene is torn down", () => {
    // Why: a layer released after the scene would touch a disposed scene
    // graph, and one released while the markers still point into it could
    // leave a marker parented in a dead group.
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const layerDispose = vi.fn();
    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({ dispose: layerDispose }),
    });

    session.dispose();
    session.dispose();

    expect(layerDispose).toHaveBeenCalledTimes(1);
    const restoreOrder = setSceneSourceSpy.mock.invocationCallOrder.at(-1)!;
    expect(setSceneSourceSpy).toHaveBeenLastCalledWith(null);
    expect(restoreOrder).toBeLessThan(
      layerDispose.mock.invocationCallOrder[0]!
    );
    expect(layerDispose.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(disposeReplayScene).mock.invocationCallOrder[0]!
    );
  });

  it('tears the scene down when a layer fails, at start or on dispose', () => {
    // Why: the scene is a module-wide singleton; a start that throws after
    // creating it, or a dispose that stops at a failing layer, would leave
    // it behind for the next replay or AR session.
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    expect(() =>
      startReplaySession({
        actions: [],
        container,
        wireLayers: () => {
          throw new Error('layer failed');
        },
      })
    ).toThrow('layer failed');
    expect(disposeReplayScene).toHaveBeenCalledTimes(1);
    expect(setSceneSourceSpy).not.toHaveBeenCalled();

    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({
        dispose: () => {
          throw new Error('layer dispose failed');
        },
      }),
    });
    expect(() => session.dispose()).toThrow('layer dispose failed');
    expect(disposeReplayScene).toHaveBeenCalledTimes(2);
  });

  it('releases the layers, the marker source and the scene when a later start step fails', () => {
    // Why: the teardown guarantee must hold for the whole start, not only
    // for the layers' hook. The cubes visualizer adds its mesh to
    // arWorldGroup, so a failing add makes the occupancy setup throw after
    // the layers, the marker source and the bridge are wired.
    const refs = makeSceneRefs();
    vi.spyOn(refs.arWorldGroup, 'add').mockImplementation(() => {
      throw new Error('occupancy failed');
    });
    vi.mocked(initReplayScene).mockReturnValue(refs);
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const layersDispose = vi.fn();

    expect(() =>
      startReplaySession({
        actions: [],
        container,
        wireLayers: () => ({ dispose: layersDispose }),
      })
    ).toThrow('occupancy failed');

    expect(layersDispose).toHaveBeenCalledTimes(1);
    expect(setSceneSourceSpy).toHaveBeenLastCalledWith(null);
    expect(disposeReplayScene).toHaveBeenCalledTimes(1);
  });

  it('releases the cubes visualizer when the occupancy setup fails after building it', () => {
    // Why: a throw part-way through the occupancy setup must not leave the
    // already built cubes parented and undisposed. The first add (the cubes)
    // succeeds; the second (the occlusion mesh) throws.
    const refs = makeSceneRefs();
    const realAdd = refs.arWorldGroup.add.bind(refs.arWorldGroup);
    vi.spyOn(refs.arWorldGroup, 'add')
      .mockImplementationOnce(realAdd)
      .mockImplementation(() => {
        throw new Error('occlusion mesh failed');
      });
    vi.mocked(initReplayScene).mockReturnValue(refs);
    const cubesDispose = vi.spyOn(
      OccupancyCubesVisualizer.prototype,
      'dispose'
    );

    expect(() => startReplaySession({ actions: [], container })).toThrow(
      'occlusion mesh failed'
    );

    expect(cubesDispose).toHaveBeenCalledTimes(1);
    expect(disposeReplayScene).toHaveBeenCalledTimes(1);
  });

  it('keeps the layer error when the scene teardown after it also fails', () => {
    // Why: the caller must learn why the start failed, not that the cleanup
    // after it failed too.
    vi.mocked(disposeReplayScene).mockImplementationOnce(() => {
      throw new Error('teardown failed');
    });
    expect(() =>
      startReplaySession({
        actions: [],
        container,
        wireLayers: () => {
          throw new Error('layer failed');
        },
      })
    ).toThrow('layer failed');
  });

  it('still releases the layers and the scene when the occupancy layer fails on dispose', () => {
    // Why: a throw early in dispose must not leave the module-wide scene
    // and the app's layers behind; the first error still propagates.
    vi.spyOn(OccupancyCubesVisualizer.prototype, 'dispose').mockImplementation(
      () => {
        throw new Error('cubes dispose failed');
      }
    );
    const occlusionDispose = vi.spyOn(OcclusionMesh.prototype, 'dispose');
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const layersDispose = vi.fn();
    const session = startReplaySession({
      actions: [],
      container,
      wireLayers: () => ({ dispose: layersDispose }),
    });

    expect(() => session.dispose()).toThrow('cubes dispose failed');

    // The occupancy layer's own parts are released past the failing one.
    expect(occlusionDispose).toHaveBeenCalledTimes(1);
    expect(setSceneSourceSpy).toHaveBeenLastCalledWith(null);
    expect(layersDispose).toHaveBeenCalledTimes(1);
    expect(disposeReplayScene).toHaveBeenCalledTimes(1);
  });

  it('builds no occupancy grid when occupancy is disabled', () => {
    const session = startReplaySession({
      actions: [],
      container,
      occupancy: { enabled: false },
    });
    expect(session.getOccupancyGrid()).toBeNull();
    expect(session.getCubesVisualizer()).toBeNull();
    expect(session.getOcclusionMesh()).toBeNull();
    session.dispose();
  });

  it('tears down the scene and detaches the occupancy subscriber on dispose', () => {
    const setSceneSourceSpy = vi.spyOn(gpsEventVisualizer, 'setSceneSource');
    const addSampleSpy = vi.spyOn(OccupancyGrid.prototype, 'addSample');

    const session = startReplaySession({ actions: [], container });
    const store = session.getStore();
    store.dispatch(recordDepthSample(makeSample(1)));
    expect(addSampleSpy).toHaveBeenCalledTimes(1);

    session.dispose();

    // Scene torn down and the marker singleton's scene source restored to null.
    expect(disposeReplayScene).toHaveBeenCalledTimes(1);
    expect(setSceneSourceSpy).toHaveBeenLastCalledWith(null);

    // A post-dispose action no longer reaches the grid (subscriber detached).
    store.dispatch(recordDepthSample(makeSample(2)));
    expect(addSampleSpy).toHaveBeenCalledTimes(1);
  });
});
