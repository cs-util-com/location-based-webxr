/**
 * The painted ground: a shader patch that mottles a lit ground material's
 * colour with world-anchored value noise and can exaggerate its relief
 * toward the sun, plus the CPU mirror that specifies what it draws.
 *
 * WHY A PATCH AND NOT A MATERIAL. The ground already carries other hooks (a
 * height displacement, a slope treatment). The patch chains onto them:
 * the earlier `onBeforeCompile` runs first, then the paint inserts its code
 * at three.js chunk anchors, and the program cache key keeps the earlier
 * key with `|ground-paint` added. A missing anchor throws at compile, so a
 * three.js update that renames a chunk cannot drop the paint silently.
 *
 * THE MOTTLE. Up to three octaves of the shared periodic hash noise
 * (hash-noise.ts), cells of `largeCellM` (128 m by default), 4 m and
 * 0.5 m, weighted 0.5 / 0.3 / 0.2 and renormalised over the octaves in
 * use, so the colour stays within 1 plus or minus the amplitude. Each
 * octave fades to its mean by its own cell against the pixel's footprint
 * (the shared octave fade), so fine octaves never shimmer in the distance.
 *
 * THE NOISE PLANE. The noise is sampled at the scene position plus an
 * offset, `p = (x + offE, -z + offN)` (scene x is east, z is minus north).
 * The offset is the scene origin's position in the session's FIRST local
 * frame, reduced modulo {@link PAINT_PERIOD_M}. A re-anchored scene then
 * samples the same plane, up to the difference between the two frames'
 * own longitude scales; the noise is periodic in exactly that period, so
 * the reduction has no seam.
 *
 * THE SUN TERM. A soft Lambert shade of the ground normal divided by the
 * shade of flat ground, capped at {@link GROUND_PAINT}.sunMaxGain and faded
 * in as the sun rises from the horizon to 10 degrees. Flat ground gives
 * exactly 1 at every sun height, so the term only exaggerates slopes. Its
 * weight starts at 0.
 *
 * @see ground-paint.ts.md
 */
import * as THREE from 'three';

import { glslFloat } from '../utils/glsl-float.js';
import { smoothstep } from '../utils/smoothstep.js';
import {
  hashNoiseFadeGlsl,
  hashNoiseGlsl,
  hashNoisePeriodic,
  hashNoisePeriodicGlsl,
  octaveFade,
} from './hash-noise.js';

/**
 * The noise plane's period in metres. A power of two, so GLSL's `mod` is
 * exact and every allowed large cell divides it.
 */
export const PAINT_PERIOD_M = 8192;

/** The painted ground's constants and defaults. */
export const GROUND_PAINT = {
  /** Default mottle amplitude: the colour stays within 1 +- this. */
  amplitude: 0.1,
  /** Default number of octaves in use, largest first. */
  octaves: 3,
  /** Default cell of the largest octave, metres. */
  largeCellM: 128,
  /** The cells of the two finer octaves, metres. */
  fineCellsM: [4, 0.5],
  /** Octave weights, largest cell first, renormalised over those in use. */
  octaveWeights: [0.5, 0.3, 0.2],
  /** Default weight of the sun term (0: off). */
  sunWeight: 0,
  /** The shade's softness: a face turned this far from the sun still gets light. */
  sunSoftness: 0.25,
  /** The sun term's cap on brightening. */
  sunMaxGain: 1.5,
  /** The sun height (sin of 10 degrees) from which the sun term is whole. */
  sunFadeHeight: Math.sin((10 * Math.PI) / 180),
} as const;

/** The settings `configureGroundPaint` accepts. */
export type GroundPaintSettings = {
  /** Paint on or off; off draws exactly the unpainted colour. */
  on?: boolean;
  /** Mottle amplitude in [0, 0.5]. */
  amplitude?: number;
  /** Octaves in use, an integer 1 to 3. */
  octaves?: number;
  /** The largest cell, a power of two in [8, 8192] metres. */
  largeCellM?: number;
  /** Weight of the sun term in [0, 1]. */
  sunWeight?: number;
};

