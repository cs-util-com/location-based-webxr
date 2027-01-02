/**
 * The city view's building shadows: OsmDemo's wiring of the framework's
 * cached two-map sun shadow (`visualization/two-map-sun-shadow`). It holds
 * OsmDemo's layer table (which tagged layer casts and receives in which
 * caster mode) and the held inputs the mode is derived from, and feeds the
 * controller the view's sun, orbit and city box. Every rule (the mode, the
 * caster generation, when a map renders, the fit, the tiers) is the
 * framework's; this file holds data and calls only.
 *
 * @see city-shadows.ts.md
 */

import * as THREE from "three";
import type { HeightfieldData } from "osm-h3";
import { createSmallShadows, type SmallShadowsPacked } from "osm-h3/three";
import { applyShadowCasting } from "gps-plus-slam-app-framework/visualization/shadow-casting";
import type { CityBox } from "gps-plus-slam-app-framework/visualization/shadow-fit";
import { enableSunShadows } from "gps-plus-slam-app-framework/visualization/sun-shadow";
import type { Vec3 } from "gps-plus-slam-app-framework/visualization/sun-shadow-rig";
import { withTwoMapShadow } from "gps-plus-slam-app-framework/visualization/two-map-shadow";
import {
  casterGeneration,
  castingMode,
  type MapRenderPlan,
  type ShadowCastingMode,
  type ShadowChoice,
  type ShadowDeviceClass,
  type ShadowFlags,
  type ShadowTier,
} from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";
import type { ShadowLayerTable } from "gps-plus-slam-app-framework/visualization/shadow-casting";
import {
  createTwoMapSunShadow,
  type TwoMapSunShadow,
} from "gps-plus-slam-app-framework/visualization/two-map-sun-shadow";

import { AR_SHADOW_CASTER, AR_SHADOW_PLANE_LAYER } from "./ar-sun-shadow.js";
import { selectEffectiveShadowTier, type DemoRootState } from "./osm-store.js";

/** The layer of an object tagged by the AR shadow prototype (pins, beacons, pole). */
const AR_CASTER_LAYER = "arCaster";
/** The ground plane (tagged by `createCityShadows`). */
const GROUND_LAYER = "ground";
/** The userData key a mesh layer's objects carry (`drawMeshLayers`). */
export const CITY_LAYER_KEY = "cityLayer";

/** The models near the camera (`near-view.ts`): each kind says if it casts. */
export const NEAR_MODELS_SHADOW_LAYER = "nearModels";

/**
 * The forests' layer tag (`view-forests.ts` puts it on the renderer's root):
 * their near crowns and stand-ins receive the city's shadows, and cast none.
 */
export const FORESTS_SHADOW_LAYER = "forests";

const NONE: ShadowFlags = Object.freeze({ cast: false, receive: false });
const CAST: ShadowFlags = Object.freeze({ cast: true, receive: true });
const RECEIVE: ShadowFlags = Object.freeze({ cast: false, receive: true });
const ONLY_CAST: ShadowFlags = Object.freeze({ cast: true, receive: false });

/** Today's flags outside the city mode: nothing receives, nothing casts. */
const NOT_IN_CITY = { off: NONE, ar: NONE } as const;

/**
 * OsmDemo's layer table. In `city`: buildings (barriers are part of their
 * mesh) cast and receive; the ground, roads, trees, the forests, furniture and
 * the pins on the ground receive (a bench under a tree would glow otherwise);
 * heat cells, plates, areas and symbols on roofs neither (the heat ramp stays
 * the loudest thing). Trees, furniture and pins cast through `small-shadows`,
 * not by these flags: their meshes hold the whole city or follow the eye. In `ar` and `off` the rows reproduce the flags from before the
 * city shadows: only the tagged AR casters cast, in `ar`, and only the AR
 * shadow plane receives.
 */
export const CITY_SHADOW_LAYERS: ShadowLayerTable = Object.freeze({
  rows: Object.freeze({
    buildings: { ...NOT_IN_CITY, city: CAST },
    roads: { ...NOT_IN_CITY, city: RECEIVE },
    trees: { ...NOT_IN_CITY, city: RECEIVE },
    [FORESTS_SHADOW_LAYER]: { ...NOT_IN_CITY, city: RECEIVE },
    [NEAR_MODELS_SHADOW_LAYER]: { ...NOT_IN_CITY, city: CAST },
    [GROUND_LAYER]: { ...NOT_IN_CITY, city: RECEIVE },
    furniture: { ...NOT_IN_CITY, city: RECEIVE },
    [AR_CASTER_LAYER]: { off: NONE, ar: ONLY_CAST, city: RECEIVE },
    [AR_SHADOW_PLANE_LAYER]: { off: RECEIVE, ar: RECEIVE, city: RECEIVE },
  }),
  fallback: Object.freeze({ off: NONE, ar: NONE, city: NONE }),
  layerOf: cityShadowLayerOf,
});

