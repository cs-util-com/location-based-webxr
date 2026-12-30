/**
 * Ways to show a game area, `areas=1` and up: one material per area on the
 * tiles of `area-tiles.ts`, each look a few lines of shader.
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
import type { MeshData } from "osm-h3";
import { geometryFrom } from "osm-h3/three";

import { groundLift, RENDER_ORDER } from "../layer-order.js";
import type { AreaTiles } from "./area-tiles.js";
import { areaShape } from "./area-walls.js";

interface AreaLook {
  /** How near an area has to be to move, metres; absent for a look at rest. */
  readonly movesWithinM?: number;
  /** True for a look with sides of its own that hide what is behind them. */
  readonly solid?: true;
  /**
   * GLSL that sets `ink` (how much of the area's colour is laid on, 0 to 1)
   * and may set `shade` (how much of it is dark) and `gleam` (how much of it is
   * white). It reads `rim` and `tile` (metres to the area's and the tile's
   * edge), `middle` (metres from the tile's middle), `size` (from there to its
   * edge), `good` and `lot` (the tile's own score and number, 0 to 1), `up` (height in the wall
   * or plate), `place` (metres on the ground), `away` (metres to the camera),
   * `time` (seconds), `sun` (the direction to it) and `night` (0 to 1).
   */
  readonly paint: string;
}

/** The edge of the whole area as a line with its dark side. */
const outline = (metres: string) =>
  `ink = max(ink, line(rim, ${metres} * 1.45) * 0.9);
   shade = max(shade, line(rim, ${metres} * 1.45) - line(rim, ${metres}));`;

/** The edges between the tiles at `strength`, each with a dark side. */
const web = (metres: string, strength: string) =>
  `{ float s = ${strength}, body = web(tile, ${metres});
     float whole = web(tile, max(${metres}, areaPixel * 1.4) + max(0.08, areaPixel * 1.1));
     ink = max(ink, max(body, whole * 0.55) * s); shade = max(shade, whole - body); }`;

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
    movesWithinM: 160,
    paint: `float wave = fract(rim / 14.0 - time * 0.12);
      float near = 1.0 - smoothstep(60.0, 160.0, away);
      ink = smoothstep(0.7, 1.0, wave) * (1.0 - rim / 14.0) * 0.7 * near;
      ${outline("0.4")}`,
  },
  // 9: a thin wash that leaves the ground's texture visible, and the edge.
  { paint: `ink = 0.2; ${outline("0.3")}` },
  // 10: small tiles, large at the edge and shrinking further in.
  {
    paint: `float share = 1.0 - clamp((rim - 1.5) / 11.0, 0.0, 0.9);
      float gap = (1.0 - share) * 3.2 + 0.25;
      ink = smoothstep(gap - 0.1, gap + 0.1, tile) * 0.65 * fine(0.8);
      ink = max(ink, (1.0 - fine(0.8)) * share * 0.4);`,
  },
  // 11: the web, strong at the area's edge and fainter inside, in a glow.
  {
    paint: `float deep = clamp(rim / 12.0, 0.0, 1.0);
      ${web("0.13", "mix(0.95, 0.42, deep)")}
      ink = max(ink, pow(1.0 - deep, 2.0) * 0.5);`,
  },
  // 12: plates with a slanting edge, light towards the sun and dark away.
  {
    paint: `float slant = band(tile, 0.12, 1.0);
      float lit = dot(-inward(tile), normalize(sun.xz + 1e-4));
      lit = mix(lit, 0.45, night);
      ink = max(0.16, slant * mix(0.7, 0.85, abs(lit))) * mix(1.0, 0.6, night);
      gleam = slant * max(lit, 0.0) * 0.55;
      float groove = line(tile, 0.08) * fine(0.8) * 0.6;
      shade = max(slant * max(-lit, 0.0) * 0.8, groove);
      ink = max(ink, groove);`,
  },
  // 13: each tile its own ring, its glow falling towards the tile's middle.
  {
    paint: `float inner = tile - 0.8;
      float ring = band(abs(inner), -1.0, max(0.1, areaPixel * 0.6));
      float glow = inner > 0.0 ? exp(-inner * 1.2) * 0.4 : 0.0;
      ink = mix(0.16, max(ring * 0.9, glow), fine(1.1));`,
  },
  // 14: the better the tile itself, the fuller it is.
  {
    paint: `float gap = mix(size * 0.72, 0.3, good);
      float full = smoothstep(gap - areaPixel, gap + areaPixel, tile);
      ${web("0.09", "0.45")}
      ink = max(ink, full * mix(0.5, 0.58, good) * fine(1.4));
      ink = max(ink, (1.0 - fine(1.4)) * good * 0.5);
      shade *= 1.0 - full;`,
  },
  // 15: a faint web in which a few tiles light up slowly, near the camera.
  {
    movesWithinM: 200,
    paint: `float turn = fract(lot * 7.0 + time / 9.0 * (0.7 + 0.6 * lot));
      float lit = smoothstep(0.0, 0.12, turn) * (1.0 - smoothstep(0.12, 0.34, turn));
      lit *= 1.0 - smoothstep(130.0, 200.0, away);
      ${web("0.1", "0.6")}
      ink = max(ink, lit * mix(0.35, 0.85, exp(-tile * 0.7)));`,
  },
  // 16: the web near the camera, only the area's outline far away.
  {
    paint: `${web("0.13", "(1.0 - smoothstep(110.0, 240.0, away)) * 0.85")}
      ${outline("0.35")}`,
  },
  // 17: real low plates with a gap between them.
  {
    solid: true,
    paint: `float lit = max(dot(facing(vAreaSpot), sun), 0.0);
      ink = up > 0.999 ? 0.32 : 0.92;
      shade = up > 0.999 ? 0.0 : mix(0.75 - lit * 0.6, 0.25, night);
      gleam = up > 0.999 ? 0.15 : lit * 0.4;`,
  },
];

