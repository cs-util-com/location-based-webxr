/**
 * A low layer of haze over the ground beyond an edge, for the distance haze
 * (`AtmosphereHazeOptions.groundLayer`): a drawn city ends somewhere, and a
 * haze that begins there hides the end. A few instructions and one lookup in
 * the haze's own shader and no draw call. It takes the haze's colour, or a look
 * of the app's own ({@link HazeGroundLayerLook}).
 *
 * The edge is a map of distances (metres beyond it, 0 inside) over a square of
 * the layer's own frame, x east and z south, y the height over the ground at
 * its origin. A second scene in the same frame has its own layer on the same
 * map, with the matrix from its world.
 *
 * @see haze-ground-layer.ts.md
 */
import * as THREE from 'three';

import { glslFloat } from '../../utils/glsl-float.js';
import { smoothstep } from '../../utils/smoothstep.js';

/** For the drop of the round Earth under the layer's flat frame. */
const EARTH_RADIUS_M = 6_371_000;
/** Below this many scale heights the mean density is that of one height. */
const LEVEL_SHARE = 1e-3;
/** A way this steep has no edge to speak of; the whole of it counts. */
const LEAST_FLAT = 1e-3;

/** The layer's air. */
export interface HazeGroundLayerAir {
  /** Extinction at the ground, per metre; 0 switches the layer off. */
  readonly densityPerM: number;
  /** The height over which it thins by e, metres. */
  readonly heightM: number;
  /** It is whole from this far beyond the edge, metres. */
  readonly softM: number;
}

/** A point seen through the layer. */
export interface HazeGroundLayerView {
  /** How far beyond the edge it lies, metres. */
  readonly beyondM: number;
  /** The way from the eye to it, metres. */
  readonly wayM: number;
  /** The part of the unit way that points up, -1 to 1. */
  readonly up: number;
  /** Its height over the layer's ground, metres. */
  readonly heightM: number;
}

/** RangeError unless finite, with a density from 0 and lengths above 0. */
function checkAir({ densityPerM, heightM, softM }: HazeGroundLayerAir): void {
  const finite = [densityPerM, heightM, softM].every(Number.isFinite);
  if (finite && densityPerM >= 0 && heightM > 0 && softM > 0) return;
  throw new RangeError(
    `the ground haze needs a density from 0 and lengths above 0, got ${densityPerM}, ${heightM}, ${softM}`
  );
}

/** What rounding may add to the up part of a unit way. */
const UNIT_SLACK = 1e-6;

/** RangeError unless finite, with a way from 0 and `up` of a unit way. */
function checkView({ beyondM, wayM, up, heightM }: HazeGroundLayerView): void {
  const finite = [beyondM, wayM, up, heightM].every(Number.isFinite);
  if (finite && wayM >= 0 && Math.abs(up) <= 1 + UNIT_SLACK) return;
  throw new RangeError(
    `the ground haze needs a way from 0 whose part up is -1 to 1, got ${beyondM}, ${wayM}, ${up}, ${heightM}`
  );
}

/**
 * The layer's optical depth before a point: its density summed over the part
 * of the way beyond the edge. The twin of the GLSL `atmLayerDepth`.
 * RangeError for an air `setAir` refuses and for a view that is not finite,
 * has a way below 0 or an `up` outside -1 to 1; inside the edge it is 0.
 */
export function hazeGroundLayerDepth(
  view: HazeGroundLayerView,
  air: HazeGroundLayerAir
): number {
  checkAir(air);
  checkView(view);
  const { beyondM, wayM, up } = view;
  if (beyondM <= 0) return 0;
  const flat = Math.sqrt(Math.max(0, 1 - up * up));
  const runM = Math.min(wayM, beyondM / Math.max(flat, LEAST_FLAT));
  const near = Math.max(0, view.heightM);
  const far = Math.max(0, view.heightM - up * runM);
  const rise = Math.abs(far - near) / air.heightM;
  const mean = rise < LEVEL_SHARE ? 1 : (1 - Math.exp(-rise)) / rise;
  return (
    air.densityPerM *
    runM *
    Math.exp(-Math.min(near, far) / air.heightM) *
    mean *
    smoothstep(0, air.softM, beyondM)
  );
}

