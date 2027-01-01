// @vitest-environment jsdom
/**
 * Why these tests matter: `editor3d-globe.ts` is wiring - the globe's view
 * core, its camera controls, the editing and the page's checks - and each
 * of its promises lives in a line that looks right in isolation:
 * - a gesture holds the world frame still (`gestureBusy`), and a frame
 *   move releases the controls and refreshes the editing's ECEF matrices
 *   (else the first frames read the world through the identity);
 * - the page's ground heights are the tour file's ellipsoidal heights
 *   (the drawn ground plus the geoid's N), as the editing's are;
 * - the zoom and the distance the checks set are measured to the tour's
 *   centre at its drawn height, as `stats().distanceM` is - not to the
 *   frame's origin on the ellipsoid, hundreds of metres below a tour on a
 *   hill;
 * - dispose stops the loop before anything is freed, and takes the
 *   context-lost listener off before it forces the loss itself.
 * Here the view core, the controls, the relief, the stations layer and
 * the input are fakes (no WebGL in jsdom); the frames are real: the fake
 * view places its camera through the globe's own `viewPoseEcef`, and the
 * editing is the real one, so the geoid's N is really added where it is.
 */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { worldFromEcefAt } from "gps-plus-slam-globe/editor";
import { GIBS_ACKNOWLEDGEMENT } from "gps-plus-slam-globe/view";
import { WGS84_ELLIPSOID } from "gps-plus-slam-globe/test-utils/view-pose";

import type { Editor3dDeps, Editor3dView } from "./editor3d-view.js";
import { openGlobeEditor } from "./editor3d-globe.js";
import { GLOBE_EDITOR_LOOK } from "./globe-editor-look.js";
import { readGlobeSwitch } from "../editor/globe-switch.js";
import { createDebugThumbs } from "../editor/debug-thumbs.js";
import type { DebugLayerState } from "../editor/debug-layer-slice.js";

const DEG = Math.PI / 180;
/** The geoid's N everywhere in these tests (m). */
const N = 47;
/** The relief's drawn height everywhere (m over the ellipsoid). */
const DRAWN_M = 500;
const MUNICH = { lat: 48.1374, lon: 11.5755 };

interface Pose {
  lat: number;
  lng: number;
  altitudeKm: number;
  headingDeg: number;
  pitchDeg: number;
}

/** What the mocks below record and hand back; hoisted with them. */
interface Fakes {
  colourGrade: string | null;
  log: string[];
  manifest: unknown;
  gesture: string | null;
  busy: boolean;
  seams: null | Record<string, (...args: unknown[]) => unknown>;
  view: null | {
    renderer: { render(scene: THREE.Scene, camera: THREE.Camera): void };
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    globe: { group: THREE.Group };
    setFrameTarget(target: { lat: number; lng: number }): void;
    placeView(pose: Pose): void;
  };
  controls: null | {
    release: { mock: { calls: unknown[] }; mockClear(): void };
    followIntro: { mock: { calls: unknown[] }; mockClear(): void };
  };
  /** The relief's part of the clip planes the editor gave the controls. */
  reliefPlanes: null | (() => { clearanceM?: number; peakM?: number });
  /** The zoom-out limit the editor gave the controls (`limit`). */
  zoomOutLimit: null | (() => number);
  /** What the renderer drew after the scene, in order: the streaks (with
   *  their weight) and the air. */
  draws: string[];
  /** The streaks' mesh as last drawn (the pass's own). */
  dustMesh: THREE.Mesh | null;
  /** The relief's ground everywhere (drawn, m over the ellipsoid), as its
   *  sampled heights and `groundAt` read it; null: none loaded. */
  groundM: number | null;
  /** The ground's rise per metre north of the tour (0.3: a 30 % grade
   *  climbing north); 0: level. */
  grade: number;
  /** How far north of the tour (m) the loaded ground reaches; past it
   *  none is loaded. Null: everywhere. */
  groundEndsNorthM: number | null;
  /** The ground (drawn, m) at a latitude (radians), as `groundM`,
   *  `grade` and `groundEndsNorthM` make it; null: none loaded. */
  groundAt(latRad: number): number | null;
  /** The scene the editing hands its input (its double-click zoom). */
  inputScene: null | {
    zoomTowards?(pointer: { x: number; y: number }): void;
    stepCamera?(
      key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
    ): void;
  };
  /** Where the stations layer says every item stands (the tour's frame);
   *  null: no item is known. */
  itemPoint: THREE.Vector3 | null;
  /** The viewpoint the stations layer gives every selection (the tour's
   *  frame); null: none. */
  viewpoint: null | {
    at: THREE.Vector3;
    ahead: THREE.Vector3;
    hfovDeg: number;
  };
  /** How often the map's coverage was read. */
  coverageCalls: number;
  /** The options the view was made with. */
  viewOptions: null | {
    quality?: string;
    band?: boolean;
    stencil?: boolean;
    fill?: boolean;
    reversedDepth?: boolean;
    holdFullClouds?: () => boolean;
  };
  /** The options the air was mounted with. */
  airOptions: null | { clouds?: unknown };
  /** The frames the air was stepped with. */
  airSteps: { shareClouds?: (flat: number) => number }[];
  /** What the air's cloud switch was told. */
  cloudsOn: boolean[];
  /** The options the clouds were made with (their `extra` depth). */
  cloudsOptions: null | {
    before?: boolean;
    extra?: () => readonly THREE.Object3D[];
  };
  /** What making a city throws; null: it is made. */
  cityError: Error | null;
  /** The options each city was made with, and the loads it was asked. */
  cityOptions: {
    parent: unknown;
    heightsUrl?: string;
    deepHeightsZoom?: number;
    createWorker(): unknown;
  }[];
  cityLoads: { target: unknown; zoom: number; fresh: boolean }[];
  /** How often a city was told to stop its load. */
  cityAborts: number;
  /** The share of the ground the relief mount reports (1: the relief
   *  carries all of it, 0: the globe's surface). */
  reliefShare: number;
  /** The relief mount: what it was made with and how it was driven. */
  reliefMount: null | {
    options: { globe: unknown; relief: unknown; fill: boolean };
    altitudesM: number[];
    cloudShares: number[];
    /** The flat layer's shares the cloud shell was asked for. */
    cloudFlats: number[];
    disposed: boolean;
  };
  /** What the relief was made with. */
  terrainInput: null | {
    device?: string;
    imagery?: unknown;
    template?: unknown;
    osmGain?: number;
    osmGainMode?: string;
  };
  /** Whether the stations layer hands out its objects (a station is then
   *  admitted at its first upload); false: none ever is. */
  admits: boolean;
  /** The layer's codes' corners (world), as `codeCorners` gives them. */
  codeCorners: THREE.Vector3[][];
  /** Whether the relief mount says nothing of the relief is loading. */
  settled: boolean;
  /** The whole-Earth imagery the view's module hands out. */
  imagery: object;
}

const fakes = vi.hoisted((): Fakes => ({
  colourGrade: null,
  log: [],
  manifest: null,
  gesture: null,
  busy: false,
  seams: null,
  view: null,
  controls: null,
  reliefPlanes: null,
  zoomOutLimit: null,
  draws: [],
  dustMesh: null,
  groundM: 500,
  grade: 0,
  groundEndsNorthM: null,
  groundAt(latRad: number): number | null {
    if (this.groundM === null) return null;
    const northM = ((latRad * 180) / Math.PI - 48.1374) * 111_200;
    if (this.groundEndsNorthM !== null && northM > this.groundEndsNorthM)
      return null;
    return this.groundM + this.grade * northM;
  },
  inputScene: null,
  coverageCalls: 0,
  viewOptions: null,
  terrainInput: null,
  imagery: { name: "whole-Earth imagery" },
  reliefShare: 1,
  reliefMount: null,
  admits: false,
  codeCorners: [],
  settled: true,
  itemPoint: null,
  viewpoint: null,
  airOptions: null,
  airSteps: [],
  cloudsOn: [],
  cloudsOptions: null,
  cityError: null,
  cityOptions: [],
  cityLoads: [],
  cityAborts: 0,
}));

vi.mock("osm-h3/elevation/egm96", () => ({
  egm96Geoid: () => ({ undulationMetres: () => 47 }),
}));

vi.mock("gps-plus-slam-globe/view", async (importOriginal) => {
  const THREE = await import("three");
  const { worldFromEcefAt } = await import("gps-plus-slam-globe/editor");
  const { WGS84_ELLIPSOID, viewPoseEcef } =
    await import("gps-plus-slam-globe/test-utils/view-pose");
  return {
    ...(await importOriginal<object>()),
    creditsFor: () => [],
    // The air's clouds factory: the air is faked, so it is only passed on.
    globeViewClouds: (_view: unknown, options: Fakes["cloudsOptions"]) => {
      fakes.cloudsOptions = options;
      return () => null;
    },
    // The city: its options and loads recorded, its root a group.
    createGlobeCity: (options: Fakes["cityOptions"][number]) => {
      if (fakes.cityError !== null) throw fakes.cityError;
      fakes.cityOptions.push(options);
      const root = new THREE.Group();
      let fade = 0;
      const none = { total: 0, warm: 0, fetched: 0, failed: 0 };
      const running = {
        outcome: null,
        ended: false,
        progress: 0,
        counts: { overpass: none, dem: none },
      };
      let load: typeof running | null = null;
      return {
        root,
        load: (target: unknown, asked: { zoom: number; fresh?: boolean }) => {
          load = running;
          fakes.cityLoads.push({
            target,
            zoom: asked.zoom,
            fresh: asked.fresh === true,
          });
          return { progress: () => 0, done: false };
        },
        setFade: (value: number) => {
          fade = value;
        },
        follow() {},
        state: () => ({ phase: "loading", fade, shown: 0, load }),
        abort() {
          load = null;
          fakes.cityAborts += 1;
        },
        dispose() {},
      };
    },
    createGlobeImagery: () => fakes.imagery,
    mountGlobeRelief: (options: {
      globe: unknown;
      relief: unknown;
      fill: boolean;
    }) => {
      const mount: NonNullable<Fakes["reliefMount"]> = {
        options,
        altitudesM: [],
        cloudShares: [],
        cloudFlats: [],
        disposed: false,
      };
      fakes.reliefMount = mount;
      return {
        step: (_nowMs: number, frame: { altitudeM: number }) => {
          mount.altitudesM.push(frame.altitudeM);
          return fakes.reliefShare;
        },
        draw: (frame: { updateRelief(): void }) => {
          if (fakes.reliefShare > 0) {
            frame.updateRelief();
          }
        },
        shareClouds: (on: boolean, flat: number) => {
          mount.cloudFlats.push(flat);
          const share = on ? fakes.reliefShare : 0;
          mount.cloudShares.push(share);
          return share;
        },
        share: () => fakes.reliefShare,
        target: () => fakes.reliefShare,
        reliefSettled: () => fakes.settled,
        release: {},
        dispose: () => {
          mount.disposed = true;
        },
      };
    },
    mountGlobeViewAir: (_view: unknown, options: Fakes["airOptions"]) => {
      fakes.airOptions = options;
      return {
        afterSky() {},
        step: (frame: Fakes["airSteps"][number] = {}) => {
          fakes.airSteps.push(frame);
        },
        afterScene: () => {
          fakes.draws.push("air");
        },
        haze() {},
        hazeObject() {},
        setClouds: (on: boolean) => fakes.cloudsOn.push(on),
        cloudShell: () => null,
        state: () => null,
        dispose: () => fakes.log.push("air-dispose"),
      };
    },
    createGlobeCameraControls: (
      _scene: unknown,
      _camera: unknown,
      _canvas: unknown,
      _globe: unknown,
      options: { reliefPlanes?: Fakes["reliefPlanes"] },
    ) => {
      fakes.reliefPlanes = options.reliefPlanes ?? null;
      const controls = {
        pickFrom: vi.fn(),
        update: vi.fn(),
        release: vi.fn(),
        lease: vi.fn(),
        busy: () => fakes.busy,
        followIntro: vi.fn(),
        limit: vi.fn((limitM: () => number) => {
          fakes.zoomOutLimit = limitM;
        }),
        dispose: vi.fn(),
      };
      fakes.controls = controls;
      return controls;
    },
    createGlobeView: (options: {
      seams: Record<string, (...args: unknown[]) => unknown>;
      band?: boolean;
      grade?: string;
    }) => {
      fakes.seams = options.seams;
      fakes.colourGrade = options.grade ?? null;
      fakes.viewOptions = options;
      const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 1e7);
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      let target: { lat: number; lng: number } | null = null;
      const rotation = new THREE.Quaternion();
      const ecefCamera = () => {
        const inverse = group.matrix.clone().invert();
        rotation.setFromRotationMatrix(group.matrix);
        return {
          position: camera.position.clone().applyMatrix4(inverse),
          quaternion: rotation.clone().invert().multiply(camera.quaternion),
        };
      };
      const place = (pose: {
        position: THREE.Vector3;
        quaternion: THREE.Quaternion;
      }) => {
        rotation.setFromRotationMatrix(group.matrix);
        camera.position.copy(pose.position).applyMatrix4(group.matrix);
        camera.quaternion.copy(rotation).multiply(pose.quaternion);
        camera.updateMatrixWorld();
      };
      // As the view core's: the camera keeps its ECEF pose, the seam is told.
      const setFrameTarget = (next: { lat: number; lng: number }) => {
        if (target?.lat === next.lat && target.lng === next.lng) return;
        const before = ecefCamera();
        worldFromEcefAt(WGS84_ELLIPSOID, next, group.matrix);
        target = { ...next };
        group.updateMatrixWorld(true);
        place(before);
        options.seams.frameChanged?.(target);
      };
      const renderer = {
        // As three.js keeps it: each render adds its call, resetting first
        // only with `autoReset`.
        info: {
          autoReset: true,
          render: { calls: 0 },
          reset() {
            renderer.info.render.calls = 0;
          },
        },
        setPixelRatio() {},
        compile() {},
        initTexture() {},
        getDrawingBufferSize: (size: THREE.Vector2) => size.set(800, 600),
        getPixelRatio: () => 1,
        // The streaks, and the interface pass over the view's scene (the
        // view itself is faked).
        render: (drawn: THREE.Scene) => {
          if (renderer.info.autoReset) renderer.info.reset();
          renderer.info.render.calls++;
          if (drawn === fakes.view?.scene) {
            fakes.draws.push("interface");
            return;
          }
          const mesh = drawn.children[0] as THREE.Mesh<
            THREE.BufferGeometry,
            THREE.ShaderMaterial
          >;
          fakes.dustMesh = mesh;
          fakes.draws.push(`dust ${mesh.material.uniforms.uWeight?.value}`);
        },
        forceContextLoss: () => fakes.log.push("force-context-loss"),
        setAnimationLoop: (loop: (() => void) | null) => {
          fakes.log.push(loop === null ? "loop-off" : "loop-on");
          // jsdom lays nothing out: the first tick resolves the open.
          loop?.();
        },
      };
      const view = {
        renderer,
        scene: new THREE.Scene(),
        camera,
        globe: {
          group,
          tiles: { group: new THREE.Group(), ellipsoid: WGS84_ELLIPSOID },
          template: new THREE.MeshStandardMaterial(),
          surfaceUniforms: { uCarrierShare: { value: 0 } },
          activeSources: () => [],
          update() {},
          updateClouds() {},
          state: () => ({}),
        },
        startClock() {},
        recentreFrame() {},
        frame() {},
        frameTarget: () => target,
        state: () => ({ frameRecentres: 0 }),
        sceneMs: () => 0,
        ecefCamera,
        // As the view core's: the camera only, the frame kept.
        placeCameraEcef(position: THREE.Vector3, quaternion: THREE.Quaternion) {
          place({ position, quaternion });
        },
        fitDistance: () => 20_000_000,
        radius: WGS84_ELLIPSOID.radius.x,
        setFrameTarget,
        placeView(pose: Pose) {
          const ecef = viewPoseEcef(WGS84_ELLIPSOID, pose);
          setFrameTarget({ lat: pose.lat, lng: pose.lng });
          place(ecef);
        },
        dispose: () => fakes.log.push("view-dispose"),
      };
      fakes.view = view;
      return view;
    },
  };
});

