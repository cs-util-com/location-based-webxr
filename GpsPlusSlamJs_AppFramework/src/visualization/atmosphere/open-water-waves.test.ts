/**
 * Tests for the waves of a map's open water.
 *
 * Why this file matters: the water before this one was six fixed waves. Each
 * test of it passed, and from a bridge the river was a striped cloth. So the
 * first test here is of what one sees: whether the water repeats itself.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  OPEN_WATER,
  OPEN_WATER_VARIANCE,
  openWaterGlsl,
  openWaterLost,
  openWaterLostExact,
  openWaterSlope,
  openWaterWind,
  openWaterWindGlsl,
} from './open-water-waves.js';
import { waterSlope } from './water-surface-material.js';

type Slope = (x: number, z: number) => readonly [number, number];

const [STEP_M, SIDE, REACH] = [2.5, 200, 100];

/** How well the field fits onto itself, moved by so many steps. */
function fitMoved(field: Float64Array, right: number, down: number): number {
  let [both, here, there] = [0, 0, 0];
  const lastCol = Math.min(SIDE, SIDE - right);
  for (let row = 0; row < SIDE - down; row += 5) {
    for (let col = Math.max(0, -right); col < lastCol; col += 3) {
      const p = (row * SIDE + col) * 2;
      const q = ((row + down) * SIDE + col + right) * 2;
      both += field[p]! * field[q]! + field[p + 1]! * field[q + 1]!;
      here += field[p]! ** 2 + field[p + 1]! ** 2;
      there += field[q]! ** 2 + field[q + 1]! ** 2;
    }
  }
  return both / Math.sqrt(here * there);
}

/**
 * How well the best shifted copy of 500 m of water fits onto itself, for shifts
 * of 40 to 250 m: 1 is a perfect repeat, 0 is none.
 */
function strongestRepeat(slope: Slope, atX = 0, atZ = 0): number {
  const field = new Float64Array(SIDE * SIDE * 2);
  for (let i = 0; i < SIDE * SIDE; i += 1) {
    const [col, row] = [i % SIDE, Math.floor(i / SIDE)];
    field.set(slope(atX + col * STEP_M, atZ + row * STEP_M), i * 2);
  }
  let strongest = 0;
  for (let down = 0; down <= REACH; down += 1) {
    for (let right = -REACH; right <= REACH; right += 1) {
      const shift = Math.hypot(right, down);
      if (shift * STEP_M < 40 || shift > REACH) continue;
      strongest = Math.max(strongest, fitMoved(field, right, down));
    }
  }
  return strongest;
}

describe('the pattern of the open water', () => {
  // WHY: this is the reported fault, "clear patterns, depending on how far away
  // one is". The footprints are those of a pixel from close by to about 800 m,
  // where only the longest waves are left.
  it.each([0, 1, 2, 3])(
    'does not repeat over 500 m, seen with pixels of %i m',
    (footprintM) => {
      const slope: Slope = (x, z) => openWaterSlope(x, z, 60, 1, footprintM);
      expect(strongestRepeat(slope)).toBeLessThan(0.3);
      expect(strongestRepeat(slope, 3000, -7000)).toBeLessThan(0.3);
    }
  );

  // WHY: a measure that calls everything pattern-free would pass the test above.
  // Six fixed waves are what it has to catch.
  it('is told from six fixed waves, which do', () => {
    for (const footprintM of [0, 3]) {
      const slope: Slope = (x, z) => waterSlope(x, z, 60, footprintM);
      expect(strongestRepeat(slope)).toBeGreaterThan(0.9);
    }
  });
});

