/**
 * Looks for the haze around the drawn city (`cityhaze=a` to `d` and `m1` to `m4`),
 * each one a function in the haze's own shader (`HazeGroundLayerLook`): clean low
 * air, air by the place it lies over, fog in the hollows, land that pales like a
 * watercolour, and four mixes of fog banks and clean air. All lie on the land,
 * under the air, in the ground's own light.
 *
 * @see haze-looks.ts.md
 */
import type { HazeGroundLayerAir } from "gps-plus-slam-app-framework/visualization/atmosphere/haze-ground-layer";
import * as THREE from "three";

import { smoothstep } from "./easing.js";

/** A drop in the air has no level surface: what a flat sun gives it at least. */
const LEAST_SUN = 0.26;
/** Over this part of up a rising sun's light on the haze comes in. */
const SUN_RISES = 0.05;
/** A low sun's tone on it, whole at the horizon and gone at `up`. */
const WARM = Object.freeze({ red: 1.2, green: 0.98, blue: 0.7, up: 0.35 });

/** The eye's weights for the three colours, as `hazeLuma` in GLSL. */
const LUMA: Readonly<THREE.Vector3Like> = Object.freeze({
  x: 0.2126,
  y: 0.7152,
  z: 0.0722,
});
const grey = new THREE.Vector3();

/**
 * The light on the haze: what a white level surface shines back (`level`), and
 * a little more, in a warmer tone, from a flat sun (`sun`, its light on a surface that faces it;
 * `sunUp` the part of its direction that points up). Unlike the air's own
 * colour it goes down with the light on the ground, so the haze cannot glow
 * over a land in dusk. By day it has the ground's brightness and no hue: drops
 * scatter all colours alike, and the eye takes daylight for white.
 */
export function hazeLight(
  level: THREE.Vector3,
  sun: THREE.Vector3,
  sunUp: number,
  into: THREE.Vector3,
): THREE.Vector3 {
  const risen = smoothstep(Math.min(1, Math.max(0, sunUp / SUN_RISES)));
  const more = Math.max(0, LEAST_SUN - Math.max(0, sunUp)) * risen;
  const low = 1 - smoothstep(Math.min(1, Math.max(0, sunUp / WARM.up)));
  const tone = (full: number) => 1 + (full - 1) * low * risen;
  into.copy(level).addScaledVector(sun, more);
  into.lerp(grey.setScalar(into.dot(LUMA)), 1 - low);
  into.x *= tone(WARM.red);
  into.y *= tone(WARM.green);
  into.z *= tone(WARM.blue);
  return into;
}

/**
 * A surface behind a haze that lets `keep` of it through: the haze takes its
 * hue away sooner than its brightness, or half a bank over a yellow green
 * meadow is cream. The twin of the GLSL `hazeOver`.
 */
export function hazeOver(
  surface: Readonly<THREE.Vector3>,
  haze: Readonly<THREE.Vector3>,
  keep: number,
): THREE.Vector3 {
  const share = surface.dot(LUMA) / Math.max(haze.dot(LUMA), 1e-6);
  const plain = haze.clone().multiplyScalar(share);
  return haze.clone().lerp(plain.lerp(surface, keep * keep), keep);
}

/** Below this many scale heights the mean density is that of one height. */
const LEVEL_SHARE = 1e-3;

/**
 * The optical depth of a low haze that follows the land, before a point on it
 * `beyondM` past the edge: the twin of the GLSL `hazeDepth`. Seen from above
 * the haze lies on the point's own height; a point over the eye rises out of
 * the haze the eye stands in.
 */
export function hazeLookDepth(
  view: {
    readonly up: number;
    readonly wayM: number;
    readonly beyondM: number;
  },
  { densityPerM, heightM, softM }: HazeGroundLayerAir,
): number {
  const { up, wayM, beyondM } = view;
  const flat = Math.sqrt(Math.max(0, 1 - up * up));
  const run = Math.min(wayM, beyondM / Math.max(flat, 1e-3));
  const low = up > 0 ? up * (wayM - run) : 0;
  const rise = (Math.abs(up) * run) / heightM;
  const mean = rise < LEVEL_SHARE ? 1 : (1 - Math.exp(-rise)) / rise;
  const soft = smoothstep(Math.min(1, Math.max(0, beyondM / softM)));
  return densityPerM * run * Math.exp(-low / heightM) * mean * soft;
}

