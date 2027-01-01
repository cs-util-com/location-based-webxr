/**
 * The city in the globe's own scene: loaded and built in a worker from the
 * Osm library alone (the lab's `globe-city-worker.js`), drawn through the
 * library's `osm-h3/three`, and placed on the globe's Earth-centred group by
 * `ecefFromCityAt` (the frame at the target), so a frame recentre moves nothing. The
 * caller hands in the worker and the library's three.js entry, so this
 * package needs neither the lab's served routes nor the Osm library.
 *
 * ONE LOAD IS THE WARM-UP AND THE BUILD: `load(target)` starts the library's
 * `loadCityData` in the worker and returns a handle with the arrival
 * prefetch's shape (`progress`, `stats`, `finished`, `abort`, `done`), so the
 * pin paces its flight on the city's own data; the city is drawn after the
 * first ring and replaced as the rest arrives.
 *
 * It appears by a DITHERED fade (`alphaHash`): a transparent fade would
 * reorder the city against the relief and the clouds; dithering keeps it
 * opaque, in the depth pass, with a share of its pixels drawn.
 *
 * @see globe-city.ts.md
 */
import * as THREE from "three";
import type { Ellipsoid } from "3d-tiles-renderer";

import type { CityWater } from "./city/open-water-view.js";
import type { CityWaterLayer } from "./city/relief-water.js";
import { CITY_HEIGHTS_ZOOM, cityHeights } from "./globe-city-heights.js";
import { ecefFromCityAt } from "./globe-frame.js";
import type { LatLng } from "./globe-target.js";

/**
 * How long a city fades in once it arrives (ms). The build usually lands
 * after the dive, below the altitude fade's band, so without this the whole
 * city switched on in one frame.
 */
export const CITY_ARRIVAL_FADE_MS = 1500;

/**
 * The light on the buildings, as a gain on their material's colour (the
 * library's white `MeshStandardMaterial` with vertex colours): the globe's
 * counterpart of OsmDemo's `BUILDING_SKY_LIGHT`. The globe lights with a sun
 * and (in the editor) a hemisphere light but no environment, so a colour
 * gain is the one lever that scales every light on the buildings and on
 * nothing else; the grade's exposure would also lift the relief, the sea and
 * the sky.
 *
 * WHY ABOVE 1: the building chunks carry LINEAR colours
 * (`linearChunkColours`), which darkened the globe's buildings by about 40 %
 * (changed-pixel luma p50 109 against 181 before); the conversion is correct
 * and stays, and each consumer's light is raised so the city looks as before.
 *
 * WHY 3 (a sweep over building pixels in the TourViewer editor's globe;
 * before the conversion p50 180.9 / mean 177.6): 1.4 gives p50 120 / mean
 * 136, 1.9 143 / 157, 2.5 162 / 169, 3 175 / 179, 3.5 185 / 187. 3 is the
 * closest on the mean and 6 below on the median; 3.5 would win on the median
 * alone (4 above) but overshoots the mean by 10. The shape cannot match
 * exactly (a gain on linear colour is not the sRGB curve: p10 138 against
 * 86), and the seeded palette alone accounts for 181 -> 153 (no linear
 * conversion), which about 2.2 would restore instead.
 */
export const GLOBE_BUILDING_LIGHT = 3;

/** One job family's counts, as the worker reports them. */
interface CityJobCounts {
  total: number;
  warm: number;
  fetched: number;
  failed: number;
}

/** The load's counts: the Overpass tiles and the height tiles. */
interface CityLoadCounts {
  overpass: CityJobCounts;
  dem: CityJobCounts;
}

/** The part of the library's `osm-h3/three` the city uses. */
export interface GlobeCityThree {
  cityObjects(city: {
    buildings: unknown;
    trees: unknown;
    roads: unknown;
  }): THREE.Object3D[];
  disposeCityObjects(objects: Iterable<THREE.Object3D>): void;
}

/** The part of a module `Worker` the city uses. */
type GlobeCityWorker = Pick<
  Worker,
  "addEventListener" | "postMessage" | "terminate"
>;

