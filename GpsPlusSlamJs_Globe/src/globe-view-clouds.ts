/**
 * The heavy clouds for an app's globe view: the globe lab's cloud volume
 * (the slab near the ground), its spherical volume (the shell from orbit
 * down to the slab) and its high layer, with the lab's settings, made for
 * a `GlobeView` and stepped by `globe-view-air.ts` between the sky's
 * hand-over and the sun's eased exposure, as the lab steps them.
 *
 * Its parts, each at the air's place:
 * - `patch(tiles)` before the haze's: the slab's shadow on every model the
 *   relief loads, and the relief whose depth ends the march;
 * - `step(frame)` between the air's `step` and `finish`: who draws the
 *   clouds at the camera's altitude (`globe-cloud-step.ts`), the cloud
 *   shell's share from the page (its relief mount) and the ground's soft
 *   shadow, then the two volumes' update;
 * - `render(frame)` after the Earth, before the space pass: the relief's
 *   depth while the ground sky shows, then the slab and the shell mixed.
 *
 * `setOn(false)` turns the slab off, and with it the shell (the lab's
 * `cloudVolume=0`): the flat layer then only weakens near the ground.
 *
 * @see globe-view-clouds.ts.md
 */
import * as THREE from "three";

import {
  createGlobeCloudShellVolume,
  type GlobeCloudShellVolume,
} from "./globe-cloud-shell-volume-pass.js";
import {
  CLOUD_HIGH_LAYER,
  CLOUD_SHELL_VOLUME,
} from "./globe-cloud-shell-volume.js";
import {
  createGlobeCloudStep,
  type GlobeCloudKnobs,
} from "./globe-cloud-step.js";
import {
  createGlobeCloudVolume,
  type GlobeCloudVolume,
} from "./globe-cloud-volume-pass.js";
import type { GlobeAtmosphere } from "./globe-atmosphere.js";
import type { GlobeGroundSky } from "./globe-ground-sky.js";
import {
  createGlobeSceneDepth,
  type GlobeSceneDepth,
} from "./globe-scene-depth.js";
import type { GlobeSurface } from "./globe-surface.js";
import type { LatLng } from "./globe-target.js";

/** The top station of the shell's law (the coarse set). */
const TOP = CLOUD_SHELL_VOLUME.stations[0];

/** The cloud step's knobs and the three the view's clouds add. */
export type GlobeViewCloudKnobs = GlobeCloudKnobs & {
  /** The cloud shell's height (km). */
  readonly cloudShellKm: number;
  /** The shell's soft shadow on the ground (0 off). */
  readonly cloudShadow: number;
  /** How much of the slab's flat deck the shell takes. */
  readonly cloudShellFlat: number;
};

/**
 * The lab's cloud settings with its heavy clouds on (the spherical volume,
 * the high layer and the shell's own shadow), under the lab's hash names;
 * every other value is the lab's default.
 */
export const GLOBE_VIEW_CLOUDS = Object.freeze({
  cloudVolume: 2,
  cloudVolumeKm: 80,
  cloudVolumeCeilingKm: 40,
  cloudVolumeFadeKm: 25,
  cloudVolumeCover: 1,
  cloudShadowFrom: 0,
  cloudNoise: "live",
  cloudFineGain: 0.5,
  cloudShellVolume: 1,
  cloudShellTopKm: CLOUD_SHELL_VOLUME.topKm,
  cloudShellMidKm: 200,
  cloudShellBandKm: CLOUD_SHELL_VOLUME.bandKm,
  cloudShellFields: 3,
  cloudShellCell: TOP.cellScale,
  cloudShellThick: TOP.thicknessScale,
  cloudShellNoise: TOP.noiseShare,
  cloudShellRes: 0.5,
  cloudShellShadow: 0.5,
  cloudFlat: 1,
  cloudFlatTopKm: 5_000,
  cloudFlatWeak: 0.3,
  cloudFlatOutFromKm: 900,
  cloudFlatOutToKm: 700,
  cloudHigh: 1,
  cloudHighKm: CLOUD_HIGH_LAYER.altitudeKm,
  cloudHighCell: CLOUD_HIGH_LAYER.cellScale,
  cloudHighCover: CLOUD_HIGH_LAYER.cover,
  cloudHighShare: CLOUD_HIGH_LAYER.noiseShare,
  /** The cloud shell's height (km; the lab's, with no exaggeration). */
  cloudShellKm: 3,
  /** The shell's soft shadow on the ground (the lab's). */
  cloudShadow: 0.6,
  /** How much of the slab's flat deck the shell takes (the lab's). */
  cloudShellFlat: 1,
  /** The soft light and the high layer as ice. */
  cloudSoft: 1,
} as const satisfies GlobeViewCloudKnobs);

