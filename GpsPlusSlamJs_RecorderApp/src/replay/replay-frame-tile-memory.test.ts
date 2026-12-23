/**
 * How much picture memory a replay holds.
 *
 * Why these tests matter: a replay used to draw every recorded image, so an
 * hour at one image a second held 3600 textures (1.9 GB) and a jump to the
 * end decoded all of them at once. Here the real replay mode, store,
 * corrections and tile stack run on a synthetic walk; three.js itself counts
 * what is on the graphics card (`test-utils/counting-webgl.ts`). Only the
 * scene set-up, the zip and the JPEG decoder are stand-ins.
 *
 * @vitest-environment jsdom
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import * as THREE from 'three';
import type * as RecorderStoreModule from '../state/recorder-store';

const page = vi.hoisted(() => ({
  scene: null as THREE.Scene | null,
  /** Decoded pictures not freed yet, on the graphics card or on their way. */
  held: 0,
  peakHeld: 0,
  decodes: 0,
  missing: new Set<string>(),
}));

vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  initReplayScene: vi.fn(() => {
    const scene = new THREE.Scene();
    const arWorldGroup = new THREE.Group();
    const arpose = new THREE.Object3D();
    arWorldGroup.add(arpose);
    scene.add(arWorldGroup);
    page.scene = scene;
    return {
      scene,
      arWorldGroup,
      arpose,
      camera: new THREE.PerspectiveCamera(),
      renderer: {},
    };
  }),
  disposeReplayScene: vi.fn(),
  applyReplayAlignment: vi.fn(),
  updateOrbitTarget: vi.fn(),
}));

/** What the recorder stores by default from an 823 x 1920 camera image. */
const SAVED = { width: 411, height: 960 };

vi.mock(
  'gps-plus-slam-app-framework/visualization/frame-texture-decoder',
  () => ({
    decodeFrameTexture: vi.fn((_blob: Blob, divisor: number) => {
      const texture = new THREE.Texture({
        width: Math.round(SAVED.width / divisor),
        height: Math.round(SAVED.height / divisor),
      });
      texture.needsUpdate = true;
      page.decodes++;
      page.held++;
      page.peakHeld = Math.max(page.peakHeld, page.held);
      texture.addEventListener('dispose', () => {
        page.held--;
      });
      return Promise.resolve(texture);
    }),
  })
);

vi.mock('../storage/zip-frame-blob-source', () => ({
  createZipFrameBlobSource: vi.fn(() =>
    Promise.resolve((imageFile: string) =>
      Promise.resolve(
        page.missing.has(imageFile) ? null : new Blob([new Uint8Array(2048)])
      )
    )
  ),
}));

vi.mock('../storage/recording-loader', () => ({ loadRecording: vi.fn() }));

vi.mock('../visualization/occupancy-stack', () => ({
  wireOccupancyStack: vi.fn(() => ({ grid: {}, dispose: vi.fn() })),
}));

// As in a production build: the dev-only state checks walk the whole path on
// each action, which takes minutes on a long recording.
vi.mock('../state/recorder-store', async (importOriginal) => {
  const actual = await importOriginal<typeof RecorderStoreModule>();
  return {
    ...actual,
    createRecorderStore: (
      options: Parameters<typeof actual.createRecorderStore>[0]
    ) => actual.createRecorderStore({ ...options, enableDevChecks: false }),
  };
});

import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { add2dImage, setZeroPos } from 'gps-plus-slam-app-framework/state';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import type { ReplayAction } from 'gps-plus-slam-app-framework/state/replay-engine';
import { loadRecording } from '../storage/recording-loader.js';
import {
  DEFAULT_RECORDING_OPTIONS,
  saveRecordingOptions,
} from '../state/recording-options';
import { createRecorderStore } from '../state/recorder-store';
import { createCountingRenderer } from '../test-utils/counting-webgl';
import { startReplayMode, type ReplayModeController } from './replay-mode.js';

