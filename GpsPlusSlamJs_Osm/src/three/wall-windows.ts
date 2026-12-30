/**
 * Windows on the city's walls: a fragment-shader patch that turns a chunk's
 * packed fronts (`mesh/wall-fronts.ts`) into windows, with no triangle and no
 * draw call more.
 *
 * NO FLICKER, BY INTEGRATION. A pattern sampled once per pixel shimmers as
 * soon as a window is smaller than a pixel. Every shape here is a box, and a
 * train of boxes has an exact integral, so each pixel takes the share of
 * window it really covers. Far away that share becomes one even tone by
 * itself, and the fade to the smooth wall then blends two even tones.
 *
 * @see wall-windows.ts.md
 */

import * as THREE from "three";

import { FRONT_GROUND, FRONT_PATTERN } from "../mesh/front-rules.js";
import {
  FRONT_DOOR,
  FRONT_STEPS,
  GROUND_RATIO_STEPS,
  WALL_FRONT_BYTES,
} from "../mesh/wall-fronts.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/**
 * How a window is drawn: `engraved` a shade darker than its wall, `glass`
 * dark and smooth so the sky shows in it, `framed` glass with a light frame
 * and a sill.
 */
export const WINDOW_LOOKS = ["engraved", "glass", "framed"] as const;
export type WindowLook = (typeof WINDOW_LOOKS)[number];

/** Where the windows begin to fade into the smooth wall, metres. */
export const WINDOW_FADE_M = 350;
/** The fade ends at this multiple of its start. */
const FADE_LENGTH = 1.8;

/** The windows of one renderer: the look, and the uniforms its walls share. */
export interface WallWindows {
  readonly look: WindowLook;
  readonly fade: { readonly value: THREE.Vector2 };
  readonly lit: { readonly value: THREE.Vector4 };
  /** TRIAL looks of the surfaces, by name. */
  readonly tries?: ReadonlySet<string>;
}

