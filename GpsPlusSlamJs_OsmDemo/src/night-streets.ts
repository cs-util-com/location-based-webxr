/**
 * The streets at night, a trial behind `streetlight=<strength>` and off
 * without it: after sunset the roads glow in a warm tone, main roads more than
 * side streets, and small points of light stand at the lamps. No light source:
 * a term in the road material and one draw call of points for the whole city.
 *
 * @see night-streets.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { joinStreetLights, STREET_LIGHT_STRIDE } from "osm-h3";
import { ROAD_GLOW_ATTRIBUTE } from "osm-h3/three";
import * as THREE from "three";

import { smoothstep } from "./easing.js";
import type { PlacedCity } from "./held-city.js";

const MAX_STRENGTH = 4;
/** The lamps go on between these heights of the sun, degrees. */
const DUSK = Object.freeze({ fromDeg: 0, toDeg: -5 });
/** The lamps' colour, linear: a warm white near sodium. */
const WARM = Object.freeze([1, 0.6, 0.26] as const);
/** The radiance of a main road at strength 1. */
const ROAD_RADIANCE = 0.16;
/**
 * A light's drawn width, the least and the most it takes on the screen in CSS
 * pixels, and its radiance in the middle at strength 1.
 */
const LIGHT = Object.freeze({
  sizeM: 2.2,
  leastPx: 1.6,
  mostPx: 40,
  radiance: 1.6,
});

/** `streetlight=` as a strength up to 4; undefined for none. */
export function streetLightAtBoot(search: string): number | undefined {
  const value = Number(new URLSearchParams(search).get("streetlight") ?? 0);
  return value > 0 ? Math.min(MAX_STRENGTH, value) : undefined;
}

/** How far the lamps are on, by the sine of the sun's height. */
export function streetLightShare(sunUp: number): number {
  const deg = (Math.asin(Math.min(1, Math.max(-1, sunUp))) * 180) / Math.PI;
  const way = (deg - DUSK.fromDeg) / (DUSK.toDeg - DUSK.fromDeg);
  return smoothstep(Math.min(1, Math.max(0, way)));
}

export interface NightStreets {
  /** The points of light, for the scene; hidden while there are none. */
  readonly lights: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** The city as it is drawn; the new roads under `root` get their glow. */
  setCity(city: PlacedCity, root: THREE.Object3D): void;
  /** The sine of the sun's height. */
  setSunHeight(sunUp: number): void;
  /** Off while AR borrows the roads: the real street has its own lamps. */
  setEnabled(on: boolean): void;
  /** How much of the roads' even glow is drawn, beside lamps that light them. */
  setGlowShare(share: number): void;
  dispose(): void;
}

