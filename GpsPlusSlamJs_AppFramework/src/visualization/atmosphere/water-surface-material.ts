/**
 * The lightweight water surface.
 *
 * NOT A CUSTOM SHADER. A `MeshPhysicalMaterial` with water's index of
 * refraction (Schlick F0 0.02) gets the sky reflection from
 * `scene.environment`, the sun glint from the directional light's GGX lobe,
 * and the atmosphere haze like any other lit material; the patch only adds
 * what three lacks: two layers of scrolling procedural wave normals, and a
 * distance fade that moves the normals' variance into roughness so the far
 * surface does not shimmer. No texture, no render target, no reflection pass.
 *
 * Every GLSL number comes from {@link WATER_SURFACE}, and the TS twins
 * (`waterSlope`, `waterNormal`, the distance terms) are what the tests check.
 *
 * The surface is assumed HORIZONTAL (world +y up): lakes, rivers, harbours.
 * NOT supported: instanced or batched meshes (the world position skips
 * `instanceMatrix`, so every instance repeats one wave pattern) and
 * double-sided water (the normal is always the upper side's).
 *
 * @see water-surface-material.ts.md
 */
import * as THREE from 'three';

import { insertAfterAnchor } from '../../utils/chain-shader-patch.js';
import { glslFloat } from '../../utils/glsl-float.js';
import { smoothstep } from '../../utils/smoothstep.js';
import {
  buildWaterPolish,
  configureWaterPolishUniforms,
  createWaterPolishUniforms,
  normalizeWaterPolish,
  WATER_POLISH_SWITCHES,
  type WaterPolishFlags,
  type WaterPolishParams,
  type WaterPolishSwitch,
  type WaterPolishUniforms,
} from './water-polish.js';

const GRAVITY = 9.81;

/** Deep-water phase speed, m/s: c = √(gλ / 2π). */
function deepWaterSpeed(wavelengthM: number): number {
  return Math.sqrt((GRAVITY * wavelengthM) / (2 * Math.PI));
}

interface WaveSpec {
  /** Travel direction, degrees clockwise from +x toward +z. */
  readonly directionDeg: number;
  readonly wavelengthM: number;
  readonly amplitudeM: number;
  readonly phase: number;
}

function wave(spec: WaveSpec) {
  return { ...spec, speedMps: deepWaterSpeed(spec.wavelengthM) } as const;
}

/**
 * The water's constants. Two layers of three waves (a wind sea and a cross
 * sea ~75° apart); steepest possible slope Σ A·k ≈ 0.16, a calm lake.
 * Wavelengths are sized for the city view (tens to hundreds of metres from
 * the camera); a closer camera would want a shorter set.
 */
export const WATER_SURFACE = {
  ior: 1.333,
  /** Constant depth tint (linear RGB): deep green-blue. */
  tint: [0.02, 0.07, 0.08] as const,
  /**
   * Above three's physical-lighting floor (0.0525, `lights_physical_fragment`),
   * so the TS twin says what the GPU draws (0.04 would be clamped by three).
   */
  roughnessNear: 0.06,
  roughnessFar: 0.22,
  /** Roughness ramps from near to far over this camera distance, m. */
  roughnessRampM: [60, 900] as const,
  /**
   * Per-wave anti-aliasing: a wave fades out as its phase changes by
   * [start, end] radians across one pixel (`fwidth` in the shader). Nyquist
   * is π; fading from 0.8 (≈ 8 px per wavelength) keeps the fade ahead of
   * the shimmer. A single distance fade for all six waves leaves the 3.3 m
   * wave shimmering at 200-300 m.
   */
  aliasFadeRad: [0.8, 1.6] as const,
  waves: [
    wave({ directionDeg: 20, wavelengthM: 21, amplitudeM: 0.105, phase: 0.0 }),
    wave({ directionDeg: 35, wavelengthM: 10, amplitudeM: 0.045, phase: 1.3 }),
    wave({ directionDeg: 10, wavelengthM: 5, amplitudeM: 0.018, phase: 2.9 }),
    wave({ directionDeg: 95, wavelengthM: 16, amplitudeM: 0.075, phase: 0.7 }),
    wave({ directionDeg: 110, wavelengthM: 7, amplitudeM: 0.027, phase: 4.1 }),
    wave({
      directionDeg: 80,
      wavelengthM: 3.3,
      amplitudeM: 0.0105,
      phase: 5.6,
    }),
  ],
} as const;

