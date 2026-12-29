/**
 * The two noise pictures of the open water, made once at the start: the slopes
 * of two unrelated rough surfaces, and slow noise for wind, life clocks and
 * foam. Both close at their edges and are the same on every device.
 *
 * @see water-noise.ts.md
 */

/** Pixels along one side of both pictures. */
export const WATER_NOISE_SIZE = 256;
const SIZE = WATER_NOISE_SIZE;

/** The largest slope a pixel holds, in standard deviations. */
const RANGE = 3.6;

/** Repeatable random numbers from 0 to 1. */
function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Octave {
  /** Cells along each side: whole numbers, so that the picture closes. */
  readonly cells: readonly [number, number];
  readonly amount: number;
  /** 0 is plain noise, 1 has narrow crests and wide hollows. */
  readonly crests: number;
}

/** Random unit vectors, two numbers each. */
function gradients(count: number, random: () => number): Float32Array {
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    let x: number;
    let y: number;
    let length: number;
    do {
      x = random() * 2 - 1;
      y = random() * 2 - 1;
      length = Math.hypot(x, y);
    } while (length > 1 || length < 0.1);
    out[i * 2] = x / length;
    out[i * 2 + 1] = y / length;
  }
  return out;
}

const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Adds one octave of gradient noise. */
function addOctave(
  out: Float32Array,
  { cells: [cellsX, cellsY], amount, crests }: Octave,
  random: () => number
): void {
  const g = gradients(cellsX * cellsY, random);
  const dot = (cell: number, x: number, y: number): number =>
    g[cell * 2]! * x + g[cell * 2 + 1]! * y;
  for (let j = 0; j < SIZE; j++) {
    const v = (j / SIZE) * cellsY;
    const y0 = Math.floor(v);
    const fy = v - y0;
    const r0 = y0 * cellsX;
    const r1 = ((y0 + 1) % cellsY) * cellsX;
    for (let i = 0; i < SIZE; i++) {
      const u = (i / SIZE) * cellsX;
      const x0 = Math.floor(u);
      const x1 = (x0 + 1) % cellsX;
      const fx = u - x0;
      const wx = ease(fx);
      const a = dot(r0 + x0, fx, fy);
      const b = dot(r0 + x1, fx - 1, fy);
      const c = dot(r1 + x0, fx, fy - 1);
      const d = dot(r1 + x1, fx - 1, fy - 1);
      const low = a + (b - a) * wx;
      const n = low + (c + (d - c) * wx - low) * ease(fy);
      const crest = 0.35 - Math.sqrt(n * n + 0.004);
      out[j * SIZE + i]! += amount * (n + (crest - n) * crests);
    }
  }
}

const byte = (value: number): number =>
  Math.max(0, Math.min(255, Math.round(value)));

/**
 * About twice as many cells along the wind (x) as across it: crests lie across.
 */
const WAVES: readonly Octave[] = [
  { cells: [7, 4], amount: 1, crests: 0.25 },
  { cells: [13, 7], amount: 0.52, crests: 0.5 },
  { cells: [25, 14], amount: 0.21, crests: 0.6 },
  { cells: [45, 27], amount: 0.085, crests: 0.5 },
  { cells: [79, 53], amount: 0.03, crests: 0.2 },
];

/**
 * RGBA: the slopes (x, y) of one surface in R and G and of another in B and A.
 * 127.5 is level.
 */
export function waterSlopePixels(): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let field = 0; field < 2; field++) {
    const random = randomFrom(71 + field * 1009);
    const height = new Float32Array(SIZE * SIZE);
    for (const octave of WAVES) addOctave(height, octave, random);
    const at = (i: number, j: number): number =>
      height[((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE)]!;
    const slopes = new Float32Array(SIZE * SIZE * 2);
    let sum = 0;
    for (let k = 0; k < height.length; k++) {
      const [i, j] = [k % SIZE, Math.floor(k / SIZE)];
      const x = at(i + 1, j) - at(i - 1, j);
      const y = at(i, j + 1) - at(i, j - 1);
      slopes[k * 2] = x;
      slopes[k * 2 + 1] = y;
      sum += x * x + y * y;
    }
    const scale = 127 / (RANGE * Math.sqrt(sum / slopes.length));
    for (let k = 0; k < height.length; k++) {
      pixels[k * 4 + field * 2] = byte(127.5 + slopes[k * 2]! * scale);
      pixels[k * 4 + field * 2 + 1] = byte(127.5 + slopes[k * 2 + 1]! * scale);
    }
  }
  return pixels;
}

/** RG: slow noise about 127.5; R is the wind, G the clock of the lives. */
export function waterPlacePixels(): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let channel = 0; channel < 2; channel++) {
    const random = randomFrom(5 + channel * 77);
    const noise = new Float32Array(SIZE * SIZE);
    const fine = channel === 0 ? 0.6 : 0.3;
    addOctave(noise, { cells: [11, 11], amount: 1, crests: 0 }, random);
    addOctave(noise, { cells: [23, 23], amount: fine, crests: 0 }, random);
    noise.forEach((n, k) => {
      pixels[k * 4 + channel] = byte(127.5 + n * 150);
    });
  }
  return pixels;
}
