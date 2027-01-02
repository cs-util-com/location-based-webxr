/**
 * Low fog over the land around a drawn city: it begins where the city's map
 * ends, so the end does not show, and lies in the valleys while hills stand out
 * of it. A layer of the distance haze: no draw call and one texture.
 *
 * It is drawn only over land that is known. Until the heights are read, and in a
 * frame without the wide land around the city, the plain distance haze is all
 * there is; the fog comes in slowly from there.
 *
 * @see ground-fog.ts.md
 */
import * as THREE from 'three';

import { smoothstep } from '../../utils/smoothstep.js';
import type { HazeGroundLayer } from './atmosphere-haze.js';
import {
  createFogLand,
  FOG_LAND_HALF_M,
  type LandHeight,
} from './ground-fog-land.js';
import {
  GROUND_FOG_LOOKS,
  GROUND_FOG_STEPS,
  groundFogCoverAt,
  groundFogGlsl,
  type GroundFogKey,
  groundFogLight,
  type GroundFogLight,
  type GroundFogQuality,
} from './ground-fog-looks.js';
import { createFogMaps } from './ground-fog-maps.js';

/** It is whole from this far beyond the edge, metres. */
const SOFT_M = 500;
/** It leaves as the camera rises between these heights, metres. */
const LEAVES = Object.freeze({ fromM: 3000, toM: 12_000 });

/**
 * One step never drifts longer than this, s. A page that draws only on demand may
 * rest for minutes, and by its clock the banks would then jump by kilometres.
 */
const DRIFT_MAX_STEP_S = 0.25;

/** How much of it is drawn from a height over the city. */
export function groundFogShareAt(heightM: number): number {
  const { fromM, toM } = LEAVES;
  return (
    1 -
    smoothstep(Math.log(fromM), Math.log(toM), Math.log(Math.max(heightM, 1)))
  );
}

/** Where the city ends, in the fog's frame: x east, z south, metres. */
export interface GroundFogEdge {
  readonly centre: { readonly x: number; readonly z: number };
  readonly halfM: number;
  /**
   * `FOG_EDGE_CELLS` squared, the smallest z first: metres beyond the edge, 0
   * inside.
   */
  readonly data: ArrayLike<number>;
}

/** The scene that draws the wide land around the city, for one of its frames. */
export interface GroundFogLandFrame {
  /** From that scene's world to the fog's frame. */
  readonly nearFromWorld: THREE.Matrix4;
  /** What the city's ground is lit up by there, per channel. */
  readonly lift: THREE.Vector3;
  /** The city's exposure over that scene's. */
  readonly exposureRatio: number;
  /** The drawn land's height over y = 0. */
  readonly height: LandHeight;
  /** How much of the land's relief is drawn, 0 to 1. */
  readonly landDrawn: number;
  readonly atMs: number;
}

export interface GroundFog {
  readonly key: GroundFogKey;
  /** The haze's layer for the city's own scene. */
  readonly near: HazeGroundLayer;
  /** And for the scene with the land around it, in that scene's world. */
  readonly globe: HazeGroundLayer;
  /**
   * The city's edge; undefined: no city is drawn, and no fog. RangeError for a
   * place that is not finite, a half width not above 0 or a map of another size.
   */
  setEdge(edge: GroundFogEdge | undefined): void;
  /**
   * Once a frame, first. The fog is off until `matchLand` in the same frame.
   * `light` is asked only when there is something to light.
   */
  follow(frame: {
    readonly heightM: number;
    readonly light: () => GroundFogLight;
  }): void;
  /** In each frame that draws the land around the city, after `follow`. */
  matchLand(frame: GroundFogLandFrame): void;
  /**
   * Moves the banks on by the time since the last call, a quarter of a second at
   * most; `atMs` is the shown frame's time. It asks for no frame.
   */
  drift(atMs: number): void;
  /** Other heights may be there now; they are read after a short quiet. */
  landChanged(): void;
  /** The scene stands at another place on the Earth: its land is unknown. */
  placeChanged(): void;
  /** How much of the fog the last frame had, 0 to 1. */
  share(): number;
  dispose(): void;
}

