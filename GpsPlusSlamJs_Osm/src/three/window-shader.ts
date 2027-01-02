/**
 * The shader of the windows: turns the rectangle of one grid
 * (`mesh/window-runs.ts`) into windows with frames, bars, a reveal and what
 * is behind the glass. Arithmetic only, no texture.
 *
 * A LITTLE DEPTH WITHOUT TRIANGLES. The look through an opening is followed to
 * the glass, which lies some centimetres back. Where it meets the side of the
 * opening first, that side is drawn: so an opening has a dark upper edge, a
 * light sill, and another one from every step along the street.
 *
 * NO FLICKER. Each pixel takes the share of a window it covers. Where a pixel
 * is as wide as a bay, that share becomes the average of the grid, so a far
 * front is one calm tone.
 *
 * THE WALL STAYS AS IT IS. What is not window has no opacity, and the sides of
 * an opening are the wall's own colour made darker: the shader never needs to
 * know what the wall looks like.
 *
 * @see window-shader.ts.md
 */

import type * as THREE from "three";

import { FRONT_LIGHT, GLAZING } from "../mesh/front-rules.js";
import { GAP_SALT } from "../mesh/window-layout.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** The uniforms all windows share. */
export interface WindowUniforms {
  /** Where the windows end, metres from the camera. */
  readonly windowReach: { value: number };
  /** Shares of lit windows in homes, at work, in shops; and how bright. */
  readonly windowLit: { readonly value: THREE.Vector4 };
}

const FLAT = /* glsl */ `
flat varying vec4 vWinA;
flat varying vec4 vWinB;
flat varying vec4 vWinC;
flat varying vec2 vWinCellM;
flat varying vec3 vWinT;
flat varying vec3 vWinEye;
varying vec2 vWinAt;
varying vec3 vWinPos;
`;

const VERTEX_HEAD = /* glsl */ `
attribute vec2 winCorner;
attribute vec3 winPlace;
attribute vec3 winSpan;
attribute vec4 winA;
attribute vec4 winB;
attribute vec4 winC;
${FLAT}`;

const VERTEX_NORMAL = /* glsl */ `
objectNormal = normalize(vec3(-winSpan.y, 0.0, winSpan.x));`;

const VERTEX_BODY = /* glsl */ `
transformed = winPlace + vec3(winSpan.x * winCorner.x, winSpan.z * winCorner.y, winSpan.y * winCorner.x);
vWinA = winA;
vWinB = winB;
vWinC = winC;
vWinAt = winCorner * winA.xy;
vWinCellM = vec2(length(winSpan.xy), winSpan.z) / winA.xy;
vWinT = normalize(vec3(winSpan.x, 0.0, winSpan.y));
vWinPos = transformed;
vWinEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;`;

/** `winUnit` is `cellUnit` of `mesh/window-layout.ts`, step by step. */
const FRAGMENT_HEAD = /* glsl */ `
${FLAT}
uniform float windowReach;
uniform vec4 windowLit;
float winUnit(int seed, int col, int row, int salt) {
  uint h = uint(seed) ^ (uint(col + 1) * 0x9e3779b1u) ^ (uint(row + 1) * 0x85ebca77u) ^ (uint(salt) * 0xc2b2ae3du);
  h ^= h >> 15u;
  h *= 0x2c1b3c6du;
  h ^= h >> 12u;
  h *= 0x297a2d39u;
  h ^= h >> 15u;
  return float(h) / 4294967296.0;
}
float winSpanOf(float x, float d, float from, float to) {
  return clamp((min(x + 0.5 * d, to) - max(x - 0.5 * d, from)) / d, 0.0, 1.0);
}
float winBar(float x, float d, float at, float wide) {
  return winSpanOf(x, d, at - 0.5 * wide, at + 0.5 * wide);
}
vec3 winFrame(int i) {
  if (i == 0) return vec3(0.72, 0.71, 0.68);
  if (i == 1) return vec3(0.62, 0.55, 0.41);
  if (i == 2) return vec3(0.17, 0.085, 0.04);
  if (i == 3) return vec3(0.045, 0.1, 0.07);
  if (i == 4) return vec3(0.045, 0.05, 0.056);
  if (i == 5) return vec3(0.014, 0.014, 0.015);
  if (i == 6) return vec3(0.36, 0.37, 0.38);
  return vec3(0.4, 0.37, 0.31);
}
`;

