/**
 * The ground between the tufts of grass near the camera: soft patches of dry,
 * fresh and deep green, and small facets in the low-poly way, in the paint's
 * own colour. Arithmetic only: no texture, no geometry, no draw.
 *
 * @see meadow-ground.ts.md
 */

import type * as THREE from "three";

import { insertAfterAnchor } from "./shader-anchor.js";

/** The patches are whole up to here and gone from there, metres. */
const MEADOW_PATCHES_M = [50, 170] as const;
/** The same of the facets: small, so they end sooner. */
const MEADOW_FACETS_M = [10, 38] as const;

/** `meadowFacet`: a number for each triangle of a slanted net. */
const DECLARATIONS = /* glsl */ `
uniform vec2 meadowOffset;
varying vec2 vMeadowXz;
float meadowRandom(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float meadowNoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(meadowRandom(i), meadowRandom(i + vec2(1.0, 0.0)), f.x),
    mix(meadowRandom(i + vec2(0.0, 1.0)), meadowRandom(i + vec2(1.0, 1.0)), f.x),
    f.y) * 2.0 - 1.0;
}
float meadowFacet(vec2 p) {
  vec2 s = vec2(p.x - p.y * 0.57735, p.y * 1.1547);
  vec2 i = floor(s), f = s - i;
  return meadowRandom(i * 2.0 + vec2(f.x > f.y ? 1.0 : 0.0, 0.5)) * 2.0 - 1.0;
}
`;

const smooth = ([from, to]: readonly [number, number]): string =>
  `1.0 - smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, meadowAway)`;

/** GREEN GROUND ONLY: the paint's colour says where grass is. */
const COLOUR = /* glsl */ `
{
  float meadowAway = length(vViewPosition);
  float meadowNear = ${smooth(MEADOW_PATCHES_M)};
  vec3 meadowWas = diffuseColor.rgb;
  float meadowGreen = smoothstep(0.05, 0.25, (meadowWas.g - max(meadowWas.r, meadowWas.b)) / max(meadowWas.g, 0.001));
  if (meadowNear * meadowGreen > 0.0) {
    vec2 p = vec2(vMeadowXz.x, -vMeadowXz.y) + meadowOffset;
    float wave = meadowNoise(p / 9.0) * 0.6 + meadowNoise(p / 2.6 + 17.0) * 0.4;
    vec3 tone = mix(vec3(1.0), wave > 0.0 ? vec3(1.3, 1.14, 0.86) : vec3(0.66, 0.84, 0.7), min(1.0, abs(wave) * 1.5));
    float facet = meadowFacet((p + wave * 0.5) / 0.55) * (${smooth(MEADOW_FACETS_M)});
    diffuseColor.rgb *= mix(vec3(1.0), tone * (1.0 + 0.09 * facet), meadowNear * meadowGreen);
  }
}`;

/**
 * Patches the shader of a lit ground material whose world xz plane is east and
 * minus north. `offset` is added to east and north, so that the patches stay
 * on the Earth when the scene gets another origin. For a page to chain onto
 * its other patches; after `applyGroundTint` or before makes no difference.
 */
export function patchMeadowGround(
  shader: THREE.WebGLProgramParametersWithUniforms,
  offset: { readonly value: THREE.Vector2 },
): void {
  const where = "meadow ground: the shader";
  shader.uniforms["meadowOffset"] = offset;
  const into = (source: string, anchor: string, code: string): string =>
    insertAfterAnchor(source, anchor, code, where);
  shader.vertexShader = into(
    into(shader.vertexShader, "#include <common>", "\nvarying vec2 vMeadowXz;"),
    "#include <begin_vertex>",
    "\nvMeadowXz = (modelMatrix * vec4(transformed, 1.0)).xz;",
  );
  shader.fragmentShader = into(
    into(shader.fragmentShader, "#include <common>", DECLARATIONS),
    "#include <color_fragment>",
    COLOUR,
  );
}
