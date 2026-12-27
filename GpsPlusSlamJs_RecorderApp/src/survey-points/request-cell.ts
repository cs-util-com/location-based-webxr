/**
 * Which box is asked for: the UTM grid cell of 200 m that holds the user,
 * plus 50 m on each side. The box depends on the cell alone, so the server
 * learns the position to about 300 m and no better.
 *
 * @see request-cell.ts.md
 */
import type { UtmBox } from './survey-point-source';
import type { UtmPosition } from './utm';

const CELL_M = 200;
/** A user at the edge of the cell still sees this far ahead. */
const MARGIN_M = 50;
/** A fix that jitters at the border must not cause another request. */
const WALK_OUT_M = 25;

const cornerOf = (meters: number): number =>
  Math.floor(meters / CELL_M) * CELL_M;

/** The key of the cell that holds a position: source, east and north of its
 *  south-west corner. */
export function cellAt(sourceId: string, position: UtmPosition): string {
  return `${sourceId}/${cornerOf(position.east)}/${cornerOf(position.north)}`;
}

function cornerFrom(cell: string): UtmPosition {
  const [, east, north] = cell.split('/');
  return { east: Number(east), north: Number(north) };
}

export function requestBox(cell: string): UtmBox {
  const { east, north } = cornerFrom(cell);
  return {
    minE: east - MARGIN_M,
    minN: north - MARGIN_M,
    maxE: east + CELL_M + MARGIN_M,
    maxN: north + CELL_M + MARGIN_M,
  };
}

/** Whether a position is so far outside the cell that a new one is due. */
export function hasWalkedOut(cell: string, position: UtmPosition): boolean {
  const { east, north } = cornerFrom(cell);
  const outside = (value: number, corner: number): number =>
    Math.max(corner - value, value - (corner + CELL_M), 0);
  return (
    Math.hypot(outside(position.east, east), outside(position.north, north)) >
    WALK_OUT_M
  );
}
