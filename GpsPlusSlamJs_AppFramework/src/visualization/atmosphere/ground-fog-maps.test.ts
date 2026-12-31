import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  createFogMaps,
  evenlySpread,
  FOG_EDGE_CELLS,
  FOG_LAND_CELLS,
} from './ground-fog-maps.js';

/** The four numbers of one texel. */
function texelOf(texture: THREE.DataTexture, x: number, y: number) {
  const { data, width } = texture.image;
  const at = (y * width + x) * 4;
  return [0, 1, 2, 3].map((c) =>
    THREE.DataUtils.fromHalfFloat((data as Uint16Array)[at + c]!)
  );
}

describe('createFogMaps', () => {
  // WHY THIS TEST MATTERS. Three maps share one texture, so that the ground
  // still links on a phone with 16 texture units. One that wrote over another
  // would draw the city's edge as a mountain.
  it('keeps the land, the edge and the noise apart', () => {
    const { texture, setEdge, setLand } = createFogMaps();
    const noiseBefore = texelOf(texture, 5, 5)[3];
    setEdge(Float32Array.from({ length: FOG_EDGE_CELLS ** 2 }, (_, i) => i));
    setLand(
      Float32Array.from({ length: FOG_LAND_CELLS ** 2 * 3 }, (_, i) => -(i % 3))
    );
    expect(texelOf(texture, 5, 5).slice(0, 3)).toEqual([-0, -1, -2]);
    expect(texelOf(texture, 5, 5)[3]).toBe(noiseBefore);
    expect(texelOf(texture, FOG_LAND_CELLS + 7, 1)[0]).toBe(FOG_EDGE_CELLS + 7);
    const last = FOG_LAND_CELLS - 1;
    expect(texelOf(texture, last, last)[2]).toBe(-2);
    expect(texelOf(texture, FOG_LAND_CELLS, 0)[0]).toBe(0);
  });

  // WHY: the noise has to repeat without a seam. A texture filters over the
  // border of the whole picture and not over that of a part, so the part has
  // its first texels again on the far side.
  it('has the noise go on around its border', () => {
    const { texture } = createFogMaps();
    for (const i of [1, 40, 256]) {
      expect(texelOf(texture, 0, i)[3]).toBe(texelOf(texture, 256, i)[3]);
      expect(texelOf(texture, 257, i)[3]).toBe(texelOf(texture, 1, i)[3]);
      expect(texelOf(texture, i, 0)[3]).toBe(texelOf(texture, i, 256)[3]);
      expect(texelOf(texture, i, 257)[3]).toBe(texelOf(texture, i, 1)[3]);
    }
  });

  // WHY: a map of another size would be read shifted by a row in every row.
  it('refuses a map of another size', () => {
    const { setEdge, setLand } = createFogMaps();
    expect(() => setEdge(new Float32Array(9))).toThrow(RangeError);
    expect(() => setLand(new Float32Array(FOG_LAND_CELLS ** 2))).toThrow(
      RangeError
    );
  });
});

describe('evenlySpread', () => {
  // WHY THIS TEST MATTERS. A look says how much of the land lies under a bank.
  // The sky's noise has most of its values near the middle, so a threshold in it
  // says nothing of the kind: a small step there closes all gaps at once.
  it('makes a threshold the share of the land below it', () => {
    const { texture } = createFogMaps();
    const values: number[] = [];
    for (let y = 1; y <= 256; y += 3) {
      for (let x = 1; x <= 256; x += 3) values.push(texelOf(texture, x, y)[3]!);
    }
    for (const share of [0.2, 0.35, 0.5, 0.75]) {
      const below = values.filter((v) => v < share).length;
      expect(below / values.length, String(share)).toBeCloseTo(share, 1);
    }
  });

  // WHY: the banks keep their shape; only how steep the noise is may change.
  it('keeps the order and leaves the given values alone', () => {
    const given = new Uint8Array([9, 200, 9, 30, 31]);
    const spread = evenlySpread(given);
    expect([...given]).toEqual([9, 200, 9, 30, 31]);
    expect(spread[0]).toBe(spread[2]);
    expect(spread[0]).toBeLessThan(spread[3]!);
    expect(spread[3]).toBeLessThan(spread[4]!);
    expect(spread[4]).toBeLessThan(spread[1]!);
  });
});
