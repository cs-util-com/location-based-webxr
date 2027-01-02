/**
 * The numbers behind everything guessed about what moves: drawn from a seed
 * and a salt, the same on every device and at every visit.
 *
 * @see life-random.ts.md
 */

import type { EnuFrame, EnuPoint } from "./enu.js";
import { mixedBits } from "./stable-jitter.js";

/** Seeds stay below this, so they are exact in a `Float32Array`. */
export const LIFE_SEEDS = 1_000_003;

/** The seed of a mapped feature. */
export const seedOfId = (id: number): number => Math.abs(id) % LIFE_SEEDS;

/** A number in 0..1 from a seed; another `salt` gives an unrelated one. */
export const lifeRandom = (seed: number, salt = 0): number =>
  mixedBits(
    (Math.imul(seed | 0, 0x9e3779b1) ^
      Math.imul((salt | 0) + 1, 0x85ebca77)) >>>
      0,
  );

/** A place of a grid that lies on the Earth, not on the scene. */
export interface GridPlace {
  readonly at: EnuPoint;
  readonly seed: number;
}

const DEGREE_M = 111_320;

/**
 * The places of a grid of about `stepM` metres inside a box, each moved a
 * little. COUNTED FROM THE EARTH'S OWN ZERO, never from the scene's origin:
 * the same place has the same seed wherever the map was opened.
 */
export function gridPlaces(
  box: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  },
  frame: EnuFrame,
  stepM: number,
): GridPlace[] {
  const low = frame.toLatLng({ x: box.minX, y: box.minY });
  const high = frame.toLatLng({ x: box.maxX, y: box.maxY });
  const rowDeg = stepM / DEGREE_M;
  const places: GridPlace[] = [];
  const firstRow = Math.floor(low.lat / rowDeg);
  for (let row = firstRow; row * rowDeg <= high.lat; row += 1) {
    // At a pole a step would be the whole way round.
    const squeeze = Math.max(0.01, Math.cos((row * rowDeg * Math.PI) / 180));
    const colDeg = rowDeg / squeeze;
    const firstCol = Math.floor(low.lng / colDeg);
    for (let col = firstCol; col * colDeg <= high.lng; col += 1) {
      const seed = Math.floor(
        lifeRandom(Math.imul(row, 73_856_093) ^ Math.imul(col, 19_349_663)) *
          LIFE_SEEDS,
      );
      const at = frame.toEnu({
        lat: (row + lifeRandom(seed, 1)) * rowDeg,
        lng: (col + lifeRandom(seed, 2)) * colDeg,
      });
      if (at.x < box.minX || at.x > box.maxX) continue;
      if (at.y < box.minY || at.y > box.maxY) continue;
      places.push({ at, seed });
    }
  }
  return places;
}