/**
 * How much of a wave of wavenumber `k` survives the anti-aliasing fade when
 * one pixel spans `footprintM` metres of water (1 = all, 0 = none). The
 * shader measures the phase change per pixel with `fwidth`; k · footprint is
 * its twin.
 */
export function waterWaveFade(k: number, footprintM: number): number {
  const [start, end] = WATER_SURFACE.aliasFadeRad;
  return 1 - smoothstep(start, end, k * footprintM);
}

/**
 * Surface slope (∂h/∂x, ∂h/∂z) at world (x, z) and time t, s. With a pixel
 * footprint (m), each wave is faded as the shader fades it.
 */
export function waterSlope(
  x: number,
  z: number,
  t: number,
  footprintM = 0
): [number, number] {
  let sx = 0;
  let sz = 0;
  for (const w of WATER_SURFACE.waves) {
    const k = (2 * Math.PI) / w.wavelengthM;
    const fade = footprintM > 0 ? waterWaveFade(k, footprintM) : 1;
    if (fade === 0) continue;
    const a = (w.directionDeg * Math.PI) / 180;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const c =
      fade *
      w.amplitudeM *
      k *
      Math.cos(k * (dx * x + dz * z) - k * w.speedMps * t + w.phase);
    sx += c * dx;
    sz += c * dz;
  }
  return [sx, sz];
}

/**
 * The slope of water of wave size `size` (0 to 1, `WaterSurfaceOptions.sized`):
 * the same waves `size` times as long, in the rhythm waves of that length have
 * in nature, and calmer the smaller the water is. 1 is `waterSlope`.
 */
export function waterSlopeOfSize(
  x: number,
  z: number,
  t: number,
  size: number
): [number, number] {
  const [sx, sz] = waterSlope(x / size, z / size, t / Math.sqrt(size));
  const calm = waterCalm(size);
  return [sx * calm, sz * calm];
}

/** How steep the waves of a size are, as a share of the open water's. */
const waterCalm = (size: number): number => 0.5 + 0.5 * size;

/** Unit surface normal at world (x, z) and time t. */
export function waterNormal(
  x: number,
  z: number,
  t: number
): [number, number, number] {
  const [sx, sz] = waterSlope(x, z, t);
  const length = Math.hypot(sx, 1, sz);
  return [-sx / length, 1 / length, -sz / length];
}

/**
 * Roughness by distance: the lost wave detail reappears as blur. With the
 * polish's `lostVariance` on, the ramp is HELD at `roughnessNear`: that
 * trick adds the lost variance to the specular α² itself, so the ramp on
 * top would count the far water's lost detail twice.
 */
export function waterRoughnessAtDistance(
  distanceM: number,
  polish: WaterPolishFlags = {}
): number {
  const { roughnessNear, roughnessFar, roughnessRampM } = WATER_SURFACE;
  if (normalizeWaterPolish(polish).lostVariance) return roughnessNear;
  const t = smoothstep(roughnessRampM[0], roughnessRampM[1], distanceM);
  return roughnessNear + (roughnessFar - roughnessNear) * t;
}

function wavesGlsl(): string {
  return WATER_SURFACE.waves
    .map((w) => {
      const k = (2 * Math.PI) / w.wavelengthM;
      const a = (w.directionDeg * Math.PI) / 180;
      return `  waterWave(p, t, vec2(${glslFloat(Math.cos(a))}, ${glslFloat(Math.sin(a))}), ${glslFloat(k)}, ${glslFloat(w.amplitudeM * k)}, ${glslFloat(k * w.speedMps)}, ${glslFloat(w.phase)}, slope);`;
    })
    .join('\n');
}

const S = WATER_SURFACE;

/** What the error for a missing anchor names. */
const VERTEX_WHERE = 'water surface: the vertex shader';
const FRAGMENT_WHERE = 'water surface: the fragment shader';

const VERTEX_PARS = /* glsl */ `
varying vec2 vWaterWorldXZ;`;

