/**
 * Which map cells the city is drawn from, and in which order they are built.
 *
 * THE ORDER DECIDES WHO DRAWS WHAT. Neighbouring cells' data overlap, and an
 * item in two of them is drawn by the earlier one. So a cell keeps its place
 * once it has one: a cell that arrives later goes to the end and changes
 * nothing that is already built.
 *
 * @see cell-order.ts.md
 */

import { cellToLatLng, latLngToCell } from "h3-js";
import {
  fetchWorkingSet,
  SCORE_CHUNK_RES,
  toFetchTile,
  type LatLng,
} from "osm-h3";

import { tileBounds, touches } from "../fetch-extent.js";
import { lngDelta } from "../lng-delta.js";
import type { BuildArea } from "./build-window.js";

/**
 * Visited cells drawn beside the seven around the user. Without a limit a
 * walk would draw, and rebuild on every move, each cell it ever passed.
 */
export const KEPT_VISITED_CELLS = 6;

/** `cells` by the distance of their centre from `position`, ties by id. */
export function nearestFirst(
  cells: Iterable<string>,
  position: LatLng,
): string[] {
  const cos = Math.cos((position.lat * Math.PI) / 180);
  const distanceSq = (cell: string): number => {
    const [lat, lng] = cellToLatLng(cell);
    const dx = lngDelta(lng, position.lng) * cos;
    const dy = lat - position.lat;
    return dx * dx + dy * dy;
  };
  return [...cells]
    .map((cell) => ({ cell, d: distanceSq(cell) }))
    .sort((a, b) => a.d - b.d || (a.cell < b.cell ? -1 : 1))
    .map(({ cell }) => cell);
}

/** The fetch cell `position` lies in. */
export function cellUnder(position: LatLng): string {
  return toFetchTile(latLngToCell(position.lat, position.lng, SCORE_CHUNK_RES));
}

/** The seven fetch cells around `position`: the user's and its neighbours. */
export function ringFlower(position: LatLng): string[] {
  return fetchWorkingSet(cellUnder(position));
}

/** The cells the city consists of at a position. */
export interface CityCells {
  /** The visited cells kept beside the seven. */
  readonly visited: readonly string[];
  /** Those of the seven that are held, and `visited`. */
  readonly all: ReadonlySet<string>;
}

/**
 * The cells to draw at `position`, out of those whose data is `held`. Where
 * `area` holds the seven whole, a visited cell outside it is left out: there is
 * no ground under it.
 */
export function cityCells(
  held: Iterable<string>,
  position: LatLng,
  area?: BuildArea,
): CityCells {
  const seven = new Set(ringFlower(position));
  const all = new Set<string>();
  const others: string[] = [];
  for (const cell of held) {
    if (seven.has(cell)) all.add(cell);
    else if (onGround(cell, area)) others.push(cell);
  }
  // BY THE USER'S CELL, like all that the city is built from: by the user's own
  // place a walk inside the cell could change the choice, and with it the keys.
  const [lat, lng] = cellToLatLng(cellUnder(position));
  const visited = nearestFirst(others, { lat, lng }).slice(
    0,
    KEPT_VISITED_CELLS,
  );
  for (const cell of visited) all.add(cell);
  return { visited, all };
}

const onGround = (cell: string, area: BuildArea | undefined): boolean =>
  area?.holdsRing !== true || touches(tileBounds(cell), area.clip);

/**
 * The order to build `cells` in: the previous order without the cells that
 * left, then the new ones: the cell under the user first, then the nearest.
 */
export function planOrder(
  previous: readonly string[],
  cells: ReadonlySet<string>,
  position: LatLng,
): string[] {
  const kept = previous.filter((cell) => cells.has(cell));
  const known = new Set(kept);
  return [
    ...kept,
    ...userFirst(
      [...cells].filter((cell) => !known.has(cell)),
      position,
    ),
  ];
}

/** `cells` in the order the user needs them: their own, then the nearest. */
export function userFirst(
  cells: readonly string[],
  position: LatLng,
): string[] {
  // NOT SIMPLY THE NEAREST CENTRE: at a cell's corner another cell's centre
  // can be nearer than that of the cell the user stands in.
  const own = cellUnder(position);
  const others = nearestFirst(
    cells.filter((cell) => cell !== own),
    position,
  );
  return cells.includes(own) ? [own, ...others] : others;
}