const HELPERS = `
varying vec4 vAreaField;
varying vec2 vAreaPlace;
varying float vAreaAway;
varying vec2 vAreaOwn;
varying vec3 vAreaSpot;
uniform float areaTime;
uniform vec3 areaSun;
/** Metres one pixel covers here, set first: a line is never thinner. */
float areaPixel;
/** 1 within m metres of where d is 0. */
float line(float d, float m) {
  float edge = max(m, areaPixel * 1.4);
  return 1.0 - smoothstep(edge - areaPixel * 0.5, edge + areaPixel * 0.5, d);
}
/** Fades a pattern of m metres before it turns into flicker. */
float fine(float m) { return 1.0 - smoothstep(m * 0.5, m * 1.5, areaPixel); }
/** 1 while d is from a to b, both ends soft over a pixel. */
float band(float d, float a, float b) {
  return smoothstep(a - areaPixel, a + areaPixel, d) *
    (1.0 - smoothstep(b - areaPixel, b + areaPixel, d));
}
/** The direction on the ground in which d grows; exact within a triangle. */
vec2 inward(float d) {
  vec2 x = dFdx(vAreaPlace), y = dFdy(vAreaPlace);
  vec2 way = (dFdx(d) * vec2(y.y, -y.x) + dFdy(d) * vec2(-x.y, x.x)) *
    sign(x.x * y.y - x.y * y.x);
  return way / max(length(way), 1e-9);
}
/** Where the face at this spot looks. */
vec3 facing(vec3 spot) {
  return normalize(cross(dFdx(spot), dFdy(spot)));
}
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
  float size = tile + middle;
  float good = vAreaOwn.x, lot = vAreaOwn.y;
  vec3 sun = areaSun;
  float night = 1.0 - smoothstep(-0.05, 0.12, sun.y);
  vec2 place = vAreaPlace;
  areaPixel = max(length(fwidth(place)) * 0.7, 1e-4);
  float ink = 0.0, shade = 0.0, gleam = 0.0;
  ${look.paint}
  vec3 bright = diffuseColor.rgb, dark = bright * 0.08;
  bright = mix(bright, vec3(1.0), gleam);
  diffuseColor = vec4(mix(bright, dark, clamp(shade, 0.0, 1.0)), ink);
  if (ink < 0.004) discard;
}
`;