const VERTEX = /* glsl */ `
vWaterWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
uniform float uWaterTime;
varying vec2 vWaterWorldXZ;`;

/** The built-in six waves' `waterSlopeAt`. */
const BUILT_IN_SLOPE = /* glsl */ `// One travelling wave's slope: A·k·cos(k(d·p) − ωt + φ) along its direction,
// faded as its phase change per pixel nears aliasing (twin: waterWaveFade).
void waterWave(vec2 p, float t, vec2 d, float k, float ak, float w, float phase, inout vec2 slope) {
  float fade = 1.0 - smoothstep(${glslFloat(S.aliasFadeRad[0])}, ${glslFloat(S.aliasFadeRad[1])}, fwidth(k * dot(d, p)));
  slope += fade * ak * cos(k * dot(d, p) - w * t + phase) * d;
}
vec2 waterSlopeAt(vec2 p, float t) {
  vec2 slope = vec2(0.0);
${wavesGlsl()}
  return slope;
}`;

const ROUGHNESS = /* glsl */ `
float waterDistance = length(vViewPosition);
float waterFar = smoothstep(${glslFloat(S.roughnessRampM[0])}, ${glslFloat(S.roughnessRampM[1])}, waterDistance);
roughnessFactor = max(roughnessFactor, mix(${glslFloat(S.roughnessNear)}, ${glslFloat(S.roughnessFar)}, waterFar));`;

/**
 * The roughness patch with the polish's `lostVariance` on: the ramp held at
 * `roughnessNear` (twin: `waterRoughnessAtDistance(d, { lostVariance })`),
 * because the trick's own α² term replaces it.
 */
const ROUGHNESS_HELD = /* glsl */ `
roughnessFactor = max(roughnessFactor, ${glslFloat(S.roughnessNear)});`;

/** Twin: `waterSlopeOfSize`. */
const SIZED_SLOPE = /* glsl */ `(0.5 + 0.5 * vWaterSize) * waterSlopeAt(vWaterWorldXZ / vWaterSize, uWaterTime / sqrt(vWaterSize))`;

/** The normal patch; `before` runs first in its block (the polish's fields). */
const normalPatch = (before: string, isSized: boolean) => /* glsl */ `
{
${before ? `${before}\n` : ''}  vec2 waterSlope = ${isSized ? SIZED_SLOPE : 'waterSlopeAt(vWaterWorldXZ, uWaterTime)'};
  vec3 waterNormalWorld = normalize(vec3(-waterSlope.x, 1.0, -waterSlope.y));
  normal = normalize((viewMatrix * vec4(waterNormalWorld, 0.0)).xyz);
}`;

/** The surface fades out over these distances from the camera, metres. */
interface WaterNearRange {
  readonly fromM: number;
  readonly toM: number;
}

/** Before anything is computed: far water costs its depth test alone. */
const NEAR_DISCARD = /* glsl */ `
float waterFade = 1.0 - smoothstep(uWaterNear.x, uWaterNear.y, length(vViewPosition));
if (waterFade <= 0.0) discard;`;

const NEAR_FADE = /* glsl */ `
diffuseColor.a *= waterFade;`;

/** The geometry's attribute of `WaterSurfaceOptions.sized`. */
export const WATER_SIZE_ATTRIBUTE = 'waterSize';

const SIZED_VERTEX_PARS = `${VERTEX_PARS}
attribute float ${WATER_SIZE_ATTRIBUTE};
varying float vWaterSize;`;

const SIZED_VERTEX = `${VERTEX}
vWaterSize = ${WATER_SIZE_ATTRIBUTE};`;

/** Code after an anchor of the fragment shader, by option. */
const SIZED_FRAGMENT = [
  ['#include <common>', '\nvarying float vWaterSize;'],
] as const;
const NEAR_FRAGMENT = [
  ['#include <common>', '\nuniform vec2 uWaterNear;'],
  ['#include <clipping_planes_fragment>', NEAR_DISCARD],
  ['#include <color_fragment>', NEAR_FADE],
] as const;

