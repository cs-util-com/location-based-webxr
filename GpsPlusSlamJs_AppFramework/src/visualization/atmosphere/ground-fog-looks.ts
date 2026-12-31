/**
 * The looks of the ground fog: drifting banks on the floor of the valleys, and a
 * thinner clean haze between and beyond them. One shader function for the
 * distance haze (`AtmosphereHazeOptions.groundLayer`), and two sets of numbers.
 *
 * @see ground-fog-looks.ts.md
 */
import type * as THREE from 'three';

import { glslFloat } from '../../utils/glsl-float.js';
import { smoothstep } from '../../utils/smoothstep.js';
import { FOG_MAPS_GLSL } from './ground-fog-maps.js';

export interface GroundFogLook {
  /** The way through a bank that hides all but a third, metres. */
  readonly bankWayM: number;
  /** A bank's height over the valley's floor, metres. */
  readonly bankHeightM: number;
  /** The same way for the clean haze. */
  readonly hazeWayM: number;
  /** The height where the clean haze has thinned to e^-1, metres. */
  readonly hazeHeightM: number;
  /** The part of the land under banks at a middling hour, 0 to 1. */
  readonly cover: number;
  /** The noise repeats after this many metres; a bank is about a quarter. */
  readonly sizeM: number;
}

export const GROUND_FOG_LOOKS = Object.freeze({
  /** Few great banks with wide gaps in a stronger haze: the default. */
  m4: Object.freeze({
    bankWayM: 60,
    bankHeightM: 70,
    hazeWayM: 380,
    hazeHeightM: 28,
    cover: 0.4,
    sizeM: 12_000,
  }),
  /** Banks over about half the land, a thin haze in their gaps. */
  m2: Object.freeze({
    bankWayM: 60,
    bankHeightM: 60,
    hazeWayM: 550,
    hazeHeightM: 23,
    cover: 0.55,
    sizeM: 7000,
  }),
}) satisfies Readonly<Record<string, GroundFogLook>>;

export type GroundFogKey = keyof typeof GROUND_FOG_LOOKS;

/**
 * What a switch's text asks for: a look's key, undefined for `off`, and the
 * default for anything else, no text included.
 */
export function groundFogChoice(
  asked: string | null | undefined
): GroundFogKey | undefined {
  if (asked === 'off') return undefined;
  return asked === 'm2' ? 'm2' : 'm4';
}

/** A drop in the air has no level surface: what a flat sun gives it at least. */
const LEAST_SUN = 0.26;
/** Over this part of up a rising sun's light on the fog comes in. */
const SUN_RISES = 0.05;
/** A low sun's tone on it, whole at the horizon and gone at `up`. */
const WARM = Object.freeze({ red: 1.2, green: 0.98, blue: 0.7, up: 0.35 });
/** The eye's weights for the three colours, as `fogLuma` in GLSL. */
const LUMA: Readonly<THREE.Vector3Like> = Object.freeze({
  x: 0.2126,
  y: 0.7152,
  z: 0.0722,
});

/** The light on the ground of now, scene-linear. */
export interface GroundFogLight {
  /** What a white level surface shines back. */
  readonly level: THREE.Vector3;
  /** What one that faces the sun gets from it alone. */
  readonly sun: THREE.Vector3;
  /** The part of the sun's direction that points up. */
  readonly sunUp: number;
  /** And the part that points east: positive in the morning. */
  readonly sunEast: number;
}

/**
 * The light on the fog: what a white level surface shines back and a little
 * more, in a warmer tone, from a flat sun. Unlike the air's own colour it goes
 * down with the light on the ground, so the fog cannot glow over a land in
 * dusk. By day it has the ground's brightness and no hue: drops scatter all
 * colours alike, and the eye takes daylight for white.
 */
export function groundFogLight(
  { level, sun, sunUp }: Omit<GroundFogLight, 'sunEast'>,
  into: THREE.Vector3
): THREE.Vector3 {
  const risen = smoothstep(0, SUN_RISES, sunUp);
  const more = Math.max(0, LEAST_SUN - Math.max(0, sunUp)) * risen;
  const low = 1 - smoothstep(0, WARM.up, sunUp);
  const tone = (full: number) => 1 + (full - 1) * low * risen;
  into.copy(level).addScaledVector(sun, more);
  const grey = into.dot(LUMA);
  into.x = (grey + (into.x - grey) * low) * tone(WARM.red);
  into.y = (grey + (into.y - grey) * low) * tone(WARM.green);
  into.z = (grey + (into.z - grey) * low) * tone(WARM.blue);
  return into;
}