const COMMON = /* glsl */ `
uniform vec3 hazeLight;
uniform sampler2D hazeLand;
uniform vec4 hazeLandSquare;
uniform float hazeTime;
/** The point seen, in the layer's frame, and the way to it. */
struct HazeView { vec3 at; vec3 dir; float way; float beyond; float height; };
float hazeHeight(vec3 at) {
  return at.y + dot(at.xz, at.xz) / 12742000.0;
}
HazeView hazeView(vec3 eye, vec3 dir, float way) {
  vec3 at = (atmLayerFrom * vec4(eye + dir * way, 1.0)).xyz;
  return HazeView(at, mat3(atmLayerFrom) * dir, way, atmLayerBeyond(at.xz), hazeHeight(at));
}
float hazeRun(HazeView v) {
  return min(v.way, v.beyond / max(sqrt(max(0.0, 1.0 - v.dir.y * v.dir.y)), 0.001));
}
float hazeDepth(HazeView v, float density, float scale) {
  float run = hazeRun(v);
  float low = v.dir.y > 0.0 ? v.dir.y * (v.way - run) : 0.0;
  float rise = abs(v.dir.y) * run / scale;
  float mean = rise < 0.001 ? 1.0 : (1.0 - exp(-rise)) / rise;
  return density * run * exp(-low / scale) * mean * smoothstep(0.0, atmLayerAir.z, v.beyond);
}
/** The land at a place: height, valley floor, the country's mean. Off the map
    it is taken for a slope, which has little haze. */
vec3 hazeLandAt(vec2 at, float height) {
  vec2 place = (at - hazeLandSquare.xy) / (2.0 * hazeLandSquare.z) + 0.5;
  vec3 land = texture2D(hazeLand, clamp(place, 0.0, 1.0)).rgb;
  vec2 rim = min(place, 1.0 - place);
  return mix(vec3(height, height - 60.0, height), land, hazeLandSquare.w * smoothstep(0.0, 0.08, min(rim.x, rim.y)));
}
float hazeLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** The haze takes the surface's hue away sooner than its brightness. */
vec3 hazeOver(vec3 surface, vec3 haze, float keep) {
  vec3 plain = haze * hazeLuma(surface) / max(hazeLuma(haze), 1e-6);
  return mix(haze, mix(plain, surface, keep * keep), keep);
}
`;

/** Clean air: one light, slightly blue white, low over all land. */
const CLEAN = /* glsl */ `${COMMON}
vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land) {
  if (atmLayerAir.x <= 0.0) return surface;
  HazeView v = hazeView(eye, dir, way);
  if (v.beyond <= 0.0) return surface;
  // Hills over the city stand out: along a level view the closed form alone
  // would fill them up to the camera's own height.
  float density = atmLayerAir.x * exp(-max(0.0, v.height) / 60.0);
  float keep = exp(-hazeDepth(v, density, atmLayerAir.y));
  return mix(hazeLight * vec3(0.92, 1.04, 1.18), surface, mix(1.0, keep, 0.35 + 0.65 * land));
}`;

/**
 * By place: thin and warm over a town, more and cooler over woods and water,
 * deep in the valleys, nearly none on the ridges.
 */
const BY_PLACE = /* glsl */ `${COMMON}
vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land) {
  if (atmLayerAir.x <= 0.0) return surface;
  HazeView v = hazeView(eye, dir, way);
  if (v.beyond <= 0.0) return surface;
  vec3 ground = hazeLandAt(v.at.xz, v.height);
  float ridge = smoothstep(15.0, 100.0, v.height - ground.g);
  float valley = smoothstep(35.0, 160.0, ground.b - v.height) * (1.0 - ridge);
  vec2 place = clamp((v.at.xz - atmLayerSquare.xy) / (2.0 * atmLayerSquare.z) + 0.5, 0.0, 1.0);
  float town = texture2D(atmLayerMap, place).g * (1.0 - smoothstep(2500.0, 6000.0, v.beyond));
  float dark = 1.0 - smoothstep(0.03, 0.12, hazeLuma(surface) / max(hazeLuma(hazeLight), 1e-6));
  float moist = max(dark, 1.0 - land) * (1.0 - town);
  float density = atmLayerAir.x * mix(1.0, 0.4, town) * (1.0 + 0.5 * moist) * (1.0 + 1.5 * valley) * mix(1.0, 0.01, ridge);
  float scale = atmLayerAir.y * mix(1.0, 0.7, town) * (1.0 + 1.6 * valley);
  vec3 tint = mix(vec3(0.86, 0.97, 1.06), vec3(0.92, 0.94, 0.95), town);
  tint = mix(tint, vec3(0.62, 0.84, 0.90), moist);
  tint = mix(tint, vec3(0.70, 0.86, 1.08), valley);
  return mix(hazeLight * tint, surface, exp(-hazeDepth(v, density, scale)));
}`;