vi.mock("./editor3d-terrain.js", async () => {
  const THREE = await import("three");
  const { WGS84_ELLIPSOID } =
    await import("gps-plus-slam-globe/test-utils/view-pose");
  return {
    createEditorTerrain: (input: Fakes["terrainInput"]) => {
      fakes.terrainInput = input;
      return {
        terrain: {
          tiles: {
            group: new THREE.Group(),
            addEventListener() {},
            ellipsoid: WGS84_ELLIPSOID,
            loadProgress: 0.75,
            stats: {
              queued: 4,
              downloading: 2,
              parsing: 1,
              loaded: 40,
              failed: 0,
            },
            lruCache: { cachedBytes: 5_000_000, maxBytesSize: 64_000_000 },
          },
          plugin: {
            sampleCartographicElevation: (latRad: number) =>
              fakes.groundAt(latRad),
          },
        },
        groundAt: (latRad: number) => fakes.groundAt(latRad),
        update() {},
        credits: [],
        heights: {
          url: "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp",
          globalZoom: 12,
          maxZoom: 14,
        },
        osm: {
          stats: () => ({}),
          coverage: () => {
            fakes.coverageCalls++;
            return { waiting: 0, failed: 0 };
          },
          mapLoad: () => ({
            waiting: 3,
            failed: 1,
            givenUp: 0,
            ceilingWaitS: 12.5,
          }),
        },
        dispose() {},
      };
    },
  };
});

vi.mock("./editor3d-stations.js", async () => {
  const THREE = await import("three");
  return {
    DEFAULT_CODE_SIZE_M: 0.2,
    createStationsLayer: () => ({
      group: new THREE.Group(),
      setTour() {},
      stationObjects: () => (fakes.admits ? [] : null),
      pointOf: () => null,
      radiusOf: () => null,
      itemPointOf: () => fakes.itemPoint?.clone() ?? null,
      viewpointOf: () => fakes.viewpoint,
      codePointOf: () => null,
      codeCorners: () => fakes.codeCorners,
      setHidden() {},
      setGrowth() {},
      update() {},
      setShown() {},
      setPreview() {},
      pick: () => null,
      modelObject: () => null,
      stats: () => ({}),
      dispose() {},
    }),
  };
});

vi.mock("./editor3d-marks.js", () => ({
  createBillboard: () => null,
  createCodeFace: () => ({ dispose() {} }),
  createCodeSquare: () => null,
  resizeBillboard() {},
}));

vi.mock("./editor3d-gizmo.js", async () => {
  const THREE = await import("three");
  return {
    drawGizmoPictures: () => ({}),
    createGizmo: () => ({
      parts: { disc: new THREE.Mesh(), knob: new THREE.Sprite(), dots: [] },
      update() {},
      dispose() {},
    }),
  };
});

vi.mock("./editor3d-model-parts.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createModelParts: () => ({ update() {}, stats: () => ({}), dispose() {} }),
}));

vi.mock("./editor3d-input.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSceneInput: (options: { scene: Fakes["inputScene"] }) => {
    fakes.inputScene = options.scene;
    return {
      gesture: () => fakes.gesture,
      frame() {},
      cancel() {},
      dispose() {},
    };
  },
}));

