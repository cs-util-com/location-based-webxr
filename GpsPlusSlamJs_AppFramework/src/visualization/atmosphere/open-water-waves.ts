/**
 * The waves of a map's open water, from a fountain's basin to the sea: a wave
 * field that shows no repeat from any distance, the wind over it, and the foam.
 *
 * WHY NOT A FEW FIXED WAVES. A sum of fixed sine waves is a lattice. Close by
 * many waves hide it; far away only the longest two or three are wider than a
 * pixel, and those alone draw stripes over the whole river. So here
 *
 * 1. every wave's phase is bent by a slow noise, each wave by its own share of
 *    it: crests are short and curved, and no two places have the same sum;
 * 2. all waves fade by the LONGER side of the pixel on the water. A fade by
 *    each wave's own direction keeps the waves that run away from the camera
 *    the longest, and they meet at the horizon like a fan;
 * 3. what faded comes back as roughness, and as a tilt of the mirror towards
 *    the viewer, who sees more of the wave faces turned to them;
 * 4. the wind makes calm and rough patches, which is what is left to see from
 *    far away.
 *
 * Every number of the GLSL comes from {@link OPEN_WATER}; the TypeScript twins
 * are what the tests check.
 *
 * @see open-water-waves.ts.md
 */
import { glslFloat } from '../../utils/glsl-float.js';
import { smoothstep } from '../../utils/smoothstep.js';
import { hashNoise2, hashNoise2Glsl } from '../hash-noise.js';

const GRAVITY = 9.81;

interface OpenWave {
  /** Travel direction, degrees clockwise from +x toward +z. */
  readonly directionDeg: number;
  readonly wavelengthM: number;
  /** The steepest slope of the wave, A k. */
  readonly steepness: number;
  readonly phase: number;
  /** How far each of the two noises shifts the phase, radians. */
  readonly bend: readonly [number, number];
}

/** One wave, its fields in the order of {@link OpenWave}. */
const wave = (
  directionDeg: number,
  wavelengthM: number,
  steepness: number,
  phase: number,
  bend: readonly [number, number]
): OpenWave => ({ directionDeg, wavelengthM, steepness, phase, bend });

export const OPEN_WATER = {
  /**
   * Four long waves and four short ones, at the size of the open sea. The
   * lengths have no common multiple, and neighbours in length run in
   * different directions, so that at every distance those still seen cross.
   */
  long: [
    wave(4, 29, 0.04, 0.4, [4.6, 1.7]),
    wave(62, 18.7, 0.042, 4.1, [-2.3, 5.2]),
    wave(-37, 12.3, 0.042, 2.2, [4.7, -4.3]),
    wave(29, 7.9, 0.044, 5.5, [-5.9, -4.1]),
  ],
  short: [
    wave(-19, 4.3, 0.044, 1.1, [6.1, -3.7]),
    wave(46, 2.6, 0.04, 3.0, [3.9, 7.1]),
    wave(9, 1.57, 0.038, 0.2, [-5.9, 3.1]),
    wave(83, 0.93, 0.034, 4.8, [3.7, 6.1]),
  ],
  /** The steepness of the smallest water's waves, as a share of the sea's. */
  calmest: 0.55,
  /** The bending noise's cell, metres of the open sea. */
  bendCellM: 47,
  /** How fast the bending noise drifts, metres a second of the open sea. */
  bendDrift: [0.5, 0.27] as const,
  /** Short waves are carried by the slope of the long ones, metres. */
  ride: 14,
  /** A wave is whole up to `whole` radians of phase per pixel, gone at `gone`. */
  fadeRad: { whole: 0.4, gone: 1.4 },
  /** How much stronger and weaker the bending noise makes the waves. */
  groups: 0.45,
  /**
   * The wind's patches: their cell in metres of the ground, their drift, the
   * waves' strength in the calmest and the roughest, and how much darker the
   * water is at an even wind than without any.
   */
  wind: {
    cellM: 170,
    drift: [2.2, 1.2] as const,
    calm: 0.45,
    rough: 1.3,
    shade: 0.3,
  },
  /**
   * How much lighter the water itself is on a face that rises with the wind and
   * darker on one that falls, per unit of slope. Under a dim sky the mirror
   * image alone leaves the waves unseen from above. The short waves count half:
   * from high above their crossings look woven.
   */
  relief: { gain: 2.2, toward: [0.88, 0.475] as const },
  roughnessNear: 0.06,
  roughnessFoam: 0.75,
  /** The footprint at which half of the slopes' variance has faded, metres. */
  lostHalfM: 0.6,
  foam: {
    colour: [0.62, 0.68, 0.7] as const,
    /** Foam lies where the long waves are this steep. */
    steep: [0.14, 0.27] as const,
    /** How much of the water the densest foam covers. */
    most: 0.7,
    /** Foam at a bank of the sea reaches this far out, metres. */
    bankM: 1.8,
    /** The pixel's length on the water from which foam is no longer drawn. */
    goneM: 1.6,
  },
} as const;

