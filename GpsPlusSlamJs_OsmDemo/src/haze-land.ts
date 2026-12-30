/**
 * The land under the haze as a small map: its height, the floor of the valley
 * it lies in, and how high the country around stands. Read from the heights the
 * far land is drawn with, a few rows a frame, and only again when they changed.
 *
 * @see haze-land.ts.md
 */
import * as THREE from "three";

/** The map's cells along each side. */
const CELLS = 192;
/** Half its width, metres: a cell is about 210 m. */
const HALF_M = 20_000;
/** So many rows are read in a frame. */
const ROWS = 8;
/** A valley's floor is the lowest land this many cells around, about 850 m. */
const FLOOR_CELLS = 4;
/** The country around a place reaches this many cells, about 2 km. */
const AROUND_CELLS = 10;

/** Runs `pick` over every row, then over every column of what that gave. */
function twoWays(
  from: Float32Array,
  n: number,
  pick: (at: (k: number) => number) => number,
): Float32Array {
  const clamped = (i: number) => Math.min(n - 1, Math.max(0, i));
  const once = new Float32Array(n * n);
  const twice = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const row = Math.floor(i / n) * n;
    once[i] = pick((k) => from[row + clamped((i % n) + k)]!);
  }
  for (let i = 0; i < n * n; i++) {
    const row = Math.floor(i / n);
    twice[i] = pick((k) => once[clamped(row + k) * n + (i % n)]!);
  }
  return twice;
}

function mean(from: Float32Array, n: number, reach: number): Float32Array {
  return twoWays(from, n, (at) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += at(k);
    return sum / (2 * reach + 1);
  });
}

/** The floor of the valleys of an `n` by `n` map of heights, smoothed. */
export function valleyFloor(
  heights: Float32Array,
  n: number,
  reach: number,
): Float32Array {
  const lowest = twoWays(heights, n, (at) => {
    let low = Infinity;
    for (let k = -reach; k <= reach; k++) low = Math.min(low, at(k));
    return low;
  });
  return mean(lowest, n, reach);
}

/** The land's height at a place in the scene, metres; undefined: not there. */
export type LandHeight = (x: number, z: number) => number | undefined;

export interface HazeLand {
  readonly uniforms: {
    /** Red the height, green the valley's floor, blue the country's mean. */
    readonly hazeLand: { readonly value: THREE.DataTexture };
    /** Centre x and z, half width, and 1 once heights are there. */
    readonly hazeLandSquare: { readonly value: THREE.Vector4 };
  };
  /** Once a frame: goes on reading, if there is something to read. */
  follow(
    centre: { readonly x: number; readonly z: number },
    height: LandHeight,
  ): void;
  /** Other heights are there now: read them again. */
  changed(): void;
  dispose(): void;
}

export function createHazeLand(): HazeLand {
  const texels = new Uint16Array(CELLS * CELLS * 4);
  const map = new THREE.DataTexture(
    texels,
    CELLS,
    CELLS,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const square = new THREE.Vector4(0, 0, HALF_M, 0);
  const reading = new Float32Array(CELLS * CELLS);
  const centre = { x: Number.NaN, z: Number.NaN };
  let row = 0;
  let stale = true;

  const finish = () => {
    let sum = 0;
    let known = 0;
    for (const h of reading) {
      if (Number.isNaN(h)) continue;
      sum += h;
      known += 1;
    }
    if (known === 0) {
      square.w = 0;
      return;
    }
    // What is missing takes the last known height of its row, else the mean.
    let last = sum / known;
    for (let i = 0; i < reading.length; i++) {
      if (i % CELLS === 0) last = sum / known;
      if (Number.isNaN(reading[i])) reading[i] = last;
      else last = reading[i]!;
    }
    const floor = valleyFloor(reading, CELLS, FLOOR_CELLS);
    const around = mean(reading, CELLS, AROUND_CELLS);
    const half = (value: number) => THREE.DataUtils.toHalfFloat(value);
    for (let i = 0; i < reading.length; i++) {
      texels[i * 4] = half(reading[i]!);
      texels[i * 4 + 1] = half(floor[i]!);
      texels[i * 4 + 2] = half(around[i]!);
      texels[i * 4 + 3] = half(1);
    }
    map.needsUpdate = true;
    square.set(centre.x, centre.z, HALF_M, 1);
  };

  return {
    uniforms: { hazeLand: { value: map }, hazeLandSquare: { value: square } },
    follow(to, height) {
      if (to.x !== centre.x || to.z !== centre.z) {
        centre.x = to.x;
        centre.z = to.z;
        stale = true;
        row = 0;
      }
      if (row === 0) {
        if (!stale) return;
        stale = false;
      }
      const cell = (2 * HALF_M) / CELLS;
      for (const end = row + ROWS; row < end; row++) {
        for (let i = 0; i < CELLS; i++) {
          reading[row * CELLS + i] =
            height(
              centre.x - HALF_M + (i + 0.5) * cell,
              centre.z - HALF_M + (row + 0.5) * cell,
            ) ?? Number.NaN;
        }
      }
      if (row < CELLS) return;
      row = 0;
      finish();
    },
    changed() {
      stale = true;
    },
    dispose() {
      map.dispose();
    },
  };
}
