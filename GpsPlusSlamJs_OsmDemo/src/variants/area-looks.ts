/**
 * Ten ways to show a game area, `areas=1` to `areas=10`: one material per
 * area on the tiles of `area-tiles.ts`, each look a few lines of shader.
 *
 * WHY UNLIT. An area is a statement about the ground, not a part of it: lit by
 * the sun it is taken for terrain by day and is gone at night.
 *
 * WHY EVERY LINE HAS A DARK EDGE. A bright line alone is lost on sand and
 * snow, a dark one alone on asphalt; the pair reads on both.
 *
 * @see area-looks.ts.md
 */

import * as THREE from "three";
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { geometryFrom } from "osm-h3/three";

import { groundLift, RENDER_ORDER } from "../layer-order.js";
import type { AreaTiles } from "./area-tiles.js";
import { areaWallM } from "./area-walls.js";

interface AreaLook {
  /** True for a look that needs the clock (`time`). */
  readonly moves?: true;
  /**
   * GLSL that sets `ink` (how much of the area's colour is laid on, 0 to 1)
   * and may set `shade` (how much of it is dark). It reads `rim` and `tile`
   * (metres to the area's and the tile's edge), `middle` (metres from the
   * tile's middle), `up` (height in the wall),
   * `place` (metres on the ground) and `time` (seconds).
   */
  readonly paint: string;
}

/** The edge of the whole area as a line with its dark side. */
const outline = (metres: string) =>
  `ink = max(ink, line(rim, ${metres} * 1.45) * 0.9);
   shade = max(shade, line(rim, ${metres} * 1.45) - line(rim, ${metres}));`;

const LOOKS: readonly AreaLook[] = [
  // 1: only the edge of the whole area.
  { paint: outline("0.55") },
  // 2: only the edges of the tiles, a web of hexagons.
  { paint: `ink = web(tile, 0.16) * 0.85;` },
  // 3: the edge, and the tiles faintly inside.
  { paint: `ink = web(tile, 0.1) * 0.3; ${outline("0.45")}` },
  // 4: the edge, and a dot in the middle of each tile.
  {
    paint: `ink = line(middle, 0.7) * 0.8 * fine(0.8);
      ${outline("0.35")}`,
  },
  // 5: slanting stripes in a thin edge.
  {
    paint: `float across = abs(fract((place.x + place.y) / 5.0) - 0.5) * 5.0;
      ink = line(across, 0.3) * 0.5 * fine(1.2); ${outline("0.35")}`,
  },
  // 6: a glow that starts at the edge and is gone further in.
  {
    paint: `float deep = clamp(rim / 11.0, 0.0, 1.0);
      ink = pow(1.0 - deep, 2.2) * 0.75; ${outline("0.25")}`,
  },
  // 7: a low wall of light along the edge.
  {
    paint: `ink = up > 0.0 ? pow(1.0 - up, 1.6) * 0.8 : 0.0;
      if (up <= 0.0) { ${outline("0.25")} }`,
  },
  // 8: the edge, and a slow wave that runs inward from it near the camera.
  {
    moves: true,
    paint: `float wave = fract(rim / 14.0 - time * 0.12);
      float near = 1.0 - smoothstep(60.0, 160.0, away);
      ink = smoothstep(0.7, 1.0, wave) * (1.0 - rim / 14.0) * 0.7 * near;
      ${outline("0.4")}`,
  },
  // 9: a thin wash that leaves the ground's texture visible, and the edge.
  { paint: `ink = 0.2; ${outline("0.3")}` },
  // 10: small tiles, large at the edge and shrinking further in.
  {
    paint: `float size = 1.0 - clamp((rim - 1.5) / 11.0, 0.0, 0.9);
      float gap = (1.0 - size) * 3.2 + 0.25;
      ink = smoothstep(gap - 0.1, gap + 0.1, tile) * 0.65 * fine(0.8);
      ink = max(ink, (1.0 - fine(0.8)) * size * 0.4);`,
  },
];

