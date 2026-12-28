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
}

/** @throws RangeError for a fade distance that is not positive and finite. */
export function createWallWindows(
  look: WindowLook,
  fadeM: number = WINDOW_FADE_M,
): WallWindows {
  if (!Number.isFinite(fadeM) || fadeM <= 0) {
    throw new RangeError(`window fade must be > 0 m, got ${String(fadeM)}`);
  }
  return {
    look,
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
`;

const VERTEX_BODY = /* glsl */ `
vFrontAt = aFrontAt / ${FRONT_STEPS.toFixed(1)};
vFrontGrid = aFrontGrid;
vFrontSize = aFrontSize;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vFrontAt;
flat varying vec4 vFrontGrid;
flat varying vec4 vFrontSize;
uniform vec2 windowFade;
uniform vec4 windowLit;
// How much of one box from a to a + w per unit lies below x.
float boxesTo(float x, float a, float w) {
  return floor(x) * w + clamp(fract(x) - a, 0.0, w);
}
// The share of the pixel (x, width d) that boxes a..a+w of each cell cover,
// for the cells 0..n alone.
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
`;

/**
 * Leaves `frontGlass` (the share of the pixel that is window), `frontFrame`
 * (frames, sills and balcony edges) and `frontLight` (its light) behind.
 */
const FRAGMENT_COVER = /* glsl */ `
float frontGlass = 0.0;
float frontFrame = 0.0;
vec3 frontLight = vec3(0.0);
float frontNear = 1.0 - smoothstep(windowFade.x, windowFade.y, length(vViewPosition));
if (vFrontGrid.x > 0.5 && frontNear > 0.0) {
  float bays = vFrontGrid.x;
  float uppers = vFrontGrid.y;
  float groundH = vFrontGrid.z / ${GROUND_RATIO_STEPS.toFixed(1)};
  int style = int(vFrontGrid.w + 0.5);
  int pattern = style & 15;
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
  // ACROSS: the windows of one bay row.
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
  // UP: the upper floors, and the ground floor by its own rule.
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
  // ROUND HEADS cut the corners off; seen only while a window is several
  // pixels wide.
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
    // EVERY SECOND BAY is open from floor to lintel behind a parapet.
    float odd = boxes(x * 0.5, dx * 0.5, floor(bays * 0.5), 0.52, 0.46);
    float open = boxes(y, dy, uppers, 0.36, 0.5);
    float parapet = boxes(y, dy, uppers, 0.0, 0.34);
    frontGlass = mix(frontGlass, 0.85 * open, odd * (below ? 0.0 : 1.0));
    frontFrame = mix(frontFrame, 0.8 * parapet, odd * (below ? 0.0 : 1.0));
  }
  frontGlass = clamp(frontGlass, 0.0, 1.0);
  frontFrame = clamp(frontFrame, 0.0, 1.0 - frontGlass);
  // THE LIGHT of the window this pixel is in; once a pixel holds several, the
  // share of them that is on.
  if (windowLit.w > 0.0 && lightKind < 3) {
    float share = below && ground == ${FRONT_GROUND.shop} ? windowLit.z : windowLit[lightKind];
    vec3 cell = vec3(floor(x), floor(max(y, -1.0)) + 2.0, vFrontSize.w * 255.0 + bays);
    float one = windowHash(cell);
    float tone = windowHash(cell + 17.0);
    float many = smoothstep(0.3, 1.0, max(dx, dy));
    float on = mix(step(1.0 - share, one), share, many);
    vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.85, 0.66), mix(tone, 0.5, many));
    frontLight = warm * on * (0.55 + 0.45 * mix(tone, 0.5, many)) * windowLit.w;
  }
  frontGlass *= frontNear;
  frontFrame *= frontNear;
}
`;

/** What each look does with the shares. */
const COLOUR: Readonly<Record<WindowLook, string>> = {
  engraved: "diffuseColor.rgb *= 1.0 - 0.42 * frontGlass;",
  glass:
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.045, 0.055) + 0.12 * diffuseColor.rgb, frontGlass);",
  framed: [
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.045, 0.055) + 0.12 * diffuseColor.rgb, frontGlass);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(0.9), 0.55), frontFrame);",
  ].join("\n"),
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
        ["#include <alphatest_fragment>", `${FRAGMENT_COVER}${COLOUR[look]}`],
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
    `${keyBefore()}|wall-windows-${look}`;
  material.needsUpdate = true;
}