export interface WaterSurfaceOptions {
  /**
   * Draw the surface near the camera only, blended over whatever lies below:
   * whole up to `fromM`, gone from `toM` on. The material is transparent then
   * and writes no depth. RangeError unless 0 <= fromM < toM.
   */
  readonly near?: WaterNearRange;
  /**
   * The geometry says how large the waves are: the attribute
   * {@link WATER_SIZE_ATTRIBUTE}, over 0 and up to 1, the same on all of one
   * body of water (`waterSlopeOfSize`). Not with the polish, whose terms know
   * one set of waves: RangeError.
   */
  readonly sized?: boolean;
  /** Depth tint, linear RGB. Default {@link WATER_SURFACE}.tint. */
  readonly tint?: THREE.Color;
  /**
   * GLSL that defines `vec2 waterSlopeAt(vec2 p, float t)` (world x/z in
   * metres, seconds), REPLACING the six built-in waves: the look-dev page's
   * water candidates. It may declare its own helpers. Default: the built-in
   * waves, whose TS twins the tests check; a custom slope has no twin here.
   */
  readonly slopeGlsl?: string;
  /**
   * The water polish's switches (`water-polish.ts`), each off unless named
   * true. With every switch off the shader, program key and uniforms are
   * exactly the unpolished water's.
   */
  readonly polish?: WaterPolishFlags;
}

/** What `sized` and `near` add to the shader and to its key. */
function variantOf({ sized, near }: WaterSurfaceOptions) {
  return {
    fragmentExtras: [
      ...(sized === true ? SIZED_FRAGMENT : []),
      ...(near === undefined ? [] : NEAR_FRAGMENT),
    ],
    vertexPars: sized === true ? SIZED_VERTEX_PARS : VERTEX_PARS,
    vertex: sized === true ? SIZED_VERTEX : VERTEX,
    keySuffix: `${sized === true ? '|sized' : ''}${near ? '|near' : ''}`,
  };
}