/**
 * Fog banks on the floor of the valleys, by a sum along the way: their top goes
 * up and down with a noise that drifts, so banks and gaps come and go. The
 * octaves are turned and scaled by numbers without a common measure.
 */
const HOLLOWS = /* glsl */ `${COMMON}
float hazeHash(vec2 at) {
  vec3 p = fract(vec3(at.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float hazeNoise(vec2 at) {
  vec2 from = floor(at);
  vec2 way = at - from;
  way = way * way * way * (way * (way * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hazeHash(from), hazeHash(from + vec2(1.0, 0.0)), way.x),
    mix(hazeHash(from + vec2(0.0, 1.0)), hazeHash(from + 1.0), way.x), way.y);
}
float hazeBanks(vec2 at) {
  vec2 a = (at + vec2(4.0, 1.5) * hazeTime) / 1700.0;
  vec2 b = mat2(0.80, 0.60, -0.60, 0.80) * (at + vec2(2.5, 3.0) * hazeTime) / 610.0;
  vec2 c = mat2(0.28, 0.96, -0.96, 0.28) * (at + vec2(5.0, -1.0) * hazeTime) / 233.0;
  return 0.55 * hazeNoise(a) + 0.3 * hazeNoise(b) + 0.15 * hazeNoise(c);
}
vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land) {
  if (atmLayerAir.x <= 0.0) return surface;
  HazeView v = hazeView(eye, dir, way);
  if (v.beyond <= 0.0) return surface;
  float slope = max(abs(v.dir.y), 0.004);
  float run = min(hazeRun(v), 2.0 * atmLayerAir.y / slope);
  float depth = 0.0;
  float bright = 0.0;
  for (float i = 0.0; i < 8.0; i += 1.0) {
    float t = (i + 0.5) / 8.0;
    vec3 at = v.at - v.dir * run * t * t;
    float height = hazeHeight(at);
    vec3 ground = hazeLandAt(at.xz, min(height, v.height));
    float deep = smoothstep(10.0, 150.0, ground.b - ground.g);
    float bank = smoothstep(0.34, 0.68, hazeBanks(at.xz) + 0.12 * deep);
    float top = ground.g + atmLayerAir.y * (bank * (1.0 + deep) - 0.1);
    float part = smoothstep(0.0, 0.7 * atmLayerAir.y, top - height) * run * 2.0 * t / 8.0;
    depth += part;
    bright += part * bank;
  }
  float soft = smoothstep(0.0, atmLayerAir.z, v.beyond);
  float keep = exp(-atmLayerAir.x * depth * soft);
  vec3 tint = mix(vec3(0.70, 0.80, 0.92), vec3(0.98, 1.02, 1.06), bright / max(depth, 1e-3));
  return hazeOver(surface, hazeLight * tint, keep);
}`;

/**
 * No haze at all: the land keeps its own colours, but they pale with the way
 * from the city, as at the edge of a watercolour.
 */
