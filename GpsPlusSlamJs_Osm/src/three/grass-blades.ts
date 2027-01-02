/**
 * One patch of grass blades as a mesh, and the material that makes every
 * instance of it another one: where its tufts stand, how high, which way they
 * lean, what blooms among them and how the wind bends them is all worked out
 * in the vertex shader from the patch's place on the Earth.
 *
 * TWO TRIANGLES A BLADE: a leaf that is widest at its knee and bends there.
 * The same four corners are also a stalk with a seed head and, laid flat, a
 * flower. No texture, so it takes none of the units the ground's light needs.
 *
 * THE ROOT HAS THE GROUND'S COLOUR and so has the whole blade at the end of
 * its reach, where it is also short: no edge shows where the grass stops.
 *
 * @see grass-blades.ts.md
 */

import * as THREE from "three";

import { GRASS_KIND } from "../mesh/grass-cover.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** The tufts of a patch stand in a grid of 4 by 4, each in its own corner. */
export const GRASS_TUFTS = 16;
/** The blades of a tuft. */
const TUFT_BLADES = 6;

/** The triangles of one patch. */
export const GRASS_PATCH_TRIANGLES = GRASS_TUFTS * TUFT_BLADES * 2;

/**
 * The numbers of an instance: its south-west corner (x, up, z) and side; the
 * slope along x and z and the corner on the lattice; the ground's colour,
 * linear, and the kind; from where to where it is seen and its tufts as bits.
 */
export const GRASS_ATTRIBUTES = [
  ["grassPlace", 4],
  ["grassTilt", 4],
  ["grassPaint", 4],
  ["grassRange", 3],
] as const;
export const GRASS_FIELDS = 15;

/** What changes from frame to frame. */
export interface GrassUniforms {
  /** The eye in the frame of the mesh. */
  readonly grassEye: { value: THREE.Vector3 };
  /** Seconds on the wind's clock. */
  readonly grassTime: { value: number };
  /** How dry the place is, 0 to 1. */
  readonly grassDry: { value: number };
  /** Where the last blade ends, metres. */
  readonly grassReach: { value: number };
}

/** The patch: four corners a blade, numbered; the shader places them. */
export function grassPatchGeometry(): THREE.InstancedBufferGeometry {
  const blades = GRASS_TUFTS * TUFT_BLADES;
  const corners = new Float32Array(blades * 4 * 2);
  const index = new Uint16Array(blades * 6);
  for (let b = 0; b < blades; b += 1) {
    for (let c = 0; c < 4; c += 1) corners.set([b, c], (b * 4 + c) * 2);
    const at = b * 4;
    index.set([at, at + 2, at + 1, at + 1, at + 2, at + 3], b * 6);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("grassBlade", new THREE.BufferAttribute(corners, 2));
  // three asks for positions, and a pass with a shader of its own (ambient
  // occlusion, shadows) then draws nothing of it.
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(blades * 4 * 3), 3),
  );
  // Without normals three lights it flat, by the plane of each triangle.
  const normals = new Float32Array(blades * 4 * 3);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.instanceCount = 0;
  return geometry;
}

const kindIs = (kind: number): string => `(grassKind == ${String(kind)})`;
const { lawn, park, meadow, rough, open } = GRASS_KIND;

const DECLARATIONS = `
attribute vec2 grassBlade;
attribute vec4 grassPlace;
attribute vec4 grassTilt;
attribute vec4 grassPaint;
attribute vec3 grassRange;
uniform vec3 grassEye;
uniform float grassTime;
uniform float grassDry;
uniform float grassReach;
varying vec3 vGrass;
uint grassBits(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float grassUnit(uint v) { return float(grassBits(v) >> 8u) / 16777216.0; }
float grassCorner(ivec2 c, uint salt) {
  return grassUnit(grassBits(uint(c.x & 65535) | (uint(c.y & 65535) << 16u)) ^ salt);
}
// Smooth patches of the meadow, 0 to 1.
float grassPatches(vec2 p, uint salt) {
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(grassCorner(c, salt), grassCorner(c + ivec2(1, 0), salt), f.x),
    mix(grassCorner(c + ivec2(0, 1), salt), grassCorner(c + ivec2(1, 1), salt), f.x),
    f.y);
}`;

