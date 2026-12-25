/**
 * The water on the relief's tiles around a city: the shore from the tile's
 * own heights. The imagery's water mask has texels of about 2.4 km, so a
 * river ended in dark blobs; the height tiles are a hundred times finer and
 * already on the graphics card.
 *
 * @see globe-relief-water.ts.md
 */
import type * as THREE from "three";

import {
  GROUND_BASE_GLSL,
  isLowCountry,
  lowRegionMark,
} from "gps-plus-slam-app-framework/visualization/ground-base-colour";

import type { GeographicBounds } from "./globe-terrain.js";

/** Every so many heights of a tile are read for `isLowCountry`. */
const LOW_STEP = 17;

/**
 * `globeReliefWater(coarse)`: the water at this pixel (`groundWater`) from the
 * height here, four a texel and a half away and four further out. The sea is
 * what most of the near ones say, so a lone marsh post is no speck; level is
 * what all nine say.
 */
const RELIEF_WATER_GLSL = /* glsl */ `
uniform float uTerrainLow;
float globeReliefWater( float coarse ) {
  vec2 texel = 1.0 / vec2( textureSize( bumpMap, 0 ) );
  float here = textureLod( bumpMap, vBumpMapUv, 0.0 ).x;
  float least = here;
  float most = here;
  float sea = groundSeaAt( here );
  for ( int i = 0; i < 4; i ++ ) {
    vec2 side = i < 2 ? vec2( float( i ) * 2.0 - 1.0, 0.0 ) : vec2( 0.0, float( i ) * 2.0 - 5.0 );
    float by = textureLod( bumpMap, vBumpMapUv + side * 1.5 * texel, 0.0 ).x;
    float away = textureLod( bumpMap, vBumpMapUv + ( side + side.yx * vec2( 1.0, -1.0 ) ) * 3.0 * texel, 0.0 ).x;
    sea += groundSeaAt( by );
    least = min( least, min( by, away ) );
    most = max( most, max( by, away ) );
  }
  return groundWater( coarse, smoothstep( 0.35, 0.65, sea / 5.0 ), 1.0 - smoothstep( 0.1, 0.6, most - least ), uTerrainLow, here );
}
`;

/** The tile library breaks the line inside the brackets on a tile with a map laid over it. */
const MAIN = /void main\(\s*\)\s*\{/;

/** Per grid, as sixteen tiles and more share one. */
const lowGrids = new WeakMap<object, boolean>();

const DEG = Math.PI / 180;

/**
 * `groundWater`'s `low` for a tile: the mark of the known low region the
 * middle of its `bounds` (radians) is in, else 1 when its height grid is a low
 * country's, else 0; 0 without heights.
 */
export function lowTileMark(
  heights: THREE.Texture | null | undefined,
  bounds: GeographicBounds,
): 0 | 1 | 2 {
  const { data } = (heights?.image ?? {}) as { data?: ArrayLike<number> };
  if (data === undefined) return 0;
  const region = lowRegionMark({
    lat: (bounds.south + bounds.north) / 2 / DEG,
    lng: (bounds.west + bounds.east) / 2 / DEG,
  });
  if (region !== 0) return region;
  let low = lowGrids.get(data);
  if (low === undefined) {
    low = isLowCountry(data, LOW_STEP);
    lowGrids.set(data, low);
  }
  return low ? 1 : 0;
}

/**
 * Puts `globeReliefWater` into a relief tile's shader, for the globe's surface
 * code to call. A template without that code gets nothing.
 */
export function patchReliefWater(
  shader: THREE.WebGLProgramParametersWithUniforms,
  low: 0 | 1 | 2,
): void {
  const parts = shader.fragmentShader.split(MAIN);
  if (!shader.fragmentShader.includes(GROUND_BASE_GLSL)) return;
  if (parts.length !== 2) {
    throw new Error(
      `globe relief water: "void main() {" occurs ${parts.length - 1} times in the shader, expected once`,
    );
  }
  shader.uniforms.uTerrainLow = { value: low };
  shader.fragmentShader = `#define GLOBE_RELIEF_WATER\n${parts[0]}${RELIEF_WATER_GLSL}void main() {${parts[1]}`;
}