export interface GroundFogOptions {
  /** No drift, for a visitor who asked for less motion. */
  readonly still?: boolean | undefined;
  /** `full` by default; `light` is for a device that is too slow for it. */
  readonly quality?: GroundFogQuality | undefined;
}

export function createGroundFog(
  key: GroundFogKey,
  { still = false, quality = 'full' }: GroundFogOptions = {}
): GroundFog {
  const look = GROUND_FOG_LOOKS[key];
  const maps = createFogMaps();
  const air = new THREE.Vector3(0, look.bankHeightM, SOFT_M);
  const mix = new THREE.Vector4(
    look.bankWayM / look.hazeWayM,
    look.hazeHeightM,
    look.cover,
    look.sizeM
  );
  const edge = new THREE.Vector3(0, 0, 1);
  const landSquare = new THREE.Vector3(0, 0, FOG_LAND_HALF_M);
  const time = { value: 0 };
  /** Both scenes of a frame show one fog; only its place and light differ. */
  const shared = {
    fogMaps: { value: maps.texture },
    fogAir: { value: air },
    fogMix: { value: mix },
    fogEdge: { value: edge },
    fogLand: { value: landSquare },
    fogTime: time,
  };
  const glsl = groundFogGlsl(GROUND_FOG_STEPS[quality]);
  const layerIn = (light: THREE.Vector3, from: THREE.Matrix4) => ({
    name: `ground-fog-${quality}`,
    glsl,
    uniforms: {
      ...shared,
      fogLight: { value: light },
      fogFrom: { value: from },
    },
  });
  const cityLight = new THREE.Vector3();
  const nearLight = new THREE.Vector3();
  const globeLight = new THREE.Vector3();
  const globeFrom = new THREE.Matrix4();
  const near = layerIn(nearLight, new THREE.Matrix4());
  const globe = layerIn(globeLight, globeFrom);
  const land = createFogLand((heights, { x, z }) => {
    maps.setLand(heights);
    landSquare.set(x, z, FOG_LAND_HALF_M);
  });
  let driftedAtMs: number | undefined;
  let hasCity = false;
  /** By the camera's height alone. */
  let seen = 0;
  let share = 0;
  const show = (next: number) => {
    share = next;
    air.x = share / look.bankWayM;
  };
  return {
    key,
    near,
    globe,
    setEdge(next) {
      // Off should the new edge be refused.
      hasCity = false;
      if (next === undefined) return;
      const { centre, halfM, data } = next;
      if (![centre.x, centre.z, halfM].every(Number.isFinite) || halfM <= 0) {
        throw new RangeError(
          `the fog's edge needs a place and a half width above 0, got ${centre.x}, ${centre.z}, ${halfM}`
        );
      }
      maps.setEdge(data);
      edge.set(centre.x, centre.z, halfM);
      hasCity = true;
    },
    follow({ heightM, light }) {
      show(0);
      seen = hasCity ? groundFogShareAt(heightM) : 0;
      if (seen === 0) return;
      const now = light();
      nearLight.copy(groundFogLight(now, cityLight));
      mix.z = groundFogCoverAt(look.cover, now);
    },
    matchLand({ nearFromWorld, lift, exposureRatio, height, landDrawn, atMs }) {
      // `seen` is 0 without a city, and from too high up for any fog.
      if (seen > 0) land.follow({ x: edge.x, z: edge.y }, height, atMs);
      show(seen * landDrawn * land.share(atMs));
      nearLight.copy(cityLight).multiply(lift);
      globeLight.copy(nearLight).multiplyScalar(exposureRatio);
      globeFrom.copy(nearFromWorld);
    },
    drift(atMs) {
      if (still) return;
      const seconds = (atMs - (driftedAtMs ?? atMs)) / 1000;
      driftedAtMs = atMs;
      if (seconds > 0) time.value += Math.min(seconds, DRIFT_MAX_STEP_S);
    },
    landChanged: () => land.changed(),
    placeChanged: () => land.forget(),
    share: () => share,
    dispose: () => maps.texture.dispose(),
  };
}