const WATERCOLOUR = /* glsl */ `${COMMON}
vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land) {
  if (atmLayerAir.x <= 0.0) return surface;
  HazeView v = hazeView(eye, dir, way);
  if (v.beyond <= 0.0) return surface;
  float white = max(hazeLuma(hazeLight), 1e-6);
  float own = max(hazeLuma(surface), 1e-6);
  vec3 hue = min(surface / own, vec3(2.5));
  float tone = 0.66 * pow(min(own / white, 1.0) / 0.25, 0.22);
  vec3 pale = hazeLight * vec3(0.95, 1.0, 1.06) * mix(vec3(1.0), hue, 0.55) * min(tone, 0.74);
  float share = atmLayerAir.x * (0.35 * smoothstep(0.0, atmLayerAir.z, v.beyond) + 0.55 * smoothstep(0.0, 6000.0, v.beyond));
  return mix(surface, pale, min(share, 0.95));
}`;

/**
 * Fog banks with gaps, and a thinner clean haze between and beyond them: the
 * haze is `CLEAN`'s closed form over the valley's floor, bluer and darker than
 * the banks, which are a sum of three steps along the way. The banks' noise
 * comes from a texture, and a view that stays over the highest bank takes no
 * step at all.
 */
const MIX = /* glsl */ `${COMMON}
uniform sampler2D hazeNoise;
/** The haze's density over the banks', its height; the banks' cover and size. */
uniform vec4 hazeMix;
vec3 atmLayerLook(vec3 surface, vec3 eye, vec3 dir, float way, float land) {
  if (atmLayerAir.x <= 0.0) return surface;
  HazeView v = hazeView(eye, dir, way);
  if (v.beyond <= 0.0) return surface;
  vec3 below = hazeLandAt(v.at.xz, v.height);
  float over = max(0.0, v.height - below.g);
  float thin = hazeDepth(v, atmLayerAir.x * hazeMix.x * exp(-over / (2.0 * hazeMix.y)), hazeMix.y);
  // Water is as hazy as land here, or its shape shows as a dark patch.
  float clear = exp(-thin);
  vec3 haze = hazeLight * vec3(0.66, 0.80, 1.0);
  vec3 seen = hazeOver(surface, haze, clear);
  float run = hazeRun(v);
  float high = atmLayerAir.y;
  if (over - max(0.0, v.dir.y) * run > 2.4 * high) return seen;
  run = min(run, 2.2 * high / max(abs(v.dir.y), 0.004));
  // Banks of one size over a slower noise that drifts another way, so they
  // come and go. The slow one is read once: along a view it hardly changes.
  vec2 slow = mat2(0.80, 0.60, -0.60, 0.80) * (v.at.xz + vec2(-6.0, 9.0) * hazeTime) / (2.7 * hazeMix.w);
  // Water lies lowest: told by the map of the land, whose heights are smooth. By
  // the surface seen, a bank would have the outline of the water.
  float lowest = 1.0 - smoothstep(2.0, 25.0, below.r - below.g);
  float gaps = 1.0 - hazeMix.z - 0.12 * lowest - 0.25 * texture2D(hazeNoise, slow).r;
  float depth = 0.0;
  float bright = 0.0;
  float from = 0.0;
  for (float i = 1.0; i < 3.5; i += 1.0) {
    // The steps grow with the way back from the point; how much of one lies
    // under the bank's top is worked out, so its rim has no steps.
    float to = i * i / 9.0;
    float middle = 0.5 * (from + to);
    vec3 at = v.at - v.dir * run * middle;
    float height = hazeHeight(at);
    vec3 ground = i < 1.5 ? below : hazeLandAt(at.xz, min(height, v.height));
    float deep = smoothstep(10.0, 150.0, ground.b - ground.g);
    vec2 place = (at.xz + vec2(4.0, 1.5) * hazeTime) / hazeMix.w;
    // How deep in the heart of a bank.
    float heart = 0.75 * texture2D(hazeNoise, place).r + 0.1 * deep - gaps;
    float bank = smoothstep(-0.17, 0.17, heart);
    float top = ground.g + high * (bank * (1.0 + deep) - 0.1);
    float span = abs(v.dir.y) * run * (to - from) + 0.9 * high;
    float part = clamp((top - height) / span + 0.5 - 0.45 * high / span, 0.0, 1.0);
    part *= part * (3.0 - 2.0 * part) * run * (to - from);
    depth += part;
    bright += part * heart;
    from = to;
    if (depth * atmLayerAir.x > 5.0) break;
  }
  float keep = exp(-atmLayerAir.x * depth * smoothstep(0.0, atmLayerAir.z, v.beyond));
  vec3 tint = mix(vec3(0.86, 0.94, 1.02), vec3(1.34, 1.36, 1.38), smoothstep(-0.1, 0.45, bright / max(depth, 1e-3)));
  return hazeOver(seen, mix(haze, hazeLight * tint, 0.4 + 0.6 * clear), keep);
}`;

