/**
 * The air for an app's globe view: the lab's three air drawers (the space
 * pass over the Earth, the framework's ground sky, the haze over the
 * relief) made for a `GlobeView` and wired through `globe-air.ts`, so an
 * app gets the blue sky below the hand-over edge with one call. The view
 * core alone draws only the sun's disc, the stars and navy space: black
 * at noon. With `clouds` (`globeViewClouds(view)`,
 * `globe-view-clouds.ts`) it draws the lab's heavy clouds too, stepped
 * between the hand-over and the sun's eased exposure and drawn before the
 * space pass, as the lab does.
 *
 * The app calls the four parts at the view's places, as the lab does:
 * `afterSky` in the view's `afterSky` seam (the ground sky over the space
 * sky, before the Earth), `step` once a frame after its camera is placed
 * (the hand-over and the globe's sun at the eased exposure), `afterScene`
 * in the view's `afterScene` seam (the space pass over the Earth and the
 * sky), `haze(tiles)` once per relief it draws, and `hazeFill(globe.tiles)`
 * where a hazed scene of the app's own stands on the globe.
 *
 * The lab's defaults, but one: the space pass's veil over the ground
 * fades with the sky below the edge (the lab's `atmoGround=0`) and the
 * haze carries the ground. Kept below the edge, the veil is a full-canvas
 * march (far too slow for a phone), and without the relief's depth (a view
 * without clouds draws none) its rays end at the ellipsoid, under the
 * relief, so over high ground it would be far too thick. The sidecar
 * holds the measurement.
 *
 * @see globe-view-air.ts.md
 */
import type { Ellipsoid } from "3d-tiles-renderer";
import * as THREE from "three";

import type { HazeSource } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import {
  EARTH_ATMOSPHERE,
  mieExtinctionForVisibility,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";
import type { HazeGroundLayer } from "gps-plus-slam-app-framework/visualization/atmosphere/haze-ground-layer";

import { createGlobeAir, type AirParams } from "./globe-air.js";
import {
  GLOBE_ATMOSPHERE,
  defaultAtmosphereSteps,
} from "./globe-atmosphere-frame.js";
import {
  createGlobeAtmosphere,
  type GlobeAtmosphere,
} from "./globe-atmosphere.js";
import {
  createGlobeGroundSky,
  type GlobeGroundSky,
} from "./globe-ground-sky.js";
import { createGlobeHaze, type GlobeHaze } from "./globe-haze.js";
import type { GlobeSea } from "./globe-sea.js";
import { GLOBE_SKY_HAND_OVER } from "./globe-sky-hand-over.js";
import {
  GLOBE_SURFACE_TUNING,
  nightLightsShare,
} from "./globe-surface-material.js";
import {
  GLOBE_VIEW_CLOUDS,
  type CloudsFactory,
  type GlobeViewClouds,
} from "./globe-view-clouds.js";

/** What the air reads of the view (a `GlobeView` is one). */
interface AirView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly globe: {
    readonly sunExposure: { value: number };
    readonly sun: {
      readonly position: THREE.Vector3;
      intensity: number;
      readonly color: THREE.Color;
    };
    readonly group: { readonly matrixWorld: THREE.Matrix4 };
    readonly tiles: {
      readonly group: { readonly matrixWorld: THREE.Matrix4 };
      readonly ellipsoid: Pick<
        Ellipsoid,
        "radius" | "getPositionToNormal" | "getPositionElevation"
      >;
    };
    readonly surfaceUniforms: {
      readonly uSunEcef: { readonly value: THREE.Vector3 };
      readonly uNightGain: { value: number };
      readonly uSunAir: { value: number };
    };
    /** The cloud shell, its height set here when no heavy clouds do. */
    readonly cloudShell: { setHeightM(heightM: number): void };
  };
  /** The sea, given the ground sky's tables to reflect. */
  readonly sea?: Pick<GlobeSea, "setSky"> | null;
  ecefCamera(): { readonly position: THREE.Vector3 };
  frameTarget(): unknown;
}

