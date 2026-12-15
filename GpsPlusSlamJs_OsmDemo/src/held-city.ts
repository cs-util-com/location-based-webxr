/**
 * What the page holds of the city: one part per map cell, the region slabs,
 * the below-surface outlines and the ground paint, and how a worker reply
 * changes them. Pure data in, pure data out; `city-parts.ts` draws it.
 *
 * @see held-city.ts.md
 */

import { enuFrameAt, type GroundTint } from "osm-h3";

import type {
  CityPart,
  CityPlacement,
  CityUpdate,
  DrawnCityKeys,
  RegionSlabs,
} from "./worker/protocol.js";

/** The city as the page holds it. Immutable: a reply makes a new one. */
export interface HeldCity {
  /**
   * The parts on screen: first the cells of the last reply in their order,
   * then the parts of cells it no longer names.
   */
  readonly parts: readonly CityPart[];
  /** The cells of the last reply, in the order the worker builds them. */
  readonly cells: readonly string[];
  /** How many of them still wait for a build, as of the last reply. */
  readonly owed: number;
  readonly slabs?: RegionSlabs;
  readonly underground: readonly Float32Array[];
  /** The ground paint and its key; `tint` is absent where nothing is painted. */
  readonly ground?: { readonly key: string; readonly tint?: GroundTint };
}

/** Nothing held: the state at boot and after a jump to another place. */
export const EMPTY_CITY: HeldCity = {
  parts: [],
  cells: [],
  owed: 0,
  underground: [],
};

/** Metres added to a part's coordinates to stand in the current frame. */
export interface PartShift {
  readonly x: number;
  readonly y: number;
  readonly up: number;
}

/** A part as it is drawn now. */
export interface PlacedPart {
  readonly part: CityPart;
  readonly shift: PartShift;
  /** False for a cell that left: still drawn, no longer counted. */
  readonly held: boolean;
}

/** Everything the city's root shows, placed in the current frame. */
export interface PlacedCity {
  readonly parts: readonly PlacedPart[];
  readonly slabs?: { readonly of: RegionSlabs; readonly shift: PartShift };
}

/**
 * The city after a worker reply about its parts.
 *
 * OLD PARTS STAY UNTIL THEY ARE REPLACED. A part goes when the same cell's
 * new part arrives, or, when its cell left the city, once nothing is owed any
 * more: the hole it would leave is filled by then.
 */
export function applyCityUpdate(held: HeldCity, update: CityUpdate): HeldCity {
  const byCell = new Map(held.parts.map((part) => [part.cell, part]));
  if (update.part !== undefined) byCell.set(update.part.cell, update.part);
  const ordered = update.cells.flatMap((cell) => byCell.get(cell) ?? []);
  const named = new Set(update.cells);
  // A FAILED BUILD REMOVES NOTHING by itself: its cell is not named any more,
  // but what was drawn of it last is better than a hole. It goes with the
  // next reply that owes nothing.
  const left = [...byCell.values()].filter(
    (part) =>
      !named.has(part.cell) &&
      (update.owed > 0 || part.cell === update.failed?.cell),
  );
  return {
    ...held,
    parts: [...ordered, ...left],
    cells: update.cells,
    owed: update.owed,
    ...(update.ground === undefined ? {} : { ground: update.ground }),
  };
}

/** The keys a request carries, so the worker knows what the page draws. */
export function drawnKeys(held: HeldCity): DrawnCityKeys {
  return {
    parts: Object.fromEntries(
      held.parts.map((part) => [part.cell, part.buildKey]),
    ),
    ...(held.ground === undefined ? {} : { ground: held.ground.key }),
  };
}

/**
 * How far something built at `built` must move to stand right at `now`.
 *
 * Sideways: the old frame's origin in the new frame, read at the NEW origin,
 * where a moved anchor puts the user, so the ground around the user is
 * exactly in place whatever the two frames' longitude scales are.
 *
 * Up: heights are measured from the reference height of the grid they were
 * sampled on, so the difference of the two is the step. Without terrain data
 * on either side there is nothing to compare, and nothing moves.
 */
export function partShift(built: CityPlacement, now: CityPlacement): PartShift {
  const origin = enuFrameAt(built.frameOrigin).toEnu(now.frameOrigin);
  const up =
    built.referenceHeightM === undefined || now.referenceHeightM === undefined
      ? 0
      : built.referenceHeightM - now.referenceHeightM;
  // `0 - x`, never `-x`: an unmoved part's shift is 0, not -0.
  return { x: 0 - origin.x, y: 0 - origin.y, up };
}

/** The held city, placed for the frame and reference height of now. */
export function placedCity(held: HeldCity, now: CityPlacement): PlacedCity {
  const named = new Set(held.cells);
  return {
    parts: held.parts.map((part) => ({
      part,
      shift: partShift(part, now),
      held: named.has(part.cell),
    })),
    ...(held.slabs === undefined
      ? {}
      : { slabs: { of: held.slabs, shift: partShift(held.slabs, now) } }),
  };
}

/** Buildings drawn simpler than planned, over the counted cells. */
export function fallbackBuildingsOf(held: HeldCity): number {
  const named = new Set(held.cells);
  return held.parts
    .filter((part) => named.has(part.cell))
    .reduce((sum, part) => sum + part.fallbackBuildings, 0);
}