/** Everything about a blade. `grassAt` is its corner, or a point if unseen. */
const BLADE = `
float grassSide = grassPlace.w;
int grassKind = int(grassPaint.w + 0.5);
float grassTuft = floor(grassBlade.x / ${TUFT_BLADES.toFixed(1)});
ivec2 grassHalves = ivec2(floor(grassTilt.zw * 2.0 + 0.5));
uint grassSeed = grassBits(grassBits(uint(grassHalves.x & 65535) | (uint(grassHalves.y & 65535) << 16u)) + uint(grassSide * 2.0));
uint tuftSeed = grassBits(grassSeed + uint(grassTuft));
uint bladeSeed = grassBits(tuftSeed + uint(grassBlade.x) * 7919u);
// North is minus z: the patch grows from its south-west corner.
vec2 grassLocal = (vec2(mod(grassTuft, 4.0), floor(grassTuft / 4.0)) + vec2(grassUnit(tuftSeed + 1u), grassUnit(tuftSeed + 2u))) * grassSide * 0.25;
vec2 grassEarth = grassTilt.zw + grassLocal;
float grassGrowth = grassPatches(grassEarth / 7.0, 11u) * 0.65 + grassPatches(grassEarth / 1.7, 23u) * 0.35;
float grassBloom = grassPatches(grassEarth / 4.3, 37u);
float bladeU = grassUnit(bladeSeed + 1u);
float bladeV = grassUnit(bladeSeed + 2u);
float bladeW = grassUnit(bladeSeed + 3u);
bool isTall = ${kindIs(meadow)} || ${kindIs(rough)} || ${kindIs(open)};
float grassTall = ${kindIs(lawn)} ? 0.055 : ${kindIs(park)} ? 0.075 : ${kindIs(meadow)} ? 0.40 : ${kindIs(rough)} ? 0.42 : 0.19;
float levelWide = pow(grassSide * 2.0, 0.75);
float grassWide = ${kindIs(open)} ? 0.014 : isTall ? 0.016 : 0.0085;
// A MEADOW STANDS IN TUFTS, a mown lawn is an even pile.
float grassSpread = isTall ? 0.11 * levelWide : 0.16 * grassSide;
float bladeH = grassTall * (0.55 + 0.75 * bladeU) * (isTall ? 0.35 + 1.25 * grassGrowth : 0.75 + 0.5 * grassGrowth);
float bladeTurn = 6.2832 * grassUnit(bladeSeed + 4u);
vec2 bladeOut = vec2(cos(bladeTurn), sin(bladeTurn));
vec2 rootXz = vec2(grassLocal.x, -grassLocal.y) + bladeOut * grassSpread * sqrt(bladeV);
vec3 grassRoot = vec3(grassPlace.x + rootXz.x, grassPlace.y + dot(rootXz, grassTilt.xy) - 0.01, grassPlace.z + rootXz.y);
float grassAway = distance(grassRoot, grassEye);
// EACH BLADE HAS ITS OWN LIMIT: one level of patches thins out while the next
// one comes, and nobody sees a ring.
float grassFrom = grassRange.x * (0.7 + 0.3 * bladeW);
float grassTo = grassRange.y * (0.7 + 0.3 * bladeW);
float grassEnd = clamp(grassAway / grassReach, 0.0, 1.0);
float grassUp = (1.0 - smoothstep(0.9 * grassTo, grassTo, grassAway))
  * (grassRange.x > 0.0 ? smoothstep(0.9 * grassFrom, grassFrom, grassAway) : 1.0)
  * (1.0 - 0.6 * smoothstep(0.35, 1.0, grassEnd))
  // NONE RIGHT BEFORE THE EYE, where one blade would hide the view.
  * smoothstep(0.5, 1.3, grassAway);
bool isBare = ((int(grassRange.z + 0.5) >> int(grassTuft)) & 1) == 0;
bool isStalk = isTall && bladeU > 0.88 && bladeV > 0.35;
// NEVER THINNER THAN A PIXEL, or far blades sparkle.
float bladeWide = max(grassWide * (0.75 + 0.6 * bladeV) * levelWide * (isStalk ? 0.6 : 1.0), grassAway * 0.0006) * grassUp;
float flowerShare = ${kindIs(meadow)} ? 0.16 * smoothstep(0.45, 0.8, grassBloom) : ${kindIs(open)} ? 0.07 * smoothstep(0.5, 0.8, grassBloom) : ${kindIs(park)} ? 0.05 * smoothstep(0.55, 0.8, grassBloom) : 0.0;
bool isFlower = grassUnit(bladeSeed + 5u) < flowerShare * (1.0 - grassDry);
bladeH *= (isStalk ? 1.3 : 1.0) * grassUp;
float bladeLean = (isStalk ? 0.12 : isTall ? 0.35 : 0.12) + (isStalk ? 0.2 : isTall ? 0.45 : 0.35) * bladeW;
// THE WIND: slow gusts that cross the meadow, and a flutter of each blade.
float gust = sin(dot(grassEarth, vec2(0.21, 0.13)) - grassTime * 0.9) + 0.5 * sin(dot(grassEarth, vec2(-0.17, 0.37)) - grassTime * 1.37);
float flutter = sin(grassTime * (2.3 + bladeU) + bladeTurn + dot(grassEarth, vec2(1.1, 0.7)));
vec2 grassWind = vec2(0.85, -0.53) * (0.09 + 0.07 * gust + 0.035 * flutter) * (1.0 - smoothstep(0.5, 0.8, grassEnd));
vec2 tipOut = bladeH * (bladeOut * bladeLean + grassWind * 1.6);
float tipH = bladeH * sqrt(max(0.2, 1.0 - bladeLean * bladeLean));
float knee = isStalk ? 0.8 : isTall ? 0.45 : 0.38;
vec3 kneeAt = vec3(tipOut.x * knee * knee, tipH * (isStalk ? 0.84 : isTall ? 0.54 : 0.46), tipOut.y * knee * knee);
vec2 toEye = normalize(grassEye.xz - grassRoot.xz + vec2(1e-4, 0.0));
// HALF TURNED TO THE EYE: an edge-on blade is a waste of two triangles.
vec2 across = vec2(-bladeOut.y, bladeOut.x);
vec2 facing = vec2(-toEye.y, toEye.x);
across = normalize(across + facing * (dot(across, facing) < 0.0 ? -0.9 : 0.9));
int corner = int(grassBlade.y + 0.5);
vec3 grassAt = grassRoot;
float grassLight = isTall ? 0.5 : 0.72;
if (isFlower) {
  float petal = (isTall ? 0.017 : 0.011) * (0.8 + 0.5 * bladeV) * sqrt(levelWide) * grassUp;
  vec2 to = corner == 0 ? bladeOut : corner == 3 ? -bladeOut : vec2(-bladeOut.y, bladeOut.x) * (corner == 1 ? 1.0 : -1.0);
  grassAt += vec3(tipOut.x + to.x * petal, tipH * 1.02 + 0.012 * grassUp + to.y * petal * 0.5, tipOut.y + to.y * petal);
  grassLight = 1.0;
} else if (corner == 3) {
  grassAt += vec3(tipOut.x, tipH, tipOut.y);
  grassLight = 1.35;
} else if (corner > 0) {
  grassAt += kneeAt + vec3(across.x, 0.0, across.y) * bladeWide * (corner == 1 ? -1.0 : 1.0);
  grassLight = 1.0;
}
if (isBare || grassUp <= 0.0) grassAt = grassPlace.xyz;
float grassTone = grassUnit(tuftSeed + 3u) - 0.5;
vec3 grassHue = mix(vec3(1.0), grassTone > 0.0 ? vec3(1.16, 1.05, 0.72) : vec3(0.84, 0.97, 0.9), abs(grassTone) * 1.5);
float strawness = (${kindIs(rough)} ? 0.35 : isTall ? 0.12 : 0.0) + (isTall ? 0.5 : 0.12) * grassDry;
strawness = bladeV < strawness ? 0.7 : 0.0;
if (isStalk && corner > 0) strawness = 0.75;
float grassBright = dot(grassPaint.rgb, vec3(0.3, 0.6, 0.1));
vec3 bladePaint = mix(grassPaint.rgb * grassHue, vec3(1.5, 1.3, 0.72) * grassBright, strawness) * (0.92 + 0.2 * bladeV);
if (isFlower) {
  float which = ${kindIs(park)} ? 0.0 : fract(grassPatches(grassEarth / 9.0, 53u) * 3.0 + bladeW * 0.3);
  bladePaint = which < 0.4 ? vec3(0.86, 0.85, 0.78) : which < 0.7 ? vec3(0.83, 0.62, 0.07) : which < 0.88 ? vec3(0.44, 0.27, 0.6) : vec3(0.72, 0.22, 0.2);
}
float grassPlain = smoothstep(0.3, 0.95, grassEnd);
vGrass = mix(bladePaint * grassLight, grassPaint.rgb, grassPlain);
// LIT AS THE GROUND, a little by its lean: real normals make it a dark rug.
objectNormal = normalize(vec3(-grassTilt.x, 1.0, -grassTilt.y) + vec3(bladeOut.x, 0.0, bladeOut.y) * 0.12 * (1.0 - grassPlain));`;

/**
 * The material of the blades, lit like the ground. It brings its own hook and
 * program key; patches that come later chain on to them.
 */
export function grassMaterial(
  uniforms: GrassUniforms,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const [inVertex, inFragment] = ["grass: vertex", "grass: fragment"];
    let vertex = shader.vertexShader;
    for (const [anchor, code] of [
      ["#include <common>", DECLARATIONS],
      ["#include <beginnormal_vertex>", BLADE],
      ["#include <begin_vertex>", "\ntransformed = grassAt;"],
    ] as const) {
      vertex = insertAfterAnchor(vertex, anchor, code, inVertex);
    }
    shader.vertexShader = vertex;
    let fragment = shader.fragmentShader;
    for (const [anchor, code] of [
      ["#include <common>", "\nvarying vec3 vGrass;"],
      ["#include <color_fragment>", "\ndiffuseColor.rgb *= vGrass;"],
      // Both sides of a blade are lit as the ground is, from above.
      ["#include <normal_fragment_begin>", "\nnormal = normalize(vNormal);"],
    ] as const) {
      fragment = insertAfterAnchor(fragment, anchor, code, inFragment);
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => "grass-blades";
  return material;
}