const T0 = 1_750_000_000_000;
const CAP = DEFAULT_RECORDING_OPTIONS.frameTileDisplay.maxTiles;
/** Walking speed in meters per second, so per image. */
const STEP_M = 1.3;

type Place = (i: number) => [number, number, number];
const line: Place = (i) => [0, 1.5, -STEP_M * i];
/** A closed round of `images` images. */
function loop(images: number): Place {
  const radius = (STEP_M * images) / (2 * Math.PI);
  return (i) => {
    const angle = (2 * Math.PI * i) / images;
    return [radius * Math.cos(angle), 1.5, radius * Math.sin(angle)];
  };
}

const file = (i: number): string => `images/frame-${i}.jpg`;

const image = (i: number, place: Place): ReplayAction =>
  add2dImage({
    imageFile: file(i),
    position: place(i),
    rotation: [0, 0, 0, 1],
    screenRotation: 0,
    capturedAt: T0 + i * 1000,
    ...SAVED,
  });

/** An action whose recorded time makes the replay wait, as a GPS fix does. */
const at = (second: number): ReplayAction => ({
  type: 'diagnostics/note',
  payload: { atMs: T0 + second * 1000 },
});

/** One image a second; `paced` false replays it all in one task. */
function walk(images: number, place: Place, paced: boolean): ReplayAction[] {
  const actions: ReplayAction[] = [
    startSession({ scenarioName: 'S', sessionName: 's', startTime: T0 }),
    setZeroPos({ lat: 10, lon: 10 }),
  ];
  for (let i = 0; i < images; i++) {
    actions.push(image(i, place));
    if (paced) actions.push(at(i), at(i + 1));
  }
  return actions;
}

const gpus: ReturnType<typeof createCountingRenderer>[] = [];

async function openReplay(actions: ReplayAction[]) {
  vi.mocked(loadRecording).mockResolvedValue({
    meta: null,
    actions: actions.map((action, i) => ({
      index: i + 1,
      filename: `actions/${i + 1}.json`,
      action,
    })),
    refPoints: [],
    capabilities: {
      hasSidecarRefPoints: false,
      hasFusedObservations: false,
      hasSessionMeta: false,
      migrationApplied: false,
    },
    getFinalState: vi.fn(),
  });
  const controller: ReplayModeController = await startReplayMode(
    new Uint8Array([1]),
    {
      container: document.createElement('div'),
      onProgress: () => {},
      onComplete: () => {},
      onError: (_index, error) => {
        throw error;
      },
    }
  );
  const scene = page.scene!;
  const gpu = createCountingRenderer();
  gpus.push(gpu);
  return { controller, scene, gpu };
}

/** Let `seconds` of the recording pass at 1x and look at everything. */
async function passSeconds(
  replay: Awaited<ReturnType<typeof openReplay>>,
  seconds: number
): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  replay.gpu.drawAll(replay.scene);
}

/** The images whose tile has its picture, sorted by number. */
function drawn(scene: THREE.Scene): number[] {
  const numbers: number[] = [];
  scene.traverse((object) => {
    const match = /^frame-tile-images\/frame-(\d+)\.jpg$/.exec(object.name);
    if (match && object.children.length > 0) numbers.push(Number(match[1]));
  });
  return numbers.sort((a, b) => a - b);
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i);