const W = OPEN_WATER;

const wavenumber = ({ wavelengthM }: OpenWave) => (2 * Math.PI) / wavelengthM;
/** Deep water: ω = √(g k). */
const frequency = (w: OpenWave) => Math.sqrt(GRAVITY * wavenumber(w));
const heading = ({ directionDeg }: OpenWave): [number, number] => {
  const angle = (directionDeg * Math.PI) / 180;
  return [Math.cos(angle), Math.sin(angle)];
};

/** The slopes' variance of all waves, both axes together, at an even wind. */
export const OPEN_WATER_VARIANCE = [...W.long, ...W.short].reduce(
  (sum, { steepness }) => sum + steepness ** 2 / 2,
  0
);

/** How steep the waves of a size are, as a share of the open sea's. */
const calmOfSize = (size: number): number => W.calmest + (1 - W.calmest) * size;

/** How much of a wave is left when a pixel is `footprint` long, 0 to 1. */
function fadeOf(w: OpenWave, footprint: number): number {
  const { whole, gone } = W.fadeRad;
  const left = (gone - wavenumber(w) * footprint) / (gone - whole);
  return Math.min(1, Math.max(0, left));
}

/** The wind at a place of the ground: 1 is even. Twin of `waterWindAt`. */
export function openWaterWind(x: number, z: number, t: number): number {
  const { cellM, drift, calm, rough } = W.wind;
  const [n] = hashNoise2(
    (x - drift[0] * t) / cellM,
    (z - drift[1] * t) / cellM
  );
  return calm + (rough - calm) * smoothstep(-0.6, 0.6, n);
}

/**
 * The slope (∂h/∂x, ∂h/∂z) of water of size `size` (over 0, up to 1) at an even
 * wind. `footprintM` is the longer side of a pixel on the water.
 */
export function openWaterSlope(
  x: number,
  z: number,
  t: number,
  size = 1,
  footprintM = 0
): [number, number] {
  const [px, pz, pt] = [x / size, z / size, t / Math.sqrt(size)];
  const footprint = footprintM / size;
  const [n0, n1] = hashNoise2(
    (px - W.bendDrift[0] * pt) / W.bendCellM,
    (pz - W.bendDrift[1] * pt) / W.bendCellM
  );
  const sum = (
    waves: readonly OpenWave[],
    [qx, qz]: readonly [number, number],
    group: number
  ): [number, number] => {
    let [sx, sz] = [0, 0];
    for (const w of waves) {
      const [dx, dz] = heading(w);
      const phase =
        wavenumber(w) * (dx * qx + dz * qz) +
        w.bend[0] * n0 +
        w.bend[1] * n1 +
        w.phase -
        frequency(w) * pt;
      const s = w.steepness * fadeOf(w, footprint) * group * Math.cos(phase);
      sx += s * dx;
      sz += s * dz;
    }
    return [sx, sz];
  };
  const long = sum(W.long, [px, pz], 1 + W.groups * n0);
  const short = sum(
    W.short,
    [px + W.ride * long[0], pz + W.ride * long[1]],
    1 + W.groups * n1
  );
  const calm = calmOfSize(size);
  return [calm * (long[0] + short[0]), calm * (long[1] + short[1])];
}

/**
 * The variance of the slopes that faded, both axes together, at an even wind:
 * a curve through the exact sum of {@link openWaterLostExact}.
 */