/**
 * A mesh's layer: the AR tags first (a POI pin is an AR caster whatever
 * layer built it), then the nearest `cityLayer` tag up the parents.
 */
function cityShadowLayerOf(object: THREE.Object3D): string | undefined {
  for (let o: THREE.Object3D | null = object; o !== null; o = o.parent) {
    if (o.userData[AR_SHADOW_CASTER] === true) return AR_CASTER_LAYER;
    const layer: unknown = o.userData[CITY_LAYER_KEY];
    if (typeof layer === "string") return layer;
  }
  return undefined;
}

const CHOICES: readonly ShadowChoice[] = [
  "off",
  "auto",
  "low",
  "phone",
  "high",
];

/** What a link without the key opens with: the device class's own tier. */
const DEFAULT_SHADOWS: ShadowChoice = "auto";

/**
 * `?cityShadows=`: a tier, `auto`, or `1` / `on` / `true` for `auto`;
 * absent, `auto`; unknown, the same with one warning (as
 * `resolveLookChoice`).
 */
export function parseCityShadows(
  search: string,
  // eslint-disable-next-line no-console -- the one report of a mistyped link
  warn: (message: string) => void = console.warn,
): ShadowChoice {
  const raw = new URLSearchParams(search).get("cityShadows");
  if (raw === null) return DEFAULT_SHADOWS;
  const v = raw.trim().toLowerCase();
  if (v === "1" || v === "on" || v === "true") return "auto";
  const known = CHOICES.find((c) => c === v);
  if (known !== undefined) return known;
  warn(
    `cityShadows=${raw} is not off, auto, low, phone or high; it opens ${DEFAULT_SHADOWS}`,
  );
  return DEFAULT_SHADOWS;
}

/**
 * Tells `view` the store's tier in effect now and whenever it changes,
 * never on a dispatch that left it as it was: a timelapse dispatches every
 * frame, and while the light dialog's switch compiles the store still
 * holds the old choice, whose echo would undo the switch. Returns the
 * unsubscribe.
 */
export function followCityShadows(
  store: {
    getState(): DemoRootState;
    subscribe(listener: () => void): () => void;
  },
  deviceClass: ShadowDeviceClass,
  view: { setCityShadows(tier: ShadowTier): void },
): () => void {
  let shown: ShadowTier | undefined;
  const follow = (): void => {
    const tier = selectEffectiveShadowTier(store.getState(), deviceClass);
    if (tier === shown) return;
    shown = tier;
    view.setCityShadows(tier);
  };
  follow();
  return store.subscribe(follow);
}

let chunkInstalled = false;

/** Installs the two-map rewrite once per page (inert with one shadow). */
function installTwoMapChunk(): void {
  if (chunkInstalled) return;
  THREE.ShaderChunk.lights_fragment_begin = withTwoMapShadow(
    THREE.ShaderChunk.lights_fragment_begin,
  );
  chunkInstalled = true;
}

export interface CityShadowsConfig {
  readonly renderer: THREE.WebGLRenderer;
  /** The view's sun; a child of `scene`. */
  readonly sun: THREE.DirectionalLight;
  readonly scene: THREE.Object3D;
  /** The map-derived content (buildings, pins, beacons, AR props). */
  readonly content: THREE.Object3D;
  /** The ground plane (on the scene, not in the content). */
  readonly ground: THREE.Object3D;
  /** The ground's half extent until `groundChanged`, metres. */
  readonly groundHalfExtentM: number;
  /** Whether trees and street furniture cast. Default true. */
  readonly smallShadows?: boolean;
}

/** What the view knows in a frame, in the scene's frame. */
interface CityShadowView {
  readonly target: Vec3;
  readonly cameraDistanceM: number;
}

export interface CityShadows {
  /** The city tier IN EFFECT (the store's selector), `off` for none. */
  setTier(tier: ShadowTier): void;
  /** What the AR sun shadow (or the shadow check) last asked for. */
  setArCasting(on: boolean): void;
  /** The shadow check keeps the sun casting whatever the city tier. */
  setShadowCheck(on: boolean): void;
  /**
   * The ground took a new height field: its relief (`groundReliefOf`) and its
   * half extent, metres.
   *
   * @throws RangeError for a half extent that is not > 0.
   */
  groundChanged(relief: GroundRelief, halfExtentM: number): void;
  suspend(): void;
  resume(): void;
  /** The casters were rebuilt or added (a build, props, beacons). */
  castersChanged(): void;
  /**
   * Trees or other small casters came, went or were switched: the near map
   * alone is drawn again, in the next frame.
   */
  smallCastersChanged(): void;
  /** The view placed the sun along this unit direction. */
  sunChanged(sunDir: Vec3): void;
  /** Before each render: the maps this frame renders. */
  frame(view: CityShadowView): MapRenderPlan;
  readonly mode: ShadowCastingMode;
  readonly tier: ShadowTier;
  /** Map renders requested so far, every tier together. */
  readonly renders: number;
  /** What the near map was last given besides the houses. */
  readonly smallShadows: SmallShadowsPacked;
  /** How many meshes cast in the current mode. */
  readonly casterCount: number;
  /** Changes with every re-application of the flags. */
  readonly castingGeneration: number;
  dispose(): void;
}