/**
 * A look's cover at an hour: ground fog gathers in the cool of the night, stands
 * thickest while a morning sun is low and is thin under the high sun of a summer
 * noon. By the sun alone, so a winter noon keeps more. No statement about the
 * weather of a day.
 */
export function groundFogCoverAt(
  cover: number,
  { sunUp, sunEast }: Pick<GroundFogLight, 'sunUp' | 'sunEast'>
): number {
  const morning =
    smoothstep(0.2, 0.7, sunEast) * (1 - smoothstep(0, 0.75, sunUp));
  const noon = smoothstep(0.55, 0.9, sunUp);
  return cover * (1 + 0.3 * morning - 0.4 * noon);
}

/**
 * How finely the banks are drawn. `light` takes one step through them in place of
 * three: half the lookups, and from low down their rims lie a little elsewhere.
 */
export type GroundFogQuality = 'full' | 'light';
export const GROUND_FOG_STEPS: Readonly<Record<GroundFogQuality, number>> =
  Object.freeze({ full: 3, light: 1 });

/**
 * The fog thins out between these ways from the city's middle, metres. It ends
 * inside the map of the land: beyond it no valley is known, and a fog without
 * one is a flat pattern to the horizon.
 */
export const GROUND_FOG_ENDS = Object.freeze({ fromM: 7000, toM: 14_500 });

type DriftXZ = readonly [x: number, z: number];

/**
 * How fast the fog drifts, x east and z south, metres a second. Much faster than
 * a real wind moves it: something kilometres wide, seen from kilometres away,
 * seems to stand at a wind's speed, and the fog looks painted on. `gaps` is the
 * coarser noise that opens and closes the banks: it goes another way than they
 * do, so they come and go.
 */
export const GROUND_FOG_DRIFT = Object.freeze({
  banks: Object.freeze([-32, -12] as const),
  gaps: Object.freeze([48, -72] as const),
}) satisfies Readonly<Record<string, DriftXZ>>;

/** How far a noise has drifted by now, as a `vec2` in the shader. */
const driftGlsl = ([x, z]: DriftXZ): string =>
  `vec2(${glslFloat(x)}, ${glslFloat(z)}) * fogTime`;

/** Below this many scale heights the mean density is that of one height. */
const LEVEL_SHARE = 1e-3;
/**
 * Over a way shorter than this in the banks, metres, the land under it is read
 * once: the map's cells are 210 m wide, and the steps' places lie closer.
 */
const ONE_LAND_M = 700;
/** Twice the Earth's radius, metres: for its drop under the flat frame. */
const EARTH_M = 12_742_000;

/**
 * `vec3 atmGroundLayer(vec3 surface, vec3 eye, vec3 dir, float way)`, with the
 * banks as a sum of `steps` along the way.
 *
 * `fogAir`: the banks' density per metre, 0 for off, and height, and the metres
 * beyond the edge where all is whole. `fogMix`: the clean haze's density over the
 * banks', its height, the cover and the noise's size. `fogEdge`: the edge map's
 * centre and half width; `fogLand`: the land's.
 */