export interface GlobeCityOptions {
  /** The globe's Earth-centred group (its world matrix is the frame). */
  parent: THREE.Object3D;
  ellipsoid: Ellipsoid;
  /**
   * Makes the city's worker, on the first load and again after one
   * failed. The lab's: `new Worker("/w/labs/globe/globe-city-worker.js",
   * { type: "module" })` (a literal, so the lookdev builder finds it).
   */
  createWorker: () => GlobeCityWorker;
  /**
   * Loads the library's three.js entry, asked for with the first city
   * drawn (the lab's: `() => import("osm-h3/three")`, so its boot
   * graph stays free of the Osm library). Asked once; its promise is kept.
   */
  loadCityThree: () => Promise<GlobeCityThree>;
  /** Whether the roads are drawn (default true). */
  roads?: boolean;
  /** How far the roads are lifted along the city's up (m, default 2). */
  roadLiftM?: number;
  /** A polygon offset pulling the roads forward in depth (0, default: none). */
  roadOffset?: number;
  /**
   * The relief's height source (a `{z}/{x}/{y}` template), so the city
   * stands on the heights the ground is drawn from; the worker reads AWS
   * Terrarium without it. RangeError for one it cannot read.
   */
  heightsUrl?: string;
  /**
   * The deepest zoom the relief draws from `heightsUrl` where the source
   * has it (Mapterhorn: 14); the worker reads the city's heights there
   * when every tile of its window answers, else at the load's zoom, so the
   * city stands on the ground drawn under it. RangeError for one that is
   * not an integer 1-15; without it the load's zoom is read.
   */
  deepHeightsZoom?: number;
  /** The clock of the arrival fade (ms; default `performance.now`). */
  now?: () => number;
  /**
   * The buildings' light, a gain on their colour (default
   * `GLOBE_BUILDING_LIGHT`). RangeError for one that is not a positive
   * finite number.
   */
  buildingLight?: number;
  /**
   * Makes the drawing of the city's exact water under its root
   * (`createReliefWater`); the worker builds water only with it. Absent: none.
   */
  createWater?: (root: THREE.Group) => CityWaterLayer;
}

/** The current load as `state()` reports it. */
interface GlobeCityLoadState {
  outcome: string | null;
  ended: boolean;
  stages: string[];
  counts: CityLoadCounts;
  progress: number;
}

/** The city's water as `state()` reports it. */
type GlobeCityWaterState =
  | {
      readonly triangles: number;
      readonly jets: number;
      readonly buildMs: number;
    }
  | { readonly failed: string };

/** `state()`: the city's phase and place, the last delivery, the fade. */
export interface GlobeCityState {
  phase: "idle" | "loading" | "ready" | "failed";
  target?: LatLng;
  stage?: string | undefined;
  counts?: unknown;
  groundM?: unknown;
  objects?: number;
  mainMs?: number;
  message?: string;
  /** The last water: its triangles, jets and build time, or why it failed. */
  water?: GlobeCityWaterState;
  fade: number;
  shown: number;
  load: GlobeCityLoadState | null;
}

/** What `finished` resolves with. */
interface GlobeCityLoadReport {
  outcome: string;
  counts: CityLoadCounts;
  [key: string]: unknown;
}

/** The prefetch-shaped handle a flight paces on. */
export interface GlobeCityLoadHandle {
  progress(): number;
  readonly done: boolean;
  finished: Promise<GlobeCityLoadReport>;
  stats(): { counts: CityLoadCounts; inFlight: number; bytesStored: number };
  abort(): void;
}