/**
 * What one pixel shows. In metres from the window's lower left corner: `p` on
 * the wall, `q` on the glass; `size` the window's. Leaves `winGlass` (share of
 * glass), `winGlow` (light from inside) for the later steps.
 */
const FRAGMENT_BODY = [
  /* glsl */ `
float winGlass = 0.0;
vec3 winGlow = vec3(0.0);
{
  int glazing = int(vWinB.y + 0.5) & 15;
  int frameId = int(vWinB.y + 0.5) >> 4;
  int seed = int(vWinB.z + 0.5) + 256 * int(vWinB.w + 0.5);
  int mixed = int(vWinC.y + 0.5);
  int parts = (mixed & 3) + 1;
  int altEvery = (mixed >> 2) & 3;
  float gaps = float(mixed >> 4) / 16.0;
  int last = int(vWinC.w + 0.5);
  int lightKind = last & 3;
  float deep = float(last >> 2) * 0.01;
  bool band = glazing == ${GLAZING.ribbon};
  bool strip = glazing == ${GLAZING.strip};
  vec2 cellM = vWinCellM;
  vec2 cells = vWinA.xy;
  vec2 at = clamp(vWinAt, vec2(0.0), cells - 1e-4);
  vec2 d = max(fwidth(vWinAt), vec2(1e-5));
  vec2 many = smoothstep(vec2(0.35), vec2(0.95), d);
  ivec2 cell = ivec2(floor(at));
  vec2 f = at - vec2(cell);
  vec3 share = vec3(vWinA.zw, vWinB.x) / 255.0;
  float altW = vWinC.x / 255.0;
  bool alt = altEvery > 0 && cell.x % altEvery == altEvery - 1;
  float w = share.x * (alt ? altW : 1.0);
  float high = share.z + share.y;
  float h = share.y * (alt ? max(0.6, altW) : 1.0);
  float left = 0.5 - 0.5 * w + (cell.y % 2 == 1 ? (vWinC.z - 128.0) / 127.0 : 0.0);
  float low = high - h;
  if (strip) { low = 0.0; h = 1.0; }
  float there = winUnit(seed, cell.x, cell.y, ${GAP_SALT}) < gaps ? 0.0 : 1.0;`,
  // One window of a group: its own left edge and width.
  /* glsl */ `
  float between = 0.16 / cellM.x;
  float one = (w - float(parts - 1) * between) / float(parts);
  int part = int(clamp(floor((f.x - left) / (one + between)), 0.0, float(parts - 1)));
  left += float(part) * (one + between);
  vec2 size = vec2(one, h) * cellM;
  vec2 p = (f - vec2(left, low)) * cellM;
  vec2 pix = d * cellM;
  float meanW = share.x * (altEvery == 0 ? 1.0 : 1.0 - (1.0 - altW) / float(altEvery)) * (parts > 1 ? 0.88 : 1.0);
  vec2 cover = mix(
    vec2(band ? 1.0 : winSpanOf(p.x, pix.x, 0.0, size.x), winSpanOf(p.y, pix.y, 0.0, size.y)),
    vec2(meanW, strip ? 1.0 : share.y), many);
  float all = max(many.x, many.y);
  float hole = cover.x * cover.y * mix(there, 1.0 - gaps, all);`,
  // How far the look goes aside on its way to the glass.
  /* glsl */ `
  vec3 look = normalize(vWinPos - vWinEye);
  vec3 outward = vec3(-vWinT.z, 0.0, vWinT.x);
  float into = max(0.12, -dot(look, outward));
  float sharp = 1.0 - smoothstep(0.1, 0.3, max(pix.x * into, pix.y));
  vec2 go = vec2(dot(look, vWinT), look.y) / into * deep * sharp;
  vec2 q = p + go;
  if (band) q.x = mod(q.x, cellM.x);
  vec2 past = max(max(-q, q - size), 0.0);
  if (band) past.x = 0.0;
  vec2 when = past / max(abs(go), vec2(1e-4));
  float side = step(1e-4, max(past.x, past.y));
  if (glazing == ${GLAZING.arched}) {
    float r = 0.5 * size.x;
    vec2 head = vec2(p.x - r, max(0.0, p.y - size.y + r));
    hole *= mix(1.0 - smoothstep(r - 0.7 * pix.x, r + 0.7 * pix.x, length(head)), 1.0, all);
    vec2 back = vec2(q.x - r, max(0.0, q.y - size.y + r));
    if (length(back) > r) { side = 1.0; when = vec2(1.0, q.y > size.y - 0.4 * r ? 2.0 : 0.0); }
  }
  q = clamp(q, vec2(0.0), size);`,
  // FRAME AND BARS, each as wide as it is made.
  /* glsl */ `
  float rim = 0.06, tall = 0.06;
  float bars = 0.0;
  vec2 mid = q / size;
  float flip = winUnit(seed, 0, 0, 5);
  if (glazing == ${GLAZING.casement}) {
    bars = size.x > 0.7 ? winBar(q.x, pix.x, 0.5 * size.x, 0.075) : 0.0;
    if (size.y > 1.45) bars = max(bars, winBar(q.y, pix.y, 0.7 * size.y, 0.075));
  } else if (glazing == ${GLAZING.sash}) {
    bars = winBar(q.y, pix.y, 0.5 * size.y, 0.06);
    if (flip < 0.6) bars = max(bars, winBar(q.x, pix.x, 0.5 * size.x, 0.028));
    if (flip < 0.25) bars = max(bars, winBar(mod(q.y, 0.25 * size.y), pix.y, 0.125 * size.y, 0.024));
  } else if (glazing == ${GLAZING.uneven}) {
    float turn = flip < 0.5 ? 0.32 : 0.68;
    bars = size.x > 1.0 ? winBar(q.x, pix.x, turn * size.x, 0.08) : 0.0;
  } else if (glazing == ${GLAZING.slider}) {
    rim = 0.045; tall = 0.05;
    bars = winBar(q.x, pix.x, 0.5 * size.x, 0.05);
    if (size.x > 2.6) bars = max(bars, max(winBar(q.x, pix.x, 0.25 * size.x, 0.04), winBar(q.x, pix.x, 0.75 * size.x, 0.04)));
  } else if (band) {
    rim = 0.032; tall = 0.07;
    if (size.y > 2.3) bars = winBar(q.y, pix.y, 0.3 * size.y, 0.05);
  } else if (glazing == ${GLAZING.grid}) {
    rim = 0.05;
    vec2 n = max(vec2(1.0), floor(size / vec2(0.5, 0.58) + 0.5));
    vec2 m = mod(q, size / n);
    vec2 e = size / n;
    bars = max(winBar(min(m.x, e.x - m.x), pix.x, 0.0, 0.05), winBar(min(m.y, e.y - m.y), pix.y, 0.0, 0.045));
  } else if (glazing == ${GLAZING.cottage}) {
    bars = winBar(q.x, pix.x, 0.5 * size.x, 0.07);
    float e = size.y / 3.0;
    float m = mod(q.y, e);
    bars = max(bars, winBar(min(m, e - m), pix.y, 0.0, 0.035));
  } else if (glazing == ${GLAZING.arched}) {
    bars = max(winBar(q.x, pix.x, 0.5 * size.x, 0.06), winBar(q.y, pix.y, size.y - 0.5 * size.x, 0.07));
    float m = mod(q.y, 0.9);
    bars = max(bars, 0.7 * winBar(m, pix.y, 0.45, 0.035));
  } else if (glazing == ${GLAZING.shop}) {
    rim = 0.05; tall = 0.09;
    if (size.x > 3.2) bars = winBar(q.x, pix.x, (flip < 0.5 ? 0.34 : 0.66) * size.x, 0.05);
    if (size.y > 2.3) bars = max(bars, winBar(q.y, pix.y, size.y - 0.55, 0.06));
  } else if (strip) {
    rim = 0.05; tall = 0.0;
  }
  float edgeX = min(q.x, size.x - q.x);
  float edgeY = min(q.y, size.y - q.y);
  bars = max(bars, max(winSpanOf(edgeX, pix.x, -1.0, rim), tall > 0.0 ? winSpanOf(edgeY, pix.y, -1.0, tall) : 0.0));
  bars = mix(bars, clamp(2.2 * rim / size.x + 2.0 * tall / size.y + 0.05, 0.0, 0.5), all);`,
  // WHAT IS BEHIND THE GLASS differs from window to window.
  /* glsl */ `
  float u = winUnit(seed, cell.x * 4 + part, cell.y, 2);
  float v = winUnit(seed, cell.x * 4 + part, cell.y, 3);
  vec3 frame = winFrame(frameId);
  vec3 pane = vec3(0.028, 0.034, 0.041) * (0.65 + 0.9 * u);
  float drawn = 0.0;
  if (lightKind == ${FRONT_LIGHT.home}) {
    float hang = u < 0.5 ? smoothstep(0.24 + 0.16 * v, 0.28 + 0.17 * v, abs(mid.x - 0.5)) : 0.0;
    if (v > 0.84) hang = 0.8;
    if (u > 0.86) hang = step(0.35 + 0.5 * v, mid.y);
    drawn = 0.5 * hang;
  } else if (lightKind == ${FRONT_LIGHT.work}) {
    drawn = u < 0.34 ? 0.42 * step(1.0 - v * 1.1, mid.y) : 0.0;
  }
  if (glazing == ${GLAZING.shop}) {
    float goods = winUnit(seed, int(floor(q.x / 0.55)) + 40 * cell.x, 0, 4);
    float shelf = step(mid.y, 0.16 + 0.4 * goods) * (0.3 + 0.7 * goods);
    pane = mix(vec3(0.05, 0.048, 0.045), vec3(0.2, 0.15, 0.11) * (0.5 + goods), 0.6 * shelf * sharp);
    drawn = 0.0;
  }
  drawn = mix(drawn, 0.13, all);
  pane = mix(pane, vec3(0.44, 0.42, 0.38) * (0.75 + 0.4 * v), drawn);
  float mirror = (band || strip) ? 1.0 : 0.0;
  pane = mix(pane, vec3(0.05, 0.075, 0.095) * (0.75 + 0.6 * u), 0.7 * mirror * (1.0 - drawn));`,
  // WHAT THE GLASS MIRRORS: the sky for a look from below, the houses across
  // the street for a level one. No two panes hang quite alike.
  /* glsl */ `
  float slant = look.y + 0.09 * (v - 0.5);
  float facing = 1.0 - clamp(-dot(look, outward), 0.0, 1.0);
  float mirrored = (band || strip ? 0.3 : 0.16) + 0.6 * pow(facing, 4.0);
  vec3 across = mix(vec3(0.07, 0.072, 0.07), vec3(0.2, 0.19, 0.17), 0.5 + 0.5 * sin(9.0 * v + 2.0 * mid.y));
  vec3 seen = mix(across * (slant < 0.0 ? 1.0 - min(0.6, -slant) : 1.0), vec3(0.42, 0.52, 0.62), smoothstep(0.12, 0.45, slant));
  pane = mix(pane, seen, mirrored * (1.0 - 0.5 * drawn));
  pane *= mix(1.0, 0.45 + 0.55 * smoothstep(0.0, 0.35 + deep, size.y - q.y), sharp);
  float glassy = 1.0 - bars;
  vec3 colour = mix(pane, frame, bars);
  if (strip) {`,
  // The plate between the glass of two floors.
  /* glsl */ `
    float glassAt = winSpanOf(f.y, d.y, share.z, high);
    glassAt = mix(glassAt, share.y, many.y);
    colour = mix(frame * 0.7 + 0.01, colour, glassAt);
    glassy *= glassAt;
  }
  if (glazing == ${GLAZING.open}) { colour = vec3(0.022) + 0.05 * smoothstep(0.75, 1.0, mid.y); glassy = 0.0; }
  if (glazing == ${GLAZING.gate}) {
    float rib = mod(q.y, 0.5);
    colour = mix(frame, vec3(0.3, 0.31, 0.32), 0.55) * (1.0 - 0.35 * mix(winBar(rib, pix.y, 0.25, 0.035), 0.05, all));
    glassy = 0.0;
  }`,
  // THE SIDES OF THE OPENING: the wall behind, darker above, lighter below.
  /* glsl */ `
  float opacity = 1.0;
  side *= sharp;
  bool upper = when.y >= when.x;
  float shade = upper ? (go.y > 0.0 ? 0.62 : 0.12) : 0.36;
  colour = mix(colour, vec3(0.0), side);
  opacity = mix(opacity, shade, side);
  glassy *= 1.0 - side;
  float alpha = hole * opacity;`,
  // A SILL under each window that has one, and its shadow on the wall.
  /* glsl */ `
  bool hasSill = !band && !strip && glazing != ${GLAZING.shop} && glazing != ${GLAZING.gate} && glazing != ${GLAZING.open} && low * cellM.y > 0.3;
  if (hasSill) {
    float along = winSpanOf(p.x, pix.x, -0.07, size.x + 0.07) * there * (1.0 - all);
    float sill = along * winSpanOf(p.y, pix.y, -0.08, 0.0);
    float under = along * winSpanOf(p.y, pix.y, -0.2, -0.08) * 0.28;
    float sum = alpha + sill * 0.75 + under;
    colour = sum > 0.0 ? (colour * alpha + vec3(0.5, 0.48, 0.44) * sill * 0.75) / sum : colour;
    glassy *= sum > 0.0 ? alpha / sum : 0.0;
    alpha = sum;
  }`,
  // LIGHT FROM INSIDE: homes one by one, work floor by floor.
  /* glsl */ `
  if (windowLit.w > 0.0 && lightKind != ${FRONT_LIGHT.dark}) {
    float lit = windowLit[lightKind];
    float pick = winUnit(seed, lightKind == ${FRONT_LIGHT.work} ? cell.x / 3 : cell.x, cell.y, 6);
    float on = mix(step(pick, lit), lit, all);
    vec3 warm = mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.82, 0.6), lightKind == ${FRONT_LIGHT.home} ? v : 0.6 + 0.4 * v);
    winGlow = warm * on * (0.4 + 0.6 * u) * (1.0 - 0.45 * drawn) * windowLit.w * glassy;
  }
  float ends = 1.0 - smoothstep(0.72 * windowReach, windowReach, length(vViewPosition));
  winGlass = glassy;
  diffuseColor.rgb *= colour;
  diffuseColor.a = clamp(alpha, 0.0, 1.0) * ends;
  if (diffuseColor.a < 0.004) discard;
}`,
].join("");

/**
 * Patches a standard material's program into the windows'.
 *
 * @throws Error naming the anchor when three.js renamed one.
 */
export function patchWindowShader(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniforms: WindowUniforms,
): void {
  Object.assign(shader.uniforms, uniforms);
  const patch = (
    source: string,
    parts: readonly (readonly [anchor: string, code: string])[],
  ): string =>
    parts.reduce(
      (text, [anchor, code]) =>
        insertAfterAnchor(text, anchor, `\n${code}`, "the windows' shader"),
      source,
    );
  shader.vertexShader = patch(shader.vertexShader, [
    ["#include <common>", VERTEX_HEAD],
    ["#include <beginnormal_vertex>", VERTEX_NORMAL],
    ["#include <begin_vertex>", VERTEX_BODY],
  ]);
  shader.fragmentShader = patch(shader.fragmentShader, [
    ["#include <common>", FRAGMENT_HEAD],
    ["#include <color_fragment>", FRAGMENT_BODY],
    [
      "#include <roughnessmap_fragment>",
      "roughnessFactor = mix(0.75, 0.1, winGlass);",
    ],
    ["#include <emissivemap_fragment>", "totalEmissiveRadiance += winGlow;"],
  ]);
}
