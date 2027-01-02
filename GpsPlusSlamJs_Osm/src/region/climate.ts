/**
 * The climate of any place on Earth, coarse: what grows there, and whether the
 * ground is green or bare.
 *
 * @see climate.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import {
  CLIMATE_ABOVE_LENGTHS,
  CLIMATE_CELLS_PER_DEGREE,
  CLIMATE_CLASS_LENGTHS,
  CLIMATE_LETTERS,
  CLIMATE_RUNS,
} from "./climate-grid.js";
import { pickShare, rollOfPlace, sharesOf, type Share } from "./shares.js";

/** The climates, in the order of the grid's numbers. */
export const CLIMATES = [
  "tropical-wet",
  "tropical-dry",
  "desert",
  "steppe",
  "mediterranean",
  "temperate",
  "continental",
  "boreal",
  "polar",
] as const;

/** @see CLIMATES */
export type Climate = (typeof CLIMATES)[number];

/** A place, and its height above the sea where that is known. */
export interface ClimatePlace extends LatLng {
  readonly elevationM?: number;
}

const ROWS = 180 * CLIMATE_CELLS_PER_DEGREE;
const COLS = 360 * CLIMATE_CELLS_PER_DEGREE;

let unpacked: Uint8Array | undefined;

/** The climate's number in every cell, unpacked at the first question. */
function grid(): Uint8Array {
  if (unpacked !== undefined) return unpacked;
  const cells = new Uint8Array(ROWS * COLS);
  let at = 0;
  for (const letter of CLIMATE_RUNS) {
    const place = CLIMATE_LETTERS.indexOf(letter);
    const above = CLIMATE_ABOVE_LENGTHS[place];
    if (above !== undefined) {
      cells.copyWithin(at, at - COLS, at - COLS + above);
      at += above;
      continue;
    }
    const ofClass = place - CLIMATE_ABOVE_LENGTHS.length;
    const climate = Math.floor(ofClass / CLIMATE_CLASS_LENGTHS.length);
    const length = CLIMATE_CLASS_LENGTHS[
      ofClass % CLIMATE_CLASS_LENGTHS.length
    ] as number;
    cells.fill(climate, at, at + length);
    at += length;
  }
  unpacked = cells;
  return cells;
}

/** Nearer to the equator than this the tree line stays at its highest. */
const TREE_LINE_FLAT_TO_DEG = 30;
const TREE_LINE_TOP_M = 4000;
/** How far it sinks per degree beyond: to the sea at 70 degrees. */
const TREE_LINE_FALL_M = 100;
/** Half the height over which the last trees thin out. */
const TREE_LINE_BLUR_M = 200;

/** Above this height no tree stands, give or take a few hundred metres. */
export function treeLineM(lat: number): number {
  const beyond = Math.max(0, Math.abs(lat) - TREE_LINE_FLAT_TO_DEG);
  return Math.max(0, TREE_LINE_TOP_M - beyond * TREE_LINE_FALL_M);
}

/** How much of the ground at this height lies above the tree line, 0 to 1. */
function bareByHeight({ lat, elevationM }: ClimatePlace): number {
  if (elevationM === undefined) return 0;
  const over = elevationM - treeLineM(lat);
  return Math.min(1, Math.max(0, 0.5 + over / (2 * TREE_LINE_BLUR_M)));
}

/**
 * The climates of a place with the share of each: one in most places, two or
 * more within about 50 km of a border, changing smoothly with the place.
 *
 * @throws RangeError for a latitude or longitude that is no finite number
 */
export function climateSharesAt(
  place: ClimatePlace,
): readonly Share<Climate>[] {
  const { lat, lng } = place;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new RangeError(`No place on Earth: ${lat}, ${lng}`);
  }
  const y = (90 - lat) * CLIMATE_CELLS_PER_DEGREE - 0.5;
  const x = (lng + 180) * CLIMATE_CELLS_PER_DEGREE - 0.5;
  const row = Math.floor(y);
  const col = Math.floor(x);
  const parts = new Float64Array(CLIMATES.length);
  const cells = grid();
  for (const [r, partY] of [
    [row, row + 1 - y],
    [row + 1, y - row],
  ] as const) {
    const inRow = Math.min(ROWS - 1, Math.max(0, r)) * COLS;
    for (const [c, partX] of [
      [col, col + 1 - x],
      [col + 1, x - col],
    ] as const) {
      const climate = cells[inRow + (((c % COLS) + COLS) % COLS)] as number;
      parts[climate] = (parts[climate] as number) + partY * partX;
    }
  }
  const bare = bareByHeight(place);
  return sharesOf(
    CLIMATES.map((climate, i) => [
      climate,
      (parts[i] as number) * (1 - bare) + (climate === "polar" ? bare : 0),
    ]),
  );
}

/**
 * The climate of a place. Near a border neighbours differ, each climate as
 * often as its share, so no line runs through a town; the same place has the
 * same answer at every visit. For one answer about a whole area, take its
 * shares or its dryness instead.
 */
export function climateAt(place: ClimatePlace): Climate {
  return pickShare(climateSharesAt(place), rollOfPlace(place, "climate"));
}

/** How dry open ground lies through the year, from green to bare. */
const DRYNESS: Readonly<Record<Climate, number>> = {
  "tropical-wet": 0,
  "tropical-dry": 0.25,
  desert: 1,
  steppe: 0.6,
  mediterranean: 0.35,
  temperate: 0,
  continental: 0,
  boreal: 0,
  polar: 0,
};

/**
 * How dry a place is: 0 where unwatered ground is green, 1 in a desert, and
 * smooth between them, so a colour may follow it.
 */
export function drynessAt(place: ClimatePlace): number {
  return climateSharesAt(place).reduce(
    (sum, { kind, share }) => sum + DRYNESS[kind] * share,
    0,
  );
}