export interface GlobeCity {
  /** The city's root (on the Earth-centred group). */
  readonly root: THREE.Group;
  /**
   * Loads and builds the city at `target`, its heights at the relief's
   * `zoom`, and returns a prefetch-shaped handle. The same place while its
   * load runs or has ended without an abort or a failure returns that
   * load's handle (no second load), unless `fresh` (a new flight: a new
   * load, which reads what is stored as warm); another place supersedes.
   * RangeError for a target that is not finite or a zoom that is not an
   * integer 1-15.
   */
  load(
    target: LatLng,
    options: { zoom: number; fresh?: boolean },
  ): GlobeCityLoadHandle;
  /**
   * Stops the current load wherever it is: its first pass, its outer rings
   * or its retries. The worker is told, nothing it still sends is built,
   * and the place is loaded again when it is next asked for. A city
   * already drawn stays; a load still running leaves the phase "idle".
   * Does nothing before a load or after one ended.
   */
  abort(): void;
  /** 0 hides the city, 1 draws it whole; between, a dithered share. */
  setFade(value: number): void;
  /** Once per frame, before the ground is drawn: the water follows the camera. */
  follow(camera: THREE.Camera): void;
  state(): GlobeCityState;
  dispose(): void;
}

/** A load's own state, behind its handle. */
interface CityLoad {
  id: number;
  key: string;
  counts: CityLoadCounts;
  progress: number;
  fullProgress?: number | undefined;
  frozen: number;
  outcome: string | null;
  ended: boolean;
  /** Stopped by an abort: nothing more of it is built or reused. */
  cut: boolean;
  stages: string[];
  resolve: (report: GlobeCityLoadReport) => void;
  finished: Promise<GlobeCityLoadReport>;
}

/** A worker reply, as far as the city reads it (data from a worker). */
interface CityReply {
  id?: number;
  kind?: string;
  ok?: boolean;
  message?: string;
  counts?: unknown;
  progress?: number;
  landing?: number;
  outcome?: string;
  stage?: string;
  buildings?: unknown;
  trees?: unknown;
  roads?: unknown;
  groundM?: unknown;
  water?: CityWater;
  buildMs?: number;
}

const NO_JOBS: CityJobCounts = { total: 0, warm: 0, fetched: 0, failed: 0 };
/** A target's key: one city load per key (`globe-city-step.ts` too). */
export const keyOf = (target: LatLng): string => `${target.lat},${target.lng}`;

/** A material's dither and opacity for the shown share. */
function fadeMaterial(m: THREE.Material, shown: number): void {
  const dither = shown < 1;
  if (m.alphaHash !== dither) {
    m.alphaHash = dither;
    m.needsUpdate = true;
  }
  m.opacity = shown;
}

/**
 * An object's materials, one or many: every city object is a mesh (the
 * library's `cityObjects`).
 */
function materialsOf(object: THREE.Object3D): THREE.Material[] {
  const { material } = object as THREE.Mesh;
  return Array.isArray(material) ? material : [material];
}

/**
 * The roads lie on the library's heights, not on the relief's drawn mesh:
 * lifted along the city's up (scene y), and pulled forward. A road is one
 * mesh with one material.
 */
function placeRoad(o: THREE.Object3D, liftM: number, offset: number): void {
  if (o.userData.cityLayer !== "roads") return;
  o.position.y = liftM;
  if (offset > 0) {
    const material = (o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>)
      .material;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -offset;
    material.polygonOffsetUnits = -offset;
  }
}

/**
 * A building mesh (the library names its layer `cityLayer = "buildings"`)
 * lit by `light`: its colour, white in the library, set to the gain. The roads
 * and the shared tree material are left alone.
 */
function lightBuilding(o: THREE.Object3D, light: number): void {
  if (o.userData.cityLayer !== "buildings") return;
  for (const m of materialsOf(o)) {
    const { color } = m as THREE.MeshStandardMaterial;
    if (color instanceof THREE.Color) color.setScalar(light);
  }
}

/** A heights zoom checked: an integer 1-15 (RangeError naming `what`). */
function checkZoom(zoom: number, what: string): void {
  const { min, max } = CITY_HEIGHTS_ZOOM;
  if (!(Number.isInteger(zoom) && zoom >= min && zoom <= max)) {
    throw new RangeError(`${what} (${min}-${max}), got ${zoom}`);
  }
}

/** The target and zoom checked (RangeError). */
function checkLoad(target: LatLng, zoom: number): void {
  if (!(Number.isFinite(target?.lat) && Number.isFinite(target?.lng))) {
    throw new RangeError(
      `a city needs a finite target, got ${target?.lat},${target?.lng}`,
    );
  }
  checkZoom(zoom, "a city needs the relief's zoom");
}

