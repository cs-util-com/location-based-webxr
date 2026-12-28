/**
 * The outer walls that stand on the ground, as lines with an outside, and the
 * nearest one to a place: where a plaque or a shop's sign hangs.
 *
 * @see house-walls.ts.md
 */

import { signedArea2, type BuildingVolume, type EnuPoint } from "osm-h3";

/** One straight wall of a house. */
export interface Wall {
  readonly a: EnuPoint;
  readonly b: EnuPoint;
  readonly lengthM: number;
  /** The unit vector out of the house. */
  readonly out: EnuPoint;
  /** The house, by the key of its feature. */
  readonly house: string;
  /** How high the wall is, metres. */
  readonly heightM: number;
}

/** A place on a wall. */
export interface WallPlace {
  readonly wall: Wall;
  readonly at: EnuPoint;
  /** Metres from the wall's start. */
  readonly alongM: number;
  readonly distanceM: number;
}

export interface HouseWalls {
  /** The walls of one house. */
  of(house: string): readonly Wall[];
  /** The nearest place on any wall within `reachM`. */
  nearest(p: EnuPoint, reachM: number): WallPlace | undefined;
}

/** Shorter walls are corners and bays, metres. */
const SHORTEST_M = 1;
const SQUARE_M = 16;

/** The yaw of something that looks along `out`. */
export function yawOf(out: EnuPoint): number {
  return -Math.atan2(out.x, out.y);
}

/** The place on `wall` nearest to `p`, `marginM` away from its corners. */
export function placeOn(wall: Wall, p: EnuPoint, marginM = 0): WallPlace {
  const ux = (wall.b.x - wall.a.x) / wall.lengthM;
  const uy = (wall.b.y - wall.a.y) / wall.lengthM;
  const free = Math.min(marginM, wall.lengthM / 2);
  const alongM = Math.max(
    free,
    Math.min(
      wall.lengthM - free,
      (p.x - wall.a.x) * ux + (p.y - wall.a.y) * uy,
    ),
  );
  const at = { x: wall.a.x + ux * alongM, y: wall.a.y + uy * alongM };
  return { wall, at, alongM, distanceM: Math.hypot(at.x - p.x, at.y - p.y) };
}

/** The walls of the volumes that stand on the ground. */
export function houseWalls(volumes: readonly BuildingVolume[]): HouseWalls {
  const byHouse = new Map<string, Wall[]>();
  const grid = new Map<string, Wall[]>();
  const square = (metres: number) => Math.floor(metres / SQUARE_M);
  for (const volume of volumes) {
    if (volume.heights.minHeightM > 0.5) continue;
    for (const ring of volume.outerRings) {
      // The outside is on the right of a ring that runs counter-clockwise.
      const side = signedArea2(ring) > 0 ? 1 : -1;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const lengthM = Math.hypot(b.x - a.x, b.y - a.y);
        if (lengthM < SHORTEST_M) continue;
        const wall: Wall = {
          a,
          b,
          lengthM,
          out: {
            x: (side * (b.y - a.y)) / lengthM,
            y: (-side * (b.x - a.x)) / lengthM,
          },
          house: volume.feature,
          heightM: volume.heights.eaveHeightM,
        };
        push(byHouse, volume.feature, wall);
        for (
          let x = square(Math.min(a.x, b.x));
          x <= square(Math.max(a.x, b.x));
          x++
        ) {
          for (
            let y = square(Math.min(a.y, b.y));
            y <= square(Math.max(a.y, b.y));
            y++
          ) {
            push(grid, `${x},${y}`, wall);
          }
        }
      }
    }
  }
  return {
    of: (house) => byHouse.get(house) ?? [],
    nearest: (p, reachM) => {
      let best: WallPlace | undefined;
      const r = Math.ceil(reachM / SQUARE_M);
      for (let x = square(p.x) - r; x <= square(p.x) + r; x++) {
        for (let y = square(p.y) - r; y <= square(p.y) + r; y++) {
          for (const wall of grid.get(`${x},${y}`) ?? []) {
            const place = placeOn(wall, p);
            if (place.distanceM > (best?.distanceM ?? reachM)) continue;
            best = place;
          }
        }
      }
      return best;
    },
  };
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}
