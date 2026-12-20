/**
 * The land around the city's ground: its heights, read whole or not at all,
 * what of it is sea, and the mesh of both.
 *
 * @see far-land.ts.md
 */

import {
  type ElevationProvider,
  type EnuFrame,
  type HeightfieldData,
  type OuterRing,
} from "osm-h3";

import { OUTER_RING } from "./outer-heights.js";
import {
  buildFarLandMesh,
  ringLattice,
  type FarLandMesh,
} from "./far-land-mesh.js";

/**
 * How far the land goes on around the city, and how fine. The ground's end
 * (`OUTER_RING`) lies on its lattice, so the two share their edge.
 */
export const FAR_LAND: OuterRing = { extentM: 19968, spacingM: 192 };

/** The heights drawn as sea. The tiles give open sea as exactly 0 m, and
 *  harbours and tidal rivers in places as -1 or -2 m. */
const SEA_FROM_M = -2.5;
const SEA_TO_M = 0.25;
/** With more land than this below the sea's heights, the country lies lower
 *  than its sea, and only a height of 0 is sea. */
const LOW_COUNTRY_SHARE = 0.02;
/** A post is sea when so many of its eight neighbours could be too. */
const SEA_NEIGHBOURS = 5;

/**
 * Reads and builds the ring around `ground`, or `undefined` when the ground
 * itself is missing or ends short of the ring, or a single height is
 * missing: the page then keeps the view without it. Rejects only with the
 * provider's abort.
 */
export async function readFarLand(
  provider: ElevationProvider,
  frame: EnuFrame,
  ground: HeightfieldData | undefined,
  signal?: AbortSignal,
  ring: OuterRing = FAR_LAND,
): Promise<FarLandMesh | undefined> {
  if (ground?.hasData !== true || ground.extentM !== OUTER_RING.extentM) {
    return undefined;
  }
  const { side, first, end } = ringLattice(ground, ring);
  const within = (i: number): boolean => i >= first && i <= end;
  const asked: number[] = [];
  for (let at = 0; at < side * side; at += 1) {
    if (!(within(at % side) && within(Math.floor(at / side)))) asked.push(at);
  }
  const at = (i: number, centre: number): number =>
    centre + i * ring.spacingM - ring.extentM;
  const read = await provider.elevationAt(
    asked.map((i) =>
      frame.toLatLng({
        x: at(i % side, ground.centreEnu.x),
        y: at(Math.floor(i / side), ground.centreEnu.y),
      }),
    ),
    signal,
  );
  const heights = new Float32Array(side * side).fill(NaN);
  for (const [i, post] of asked.entries()) {
    const height = read[i];
    if (height === undefined || !Number.isFinite(height)) return undefined;
    heights[post] = height;
  }
  const seaAt = seaRule(asked.map((post) => heights[post]!));
  const sea = seaPosts(heights, side, seaAt);
  return buildFarLandMesh(ground, ring, heights, sea, seaAt);
}

/** Which heights are sea here. */
function seaRule(heights: readonly number[]): (height: number) => boolean {
  const low = heights.filter((height) => height < SEA_FROM_M).length;
  return low > heights.length * LOW_COUNTRY_SHARE
    ? (height) => height === 0
    : (height) => height >= SEA_FROM_M && height <= SEA_TO_M;
}

/**
 * The lattice posts that are sea: at a sea's height, with a sea around them.
 * A lone post at that height is a marsh or a dock, and would be a speck. A
 * neighbour without a height (beyond the ring's edges) counts as alike.
 */
function seaPosts(
  heights: Float32Array,
  side: number,
  seaAt: (height: number) => boolean,
): boolean[] {
  const could = (col: number, row: number): boolean => {
    const inside = col >= 0 && col < side && row >= 0 && row < side;
    const height = inside ? heights[row * side + col]! : NaN;
    return Number.isNaN(height) || seaAt(height);
  };
  return Array.from(heights, (height, i) => {
    if (!seaAt(height)) return false;
    const col = i % side;
    const row = Math.floor(i / side);
    let around = -1;
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (could(col + dc, row + dr)) around += 1;
      }
    }
    return around >= SEA_NEIGHBOURS;
  });
}