/** A new load's state, its `finished` promise and its resolver. */
function newLoad(id: number, target: LatLng): CityLoad {
  let resolve: (report: GlobeCityLoadReport) => void = () => undefined;
  const finished = new Promise<GlobeCityLoadReport>((r) => {
    resolve = r;
  });
  return {
    id,
    key: keyOf(target),
    counts: { overpass: NO_JOBS, dem: NO_JOBS },
    progress: 0,
    frozen: 0,
    outcome: null,
    ended: false,
    cut: false,
    stages: [],
    resolve,
    finished,
  };
}

/** Settles a load once (later calls do nothing). */
function settle(
  load: CityLoad,
  outcome: string,
  report: Record<string, unknown> = {},
): void {
  if (load.outcome !== null) return;
  load.frozen = load.progress;
  load.outcome = outcome;
  load.resolve({ outcome, counts: load.counts, ...report });
}

/** RangeError for an option `createGlobeCity` cannot build a city from. */
function checkCityOptions(
  buildingLight: number,
  heightsUrl: string | undefined,
  deepHeightsZoom: number | undefined,
): void {
  if (!(Number.isFinite(buildingLight) && buildingLight > 0)) {
    throw new RangeError(
      `a city needs a positive finite building light, got ${buildingLight}`,
    );
  }
  if (heightsUrl !== undefined) cityHeights(1, heightsUrl);
  if (deepHeightsZoom !== undefined) {
    checkZoom(deepHeightsZoom, "a city needs a deep heights zoom");
  }
}

/**
 * The city on `parent` (`GlobeCityOptions`). RangeError for a
 * `heightsUrl` that is not a `{z}/{x}/{y}` template.
 */
