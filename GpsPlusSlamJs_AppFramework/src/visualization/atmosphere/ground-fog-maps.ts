/**
 * All that the ground fog looks up, in one texture: how far a place lies beyond
 * the drawn city, the heights of the land, and the noise its banks follow.
 *
 * WHY ONE. A fragment program may read only 16 textures on many phones, and the
 * globe's relief with its sea, its sky and the clouds' shadow already reads 15.
 * With more than 16 it does not link there, and the globe is not drawn.
 *
 * @see ground-fog-maps.ts.md
 */
import * as THREE from 'three';

import { glslFloat } from '../../utils/glsl-float.js';
import { cloudNoise } from './cloud-layer.js';

/** The cells along each side of the map of the city's edge. */
export const FOG_EDGE_CELLS = 96;
/** And of the land's. */
export const FOG_LAND_CELLS = 192;
/** The noise repeats after this many texels. */
const NOISE = 256;
/** The noise has its first texels again around it, so that it repeats. */
const HEIGHT = NOISE + 2;
/** The land's map from 0 on in the first three channels, the edge's beside it. */
const WIDTH = FOG_LAND_CELLS + FOG_EDGE_CELLS;

/** Each value's place among all of them, 0 to 255. */
export function evenlySpread(values: Uint8Array): Uint8Array {
  const count = new Uint32Array(256);
  for (const value of values) count[value]! += 1;
  const place = new Uint8Array(256);
  let below = 0;
  for (let value = 0; value < 256; value++) {
    const middle = below + count[value]! / 2;
    place[value] = Math.round((255 * middle) / values.length);
    below += count[value]!;
  }
  return values.map((value) => place[value]!);
}

/**
 * The three lookups, each filtered and clamped as a texture of its own would
 * be. `fogNoiseAt` repeats after 1; the others take a place from 0 to 1.
 */
export const FOG_MAPS_GLSL = /* glsl */ `
uniform sampler2D fogMaps;
vec4 fogTexel(vec2 at) { return texture2D(fogMaps, at / vec2(${glslFloat(WIDTH)}, ${glslFloat(HEIGHT)})); }
float fogNoiseAt(vec2 at) { return fogTexel(fract(at) * ${glslFloat(NOISE)} + 1.0).a; }
vec3 fogLandTexel(vec2 at) { return fogTexel(clamp(at * ${glslFloat(FOG_LAND_CELLS)}, 0.5, ${glslFloat(FOG_LAND_CELLS - 0.5)})).rgb; }
float fogEdgeTexel(vec2 at) { return fogTexel(clamp(at * ${glslFloat(FOG_EDGE_CELLS)}, 0.5, ${glslFloat(FOG_EDGE_CELLS - 0.5)}) + vec2(${glslFloat(FOG_LAND_CELLS)}, 0.0)).r; }
`;

export interface FogMaps {
  readonly texture: THREE.DataTexture;
  /** Per cell the metres beyond the edge, 0 inside. RangeError for another size. */
  setEdge(beyondM: ArrayLike<number>): void;
  /**
   * Per cell the height, the valley's floor and the country's mean, metres.
   * RangeError for another size.
   */
  setLand(land: ArrayLike<number>): void;
}

/** RangeError unless `values` has the size of its map. */
function checkSize(values: ArrayLike<number>, size: number): void {
  if (values.length === size) return;
  throw new RangeError(
    `the fog's map needs ${size} values, got ${values.length}`
  );
}

/** The caller disposes the texture. */
export function createFogMaps(): FogMaps {
  const half = (value: number) => THREE.DataUtils.toHalfFloat(value);
  const texels = new Uint16Array(WIDTH * HEIGHT * 4);
  const noise = evenlySpread(cloudNoise(NOISE, 1));
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < NOISE + 2; x++) {
      const from =
        ((y + NOISE - 1) % NOISE) * NOISE + ((x + NOISE - 1) % NOISE);
      texels[(y * WIDTH + x) * 4 + 3] = half(noise[from]! / 255);
    }
  }
  const texture = new THREE.DataTexture(
    texels,
    WIDTH,
    HEIGHT,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  );
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  /** Puts a square map of `channels` numbers a cell at column `left`. */
  const put = (
    values: ArrayLike<number>,
    cells: number,
    channels: number,
    left: number
  ) => {
    checkSize(values, cells * cells * channels);
    for (let i = 0; i < cells * cells; i++) {
      const to = (Math.floor(i / cells) * WIDTH + left + (i % cells)) * 4;
      for (let c = 0; c < channels; c++) {
        texels[to + c] = half(values[i * channels + c]!);
      }
    }
    texture.needsUpdate = true;
  };
  return {
    texture,
    setEdge(beyondM) {
      put(beyondM, FOG_EDGE_CELLS, 1, FOG_LAND_CELLS);
    },
    setLand(land) {
      put(land, FOG_LAND_CELLS, 3, 0);
    },
  };
}
