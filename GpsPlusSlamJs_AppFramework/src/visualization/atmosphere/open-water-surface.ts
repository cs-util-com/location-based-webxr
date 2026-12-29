/**
 * The open water of a map as one material: harbour, river, pond and fountain in
 * one mesh, drawn near the camera only if wanted.
 *
 * NOT A CUSTOM SHADER: a `MeshPhysicalMaterial` with water's index of refraction
 * (as in `water-surface-material.ts`), so the sky's mirror image, the sun's
 * glitter, haze and cloud shadows are those of every other lit thing. The patch
 * adds the waves, the wind and the foam of `open-water-waves.ts`. No texture, no
 * render target.
 *
 * The surface is assumed HORIZONTAL (world +y up) and seen from above.
 *
 * @see open-water-surface.ts.md
 */
import * as THREE from 'three';

import { insertAfterAnchor } from '../../utils/chain-shader-patch.js';
import { glslFloat } from '../../utils/glsl-float.js';
import {
  OPEN_WATER,
  openWaterGlsl,
  openWaterWindGlsl,
} from './open-water-waves.js';
import { WATER_SURFACE } from './water-surface-material.js';

/** The geometry's attribute with the size of the water. */
export const WATER_SIZE_ATTRIBUTE = 'waterSize';
/** The geometry's attribute with the distance to the bank, metres. */
export const WATER_SHORE_ATTRIBUTE = 'shoreM';

export interface OpenWaterOptions {
  /**
   * Draw the surface near the camera only, blended over whatever lies below:
   * whole up to `fromM`, gone from `toM` on. The material is transparent then
   * and writes no depth. RangeError unless 0 <= fromM < toM.
   */
  readonly near?: { readonly fromM: number; readonly toM: number };
  /**
   * Foam along the banks: the geometry says how far they are, in the attribute
   * {@link WATER_SHORE_ATTRIBUTE}.
   */
  readonly banks?: boolean;
}

const { foam, roughnessNear, roughnessFoam } = OPEN_WATER;
const f = glslFloat;

const vertexPars = (hasBanks: boolean) => /* glsl */ `
uniform float uWaterTime;
attribute float ${WATER_SIZE_ATTRIBUTE};
varying vec2 vWaterAt;
varying vec3 vWaterHow;
varying vec3 vWaterEye;
${hasBanks ? `attribute float ${WATER_SHORE_ATTRIBUTE};\nvarying float vWaterShore;` : ''}
${openWaterWindGlsl()}`;

/** `vWaterAt` and the time are in the measure of the open sea. */
const vertex = (hasBanks: boolean) => /* glsl */ `
{
  vec3 ground = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float size = ${WATER_SIZE_ATTRIBUTE};
  vWaterAt = ground.xz / size;
  vWaterHow = vec3(size, uWaterTime / sqrt(size), waterWindAt(ground.xz, uWaterTime) * mix(${f(OPEN_WATER.calmest)}, 1.0, size));
  vWaterEye = cameraPosition - ground;
${hasBanks ? `  vWaterShore = ${WATER_SHORE_ATTRIBUTE};` : ''}
}`;

const fragmentPars = (hasBanks: boolean, isNear: boolean) => /* glsl */ `
varying vec2 vWaterAt;
varying vec3 vWaterHow;
varying vec3 vWaterEye;
${hasBanks ? 'varying float vWaterShore;' : ''}
${isNear ? 'uniform vec2 uWaterNear;' : ''}
${openWaterGlsl()}`;

/** Before anything is computed: far water costs its depth test alone. */
const NEAR_DISCARD = /* glsl */ `
float waterFade = 1.0 - smoothstep(uWaterNear.x, uWaterNear.y, waterEyeM);
if (waterFade <= 0.0) discard;`;

const BANK_FOAM = /* glsl */ `
  // Foam at the bank: it comes and goes with the bend and breaks at ripples.
  float reach = ${f(foam.bankM)} * mix(0.3, 1.0, vWaterHow.x) * (0.6 + 0.4 * water.bend.x + water.slope.x);
  waterFoam = max(waterFoam, 1.0 - smoothstep(0.1 * reach, reach, vWaterShore));`;

const start = (hasBanks: boolean, isNear: boolean) => /* glsl */ `
float waterEyeM = length(vWaterEye);${isNear ? NEAR_DISCARD : ''}
vec2 waterDx = dFdx(vWaterAt);
vec2 waterDy = dFdy(vWaterAt);
// The LONGER side of the pixel: all waves fade alike (open-water-waves.ts).
float waterFootprint = sqrt(max(dot(waterDx, waterDx), dot(waterDy, waterDy)));
OpenWater water = openWaterAt(vWaterAt, vWaterHow.y, vWaterHow.z, waterFootprint);
float waterFoam = smoothstep(${f(foam.steep[0])}, ${f(foam.steep[1])}, water.crest);
{${hasBanks ? BANK_FOAM : ''}
  waterFoam *= ${f(foam.most)} * water.lace * clamp(1.0 - waterFootprint * vWaterHow.x * ${f(1 / foam.goneM)}, 0.0, 1.0);
}`;