const HELPERS = `
varying vec4 vAreaField;
varying vec2 vAreaPlace;
varying float vAreaAway;
uniform float areaTime;
/** Metres one pixel covers here, set first: a line is never thinner. */
float areaPixel;
/** 1 within m metres of where d is 0. */
float line(float d, float m) {
  float edge = max(m, areaPixel * 1.4);
  return 1.0 - smoothstep(edge - areaPixel * 0.5, edge + areaPixel * 0.5, d);
}
/** Fades a pattern of m metres before it turns into flicker. */
float fine(float m) { return 1.0 - smoothstep(m * 0.5, m * 1.5, areaPixel); }
/** The edges between the tiles, fainter where they crowd. */
float web(float tile, float m) {
  return line(tile, m) * (1.0 - 0.75 * smoothstep(0.5, 2.5, areaPixel));
}
`;

const paintOf = (look: AreaLook) => `
{
  float rim = vAreaField.x, tile = vAreaField.y;
  float up = vAreaField.z, middle = vAreaField.w;
  float away = vAreaAway, time = areaTime;
  vec2 place = vAreaPlace;
  areaPixel = max(length(fwidth(place)) * 0.7, 1e-4);
  float ink = 0.0, shade = 0.0;
  ${look.paint}
  // THE SCORE'S OWN HUE at full strength: its low end is too dark for a line.
  vec3 hue = diffuseColor.rgb;
  vec3 bright = mix(hue / max(max(hue.r, hue.g), max(hue.b, 0.05)), vec3(1.0), 0.18);
  vec3 dark = diffuseColor.rgb * 0.08;
  diffuseColor = vec4(mix(bright, dark, clamp(shade, 0.0, 1.0)), ink);
  if (ink < 0.004) discard;
}
`;

/** The material of look `look` in `colour`, and its clock in seconds. */
function areaLookMaterial(
  look: number,
  colour: number,
): { material: THREE.MeshBasicMaterial; time: { value: number } } {
  const chosen = LOOKS[look - 1];
  if (chosen === undefined) throw new RangeError(`no area look ${look}`);
  const time = { value: 0 };
  const material = new THREE.MeshBasicMaterial({
    color: colour,
    transparent: true,
    depthWrite: false,
    // A wall is seen from both sides; the ground's tiles have no back.
    side: areaWallM(look) > 0 ? THREE.DoubleSide : THREE.FrontSide,
  });
  chainShaderPatch(
    material,
    (shader) => {
      shader.uniforms["areaTime"] = time;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec4 areaField;
          varying vec4 vAreaField;
          varying vec2 vAreaPlace;
          varying float vAreaAway;`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vAreaField = areaField;
          vAreaPlace = position.xz;
          vAreaAway = length(mvPosition.xyz);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${HELPERS}`)
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>\n${paintOf(chosen)}`,
        );
    },
    `area-look-${look}`,
  );
  return { material, time };
}

/** How far a look lies over the shipped sheet's own height, metres. */
const OVER_STREETS_M = 0.2;
/** A look that moves does so only within this distance of the camera, metres. */
const MOVES_WITHIN_M = 160;

/**
 * One area drawn in look `look`, clickable like the shipped one.
 * `keepMoving` asks for another frame soon: only a look that moves calls it,
 * and only while the area is on screen and near.
 */
export function areaLookObject(
  look: number,
  area: { readonly id: string; readonly tiles: AreaTiles },
  colour: number,
  keepMoving?: () => void,
): THREE.Mesh {
  const { material, time } = areaLookMaterial(look, colour);
  const geometry = geometryFrom(area.tiles.mesh);
  geometry.setAttribute(
    "areaField",
    new THREE.BufferAttribute(area.tiles.field, 4),
  );
  const object = new THREE.Mesh(geometry, material);
  // OVER THE STREETS TOO, which rise a little over the ground they cross.
  object.position.y = groundLift("areas") + OVER_STREETS_M;
  object.userData["regionId"] = area.id;
  object.renderOrder = RENDER_ORDER.areas;
  if (LOOKS[look - 1]?.moves === true && keepMoving !== undefined) {
    const eye = new THREE.Vector3();
    object.onBeforeRender = (_renderer, _scene, camera) => {
      time.value = (performance.now() / 1000) % 3600;
      object.worldToLocal(camera.getWorldPosition(eye));
      const ball = geometry.boundingSphere;
      if (ball === null) return;
      if (ball.distanceToPoint(eye) < MOVES_WITHIN_M) keepMoving();
    };
  }
  return object;
}