export function openWaterLost(footprintM: number, size = 1): number {
  const footprint = footprintM / size;
  return (
    (calmOfSize(size) ** 2 * OPEN_WATER_VARIANCE * footprint) /
    (footprint + W.lostHalfM)
  );
}

/** What {@link openWaterLost} stands for: the sum over the waves. */
export function openWaterLostExact(footprintM: number, size = 1): number {
  return [...W.long, ...W.short].reduce(
    (sum, w) =>
      sum +
      (calmOfSize(size) ** 2 *
        w.steepness ** 2 *
        (1 - fadeOf(w, footprintM / size) ** 2)) /
        2,
    0
  );
}

const vec = (values: readonly number[]): string =>
  `vec${values.length}(${values.map(glslFloat).join(', ')})`;

/** Four waves in one go: their slopes, at `q`, `strength` times as steep. */
function fourWaves(
  waves: readonly OpenWave[],
  names: { readonly at: string; readonly to: string; readonly group: string }
): string {
  const { whole, gone } = W.fadeRad;
  const of = (value: (w: OpenWave) => number) => vec(waves.map(value));
  return `  vec4 ${names.to}Turn = ${of((w) => wavenumber(w) * heading(w)[0])} * ${names.at}.x + ${of((w) => wavenumber(w) * heading(w)[1])} * ${names.at}.y
    + ${of((w) => w.bend[0])} * bend.x + ${of((w) => w.bend[1])} * bend.y + ${of((w) => w.phase)} - ${of(frequency)} * t;
  vec4 ${names.to}Steep = ${of((w) => w.steepness)} * cos(${names.to}Turn)
    * clamp(${glslFloat(gone / (gone - whole))} - ${of((w) => wavenumber(w) / (gone - whole))} * footprint, 0.0, 1.0);
  vec2 ${names.to} = ${names.group} * vec2(dot(${names.to}Steep, ${of((w) => heading(w)[0])}), dot(${names.to}Steep, ${of((w) => heading(w)[1])}));`;
}

/**
 * Vertex shader: `float waterWindAt(vec2 ground, float t)`. Per vertex, as the
 * patches are far wider than a triangle of a map.
 */
export const openWaterWindGlsl = (): string => {
  const { cellM, drift, calm, rough } = W.wind;
  return `${hashNoise2Glsl('waterWind')}
float waterWindAt(vec2 ground, float t) {
  float n = waterWindNoise2((ground - ${vec(drift)} * t) / ${glslFloat(cellM)}).x;
  return mix(${glslFloat(calm)}, ${glslFloat(rough)}, smoothstep(-0.6, 0.6, n));
}`;
};

/**
 * Fragment shader: `OpenWater openWaterAt(vec2 p, float t, float strength,
 * float footprint)`. `p`, `t` and `footprint` are in the measure of the open
 * sea (divided by the size, the time by its root); `strength` is the wind times
 * the calm of the size.
 */
export const openWaterGlsl = (): string => `${hashNoise2Glsl('waterBend')}
struct OpenWater { vec2 slope; float lost; vec2 bend; vec2 relief; float crest; float lace; };
OpenWater openWaterAt(vec2 p, float t, float strength, float footprint) {
  vec2 bend = waterBendNoise2((p - ${vec(W.bendDrift)} * t) * ${glslFloat(1 / W.bendCellM)});
  vec2 groups = strength * (1.0 + ${glslFloat(W.groups)} * bend);
${fourWaves(W.long, { at: 'p', to: 'far', group: 'groups.x' })}
  vec2 q = p + ${glslFloat(W.ride)} * far;
${fourWaves(W.short, { at: 'q', to: 'near', group: 'groups.y' })}
  float lost = ${glslFloat(OPEN_WATER_VARIANCE)} * strength * strength * footprint / (footprint + ${glslFloat(W.lostHalfM)});
  // Foam is a net: it is thin where the short waves lift it apart.
  float lace = 1.0 - min(1.0, abs(dot(nearSteep, ${vec(W.short.map(({ steepness }, i) => [0.45, -0.75, 0.75, 0.6][i]! / steepness))})));
  return OpenWater(far + near, lost, bend, far + 0.5 * near, length(far), lace);
}`;
