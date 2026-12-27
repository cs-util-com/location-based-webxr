// The room in five sizes of cubes, laid out so that the thin pole of the lamp
// is in the middle of a cube.

import type { Grid } from "./physics";
import { LAMP } from "./room";
import { solidRoom } from "./solid-room";

/** metres, from coarse to fine; one per position of the slider */
export const SIZES: readonly number[] = [0.4, 0.25, 0.16, 0.11, 0.07];

/** Grid offset that puts the middle of a cube on `v`; 0 to `cell`. */
export const centred = (v: number, cell: number): number =>
  (((v - cell / 2) % cell) + cell) % cell;

export interface LampRoom {
  readonly grid: Grid;
  readonly total: number;
  /** whether anything stops a ball at the pole */
  readonly hasPole: boolean;
}

export function lampRoom(level: number): LampRoom {
  const cell = SIZES[level] ?? 0.16;
  const { grid, total } = solidRoom(
    cell,
    0.17,
    centred(LAMP.x, cell),
    centred(LAMP.z, cell),
  );
  const pole = grid.indexAt([LAMP.x, 0.8, LAMP.z]);
  return { grid, total, hasPole: grid.solid[pole] === 1 };
}