vi.mock("../tour-document.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  manifestToWrite: () => fakes.manifest,
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

/** A tour of one station at Munich, its centre drawn `heightM` over the
 *  ellipsoid (its file height N more). */
function tourAt(heightM: number) {
  fakes.manifest = {
    stations: [
      {
        id: "s1",
        geo: { ...MUNICH, alt: heightM + N },
        foundRadiusM: 5,
      },
    ],
  };
}

function deps(): Editor3dDeps {
  const container = document.createElement("div");
  document.body.append(container);
  return {
    container,
    credits: document.createElement("div"),
    store: {
      getState: () => ({
        tourDocument: {},
        editorView: { selected: null, modelFocus: null, modelPick: null },
      }),
      subscribe: () => () => undefined,
      dispatch: () => undefined,
    },
    levels: () => new Map(),
    loadContent: () => Promise.reject(new Error("none here")),
    events: { contextLost() {}, failed() {} },
    edits: {},
  } as unknown as Editor3dDeps;
}

let open: Editor3dView | null = null;
async function openAt(
  heightM: number,
  extra: Partial<Editor3dDeps> = {},
): Promise<Editor3dView> {
  tourAt(heightM);
  open = await openGlobeEditor(
    { ...deps(), ...extra },
    { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
  );
  return open;
}

/** The camera's place (degrees) read from the fake view's ECEF pose. */
function cameraPlace(): { lat: number; lon: number } {
  const view = fakes.view;
  if (view === null) throw new Error("no view");
  const ecef = view.camera.position
    .clone()
    .applyMatrix4(view.globe.group.matrix.clone().invert());
  const c = WGS84_ELLIPSOID.getPositionToCartographic(ecef, {
    lat: 0,
    lon: 0,
    height: 0,
  });
  return { lat: c.lat / DEG, lon: c.lon / DEG };
}

/** The camera placed at the tour's latitude less `southM`, `aboveM` over
 *  `groundM` (or the ellipsoid), looking north `pitchDeg`. */
function placeCamera(
  aboveM: number,
  pitchDeg: number,
  groundM: number | null,
  southM = 0,
): void {
  fakes.view?.placeView({
    lat: MUNICH.lat - southM / 111_200,
    lng: MUNICH.lon,
    altitudeKm: ((groundM ?? 0) + aboveM) / 1000,
    headingDeg: 0,
    pitchDeg,
  });
}

/** A world point's height over the ellipsoid. */
function heightOfWorld(point: THREE.Vector3): number {
  const view = fakes.view;
  if (view === null) throw new Error("no view");
  const ecef = point
    .clone()
    .applyMatrix4(view.globe.group.matrix.clone().invert());
  return WGS84_ELLIPSOID.getPositionToCartographic(ecef, {
    lat: 0,
    lon: 0,
    height: 0,
  }).height;
}

/** The camera's forward (the world). */
function forwardOf(camera: THREE.Camera): THREE.Vector3 {
  return new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
}

/** The tour's centre at its drawn height, in the world now. */
function tourCentreWorld(heightM: number): THREE.Vector3 {
  const view = fakes.view;
  if (view === null) throw new Error("no view");
  const ecefFromTour = worldFromEcefAt(
    WGS84_ELLIPSOID,
    { lat: MUNICH.lat, lng: MUNICH.lon },
    new THREE.Matrix4(),
  ).invert();
  return new THREE.Vector3(0, heightM, 0)
    .applyMatrix4(ecefFromTour)
    .applyMatrix4(view.globe.group.matrix);
}

beforeEach(() => {
  fakes.log.length = 0;
  fakes.gesture = null;
  fakes.busy = false;
  fakes.groundM = DRAWN_M;
  fakes.grade = 0;
  fakes.groundEndsNorthM = null;
  fakes.inputScene = null;
  fakes.coverageCalls = 0;
  fakes.viewOptions = null;
  fakes.reliefPlanes = null;
  fakes.zoomOutLimit = null;
  fakes.draws = [];
  fakes.dustMesh = null;
  fakes.terrainInput = null;
  fakes.reliefShare = 1;
  fakes.reliefMount = null;
  fakes.admits = false;
  fakes.codeCorners = [];
  fakes.settled = true;
  fakes.itemPoint = null;
  fakes.viewpoint = null;
  fakes.airOptions = null;
  fakes.airSteps = [];
  fakes.cloudsOn = [];
  fakes.cloudsOptions = null;
  fakes.cityError = null;
  fakes.cityOptions = [];
  fakes.cityLoads = [];
  fakes.cityAborts = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  open?.dispose();
  open = null;
  document.body.replaceChildren();
});

describe("openGlobeEditor's wiring", () => {
  // Why this test matters: the near plane is a share of the camera's height.
  // Over the ellipsoid alone that height is hundreds of metres in a town well
  // above the sea, and a camera 30 m up cuts the ground in front of it away.
  // Before the relief is drawn the globe's own surface is the ground, so its
  // planes must stay the ellipsoid's.
  it("fits the clip planes to the drawn ground once the relief is drawn", async () => {
    await openAt(DRAWN_M);
    for (const aboveM of [30, 300, 10_000]) {
      placeCamera(aboveM, -20, DRAWN_M);
      const { clearanceM, peakM } = fakes.reliefPlanes?.() ?? {};
      expect(clearanceM).toBeCloseTo(aboveM, 1);
      expect(peakM).toBe(8_850);
    }
    fakes.groundM = null;
    expect(fakes.reliefPlanes?.()).toEqual({ peakM: 8_850 });
    fakes.groundM = DRAWN_M;
    fakes.reliefShare = 0;
    expect(fakes.reliefPlanes?.()).toEqual({});
  });

  // Why this test matters: the link's name is judged by the globe's own
  // table, so a known one reaches the view as it is and a mistyped one
  // opens the default look with a warning, never a dead view.
  it("hands the link's grade to the view, an unknown one as the default", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    open = await openGlobeEditor(deps(), {
      ...readGlobeSwitch("?grade=agx"),
    });
    expect(fakes.colourGrade).toBe("agx");
    open.dispose();
    open = await openGlobeEditor(deps(), {
      ...readGlobeSwitch("?grade=nope"),
    });
    expect(fakes.colourGrade).toBe("aces");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("nope"));
    warn.mockRestore();
  });

  // Why this test matters: a phone held sideways is wider than a small
  // tablet, and a laptop scaled to 150 % has a screen as low as one. Judged
  // by the size alone, one of them gets the other's budget of tiles.
  it("gives the relief a phone's budget on a phone, not on a scaled laptop", async () => {
    const { innerWidth, matchMedia, screen } = window;
    try {
      for (const [width, height, coarse, device] of [
        [1280, 720, false, "desktop"],
        [844, 390, true, "phone"],
        [1024, 768, true, "desktop"],
      ] as const) {
        vi.stubGlobal("innerWidth", width);
        vi.stubGlobal("screen", { width, height });
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: coarse && query === "(pointer: coarse)",
        }));
        await openAt(0);
        expect(fakes.terrainInput?.device, `${width} px`).toBe(device);
        open?.dispose();
      }
    } finally {
      vi.stubGlobal("matchMedia", matchMedia);
      vi.stubGlobal("screen", screen);
      vi.stubGlobal("innerWidth", innerWidth);
    }
  });

  it("holds the world frame still while a gesture runs", async () => {
    await openAt(0);
    const busy = () => fakes.seams?.gestureBusy?.();
    expect(busy()).toBe(false);
    fakes.gesture = "move";
    expect(busy()).toBe(true);
    fakes.gesture = null;
    fakes.busy = true;
    expect(busy()).toBe(true);
  });

  it("releases the controls when the world frame moves", async () => {
    await openAt(0);
    const before = fakes.controls?.release.mock.calls.length ?? 0;
    fakes.view?.setFrameTarget({ lat: 47.3, lng: 11.4 });
    expect(fakes.controls?.release.mock.calls.length).toBe(before + 1);
  });

  // Why: the editing reads the world through the ECEF matrices; they must
  // follow every frame move (the first view's included), not wait for the
  // first drawn frame.
  it("reads the place under the camera right after a frame move", async () => {
    const view = await openAt(0);
    const at = cameraPlace();
    expect(view.centre()?.lat).toBeCloseTo(at.lat, 6);
    expect(view.centre()?.lon).toBeCloseTo(at.lon, 6);
    fakes.view?.setFrameTarget({ lat: 47.3, lng: 11.4 });
    expect(view.centre()?.lat).toBeCloseTo(at.lat, 6);
    expect(view.centre()?.lon).toBeCloseTo(at.lon, 6);
  });

  // Why: the inspector keeps a typed heading in its field when the page
  // refused the turn. A turn answered as made though it was refused lost it.
  it("answers whether the page took a turn", async () => {
    const commit = vi.fn(() => true);
    const edits = { commit } as unknown as Editor3dDeps["edits"];
    const editorView = {
      selected: null,
      modelFocus: null,
      modelPick: null,
      unlockedStations: ["s1"],
    };
    const store = {
      ...deps().store,
      getState: () => ({ tourDocument: {}, editorView }),
    } as unknown as Editor3dDeps["store"];
    const view = await openAt(0, { edits, store });
    expect(view.turn("station:s1", 30)).toBe(true);
    commit.mockReturnValueOnce(false);
    expect(view.turn("station:s1", 30)).toBe(false);
    expect(commit).toHaveBeenCalledTimes(2);
    expect(view.turn("station:none", 30)).toBe(false);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  // Why: the page writes these heights into the tour file, whose heights
  // are ellipsoidal; the drawn ground is N lower.
  it("gives the page's ground heights with the geoid's N added", async () => {
    const view = await openAt(0);
    expect(view.centre()?.alt).toBeCloseTo(DRAWN_M + N, 6);
    expect(view.groundAt(MUNICH)).toBeCloseTo(DRAWN_M + N, 6);
  });

  // Why: measured from the frame's origin on the ellipsoid, a tour on a
  // hill would be zoomed and distanced from a point hundreds of metres
  // under it. Swept over tour heights 0 (where both agree), 515 and 2500 m.
  it.each([0, 515, 2500])(
    "measures the zoom and the distance to the tour's centre at %s m",
    async (heightM) => {
      // No ground under the screen's centre: the tour is what is measured.
      fakes.groundM = null;
      const view = await openAt(heightM);
      const camera = fakes.view?.camera;
      if (camera === undefined) throw new Error("no camera");
      const centre = tourCentreWorld(heightM);
      view.setDistance(1000);
      expect(camera.position.distanceTo(centre)).toBeCloseTo(1000, 3);
      view.zoom(1);
      expect(camera.position.distanceTo(centre)).toBeCloseTo(650, 3);
      view.zoom(-1);
      const out = 650 + 0.35 * Math.max(GLOBE_EDITOR_LOOK.backM, 650);
      expect(camera.position.distanceTo(centre)).toBeCloseTo(out, 3);
    },
  );

  // Why: the page's checks look at a character from four sides of his
  // station; a turn of the camera where it stands would carry the
  // station off the screen. The turn goes round the point the line of
  // sight meets (the ground ahead, else the tour's centre), keeping the
  // distance to it and the pitch. Swept over four headings, with the
  // ground loaded (200 m) and not.
  it.each([
    [90, 200],
    [180, 200],
    [270, null],
    [45, null],
  ])(
    "turns to heading %s round the point it looks at (ground at %s m)",
    async (headingDeg, groundM) => {
      fakes.groundM = groundM;
      const view = await openAt(groundM ?? 0);
      const camera = fakes.view?.camera;
      const group = fakes.view?.globe.group;
      if (camera === undefined || group === undefined)
        throw new Error("no camera");
      placeCamera(400, -30, groundM, 700);
      const ecefOf = (p: readonly number[]) =>
        new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(
          group.matrix.clone().invert(),
        );
      const before = view.stats();
      const lookEcef = ecefOf(before.look);
      const distance = camera.position.distanceTo(
        new THREE.Vector3(...before.look),
      );
      view.setHeading(headingDeg);
      const after = view.stats();
      const pose = (
        after.globe as { pose: { headingDeg: number; pitchDeg: number } }
      ).pose;
      expect(((pose.headingDeg % 360) + 360) % 360).toBeCloseTo(headingDeg, 1);
      expect(pose.pitchDeg).toBeCloseTo(-30, 1);
      expect(ecefOf(after.look).distanceTo(lookEcef)).toBeLessThan(0.5);
      expect(
        camera.position.distanceTo(new THREE.Vector3(...after.look)),
      ).toBeCloseTo(distance, 0);
    },
  );

  // Why: the top view (T) tilts the camera to look straight down; a tilt
  // where the camera stands carried the point it looked at, and the
  // selection there, off the screen. It tilts round that point instead,
  // as a turn does, keeping the distance to it, and back again. Swept
  // with the ground loaded (200 m) and not, from two pitches.
  it.each([
    [-30, 200],
    [-30, null],
    [-55, 200],
  ])(
    "tilts to the top view and back round the point it looks at (pitch %s, ground at %s m)",
    async (pitchDeg, groundM) => {
      fakes.groundM = groundM;
      const view = await openAt(groundM ?? 0);
      const camera = fakes.view?.camera;
      const group = fakes.view?.globe.group;
      if (camera === undefined || group === undefined)
        throw new Error("no camera");
      placeCamera(400, pitchDeg, groundM, 700);
      const ecefOf = (p: readonly number[]) =>
        new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(
          group.matrix.clone().invert(),
        );
      const pitchNow = () =>
        (view.stats().globe as { pose: { pitchDeg: number } }).pose.pitchDeg;
      const lookEcef = ecefOf(view.stats().look);
      const distance = camera.position.distanceTo(
        new THREE.Vector3(...view.stats().look),
      );
      for (const [on, pitch] of [
        [true, -89],
        [false, GLOBE_EDITOR_LOOK.aimPitchDeg],
      ] as const) {
        view.setTop(on);
        const after = view.stats();
        expect(pitchNow()).toBeCloseTo(pitch, 1);
        expect(ecefOf(after.look).distanceTo(lookEcef)).toBeLessThan(0.5);
        expect(
          camera.position.distanceTo(new THREE.Vector3(...after.look)),
        ).toBeCloseTo(distance, 0);
      }
    },
  );

  // Why: a turn places the camera; the speed streaks must start again
  // from where it now stands, or the speed of a dive under way carries
  // over the turn and the first frame after it still draws streaks. The
  // camera here looks steeply down from high enough that the turn moves
  // it less than its height (the streaks' own teleport test, which resets
  // them anyway, does not fire): the cases above, at 30 degrees from
  // 400 m, move it farther than that and cannot tell. The restart is the
  // turn's placing of the pose (`placePose`).
  it.each([
    [45, 200],
    [180, null],
  ])(
    "starts the speed streaks again after a turn to heading %s (ground at %s m)",
    async (headingDeg, groundM) => {
      fakes.groundM = groundM;
      const view = await openAt(groundM ?? 0);
      const seams = fakes.seams;
      if (seams === null) throw new Error("no seams");
      let now = 1_000;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      const dustOf = () =>
        (view.stats().globe as { dust: { speedMps: number; shown: boolean } })
          .dust;
      // A dive of 1 km in a frame from 5 km up.
      placeCamera(5_000, -80, groundM);
      seams.beforeScene?.();
      now += 16;
      placeCamera(4_000, -80, groundM);
      seams.beforeScene?.();
      expect(dustOf().speedMps).toBeGreaterThan(1_000);
      view.setHeading(headingDeg);
      now += 16;
      seams.beforeScene?.();
      expect(dustOf()).toMatchObject({ speedMps: 0, shown: false });
    },
  );

  // Why: the double click's (and the double tap's) zoom found the ground
  // with the default reach (5 km) and did nothing past it, nor where no
  // heights had loaded. From any height it steps a share toward the
  // sampled ground under the pointer, to its horizon, and toward the
  // ellipsoid where no ground answers. Swept over three heights, each with
  // the ground beyond 5 km, loaded (200 m) and not.
  it.each([
    [300, -2, 200],
    [8_000, -20, 200],
    [40_000, -30, 200],
    [300, -2, null],
    [8_000, -20, null],
    [40_000, -30, null],
  ])(
    "zooms a double click from %s m up (%s deg) toward the ground at %s m",
    async (aboveM, pitchDeg, groundM) => {
      fakes.groundM = groundM;
      await openAt(0);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(aboveM, pitchDeg, groundM);
      const before = camera.position.clone();
      const forward = forwardOf(camera);
      // jsdom lays nothing out: the canvas counts 1 px, so 0.5 is its middle.
      zoomTowards({ x: 0.5, y: 0.5 });
      const move = camera.position.clone().sub(before);
      expect(move.length()).toBeGreaterThan(aboveM * 0.3);
      expect(move.clone().normalize().dot(forward)).toBeCloseTo(1, 6);
      // The point stepped toward: the move is ZOOM_SHARE (0.35) of the way.
      const target = before.clone().addScaledVector(move, 1 / 0.35);
      expect(heightOfWorld(target)).toBeCloseTo(groundM ?? 0, 0);
    },
  );

  // Why: the zoom buttons stepped a share of the distance to the TOUR: 50
  // km from it, 300 m up and looking 45 degrees down, one step flew 17.5
  // km forward, kilometres under the ground. They step a share of the
  // distance to the ground under the screen's centre instead.
  it("zooms a button step toward the ground ahead, not the far tour", async () => {
    fakes.groundM = 200;
    await openAt(0);
    const camera = fakes.view?.camera;
    if (camera === undefined) throw new Error("no camera");
    placeCamera(300, -45, 200, 50_000);
    const before = camera.position.clone();
    open?.zoom(1);
    const moved = camera.position.distanceTo(before);
    expect(moved).toBeCloseTo(0.35 * 300 * Math.SQRT2, -1);
    expect(heightOfWorld(camera.position) - 200).toBeGreaterThan(
      GLOBE_EDITOR_LOOK.eyeM,
    );
  });

  // Why: a step is at least a share of `backM` (30 m), so close over the
  // ground one step forward could take the camera under it. Swept from
  // just over eye height to 40 m, steep and shallow: never under eye
  // height.
  it.each([
    [1.8, -45],
    [3, -45],
    [10, -80],
    [40, -60],
    [3, -10],
  ])(
    "never steps under eye height from %s m up at %s deg",
    async (aboveM, pitchDeg) => {
      fakes.groundM = 200;
      await openAt(0);
      const camera = fakes.view?.camera;
      if (camera === undefined) throw new Error("no camera");
      placeCamera(aboveM, pitchDeg, 200);
      open?.zoom(1);
      expect(heightOfWorld(camera.position) - 200).toBeGreaterThanOrEqual(
        GLOBE_EDITOR_LOOK.eyeM - 1e-3,
      );
    },
  );

  // Why: the editor lands at eye height looking a little down, and the
  // library keeps it there. The cap that keeps the camera over the ground
  // scaled the WHOLE move by the room left under it, which at eye height
  // is none, so "+", a double click on the ground and the phone's double
  // tap did nothing there. Only the move's downward part is capped: the
  // camera walks forward at eye height. The bound above (never under eye
  // height) passed a move of nothing, so this pins the progress. Swept
  // over -3, -5 and -10 degrees, by the button and by the double click.
  it.each([
    [-3, "button"],
    [-5, "button"],
    [-10, "button"],
    [-3, "click"],
    [-5, "click"],
    [-10, "click"],
  ] as const)(
    "walks forward from eye height looking %s deg down (%s)",
    async (pitchDeg, how) => {
      fakes.groundM = 200;
      await openAt(0);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(GLOBE_EDITOR_LOOK.eyeM, pitchDeg, 200);
      const before = camera.position.clone();
      const heightBefore = heightOfWorld(before);
      // The ground straight ahead (the screen's middle; jsdom's canvas is
      // 1 px, so 0.5 is its middle).
      const groundAheadM = GLOBE_EDITOR_LOOK.eyeM / Math.sin(-pitchDeg * DEG);
      const act = {
        button: () => open?.zoom(1),
        click: () => {
          zoomTowards({ x: 0.5, y: 0.5 });
        },
      }[how];
      const stepM = {
        button: 0.35 * Math.max(GLOBE_EDITOR_LOOK.backM, groundAheadM),
        click: 0.35 * groundAheadM,
      }[how];
      act();
      const move = camera.position.clone().sub(before);
      const rise = heightOfWorld(camera.position) - heightBefore;
      const level = Math.sqrt(Math.max(0, move.lengthSq() - rise * rise));
      expect(level / (stepM * Math.cos(pitchDeg * DEG))).toBeCloseTo(1, 1);
      expect(heightOfWorld(camera.position) - 200).toBeGreaterThanOrEqual(
        GLOBE_EDITOR_LOOK.eyeM - 1e-3,
      );
    },
  );

  // Why: the cap measured the room left over the ground under the step's
  // START only, so on ground rising ahead a step from eye height (at least
  // 10.5 m by the button) ended under eye height from about a 6 % grade and
  // under the ground itself on a 30 % one. The ground at the step's end
  // counts too: the camera ends eye height over the higher of the two.
  // Swept over grades from falling 30 % to rising 40 %, at the landed pitch
  // and at -10 deg, by the button and by the double click; each step still
  // walks north. On ground level or rising ahead the higher ground is
  // the end's, so the camera ends exactly eye height over it: a lift
  // larger than needed fails as well as one too small.
  const LANDED_PITCH_DEG =
    -Math.atan2(GLOBE_EDITOR_LOOK.eyeM, GLOBE_EDITOR_LOOK.backM) / DEG;
  it.each(
    [-0.3, 0, 0.06, 0.1, 0.2, 0.3, 0.4].flatMap((grade) =>
      [LANDED_PITCH_DEG, -10].flatMap((pitchDeg) =>
        (["button", "click"] as const).map(
          (how) => [grade, pitchDeg, how] as const,
        ),
      ),
    ),
  )(
    "stays eye height over a %s grade from eye height at %s deg (%s)",
    async (grade, pitchDeg, how) => {
      fakes.groundM = 200;
      fakes.grade = grade;
      await openAt(0);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(GLOBE_EDITOR_LOOK.eyeM, pitchDeg, 200);
      if (how === "button") open?.zoom(1);
      else zoomTowards({ x: 0.5, y: 0.5 });
      const place = cameraPlace();
      const groundEndM = fakes.groundAt(place.lat * DEG);
      if (groundEndM === null) throw new Error("no ground");
      const overEndM = heightOfWorld(camera.position) - groundEndM;
      // Exactly eye height where the end's ground is the higher one.
      const upToM =
        grade >= 0 ? GLOBE_EDITOR_LOOK.eyeM + 1e-2 : Number.POSITIVE_INFINITY;
      expect(overEndM).toBeGreaterThanOrEqual(GLOBE_EDITOR_LOOK.eyeM - 1e-3);
      expect(overEndM).toBeLessThan(upToM);
      expect((place.lat - MUNICH.lat) * 111_200).toBeGreaterThan(0.3);
    },
  );

  // Why: the floor is the higher of the grounds under the step's start
  // and under its end, either alone where the other is not loaded. With
  // heights loaded under the start only, the start's ground is the floor:
  // the camera ends eye height over it, neither dropped to the tour's
  // drawn height (taking the end's ground alone, with the tour as the
  // stand-in) nor lifted further. Swept over the landed pitch and -10
  // deg, by the button and by the double click.
  it.each(
    [LANDED_PITCH_DEG, -10].flatMap((pitchDeg) =>
      (["button", "click"] as const).map((how) => [pitchDeg, how] as const),
    ),
  )(
    "stays eye height over the start's ground with none under the end at %s deg (%s)",
    async (pitchDeg, how) => {
      fakes.groundM = 200;
      fakes.groundEndsNorthM = 0.1;
      await openAt(0);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(GLOBE_EDITOR_LOOK.eyeM, pitchDeg, 200);
      if (how === "button") open?.zoom(1);
      else zoomTowards({ x: 0.5, y: 0.5 });
      const place = cameraPlace();
      expect(fakes.groundAt(place.lat * DEG)).toBeNull();
      expect(
        Math.abs(heightOfWorld(camera.position) - 200 - GLOBE_EDITOR_LOOK.eyeM),
      ).toBeLessThan(1e-2);
    },
  );

  // Why: with no heights loaded under the camera a double click aims at
  // the ellipsoid, so near a tour on a hill one click took the camera
  // hundreds of metres under the real ground there. With no ground loaded
  // the tour's own drawn height stands in for it. Swept over tours at 515
  // and 2500 m, looking 10 and 45 degrees down.
  it.each([
    [515, -10],
    [515, -45],
    [2500, -10],
    [2500, -45],
  ])(
    "keeps a double click eye height over a tour at %s m with no ground loaded (%s deg)",
    async (heightM, pitchDeg) => {
      fakes.groundM = null;
      await openAt(heightM);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(heightM + GLOBE_EDITOR_LOOK.eyeM, pitchDeg, null);
      const before = camera.position.clone();
      zoomTowards({ x: 0.5, y: 0.5 });
      expect(camera.position.distanceTo(before)).toBeGreaterThan(1);
      expect(heightOfWorld(camera.position) - heightM).toBeGreaterThanOrEqual(
        GLOBE_EDITOR_LOOK.eyeM - 1e-3,
      );
    },
  );

  // Why: the tour's drawn height stands in for missing ground only near
  // the tour. 50 km from a tour at 2500 m, a step with no ground loaded
  // lifted the camera from 300 m to 2500 m; there no ground means no
  // lift. Swept over the button and the double click, 10 and 45 degrees
  // down.
  it.each([
    [-10, "button"],
    [-45, "button"],
    [-10, "click"],
    [-45, "click"],
  ] as const)(
    "does not lift a camera far from the tour with no ground loaded (%s deg, %s)",
    async (pitchDeg, how) => {
      fakes.groundM = null;
      await openAt(2500);
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      placeCamera(300, pitchDeg, null, 50_000);
      if (how === "button") open?.zoom(1);
      else zoomTowards({ x: 0.5, y: 0.5 });
      expect(heightOfWorld(camera.position)).toBeLessThan(300 + 1e-3);
    },
  );

  // Why: the stand-in's reach was computed once from the tour at open,
  // so a station added 50 km away later still read as "far from the tour"
  // there and a step with no ground loaded could sink under its height.
  // The reach follows the tour as it is edited. Swept over the button and
  // the double click.
  it.each(["button", "click"] as const)(
    "lifts over a station added 50 km away after the open (%s)",
    async (how) => {
      fakes.groundM = null;
      tourAt(2500);
      let listener: () => void = () => undefined;
      let doc: object = {};
      const store = {
        getState: () => ({
          tourDocument: doc,
          editorView: { selected: null, modelFocus: null, modelPick: null },
        }),
        subscribe: (l: () => void) => {
          listener = l;
          return () => undefined;
        },
        dispatch: () => undefined,
      } as unknown as Editor3dDeps["store"];
      open = await openGlobeEditor(
        { ...deps(), store },
        { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
      );
      const camera = fakes.view?.camera;
      const zoomTowards = fakes.inputScene?.zoomTowards;
      if (camera === undefined || zoomTowards === undefined)
        throw new Error("no camera or zoom");
      fakes.manifest = {
        stations: [
          { id: "s1", geo: { ...MUNICH, alt: 2500 + N }, foundRadiusM: 5 },
          {
            id: "far",
            geo: {
              lat: MUNICH.lat - 50_000 / 111_200,
              lon: MUNICH.lon,
              alt: 2500 + N,
            },
            foundRadiusM: 5,
          },
        ],
      };
      doc = {};
      listener();
      placeCamera(300, -10, null, 50_000);
      if (how === "button") open?.zoom(1);
      else zoomTowards({ x: 0.5, y: 0.5 });
      expect(heightOfWorld(camera.position)).toBeGreaterThanOrEqual(
        2500 + GLOBE_EDITOR_LOOK.eyeM - 1e-3,
      );
    },
  );

  // Why: with no ground loaded a step was lifted to the tour's mean height,
  // which in a tour from a valley up to a summit is neither's: at the summit
  // it could end 600 m under the station there, in the valley it flew 600 m
  // up. The nearest station or code of the tour stands in, as edited: the
  // summit is added after the open in half of the cases. Swept over the
  // three places, the button and the double click.
  it.each(
    (
      [
        ["in the valley", 200, 800],
        ["at a code half way", 2100, 1200],
        ["at the summit", 3800, 2000],
      ] as const
    ).flatMap(([where, southM, heightM]) =>
      (["button", "click"] as const).flatMap((how) =>
        [false, true].map((added) => ({ where, southM, heightM, how, added })),
      ),
    ),
  )(
    "keeps a step at eye height $where with no ground loaded ($how, summit added later: $added)",
    async ({ southM, heightM, how, added }) => {
      fakes.groundM = null;
      const south = (m: number, h: number) => ({
        lat: MUNICH.lat - m / 111_200,
        lon: MUNICH.lon,
        alt: h + N,
      });
      const valley = { id: "valley", geo: south(0, 800), foundRadiusM: 5 };
      const summit = { id: "summit", geo: south(4000, 2000), foundRadiusM: 5 };
      fakes.manifest = { stations: added ? [valley] : [valley, summit] };
      const levels = new Map([
        ["door", { qr: { id: "door", geo: south(2000, 1200) } }],
      ]) as unknown as ReturnType<Editor3dDeps["levels"]>;
      let listener: () => void = () => undefined;
      let doc: object = {};
      const store = {
        getState: () => ({
          tourDocument: doc,
          editorView: { selected: null, modelFocus: null, modelPick: null },
        }),
        subscribe: (l: () => void) => {
          listener = l;
          return () => undefined;
        },
        dispatch: () => undefined,
      } as unknown as Editor3dDeps["store"];
      open = await openGlobeEditor(
        { ...deps(), store, levels: () => levels },
        { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
      );
      fakes.manifest = { stations: [valley, summit] };
      doc = {};
      listener();
      placeCamera(GLOBE_EDITOR_LOOK.eyeM, -45, heightM, southM);
      if (how === "button") open.zoom(1);
      else fakes.inputScene?.zoomTowards?.({ x: 0.5, y: 0.5 });
      // The point nearest to the step's end: a button's step is measured to
      // the tour's centre, so from the far summit it leaves the summit.
      const endM = (MUNICH.lat - cameraPlace().lat) * 111_200;
      const [, nearestM] = [
        [0, 800],
        [2000, 1200],
        [4000, 2000],
      ].reduce((a, b) =>
        Math.abs((b[0] ?? 0) - endM) < Math.abs((a[0] ?? 0) - endM) ? b : a,
      );
      const camera = fakes.view?.camera;
      if (camera === undefined) throw new Error("no camera");
      expect(heightOfWorld(camera.position)).toBeCloseTo(
        (nearestM ?? Number.NaN) + GLOBE_EDITOR_LOOK.eyeM,
        1,
      );
    },
  );

  // Why: with no ground loaded the place under the camera was given at
  // the CAMERA's height, so "+" from 3 km up put a station 3 km in the
  // air. Near the tour it is the height of the tour's nearest station or
  // code (the camera lands about 150 m up, often before the ground is in,
  // and a station added then is kept at that height in the file); farther
  // out the camera's height less eye height; above the relief's ceiling
  // there is none (the page says why). Swept either side of the ceiling.
  it.each([
    GLOBE_EDITOR_LOOK.eyeM,
    300,
    GLOBE_EDITOR_LOOK.reliefCeilingM - DRAWN_M - 100,
  ])(
    "gives the tour's height under a camera %s m over it with no ground loaded",
    async (aboveM) => {
      for (const tourM of [0, DRAWN_M]) {
        fakes.groundM = null;
        const view = await openAt(tourM);
        placeCamera(tourM + aboveM, -30, null);
        const at = view.centre();
        if (at === null) throw new Error("no centre");
        expect(at.alt).toBeCloseTo(tourM + N, 3);
        expect(at.lat).toBeCloseTo(MUNICH.lat, 6);
        view.dispose();
        open = null;
      }
    },
  );
  // Why: a tour from a valley up to a summit has a mean height that is
  // neither's: a station added at the summit was kept 600 m under it, one
  // added in the valley 600 m over it. The nearest station's height is
  // right to what the ground rises between the two; a code placed nearer
  // than any station counts as well.
  it.each([
    ["in the valley", 200, 800],
    ["at the summit", 3800, 2000],
    ["at a code half way", 2100, 1200],
  ])(
    "gives the nearest station's or code's height %s with no ground loaded",
    async (_where, southM, groundM) => {
      fakes.groundM = null;
      const south = (m: number, heightM: number) => ({
        lat: MUNICH.lat - m / 111_200,
        lon: MUNICH.lon,
        alt: heightM + N,
      });
      fakes.manifest = {
        stations: [
          { id: "valley", geo: south(0, 800), foundRadiusM: 5 },
          { id: "summit", geo: south(4000, 2000), foundRadiusM: 5 },
        ],
      };
      const levels = new Map([
        ["door", { qr: { id: "door", geo: south(2000, 1200) } }],
      ]) as unknown as ReturnType<Editor3dDeps["levels"]>;
      open = await openGlobeEditor(
        { ...deps(), levels: () => levels },
        { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
      );
      placeCamera(150, -30, groundM, southM);
      expect(open.centre()?.alt).toBeCloseTo(groundM + N, 3);
    },
  );
  // Why: a camera flown down into a valley beside the tour is under the
  // nearest station; a station "under the camera" must not land over it.
  it("gives no height over a camera lower than the nearest station with no ground loaded", async () => {
    fakes.groundM = null;
    const view = await openAt(DRAWN_M);
    placeCamera(DRAWN_M - 100, -30, null, 1000);
    expect(view.centre()?.alt).toBeCloseTo(
      DRAWN_M - 100 - GLOBE_EDITOR_LOOK.eyeM + N,
      3,
    );
  });
  it.each([
    GLOBE_EDITOR_LOOK.eyeM,
    300,
    GLOBE_EDITOR_LOOK.reliefCeilingM - 100,
  ])(
    "gives eye height under a camera %s m up far from the tour with no ground loaded",
    async (aboveM) => {
      fakes.groundM = null;
      const view = await openAt(DRAWN_M);
      placeCamera(aboveM, -30, null, 50_000);
      const at = view.centre();
      if (at === null) throw new Error("no centre");
      expect(at.alt).toBeCloseTo(aboveM - GLOBE_EDITOR_LOOK.eyeM + N, 3);
      expect(Math.abs(at.lat - MUNICH.lat)).toBeGreaterThan(0.4);
    },
  );
  // Why: the heights known here are the opened tour's. A station added
  // elsewhere later (a new tour has none to begin with) says nothing about
  // them: taken there, the next station would be kept at the opened tour's
  // height, under a hill.
  it.each([[], [{ id: "s1", geo: { ...MUNICH, alt: N }, foundRadiusM: 5 }]])(
    "gives eye height near a station added away from the opened tour with no ground loaded",
    async (...opened) => {
      fakes.groundM = null;
      fakes.manifest = { stations: opened };
      let listener: () => void = () => undefined;
      let doc: object = {};
      const store = {
        getState: () => ({
          tourDocument: doc,
          editorView: { selected: null, modelFocus: null, modelPick: null },
        }),
        subscribe: (l: () => void) => {
          listener = l;
          return () => undefined;
        },
        dispatch: () => undefined,
      } as unknown as Editor3dDeps["store"];
      open = await openGlobeEditor(
        { ...deps(), store },
        { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
      );
      const hill = {
        lat: MUNICH.lat - 50_000 / 111_200,
        lon: MUNICH.lon,
        alt: 2500 + N,
      };
      fakes.manifest = {
        stations: [...opened, { id: "hill", geo: hill, foundRadiusM: 5 }],
      };
      doc = {};
      listener();
      placeCamera(2500 + 300, -30, null, 50_000);
      expect(open.centre()?.alt).toBeCloseTo(
        2500 + 300 - GLOBE_EDITOR_LOOK.eyeM + N,
        3,
      );
    },
  );
  it.each([GLOBE_EDITOR_LOOK.reliefCeilingM + 100, 40_000])(
    "gives no place under a camera %s m up with no ground loaded",
    async (aboveM) => {
      fakes.groundM = null;
      const view = await openAt(0);
      placeCamera(aboveM, -30, null);
      expect(view.centre()).toBeNull();
    },
  );

  // Why: the tree's "+" says a new station goes "under the camera". With
  // ground loaded and the camera tilted, the place the view looks at lies
  // hundreds of metres ahead; the station must land under the camera,
  // not there. Swept over pitches and heights.
  it.each([
    [300, -20],
    [300, -45],
    [1000, -30],
    [50, -60],
  ])(
    "gives the ground under a camera %s m up, tilted %s deg, with ground loaded",
    async (aboveM, pitchDeg) => {
      const view = await openAt(0);
      placeCamera(aboveM, pitchDeg, DRAWN_M, 800);
      const camera = cameraPlace();
      const at = view.centre();
      if (at === null) throw new Error("no centre");
      expect(at.lat).toBeCloseTo(camera.lat, 6);
      expect(at.lon).toBeCloseTo(camera.lon, 6);
      expect(at.alt).toBeCloseTo(DRAWN_M + N, 6);
      // The look point is elsewhere: the camera stands 800 m south.
      expect(Math.abs(at.lat - MUNICH.lat) * 111_200).toBeGreaterThan(700);
    },
  );

  /** One frame of the view at `now` (ms), as its loop runs it. */
  const frameAt = (now: number) => {
    fakes.seams?.driveCamera?.();
    fakes.seams?.update?.(now);
  };

  // Why: the editor's relief was plain beige on the plain imagery, under a
  // globe whose surface the relief never blended with, so the ground
  // changed colour and look where the relief took over. It is drawn as the
  // globe lab's is: the globe's own imagery (an overlay of its own) and
  // the globe's template, in a view whose surface compiles the band.
  it("draws the relief with the globe's imagery and look", async () => {
    await openAt(0);
    expect(fakes.viewOptions?.band).toBe(true);
    expect(fakes.terrainInput?.imagery).toBe(fakes.imagery);
    expect(fakes.terrainInput?.template).toBeDefined();
    expect(fakes.terrainInput?.template).toBe(
      (fakes.view?.globe as { template?: unknown }).template,
    );
  });

  // Why: the editor swapped the whole ground at 25 km (the globe's
  // surface hidden, the relief shown), so the picture jumped as the camera
  // passed it, while the globe lab hands the ground over across a band of
  // heights, the globe's surface filling every pixel the relief has not
  // loaded. The editor hands it over through the same mount, with the
  // fill, so it draws as the lab does; the carrier the page reports (and
  // picks on) is the one holding most of the ground.
  it("hands the ground over through the globe's relief mount, with the fill", async () => {
    await openAt(0);
    expect(fakes.viewOptions?.stencil).toBe(true);
    // A fill mount needs a view made with the fill: without it the globe's
    // surface keeps discarding by the carrier share, leaving holes where
    // the relief has no tile yet.
    expect(fakes.viewOptions?.fill).toBe(true);
    const mount = fakes.reliefMount;
    if (mount === null) throw new Error("no relief mount");
    expect(mount.options.fill).toBe(true);
    expect(mount.options.globe).toBe(fakes.view?.globe);
    // The relief handed over is the one drawn under the globe's group.
    const reliefTiles = (
      mount.options.relief as { tiles: { group: THREE.Object3D } }
    ).tiles;
    expect(reliefTiles.group.parent).toBe(fakes.view?.globe.group);
    placeCamera(500_000, -10, null);
    frameAt(16);
    expect(mount.altitudesM.at(-1)).toBeCloseTo(500_000, -1);
    expect(open?.stats().globe?.carrier).toBe("relief");
    fakes.reliefShare = 0;
    frameAt(32);
    expect(open?.stats().globe?.carrier).toBe("globe");
  });

  // Why: the same 25 km swap no longer exists, so a hold just above it
  // must not change the carrier; the mount alone decides it.
  it.each([0.4, 0.5, 0.6])(
    "reports the relief as the carrier from half the ground on (share %s)",
    async (share) => {
      await openAt(0);
      fakes.reliefShare = share;
      placeCamera(30_000, -10, null);
      frameAt(16);
      expect(open?.stats().globe?.carrier).toBe(
        share >= 0.5 ? "relief" : "globe",
      );
    },
  );

  // Why this test matters: a tier named by hand is a choice, and the canvas
  // follows the tier's own pixel ratio.
  it("takes the named quality", async () => {
    const opened = await openGlobeEditor(
      deps(),
      readGlobeSwitch("?quality=low"),
    );
    expect(fakes.viewOptions?.quality).toBe("low");
    opened.dispose();
  });

  // Why: the editor draws the lab's heavy 3D clouds, on by default with
  // a switch; the air carries them, and the View menu's
  // switch reaches them through the view.
  it("mounts the heavy clouds with the air and switches them", async () => {
    const view = await openAt(0);
    expect(typeof fakes.airOptions?.clouds).toBe("function");
    expect(fakes.cloudsOn).toEqual([]);
    view.setClouds(false);
    view.setClouds(true);
    expect(fakes.cloudsOn).toEqual([false, true]);
  });

  // Why: the comparing link is read by the switch and drawn by the clouds;
  // lost between the two it would show the same clouds twice.
  it("draws the clouds' look before only with clouds3d=before", async () => {
    for (const [search, before] of [
      ["", false],
      ["?clouds3d=before", true],
    ] as const) {
      const opened = await openGlobeEditor(deps(), readGlobeSwitch(search));
      expect(fakes.cloudsOptions?.before).toBe(before);
      opened.dispose();
    }
  });

  /** The test page's own Worker (none), put back after a test stubs one. */
  const noWorker = (globalThis as { Worker?: unknown }).Worker;

  // Why: the buildings are opt-out for a developer (`buildings=0`): no
  // city is made, so nothing is asked of Overpass, and the stats say so.
  it("makes no buildings with buildings=0", async () => {
    vi.stubGlobal("Worker", class {});
    tourAt(0);
    open = await openGlobeEditor(deps(), {
      ...readGlobeSwitch("?buildings=0"),
    });
    expect(fakes.cityOptions).toEqual([]);
    expect(open.stats().city).toBeNull();
    expect(fakes.cloudsOptions?.extra?.()).toEqual([]);
    vi.stubGlobal("Worker", noWorker);
  });

  // Why this test matters: the view opens without buildings when making them
  // throws, and nothing else on the page says that they are missing or why.
  it("opens without buildings when making them throws, and says why", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const broken = new Error("no city");
    fakes.cityError = broken;
    vi.stubGlobal("Worker", class {});
    try {
      const view = await openAt(0);
      expect(view.stats().city).toBeNull();
      expect(warn.mock.calls.filter((call) => call.includes(broken))).toEqual([
        [expect.stringContaining("buildings"), broken],
      ]);
    } finally {
      vi.stubGlobal("Worker", noWorker);
    }
  });

  // Why this test matters: a step that throws must neither keep the WebGL
  // context (a browser allows only a few) nor vanish without a word.
  it("frees everything past a clean-up step that throws, and warns", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const view = await openAt(0);
    const broken = new Error("air stuck");
    const push = fakes.log.push.bind(fakes.log);
    fakes.log.push = (entry) => {
      if (entry === "air-dispose") throw broken;
      return push(entry);
    };
    try {
      view.dispose();
    } finally {
      fakes.log.push = push;
    }
    expect(fakes.log).toContain("view-dispose");
    expect(fakes.log).toContain("force-context-loss");
    expect(
      warn.mock.calls.filter((call) => call.includes(broken)),
    ).toHaveLength(1);
  });

  // Why: the buildings stand on the relief's own height source (parity
  // with the drawn ground), under the Earth-centred group; they load at
  // the tour's centre on the relief's zoom once low enough, warm up from
  // the approach's start, stand in the clouds' depth, and the view's
  // toggle hides them.
  it("mounts the buildings at the tour on the relief's heights, with a toggle", async () => {
    const made: unknown[][] = [];
    vi.stubGlobal(
      "Worker",
      class {
        constructor(...args: unknown[]) {
          made.push(args);
        }
      },
    );
    const view = await openAt(0, { approach: { durationMs: 1_000 } });
    expect(fakes.cityOptions).toEqual([
      expect.objectContaining({
        parent: fakes.view?.globe.group,
        heightsUrl: "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp",
        // The relief draws zoom 14 where Mapterhorn has it: the buildings
        // read their heights there too (a building on zoom 12 heights
        // stood metres off the drawn ground).
        deepHeightsZoom: 14,
        // Without it the worker is not asked for the city's water.
        createWater: expect.any(Function),
      }),
    ]);
    for (const options of fakes.cityOptions) options.createWorker();
    expect(made).toEqual([
      [
        expect.objectContaining({
          href: expect.stringMatching(/\/globe-city-worker\.ts/),
        }),
        // Off: this page sends no error reports, so its worker must not.
        { type: "module", name: "reports-off" },
      ],
    ]);
    // The approach's start warms the city up at the tour's centre.
    expect(fakes.cityLoads[0]).toMatchObject({ zoom: 12, fresh: true });
    // The clouds' large pictures leave it the line meanwhile.
    expect(fakes.viewOptions?.holdFullClouds?.()).toBe(true);
    // Taken from the flight near the tour: the frame loads it there.
    view.setDistance(200);
    frameAt(16);
    expect(fakes.cityLoads.at(-1)).toMatchObject({ zoom: 12, fresh: false });
    expect(view.stats().city).toMatchObject({
      shown: true,
      worker: "loading",
      reliefGroundM: DRAWN_M,
    });
    view.setBuildings(false);
    expect(fakes.cityAborts).toBe(1); // the running load is stopped
    expect(fakes.viewOptions?.holdFullClouds?.()).toBe(false);
    expect(view.stats().city?.shown).toBe(false);
    expect(fakes.cloudsOptions?.extra?.()).toEqual([]);
    vi.stubGlobal("Worker", noWorker);
  });

  // Why: a new tour has no centre; the view opens over a stand-in place
  // in the creator's part of the world, where no buildings may load (it
  // is not the tour). Once the tour gets its first placed station the
  // buildings are mounted there, hidden still if the view hid them.
  it("mounts the buildings only at a real tour centre, once the tour has one", async () => {
    vi.stubGlobal("Worker", class {});
    fakes.manifest = { stations: [] };
    let listener: () => void = () => undefined;
    let tourDocument = {};
    const store = {
      getState: () => ({
        tourDocument,
        editorView: { selected: null, modelFocus: null, modelPick: null },
      }),
      subscribe: (next: () => void) => {
        listener = next;
        return () => undefined;
      },
      dispatch: () => undefined,
    };
    open = await openGlobeEditor(
      { ...deps(), store: store as unknown as Editor3dDeps["store"] },
      {
        ...readGlobeSwitch(""),
        hidePx: 4,
        crowdPx: 16,
      },
    );
    const view = open;
    expect(fakes.cityOptions).toEqual([]);
    expect(view.stats().city).toBeNull();
    view.setBuildings(false);
    // An edit that leaves the tour without a centre mounts nothing.
    tourDocument = {};
    listener();
    expect(fakes.cityOptions).toEqual([]);
    tourAt(0);
    tourDocument = {};
    listener();
    expect(fakes.cityOptions).toHaveLength(1);
    expect(view.stats().city?.shown).toBe(false);
    view.setBuildings(true);
    view.setDistance(200);
    frameAt(16);
    expect(fakes.cityLoads.at(-1)).toMatchObject({
      target: { lat: MUNICH.lat, lng: MUNICH.lon },
    });
    // A later edit keeps the one city.
    tourDocument = {};
    listener();
    expect(fakes.cityOptions).toHaveLength(1);
    vi.stubGlobal("Worker", noWorker);
  });

  // Why: the cloud shell takes the clouds as the relief takes the ground,
  // as in the lab: the air asks the relief mount for the shell's share at
  // the flat layer's share it planned.
  it("gives the air's clouds the relief mount's share", async () => {
    await openAt(0);
    fakes.reliefShare = 0.75;
    placeCamera(300, -10, DRAWN_M);
    frameAt(16);
    const frame = fakes.airSteps.at(-1);
    expect(frame?.shareClouds?.(0.3)).toBe(0.75);
    expect(fakes.reliefMount?.cloudFlats.at(-1)).toBe(0.3);
  });

  // Why: the approach now starts where the globe lab's intro zooms out to;
  // controls without the lab's limit would pull a takeover there in to
  // their own default at once, and would not let the creator zoom out to
  // where the flight began.
  it("lets the controls zoom out as far as the lab's, never nearer than the start", async () => {
    const view = await openAt(0, { approach: {} });
    const limitM = fakes.zoomOutLimit?.() ?? 0;
    const globe = view.stats().globe as {
      startCentreM: number;
      centreM: number;
    };
    expect(limitM).toBeGreaterThanOrEqual(50_000_000);
    expect(limitM).toBeGreaterThanOrEqual(globe.startCentreM);
    expect(globe.centreM).toBeLessThanOrEqual(limitM);
    expect(globe.centreM).toBeGreaterThan(49_000_000);
  });

  // Why: the streaks are drawn twice a frame, behind the Earth (before the
  // scene) and a share over it, before the air: the globe lab's order,
  // which keeps the air's haze over them; the interface is not drawn after
  // the air from this high (above the cloud deck it stays in the scene's
  // pass, see the next test). Off for dust=0, the speed still
  // measured; a teleport (an arrow step) restarts their speed, so a jump
  // never flashes them.
  for (const { dust, label, shown, draws } of [
    {
      dust: 1,
      label: "behind and over the Earth, before the air",
      shown: true,
      draws: ["dust 0.75", "dust 0.25", "air"],
    },
    {
      dust: 0,
      label: "nowhere for dust=0",
      shown: false,
      draws: ["air"],
    },
  ]) {
    it(`draws the speed streaks ${label}`, async () => {
      let now = 1_000;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      tourAt(0);
      open = await openGlobeEditor(deps(), { ...readGlobeSwitch(""), dust });
      const seams = fakes.seams;
      if (seams === null) throw new Error("no seams");
      const dive = (altitudeKm: number) => {
        fakes.view?.placeView({
          lat: MUNICH.lat,
          lng: MUNICH.lon,
          altitudeKm,
          headingDeg: 0,
          pitchDeg: -89,
        });
        seams.beforeScene?.();
      };
      dive(20_000);
      now += 16;
      dive(19_000);
      seams.afterScene?.();
      const state = open.stats().globe as {
        dust: { shown: boolean; speedMps: number };
      };
      expect(state.dust.speedMps).toBeGreaterThan(1e6);
      expect(state.dust.shown).toBe(shown);
      expect(fakes.draws).toEqual(draws);
      open.northUp();
      now += 16;
      seams.beforeScene?.();
      expect(
        (open.stats().globe as { dust: { speedMps: number } }).dust.speedMps,
      ).toBe(0);
    });
  }

  // Why: below the cloud deck the interface (the tour's billboards, rings
  // and poles) is drawn last, after the air, so the clouds' shadow
  // composited there does not darken it; above the deck it stays in the
  // scene's pass, as the cloud composites write no depth and it would show
  // through the clouds. And the status bar's draw calls are the whole
  // frame's, every pass summed, not the last pass's.
  it("draws the interface after the air below the cloud deck only, and counts the whole frame's draw calls", async () => {
    const view = await openGlobeEditor(deps(), {
      ...readGlobeSwitch(""),
      dust: 0,
    });
    open = view;
    const seams = fakes.seams;
    if (seams === null) throw new Error("no seams");
    const frameAt = (altitudeKm: number) => {
      fakes.view?.placeView({
        lat: MUNICH.lat,
        lng: MUNICH.lon,
        altitudeKm,
        headingDeg: 0,
        pitchDeg: -89,
      });
      fakes.draws = [];
      seams.update?.(1_000);
      seams.beforeScene?.();
      // The view core's own scene pass (the fake logs every draw of the
      // view's scene as "interface"; the air's fake draws nothing).
      const scene = fakes.view?.scene;
      if (scene) fakes.view?.renderer.render(scene, fakes.view.camera);
      seams.afterScene?.();
      return fakes.draws.filter((d) => d === "interface").length;
    };
    // Below the deck: the scene's pass and the interface pass, both counted.
    expect(frameAt(1)).toBe(2);
    expect(view.readout().drawCalls).toBe(2);
    // The scene's own render alone, beside the frame's total.
    expect(view.stats().globe?.drawCalls).toEqual({ frame: 2, scene: 1 });
    expect(frameAt(2.5)).toBe(2);
    // Above it: the scene's pass alone.
    expect(frameAt(5)).toBe(1);
    expect(view.readout().drawCalls).toBe(1);
  });

  // Why: the clouds and the air read the scene's depth as standard depth
  // (far at 1); reversed depth left them reading the near plane as the
  // farthest, and measured no better on the default depth buffer.
  it("draws with standard depth", async () => {
    await openAt(0);
    expect(fakes.viewOptions?.reversedDepth).not.toBe(true);
  });

  // Why: the streaks' pass holds a geometry and a material on the GPU; the
  // editor's dispose (its undo list) must free them, or every globe opened
  // and closed leaks them.
  it("frees the speed streaks' geometry and material with the view", async () => {
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    tourAt(0);
    const view = await openGlobeEditor(deps(), {
      ...readGlobeSwitch(""),
      dust: 1,
    });
    const seams = fakes.seams;
    if (seams === null) throw new Error("no seams");
    for (const altitudeKm of [20_000, 19_000]) {
      fakes.view?.placeView({
        lat: MUNICH.lat,
        lng: MUNICH.lon,
        altitudeKm,
        headingDeg: 0,
        pitchDeg: -89,
      });
      seams.beforeScene?.();
      now += 16;
    }
    const mesh = fakes.dustMesh;
    if (mesh === null) throw new Error("the streaks never drew");
    const freed: string[] = [];
    mesh.geometry.addEventListener("dispose", () => freed.push("geometry"));
    (mesh.material as THREE.Material).addEventListener("dispose", () =>
      freed.push("material"),
    );
    view.dispose();
    open = null;
    expect(freed.sort()).toEqual(["geometry", "material"]);
  });

  it("takes the relief mount down with the view", async () => {
    const view = await openAt(0);
    view.dispose();
    open = null;
    expect(fakes.reliefMount?.disposed).toBe(true);
  });

  // Why: the flight's clock started when the view was made, before its
  // first drawn frame (the box is laid out, the first frame compiles), so
  // a slow start ate the flight's opening and could land the camera on its
  // first frame. It starts at the second drawn frame: the first compiles,
  // here for 2 s, which are no part of the flight.
  it("starts the approach's clock at its second drawn frame", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    await openAt(0, { approach: { durationMs: 1_000 } });
    now = 5_000;
    frameAt(now);
    expect(fakes.view?.camera).toBeDefined();
    const flyingAt = (t: number) => {
      now = t;
      frameAt(t);
      return open?.stats().flying;
    };
    let t = 7_000;
    expect(flyingAt(t)).toBe(true);
    for (; t < 7_900; t += 1000 / 60) flyingAt(t);
    expect(flyingAt(7_900)).toBe(true);
    // It lands within its length of its second frame. Had its clock started
    // at mount or at the first frame it would have landed before 7,900.
    for (; t < 8_100 && open?.stats().flying === true; t += 1000 / 60) {
      flyingAt(t);
    }
    expect(open?.stats().flying).toBe(false);
  });

  // Why: an approach that waits for the relief at the tour or the stations'
  // first uploads keeps a creator on a slow line high above for a minute.
  // It lands on its set time whatever is missing (here all of it, or each
  // part on its own), and what comes later streams in around the landed
  // camera.
  it.each(["nothing", "ground", "settled", "stations", "all"] as const)(
    "lands on time with %s still loading",
    async (missing) => {
      const lacks = (part: string) => missing === part || missing === "all";
      let now = 0;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      fakes.admits = !lacks("stations");
      fakes.settled = !lacks("settled");
      fakes.groundM = lacks("ground") ? null : DRAWN_M;
      await openAt(0, { approach: { durationMs: 1_000 } });
      for (now = 0; now < 20_000; now += 1000 / 60) {
        frameAt(now);
        if (now > 0 && open?.stats().flying === false) break;
      }
      expect(now).toBeGreaterThan(900);
      // From its second frame, and seen on the frame after the landing.
      expect(now).toBeLessThanOrEqual(1_000 + 2 * (1000 / 60));
    },
  );

  // Why: low over the tour the flight cannot take a station on higher
  // ground, and flies on. The view counted the pick as taken and did
  // nothing, so the camera landed at the tour as if nothing was picked. It
  // places the view at the station instead, and the flight is over. On
  // level ground the flight takes the pick and flies on to it.
  it.each([
    [14_000, 10, false],
    [14_300, 2, false],
    [14_300, 0, true],
    [9_000, 10, true],
  ])(
    "goes to a station picked at %s ms on ground %s m higher (flown to: %s)",
    async (atMs, higherM, flown) => {
      let now = 0;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      const ended = vi.fn();
      const view = await openAt(DRAWN_M, { approach: { ended } });
      for (; now < atMs; now += 1000 / 60) frameAt(now);
      // 400 m north of the tour.
      const station = new THREE.Vector3(0, DRAWN_M + higherM, -400);
      fakes.itemPoint = station;
      expect(view.flyTo("item")).toBe(true);
      expect(view.stats().flying).toBe(flown);
      const awayM = () => {
        const at = view.pointOf("item");
        const camera = fakes.view?.camera;
        if (at === null || camera === undefined) throw new Error("no place");
        return camera.position.distanceTo(new THREE.Vector3(...at));
      };
      // Placed there at once when it is not flown to.
      expect(awayM() < 50).toBe(!flown);
      for (const end = now + 12_000; now < end; now += 1000 / 60) frameAt(now);
      // The landing's distance for a flight, the aimed view's for a cut.
      expect(awayM()).toBeLessThan(flown ? 210 : 50);
      expect(ended.mock.calls).toEqual([[flown ? "landed" : "taken"]]);
    },
  );

  describe("a relief that comes in after the landing", () => {
    const LAND_AGL_M = readGlobeSwitch("").landAglM;
    let now = 0;
    /** The view landed at a tour drawn at `DRAWN_M`, no ground loaded. */
    const landed = async (extra: Partial<Editor3dDeps> = {}) => {
      now = 0;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      fakes.groundM = null;
      const view = await openAt(DRAWN_M, {
        approach: { durationMs: 1_000 },
        ...extra,
      });
      for (; now < 1_500; now += 1000 / 60) frameAt(now);
      expect(view.stats().flying).toBe(false);
      return view;
    };
    const next = (frames = 1) => {
      for (let i = 0; i < frames; i++) {
        now += 1000 / 60;
        frameAt(now);
      }
    };
    const cameraNow = () => {
      const camera = fakes.view?.camera;
      if (camera === undefined) throw new Error("no camera");
      return camera;
    };
    const heightNow = () => heightOfWorld(cameraNow().position);

    // Why: where the tour file's height is far under the ground the camera
    // lands under the terrain, and the controls lifted it to eye height in
    // one frame when the relief came. A creator who has not touched the view
    // is placed at the landing's height over it, looking as before. Swept
    // over the ground's height above the tour's.
    it.each([40, 150, 400, 2_000])(
      "places the camera at the landing's height over ground %s m higher",
      async (higherM) => {
        await landed();
        const place = cameraPlace();
        const view = forwardOf(cameraNow());
        expect(heightNow()).toBeCloseTo(DRAWN_M + LAND_AGL_M, 0);
        next(30);
        fakes.groundM = DRAWN_M + higherM;
        next();
        expect(heightNow()).toBeCloseTo(DRAWN_M + higherM + LAND_AGL_M, 0);
        expect(cameraPlace().lat).toBeCloseTo(place.lat, 6);
        expect(cameraPlace().lon).toBeCloseTo(place.lon, 6);
        expect(forwardOf(cameraNow()).angleTo(view)).toBeLessThan(1e-3);
        // The relief has settled: what changes later leaves the camera alone.
        next();
        fakes.groundM = DRAWN_M + higherM + 60;
        next(3);
        expect(heightNow()).toBeCloseTo(DRAWN_M + higherM + LAND_AGL_M, 0);
      },
    );

    // Why: the relief's coarse heights come first and are hundreds of metres
    // off in mountains. Placed over the first one alone, the camera would be
    // under the finer ground again, or hang far over it. It follows until
    // the relief has settled, never under the height it landed at.
    it("follows the finer heights until the relief has settled", async () => {
      await landed();
      fakes.settled = false;
      for (const [higherM, overTourM] of [
        [300, 300],
        [650, 650],
        [200, 200],
        [-80, 0],
        [120, 120],
      ] as const) {
        fakes.groundM = DRAWN_M + higherM;
        next(2);
        expect(heightNow()).toBeCloseTo(DRAWN_M + overTourM + LAND_AGL_M, 0);
      }
      fakes.settled = true;
      next();
      fakes.groundM = DRAWN_M + 900;
      next(3);
      expect(heightNow()).toBeCloseTo(DRAWN_M + 120 + LAND_AGL_M, 0);
    });

    // Why: a camera the creator moved is theirs, however little it moved.
    it.each([
      ["zoomed", (v: Editor3dView) => v.zoom(1)],
      ["turned", (v: Editor3dView) => v.setHeading(20)],
      ["tilted", (v: Editor3dView) => v.setTilt(41)],
      ["stepped", () => fakes.inputScene?.stepCamera?.("ArrowLeft")],
    ] as const)("leaves a camera the creator %s", async (_how, act) => {
      const view = await landed();
      act(view);
      const heightM = heightNow();
      fakes.groundM = DRAWN_M + 400;
      next(3);
      expect(heightNow()).toBeCloseTo(heightM, 3);
    });

    // Why: ground at the tour's own height or under it leaves the camera
    // where it sees the tour; a small difference is no reason for a jump.
    it.each([-400, -100, 0, 20])(
      "leaves the camera over ground %s m from the tour's height",
      async (offM) => {
        await landed();
        const heightM = heightNow();
        fakes.groundM = DRAWN_M + offM;
        next(3);
        expect(heightNow()).toBeCloseTo(heightM, 3);
      },
    );

    // Why: placing the camera moves the world's frame, which must hold still
    // under a drag; the relief is answered once the drag is over.
    it("waits for the end of a gesture", async () => {
      await landed();
      const heightM = heightNow();
      fakes.gesture = "move";
      fakes.groundM = DRAWN_M + 400;
      next(3);
      expect(heightNow()).toBeCloseTo(heightM, 3);
      fakes.gesture = null;
      next();
      expect(heightNow()).toBeCloseTo(DRAWN_M + 400 + LAND_AGL_M, 0);
    });

    // Why: a flight the creator stopped did not land: the camera is theirs.
    it("leaves a camera taken on the way", async () => {
      vi.spyOn(performance, "now").mockImplementation(() => now);
      now = 0;
      fakes.groundM = null;
      await openAt(DRAWN_M, { approach: { durationMs: 1_000 } });
      for (; now < 900; now += 1000 / 60) frameAt(now);
      document
        .querySelector("canvas")
        ?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      next();
      const heightM = heightNow();
      fakes.groundM = heightM + 400;
      next(3);
      expect(heightNow()).toBeCloseTo(heightM, 3);
    });

    // Why: the flight lands over the ground of the place it flies to, so on
    // a slope that ground counts, not the one under the camera beside it;
    // for a station picked on the way it is the station's.
    it("measures from the ground of the place it landed at", async () => {
      now = 0;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      fakes.groundM = null;
      const view = await openAt(DRAWN_M, { approach: { durationMs: 1_000 } });
      for (; now < 500; now += 1000 / 60) frameAt(now);
      fakes.itemPoint = new THREE.Vector3(0, DRAWN_M, -1_000);
      view.flyTo("item");
      for (; now < 20_000; now += 1000 / 60) frameAt(now);
      expect(view.stats().flying).toBe(false);
      fakes.grade = 0.3;
      fakes.groundM = DRAWN_M;
      next();
      // 1 km north of the tour the ground is 300 m higher (to the metres a
      // degree of latitude differs by from the fake ground's).
      expect(Math.abs(heightNow() - (DRAWN_M + 300 + LAND_AGL_M))).toBeLessThan(
        2,
      );
    });
  });

  // Why: the page unfolds its rail when the approach's bar goes after a
  // landing (not after a takeover); the view tells it once, after the
  // bar's hold, never during the flight, and says how it ended.
  it("tells the page once when the approach's bar goes, and how it ended", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const ended = vi.fn();
    await openAt(0, { approach: { durationMs: 1_000, ended } });
    for (now = 0; now < 900; now += 1000 / 60) frameAt(now);
    expect(ended).not.toHaveBeenCalled();
    for (; now < 20_000 && open?.stats().flying !== false;) {
      now += 1000 / 60;
      frameAt(now);
    }
    for (const end = now + 1_000; now < end; now += 1000 / 60) frameAt(now);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith("landed");
  });

  // Why: the globe view's credits are one button whose overlay lists
  // every source and GIBS's acknowledgement in full (the sources' terms),
  // and closing the view empties the box for the next one.
  it("puts the credits behind one button, with GIBS's acknowledgement", async () => {
    const credits = document.createElement("div");
    const view = await openAt(0, { credits });
    const button = credits.querySelector("button");
    expect(button?.textContent).toBe("Credits");
    const panel = credits.querySelector<HTMLElement>(".view3d-credits-panel");
    expect(panel?.hidden).toBe(true);
    expect(panel?.textContent).toContain(GIBS_ACKNOWLEDGEMENT);
    view.dispose();
    open = null;
    expect(credits.childElementCount).toBe(0);
  });

  // Why: the approach's detail line read the map's coverage (which walks
  // its tiles) and the relief's load counts each few frames. The line is
  // gone (the box says only "Loading tour"), so the frames of an approach
  // read none of it; a leftover read would be cost for nothing.
  it("reads no load counts during the approach", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    await openAt(0, { approach: { durationMs: 1_000 } });
    fakes.coverageCalls = 0;
    for (now = 0; now < 2_100; now += 1000 / 60) frameAt(now);
    expect(fakes.coverageCalls).toBe(0);
  });

  // Why: a check that waits for the relief to carry the ground must be
  // able to tell a relief still loading (slowly, on a software-drawn
  // runner) from one that stalled, and see what the hand-over waits for:
  // the band's share and target, whether the relief's view is settled,
  // its load progress and its tiles queued, downloading and parsing (a
  // relief tile parses until its street map's texture is in); and its
  // cache against the device's budget, which a check at a phone's width
  // holds it to.
  it("reports what the relief's hand-over waits for", async () => {
    await openAt(0);
    fakes.settled = false;
    fakes.reliefShare = 0;
    const relief = (open?.stats().globe as { relief: unknown }).relief;
    expect(relief).toEqual({
      share: 0,
      target: 0,
      settled: false,
      loadProgress: 0.75,
      queued: 4,
      downloading: 2,
      parsing: 1,
      loaded: 40,
      failed: 0,
      cacheBytes: 5_000_000,
      cacheMaxBytes: 64_000_000,
    });
  });

  // Why: the link's osmGain is the A/B switch of the street map's
  // darkening; the view must hand it to the relief's map as it is.
  it("hands the link's street-map gain to the relief's map", async () => {
    tourAt(0);
    open = await openGlobeEditor(deps(), {
      ...readGlobeSwitch(""),
      osmGain: 0.45,
      osmGainMode: "compress",
    });
    expect(fakes.terrainInput?.osmGain).toBe(0.45);
    expect(fakes.terrainInput?.osmGainMode).toBe("compress");
  });

  // Why: the shell shows the street map's loading state; the view hands
  // the overlay's typed reading through its stats unchanged, so the shell
  // reads one field instead of the diagnostics' counters.
  it("hands the street map's load through its stats", async () => {
    await openAt(0);
    expect(open?.stats().mapLoad).toEqual({
      waiting: 3,
      failed: 1,
      givenUp: 0,
      ceilingWaitS: 12.5,
    });
  });

  // Why: the page learns the recorded walk only once its captures are
  // replayed, often after the stations popped in, and learns it again
  // when they are replayed anew. The view read it once: a walk that came
  // late appeared whole in one frame, and a changed walk was never drawn.
  // It is re-read when the page's array changes (by identity, so an
  // unchanged walk is not rebuilt each frame) and a late one draws itself
  // from when it came.
  it("re-reads the walk when it changes and draws a late walk as it arrives", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    let walkNow: { lat: number; lon: number; alt: number }[] | null = null;
    const capturesOf = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        lat: MUNICH.lat + i * 1e-4,
        lon: MUNICH.lon,
        alt: N,
      }));
    await openAt(0, {
      approach: { durationMs: 1_000 },
      walk: () => walkNow,
    });
    // Until it lands, then a beat for the bar.
    for (now = 0; now < 20_000 && open?.stats().flying !== false;) {
      now += 1000 / 60;
      frameAt(now);
    }
    for (const end = now + 1_000; now < end; now += 1000 / 60) frameAt(now);
    const marks = () =>
      open?.stats().globe?.marks as
        { walkPoints: number; walkDrawn: number } | undefined;
    expect(open?.stats().flying).toBe(false);
    expect(marks()?.walkPoints).toBe(0);
    walkNow = capturesOf(3);
    frameAt(now);
    expect(marks()?.walkPoints).toBe(3);
    expect(marks()?.walkDrawn).toBeLessThan(3);
    const cameAt = now;
    for (; now < cameAt + 3_000; now += 1000 / 60) frameAt(now);
    expect(marks()?.walkDrawn).toBe(3);
    // The same array again: nothing is rebuilt, the walk stays whole.
    frameAt(now + 16);
    expect(marks()?.walkDrawn).toBe(3);
    walkNow = capturesOf(4);
    frameAt(now + 32);
    expect(marks()?.walkPoints).toBe(4);
  });

  // Why: `project()` mirrors a point behind the camera through it, so a
  // code behind the camera measured as large as one in front (or huge,
  // with a corner just behind). A code not wholly between the near and the
  // far plane cannot be measured and reads 0, also one wholly between the
  // camera and the near plane (whose depth is below the depth range, not
  // above it: an upper-bound check alone measured it).
  it("measures a code's drawn side in front of the camera, and 0 behind it or nearer than the near plane", async () => {
    const view = await openAt(0);
    const camera = fakes.view?.camera;
    const canvas = document.querySelector("canvas");
    if (camera === undefined || canvas === null) throw new Error("no view");
    Object.defineProperty(canvas, "clientWidth", { value: 800 });
    Object.defineProperty(canvas, "clientHeight", { value: 600 });
    camera.aspect = 800 / 600;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const square = (z: number, sideM = 1) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) =>
        camera.localToWorld(
          new THREE.Vector3((x! * sideM) / 2, (y! * sideM) / 2, z),
        ),
      );
    // In front at 10 m, behind at 10 m, straddling the camera, and in
    // front but nearer than the near plane.
    fakes.codeCorners = [
      square(-10),
      square(10),
      [...square(-10).slice(0, 2), ...square(0.5).slice(2)],
      square(-camera.near / 2, camera.near / 4),
    ];
    const [front, behind, across, tooNear] = view.stats().codePx;
    const focal = 300 / Math.tan((camera.fov * Math.PI) / 360);
    expect(front).toBeCloseTo(focal / 10, 3);
    expect(behind).toBe(0);
    expect(across).toBe(0);
    expect(tooNear).toBe(0);
  });

  // Why: a frame drawn while the view is being freed draws with freed
  // parts; and the loss dispose forces must not reach the page as a lost
  // context. The air (its sky and haze passes) is freed too, before the
  // view it was mounted on: no test held that, so a lost dispose would
  // have leaked it on every close.
  it("stops the loop first, frees the air before the view, and drops the lost-context listener before forcing the loss", async () => {
    const view = await openAt(0);
    const canvas = document.querySelector("canvas");
    if (canvas === null) throw new Error("no canvas");
    const remove = vi.spyOn(canvas, "removeEventListener");
    remove.mockImplementation((type) => {
      if (type === "webglcontextlost") fakes.log.push("listener-off");
    });
    fakes.log.length = 0;
    view.dispose();
    open = null;
    expect(fakes.log[0]).toBe("loop-off");
    expect(fakes.log.filter((e) => e === "air-dispose")).toHaveLength(1);
    expect(fakes.log.indexOf("air-dispose")).toBeLessThan(
      fakes.log.indexOf("view-dispose"),
    );
    expect(fakes.log.indexOf("listener-off")).toBeGreaterThanOrEqual(0);
    expect(fakes.log.indexOf("listener-off")).toBeLessThan(
      fakes.log.indexOf("force-context-loss"),
    );
  });
});