/** The clean haze and the banks of a mix, beside its `air`, which is the banks'. */
export interface HazeMix {
  /** The clean haze's density over the banks'. */
  readonly thinShare: number;
  /** The height over a valley's floor where it has thinned to e^-1, metres. */
  readonly thinHeightM: number;
  /** The part of the land under banks at a middling hour, 0 to 1. */
  readonly cover: number;
  /** The noise repeats after this many metres; a bank is about a quarter. */
  readonly sizeM: number;
}

/**
 * A mix's cover at an hour: ground fog gathers in the cool of the night, stands
 * thickest while a morning sun is low and is thin under the high sun of a summer
 * noon. By the sun alone, so a winter noon keeps more. No statement about the
 * weather of a day.
 */
export function hazeCoverAt(
  cover: number,
  { sunUp, sunEast }: { readonly sunUp: number; readonly sunEast: number },
): number {
  const clamped = (t: number) => smoothstep(Math.min(1, Math.max(0, t)));
  const morning = clamped((sunEast - 0.2) / 0.5) * (1 - clamped(sunUp / 0.75));
  const noon = clamped((sunUp - 0.55) / 0.35);
  return cover * (1 + 0.3 * morning - 0.4 * noon);
}

/** A look: its shader and its air at strength 1. */
interface HazeLook {
  readonly glsl: string;
  readonly air: HazeGroundLayerAir;
  readonly mix?: HazeMix;
}

const mixed = (
  bank: { readonly wayM: number; readonly heightM: number },
  haze: { readonly wayM: number; readonly heightM: number },
  { cover, sizeM }: { readonly cover: number; readonly sizeM: number },
) => ({
  glsl: MIX,
  air: { densityPerM: 1 / bank.wayM, heightM: bank.heightM, softM: 500 },
  mix: {
    thinShare: bank.wayM / haze.wayM,
    thinHeightM: haze.heightM,
    cover,
    sizeM,
  },
});

/**
 * `heightM` is the height over the land where the haze has thinned to e^-1, a
 * little over a third (for `c` the height of its banks); `d` has none, and its
 * density is a share.
 */
export const HAZE_LOOKS = Object.freeze({
  a: { glsl: CLEAN, air: { densityPerM: 1 / 300, heightM: 23, softM: 500 } },
  b: { glsl: BY_PLACE, air: { densityPerM: 1 / 200, heightM: 22, softM: 600 } },
  c: { glsl: HOLLOWS, air: { densityPerM: 1 / 60, heightM: 42, softM: 500 } },
  d: { glsl: WATERCOLOUR, air: { densityPerM: 1, heightM: 1, softM: 1800 } },
  // A few low banks, and the haze does the rest.
  m1: mixed(
    { wayM: 90, heightM: 42 },
    { wayM: 550, heightM: 23 },
    { cover: 0.45, sizeM: 7000 },
  ),
  // Dense banks over about half the land, a thin haze in their gaps.
  m2: mixed(
    { wayM: 60, heightM: 60 },
    { wayM: 550, heightM: 23 },
    { cover: 0.55, sizeM: 7000 },
  ),
  // A sea of fog that hills stand out of, in nearly clear air.
  m3: mixed(
    { wayM: 45, heightM: 75 },
    { wayM: 1100, heightM: 23 },
    { cover: 0.7, sizeM: 7000 },
  ),
  // Few great banks with wide gaps in the strongest haze of the four.
  m4: mixed(
    { wayM: 60, heightM: 70 },
    { wayM: 380, heightM: 28 },
    { cover: 0.4, sizeM: 12_000 },
  ),
}) satisfies Readonly<Record<string, HazeLook>>;

/** A look's mix; undefined for one without banks and haze together. */
export function hazeMixOf(look: HazeLookKey): HazeMix | undefined {
  return (HAZE_LOOKS[look] as HazeLook).mix;
}

export type HazeLookKey = keyof typeof HAZE_LOOKS;
