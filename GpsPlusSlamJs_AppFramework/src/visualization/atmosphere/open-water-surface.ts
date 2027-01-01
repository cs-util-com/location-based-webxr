/**
 * The open water of a map as one material: sea, river, canal and pond in one
 * mesh, drawn near the camera over a painted ground.
 *
 * SMALL PATCHES OF NOISE FLOAT WITH THE CURRENT. No sine wave anywhere: each
 * place shows a patch of one noise picture for a short life ({@link LIFE_S}).
 * While it lives the current carries it and it changes its shape; when it is
 * invisible it is born again from another part of the noise. Two generations
 * overlap, so one is always seen, and the clock of the lives runs ahead or
 * behind from place to place. That moves the water and hides the repeat.
 *
 * A PATCHED `MeshStandardMaterial`, so that three hands it the scene's
 * environment, every light, the cloud shadows and the haze as it does for the
 * ground beside it. Its light sums are replaced: water is a dark body under a
 * mirror, and costs less than the general case.
 *
 * The surface is assumed HORIZONTAL (world +y up) and seen from above.
 *
 * @see open-water-surface.ts.md
 */
import * as THREE from 'three';

import { insertAfterAnchor } from '../../utils/chain-shader-patch.js';
import { glslFloat } from '../../utils/glsl-float.js';
import {
  WATER_NOISE_SIZE,
  waterPlacePixels,
  waterSlopePixels,
} from './water-noise.js';

/**
 * What the geometry says at each corner. All are floats but `flow`, which has
 * two numbers.
 */
export const OPEN_WATER_ATTRIBUTES = Object.freeze({
  /** How long the waves are, as a share of the open sea's; over 0. */
  waves: 'waterWaves',
  /** Metres to the nearest bank. */
  shoreM: 'waterShoreM',
  /** How much foam lies at that bank, 0 to 1. */
  surf: 'waterSurf',
  /** How much of a pillar's wake lies here, 0 to 1. */
  wake: 'waterWake',
  /** The current, metres a second along x and z. */
  flow: 'waterFlow',
});

/** How long a patch lives, seconds. */
const LIFE_S = 5;
/**
 * The clock counts this many lives and starts again. The luck of a patch is
 * drawn in steps of its reciprocal, so the last life and the first go on.
 */
const LIVES = 1024;
/** `waterWaves` of a river, at which the noise has its own size. */
const RIVER_WAVES = 0.45;

/**
 * From this share of `near.fromM` on the water leans towards the paint's
 * colour, all of it at `near.toM`.
 */
const LEAN_FROM = 0.4;

/** What moves with the time, in turns of a picture a second. */
const DRIFT = {
  gust: [0.0011, 0.0004],
  ripple: [0.13, 0.021],
  far: [0.0071, 0.0013],
} as const;

/** The line of foam along a bank, metres. */
const SURF = {
  /** How far out it lies, how far it bends and how far it comes and goes. */
  reachM: 0.55,
  bendM: 2.4,
  breathM: 0.3,
  /** Half its width; the noise makes it wider and thinner. */
  halfM: 0.1,
  /** It fades out while a pixel grows from the one size to the other. */
  fadeM: [0.05, 0.17],
  most: 0.75,
} as const;

/** How much of the water the threads of foam in a wake cover, 0 to 1. */
const WAKE_FOAM = 0.95;

export interface OpenWaterOptions {
  /**
   * The surface is whole up to `fromM` from the camera and gone from `toM` on.
   * RangeError unless 0 <= fromM < toM.
   */
  readonly near: { readonly fromM: number; readonly toM: number };
  /** Where the map's water ends; left out, the surface ends with the mesh. */
  readonly rim?: OpenWaterRim;
}