/** Declarations; `atmLayerKeep(eye, dir, way)` is in the scene's world. */
export const HAZE_GROUND_LAYER_GLSL = /* glsl */ `
uniform sampler2D atmLayerMap;
uniform vec3 atmLayerSquare;
uniform vec3 atmLayerAir;
uniform mat4 atmLayerFrom;
float atmLayerBeyond(vec2 at) {
  vec2 place = (at - atmLayerSquare.xy) / (2.0 * atmLayerSquare.z) + 0.5;
  vec2 inside = clamp(place, 0.0, 1.0);
  return texture2D(atmLayerMap, inside).r + length(place - inside) * 2.0 * atmLayerSquare.z;
}
float atmLayerDepth(float beyond, float way, float up, float height) {
  float run = min(way, beyond / max(sqrt(max(0.0, 1.0 - up * up)), ${glslFloat(LEAST_FLAT)}));
  float near = max(0.0, height);
  float far = max(0.0, height - up * run);
  float rise = abs(far - near) / atmLayerAir.y;
  float mean = rise < ${glslFloat(LEVEL_SHARE)} ? 1.0 : (1.0 - exp(-rise)) / rise;
  return atmLayerAir.x * run * exp(-min(near, far) / atmLayerAir.y) * mean * smoothstep(0.0, atmLayerAir.z, beyond);
}
float atmLayerKeep(vec3 eye, vec3 dir, float way) {
  if (atmLayerAir.x <= 0.0) return 1.0;
  vec3 at = (atmLayerFrom * vec4(eye + dir * way, 1.0)).xyz;
  float beyond = atmLayerBeyond(at.xz);
  if (beyond <= 0.0) return 1.0;
  float height = at.y + dot(at.xz, at.xz) / ${glslFloat(2 * EARTH_RADIUS_M)};
  return exp(-atmLayerDepth(beyond, way, (mat3(atmLayerFrom) * dir).y, height));
}`;

/** The layer's uniforms, shared by every material of its haze. */
interface HazeGroundLayerUniforms {
  readonly atmLayerMap: { value: THREE.Texture };
  /** Centre x and z and half width of the map, metres. */
  readonly atmLayerSquare: { readonly value: THREE.Vector3 };
  /** Density, scale height, softness ({@link HazeGroundLayerAir}). */
  readonly atmLayerAir: { readonly value: THREE.Vector3 };
  /** From the scene's world to the layer's frame. */
  readonly atmLayerFrom: { readonly value: THREE.Matrix4 };
}

/**
 * What the app draws in the layer's place: under the air, on the lit surface.
 * `glsl` declares
 * `vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land)`,
 * scene-linear, `eye` and `dir` in the scene's world, `land` 0 on water. The
 * layer's uniforms and `atmLayerBeyond` are declared before it.
 */
export interface HazeGroundLayerLook {
  /** Names the program; two looks of one name share one. */
  readonly name: string;
  readonly glsl: string;
  readonly uniforms: Readonly<Record<string, THREE.IUniform>>;
}

export interface HazeGroundLayer {
  readonly look?: HazeGroundLayerLook | undefined;
  readonly uniforms: HazeGroundLayerUniforms;
  /** RangeError unless finite, with a density from 0 and lengths above 0. */
  setAir(air: HazeGroundLayerAir): void;
  /** Where the map lies. RangeError unless finite, the half width above 0. */
  setSquare(
    centre: { readonly x: number; readonly z: number },
    halfM: number
  ): void;
}

/**
 * A layer that is off until `setAir`, on `map`: red is the metres beyond the
 * edge, its first row the smallest z, linearly filtered and clamped by the
 * caller. The map stays the caller's to dispose. With a `look` that is drawn.
 */
export function createHazeGroundLayer(
  map: THREE.Texture,
  look?: HazeGroundLayerLook
): HazeGroundLayer {
  const uniforms: HazeGroundLayerUniforms = {
    atmLayerMap: { value: map },
    atmLayerSquare: { value: new THREE.Vector3(0, 0, 1) },
    atmLayerAir: { value: new THREE.Vector3(0, 1, 1) },
    atmLayerFrom: { value: new THREE.Matrix4() },
  };
  return {
    look,
    uniforms,
    setAir(air) {
      checkAir(air);
      const { densityPerM, heightM, softM } = air;
      uniforms.atmLayerAir.value.set(densityPerM, heightM, softM);
    },
    setSquare({ x, z }, halfM) {
      if (![x, z, halfM].every(Number.isFinite) || halfM <= 0) {
        throw new RangeError(
          `the ground haze's map needs a place and a half width above 0, got ${x}, ${z}, ${halfM}`
        );
      }
      uniforms.atmLayerSquare.value.set(x, z, halfM);
    },
  };
}