describe('the waves', () => {
  // WHY: water that leans mirrors a leaning sky over a whole lake.
  it('are level on average, and as steep as their variance says', () => {
    let [sx, sz, squares, count] = [0, 0, 0, 0];
    for (let x = 0; x < 900; x += 7.3) {
      for (let z = 0; z < 900; z += 6.1) {
        const [dx, dz] = openWaterSlope(x, z, 12);
        sx += dx;
        sz += dz;
        squares += dx * dx + dz * dz;
        count += 1;
      }
    }
    expect(Math.abs(sx / count)).toBeLessThan(0.005);
    expect(Math.abs(sz / count)).toBeLessThan(0.005);
    // The bend makes groups of waves, which adds a little.
    expect(squares / count / OPEN_WATER_VARIANCE).toBeGreaterThan(0.9);
    expect(squares / count / OPEN_WATER_VARIANCE).toBeLessThan(1.2);
  });

  // WHY: a pond with the waves of the sea is one mirror that tilts as a whole.
  it('are shorter, slower and calmer on small water', () => {
    const size = 0.16;
    const [x, z] = openWaterSlope(1.2, 0.4, 2, size);
    const [seaX, seaZ] = openWaterSlope(1.2 / size, 0.4 / size, 2 / 0.4);
    const calm = Math.hypot(x, z) / Math.hypot(seaX, seaZ);
    expect(calm).toBeGreaterThan(0.5);
    expect(calm).toBeLessThan(0.7);
    expect(x / z).toBeCloseTo(seaX / seaZ, 9);
  });

  // WHY: detail under the size of a pixel flickers.
  it('are gone where a pixel is longer than they are', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -4000, max: 4000, noNaN: true }),
        fc.double({ min: -4000, max: 4000, noNaN: true }),
        (x, z) => {
          expect(Math.hypot(...openWaterSlope(x, z, 5, 1, 7))).toBe(0);
          expect(Math.hypot(...openWaterSlope(x, z, 5, 0.16, 1.1))).toBe(0);
        }
      )
    );
  });

  // WHY: what fades must come back as roughness, or far water is a clean
  // mirror. The shader has a curve in place of the sum over eight waves.
  it('come back as the variance that was lost, within an eighth of it', () => {
    for (const size of [1, 0.45, 0.16]) {
      const all = openWaterLostExact(1e6, size);
      for (let footprint = 0.01; footprint < 50; footprint *= 1.2) {
        const off =
          openWaterLost(footprint, size) - openWaterLostExact(footprint, size);
        expect(Math.abs(off) / all).toBeLessThan(0.125);
      }
      expect(openWaterLost(0, size)).toBe(0);
    }
  });

  // WHY: two waves of about the same length at a right angle are a woven cloth,
  // seen from above.
  it('never cross at a right angle with the next in length', () => {
    const all = [...OPEN_WATER.long, ...OPEN_WATER.short];
    all.slice(1).forEach((w, i) => {
      const between = Math.abs(w.directionDeg - all[i]!.directionDeg) % 180;
      expect(Math.abs(between - 90)).toBeGreaterThan(5);
      expect(Math.min(between, 180 - between)).toBeGreaterThan(20);
    });
  });

  it('move', () => {
    const before = openWaterSlope(10, 20, 0);
    const after = openWaterSlope(10, 20, 0.5);
    expect(
      Math.hypot(before[0] - after[0], before[1] - after[1])
    ).toBeGreaterThan(1e-3);
  });
});

describe('the wind', () => {
  // WHY: from far away its patches are all that is left to see; without calm and
  // rough places the river is one flat colour.
  it('has calm and rough places, inside its bounds, and drifts', () => {
    const { calm, rough } = OPEN_WATER.wind;
    const seen: number[] = [];
    for (let x = -3000; x < 3000; x += 97) {
      for (let z = -3000; z < 3000; z += 101) {
        seen.push(openWaterWind(x, z, 0));
      }
    }
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(calm);
    expect(Math.max(...seen)).toBeLessThanOrEqual(rough);
    expect(Math.min(...seen)).toBeLessThan(calm + 0.1);
    expect(Math.max(...seen)).toBeGreaterThan(rough - 0.1);
    expect(openWaterWind(40, 90, 60)).not.toBeCloseTo(
      openWaterWind(40, 90, 0),
      3
    );
  });
});

/** Every number of a text, for a shader's constants. */
const numbersIn = (text: string): number[] =>
  (text.match(/-?\d+\.\d+(?:e-?\d+)?/g) ?? []).map(Number);

describe('the shader', () => {
  // WHY: all tests above look at the TypeScript twin. A wave left out of the
  // shader, or one constant of another wave, would pass them all.
  it('has the constants of every wave, and the wind', () => {
    const numbers = numbersIn(openWaterGlsl());
    const has = (value: number) =>
      numbers.some((n) => Math.abs(n - value) < 1e-6 * (1 + Math.abs(value)));
    for (const w of [...OPEN_WATER.long, ...OPEN_WATER.short]) {
      const k = (2 * Math.PI) / w.wavelengthM;
      const angle = (w.directionDeg * Math.PI) / 180;
      expect(has(k * Math.cos(angle))).toBe(true);
      expect(has(k * Math.sin(angle))).toBe(true);
      expect(has(Math.sqrt(9.81 * k))).toBe(true);
      for (const value of [w.steepness, w.phase, ...w.bend]) {
        expect(has(value)).toBe(true);
      }
    }
    const wind = numbersIn(openWaterWindGlsl());
    expect(wind).toContain(OPEN_WATER.wind.calm);
    expect(wind).toContain(OPEN_WATER.wind.rough);
    expect(wind).toContain(OPEN_WATER.wind.cellM);
  });
});