/** The three drawers, as the air uses them (tests pass fakes). */
interface AirDrawers {
  readonly spacePass: Pick<
    GlobeAtmosphere,
    "setLook" | "render" | "dispose" | "transmittance" | "redrawTables"
  >;
  readonly groundSky: Pick<
    GlobeGroundSky,
    | "atmosphere"
    | "sunOnGround"
    | "update"
    | "state"
    | "render"
    | "dispose"
    | "supported"
    | "scene"
  >;
  readonly haze: Pick<
    GlobeHaze,
    "patch" | "sync" | "setWeight" | "setGround" | "dispose"
  >;
}

/** The relief's tiles, as the haze (and the clouds' shadow) patch them. */
type HazedTiles = Parameters<GlobeHaze["patch"]>[0] &
  Parameters<GlobeViewClouds["patch"]>[0];

/** What a frame's `step` is told. */
interface AirStepFrame {
  /**
   * Gives the globe's cloud shell its share for the flat layer's `flat`
   * (1 without the clouds) and returns it: the page's relief mount's
   * `shareClouds(true, flat)`. Absent: the shell gets none.
   */
  readonly shareClouds?: (flat: number) => number;
  /**
   * The air's visibility at the place under the camera, km: the ground
   * sky's, and so the haze's. A changed value rebuilds the sky's tables
   * once, a stage a frame; an unchanged one costs nothing. Absent: the air
   * keeps the visibility it has. RangeError unless positive and finite.
   */
  readonly visibilityKm?: number;
  /**
   * How much of the air's veil over the ground this frame has, 0 to 1: the
   * haze's below the sky's hand-over, the space pass's above it. Absent: all
   * of it. The sky keeps its own.
   */
  readonly hazeShare?: number;
  /**
   * A light of the app's own in the ground sky, added to the sky's colour:
   * scene-linear, whole at the horizon and 1/e of it `riseDeg` above
   * (`SkyAtmosphere.setHorizonVeil` at strength 0). Absent: the sky's veil
   * stays as it is.
   */
  readonly skyGlow?: SkyGlow | undefined;
}

/** An app's own light in the sky. */
interface SkyGlow {
  readonly colour: readonly [number, number, number];
  readonly riseDeg: number;
}

export interface GlobeViewAir {
  /** The view's `afterSky` seam: the ground sky over the space sky. */
  afterSky(): void;
  /**
   * Once a frame, after the camera is placed: the hand-over at the
   * camera's height, the clouds (with the cloud shell's share from
   * `frame.shareClouds`) and the globe's sun at its eased exposure.
   */
  step(frame?: AirStepFrame): void;
  /**
   * The view's `afterScene` seam: the clouds, then the space pass over the
   * Earth and sky.
   */
  afterScene(): void;
  /**
   * Hazes every model `tiles` loads from now on (call before it loads);
   * with the clouds, their shadow first, and the relief they end at.
   */
  haze(tiles: HazedTiles): void;
  /**
   * The haze alone, for the globe's own tiles: they are the ground until
   * the relief's whole view is in, and where a tile of it fails. Call after
   * the last hook that gives them their material.
   */
  hazeFill(tiles: HazedTiles): void;
  /**
   * The haze on one object of the app's own that is there already (a city's
   * water, which mirrors the haze's sky). After its materials' other hooks.
   */
  hazeObject(object: THREE.Object3D): void;
  /** The heavy clouds on or off (nothing without the clouds). */
  setClouds(on: boolean): void;
  /** The heavy clouds' shell (`GlobeViewClouds.shell`); null without the
   *  clouds. */
  cloudShell(): ReturnType<GlobeViewClouds["shell"]> | null;
  /** The ground sky's share now, the observer's height (km), its stage,
   *  and the clouds' state (null without them). */
  state(): {
    weight: number;
    observerKm: number;
    groundSky: Record<string, unknown>;
    clouds: ReturnType<GlobeViewClouds["state"]> | null;
  };
  /** The air this globe's haze is in (the ground sky's tables, sun and
   *  visibility, live), for another scene's haze in the same frame; null
   *  where the device draws no ground sky. */
  hazeSource(): HazeSource | null;
  /**
   * Asks the globe's own two skies (the space pass and the ground sky) and
   * its clouds to draw their one-shot tables again, as after a context restore: for
   * a caller whose compile-only frames took their draw. No other sky on
   * the canvas hears it.
   */
  redrawTables(): void;
  /** Frees the drawers (and the clouds); every part then does nothing.
   *  Idempotent. */
  dispose(): void;
}