/** The patch's uniforms; shared with the program, so writes reach the GPU. */
export type GroundPaintUniforms = {
  uPaint: { value: number };
  uPaintOffset: { value: THREE.Vector2 };
  uPaintAmplitude: { value: number };
  uPaintOctaves: { value: number };
  uPaintLargeCell: { value: number };
  uPaintSun: { value: number };
  /** The unit direction toward the sun, in scene axes (y up). */
  uPaintSunDir: { value: THREE.Vector3 };
};

/** Each setting's rule: the test a given value must pass, and its range. */
const SETTING_RULES: Record<
  keyof GroundPaintSettings,
  { ok: (v: unknown) => boolean; range: string }
> = {
  on: { ok: (v) => typeof v === 'boolean', range: 'a boolean' },
  amplitude: {
    ok: (v) => typeof v === 'number' && v >= 0 && v <= 0.5,
    range: 'in [0, 0.5]',
  },
  octaves: {
    ok: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3,
    range: 'an integer 1 to 3',
  },
  largeCellM: {
    ok: (v) =>
      typeof v === 'number' &&
      v >= 8 &&
      v <= PAINT_PERIOD_M &&
      // Exactly a power of two: an integer with one bit set (a rounded
      // log2 lets a value an ulp off through).
      Number.isInteger(v) &&
      (v & (v - 1)) === 0,
    range: `a power of two in [8, ${PAINT_PERIOD_M}]`,
  },
  sunWeight: {
    ok: (v) => typeof v === 'number' && v >= 0 && v <= 1,
    range: 'in [0, 1]',
  },
};

/** RangeError unless every given setting is known and in range. */
function checkSettings(settings: GroundPaintSettings): void {
  for (const [key, value] of Object.entries(settings)) {
    if (!Object.hasOwn(SETTING_RULES, key)) {
      throw new RangeError(`unknown ground paint setting "${key}"`);
    }
    if (value === undefined) continue;
    const rule = SETTING_RULES[key as keyof GroundPaintSettings];
    if (!rule.ok(value)) {
      throw new RangeError(
        `${key} must be ${rule.range}, got ${String(value)}`
      );
    }
  }
}

/**
 * Writes the given settings into the uniforms. Checks every setting first:
 * on a RangeError nothing is written.
 */
export function configureGroundPaint(
  uniforms: GroundPaintUniforms,
  settings: GroundPaintSettings
): void {
  checkSettings(settings);
  const { on, amplitude, octaves, largeCellM, sunWeight } = settings;
  if (on !== undefined) uniforms.uPaint.value = on ? 1 : 0;
  if (amplitude !== undefined) uniforms.uPaintAmplitude.value = amplitude;
  if (octaves !== undefined) uniforms.uPaintOctaves.value = octaves;
  if (largeCellM !== undefined) uniforms.uPaintLargeCell.value = largeCellM;
  if (sunWeight !== undefined) uniforms.uPaintSun.value = sunWeight;
}

/**
 * Fresh uniforms: paint off, the defaults of {@link GROUND_PAINT}, the sun
 * straight up and a zero offset, then `settings` on top.
 */