const colour = (isNear: boolean) => /* glsl */ `
// Ruffled water is darker: what is left to see of the waves from high above.
diffuseColor.rgb *= ${f(1 + OPEN_WATER.wind.shade)} - ${f(OPEN_WATER.wind.shade)} * vWaterHow.z;
diffuseColor.rgb *= max(0.0, 1.0 + ${f(OPEN_WATER.relief.gain)} * dot(water.relief, vec2(${OPEN_WATER.relief.toward.map(f).join(', ')})));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${foam.colour.map(f).join(', ')}), waterFoam);
${isNear ? 'diffuseColor.a *= waterFade;' : ''}`;

/** What faded is roughness: the slopes' variance adds to GGX's alpha squared. */
const ROUGHNESS = /* glsl */ `
roughnessFactor = mix(sqrt(sqrt(${f(roughnessNear ** 4)} + water.lost)), ${f(roughnessFoam)}, waterFoam);`;

const NORMAL = /* glsl */ `
{
  // Of the waves too small to see, those turned to the viewer show the most.
  vec2 lean = 0.5 * water.lost * vWaterEye.xz / max(vWaterEye.y, 0.12 * waterEyeM);
  normal = normalize((viewMatrix * vec4(lean.x - water.slope.x, 1.0, lean.y - water.slope.y, 0.0)).xyz);
}`;

/** The material of a map's open water, and its clock. */
export class OpenWaterSurface {
  readonly material: THREE.MeshPhysicalMaterial;
  /** Shared by every program compiled from the material. */
  readonly uniforms = {
    uWaterTime: { value: 0 },
    /** Read only with `near`. */
    uWaterNear: { value: new THREE.Vector2(0, 1) },
  };

  constructor({ near, banks = false }: OpenWaterOptions = {}) {
    this.material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(...WATER_SURFACE.tint),
      roughness: roughnessNear,
      metalness: 0,
      ior: WATER_SURFACE.ior,
    });
    this.material.name = 'open-water';
    const isNear = near !== undefined;
    if (isNear) {
      const { fromM, toM } = near;
      if (!(fromM >= 0 && toM > fromM && Number.isFinite(toM))) {
        throw new RangeError('near water needs 0 <= fromM < toM');
      }
      this.uniforms.uWaterNear.value.set(fromM, toM);
      this.material.transparent = true;
      this.material.depthWrite = false;
    }
    const { uniforms } = this;
    this.material.onBeforeCompile = (shader) => {
      const patch = (
        stage: 'vertexShader' | 'fragmentShader',
        chunk: string,
        code: string
      ) => {
        shader[stage] = insertAfterAnchor(
          shader[stage],
          `#include <${chunk}>`,
          code,
          `open water: the ${stage}`
        );
      };
      patch('vertexShader', 'common', vertexPars(banks));
      patch('vertexShader', 'project_vertex', vertex(banks));
      patch('fragmentShader', 'common', fragmentPars(banks, isNear));
      patch('fragmentShader', 'clipping_planes_fragment', start(banks, isNear));
      patch('fragmentShader', 'color_fragment', colour(isNear));
      patch('fragmentShader', 'roughnessmap_fragment', ROUGHNESS);
      patch('fragmentShader', 'normal_fragment_maps', NORMAL);
      shader.uniforms['uWaterTime'] = uniforms.uWaterTime;
      if (isNear) shader.uniforms['uWaterNear'] = uniforms.uWaterNear;
    };
    // three shares programs between materials whose patch has equal source, and
    // this closure's source is the same for every option.
    const key = `open-water${banks ? '|banks' : ''}${isNear ? '|near' : ''}`;
    this.material.customProgramCacheKey = () => key;
  }

  /**
   * Advance the waves by `seconds` (>= 0). No GPU work. The clock is never
   * rebased: after a day of it the shortest waves of a pond step by about a
   * tenth of a radian.
   */
  update(seconds: number): void {
    if (!(Number.isFinite(seconds) && seconds >= 0)) {
      throw new RangeError(
        `seconds must be a finite number >= 0, got ${seconds}`
      );
    }
    this.uniforms.uWaterTime.value += seconds;
  }

  dispose(): void {
    this.material.dispose();
  }
}