/** @throws RangeError for a fade distance that is not positive and finite. */
export function createWallWindows(
  look: WindowLook,
  fadeM: number = WINDOW_FADE_M,
  tries: ReadonlySet<string> = new Set(),
): WallWindows {
  if (!Number.isFinite(fadeM) || fadeM <= 0) {
    throw new RangeError(`window fade must be > 0 m, got ${String(fadeM)}`);
  }
  return {
    look,
    tries,
    fade: { value: new THREE.Vector2(fadeM, fadeM * FADE_LENGTH) },
    lit: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
}

/** The shares of windows with a light on, 0 to 1, and how bright one is. */
export interface WindowLight {
  readonly home: number;
  readonly work: number;
  readonly shop: number;
  /** Radiance of a lit window in the scene's units. */
  readonly level: number;
}

/** Radiance of a lit window beside the night scene's exposure. */
const LIT_LEVEL = 0.55;

/**
 * The lights for a sun height and a solar hour: none by day, most in the
 * homes in the evening, few of any kind after eleven.
 */
export function windowLightAt(
  sunElevationDeg: number,
  solarHour: number,
): WindowLight {
  const dusk = THREE.MathUtils.clamp((4 - sunElevationDeg) / 8, 0, 1);
  const late = solarHour >= 23 || solarHour < 5;
  return {
    home: dusk * (late ? 0.08 : 0.42),
    work: dusk * (late ? 0.05 : 0.2),
    shop: dusk * (late ? 0.25 : 0.8),
    level: LIT_LEVEL * dusk,
  };
}

/** Sets the lights of every wall drawn with `windows`: a uniform write. */
export function setWindowLight(windows: WallWindows, light: WindowLight): void {
  windows.lit.value.set(light.home, light.work, light.shop, light.level);
}

const VERTEX_HEAD = /* glsl */ `
attribute vec2 aFrontAt;
attribute vec4 aFrontGrid;
attribute vec4 aFrontSize;
varying vec2 vFrontAt;
flat varying vec4 vFrontGrid;
flat varying vec4 vFrontSize;
varying vec3 vFrontPos;
flat varying vec3 vFrontN;
flat varying vec3 vFrontEye;
`;

const VERTEX_BODY = /* glsl */ `
vFrontPos = position;
vFrontN = normal;
vFrontEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vFrontAt = aFrontAt / ${FRONT_STEPS.toFixed(1)};
vFrontGrid = aFrontGrid;
vFrontSize = aFrontSize;
`;

/**
 * `boxesTo(x, a, w)`: how much of a train of boxes, one from `a` to `a + w` in
 * each unit cell, lies below `x`. `boxes`: the share of the pixel at `x`, wide
 * `d`, that those boxes cover, for the cells 0 to `n` alone. `span`: the same
 * for one box.
 */
const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vFrontAt;
flat varying vec4 vFrontGrid;
flat varying vec4 vFrontSize;
uniform vec2 windowFade;
uniform vec4 windowLit;
varying vec3 vFrontPos;
flat varying vec3 vFrontN;
flat varying vec3 vFrontEye;
float boxesTo(float x, float a, float w) {
  return floor(x) * w + clamp(fract(x) - a, 0.0, w);
}
float boxes(float x, float d, float n, float a, float w) {
  return (boxesTo(clamp(x + 0.5 * d, 0.0, n), a, w)
        - boxesTo(clamp(x - 0.5 * d, 0.0, n), a, w)) / d;
}
float span(float x, float d, float from, float to) {
  return max(0.0, min(x + 0.5 * d, to) - max(x - 0.5 * d, from)) / d;
}
float windowHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float surfNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(windowHash(vec3(i, 7.0)), windowHash(vec3(i + vec2(1.0, 0.0), 7.0)), f.x),
             mix(windowHash(vec3(i + vec2(0.0, 1.0), 7.0)), windowHash(vec3(i + vec2(1.0, 1.0), 7.0)), f.x), f.y);
}
/* The share of a pixel at x, d wide, on lines w wide at every whole number. */
float surfLine(float x, float d, float w) {
  float a = x + 0.5 * d + 0.5 * w, b = x - 0.5 * d + 0.5 * w;
  return clamp((floor(a) * w + min(fract(a), w) - floor(b) * w - min(fract(b), w)) / max(d, 1e-5), 0.0, 1.0);
}
`;

/** TRIAL: what walls and roofs are made of, before the windows are cut in. */
const surfaces = (tries: ReadonlySet<string>): string => /* glsl */ `
float surfNear = 1.0 - smoothstep(windowFade.x, windowFade.y, length(vViewPosition));
int surfStyle = int(vFrontGrid.w + 0.5);
int surfSeed = int(vFrontSize.w * 255.0 + 0.5);
vec3 surfT = normalize(vec3(vFrontN.z, 0.0, -vFrontN.x) + vec3(1e-6, 0.0, 0.0));
float surfS = dot(vFrontPos, surfT);
bool surfIsWall = abs(vFrontN.y) < 0.05;
${
  tries.has("walls")
    ? `if (surfIsWall && (vFrontGrid.x > 0.5 || surfStyle >= 16)) {
  int code = vFrontGrid.x > 0.5 ? (surfSeed & 3) : surfStyle - 16;
  vec2 q = vec2(surfS, vFrontPos.y);
  vec2 d = max(fwidth(q), vec2(1e-4));
  float blot = surfNoise(q * vec2(0.35, 0.16)) * 0.6 + surfNoise(q * vec2(1.7, 0.35) + 31.0) * 0.4;
  if (code == 1) {
    vec2 size = vec2(0.26, 0.085);
    float row = floor(q.y / size.y);
    float bx = q.x / size.x + 0.5 * mod(row, 2.0);
    float joint = max(surfLine(q.y / size.y, d.y / size.y, 0.14), surfLine(bx, d.x / size.x, 0.05));
    float own = clamp(1.3 - 9.0 * max(d.x * 0.4, d.y), 0.0, 1.0);
    float tone = mix(0.5, windowHash(vec3(floor(bx), row, 3.0)), own);
    diffuseColor.rgb *= 0.78 + 0.36 * tone + 0.1 * (blot - 0.5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.46, 0.4) * (0.5 + dot(diffuseColor.rgb, vec3(0.33)) * 1.6), joint * 0.62);
  } else if (code == 2) {
    vec2 size = vec2(0.95, 0.44);
    float row = floor(q.y / size.y);
    float bx = q.x / size.x + 0.5 * mod(row, 2.0);
    float joint = max(surfLine(q.y / size.y, d.y / size.y, 0.05), surfLine(bx, d.x / size.x, 0.024));
    float own = clamp(1.3 - 2.4 * max(d.x * 0.4, d.y), 0.0, 1.0);
    diffuseColor.rgb *= 0.9 + 0.2 * mix(0.5, windowHash(vec3(floor(bx), row, 3.0)), own) + 0.16 * (blot - 0.5);
    diffuseColor.rgb *= 1.0 - 0.42 * joint;
  } else if (code == 3) {
    float row = q.y / 0.19;
    diffuseColor.rgb *= 0.88 + 0.22 * mix(0.5, windowHash(vec3(floor(row), 1.0, 3.0)), clamp(1.4 - d.y * 5.0, 0.0, 1.0));
    diffuseColor.rgb *= 1.0 - 0.45 * surfLine(row, d.y / 0.19, 0.12);
  } else {
    /* Plaster: clouds of old paint, and rain that ran down. */
    float runs = surfNoise(vec2(q.x * 2.6, q.y * 0.12) + 9.0);
    diffuseColor.rgb *= 1.0 + 0.15 * (blot - 0.5) - 0.06 * smoothstep(0.6, 1.0, runs);
  }
  if (vFrontGrid.x > 0.5) {
    float up = vFrontAt.y + vFrontGrid.z / ${GROUND_RATIO_STEPS.toFixed(1)};
    diffuseColor.rgb *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.42, up + 0.12 * surfNoise(q * 1.3)));
  }
}`
    : ""
}
${
  tries.has("roofs")
    ? `if (!surfIsWall && vFrontN.y > 0.05 && vFrontGrid.x < 0.5 && surfStyle > 0 && surfStyle < 16) {
  float lean = sqrt(max(1e-4, 1.0 - vFrontN.y * vFrontN.y));
  vec2 q = surfStyle == 4 || lean < 0.08 ? vFrontPos.xz : vec2(surfS, vFrontPos.y / lean);
  vec2 d = max(fwidth(q), vec2(1e-4));
  float blot = surfNoise(q * 0.31 + float(surfSeed)) * 0.55 + surfNoise(q * vec2(1.3, 0.5) + 17.0) * 0.45;
  if (surfStyle == 1) {
    vec2 size = vec2(0.26, 0.37);
    vec2 t = q / size;
    float own = clamp(1.35 - 2.6 * max(d.x, d.y * 0.7), 0.0, 1.0);
    float tone = mix(0.5, windowHash(vec3(floor(t.x), floor(t.y), 5.0)), own);
    float wave = mix(0.0, sin(fract(t.x) * 6.2831853), clamp(1.4 - d.x * 9.0, 0.0, 1.0));
    float lip = surfLine(t.y, d.y / size.y, 0.2);
    diffuseColor.rgb *= 0.86 + 0.3 * tone + 0.15 * wave + 0.42 * (blot - 0.5);
    diffuseColor.rgb *= 1.06 - 0.5 * lip;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.84, 0.66), smoothstep(0.62, 0.95, blot) * 0.6);
  } else if (surfStyle == 2) {
    vec2 size = vec2(0.3, 0.24);
    float row = floor(q.y / size.y);
    float tx = q.x / size.x + 0.5 * mod(row, 2.0);
    float own = clamp(1.35 - 3.4 * max(d.x, d.y), 0.0, 1.0);
    float tone = mix(0.5, windowHash(vec3(floor(tx), row, 5.0)), own);
    diffuseColor.rgb *= 0.78 + 0.44 * tone + 0.26 * (blot - 0.5);
    diffuseColor.rgb *= 1.05 - 0.4 * max(surfLine(q.y / size.y, d.y / size.y, 0.13), surfLine(tx, d.x / size.x, 0.05));
  } else if (surfStyle == 3) {
    float t = q.x / 0.6;
    float e = d.x / 0.6;
    float seam = surfLine(t, e, 0.07);
    float side = surfLine(t - 0.08, e, 0.09);
    float sheet = mix(0.5, windowHash(vec3(floor(t), floor(q.y / 3.1), 5.0)), clamp(1.4 - e, 0.0, 1.0));
    diffuseColor.rgb *= 0.92 + 0.14 * sheet + 0.24 * (blot - 0.5);
    diffuseColor.rgb *= 1.0 + 0.28 * seam - 0.42 * side;
    diffuseColor.rgb *= 1.0 - 0.2 * surfLine(q.y / 3.1 + 0.5 * mod(floor(t), 2.0), d.y / 3.1, 0.012);
  } else if (surfStyle == 4) {
    /* Sheets of felt with their joints, old water, and gravel close by. */
    float sheet = windowHash(vec3(floor(q.x / 1.05), 2.0, float(surfSeed)));
    float own = clamp(1.4 - d.x, 0.0, 1.0);
    diffuseColor.rgb *= 0.9 + 0.12 * mix(0.5, sheet, own) + 0.5 * (blot - 0.5);
    diffuseColor.rgb *= 1.0 - 0.3 * surfLine(q.x / 1.05, d.x / 1.05, 0.04) - 0.2 * surfLine(q.y / 7.0 + sheet, d.y / 7.0, 0.006);
    float pool = smoothstep(0.6, 0.72, surfNoise(q * 0.22 + 5.0 + float(surfSeed)));
    diffuseColor.rgb *= 1.0 - 0.2 * pool;
    diffuseColor.rgb *= 1.0 + 0.24 * (windowHash(vec3(floor(q * 14.0), 4.0)) - 0.5) * clamp(1.2 - 18.0 * d.x, 0.0, 1.0);
  } else {
    diffuseColor.rgb *= 0.8 + 0.4 * surfNoise(q * vec2(9.0, 1.2));
  }
}`
    : ""
}
`;

/**
 * TRIAL: a window lies back in its wall. The look into it is followed to the
 * depth of the glass; where it meets the side first, the side is drawn.
 */
const DEPTH = /* glsl */ `
if (vFrontGrid.x > 0.5 && frontNear > 0.0 && frontGlass + frontDoor > 0.0) {
  float wx = vFrontAt.x, wy = vFrontAt.y;
  vec2 gx = vec2(dFdx(wx), dFdy(wx)), gy = vec2(dFdx(wy), dFdy(wy));
  vec2 gs = vec2(dFdx(surfS), dFdy(surfS)), gh = vec2(dFdx(vFrontPos.y), dFdy(vFrontPos.y));
  float bayM = abs(gx.x) > abs(gx.y) ? gs.x / gx.x : gs.y / gx.y;
  float floorM = abs(gy.x) > abs(gy.y) ? gh.x / gy.x : gh.y / gy.y;
  vec3 look = normalize(vFrontPos - vFrontEye);
  float into = max(0.08, -dot(look, normalize(vFrontN)));
  int st = surfStyle;
  int pat = st & 7;
  bool low = wy < 0.0;
  int gr = (st >> 4) & 3;
  float gH = vFrontGrid.z / ${GROUND_RATIO_STEPS.toFixed(1)};
  float w = vFrontSize.x, h = vFrontSize.y, sill = vFrontSize.z;
  bool glassy = pat == ${FRONT_PATTERN.curtain} || pat == ${FRONT_PATTERN.ribbon};
  bool open = pat == ${FRONT_PATTERN.balcony} && !low && fract(wx * 0.5) > 0.5;
  float deep = glassy ? 0.07 : pat == ${FRONT_PATTERN.arched} ? 0.4 : 0.2;
  vec2 go = vec2(dot(look, surfT) / into * deep / bayM, look.y / into * deep / floorM);
  float mid = 0.5;
  if (pat == ${FRONT_PATTERN.pair}) mid = fract(wx) < 0.5 ? 0.5 - 0.65 * w : 0.5 + 0.65 * w;
  float ww = w;
  float y0 = low ? sill - gH : floor(wy) + sill;
  float y1 = low ? min(y0 + h * mix(1.0, gH, 0.5), -0.06) : y0 + h;
  if (low && gr == ${FRONT_GROUND.shop}) { ww = max(w, 0.84); y0 = 0.08 - gH; y1 = min(0.74 * gH, 1.05) - gH; }
  if (low && gr == ${FRONT_GROUND.gates}) { y0 = -gH; y1 = h - gH; }
  if (frontDoor > 0.5 * frontNear) { ww = clamp(w, 0.24, 0.34); y0 = -gH; }
  float hw = 0.5 * ww;
  float lx = fract(wx) - mid;
  float sx = lx + go.x, sy = wy + go.y;
  float sharp = (1.0 - smoothstep(0.02, 0.1, max(fwidth(wx) / ww, fwidth(wy) / h))) * frontNear;
  if (!open && sharp > 0.0) {
    float outX = max(0.0, abs(sx) - hw) * abs(bayM);
    float outY = max(max(0.0, y0 - sy), max(0.0, sy - y1)) * floorM;
    float shareX = outX / max(1e-4, abs(go.x * bayM));
    float shareY = outY / max(1e-4, abs(go.y * floorM));
    bool side = max(outX, outY) > 0.0;
    vec3 plain = frontPlain;
    if (side && frontDoor < 0.5) {
      float tone = shareX > shareY ? 0.6 : (go.y > 0.0 ? 0.34 : 0.92);
      vec3 reveal = plain * tone;
      float cut = max(frontGlass, 0.0) * sharp;
      diffuseColor.rgb = mix(diffuseColor.rgb, reveal, cut);
      frontGlass *= 1.0 - sharp;
    } else if (frontDoor < 0.5) {
      /* The frame of the window, a cross in it, and curtains behind. */
      float ax = (hw - abs(sx)) * abs(bayM);
      float ay = min(sy - y0, y1 - sy) * floorM;
      float e = max(fwidth(sx) * abs(bayM), 1e-4);
      float ey = max(fwidth(sy) * floorM, 1e-4);
      float r1 = windowHash(vec3(float(surfSeed >> 2), 5.0, 1.0));
      float rim = 1.0 - min(smoothstep(0.055, 0.055 + e, ax), smoothstep(0.06, 0.06 + ey, ay));
      float post = 1.0 - smoothstep(0.03, 0.03 + e, abs(sx) * abs(bayM));
      float rail = 1.0 - smoothstep(0.025, 0.025 + ey, abs(sy - mix(y0, y1, 0.68)) * floorM);
      float wide = ww * abs(bayM);
      float bars = glassy ? rim * 0.6 : max(rim, max(wide > 0.85 ? post : 0.0, r1 < 0.6 && !(low && gr == 1) ? rail : 0.0));
      float shadow = smoothstep(0.0, 0.5, (y1 - sy) * floorM);
      float cx = abs(sx) / hw;
      float hang = step(0.45, windowHash(vec3(floor(wx), floor(wy) + 3.0, float(surfSeed)))) * smoothstep(0.52, 0.6, cx) * (0.8 + 0.2 * sin(sx * bayM * 70.0));
      if (glassy || low) hang = 0.0;
      vec3 framed = r1 < 0.72 ? vec3(0.62, 0.6, 0.55) : r1 < 0.88 ? vec3(0.1, 0.09, 0.08) : vec3(0.16, 0.2, 0.17);
      float cut = frontGlass * sharp;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.4, 0.36), hang * 0.55 * cut);
      diffuseColor.rgb *= mix(1.0, 0.45 + 0.55 * shadow, cut);
      diffuseColor.rgb = mix(diffuseColor.rgb, framed * (0.55 + 0.45 * shadow), bars * cut);
      frontGlass *= 1.0 - bars * sharp;
    }
  }
}
`;

/** TRIAL: glass fronts take the colour of the sky, each pane a little apart. */
const GLASS_FRONT = /* glsl */ `
bool frontIsGlass = vFrontGrid.x > 0.5 && ((surfStyle & 7) == ${FRONT_PATTERN.curtain} || (surfStyle & 7) == ${FRONT_PATTERN.ribbon});
float frontMirror = 0.0;
if (frontIsGlass) {
  vec3 pane = vec3(floor(vFrontAt.x), floor(vFrontAt.y), float(surfSeed));
  float each = windowHash(pane + 5.0);
  vec3 body = mix(vec3(0.16, 0.24, 0.31), frontPlain, 0.35) * (0.72 + 0.5 * each);
  float shut = step(0.86, windowHash(pane + 11.0));
  body = mix(body, vec3(0.36, 0.38, 0.38), shut * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, body, frontGlass);
  /* Between the panes: the edge of a floor, darker than the glass. */
  diffuseColor.rgb *= 1.0 - 0.38 * (frontNear - frontGlass) * ((surfStyle & 7) == ${FRONT_PATTERN.curtain} ? 1.0 : 0.0);
  frontMirror = frontGlass * (1.0 - 0.6 * shut);
}
`;

/**
 * Leaves behind the shares of the pixel that are window (`frontGlass`), frame,
 * sill or parapet (`frontFrame`) and door (`frontDoor`), how far the window's
 * curtain is drawn (`frontBlind`) and its light (`frontLight`).
 *
 * The comments stand here because the built package keeps those of a shader's
 * text. In the order of the code:
 *
 * - `x` counts bays and `y` floors, 0 at the top of the ground floor; `dx` and
 *   `dy` are the pixel's size in them.
 * - Across, then up: the windows of the upper floors as two box trains; the
 *   ground floor by its own rule, scaled to its own height.
 * - Arched heads cut the corners off, seen only while a window is several
 *   pixels wide; after that they are their share of the area.
 * - Balconies: every second bay is open from floor to lintel behind a parapet.
 * - The door takes the place of one ground-floor window, under its lintel.
 * - `many` goes to 1 once a pixel holds several windows: then the one window's
 *   own curtain and light give way to the average of all.
 */
const FRAGMENT_COVER = /* glsl */ `
float frontGlass = 0.0;
float frontFrame = 0.0;
float frontDoor = 0.0;
float frontBlind = 0.0;
vec3 frontLight = vec3(0.0);
float frontNear = 1.0 - smoothstep(windowFade.x, windowFade.y, length(vViewPosition));
if (vFrontGrid.x > 0.5 && frontNear > 0.0) {
  float bays = vFrontGrid.x;
  float uppers = vFrontGrid.y;
  float groundH = vFrontGrid.z / ${GROUND_RATIO_STEPS.toFixed(1)};
  int style = int(vFrontGrid.w + 0.5);
  int pattern = style & 7;
  bool door = (style & ${FRONT_DOOR}) != 0;
  int ground = (style >> 4) & 3;
  int lightKind = style >> 6;
  float w = vFrontSize.x;
  float h = vFrontSize.y;
  float sill = vFrontSize.z;
  float x = vFrontAt.x;
  float y = vFrontAt.y;
  float dx = max(fwidth(x), 1e-4);
  float dy = max(fwidth(y), 1e-4);
  bool below = y < 0.0;
  float across;
  float frameW = 0.0;
  float edge = 0.09 * w;
  float a = 0.5 - 0.5 * w;
  bool balcony = pattern == ${FRONT_PATTERN.balcony};
  if (pattern == ${FRONT_PATTERN.pair}) {
    float g = 0.5 * w * 0.3;
    across = boxes(x, dx, bays, 0.5 - g - w, w) + boxes(x, dx, bays, 0.5 + g, w);
    frameW = boxes(x, dx, bays, 0.5 - g - w - edge, w + 2.0 * edge)
           + boxes(x, dx, bays, 0.5 + g - edge, w + 2.0 * edge) - across;
  } else {
    across = boxes(x, dx, bays, a, w);
    frameW = boxes(x, dx, bays, max(0.0, a - edge), min(1.0, w + 2.0 * edge)) - across;
  }
  float up = boxes(y, dy, uppers, sill, h);
  float frameH = boxes(y, dy, uppers, max(0.0, sill - 0.035), min(1.0 - sill, h + 0.07)) - up;
  if (pattern == ${FRONT_PATTERN.none}) { up = 0.0; frameH = 0.0; }
  float groundAcross = across;
  float groundFrom = sill;
  float groundTo = sill + h * mix(1.0, groundH, 0.5);
  if (ground == ${FRONT_GROUND.shop}) {
    float shopW = pattern == ${FRONT_PATTERN.none} ? w : max(w, 0.84);
    groundAcross = boxes(x, dx, bays, 0.5 - 0.5 * shopW, shopW);
    groundFrom = 0.08;
    groundTo = min(0.74 * groundH, 1.05);
  } else if (ground == ${FRONT_GROUND.gates}) {
    groundFrom = 0.0;
    groundTo = h;
  } else if (ground == ${FRONT_GROUND.blank}) {
    groundTo = groundFrom;
  }
  groundTo = min(groundTo, groundH - 0.06);
  float low = span(y + groundH, dy, groundFrom, groundTo);
  float lowFrame = span(y + groundH, dy, groundFrom - 0.035, groundTo + 0.035) - low;
  float head = 1.0;
  if (pattern == ${FRONT_PATTERN.arched}) {
    float base = below ? -groundH + groundFrom : floor(y) + sill;
    float tall = below ? groundTo - groundFrom : h;
    float px = (fract(x) - 0.5) / (0.5 * w);
    float rise = tall * 0.22;
    float py = (y - (base + tall - rise)) / rise;
    float r = py > 0.0 ? length(vec2(px, py)) : 0.0;
    head = mix(1.0 - smoothstep(1.0 - 2.0 * dx / w, 1.0 + 2.0 * dx / w, r), 0.9,
      clamp(dx / w * 3.0 - 0.5, 0.0, 1.0));
  }
  frontGlass = (across * up + groundAcross * low) * head;
  frontFrame = ((across + frameW) * (up + frameH) - across * up)
             + (groundAcross + (ground == 0 ? frameW : 0.0)) * (low + lowFrame) - groundAcross * low;
  if (balcony) {
    float odd = boxes(x * 0.5, dx * 0.5, floor(bays * 0.5), 0.52, 0.46);
    float open = boxes(y, dy, uppers, 0.36, 0.5);
    float parapet = boxes(y, dy, uppers, 0.0, 0.34);
    frontGlass = mix(frontGlass, 0.85 * open, odd * (below ? 0.0 : 1.0));
    frontFrame = mix(frontFrame, 0.8 * parapet, odd * (below ? 0.0 : 1.0));
  }
  float many = smoothstep(0.3, 1.0, max(dx, dy));
  if (door && below) {
    float bay = floor(vFrontSize.w * 0.999 * bays);
    float leafW = clamp(w, 0.24, 0.34);
    float inBay = span(x, dx, bay, bay + 1.0);
    float tall = span(y + groundH, dy, 0.0, groundTo);
    frontDoor = span(x, dx, bay + 0.5 - 0.5 * leafW, bay + 0.5 + 0.5 * leafW) * tall;
    frontGlass *= 1.0 - inBay;
    frontFrame *= 1.0 - inBay;
  }
  vec3 cell = vec3(floor(x), floor(max(y, -1.0)) + 2.0, vFrontSize.w * 255.0 + bays);
  float tone = windowHash(cell + 17.0);
  frontBlind = mix(smoothstep(0.62, 1.0, tone), 0.14, many);
  frontGlass = clamp(frontGlass, 0.0, 1.0);
  frontFrame = clamp(frontFrame, 0.0, 1.0 - frontGlass);
  if (windowLit.w > 0.0 && lightKind < 3) {
    float share = below && ground == ${FRONT_GROUND.shop} ? windowLit.z : windowLit[lightKind];
    float one = windowHash(cell);
    float on = mix(step(1.0 - share, one), share, many);
    vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.85, 0.66), mix(tone, 0.5, many));
    frontLight = warm * on * (0.55 + 0.45 * mix(tone, 0.5, many)) * windowLit.w;
  }
  frontGlass *= frontNear;
  frontFrame *= frontNear;
  frontDoor *= frontNear;
}
`;

/** Dark glass with a trace of the wall, lighter where a curtain is drawn. */
const GLASS = `
diffuseColor.rgb *= 1.0 - 0.6 * frontDoor;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.045, 0.055) + (0.12 + 0.3 * frontBlind) * diffuseColor.rgb, frontGlass);`;

/** What each look does with the shares. */
const COLOUR: Readonly<Record<WindowLook, string>> = {
  engraved:
    "diffuseColor.rgb *= 1.0 - (0.42 - 0.12 * frontBlind) * frontGlass - 0.3 * frontDoor;",
  glass: GLASS,
  framed: `${GLASS}
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), 0.55 * frontFrame);`,
};
const SMOOTH = "roughnessFactor = mix(roughnessFactor, 0.12, frontGlass);";

/**
 * Draws `fronts` on `geometry`'s walls. Chained like the look colours: a hook
 * already on the material runs first and keeps its key.
 *
 * @throws RangeError when `fronts` does not fit the geometry.
 */
export function applyWallWindows(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  fronts: Uint8Array,
  windows: WallWindows,
): void {
  const count = geometry.getAttribute("position").count;
  if (fronts.length !== count * WALL_FRONT_BYTES) {
    throw new RangeError(
      `wall fronts need ${count * WALL_FRONT_BYTES} bytes, got ${fronts.length}`,
    );
  }
  // ONE BUFFER, READ TWICE: three.js binds an interleaved buffer with one
  // element type, so the two Int16 have a view of their own on the same bytes.
  const bytes = new THREE.InterleavedBuffer(fronts, WALL_FRONT_BYTES);
  const steps = new THREE.InterleavedBuffer(
    new Int16Array(fronts.buffer, fronts.byteOffset, fronts.length / 2),
    WALL_FRONT_BYTES / 2,
  );
  geometry.setAttribute(
    "aFrontAt",
    new THREE.InterleavedBufferAttribute(steps, 2, 0),
  );
  geometry.setAttribute(
    "aFrontGrid",
    new THREE.InterleavedBufferAttribute(bytes, 4, 4),
  );
  geometry.setAttribute(
    "aFrontSize",
    new THREE.InterleavedBufferAttribute(bytes, 4, 8, true),
  );
  const { look } = windows;
  const tries = windows.tries ?? new Set<string>();
  // eslint-disable-next-line @typescript-eslint/unbound-method -- kept unbound on purpose and always called with `.call(material, ...)`.
  const previous = material.onBeforeCompile;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- as `previous` above.
  const previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms["windowFade"] = windows.fade;
    shader.uniforms["windowLit"] = windows.lit;
    const patch = (
      source: string,
      where: string,
      parts: readonly (readonly [anchor: string, code: string])[],
    ): string =>
      parts.reduce(
        (text, [anchor, code]) =>
          insertAfterAnchor(text, anchor, `\n${code}`, `windows: ${where}`),
        source,
      );
    shader.vertexShader = patch(shader.vertexShader, "the vertex shader", [
      ["#include <common>", VERTEX_HEAD],
      ["#include <begin_vertex>", VERTEX_BODY],
    ]);
    shader.fragmentShader = patch(
      shader.fragmentShader,
      "the fragment shader",
      [
        ["#include <common>", FRAGMENT_HEAD],
        [
          "#include <alphatest_fragment>",
          [
            "vec3 surfBase = diffuseColor.rgb;",
            surfaces(tries),
            "vec3 frontPlain = diffuseColor.rgb;",
            FRAGMENT_COVER,
            tries.size === 0
              ? COLOUR[look]
              : COLOUR[look].replaceAll(
                  "0.3 * frontBlind) * diffuseColor.rgb",
                  "0.3 * frontBlind) * surfBase",
                ),
            tries.has("glass") ? GLASS_FRONT : "",
            tries.has("depth") ? DEPTH : "",
          ].join("\n"),
        ],
        ...(tries.has("glass")
          ? ([
              [
                "#include <metalnessmap_fragment>",
                "metalnessFactor = mix(metalnessFactor, 0.82, frontMirror * smoothstep(0.0, 0.5, frontGlass));",
              ],
              [
                "#include <normal_fragment_maps>",
                "if (frontMirror > 0.0) { vec3 tilt = vec3(floor(vFrontAt.x), floor(vFrontAt.y), float(surfSeed)); normal = normalize(normal + frontMirror * 0.055 * (vec3(windowHash(tilt), windowHash(tilt + 2.0), windowHash(tilt + 4.0)) - 0.5)); }",
              ],
            ] as const)
          : []),
        ["#include <roughnessmap_fragment>", look === "engraved" ? "" : SMOOTH],
        [
          "#include <emissivemap_fragment>",
          "totalEmissiveRadiance += frontLight * frontGlass;",
        ],
      ],
    );
  };
  const keyBefore =
    previousKey === THREE.Material.prototype.customProgramCacheKey
      ? () => previous.toString()
      : () => previousKey.call(material);
  material.customProgramCacheKey = () =>
    `${keyBefore()}|wall-windows-${look}-${[...tries].join()}`;
  material.needsUpdate = true;
}