export function createGlobeCity({
  parent,
  ellipsoid,
  createWorker,
  loadCityThree,
  roads = true,
  roadLiftM = 2,
  roadOffset = 0,
  heightsUrl,
  deepHeightsZoom,
  now = () => performance.now(),
  buildingLight = GLOBE_BUILDING_LIGHT,
  createWater,
}: GlobeCityOptions): GlobeCity {
  checkCityOptions(buildingLight, heightsUrl, deepHeightsZoom);
  const root = new THREE.Group();
  root.name = "globe-city";
  root.matrixAutoUpdate = false;
  parent.add(root);
  const water = createWater?.(root);
  let cityThree: Promise<GlobeCityThree> | null = null;
  const three = () => (cityThree ??= loadCityThree());
  let worker: GlobeCityWorker | null = null;
  let requestId = 0;
  let objects: THREE.Object3D[] = [];
  /** Nothing that still waits for the three.js entry draws after `dispose`. */
  let disposed = false;
  /** Whether the water shown has anything to draw. */
  let hasWater = false;
  let fade = 1;
  let arrivedAt = -Infinity;
  let shown = 0;
  let state: Omit<GlobeCityState, "fade" | "shown" | "load"> = {
    phase: "idle",
  };
  /** The current load's state (null before the first load). */
  let current: CityLoad | null = null;
  /** The place whose city is drawn (its arrival fade ran), as "lat,lng". */
  let drawnKey: string | null = null;
  /** The last delivery's drawing: its water waits for it. */
  let drawing: Promise<void> = Promise.resolve();

  /**
   * The building materials' dither, one call for every object: the
   * requested fade (the altitude's) times the arrival's.
   */
  const applyFade = () => {
    const arrival = Math.min(
      1,
      Math.max(0, (now() - arrivedAt) / CITY_ARRIVAL_FADE_MS),
    );
    shown = fade * arrival;
    for (const object of objects) {
      // Tree materials are shared with every later city: their fade is the
      // same number, so writing it there too is harmless and keeps them
      // fading with the buildings.
      for (const m of materialsOf(object)) fadeMaterial(m, shown);
    }
    // Open water may have nothing beside it: no building, road or tree.
    root.visible = shown > 0 && (objects.length > 0 || hasWater);
    water?.setShare(root.visible ? shown : 0);
  };

  /** The layer's water, undefined for none; `applyFade` shows or hides it. */
  const showWater = (built: CityWater | undefined) => {
    hasWater =
      built !== undefined &&
      (built.surface.indices.length > 0 || built.jets.length > 0);
    water?.show(built);
  };

  const clear = (lib: GlobeCityThree) => {
    for (const o of objects) root.remove(o);
    lib.disposeCityObjects(objects);
    objects = [];
  };

  /**
   * A failed load leaves no city drawn (an older place's city is not left
   * standing under a "failed" state).
   */
  const fail = (message: string) => {
    state = { ...state, phase: "failed", message };
    if (objects.length > 0 || hasWater) {
      void three().then((lib) => {
        // `dispose` frees the objects itself, and the water is gone.
        if (disposed) return;
        clear(lib);
        showWater(undefined);
        applyFade();
      });
    }
  };

  /** Whether a reply of `load` came too late: a newer load, an abort, the end. */
  const isLate = (reply: CityReply, load: CityLoad): boolean =>
    disposed || reply.id !== requestId || load.cut;

  /** A delivery turned into three.js objects on the root. */
  const drawCity = async (reply: CityReply, load: CityLoad) => {
    let lib: GlobeCityThree;
    try {
      lib = await three();
    } catch (error) {
      fail(String(error));
      return;
    }
    // All of it can happen while the module loads.
    if (isLate(reply, load)) return;
    const firstOfPlace = drawnKey !== load.key;
    drawnKey = load.key;
    clear(lib);
    // Another place's water goes with its city; the same place keeps the one it
    // has until the next has come.
    if (firstOfPlace) showWater(undefined);
    const drawnAt = now();
    objects = lib.cityObjects({
      buildings: reply.buildings,
      trees: reply.trees,
      roads: roads ? reply.roads : [],
    });
    for (const o of objects) {
      placeRoad(o, roadLiftM, roadOffset);
      lightBuilding(o, buildingLight);
      root.add(o);
    }
    const mainMs = now() - drawnAt;
    ecefFromCityAt(ellipsoid, state.target as LatLng, root.matrix);
    root.matrixWorldNeedsUpdate = true;
    // The arrival fade once per place; a later stage replaces in place.
    if (firstOfPlace) arrivedAt = now();
    applyFade();
    state = {
      ...state,
      phase: "ready",
      stage: reply.stage,
      counts: reply.counts,
      groundM: reply.groundM,
      objects: objects.length,
      mainMs: Math.round(mainMs),
    };
    load.stages.push(reply.stage as string);
  };

  /** A delivery's water, once its city is drawn. */
  const drawWater = async (reply: CityReply, load: CityLoad) => {
    await drawing;
    // A city that could not be drawn has no water either.
    if (isLate(reply, load) || state.phase === "failed") return;
    const { water: built, buildMs = 0 } = reply;
    if (!reply.ok || built === undefined) {
      state = { ...state, water: { failed: String(reply.message) } };
      return;
    }
    showWater(built);
    applyFade();
    state = {
      ...state,
      water: {
        triangles: built.surface.indices.length / 3,
        jets: built.jets.length,
        buildMs,
      },
    };
  };

  /** A progress reply: the counts and the share the flight paces on. */
  const onProgress = (reply: CityReply, load: CityLoad) => {
    load.counts = reply.counts as CityLoadCounts;
    // The flight paces on the first delivery's jobs: the outer rings keep
    // loading after the landing.
    load.progress = (reply.landing ?? reply.progress) as number;
    load.fullProgress = reply.progress;
  };

  /**
   * "settled" is the first pass; retries may still bring a new stage
   * until "finished".
   */
  const onSettled = (reply: CityReply, load: CityLoad) => {
    if (reply.kind === "finished") load.ended = true;
    if (reply.counts) load.counts = reply.counts as CityLoadCounts;
    load.progress = 1;
    settle(load, reply.outcome as string, reply as Record<string, unknown>);
  };

  /** A delivery of the city: drawn, or why there is none. */
  const onCity = (reply: CityReply, load: CityLoad) => {
    if (!reply.ok) return fail(reply.message as string);
    drawing = drawCity(reply, load);
  };

  const onMessage = (event: MessageEvent) => {
    const reply = event.data as CityReply | null | undefined;
    // Superseded, or aborted after the worker posted this.
    if (reply?.id !== requestId || current === null || current.cut) return;
    const load = current;
    if (reply.kind === "progress") return onProgress(reply, load);
    if (reply.kind === "settled" || reply.kind === "finished") {
      return onSettled(reply, load);
    }
    if (reply.kind === "water") return void drawWater(reply, load);
    if (reply.kind === "city") onCity(reply, load);
  };

  /** The worker, made on the first load and after one failed. */
  const ensureWorker = (): GlobeCityWorker => {
    if (worker !== null) return worker;
    const made = createWorker();
    made.addEventListener("message", onMessage);
    // A worker that failed to load or crashed answers nothing again: it
    // goes, so the next load makes a new one.
    made.addEventListener("error", (e: ErrorEvent) => {
      made.terminate();
      if (worker === made) worker = null;
      fail(e.message || "the city's worker failed");
      if (current) {
        current.ended = true;
        settle(current, "unavailable");
      }
    });
    worker = made;
    return made;
  };

  /** A new load's state, its request posted. */
  const startLoad = (target: LatLng, zoom: number): CityLoad => {
    const w = ensureWorker();
    if (current && current.outcome === null) settle(current, "aborted");
    requestId += 1;
    current = newLoad(requestId, target);
    const at = { lat: target.lat, lng: target.lng };
    state = { phase: "loading", target: at };
    w.postMessage({
      kind: "load",
      id: requestId,
      target: at,
      zoom,
      deepZoom: deepHeightsZoom,
      heightsUrl,
      water: water === undefined ? undefined : true,
    });
    return current;
  };

  /**
   * Stops `load`: its outcome reads "aborted" (a first pass that settled
   * keeps its promise's report), and the worker is told if it is the
   * current load.
   */
  const cut = (load: CityLoad) => {
    if (load.cut || load.ended) return;
    load.cut = true;
    settle(load, "aborted");
    load.outcome = "aborted";
    if (load.id !== requestId) return;
    worker?.postMessage({ kind: "abort", id: load.id });
    if (state.phase === "loading") state = { ...state, phase: "idle" };
  };

  /** The prefetch-shaped handle a flight paces on. */
  const handleOf = (load: CityLoad): GlobeCityLoadHandle => ({
    progress: () => (load.outcome === "aborted" ? load.frozen : load.progress),
    get done() {
      return load.outcome !== null;
    },
    finished: load.finished,
    stats: () => ({ counts: load.counts, inFlight: 0, bytesStored: 0 }),
    // A flight stops pacing on a load it no longer waits for; once the
    // first pass settled, the outer rings are the city's to stop.
    abort: () => {
      if (load.outcome === null) cut(load);
    },
  });

  /** Whether `load` of `target` reuses the current load. */
  const reuses = (target: LatLng, fresh: boolean): boolean =>
    !fresh &&
    current !== null &&
    current.key === keyOf(target) &&
    current.outcome !== "aborted" &&
    current.outcome !== "unavailable" &&
    state.phase !== "failed";

  return {
    root,
    load(target, { zoom, fresh = false }) {
      checkLoad(target, zoom);
      const load =
        reuses(target, fresh) && current !== null
          ? current
          : startLoad(target, zoom);
      return handleOf(load);
    },
    abort() {
      if (current !== null) cut(current);
    },
    setFade(value) {
      if (!(value >= 0 && value <= 1)) {
        throw new RangeError(`the fade must be 0-1, got ${value}`);
      }
      fade = value;
      applyFade();
    },
    follow(camera) {
      water?.step(camera, now());
    },
    state: () => ({
      ...state,
      fade,
      shown,
      load: current && {
        outcome: current.outcome,
        ended: current.ended,
        stages: [...current.stages],
        counts: current.counts,
        progress: current.progress,
      },
    }),
    dispose() {
      disposed = true;
      if (objects.length > 0) {
        void three().then((lib) => clear(lib));
      }
      water?.dispose();
      parent.remove(root);
      worker?.terminate();
      worker = null;
    },
  };
}