export function createGroundPaintUniforms(
  settings: GroundPaintSettings = {}
): GroundPaintUniforms {
  const uniforms: GroundPaintUniforms = {
    uPaint: { value: 0 },
    uPaintOffset: { value: new THREE.Vector2(0, 0) },
    uPaintAmplitude: { value: GROUND_PAINT.amplitude },
    uPaintOctaves: { value: GROUND_PAINT.octaves },
    uPaintLargeCell: { value: GROUND_PAINT.largeCellM },
    uPaintSun: { value: GROUND_PAINT.sunWeight },
    uPaintSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  configureGroundPaint(uniforms, settings);
  return uniforms;
}

const NOISE_PREFIX = 'groundPaint';

const VERTEX_DECLARATIONS = `
varying vec3 vGroundPaintPos;
varying vec3 vGroundPaintNormal;`;

const VERTEX_NORMAL = `
vGroundPaintNormal = normalize(mat3(modelMatrix) * objectNormal);`;

const VERTEX_POSITION = `
vGroundPaintPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

const [WEIGHT_0, WEIGHT_1, WEIGHT_2] = GROUND_PAINT.octaveWeights;
const [FINE_0, FINE_1] = GROUND_PAINT.fineCellsM;

const FRAGMENT_DECLARATIONS = `
uniform float uPaint;
uniform vec2 uPaintOffset;
uniform float uPaintAmplitude;
uniform float uPaintOctaves;
uniform float uPaintLargeCell;
uniform float uPaintSun;
uniform vec3 uPaintSunDir;
varying vec3 vGroundPaintPos;
varying vec3 vGroundPaintNormal;
${hashNoiseGlsl(NOISE_PREFIX)}
${hashNoisePeriodicGlsl(NOISE_PREFIX)}
${hashNoiseFadeGlsl(NOISE_PREFIX)}
float groundPaintShade(vec3 n, vec3 s) {
  return max(0.0, (dot(n, s) + ${glslFloat(GROUND_PAINT.sunSoftness)}) / ${glslFloat(1 + GROUND_PAINT.sunSoftness)});
}
float groundPaintFactor(vec2 p, float footprint, vec3 n) {
  float cells[3] = float[3](uPaintLargeCell, ${glslFloat(FINE_0)}, ${glslFloat(FINE_1)});
  float weights[3] = float[3](${glslFloat(WEIGHT_0)}, ${glslFloat(WEIGHT_1)}, ${glslFloat(WEIGHT_2)});
  float total = 0.0;
  for (int k = 0; k < 3; k++) {
    if (float(k) >= uPaintOctaves) break;
    total += weights[k];
  }
  float sum = 0.0;
  for (int k = 0; k < 3; k++) {
    if (float(k) >= uPaintOctaves) break;
    float cell = cells[k];
    float fade = groundPaintOctaveFade(footprint, cell);
    sum += weights[k] / total * fade * groundPaintNoisePeriodic(p / cell, ${glslFloat(PAINT_PERIOD_M)} / cell);
  }
  float mottle = 1.0 + uPaintAmplitude * sum;
  float shadeUp = groundPaintShade(vec3(0.0, 1.0, 0.0), uPaintSunDir);
  float ratio = shadeUp > 1e-4 ? groundPaintShade(n, uPaintSunDir) / shadeUp : 1.0;
  float t = uPaintSun * smoothstep(0.0, ${glslFloat(GROUND_PAINT.sunFadeHeight)}, uPaintSunDir.y);
  return mottle * mix(1.0, clamp(ratio, 0.0, ${glslFloat(GROUND_PAINT.sunMaxGain)}), t);
}`;

/*
 * The footprint comes from the scene xz before the branch, so the
 * derivatives are taken in uniform control flow.
 */
const FRAGMENT_COLOR = `
{
  vec2 groundPaintXz = vGroundPaintPos.xz;
  float groundPaintFootprint = max(length(dFdx(groundPaintXz)), length(dFdy(groundPaintXz)));
  if (uPaint > 0.5) {
    vec2 groundPaintP = vec2(groundPaintXz.x + uPaintOffset.x, -groundPaintXz.y + uPaintOffset.y);
    diffuseColor.rgb *= groundPaintFactor(groundPaintP, groundPaintFootprint, normalize(vGroundPaintNormal));
  }
}`;

/** `source` with `code` after `anchor`; throws when the anchor is missing. */
function insertAfter(
  source: string,
  anchor: string,
  code: string,
  stage: string
): string {
  if (!source.includes(anchor)) {
    throw new Error(
      `ground paint: the ${stage} shader has no "${anchor}" to patch after`
    );
  }
  return source.replace(anchor, `${anchor}${code}`);
}

const installed = new WeakSet<THREE.Material>();

/**
 * Patches a lit material (standard, physical, Lambert or Phong) with the
 * painted ground, chained after its earlier `onBeforeCompile` and program
 * cache key. The uniform objects are shared with the program. RangeError
 * for another material kind or a second install; at compile, an Error when
 * a three.js anchor is missing.
 */
export function installGroundPaint(
  material: THREE.Material,
  uniforms: GroundPaintUniforms
): void {
  if (!(
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshLambertMaterial ||
    material instanceof THREE.MeshPhongMaterial
  )) {
    throw new RangeError(
      'ground paint needs a lit material (standard, physical, Lambert or Phong)'
    );
  }
  if (installed.has(material)) {
    throw new RangeError('ground paint is already installed on this material');
  }
  installed.add(material);
  // three's default key (the prototype's) is the hook's text, read when the
  // key is asked for, which after this install would be the paint's own
  // hook: keep the earlier hook's text instead, taken now.
  const earlierText = material.onBeforeCompile.toString();
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = Object.hasOwn(material, 'customProgramCacheKey')
    ? material.customProgramCacheKey.bind(material)
    : () => earlierText;
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    let vertex = shader.vertexShader;
    vertex = insertAfter(
      vertex,
      '#include <common>',
      VERTEX_DECLARATIONS,
      'vertex'
    );
    vertex = insertAfter(
      vertex,
      '#include <defaultnormal_vertex>',
      VERTEX_NORMAL,
      'vertex'
    );
    vertex = insertAfter(
      vertex,
      '#include <project_vertex>',
      VERTEX_POSITION,
      'vertex'
    );
    let fragment = shader.fragmentShader;
    fragment = insertAfter(
      fragment,
      '#include <common>',
      FRAGMENT_DECLARATIONS,
      'fragment'
    );
    fragment = insertAfter(
      fragment,
      '#include <color_fragment>',
      FRAGMENT_COLOR,
      'fragment'
    );
    shader.vertexShader = vertex;
    shader.fragmentShader = fragment;
    Object.assign(shader.uniforms, uniforms);
  };
  material.customProgramCacheKey = () => `${previousKey()}|ground-paint`;
  material.needsUpdate = true;
}

/** A local frame: positions in metres east (x) and north (y) of its origin. */
export type GroundPaintFrame = {
  toEnu(p: { lat: number; lng: number }): { x: number; y: number };
};

/** The noise plane of one session, fixed by its first local frame. */
export type GroundPaintPlane = {
  /**
   * The offset `[east, north]` in [0, period) for a scene anchored at
   * `origin`: the origin's position in the first frame, reduced modulo
   * {@link PAINT_PERIOD_M}. RangeError for a latitude outside [-90, 90], a
   * longitude that is not finite, or a frame result that is not finite.
   */
  offsetFor(origin: { lat: number; lng: number }): readonly [number, number];
};

/** `v` reduced into [0, PAINT_PERIOD_M). */
const wrapPeriod = (v: number) =>
  ((v % PAINT_PERIOD_M) + PAINT_PERIOD_M) % PAINT_PERIOD_M;

/**
 * The session's noise plane. `firstFrame` is the local frame of the
 * session's first scene origin; every later origin is placed in it, so the
 * pattern stays on the ground when the scene re-anchors.
 */
export function createGroundPaintPlane(
  firstFrame: GroundPaintFrame
): GroundPaintPlane {
  return {
    offsetFor(origin) {
      if (
        !(origin.lat >= -90 && origin.lat <= 90) ||
        !Number.isFinite(origin.lng)
      ) {
        throw new RangeError(
          `an origin needs a latitude in [-90, 90] and a finite longitude, got ${origin.lat}, ${origin.lng}`
        );
      }
      const { x, y } = firstFrame.toEnu(origin);
      if (!(Number.isFinite(x) && Number.isFinite(y))) {
        throw new RangeError(
          `the first frame placed the origin at a non-finite position ${x}, ${y}`
        );
      }
      return [wrapPeriod(x), wrapPeriod(y)] as const;
    },
  };
}

/** The octave settings the mirror reads. */
export type GroundPaintOctaveSettings = {
  octaves?: number;
  largeCellM?: number;
};

/**
 * The mottle's octave terms at plane point (px, py) and pixel footprint
 * `footprintM`, largest cell first: each the octave's renormalised weight
 * times its fade times its periodic noise, and exactly 0 once faded out or
 * beyond the octaves in use. Their sum is in [-1, 1].
 */
export function groundPaintOctaveTerms(
  px: number,
  py: number,
  footprintM: number,
  settings: GroundPaintOctaveSettings = {}
): number[] {
  checkSettings(settings);
  const octaves = settings.octaves ?? GROUND_PAINT.octaves;
  const cells = [
    settings.largeCellM ?? GROUND_PAINT.largeCellM,
    ...GROUND_PAINT.fineCellsM,
  ];
  const weights = GROUND_PAINT.octaveWeights.slice(0, octaves);
  const total = weights.reduce((a, b) => a + b, 0);
  return GROUND_PAINT.octaveWeights.map((w, k) => {
    const cell = cells[k] ?? 1;
    if (k >= octaves) return 0;
    const fade = octaveFade(footprintM, cell);
    if (fade === 0) return 0;
    return (
      (w / total) *
      fade *
      hashNoisePeriodic(px / cell, py / cell, PAINT_PERIOD_M / cell)
    );
  });
}

/** The mirror's state: settings plus the plane offset. */
export type GroundPaintState = GroundPaintSettings & {
  /** The plane offset `[east, north]`, as `offsetFor` gives it. */
  offset?: readonly [number, number];
};

type Vec3 = readonly [number, number, number];

/** The soft Lambert shade of normal `n` under unit sun direction `s`. */
function shade(n: Vec3, s: Vec3): number {
  const soft = GROUND_PAINT.sunSoftness;
  return Math.max(
    0,
    (n[0] * s[0] + n[1] * s[1] + n[2] * s[2] + soft) / (1 + soft)
  );
}

/**
 * The CPU mirror of the shader: the factor the paint multiplies the ground
 * colour by at scene point (x, z), pixel footprint `footprintM`, unit world
 * normal `normal` and unit sun direction `sunDir`. It describes what the
 * paint draws, so an omitted `on` means ON here, unlike the uniforms, which
 * start off so a new install leaves the ground as it was. `on: false` gives
 * exactly 1, as the shader with `uPaint` 0. RangeError for a footprint that
 * is negative or not finite, or for a bad setting.
 */
export function groundPaintFactor(
  x: number,
  z: number,
  footprintM: number,
  normal: Vec3,
  sunDir: Vec3,
  state: GroundPaintState = {}
): number {
  if (!(footprintM >= 0 && Number.isFinite(footprintM))) {
    throw new RangeError(
      `a footprint must be finite and not negative, got ${footprintM}`
    );
  }
  const { offset = [0, 0], ...settings } = state;
  checkSettings(settings);
  if (settings.on === false) return 1;
  const amplitude = settings.amplitude ?? GROUND_PAINT.amplitude;
  const sunWeight = settings.sunWeight ?? GROUND_PAINT.sunWeight;
  const terms = groundPaintOctaveTerms(
    x + offset[0],
    -z + offset[1],
    footprintM,
    {
      octaves: settings.octaves ?? GROUND_PAINT.octaves,
      largeCellM: settings.largeCellM ?? GROUND_PAINT.largeCellM,
    }
  );
  const mottle = 1 + amplitude * terms.reduce((a, b) => a + b, 0);
  return mottle * sunRelief(normal, sunDir, sunWeight);
}

/**
 * The sun term: the shade of `normal` over the shade of flat ground,
 * capped, faded in from the horizon, at weight `sunWeight`.
 */
function sunRelief(normal: Vec3, sunDir: Vec3, sunWeight: number): number {
  const shadeUp = shade([0, 1, 0], sunDir);
  const ratio = shadeUp > 1e-4 ? shade(normal, sunDir) / shadeUp : 1;
  const capped = Math.min(Math.max(ratio, 0), GROUND_PAINT.sunMaxGain);
  const t = sunWeight * smoothstep(0, GROUND_PAINT.sunFadeHeight, sunDir[1]);
  return 1 + (capped - 1) * t;
}