/** What the clouds read and write of the view (a `GlobeView` is one). */
export interface CloudsView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly globe: Pick<GlobeSurface, "cloudShell" | "surfaceUniforms"> & {
    readonly sunExposure: { readonly value: number };
    readonly tiles: Pick<GlobeSurface["tiles"], "ellipsoid" | "group">;
  };
  ecefCamera(): { readonly position: THREE.Vector3 };
  frameTarget(): LatLng | null;
}

/** The three parts the clouds drive (tests pass fakes). */
export interface CloudsParts {
  readonly sceneDepth: Omit<GlobeSceneDepth, "dispose" | "state"> &
    Partial<Pick<GlobeSceneDepth, "dispose">>;
  readonly cloudVolume: GlobeCloudVolume;
  readonly shellVolume: GlobeCloudShellVolume;
}

/** The relief's tiles, as the slab's shadow patches them. */
type CloudsTiles = Parameters<GlobeCloudVolume["patchShadow"]>[0] & {
  readonly group: THREE.Object3D;
};

/** What `step` is told each frame. */
interface CloudsStepFrame {
  /** The observer's height over the ellipsoid (km; the air's). */
  readonly observerKm: number;
  /**
   * Gives the cloud shell its share for the flat layer's `flat` and
   * returns it (the page's relief mount: `shareClouds(true, flat)`).
   */
  readonly shareClouds: (flat: number) => number;
}

/** What `render` is told each frame. */
interface CloudsRenderFrame {
  /** The ground sky's share now (the air's `weight()`). */
  readonly weight: number;
}

export interface GlobeViewClouds {
  /** The slab's shadow on `tiles`, whose depth ends the march. */
  patch(tiles: CloudsTiles): void;
  /** Who draws the clouds, the shell's share and shadow, the volumes. */
  step(frame: CloudsStepFrame): void;
  /** The relief's depth (while the ground sky shows, on or off), the
   *  clouds (on). */
  render(frame: CloudsRenderFrame): void;
  /** The depth `render` draws: the air ends its veil at it. */
  sceneDepth(): CloudsParts["sceneDepth"];
  /** The heavy clouds on (the default) or off. */
  setOn(on: boolean): void;
  /** Whether they are on, and the last plan's flat share and shell, the
   *  shell's own ground shadow and the surface's (`uCloudShadow`). */
  state(): {
    on: boolean;
    flat: number;
    shellOn: boolean;
    shellShadow: number;
    surfaceShadow: number;
  };
  /** The shell's frames drawn and its share and weights now (its
   *  `state()`; no GPU read-back): what a shadow check reads to tell an
   *  undrawn shell from an empty one. */
  shell(): { drawn: number; share: number; weight: number; slabWeight: number };
  /** The ice's tile drawn again (`GlobeCloudShellVolume.redrawTables`). */
  redrawTables(): void;
  /** Frees the three parts; idempotent; every part then does nothing. */
  dispose(): void;
}

/** The air's drawers the clouds are made over. */
interface CloudsDrawers {
  readonly groundSky: Pick<
    GlobeGroundSky,
    "supported" | "atmosphere" | "scene"
  >;
  readonly spacePass: Pick<GlobeAtmosphere, "transmittance">;
}

/** Makes the clouds over the air's drawers (null: none can be drawn). */
export type CloudsFactory = (drawers: CloudsDrawers) => GlobeViewClouds | null;

/**
 * The real parts for `view`, or null where the ground sky cannot draw
 * (its slab is the cloud volume).
 */
export function createCloudsParts(
  view: CloudsView,
  { groundSky, spacePass }: CloudsDrawers,
): CloudsParts | null {
  const { atmosphere } = groundSky;
  if (!groundSky.supported || atmosphere === null) return null;
  const sceneDepth = createGlobeSceneDepth(view.renderer, {
    carrierShare: view.globe.surfaceUniforms.uCarrierShare,
  });
  const cloudVolume = createGlobeCloudVolume(view.renderer, {
    atmosphere,
    skyScene: groundSky.scene,
    surfaceUniforms: view.globe.surfaceUniforms,
    sceneDepth,
  });
  const shellVolume = createGlobeCloudShellVolume(view.renderer, {
    ellipsoid: view.globe.tiles.ellipsoid,
    surfaceUniforms: view.globe.surfaceUniforms,
    groundSky: atmosphere,
    atmosphere: spacePass,
    sceneDepth,
  });
  return { sceneDepth, cloudVolume, shellVolume };
}