const NO_PLAN: MapRenderPlan = Object.freeze({
  near: false,
  far: false,
  again: false,
});

function finiteBox(box: THREE.Box3): boolean {
  return !box.isEmpty() && [box.min.y, box.max.y].every(Number.isFinite);
}

/** The ground's lowest and highest point, metres about its plane's y. */
export interface GroundRelief {
  readonly lowM: number;
  readonly highM: number;
}

const FLAT: GroundRelief = Object.freeze({ lowM: 0, highM: 0 });

/**
 * The relief a height field gives the ground plane, in one scan of its
 * posts: datum-relative, as the plane draws them (both paths, and the
 * bilinear sampling never leaves the posts' range). A post that is not
 * finite is drawn at the datum, so it counts as 0 m; no data is flat, and
 * so is a datum that is not finite (the field crosses a worker boundary:
 * subtracted from every post, it would make the relief infinite and the
 * city box's fit throw).
 */
export function groundReliefOf(
  field: HeightfieldData | undefined,
): GroundRelief {
  if (
    field === undefined ||
    !field.hasData ||
    !Number.isFinite(field.datum) ||
    field.heights.length === 0
  ) {
    return FLAT;
  }
  let lowM = Infinity;
  let highM = -Infinity;
  for (const height of field.heights) {
    const h = Number.isFinite(height) ? height - field.datum : 0;
    if (h < lowM) lowM = h;
    if (h > highM) highM = h;
  }
  return { lowM, highM };
}

/**
 * The box `shadow-fit.ts` takes: the ground's square, its floor at the
 * lowest receiver ground anywhere in it (the casters' foot or the
 * terrain's lowest valley) and its height up to the highest caster top
 * (a building or a hill).
 */
export function cityBoxOf(
  casters: THREE.Box3,
  groundAt: { readonly x: number; readonly y: number; readonly z: number },
  relief: GroundRelief,
  halfExtentM: number,
): CityBox {
  const groundLow = groundAt.y + relief.lowM;
  const groundHigh = groundAt.y + relief.highM;
  const finite = finiteBox(casters);
  const low = finite ? Math.min(casters.min.y, groundLow) : groundLow;
  const high = finite ? Math.max(casters.max.y, groundHigh) : groundHigh;
  return {
    centre: [groundAt.x, low, groundAt.z],
    halfExtentM,
    maxHeightM: Math.max(0, high - low),
  };
}

function assertHalfExtent(halfExtentM: number): void {
  if (!(Number.isFinite(halfExtentM) && halfExtentM > 0)) {
    throw new RangeError(
      `the ground half extent must be > 0, got ${halfExtentM}`,
    );
  }
}

/**
 * Creates the wiring with the tier `off`; nothing changes on the scene until
 * a tier is set or the AR casting is asked for.
 *
 * @throws RangeError for a sun that is not a child of `scene` or a ground
 *   half extent that is not > 0.
 */