/** A rectangle on the water, in the geometry's own metres. */
export interface OpenWaterBox {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** The soft end of a mesh that is cut off at a box (`setRimBox`). */
export interface OpenWaterRim {
  /** Over so many metres from the box's nearest side it fades to nothing. */
  readonly fadeM: number;
  /**
   * From so far inside it takes the colour of the map it ends on, all of it
   * where the fade begins; over `fadeM`.
   */
  readonly leanM: number;
  /**
   * That map's water, and from where to where the map itself fades out,
   * metres from the camera: past it the water keeps its own colour.
   */
  readonly map: {
    readonly paint: THREE.Color;
    readonly fromM: number;
    readonly toM: number;
  };
}

const f = glslFloat;
const A = OPEN_WATER_ATTRIBUTES;

const VERTEX_PARS = /* glsl */ `
attribute float ${A.waves};
attribute float ${A.shoreM};
attribute float ${A.surf};
attribute float ${A.wake};
attribute vec2 ${A.flow};
uniform sampler2D uWaterPlaces;
uniform float uWaterTurns;
uniform highp vec2 uWaterGust;
uniform vec2 uWaterFrom;
varying highp vec2 vWaterAt;
varying highp vec2 vWaterLives;
varying vec2 vWaterFlow;
varying vec4 vWaterPlace;
varying vec3 vWaterBank;
#ifdef WATER_RIM
varying vec2 vWaterRimAt;
#endif`;

const VERTEX = /* glsl */ `
{
  #ifdef WATER_RIM
  vWaterRimAt = transformed.xz;
  #endif
  vWaterAt = transformed.xz + uWaterFrom;
  // Two sizes that never meet, turned against each other: no repeat within 10 km.
  vec2 broad = textureLod(uWaterPlaces, vWaterAt / 1730.0, 0.0).rg;
  vec2 small = textureLod(uWaterPlaces, mat2(0.8, 0.6, -0.6, 0.8) * vWaterAt / 910.0 - uWaterGust, 0.0).rg;
  float wind = clamp(broad.r + small.r - 0.5, 0.0, 1.0);
  // More spread than this and the current would stretch the noise into streaks.
  vWaterLives = vec2(uWaterTurns + 4.0 * broad.g + 2.0 * small.g);
  vWaterLives.y += 0.5;
  float grow = ${A.waves} / ${f(RIVER_WAVES)};
  // The bank slows the water, and the wind reaches it less.
  vWaterFlow = ${A.flow} * (0.35 + 0.65 * smoothstep(0.0, 14.0, ${A.shoreM}));
  float calm = (0.6 + 0.4 * smoothstep(0.0, 12.0, ${A.shoreM})) * mix(0.6, 1.0, min(grow, 1.0)) * (1.0 - 0.35 * ${A.wake});
  // The bank as a falloff: 1 at the edge, 0.15 at 10 m.
  vWaterPlace = vec4(exp(-${A.shoreM} * 0.19), grow, ${A.wake}, wind);
  vWaterBank = vec3(calm, ${A.shoreM}, ${A.surf});
}`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uWaterSlopes;
uniform sampler2D uWaterPlaces;
uniform highp vec2 uWaterGust;
uniform highp vec2 uWaterRipple;
uniform highp vec2 uWaterFar;
uniform vec2 uWaterNear;
uniform vec3 uWaterPaint;
#ifdef WATER_RIM
// The box: its low corner, then its high one.
uniform highp vec4 uWaterRimBox;
// How far inside its sides the lean and the fade begin, metres.
uniform vec2 uWaterRim;
uniform vec3 uWaterRimPaint;
uniform vec2 uWaterRimMap;
varying vec2 vWaterRimAt;
#endif
varying highp vec2 vWaterAt;
varying highp vec2 vWaterLives;
varying vec2 vWaterFlow;
varying vec4 vWaterPlace;
varying vec3 vWaterBank;
const highp vec2 WATER_WIND = vec2(0.9, 0.35);

// One generation of a patch: carried, turned, and changing from one surface to
// the other. The turn keeps its length of 1 to 1.12: the patches differ a
// little in size too.
vec2 waterPatch(highp vec2 at, highp float lives, float tile, vec2 lean, out float seen) {
  highp float born = floor(lives);
  float age = lives - born;
  highp vec2 luck = fract(born * vec2(${f(773 / LIVES)}, ${f(583 / LIVES)}));
  vec2 turn = lean + vec2(0.0, luck.x * 0.5);
  highp vec2 q = at - (vWaterFlow + WATER_WIND) * ((age - 0.5) * ${f(LIFE_S)});
  q = vec2(dot(q, turn), dot(q, vec2(-turn.y, turn.x))) * tile + luck;
  vec4 s = texture2D(uWaterSlopes, q) - 0.5;
  vec2 mixed = mix(s.xy, s.zw, age);
  seen = 1.0 - abs(2.0 * age - 1.0);
  return vec2(mixed.x * turn.x - mixed.y * turn.y, mixed.x * turn.y + mixed.y * turn.x);
}

// The light line along a bank: thin, broken, of varying width, slowly coming and
// going. Gone before a pixel (metres) is as wide as it: from far up it would be
// a drawn outline.
float waterBankLine(float pixel, vec2 wave) {
  float shore = vWaterBank.y;
  float strength = vWaterBank.z * (1.0 - smoothstep(${f(SURF.fadeM[0])}, ${f(SURF.fadeM[1])}, pixel));
  if (shore > 5.0 || strength < 0.01) return 0.0;
  // Whole numbers: the clocks of wind and lives start again at their period.
  vec2 drift = textureLod(uWaterPlaces, vWaterAt * vec2(0.0137, 0.0119) - 3.0 * uWaterGust, 0.0).rg - 0.5;
  float breath = sin(PI * vWaterLives.x);
  // The waves that arrive bend it and tear it. NOT THE RIPPLES: they run a metre a
  // second, and the line would flicker.
  float line = shore + drift.g * ${f(SURF.bendM)} + 1.8 * wave.x - ${f(SURF.reachM)} - ${f(SURF.breathM)} * breath;
  float soft = 0.16 + 1.5 * pixel;
  float wide = max(0.0, ${f(SURF.halfM)} + 0.4 * drift.r);
  float torn = smoothstep(-0.16, 0.1, drift.r + 0.8 * wave.y);
  float edge = torn * (1.0 - smoothstep(0.0, soft, abs(line) - wide));
  float wet = 0.15 * torn * (1.0 - smoothstep(-0.2, 0.0, line));
  // Only the sea sends a second line after the first.
  float second = torn * (1.0 - smoothstep(0.0, soft, abs(line - 2.0) - 0.5 * wide));
  return strength * ${f(SURF.most)} * max(max(edge, wet), 0.45 * second * smoothstep(0.7, 1.0, vWaterBank.z));
}`;

/** Before anything is computed: far water costs its depth test alone. */
const NEAR_DISCARD = /* glsl */ `
float waterAway = length(vViewPosition);
float waterFade = 1.0 - smoothstep(uWaterNear.x, uWaterNear.y, waterAway);
#ifdef WATER_RIM
vec2 waterRimIn = min(vWaterRimAt - uWaterRimBox.xy, uWaterRimBox.zw - vWaterRimAt);
float waterInsideM = min(waterRimIn.x, waterRimIn.y);
waterFade *= smoothstep(0.0, uWaterRim.y, waterInsideM);
#endif
if (waterFade <= 0.0) discard;`;

/** The scene's lights as radiances: `sun` of a white surface facing it. */
const LIGHT = /* glsl */ `
  vec3 upView = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec3 toSun = vec3(0.0, 1.0, 0.0);
  vec3 sun = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
    IncidentLight sunLight;
    getDirectionalLightInfo(directionalLights[0], sunLight);
    toSun = (vec4(sunLight.direction, 0.0) * viewMatrix).xyz;
    sun = sunLight.color * RECIPROCAL_PI;
  #endif
  vec3 around = getAmbientLightIrradiance(ambientLightColor);
  #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) around += getHemisphereLightIrradiance(hemisphereLights[i], upView);
  #endif
  #ifdef USE_ENVMAP
    around += getIBLIrradiance(upView);
  #endif
  around *= RECIPROCAL_PI;
  vec3 lit = sun * max(toSun.y, 0.0) + around;`;

const WATER = /* glsl */ `
vec3 waterColour;
{${LIGHT}
  // World space, y up; from the pixel to the eye.
  vec3 V = (vec4(vViewPosition, 0.0) * viewMatrix).xyz / waterAway;
  V.y = max(V.y, 0.001);
  float bank = vWaterPlace.x, grow = vWaterPlace.y, wake = vWaterPlace.z, wind = vWaterPlace.w;

  float seenA, seenB;
  vec2 a = waterPatch(vWaterAt, vWaterLives.x, 1.0 / (46.0 * grow), vec2(1.0, -0.5), seenA);
  vec2 b = waterPatch(vWaterAt, vWaterLives.y, 1.0 / (39.0 * grow), vec2(1.0, 0.0), seenB);
  vec2 wave = (a * seenA + b * seenB) * inversesqrt(seenA * seenA + seenB * seenB);

  // The third read is ripples near the eye and gusts far away; it is at zero where
  // it changes. The wind drives it, not the current. The big waves bend the
  // ripples, which hides their repeat and lets them crowd on the slopes.
  float ripple = clamp((150.0 - waterAway) / 110.0, 0.0, 1.0);
  float gust = clamp((waterAway - 150.0) / 270.0, 0.0, 1.0);
  highp vec2 turned = vec2(dot(vWaterAt, vec2(0.921, 0.391)), dot(vWaterAt, vec2(-0.391, 0.921)));
  vec4 third = texture2D(uWaterSlopes, ripple > 0.0 ? turned * (0.115 / grow) - uWaterRipple + wave * 0.16 : turned * 0.0037 - uWaterFar) - 0.5;
  vec2 c = mix(third.xy, third.zw, seenA);
  wind = clamp(wind + gust * c.x * 1.4, 0.0, 1.0);

  float rough = (0.35 + 1.3 * wind) * vWaterBank.x;
  vec2 slope = wave * rough * 0.55 + c * (ripple * rough * 0.5);

  // What a pixel is too coarse to show becomes the width of the glitter.
  float pixel = abs(dFdx(vViewPosition.x / vViewPosition.z));
  float lost = clamp(waterAway * pixel / (0.35 * V.y + 0.05) * 0.25, 0.0, 1.0);
  float spread = 0.0012 + 0.011 * rough * rough * (lost + 0.12);

  vec3 N = vec3(-slope.x, 1.0, -slope.y);
  N *= inversesqrt(dot(N, N));
  float facing = max(dot(N, V), 0.0);
  float up = abs(2.0 * facing * N.y - V.y);
  up = sqrt(up * up + spread * 1.6);
  float f = 1.0 - sqrt(facing * facing + spread * 1.5);
  float f2 = f * f;
  float mirror = 0.02 + 0.98 * f2 * f2 * f;

  // THE SKY THAT IS DRAWN, where the haze knows it: the environment is baked
  // without the pale veil at the horizon, and under a globe it is not the sky on
  // screen. The crests of the waves are what mirrors the horizon.
  vec3 R = normalize(vec3(2.0 * facing * N.x - V.x, up, 2.0 * facing * N.z - V.z));
  vec3 sky = around;
  #ifdef ATM_HAZE_DRAWN_SKY
  if (atmHazeMode > 0.5) {
    sky = atmHazeDrawnSky(R);
  } else
  #endif
  {
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    sky = textureCubeUV(envMap, envMapRotation * R, sqrt(sqrt(2.0 * spread))).rgb * envMapIntensity;
  #endif
  }
  // A bank stands in the mirror as a dark tint.
  sky = mix(sky, vec3(0.14, 0.16, 0.09) * lit, 0.6 * bank * exp(-up * 5.0));

  vec3 body = vec3(0.024, 0.088, 0.105) * lit * (1.0 + 1.1 * dot(slope, -toSun.xz) + 0.55 * (wind - 0.5) + 0.5 * bank);
  waterColour = mix(body, sky, mirror);

  // The sun is seen where the slope that mirrors it is common.
  vec3 H = toSun + V;
  vec2 off = -H.xz / max(H.y, 0.001) - slope;
  float glitter = exp(-dot(off, off) / (2.0 * spread)) / spread;
  waterColour += sun * min(glitter * mirror * 0.006 / (V.y + 0.12), 6.0) * smoothstep(-0.02, 0.02, toSun.y);

  // Foam: thin lines where the ripples cross zero, at banks (little at ponds and
  // canals), in wakes, on the steepest waves.
  vec2 thread = wave + c * ripple * 0.8;
  float lace = clamp(1.08 - 8.3 * (abs(thread.x) + 0.5 * abs(thread.y)), 0.0, 1.0);
  lace = mix(lace, 0.22, gust);
  float steep = clamp(dot(wave, wave) * rough * rough * 8.5 - 0.5, 0.0, 1.0);
  float foam = lace * clamp((0.3 + wind) * bank * bank * bank * bank * mix(0.35, 1.0, smoothstep(0.1, 0.55, vWaterBank.z)) + 0.4 * steep, 0.0, 1.0) * 0.6;
  // A WAKE IS WHAT SHOWS THAT A RIVER STREAMS: its foam covers the water, or it is
  // lost in the shade of a bridge.
  foam = max(foam, lace * ${f(WAKE_FOAM)} * wake * wake * wake);
  foam = max(foam, waterBankLine(waterAway * pixel * inversesqrt(V.y), wave));
  waterColour = mix(waterColour, (sun * max(toSun.y, 0.1) + around) * 0.7, foam);

  // Long before it fades the water takes the colour of the paint below, lit as
  // that is: seen flat, the fade alone is a few pixels high and shows as an edge.
  // EVENLY ON THE SCREEN where it is seen flat, or the bright mirror of a low sky
  // ends in a line; evenly in metres from above, which keeps the waves longer.
  float leanFrom = ${f(LEAN_FROM)} * uWaterNear.x;
  float leanOnScreen = (waterAway - leanFrom) * uWaterNear.y / (waterAway * (uWaterNear.y - leanFrom));
  float lean = mix(smoothstep(0.0, 1.0, leanOnScreen), smoothstep(leanFrom, uWaterNear.y, waterAway), smoothstep(0.2, 0.45, V.y));
  // THE PAINT MIRRORS THE SKY TOO, where the haze lays it over (ATM_HAZE_WATER).
  vec3 paint = uWaterPaint * lit;
  #ifdef ATM_HAZE_DRAWN_SKY
  if (atmHazeMode > 0.5) paint = mix(paint, sky, mirror);
  #endif
  waterColour = mix(waterColour, paint, lean);
  #ifdef WATER_RIM
  // The map's own colour BEFORE the fade, or its names shine through dark water.
  waterColour = mix(waterColour, uWaterRimPaint * lit, (1.0 - smoothstep(uWaterRim.y, uWaterRim.x, waterInsideM)) * (1.0 - smoothstep(uWaterRimMap.x, uWaterRimMap.y, waterAway)));
  #endif
}`;

const RESULT = /* glsl */ `
outgoingLight = waterColour;
diffuseColor.a *= waterFade;
#include <opaque_fragment>`;

/** Chunks that give way: three's own light sums, and the end of the pixel. */
const REPLACED = [
  ['lights_physical_fragment', ''],
  ['lights_fragment_begin', ''],
  ['lights_fragment_maps', ''],
  ['lights_fragment_end', WATER],
  ['opaque_fragment', RESULT],
] as const;

const wrap = (value: number, by: number): number =>
  value - Math.floor(value / by) * by;

function texture(
  pixels: Uint8Array<ArrayBuffer>,
  hasLevels: boolean
): THREE.DataTexture {
  const made = new THREE.DataTexture(
    pixels,
    WATER_NOISE_SIZE,
    WATER_NOISE_SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  made.minFilter = hasLevels
    ? THREE.LinearMipmapLinearFilter
    : THREE.LinearFilter;
  made.generateMipmaps = hasLevels;
  made.needsUpdate = true;
  return made;
}

/** The material of a map's open water, and its clock. */
export class OpenWaterSurface {
  readonly material = new THREE.MeshStandardMaterial({
    transparent: true,
    depthWrite: false,
  });
  /** Shared by every program compiled from the material. */
  readonly uniforms = {
    uWaterSlopes: { value: texture(waterSlopePixels(), true) },
    uWaterPlaces: { value: texture(waterPlacePixels(), false) },
    uWaterTurns: { value: 0 },
    uWaterGust: { value: new THREE.Vector2() },
    uWaterRipple: { value: new THREE.Vector2() },
    uWaterFar: { value: new THREE.Vector2() },
    uWaterFrom: { value: new THREE.Vector2() },
    uWaterNear: { value: new THREE.Vector2() },
    uWaterPaint: { value: new THREE.Color(0.1, 0.3, 0.35) },
    uWaterRimBox: { value: new THREE.Vector4() },
    uWaterRim: { value: new THREE.Vector2() },
    uWaterRimPaint: { value: new THREE.Color() },
    uWaterRimMap: { value: new THREE.Vector2() },
  };

  constructor({ near: { fromM, toM }, rim }: OpenWaterOptions) {
    if (!(fromM >= 0 && toM > fromM && Number.isFinite(toM))) {
      throw new RangeError('open water needs 0 <= fromM < toM');
    }
    this.uniforms.uWaterNear.value.set(fromM, toM);
    if (rim !== undefined) this.endAt(rim);
    this.material.name = 'open-water';
    // Asks the haze for the sky it fades towards, to mirror it.
    this.material.userData['atmosphereHazeSky'] = true;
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
      patch('vertexShader', 'common', VERTEX_PARS);
      patch('vertexShader', 'project_vertex', VERTEX);
      patch('fragmentShader', 'common', FRAGMENT_PARS);
      patch('fragmentShader', 'clipping_planes_fragment', NEAR_DISCARD);
      for (const [chunk, code] of REPLACED) {
        // Asked for first, so that a renamed chunk stops the compile by name.
        patch('fragmentShader', chunk, code);
        shader.fragmentShader = shader.fragmentShader.replace(
          `#include <${chunk}>`,
          ''
        );
      }
      Object.assign(shader.uniforms, uniforms);
    };
    this.material.customProgramCacheKey = () => 'open-water';
  }

  /** Compiled in by a define: without a rim the program is what it was. */
  private endAt({ leanM, fadeM, map }: OpenWaterRim): void {
    const isRange = (from: number, to: number) =>
      from >= 0 && to > from && Number.isFinite(to);
    if (!isRange(map.fromM, map.toM)) {
      throw new RangeError("open water's rim needs a range of its map");
    }
    this.setRimReach({ leanM, fadeM });
    this.material.defines = { ...this.material.defines, WATER_RIM: '' };
    this.uniforms.uWaterRimPaint.value.copy(map.paint);
    this.uniforms.uWaterRimMap.value.set(map.fromM, map.toM);
  }

  /**
   * The waves' clock, seconds. Wrapped here in double precision, each part at
   * its own period, so that a day of it stays exact on the graphics card.
   * RangeError for a time that is not finite.
   */
  setTime(seconds: number): void {
    if (!Number.isFinite(seconds)) {
      throw new RangeError(`seconds must be finite, got ${seconds}`);
    }
    const u = this.uniforms;
    const turns = ([x, y]: readonly [number, number]) =>
      [wrap(seconds * x, 1), wrap(seconds * y, 1)] as const;
    u.uWaterTurns.value = wrap(seconds / LIFE_S, LIVES);
    u.uWaterGust.value.set(...turns(DRIFT.gust));
    u.uWaterRipple.value.set(...turns(DRIFT.ripple));
    u.uWaterFar.value.set(...turns(DRIFT.far));
  }

  /**
   * Where the geometry's origin lies in the pattern, metres. The caller moves
   * it when the geometry gets another origin, and the waves stay where they
   * are. Whole precision within 20 km.
   */
  setPatternOrigin(x: number, z: number): void {
    this.uniforms.uWaterFrom.value.set(x, z);
  }

  /**
   * Where the geometry is cut off: the rim lies inside. Before the first box
   * nothing is drawn of a surface with a rim; without a rim it says nothing.
   */
  setRimBox({ minX, minZ, maxX, maxZ }: OpenWaterBox): void {
    this.uniforms.uWaterRimBox.value.set(minX, minZ, maxX, maxZ);
  }

  /**
   * How far inside its box a rim begins, metres. RangeError unless
   * `0 < fadeM < leanM`; without a rim it says nothing.
   */
  setRimReach({ leanM, fadeM }: Pick<OpenWaterRim, 'leanM' | 'fadeM'>): void {
    if (!(fadeM > 0 && leanM > fadeM && Number.isFinite(leanM))) {
      throw new RangeError("open water's rim needs 0 < fadeM < leanM");
    }
    this.uniforms.uWaterRim.value.set(leanM, fadeM);
  }

  /** The colour of the painted water below, sRGB `0xrrggbb`. */
  setPaint(rgb: number): void {
    this.uniforms.uWaterPaint.value.set(rgb);
  }

  dispose(): void {
    this.material.dispose();
    this.uniforms.uWaterSlopes.value.dispose();
    this.uniforms.uWaterPlaces.value.dispose();
  }
}