/**
 * The heavy clouds for `view`, for `mountGlobeViewAir`'s `clouds`: made
 * over the air's ground sky and space pass, none where the ground sky
 * cannot draw.
 */
export function globeViewClouds(
  view: CloudsView,
  options: GlobeViewCloudsOptions = {},
): CloudsFactory {
  return (drawers) => {
    const parts = createCloudsParts(view, drawers);
    return parts ? createGlobeViewClouds(view, parts, options) : null;
  };
}

const NO_EXTRA: readonly THREE.Object3D[] = Object.freeze([]);

/** What an app may tune of the view's clouds. */
export interface GlobeViewCloudsOptions {
  /**
   * The clouds' shadow strength, 0 (none) to 1 (black under a full
   * cloud): the shell's own ground shadow near the ground and the
   * surface's soft one from orbit both take it, so the ground under a
   * full cloud keeps 1 - shadow of its light at every height. Absent: the
   * lab's (0.5 near the ground, 0.6 from orbit).
   */
  readonly shadow?: number;
  /** 0..1 on both shadows, asked each step. Absent: 1. */
  readonly shadowShare?: () => number;
  /**
   * 0..1 on the deck's cover, asked each step: the slab, the shell and the
   * shell's ground shadow take it alike, so no shadow is left of a cloud
   * that is not drawn. The high layer keeps its own cover, and the flat
   * layer with its soft map shadow ignores the share: they draw from about
   * 700 km up, or at any height without a frame target or with the heavy
   * clouds off. Absent: 1.
   * `step` throws a RangeError for a share that is not a number in 0..1.
   */
  readonly coverShare?: () => number;
  /**
   * What else stands on the ground (an app's city root), asked each
   * frame: drawn into the clouds' depth with the relief, so a cloud's
   * rays end at a building rather than passing through it. Absent: none.
   */
  readonly extra?: () => readonly THREE.Object3D[];
  /**
   * The light an app's ground has beside the sun and its fill, a radiance as
   * the sun's (a hemisphere light's intensity), asked each step: at a low sun
   * the clouds take it too, or they are darker than the land. Absent: 0.
   */
  readonly groundAmbient?: () => number;
  /**
   * The look to compare with: the flat top's light and the high layer as a
   * march, in place of the soft light and the ice. Absent: false.
   */
  readonly before?: boolean;
}

/**
 * The knobs with an app's shadow strength (the lab's without one).
 * RangeError for a strength that is not a number in 0..1.
 */
function knobsWith({
  shadow,
  before = false,
}: GlobeViewCloudsOptions): GlobeViewCloudKnobs {
  const base: GlobeViewCloudKnobs = before
    ? Object.freeze({ ...GLOBE_VIEW_CLOUDS, cloudSoft: 0 })
    : GLOBE_VIEW_CLOUDS;
  if (shadow === undefined) return base;
  if (!(shadow >= 0 && shadow <= 1)) {
    throw new RangeError(`the clouds' shadow must be in 0..1, got ${shadow}`);
  }
  return Object.freeze({
    ...base,
    cloudShellShadow: shadow,
    cloudShadow: shadow,
  });
}

