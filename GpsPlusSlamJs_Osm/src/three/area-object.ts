/**
 * A scored area drawn as an outline around it with its hexagon tiles faint
 * inside: one mesh, one draw call and one program for every colour, on the
 * tiles of `mesh/area-tiles.ts`.
 *
 * WHY UNLIT. An area is a statement about the ground, not a part of it: lit by
 * the sun it is taken for terrain by day and is gone at night.
 *
 * WHY THE OUTLINE HAS A DARK EDGE. A bright line alone is lost on sand and
 * snow, a dark one alone on asphalt; the pair reads on both.
 *
 * @see area-object.ts.md
 */

import * as THREE from "three";

import { AREA_RIM_REACH_M, type AreaTiles } from "../mesh/area-tiles.js";
import { insertAfterAnchor } from "./shader-anchor.js";

const VERTEX_HEAD = `
attribute vec2 areaEdges;
varying vec2 vAreaEdges;
varying vec2 vAreaPlace;`;

const VERTEX_BODY = `
vAreaEdges = areaEdges;
vAreaPlace = position.xz;`;

/** `areaLine` is 1 within m metres of where d is 0, never thinner than a pixel. */
const FRAGMENT_HEAD = `
varying vec2 vAreaEdges;
varying vec2 vAreaPlace;
float areaLine(float d, float m, float pixelM) {
  float edge = max(m, pixelM * 1.4);
  return 1.0 - smoothstep(edge - pixelM * 0.5, edge + pixelM * 0.5, d);
}`;

/**
 * `pixelM` is the metres one pixel covers.
 *
 * THE TILES are just readable near by. Where their lines crowd they are only a
 * breath: at full strength they would tint a whole park and flicker.
 *
 * THE HUE AT FULL STRENGTH: the low end of a scale is too dark for a line.
 *
 * THE OUTLINE STOPS SHORT OF THE REACH, where the distance to the edge stops
 * counting: a pixel wider than that would make every point part of the line,
 * and the area a filled disc.
 *
 * THE STRENGTH IT IS HANDED STAYS: a caller fades an area through its alpha.
 *
 * Notes stand here, not in the text: a comment in it would be shipped.
 */
const FRAGMENT_BODY = `
{
  float pixelM = max(length(fwidth(vAreaPlace)) * 0.7, 1e-4);
  float tiles = areaLine(vAreaEdges.y, 0.1, pixelM)
    * mix(0.45, 0.075, smoothstep(0.25, 1.5, pixelM));
  float wide = areaLine(vAreaEdges.x, 0.65, pixelM) * step(vAreaEdges.x, ${(AREA_RIM_REACH_M - 0.1).toFixed(1)});
  float bright = areaLine(vAreaEdges.x, 0.45, pixelM) * step(vAreaEdges.x, ${(AREA_RIM_REACH_M - 0.1).toFixed(1)});
  float ink = max(tiles, wide * 0.9);
  ink *= diffuseColor.a;
  if (ink < 0.004) discard;
  vec3 hue = diffuseColor.rgb;
  vec3 light = mix(hue / max(max(hue.r, hue.g), max(hue.b, 0.05)), vec3(1.0), 0.18);
  diffuseColor = vec4(mix(light, hue * 0.08, wide - bright), ink);
}`;

function drawEdges(material: THREE.Material): void {
  const inVertex = "area object: the vertex shader";
  const inFragment = "area object: the fragment shader";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = insertAfterAnchor(
      insertAfterAnchor(
        shader.vertexShader,
        "#include <common>",
        VERTEX_HEAD,
        inVertex,
      ),
      "#include <project_vertex>",
      VERTEX_BODY,
      inVertex,
    );
    shader.fragmentShader = insertAfterAnchor(
      insertAfterAnchor(
        shader.fragmentShader,
        "#include <common>",
        FRAGMENT_HEAD,
        inFragment,
      ),
      "#include <color_fragment>",
      FRAGMENT_BODY,
      inFragment,
    );
  };
  material.customProgramCacheKey = () => "area-object";
}

/**
 * One area in `colour` (sRGB `0xrrggbb`). It lies on the ground its tiles were
 * built on: the caller lifts it over its own ground layers, orders it among
 * its see-through ones, and disposes the geometry and the material.
 */
export function areaObject(
  tiles: AreaTiles,
  colour: number,
): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(tiles.positions, 3),
  );
  geometry.setAttribute("areaEdges", new THREE.BufferAttribute(tiles.edges, 2));
  geometry.setIndex(new THREE.BufferAttribute(tiles.indices, 1));
  const material = new THREE.MeshBasicMaterial({
    color: colour,
    transparent: true,
    depthWrite: false,
  });
  drawEdges(material);
  return new THREE.Mesh(geometry, material);
}