interface GlobeViewAirOptions {
  /** A touch screen: the space pass marches fewer samples (the lab's). */
  readonly coarsePointer: boolean;
  /** Tests: the drawers (default: the real ones, made for the view). */
  readonly drawers?: (view: AirView, options: DrawerOptions) => AirDrawers;
  /**
   * The haze takes the mean air density and the light along the line of
   * sight, not the density and the sky at the camera's height
   * (`createGlobeHaze`'s `alongView`), and the ground sky meets it at the
   * true horizon (`createGlobeGroundSky`'s `trueHorizon`); off by default.
   */
  readonly hazeAlongView?: boolean;
  /**
   * A low haze over the ground beyond an edge, in the haze's own shader
   * (`AtmosphereHazeOptions.groundLayer`); absent: none.
   */
  readonly hazeGroundLayer?: HazeGroundLayer | undefined;
  /** The heavy clouds, made over the drawers (`globeViewClouds(view)`);
   *  absent: none. */
  readonly clouds?: CloudsFactory;
}

/** What the drawers are made with, fixed for their life. */
interface DrawerOptions {
  readonly hazeAlongView: boolean;
  readonly hazeGroundLayer?: HazeGroundLayer | undefined;
}

/** The real drawers, made for the view's renderer and scene. */
function createDrawers(view: AirView, options: DrawerOptions): AirDrawers {
  const { x, y, z } = view.globe.tiles.ellipsoid.radius;
  const spacePass = createGlobeAtmosphere(view.renderer, [x, y, z]);
  // The haze along the view shows the low air's own light, so the sky at the
  // horizon must be that air's too, or the far land meets it with a step.
  const groundSky = createGlobeGroundSky(view.renderer, {
    trueHorizon: options.hazeAlongView,
  });
  const haze = createGlobeHaze(view.scene, {
    visibilityKm:
      groundSky.atmosphere?.visibilityKm ?? GLOBE_ATMOSPHERE.visibilityKm,
    alongView: options.hazeAlongView,
    groundLayer: options.hazeGroundLayer,
  });
  return { spacePass, groundSky, haze };
}