/** The clouds for `view` over `parts`; see the module's comment. */
export function createGlobeViewClouds(
  view: CloudsView,
  parts: CloudsParts,
  options: GlobeViewCloudsOptions = {},
): GlobeViewClouds {
  const { sceneDepth, cloudVolume, shellVolume } = parts;
  const clouds = createGlobeCloudStep({ cloudVolume, shellVolume });
  const appKnobs = knobsWith(options);
  let on = true;
  /** The knobs for the switch now. */
  const chooseKnobs = (): GlobeViewCloudKnobs =>
    Object.freeze({
      ...appKnobs,
      cloudVolume: on ? appKnobs.cloudVolume : 0,
    });
  let knobs = chooseKnobs();
  /** This step's knobs: the shadows and the cover by the app's shares now. */
  const stepKnobs = (): GlobeViewCloudKnobs => {
    const shadowShare = options.shadowShare?.() ?? 1;
    const coverShare = options.coverShare?.() ?? 1;
    if (!(coverShare >= 0 && coverShare <= 1)) {
      throw new RangeError(
        `the clouds' cover share must be in 0..1, got ${coverShare}`,
      );
    }
    if (shadowShare === 1 && coverShare === 1) return knobs;
    return {
      ...knobs,
      cloudShellShadow: shadowShare * knobs.cloudShellShadow,
      cloudShadow: shadowShare * knobs.cloudShadow,
      cloudVolumeCover: coverShare * knobs.cloudVolumeCover,
    };
  };
  const extraOf = options.extra ?? (() => NO_EXTRA);
  let relief: THREE.Object3D | null = null;
  let last = { flat: 1, shellOn: false, shellShadow: 0, surfaceShadow: 0 };
  let disposed = false;
  const direction = new THREE.Vector3();
  const up = new THREE.Vector3();
  /** The ground's light this step (`groundAmbient`). */
  let ambient = 0;
  /** The slab's light: it has one sun, that of the frame's target. */
  const lightSlab = (target: LatLng | null) => {
    if (target === null) return;
    const { surfaceUniforms, sunExposure } = view.globe;
    const lat = THREE.MathUtils.degToRad(target.lat);
    const lng = THREE.MathUtils.degToRad(target.lng);
    up.set(
      Math.cos(lat) * Math.cos(lng),
      Math.cos(lat) * Math.sin(lng),
      Math.sin(lat),
    );
    cloudVolume.setGroundLight(
      up.dot(surfaceUniforms.uSunEcef.value),
      ambient / Math.max(sunExposure.value, 1e-6),
    );
  };
  return {
    patch(tiles) {
      if (disposed) return;
      cloudVolume.patchShadow(tiles);
      relief ??= tiles.group;
    },
    step({ observerKm, shareClouds }) {
      if (disposed) return;
      const { globe, camera } = view;
      const now = stepKnobs();
      globe.cloudShell.setHeightM(now.cloudShellKm * 1000);
      const cameraAltM = globe.tiles.ellipsoid.getPositionElevation(
        view.ecefCamera().position,
      );
      const target = view.frameTarget();
      const plan = clouds.plan(now, { cameraAltM, framed: target !== null });
      const shellShare = shareClouds(plan.flat);
      globe.surfaceUniforms.uCloudLowSun.value = plan.lowSun;
      globe.surfaceUniforms.uCloudShadow.value =
        now.cloudShadow * shellShare * plan.flatShadow * plan.shadow.mapFactor;
      last = {
        flat: plan.flat,
        shellOn: plan.shellOn,
        shellShadow: plan.shadow.shell,
        surfaceShadow: globe.surfaceUniforms.uCloudShadow.value,
      };
      ambient = options.groundAmbient?.() ?? 0;
      lightSlab(target);
      clouds.updateVolumes(now, {
        observerKm,
        cameraAltM,
        target,
        view: {
          position: camera.position.toArray(),
          direction: camera.getWorldDirection(direction).toArray(),
        },
        deck: globe.cloudShell,
      });
    },
    render({ weight }) {
      if (disposed || relief === null) return;
      const { globe, camera } = view;
      sceneDepth.beginFrame();
      // The relief's depth while the ground sky shows (the shell's rays end
      // at it by that weight, and the air's veil); the slab draws it itself
      // when only it needs it. With the clouds off the one reader left is
      // the veil, which is gone once the ground sky is whole.
      const extra = extraOf();
      const read = knobs.cloudVolume === 0 ? weight < 1 : true;
      if (read && weight > 0) {
        sceneDepth.render(camera, relief, extra);
      }
      if (knobs.cloudVolume === 0) return;
      clouds.render(camera, {
        relief,
        extra,
        worldFromEcef: globe.tiles.group.matrixWorld,
        sunEcef: globe.surfaceUniforms.uSunEcef.value,
        sunIntensity: globe.sunExposure.value,
        groundAmbient: ambient,
        sceneDepthWeight: weight,
        flatten: knobs.cloudShellFlat,
      });
    },
    sceneDepth: () => sceneDepth,
    setOn(next) {
      on = next;
      knobs = chooseKnobs();
    },
    state: () => ({
      on: knobs.cloudVolume !== 0,
      ...last,
    }),
    shell() {
      const { drawn, share, weight, slabWeight } = shellVolume.state();
      return { drawn, share, weight, slabWeight };
    },
    redrawTables() {
      if (!disposed) shellVolume.redrawTables();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const part of [shellVolume, cloudVolume, sceneDepth]) {
        try {
          part.dispose?.();
        } catch {
          // One part that fails to free leaves the others to run.
        }
      }
    },
  };
}