describe("the globe's debug layer, read from the store", () => {
  // Why: the globe draws the debug layer from the store's slice, not from
  // the layer's callbacks: a new drawing (a new captures array) must be
  // drawn again, the line only for debug data added beside the tour (the
  // tour's own walk is drawn by the arrival's marks), and thumbnails the
  // page decoded before the 3D view opened must still reach its atlas.
  const A = { image: "images/a.jpg", lat: MUNICH.lat, lon: MUNICH.lon, alt: N };
  const B = {
    image: "images/b.jpg",
    lat: MUNICH.lat + 0.0001,
    lon: MUNICH.lon,
    alt: N,
  };
  const frameAt = (now: number) => {
    fakes.seams?.driveCamera?.();
    fakes.seams?.update?.(now);
  };
  const debugStats = () =>
    (open?.stats().globe as { debug: Record<string, unknown> }).debug;
  function storeWith(slice: { current: DebugLayerState }) {
    return {
      getState: () => ({
        tourDocument: {},
        editorView: { selected: null, modelFocus: null, modelPick: null },
        debugLayer: slice.current,
      }),
      subscribe: () => () => undefined,
      dispatch: () => undefined,
    } as unknown as Editor3dDeps["store"];
  }

  it("draws a new drawing again, with a line only for added debug data", async () => {
    const slice = {
      current: {
        shown: true,
        source: "walk",
        captures: [A, B],
        status: "",
      } as DebugLayerState,
    };
    await openAt(0, { store: storeWith(slice) });
    frameAt(1000);
    expect(debugStats()).toMatchObject({
      captures: 2,
      linePoints: 0,
      shown: true,
    });
    slice.current = { ...slice.current, source: "added", captures: [A, B] };
    frameAt(1016);
    expect(debugStats()).toMatchObject({ captures: 2, linePoints: 2 });
    slice.current = { ...slice.current, shown: false };
    frameAt(1032);
    expect(debugStats()).toMatchObject({ shown: false, linePoints: 2 });
    slice.current = { ...slice.current, source: null, captures: null };
    frameAt(1048);
    expect(debugStats()).toMatchObject({ captures: 0, objects: 0 });
  });

  // Why: a new tour has nothing to frame, so the view opens on the whole
  // Earth; a scan shown beside it is then the only place to look at, and
  // the view flies there - once per scan, or a person could never look
  // away - while a tour with stations keeps its own framing.
  const FAR = { image: "images/far.jpg", lat: -33.87, lon: 151.21, alt: 0 };
  const sliceOf = (captures: DebugLayerState["captures"]) => ({
    current: {
      shown: true,
      source: "added",
      captures,
      status: "",
    } as DebugLayerState,
  });

  it("flies to a shown scan when the tour has nothing positioned, once per scan", async () => {
    fakes.manifest = { stations: [] };
    const slice = sliceOf([FAR]);
    open = await openGlobeEditor(
      { ...deps(), store: storeWith(slice) },
      { ...readGlobeSwitch(""), hidePx: 4, crowdPx: 16 },
    );
    const before = cameraPlace();
    expect(
      Math.abs(before.lat - FAR.lat) + Math.abs(before.lon - FAR.lon),
    ).toBeGreaterThan(1);
    frameAt(1000);
    const there = cameraPlace();
    expect(there.lat).toBeCloseTo(FAR.lat, 1);
    expect(there.lon).toBeCloseTo(FAR.lon, 1);
    // The person looks elsewhere: the same scan does not pull the view back.
    placeCamera(500, -30, null);
    frameAt(1016);
    expect(cameraPlace().lat).toBeCloseTo(MUNICH.lat, 1);
    // The whole-tour frame (the page's F) goes to the scan too.
    open.frame(null);
    expect(cameraPlace().lat).toBeCloseTo(FAR.lat, 1);
  });

  it("keeps a tour with stations on its own framing when a scan is shown", async () => {
    await openAt(0, { store: storeWith(sliceOf([FAR])) });
    frameAt(1000);
    expect(cameraPlace().lat).toBeCloseTo(MUNICH.lat, 0);
    open?.frame(null);
    expect(cameraPlace().lat).toBeCloseTo(MUNICH.lat, 0);
  });

  // Why: whether the tour has anything to frame is a walk over its
  // stations and codes; a scan shown beside a tour with stations is
  // checked once per capture set, not again on every frame.
  it("checks a tour with stations once per shown scan, not each frame", async () => {
    const levelReads = async (slice: DebugLayerState) => {
      let reads = 0;
      await openAt(0, {
        store: storeWith({ current: slice }),
        levels: () => {
          reads++;
          return new Map();
        },
      });
      frameAt(1000);
      const before = reads;
      for (let i = 1; i <= 10; i++) frameAt(1000 + 16 * i);
      open?.dispose();
      open = null;
      return reads - before;
    };
    const shown = sliceOf([FAR]).current;
    const shownReads = await levelReads(shown);
    const hiddenReads = await levelReads({ ...shown, shown: false });
    expect(shownReads).toBe(hiddenReads);
  });

  it("copies in thumbnails the page decoded before the view opened", async () => {
    const thumbs = createDebugThumbs();
    const img = document.createElement("img");
    Object.defineProperty(img, "naturalWidth", { value: 64 });
    Object.defineProperty(img, "naturalHeight", { value: 48 });
    thumbs.set(A.image, img);
    const slice = {
      current: {
        shown: true,
        source: "walk",
        captures: [A, B],
        status: "",
      } as DebugLayerState,
    };
    await openAt(0, { store: storeWith(slice), debugThumbs: thumbs });
    frameAt(1000);
    expect(debugStats()).toMatchObject({ captures: 2, thumbs: 1 });
    // One that comes later is copied in at the next frame.
    const late = document.createElement("img");
    Object.defineProperty(late, "naturalWidth", { value: 48 });
    Object.defineProperty(late, "naturalHeight", { value: 64 });
    thumbs.set(B.image, late);
    frameAt(1016);
    expect(debugStats()).toMatchObject({ thumbs: 2 });
  });

  // Why: a copy can fail (a picture with no size yet). The table's version
  // does not change when that picture later becomes usable, so a pass that
  // marked the version seen before its copies succeeded would never try
  // again, and that capture would stay without its thumbnail.
  it("tries a failed thumbnail copy again on a later frame", async () => {
    const thumbs = createDebugThumbs();
    const img = document.createElement("img");
    let width = 0;
    Object.defineProperty(img, "naturalWidth", { get: () => width });
    Object.defineProperty(img, "naturalHeight", { value: 48 });
    thumbs.set(A.image, img);
    const slice = {
      current: {
        shown: true,
        source: "walk",
        captures: [A, B],
        status: "",
      } as DebugLayerState,
    };
    await openAt(0, { store: storeWith(slice), debugThumbs: thumbs });
    frameAt(1000);
    expect(debugStats()).toMatchObject({ captures: 2, thumbs: 0 });
    width = 64;
    frameAt(1016);
    expect(debugStats()).toMatchObject({ thumbs: 1 });
  });

  // Why: the retry above has no end for a picture that never gains a size,
  // and every retry walks every capture again: a frame-long cost forever.
  // A picture is tried a few frames, then given up; one set anew for the
  // same capture is a new picture and is tried again.
  it("gives up a thumbnail that never gains a size after a few frames", async () => {
    const thumbs = createDebugThumbs();
    let reads = 0;
    const never = () => {
      const img = document.createElement("img");
      Object.defineProperty(img, "naturalWidth", {
        get: () => {
          reads++;
          return 0;
        },
      });
      Object.defineProperty(img, "naturalHeight", { value: 48 });
      return img;
    };
    thumbs.set(A.image, never());
    const slice = {
      current: {
        shown: true,
        source: "walk",
        captures: [A, B],
        status: "",
      } as DebugLayerState,
    };
    await openAt(0, { store: storeWith(slice), debugThumbs: thumbs });
    for (let i = 0; i < 200; i++) frameAt(1000 + 16 * i);
    const givenUp = reads;
    expect(givenUp).toBeGreaterThan(1);
    expect(givenUp).toBeLessThanOrEqual(10);
    for (let i = 200; i < 300; i++) frameAt(1000 + 16 * i);
    expect(reads, "no more reads once given up").toBe(givenUp);
    thumbs.set(A.image, never());
    frameAt(1000 + 16 * 300);
    expect(reads, "a new picture is tried").toBeGreaterThan(givenUp);
  });
});

