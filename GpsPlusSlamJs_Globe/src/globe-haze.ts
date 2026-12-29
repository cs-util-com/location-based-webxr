/**
 * The haze over the ground below the hand-over edge: the framework's
 * sky-matched aerial perspective (`AtmosphereHaze`, an `onBeforeCompile`
 * patch of three's fog chunks) on the relief's tiles, its strength
 * following the ground sky's weight. Moved out of the globe lab as a pure
 * refactor.
 *
 * - **One `THREE.Fog` for the whole page**, its near and far planes so far
 *   out that three's stock fog never darkens anything: the fog's presence
 *   decides `USE_FOG` for every material in the scene, so adding or
 *   removing it at the edge would recompile them all. The haze's own
 *   boundary fade is then 0 everywhere and the haze is the physical
 *   extinction alone.
 * - **The strength is the haze's density scale**: the weight times the
 *   scale chosen (`hazeScale`), 0 above the edge, so the look there is
 *   exactly as before.
 * - **The tile sets it is handed** (the relief's, and the globe's own where
 *   an app draws a hazed scene on them), each tile patched on load AFTER
 *   the set's own hooks and the stencil writer, the haze's own rule: its
 *   patch chains the hooks before it.
 * - **It follows the ground sky** (`sync` each frame from its first read on), and
 *   waits in three's stock-fog mode until the first one and while the
 *   strength is 0.
 *
 * @see globe-haze.ts.md
 */
import * as THREE from "three";

import {
  AtmosphereHaze,
  type HazeGround,
  type HazeSource,
  type AtmosphereHazeOptions,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";

/** The fog's planes (m): far enough that the stock fog never starts. */
export const FOG_OUT_OF_REACH_M = 1e12;

/** A tile set whose loaded models the haze patches (3d-tiles-renderer's). */
interface HazeTiles {
  addEventListener(
    type: "load-model",
    listener: (event: { scene: THREE.Object3D }) => void,
  ): void;
}

export interface GlobeHaze {
  /** Patches every mesh `tiles` loads from now on. */
  patch(tiles: HazeTiles): void;
  /** Copies the ground sky's state in (its sun, scale and sky view). */
  sync(atmosphere: HazeSource): void;
  /**
   * The haze's strength: the ground sky's weight times `scale` (the
   * physical extinction's multiplier; 0 turns it off). A no-op when the
   * product is unchanged. RangeError as the framework's for a negative or
   * non-finite product.
   */
  setWeight(weight: number, scale: number): void;
  /**
   * The round ground under the camera (`AtmosphereHaze.setGround`); its
   * values are copied, so the caller may reuse the object.
   */
  setGround(ground: HazeGround): void;
  state(): { synced: boolean; density: number; patched: number };
  dispose(): void;
}

/**
 * The haze for `scene` (it sets `scene.fog` once, for the whole page). Call
 * `patch(tiles)` once per carrier it hazes, `sync(atmosphere)` after the
 * ground sky's first read, each frame, and `setWeight(weight, scale)` every frame.
 * `alongView` compiles in the mean air density along the line of sight in
 * place of the density at the camera's height (`AtmosphereHazeOptions`);
 * off by default; `groundLayer` a low haze over the ground beyond an edge.
 * RangeError as `AtmosphereHaze` for a visibility out of its range.
 */
export function createGlobeHaze(
  scene: THREE.Scene,
  {
    visibilityKm,
    alongView,
    groundLayer,
  }: Pick<AtmosphereHazeOptions, "visibilityKm" | "alongView" | "groundLayer">,
): GlobeHaze {
  const haze = new AtmosphereHaze({
    visibilityKm,
    densityScale: 0,
    alongView: alongView === true,
    groundLayer,
  });
  const fog = new THREE.Fog(
    0x000000,
    FOG_OUT_OF_REACH_M,
    FOG_OUT_OF_REACH_M * 2,
  );
  scene.fog = fog;
  // Density starts at 0: stock fog (out of reach) skips the atmosphere branch
  // without changing a pixel or recompiling shaders.
  haze.setMode("fog");
  let synced = false;
  let density = 0;
  let patched = 0;
  return {
    patch(tiles) {
      tiles.addEventListener("load-model", ({ scene: model }) => {
        patched += haze.applyToObject(model);
      });
    },
    sync(atmosphere) {
      haze.sync({
        sharedUniforms: atmosphere.sharedUniforms,
        visibilityKm: atmosphere.visibilityKm,
      });
      synced = true;
    },
    setWeight(weight, scale) {
      const next = weight * scale;
      if (next !== density) {
        haze.setDensityScale(next);
        haze.setMode(next > 0 ? "atmosphere" : "fog");
        density = next;
      }
    },
    setGround(ground) {
      haze.setGround(ground);
    },
    state() {
      return { synced, density, patched };
    },
    dispose() {
      haze.dispose();
      // Only its own fog: one the page set since stays.
      if (scene.fog === fog) scene.fog = null;
    },
  };
}
