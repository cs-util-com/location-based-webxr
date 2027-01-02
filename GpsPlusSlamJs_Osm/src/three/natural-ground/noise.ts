/**
 * The one picture all natural ground is made from: four patterns in the four
 * channels, each closed at its edges and EVEN, so a threshold in the shader is
 * a share of the ground and far away every pattern goes over into 0.5.
 *
 * @see noise.ts.md
 */
import * as THREE from "three";

import { mulberry32 } from "../../utils/mulberry32.js";

/** Pixels along one side. */
export const GROUND_NOISE_SIZE = 256;
const SIZE = GROUND_NOISE_SIZE;
const SEED = 0x2f6e2b1;

type Field = Float32Array;

const wrap = (i: number): number => ((i % SIZE) + SIZE) % SIZE;

/** Adds one octave of value noise with `cells` cells along each side. */
function addOctave(
  out: Field,
  cells: number,
  amount: number,
  random: () => number,
): void {
  const grid = Float32Array.from({ length: cells * cells }, random);
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < SIZE; y++) {
    const v = (y / SIZE) * cells;
    const row = Math.floor(v);
    const below = ((row + 1) % cells) * cells;
    const fy = ease(v - row);
    for (let x = 0; x < SIZE; x++) {
      const u = (x / SIZE) * cells;
      const col = Math.floor(u);
      const right = (col + 1) % cells;
      const fx = ease(u - col);
      const a = grid[row * cells + col]!;
      const b = grid[row * cells + right]!;
      const c = grid[below + col]!;
      const d = grid[below + right]!;
      const low = a + (b - a) * fx;
      out[y * SIZE + x]! += amount * (low + (c + (d - c) * fx - low) * fy);
    }
  }
}

/** Value noise of several octaves, `[cells, amount]` each. */
function clouds(
  octaves: readonly (readonly [number, number])[],
  random: () => number,
): Field {
  const out = new Float32Array(SIZE * SIZE);
  for (const [cells, amount] of octaves) addOctave(out, cells, amount, random);
  return out;
}

/** The distance to the nearest of one random point per cell: stones, clumps. */
function stones(cells: number, random: () => number): Field {
  const at = Float32Array.from({ length: cells * cells * 2 }, random);
  const out = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) {
    const x = ((i % SIZE) / SIZE) * cells;
    const y = (Math.floor(i / SIZE) / SIZE) * cells;
    const [col, row] = [Math.floor(x), Math.floor(y)];
    let nearest = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = (col + dx + cells) % cells;
        const r = (row + dy + cells) % cells;
        const px = col + dx + at[(r * cells + c) * 2]! - x;
        const py = row + dy + at[(r * cells + c) * 2 + 1]! - y;
        nearest = Math.min(nearest, px * px + py * py);
      }
    }
    out[i] = nearest;
  }
  return out;
}

/** Short bent strokes over one another, each of one lightness: a mat of blades. */
function blades(random: () => number): Field {
  const mat = clouds([[64, 1]], random);
  for (let k = 0; k < 7500; k++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const turn = random() * Math.PI * 2;
    const length = 5 + random() * 11;
    const tone = random() * 1.3;
    const bend = (random() - 0.5) * 0.12;
    for (let s = 0; s < length; s += 0.7) {
      const px = wrap(Math.floor(x + Math.cos(turn + bend * s) * s));
      const py = wrap(Math.floor(y + Math.sin(turn + bend * s) * s));
      mat[py * SIZE + px] = tone * (0.55 + (0.45 * s) / length);
    }
  }
  return mat;
}

/** The field by rank: every value from 0 to 255 covers the same area. */
function even(field: Field): Uint8Array {
  const order = Uint32Array.from(field.keys()).sort(
    (a, b) => field[a]! - field[b]! || a - b,
  );
  const out = new Uint8Array(field.length);
  order.forEach((at, rank) => {
    out[at] = Math.floor((rank / field.length) * 256);
  });
  return out;
}

/**
 * RGBA bytes: R broad clouds, G finer ones, B the distance to stones, A a mat
 * of blades. The same on every device.
 */
export function groundNoisePixels(): Uint8Array<ArrayBuffer> {
  const random = mulberry32(SEED);
  const channels = [
    clouds(
      [
        [4, 0.42],
        [8, 0.3],
        [16, 0.17],
        [32, 0.11],
      ],
      random,
    ),
    clouds(
      [
        [9, 0.3],
        [18, 0.3],
        [37, 0.22],
        [71, 0.18],
      ],
      random,
    ),
    stones(19, random),
    blades(random),
  ].map(even);
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  channels.forEach((channel, c) => {
    channel.forEach((byte, i) => (pixels[i * 4 + c] = byte));
  });
  return pixels;
}

let shared: Uint8Array<ArrayBuffer> | undefined;

/** The picture as a texture; its pixels are made once a page. */
export function groundNoiseTexture(): THREE.DataTexture {
  shared ??= groundNoisePixels();
  const texture = new THREE.DataTexture(shared, SIZE, SIZE);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