export function groundFogGlsl(steps: number): string {
  return /* glsl */ `${FOG_MAPS_GLSL}
uniform vec3 fogLight;
uniform vec3 fogAir;
uniform vec4 fogMix;
uniform vec3 fogEdge;
uniform vec3 fogLand;
uniform mat4 fogFrom;
uniform float fogTime;
float fogBeyond(vec2 at) {
  vec2 place = (at - fogEdge.xy) / (2.0 * fogEdge.z) + 0.5;
  return fogEdgeTexel(place) + length(place - clamp(place, 0.0, 1.0)) * 2.0 * fogEdge.z;
}
float fogHeight(vec3 at) {
  return at.y + dot(at.xz, at.xz) / ${glslFloat(EARTH_M)};
}
/** The land at a place: height, valley floor, the country's mean. Off the map
    it is taken for a slope, which has little haze. */
vec3 fogLandAt(vec2 at, float height) {
  vec2 place = (at - fogLand.xy) / (2.0 * fogLand.z) + 0.5;
  vec2 rim = min(place, 1.0 - place);
  return mix(vec3(height, height - 60.0, height), fogLandTexel(place), smoothstep(0.0, 0.08, min(rim.x, rim.y)));
}
float fogLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** The fog takes the surface's hue away sooner than its brightness: half a
    bank over a yellow green meadow would be cream. */
vec3 fogOver(vec3 surface, vec3 fog, float keep) {
  vec3 plain = fog * fogLuma(surface) / max(fogLuma(fog), 1e-6);
  return mix(fog, mix(plain, surface, keep * keep), keep);
}
vec3 atmGroundLayer(vec3 surface, vec3 eye, vec3 dir, float way) {
  if (fogAir.x <= 0.0) return surface;
  vec3 seen = (fogFrom * vec4(eye + dir * way, 1.0)).xyz;
  float beyond = fogBeyond(seen.xz);
  if (beyond <= 0.0) return surface;
  // A circle, so that the square of the land's map never shows.
  float known = 1.0 - smoothstep(${glslFloat(GROUND_FOG_ENDS.fromM)}, ${glslFloat(GROUND_FOG_ENDS.toM)}, length(seen.xz - fogEdge.xy));
  if (known <= 0.0) return surface;
  vec3 along = mat3(fogFrom) * dir;
  float slope = abs(along.y);
  float height = fogHeight(seen);
  float soft = smoothstep(0.0, fogAir.z, beyond);
  // The part of the way beyond the edge.
  float run = min(way, beyond / max(sqrt(max(0.0, 1.0 - along.y * along.y)), 0.001));
  vec3 below = fogLandAt(seen.xz, height);
  float over = max(0.0, height - below.g);
  // The clean haze in closed form. It has no regard for water: its shape would
  // show as a dark patch.
  float rise = slope * run / fogMix.y;
  float mean = rise < ${glslFloat(LEVEL_SHARE)} ? 1.0 : (1.0 - exp(-rise)) / rise;
  float low = max(0.0, along.y) * (way - run) + 0.5 * over;
  float clear = exp(-fogAir.x * fogMix.x * run * exp(-low / fogMix.y) * mean * soft);
  vec3 haze = fogLight * vec3(0.66, 0.80, 1.0);
  vec3 hazy = fogOver(surface, haze, clear);
  float high = fogAir.y;
  // A view that stays over the highest bank takes no step.
  if (over - max(0.0, along.y) * run > 2.4 * high) return mix(surface, hazy, known);
  run = min(run, 2.2 * high / max(slope, 0.004));
  // Banks of one size over a coarser noise that drifts another way, so they
  // come and go. The coarse one is read once: along a view it hardly changes.
  vec2 slow = mat2(0.80, 0.60, -0.60, 0.80) * (seen.xz - ${driftGlsl(GROUND_FOG_DRIFT.gaps)}) / (2.7 * fogMix.w);
  // Water lies lowest: told by the map of the land, whose heights are smooth. By
  // the surface seen, a bank would have the outline of the water.
  float lowest = 1.0 - smoothstep(2.0, 25.0, below.r - below.g);
  float gaps = 1.0 - fogMix.z - 0.12 * lowest - 0.25 * fogNoiseAt(slow);
  float depth = 0.0;
  float bright = 0.0;
  float from = 0.0;
  for (float i = 1.0; i < ${glslFloat(steps + 0.5)}; i += 1.0) {
    // The steps grow with the way back from the point; how much of one lies
    // under the bank's top is worked out, so its rim has no steps.
    float to = i * i / ${glslFloat(steps * steps)};
    vec3 at = seen - along * run * 0.5 * (from + to);
    float stands = fogHeight(at);
    vec3 ground = i < 1.5 || run < ${glslFloat(ONE_LAND_M)} ? below : fogLandAt(at.xz, min(stands, height));
    float deep = smoothstep(10.0, 150.0, ground.b - ground.g);
    // How deep in the heart of a bank.
    float heart = 0.75 * fogNoiseAt((at.xz - ${driftGlsl(GROUND_FOG_DRIFT.banks)}) / fogMix.w) + 0.1 * deep - gaps;
    float top = ground.g + high * (smoothstep(-0.17, 0.17, heart) * (1.0 + deep) - 0.1);
    float span = slope * run * (to - from) + 0.9 * high;
    float part = clamp((top - stands) / span + 0.5 - 0.45 * high / span, 0.0, 1.0);
    part *= part * (3.0 - 2.0 * part) * run * (to - from);
    depth += part;
    bright += part * heart;
    from = to;
    if (depth * fogAir.x > 5.0) break;
  }
  float keep = exp(-fogAir.x * depth * soft);
  vec3 tint = mix(vec3(0.86, 0.94, 1.02), vec3(1.34, 1.36, 1.38), smoothstep(-0.1, 0.45, bright / max(depth, 1e-3)));
  return mix(surface, fogOver(hazy, mix(haze, fogLight * tint, 0.4 + 0.6 * clear), keep), known);
}`;
}