export function createCityShadows(config: CityShadowsConfig): CityShadows {
  const { sun, scene, content, ground } = config;
  if (sun.parent !== scene) {
    throw new RangeError("the sun light must be a child of the scene");
  }
  assertHalfExtent(config.groundHalfExtentM);
  ground.userData[CITY_LAYER_KEY] = GROUND_LAYER;
  let tier: ShadowTier = "off";
  let arCasting = false;
  let suspended = false;
  let shadowCheck = false;
  let mode: ShadowCastingMode = "off";
  let controller: TwoMapSunShadow | undefined;
  let rendersBefore = 0;
  let buildGeneration = 0;
  let castingGeneration = 0;
  let casterCount = 0;
  let sunDir: Vec3 | undefined;
  let city: CityBox | undefined;
  let relief: GroundRelief = FLAT;
  let halfExtentM = config.groundHalfExtentM;
  let disposed = false;
  const hasSmall = config.smallShadows !== false;
  const small = createSmallShadows(sun);
  let isSmallOld = false;
  scene.add(small.object);

  /**
   * Packs the small casters whenever the near map is to be drawn, and leaves
   * them in the scene until it was: a frame can end without drawing the city.
   * With one map over the whole city they would be less than a texel each.
   */
  const followSmall = (): void => {
    const hasNear = hasSmall && controller?.farLight !== undefined;
    if (hasNear && isSmallOld && sun.shadow.intensity > 0) {
      sun.shadow.needsUpdate = true;
    }
    const isDue = hasNear && sun.shadow.needsUpdate;
    if (isDue) {
      content.updateWorldMatrix(true, true);
      small.pack(content);
      isSmallOld = false;
    }
    small.show(isDue);
  };

  const countCasters = (): number => {
    let n = 0;
    content.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.castShadow) n += 1;
    });
    return n;
  };

  /** The city box: the ground's square, the casters and the terrain. */
  const measureCity = (): CityBox => {
    const box = new THREE.Box3();
    content.updateMatrixWorld(true);
    content.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.castShadow && o.visible) {
        box.expandByObject(o);
      }
    });
    return cityBoxOf(box, ground.position, relief, halfExtentM);
  };

  const applyMode = (): void => {
    mode = castingMode({ arCasting, suspended, cityTier: tier });
    applyShadowCasting(content, mode, CITY_SHADOW_LAYERS);
    applyShadowCasting(ground, mode, CITY_SHADOW_LAYERS);
    castingGeneration += 1;
    casterCount = countCasters();
    city = undefined;
    // AR draws this sun's map without them.
    small.show(false);
  };

  const releaseController = (): void => {
    if (!controller) return;
    rendersBefore += controller.renders;
    controller.dispose();
    controller = undefined;
  };

  /** The controller follows the tier; off disposes it (today's sun). */
  const applyTier = (): void => {
    if (tier === "off") {
      releaseController();
    } else if (controller) {
      controller.setTier(tier);
    } else {
      installTwoMapChunk();
      enableSunShadows(config.renderer);
      controller = createTwoMapSunShadow({ sun, parent: scene, tier });
      if (suspended) controller.release();
    }
    // The compile check owns the sun's cast flag while the city does not.
    if (shadowCheck && controller === undefined) sun.castShadow = true;
  };

  const generation = (): string =>
    casterGeneration(buildGeneration, {}, mode, CITY_SHADOW_LAYERS);

  const live = (): boolean => !disposed;

  return {
    setTier(next) {
      if (!live() || next === tier) return;
      tier = next;
      applyTier();
      applyMode();
    },
    setArCasting(on) {
      if (!live()) return;
      arCasting = on;
      applyMode();
    },
    setShadowCheck(on) {
      if (!live()) return;
      shadowCheck = on;
      // Only the sun's own flag: with a controller the tier owns the maps,
      // and `applyTier` would rebuild both for a flag that changes nothing.
      if (shadowCheck && controller === undefined) sun.castShadow = true;
    },
    groundChanged(next, nextHalfExtentM) {
      if (!live()) return;
      assertHalfExtent(nextHalfExtentM);
      // The same ground handed over again: the box stands, so the city is
      // not walked again.
      if (
        next.lowM === relief.lowM &&
        next.highM === relief.highM &&
        nextHalfExtentM === halfExtentM
      ) {
        return;
      }
      relief = next;
      halfExtentM = nextHalfExtentM;
      city = undefined;
    },
    suspend() {
      if (!live() || suspended) return;
      suspended = true;
      controller?.release();
      applyMode();
    },
    resume() {
      if (!live() || !suspended) return;
      suspended = false;
      applyMode();
      controller?.restore();
    },
    castersChanged() {
      if (!live()) return;
      buildGeneration += 1;
      applyMode();
    },
    smallCastersChanged() {
      isSmallOld = true;
    },
    sunChanged(dir) {
      if (!live()) return;
      sunDir = [dir[0], dir[1], dir[2]];
    },
    frame(view) {
      if (!controller || suspended || sunDir === undefined) return NO_PLAN;
      // A re-anchor moves the ground: the city box moves with it.
      const moved =
        city !== undefined &&
        (city.centre[0] !== ground.position.x ||
          city.centre[2] !== ground.position.z);
      if (city === undefined || moved) city = measureCity();
      const plan = controller.update({
        sunDir,
        target: view.target,
        cameraDistanceM: view.cameraDistanceM,
        city,
        casterGeneration: generation(),
      });
      followSmall();
      return plan;
    },
    get mode() {
      return mode;
    },
    get tier() {
      return tier;
    },
    get renders() {
      return rendersBefore + (controller?.renders ?? 0);
    },
    get smallShadows() {
      return small.packed;
    },
    get casterCount() {
      return casterCount;
    },
    get castingGeneration() {
      return castingGeneration;
    },
    dispose() {
      if (disposed) return;
      releaseController();
      small.dispose();
      disposed = true;
    },
  };
}