describe('picture memory of a replay', () => {
  // The library's action creators work only once a store was built through
  // the framework (its licence check).
  beforeAll(() => {
    createRecorderStore({ storageBackend: new NullStorageBackend() });
  });

  beforeEach(() => {
    localStorage.clear();
    Object.assign(page, { held: 0, peakHeld: 0, decodes: 0 });
    page.missing.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const gpu of gpus.splice(0)) gpu.renderer.dispose();
  });

  // Why: the plain case. The bound must hold all the way, not only at the
  // end, and the newest part of the walk must be what stays. A bound of 30
  // is replaced three times over on a walk of 120 images; at the default of
  // 100 the same takes 400 images and about three times as long.
  it('from start to end never holds more than "Max frame tiles"', async () => {
    const maxTiles = 30;
    saveRecordingOptions({
      ...DEFAULT_RECORDING_OPTIONS,
      frameTileDisplay: { divisor: 2, maxTiles },
    });
    const replay = await openReplay(walk(120, line, true));
    void replay.controller.play(1);
    for (let second = 0; second < 120; second += 10) {
      await passSeconds(replay, 10);
      expect(replay.gpu.textures()).toBeLessThanOrEqual(maxTiles);
    }
    expect(drawn(replay.scene)).toEqual(range(90, 120));
    // One more than the bound is on its way while it is decoded.
    expect(page.peakHeld).toBeLessThanOrEqual(maxTiles + 1);
    replay.controller.dispose();
  });

  // Why: everything in one task is the worst case for memory and for work:
  // the pictures that will not be shown must not be decoded either. The bytes
  // tie the default settings to a budget, so a change of the default image
  // size, display divisor or cap that multiplies them fails here.
  it('a jump to the end of 20 minutes holds 53 MB and decodes only what it shows', async () => {
    const replay = await openReplay(walk(1200, line, false));
    await replay.controller.play(1);
    await passSeconds(replay, 1);
    expect(drawn(replay.scene)).toEqual(range(1100, 1200));
    expect(replay.gpu.textures()).toBe(CAP);
    expect(replay.gpu.textureBytes()).toBeLessThan(60e6);
    expect(page.peakHeld).toBeLessThanOrEqual(CAP + 1);
    expect(page.decodes).toBeLessThanOrEqual(CAP + 1);
    replay.controller.dispose();
  });

  // Why: a replay moves back to a place when the recorded walk does. The
  // tiles dropped there must come back, or the second round shows nothing
  // of the first.
  it('brings dropped tiles back when the walk returns to them', async () => {
    const replay = await openReplay(walk(600, loop(400), true));
    void replay.controller.play(1);
    await passSeconds(replay, 350);
    expect(drawn(replay.scene)).not.toContain(150);
    await passSeconds(replay, 201); // image 550 is taken where 150 was
    const shown = drawn(replay.scene);
    expect(shown).toEqual(expect.arrayContaining([140, 150, 160, 540, 550]));
    expect(shown).toHaveLength(CAP);
    expect(replay.gpu.textures()).toBe(CAP);
    replay.controller.dispose();
  });

  // Why: the replay has no seek; playing again from the start is its only
  // way back in time, and the start must then have its tiles again.
  it('going back to the start shows the start again, within the bound', async () => {
    const replay = await openReplay(walk(400, line, true));
    void replay.controller.play(1);
    await passSeconds(replay, 401);
    expect(drawn(replay.scene)).not.toContain(0);
    void replay.controller.play(1);
    await passSeconds(replay, 5);
    expect(drawn(replay.scene)).toEqual(range(0, 100));
    expect(replay.gpu.textures()).toBe(CAP);
    replay.controller.dispose();
  });

  // Why: decodes still run when the user pauses; they must end within the
  // bound, and a paused replay must not go on loading.
  it('pausing keeps the bound and comes to rest', async () => {
    const replay = await openReplay(walk(400, line, true));
    void replay.controller.play(1);
    await passSeconds(replay, 250);
    replay.controller.pause();
    await passSeconds(replay, 1);
    const decodes = page.decodes;
    await passSeconds(replay, 100);
    expect(page.decodes).toBe(decodes);
    expect(replay.gpu.textures()).toBe(CAP);
    void replay.controller.resume();
    await passSeconds(replay, 200);
    expect(drawn(replay.scene)).toEqual(range(300, 400));
    expect(replay.gpu.textures()).toBe(CAP);
    replay.controller.dispose();
  });

  // Why: what stays on the card after a replay is left adds up over the
  // recordings a user looks at in one page.
  it('leaves nothing on the graphics card, and a second replay starts empty', async () => {
    for (const images of [250, 180]) {
      const replay = await openReplay(walk(images, line, true));
      void replay.controller.play(1);
      await passSeconds(replay, images - 50); // left while it plays
      expect(replay.gpu.textures()).toBe(CAP);
      replay.controller.dispose();
      await vi.advanceTimersByTimeAsync(1000);
      expect(replay.gpu.textures()).toBe(0);
      expect(replay.gpu.textureBytes()).toBe(0);
      expect(replay.gpu.geometries()).toBe(0);
      expect(page.held).toBe(0);
    }
  });

  // Why: an image whose file is missing must not take a place from one that
  // can be shown.
  it('an unreadable image does not use up the bound', async () => {
    page.missing = new Set(range(350, 380).map(file));
    const replay = await openReplay(walk(400, line, false));
    await replay.controller.play(1);
    await passSeconds(replay, 1);
    expect(drawn(replay.scene)).toEqual([
      ...range(270, 350),
      ...range(380, 400),
    ]);
    replay.controller.dispose();
  });

  // Why: the bound is the user's setting. 0 is the documented way to see
  // every image of a recording at once.
  it.each([
    [30, 30],
    [0, 250],
  ])('"Max frame tiles" at %i shows %i of 250', async (maxTiles, expected) => {
    saveRecordingOptions({
      ...DEFAULT_RECORDING_OPTIONS,
      frameTileDisplay: { divisor: 2, maxTiles },
    });
    const replay = await openReplay(walk(250, line, false));
    await replay.controller.play(1);
    await passSeconds(replay, 1);
    expect(replay.gpu.textures()).toBe(expected);
    replay.controller.dispose();
  });

  // Why: a relocalization moves the content placed before it. A tile that
  // is dropped at that moment must come back where it would stand had it
  // never been dropped; the replay without a bound is the reference.
  it('a tile dropped during a relocalization comes back at the corrected place', async () => {
    const placesOf = async (maxTiles: number) => {
      saveRecordingOptions({
        ...DEFAULT_RECORDING_OPTIONS,
        frameTileDisplay: { divisor: 2, maxTiles },
      });
      const actions = walk(66, loop(50), true);
      const jumpAt = actions.findIndex(
        (a) =>
          (a.payload as { imageFile?: string } | undefined)?.imageFile ===
          file(30)
      );
      actions.splice(
        jumpAt,
        0,
        relocalizationObserved({
          t: T0 + 29_500,
          tLast: T0 + 29_467,
          lastPose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
          tPrev: null,
          prevPose: null,
          newPose: { position: [0.6, 1.5, -0.4], rotation: [0, 0, 0, 1] },
        })
      );
      const replay = await openReplay(actions);
      void replay.controller.play(1);
      await passSeconds(replay, 30);
      const duringJump = drawn(replay.scene);
      await passSeconds(replay, 37);
      const places = new Map(
        drawn(replay.scene).map((i) => [
          i,
          replay.scene.getObjectByName(`frame-tile-${file(i)}`)!.position,
        ])
      );
      replay.controller.dispose();
      return { duringJump, places };
    };
    const all = await placesOf(0);
    const bounded = await placesOf(10);
    expect(all.places.size).toBe(66);
    expect(bounded.places.size).toBe(10);
    const returned = [...bounded.places.keys()].filter(
      (i) => i < 30 && !bounded.duringJump.includes(i)
    );
    expect(returned.length).toBeGreaterThan(0);
    const [rx, , rz] = loop(50)(returned[0]!);
    const reference = all.places.get(returned[0]!)!;
    expect(Math.hypot(reference.x - rx, reference.z - rz)).toBeGreaterThan(0.1);
    for (const i of returned) {
      expect(
        bounded.places.get(i)!.distanceTo(all.places.get(i)!)
      ).toBeLessThan(1e-6);
    }
  });
});