/** The air for `view`; see the module's comment for where each part runs. */
export function mountGlobeViewAir(
  view: AirView,
  options: GlobeViewAirOptions,
): GlobeViewAir {
  const drawers = (options.drawers ?? createDrawers)(view, {
    hazeAlongView: options.hazeAlongView === true,
    hazeGroundLayer: options.hazeGroundLayer,
  });
  const { spacePass, groundSky, haze } = drawers;
  const clouds = options.clouds?.(drawers) ?? null;
  const { ellipsoid } = view.globe.tiles;
  const { radius } = ellipsoid;
  const up = new THREE.Vector3();
  const ground = {
    up,
    heightM: 0,
    radiusM: (radius.x + radius.z) / 2,
  };
  const params: AirParams = {
    groundSky: 1,
    sky: 1,
    skyEdgeKm: GLOBE_SKY_HAND_OVER.edgeKm,
    skyWidthKm: GLOBE_SKY_HAND_OVER.widthKm,
    skyStepPct: GLOBE_SKY_HAND_OVER.altitudeStepPct,
    // The space view's exposure: the globe's own sun, as the view made it.
    sunIntensity: view.globe.sun.intensity,
    hazeScale: 1,
    atmoRamp: 1,
    atmoThickness: GLOBE_ATMOSPHERE.thickness,
    atmoGround: 0,
    atmoSteps: defaultAtmosphereSteps(options.coarsePointer),
    atmoStrength: GLOBE_ATMOSPHERE.strength,
    lowSunCalm: 1,
  };
  const air = createGlobeAir({
    ellipsoidRadii: [radius.x, radius.y, radius.z],
    groundRadiusKm: EARTH_ATMOSPHERE.groundRadiusKm,
    sun: view.globe.sun,
    sunExposure: view.globe.sunExposure,
    globeGroup: view.globe.group,
    spacePass,
    groundSky,
    haze,
  });
  air.setLook(params);
  // The view's sun is white all the way down: the ground's shader takes the
  // air off it, each pixel by its own sun.
  view.globe.surfaceUniforms.uSunAir.value = 1;
  let stepped = false;
  let disposed = false;
  /** Drawn only between the first step and the dispose. */
  const live = () => stepped && !disposed;
  /** The air's step. */
  const stepAir = () => {
    const { position } = view.ecefCamera();
    air.step(params, {
      cameraEcef: [position.x, position.y, position.z],
      framed: view.frameTarget() !== null,
    });
    // The haze ends at the ground the tiles stand for: the coarse ones that
    // are there first lie tens of km under it.
    ellipsoid
      .getPositionToNormal(position, up)
      .transformDirection(view.globe.tiles.group.matrixWorld);
    ground.heightM = ellipsoid.getPositionElevation(position);
    haze.setGround(ground);
    view.globe.surfaceUniforms.uNightGain.value =
      GLOBE_SURFACE_TUNING.nightGain * nightLightsShare(air.observerKm());
  };
  /**
   * The clouds between the hand-over and the sun's ease (the volumes update
   * with the frame's previous sun, as in the lab); without them the flat
   * layer is whole, on a shell at the clouds' height (the heavy clouds set
   * it each frame; the shell is made at height 0, under the terrain).
   */
  const stepClouds = (shareClouds: (flat: number) => number) => {
    if (clouds) {
      clouds.step({ observerKm: air.observerKm(), shareClouds });
      return;
    }
    view.globe.cloudShell.setHeightM(GLOBE_VIEW_CLOUDS.cloudShellKm * 1000);
    shareClouds(1);
  };
  /** The app's own light, added to the ground sky's (strength 0). */
  const setSkyGlow = (glow: SkyGlow | undefined) => {
    if (glow === undefined) return;
    groundSky.atmosphere?.setHorizonVeil(glow.colour, glow.riseDeg, 0);
  };
  return {
    afterSky() {
      if (live()) groundSky.render(view.camera);
    },
    step(frame = {}) {
      if (disposed) return;
      // Before the ground sky's step: the haze synced after it is in this air.
      if (frame.visibilityKm !== undefined) {
        // Only for its RangeError: without a ground sky nothing else checks.
        mieExtinctionForVisibility(frame.visibilityKm);
        groundSky.atmosphere?.configure({ visibilityKm: frame.visibilityKm });
      }
      setSkyGlow(frame.skyGlow);
      params.hazeScale = frame.hazeShare ?? 1;
      stepAir();
      view.sea?.setSky(groundSky.atmosphere?.sharedUniforms ?? null);
      stepClouds(frame.shareClouds ?? (() => 0));
      air.finish(params);
      stepped = true;
    },
    afterScene() {
      if (!live()) return;
      clouds?.render({ weight: air.weight() });
      air.render(view.camera, params, {
        drawn: true,
        worldFromEcef: view.globe.tiles.group.matrixWorld,
        sunEcef: view.globe.surfaceUniforms.uSunEcef.value,
        sceneDepth: clouds?.sceneDepth() ?? null,
      });
    },
    haze(tiles) {
      if (disposed) return;
      // The clouds' shadow first: the haze is applied last.
      clouds?.patch(tiles);
      haze.patch(tiles);
    },
    hazeFill(tiles) {
      if (!disposed) haze.patch(tiles);
    },
    hazeObject(object) {
      if (disposed) return;
      haze.patch({ addEventListener: (_, hear) => hear({ scene: object }) });
    },
    setClouds(on) {
      clouds?.setOn(on);
    },
    cloudShell: () => clouds?.shell() ?? null,
    state: () => ({
      weight: air.weight(),
      observerKm: air.observerKm(),
      groundSky: air.groundSkyState(),
      clouds: clouds?.state() ?? null,
    }),
    hazeSource: () => groundSky.atmosphere,
    redrawTables() {
      spacePass.redrawTables();
      groundSky.atmosphere?.redrawTables();
      clouds?.redrawTables();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const drawer of [clouds, haze, groundSky, spacePass]) {
        try {
          drawer?.dispose();
        } catch {
          // One drawer that fails to free leaves the others to run.
        }
      }
    },
  };
}