describe("openGlobeEditor's camera verbs and its stats (characterization)", () => {
  /** What one verb did: whether it released the controls (the user's
   *  drag ends), told them to follow the intro (`followIntro`), and kept
   *  the viewpoint's lens a "Look from" lent the camera. */
  interface VerbEffect {
    released: boolean;
    followed: boolean;
    lensKept: boolean;
  }

  type Verb = (view: Editor3dView) => void;
  const verbs: [string, Verb, VerbEffect][] = [
    [
      "setTilt",
      (v) => {
        v.setTilt(30);
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "setHeading",
      (v) => {
        v.setHeading(90);
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "northUp",
      (v) => {
        v.northUp();
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "setTop",
      (v) => {
        v.setTop(true);
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "flyTo",
      (v) => {
        expect(v.flyTo("pin-1")).toBe(true);
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "frame",
      (v) => {
        v.frame("pin-1");
      },
      { released: true, followed: true, lensKept: false },
    ],
    [
      "stepCamera (an arrow key)",
      () => {
        fakes.inputScene?.stepCamera?.("ArrowUp");
      },
      { released: true, followed: true, lensKept: false },
    ],
    // The three zooms move the camera in place and never tell the
    // controls to follow the intro; the two buttons' zooms do not even
    // release them. Whether that is meant is an open question; these
    // rows pin it until it is answered.
    [
      "zoomTowards (a double click)",
      () => {
        fakes.inputScene?.zoomTowards?.({ x: 0.5, y: 0.5 });
      },
      { released: true, followed: false, lensKept: false },
    ],
    [
      "setDistance",
      (v) => {
        v.setDistance(1000);
      },
      { released: false, followed: false, lensKept: false },
    ],
    [
      "zoom",
      (v) => {
        v.zoom(1);
      },
      { released: false, followed: false, lensKept: false },
    ],
    [
      "lookFrom",
      (v) => {
        expect(v.lookFrom("pin-1")).toBe(true);
      },
      { released: true, followed: true, lensKept: true },
    ],
  ];

  // Why this test matters: the camera-move sequence (end an approach,
  // give the lens back, release the controls, place the view, restart
  // the speed streaks, follow the intro) is written out by hand in each
  // verb of the 3D view, each with its own subset; a later change makes
  // it one helper. This pins each verb's subset as it is today, so the
  // helper can be checked against it, verb by verb.
  it.each(verbs)("%s", async (_name, run, effect) => {
    fakes.itemPoint = new THREE.Vector3(0, DRAWN_M, 0);
    fakes.viewpoint = {
      at: new THREE.Vector3(0, DRAWN_M + 2, 30),
      ahead: new THREE.Vector3(0, DRAWN_M + 2, 0),
      hfovDeg: 20,
    };
    const view = await openAt(DRAWN_M);
    const controls = fakes.controls;
    if (controls === null) throw new Error("no controls");
    const ownFovDeg = view.stats().fovDeg;
    // A "Look from" first lends the camera the viewpoint's lens; the
    // camera is then put back where every verb starts from (the fake
    // view's own placing, which leaves the lens lent): 400 m over the
    // ground, looking 30 degrees down at it.
    expect(view.lookFrom("pin-1")).toBe(true);
    const lentFovDeg = view.stats().fovDeg;
    expect(lentFovDeg).not.toBeCloseTo(ownFovDeg, 3);
    placeCamera(400, -30, DRAWN_M, 700);
    controls.release.mockClear();
    controls.followIntro.mockClear();
    run(view);
    expect({
      released: controls.release.mock.calls.length > 0,
      followed: controls.followIntro.mock.calls.length > 0,
      lensKept: Math.abs(view.stats().fovDeg - lentFovDeg) < 1e-6,
    }).toEqual(effect);
  });

  // Why this test matters: `stats()` is what the page's checks and the
  // end-to-end tests read of the 3D view, and it is assembled from every
  // part of it in one place; a later change moves those parts into their
  // own modules, each giving its own share. This pins the keys it hands
  // out today (the stations layer's own, faked empty here, aside), so a
  // move that drops or renames one is seen here rather than in a browser.
  it("hands out these stats keys", async () => {
    const view = await openAt(0);
    const stats = view.stats();
    expect(Object.keys(stats).sort()).toEqual(
      [
        "camera",
        "city",
        "codePx",
        "distanceM",
        "far",
        "flying",
        "fovDeg",
        "frames",
        "globe",
        "ground",
        "look",
        "mapLoad",
        "near",
        "osm",
        "standing",
        "target",
        "tiltDeg",
        "top",
      ].sort(),
    );
    expect(Object.keys(stats.globe as object).sort()).toEqual(
      [
        "air",
        "altitudeM",
        "approach",
        "carrier",
        "centreM",
        "clock",
        "clouds",
        "debug",
        "drawCalls",
        "dust",
        "fitM",
        "frameChanges",
        "frameTarget",
        "frameTimesMs",
        "grade",
        "groundUnderCameraM",
        "hiddenCodes",
        "hiddenStations",
        "marks",
        "pose",
        "recentres",
        "relief",
        "scanCentre",
        "startCentreM",
        "surface",
        "uploads",
      ].sort(),
    );
  });

  // Why this test matters: the read-out of the view's corner (tilt,
  // heading, frame times, the map's load) is the other reading of the
  // view's parts, next to `stats()`; it moves with them.
  it("hands out these read-out keys", async () => {
    const view = await openAt(0);
    expect(Object.keys(view.readout()).sort()).toEqual(
      [
        "drawCalls",
        "frameCount",
        "frameMs",
        "headingDeg",
        "mapLoad",
        "recentFrameMs",
        "slowFrames",
        "tiltDeg",
        "top",
        "triangles",
        "worstFrameMs",
      ].sort(),
    );
  });
});