/** All parts' lights in one geometry, each part moved by its shift. */
function lightsOf(city: PlacedCity): THREE.BufferGeometry {
  // ACROSS THE CELLS, not in each: a cell that comes later can bring the
  // mapped lamps of a road along which an earlier one invented some.
  const lights = joinStreetLights(
    city.parts.flatMap(({ part, shift }) =>
      part.streetLights === undefined
        ? []
        : [{ lights: part.streetLights, shift }],
    ),
  );
  const count = lights.length / STREET_LIGHT_STRIDE;
  const position = new Float32Array(count * 3);
  const strength = new Float32Array(count);
  for (let at = 0; at < count; at++) {
    const from = at * STREET_LIGHT_STRIDE;
    position.set(lights.subarray(from, from + 3), at * 3);
    strength[at] = lights[from + 3]!;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("strength", new THREE.BufferAttribute(strength, 1));
  geometry.setDrawRange(0, count);
  return geometry;
}

/**
 * A disc that is bright in the middle. A light smaller than a pixel or two
 * keeps that size and loses the brightness instead, so it does not flicker as
 * the camera moves.
 */
function lightMaterial(on: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      streetLight: on,
      colour: { value: new THREE.Vector3(...WARM) },
      halfHeightPx: { value: 1 },
      pixelRatio: { value: 1 },
    },
    vertexShader: `
attribute float strength;
uniform float streetLight;
uniform float halfHeightPx;
uniform float pixelRatio;
varying float vLight;
void main() {
  vec4 seen = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * seen;
  float wide = ${LIGHT.sizeM.toFixed(1)} * projectionMatrix[ 1 ][ 1 ] * halfHeightPx / max( 0.1, - seen.z );
  gl_PointSize = clamp( wide, ${LIGHT.leastPx.toFixed(1)} * pixelRatio, ${LIGHT.mostPx.toFixed(1)} * pixelRatio );
  float small = min( 1.0, wide / gl_PointSize );
  vLight = streetLight * strength * mix( small, 1.0, 0.35 ) * exp( seen.z / 6000.0 );
}`,
    fragmentShader: `
uniform vec3 colour;
varying float vLight;
void main() {
  float away = length( gl_PointCoord - 0.5 ) * 2.0;
  float bright = max( 0.0, 1.0 - away );
  gl_FragColor = vec4( mix( colour, vec3( 1.0 ), 0.5 * bright ) * vLight * bright * bright, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

/** Before each draw: the size of the picture the lights go into. */
function followPicture(
  lights: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>,
): void {
  const viewport = new THREE.Vector4();
  lights.onBeforeRender = (renderer) => {
    // The viewport of the target that is drawn into, in its own pixels.
    renderer.getCurrentViewport(viewport);
    const { uniforms } = lights.material;
    uniforms["halfHeightPx"]!.value = viewport.w / 2;
    uniforms["pixelRatio"]!.value = renderer.getPixelRatio();
    lights.material.uniformsNeedUpdate = true;
  };
}

/** The trial at a strength; dark until the sun is down and a city is there. */
export function createNightStreets(strength: number): NightStreets {
  const glow = { value: 0 };
  const on = { value: 0 };
  const lights = new THREE.Points(
    new THREE.BufferGeometry(),
    lightMaterial(on),
  );
  lights.name = "street-lights";
  // The buffers move with the city; three would keep the first bounds.
  lights.frustumCulled = false;
  lights.raycast = () => undefined;
  followPicture(lights);
  const patched = new WeakSet<THREE.Material>();
  let drawn: readonly unknown[] = [];
  let count = 0;
  let share = 0;
  let enabled = true;
  let glowShare = 1;
  const show = () => {
    const now = enabled ? share * strength : 0;
    glow.value = now * ROAD_RADIANCE * glowShare;
    on.value = now * LIGHT.radiance;
    lights.visible = count > 0 && on.value > 0;
  };
  show();

  const light = (material: THREE.Material) => {
    if (patched.has(material)) return;
    patched.add(material);
    const where = "night streets: the road's shader";
    chainShaderPatch(
      material,
      (shader) => {
        shader.uniforms["streetGlow"] = glow;
        shader.vertexShader = insertAfterAnchor(
          insertAfterAnchor(
            shader.vertexShader,
            "#include <common>",
            `\nattribute float ${ROAD_GLOW_ATTRIBUTE};\nvarying float vStreetGlow;`,
            where,
          ),
          "#include <begin_vertex>",
          `\nvStreetGlow = ${ROAD_GLOW_ATTRIBUTE};`,
          where,
        );
        shader.fragmentShader = insertAfterAnchor(
          insertAfterAnchor(
            shader.fragmentShader,
            "#include <common>",
            "\nuniform float streetGlow;\nvarying float vStreetGlow;",
            where,
          ),
          "#include <emissivemap_fragment>",
          // The road's own brightness stays in it, so the paint still shows.
          `\ntotalEmissiveRadiance += streetGlow * vStreetGlow * vec3( ${WARM.map((c) => c.toFixed(2)).join(", ")} ) * ( 0.4 + 1.2 * dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );`,
          where,
        );
      },
      "night-streets",
    );
  };

  return {
    lights,
    setCity(city, root) {
      root.traverse((object) => {
        const { geometry, material } = object as Partial<THREE.Mesh>;
        if (geometry?.getAttribute(ROAD_GLOW_ATTRIBUTE) === undefined) return;
        for (const m of material === undefined ? [] : [material].flat()) {
          light(m);
        }
      });
      const now = city.parts.flatMap(({ part, shift }) => [
        part,
        shift.x,
        shift.y,
        shift.up,
      ]);
      if (now.length === drawn.length && now.every((v, i) => v === drawn[i])) {
        return;
      }
      drawn = now;
      lights.geometry.dispose();
      lights.geometry = lightsOf(city);
      count = lights.geometry.drawRange.count;
      show();
    },
    setSunHeight(sunUp) {
      share = streetLightShare(sunUp);
      show();
    },
    setGlowShare(next) {
      if (next === glowShare) return;
      glowShare = next;
      show();
    },
    setEnabled(next) {
      enabled = next;
      show();
    },
    dispose() {
      lights.geometry.dispose();
      lights.material.dispose();
    },
  };
}