/** The material of look `look` in `colour`, and its clock in seconds. */
function areaLookMaterial(
  look: number,
  colour: number,
  sunDirection: { readonly value: THREE.Vector3 },
): { material: THREE.MeshBasicMaterial; time: { value: number } } {
  const chosen = LOOKS[look - 1];
  if (chosen === undefined) throw new RangeError(`no area look ${look}`);
  const time = { value: 0 };
  const material = new THREE.MeshBasicMaterial({
    color: colour,
    transparent: true,
    depthWrite: chosen.solid === true,
    // THE TABLE'S OWN COLOURS, by day and at night: the picture's curve would
    // darken them by a sixth.
    toneMapped: false,
    // A wall is seen from both sides; the ground's tiles have no back.
    side:
      areaShape(look).wallM !== undefined ? THREE.DoubleSide : THREE.FrontSide,
  });
  chainShaderPatch(
    material,
    (shader) => {
      shader.uniforms["areaTime"] = time;
      shader.uniforms["areaSun"] = sunDirection;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec4 areaField;
          attribute vec2 areaOwn;
          varying vec2 vAreaOwn;
          varying vec3 vAreaSpot;
          varying vec4 vAreaField;
          varying vec2 vAreaPlace;
          varying float vAreaAway;`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vAreaField = areaField;
          vAreaOwn = areaOwn;
          vAreaSpot = position;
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

/** Straight down, for a page that has no sun. */
const NOON = { value: new THREE.Vector3(0, 1, 0) };
/** How far a look lies over the shipped sheet's own height, metres. */
const OVER_STREETS_M = 0.2;

/** What a look reads of the view it is drawn in. */
interface AreaLight {
  readonly sunDirection?: { readonly value: THREE.Vector3 };
  readonly keepMoving?: () => void;
}

/**
 * One area drawn in look `look`, clickable like the shipped one.
 * `keepMoving` asks for another frame soon: only a look that moves calls it,
 * and only while the area is on screen and near. `sunDirection` is kept
 * current by its owner.
 */
export function areaLookObject(
  look: number,
  area: {
    readonly id: string;
    readonly tiles: AreaTiles;
    /** The area as one closed sheet, which a click between two plates hits. */
    readonly sheet: MeshData;
  },
  colour: number,
  { sunDirection = NOON, keepMoving }: AreaLight = {},
): THREE.Mesh {
  const { material, time } = areaLookMaterial(look, colour, sunDirection);
  const geometry = geometryFrom(area.tiles.mesh);
  geometry.setAttribute(
    "areaField",
    new THREE.BufferAttribute(area.tiles.field, 4),
  );
  geometry.setAttribute(
    "areaOwn",
    new THREE.BufferAttribute(area.tiles.own, 2),
  );
  const object = new THREE.Mesh(geometry, material);
  // OVER THE STREETS TOO, which rise a little over the ground they cross.
  object.position.y = groundLift("areas") + OVER_STREETS_M;
  object.userData["regionId"] = area.id;
  object.renderOrder = RENDER_ORDER.areas;
  if (LOOKS[look - 1]?.solid === true) {
    const sheet = new THREE.Mesh(geometryFrom(area.sheet));
    object.raycast = (ray, hits) => {
      const before = hits.length;
      THREE.Mesh.prototype.raycast.call(object, ray, hits);
      if (hits.length > before) return;
      sheet.matrixWorld.copy(object.matrixWorld);
      const between: THREE.Intersection[] = [];
      sheet.raycast(ray, between);
      hits.push(...between.map((hit) => ({ ...hit, object })));
    };
  }
  const withinM = LOOKS[look - 1]?.movesWithinM;
  if (withinM !== undefined && keepMoving !== undefined) {
    const eye = new THREE.Vector3();
    object.onBeforeRender = (_renderer, _scene, camera) => {
      time.value = (performance.now() / 1000) % 3600;
      object.worldToLocal(camera.getWorldPosition(eye));
      const ball = geometry.boundingSphere;
      if (ball === null) return;
      if (ball.distanceToPoint(eye) < withinM) keepMoving();
    };
  }
  return object;
}