/** A custom slope must define the function the normal patch calls. */
const DEFINES_SLOPE = /\bvec2\s+waterSlopeAt\s*\(/;

/** The water material and its clock. */
export class WaterSurface {
  readonly material: THREE.MeshPhysicalMaterial;
  /** Shared by every program compiled from the material. */
  readonly uniforms = {
    uWaterTime: { value: 0 },
    /** Read only with `near`. */
    uWaterNear: { value: new THREE.Vector2(0, 1) },
  };
  /** The polish's switches, every one named (see `water-polish.ts`). */
  readonly polish: Readonly<Record<WaterPolishSwitch, boolean>>;
  /**
   * The polish's constants as uniforms, bound only while a switch is on;
   * change them with {@link configurePolish}.
   */
  readonly polishUniforms: WaterPolishUniforms = createWaterPolishUniforms();

  constructor(options: WaterSurfaceOptions = {}) {
    const slopeGlsl = options.slopeGlsl ?? BUILT_IN_SLOPE;
    if (!DEFINES_SLOPE.test(slopeGlsl)) {
      throw new RangeError(
        'water slopeGlsl must define vec2 waterSlopeAt(vec2 p, float t)'
      );
    }
    this.polish = normalizeWaterPolish(options.polish);
    const polish = buildWaterPolish(this.polish);
    // Hooked now, so a wave set the per-wave tricks cannot hook is refused
    // here rather than at the first compile.
    const polishedSlope = polish.slope(slopeGlsl);
    const tint = options.tint ?? new THREE.Color(...S.tint);
    if (![tint.r, tint.g, tint.b].every(Number.isFinite)) {
      throw new RangeError('water tint must be a finite colour');
    }
    this.material = new THREE.MeshPhysicalMaterial({
      color: tint,
      roughness: S.roughnessNear,
      metalness: 0,
      ior: S.ior,
    });
    this.material.name = 'water-surface';
    const { near } = options;
    const isSized = options.sized === true;
    if (isSized && polish.active) {
      throw new RangeError('sized water has no polish');
    }
    this.fadeOver(near);
    const { fragmentExtras, vertexPars, vertex, keySuffix } =
      variantOf(options);
    const uniforms = this.uniforms;
    const polishUniforms = this.polishUniforms;
    const heldRamp = this.polish.lostVariance;
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = insertAfterAnchor(
        shader.vertexShader,
        '#include <common>',
        vertexPars,
        VERTEX_WHERE
      );
      shader.vertexShader = insertAfterAnchor(
        shader.vertexShader,
        '#include <project_vertex>',
        vertex,
        VERTEX_WHERE
      );
      shader.fragmentShader = insertAfterAnchor(
        shader.fragmentShader,
        '#include <common>',
        polish.active
          ? `${FRAGMENT_DECLARATIONS}\n${polish.declarations}\n${polishedSlope}`
          : `${FRAGMENT_DECLARATIONS}\n${slopeGlsl}`,
        FRAGMENT_WHERE
      );
      for (const [anchor, code] of fragmentExtras) {
        shader.fragmentShader = insertAfterAnchor(
          shader.fragmentShader,
          anchor,
          code,
          FRAGMENT_WHERE
        );
      }
      shader.fragmentShader = insertAfterAnchor(
        shader.fragmentShader,
        '#include <roughnessmap_fragment>',
        heldRamp ? ROUGHNESS_HELD : ROUGHNESS,
        FRAGMENT_WHERE
      );
      shader.fragmentShader = insertAfterAnchor(
        shader.fragmentShader,
        '#include <normal_fragment_maps>',
        normalPatch(polish.beforeSlope, isSized),
        FRAGMENT_WHERE
      );
      if (polish.afterMaterial) {
        shader.fragmentShader = insertAfterAnchor(
          shader.fragmentShader,
          '#include <lights_physical_fragment>',
          polish.afterMaterial,
          FRAGMENT_WHERE
        );
      }
      if (polish.afterLightingPars) {
        shader.fragmentShader = insertAfterAnchor(
          shader.fragmentShader,
          '#include <lights_physical_pars_fragment>',
          polish.afterLightingPars,
          FRAGMENT_WHERE
        );
      }
      shader.uniforms['uWaterTime'] = uniforms.uWaterTime;
      if (near) shader.uniforms['uWaterNear'] = uniforms.uWaterNear;
      if (polish.active) Object.assign(shader.uniforms, polishUniforms);
    };
    // ONE PROGRAM PER SLOPE: three shares programs between materials whose
    // onBeforeCompile source is equal, and this closure's source is the same
    // for every slope. The haze chains after this key.
    // The polish's switches join the key only when one is on, so the
    // unpolished water keeps its key (and its program).
    const on = WATER_POLISH_SWITCHES.filter((name) => this.polish[name]);
    const key = `water-surface|${options.slopeGlsl ?? 'built-in'}${on.length ? `|polish:${on.join(',')}` : ''}${keySuffix}`;
    this.material.customProgramCacheKey = () => key;
  }

  /** Sets the range the surface fades over and what blending asks for. */
  private fadeOver(near: WaterNearRange | undefined): void {
    if (near === undefined) return;
    const { fromM, toM } = near;
    if (!(fromM >= 0 && toM > fromM && Number.isFinite(toM))) {
      throw new RangeError('near water needs 0 <= fromM < toM');
    }
    this.uniforms.uWaterNear.value.set(fromM, toM);
    this.material.transparent = true;
    this.material.depthWrite = false;
  }

  /**
   * Change the polish's constants (any subset of {@link WaterPolishParams});
   * no recompile. RangeError for `values` that is not an object, an unknown
   * name or a value out of range, and then nothing changes.
   */
  configurePolish(values: Partial<WaterPolishParams>): void {
    configureWaterPolishUniforms(this.polishUniforms, values);
  }

  /**
   * Advance the waves by `seconds` (≥ 0). No GPU work. The clock is never
   * rebased: in float32 the fastest wave's phase loses ~0.03 rad of
   * precision after a day and ~0.25 rad after a week (a visible stutter), so
   * an always-on page should create a new surface daily. Fine for the
   * look-dev page and for demos.
   */
  update(seconds: number): void {
    if (!(Number.isFinite(seconds) && seconds >= 0)) {
      throw new RangeError(
        `seconds must be a finite number ≥ 0, got ${seconds}`
      );
    }
    this.uniforms.uWaterTime.value += seconds;
  }

  dispose(): void {
    this.material.dispose();
  }
}
