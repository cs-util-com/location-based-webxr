/**
 * What the page holds of the city: one part per map cell, one with the squares
 * over the cells' edges, the scored areas,
 * the below-surface outlines and the ground paint, and how a worker reply
 * changes them. Pure data in, pure data out; `city-parts.ts` draws it.
 *
 * @see held-city.ts.md
 */

import { enuFrameAt, type LatLng } from "osm-h3";

import type {
  CityPart,
  CityPlacement,
  CityUpdate,
  DrawnCityKeys,
  NearThings,
  OpenWater,
  PaintedGround,
  RegionSlabs,
} from "./worker/protocol.js";

/** The city as the page holds it. Immutable: a reply makes a new one. */
export interface HeldCity {
  /**
   * The parts on screen: first the cells of the last reply in their order,
   * then the parts of cells it no longer names: cells that left, and cells
   * whose build failed.
   */
  readonly parts: readonly CityPart[];
  /** The cells of the last reply, in the order the worker builds them. */
  readonly cells: readonly string[];
  /** How many of them still wait for a build, as of the last reply. */
  readonly owed: number;
  readonly slabs?: RegionSlabs;
  readonly underground: readonly Float32Array[];
  readonly ground?: PaintedGround;
  /** The squares over the cells' edges: one more part, of no cell. */
  readonly squares?: CityPart;
  /** The exact water and the fountains' jets. */
  readonly openWater?: OpenWater;
  /** What is seen near the camera only. */
  readonly near?: NearThings;
  readonly trouble: CityTrouble;
}

/** What of the city is missing though it was asked for. */
interface CityTrouble {
  /** Cells whose last build failed. */
  readonly cells: readonly string[];
  /** The ground could not be painted. */
  readonly paint: boolean;
  /** The squares over the cells' edges could not be built. */
  readonly squares: boolean;
  /** The exact water could not be built. */
  readonly water: boolean;
  /** The details near the camera could not be built. */
  readonly near: boolean;
  /** The last question for a cell got no answer. */
  readonly unanswered: boolean;
}

const NO_TROUBLE: CityTrouble = {
  cells: [],
  paint: false,
  squares: false,
  water: false,
  near: false,
  unanswered: false,
};

/** Nothing held: the state at boot and after a jump to another place. */
export const EMPTY_CITY: HeldCity = {
  parts: [],
  cells: [],
  owed: 0,
  underground: [],
  trouble: NO_TROUBLE,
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
  /** False for a cell that left or failed: still drawn, no longer counted. */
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
 * more: the hole it would leave is filled by then. The part of a cell whose
 * build failed stays for as long as the replies list that cell.
 */
export function applyCityUpdate(held: HeldCity, update: CityUpdate): HeldCity {
  const byCell = new Map(held.parts.map((part) => [part.cell, part]));
  const built = update.part && withHouses(update.part, byCell);
  if (built !== undefined) byCell.set(built.cell, built);
  const ordered = update.cells.flatMap((cell) => byCell.get(cell) ?? []);
  const named = new Set(update.cells);
  // A failed cell can still be in view when nothing is owed. Its last
  // drawing fills the gap until a refresh can rebuild it.
  const left = [...byCell.values()].filter(
    (part) =>
      !named.has(part.cell) &&
      (update.owed > 0 ||
        part.cell === update.failed?.cell ||
        update.failedCells?.includes(part.cell)),
  );
  return {
    ...held,
    parts: [...ordered, ...left],
    cells: update.cells,
    owed: update.owed,
    ...(update.ground === undefined ? {} : { ground: update.ground }),
    ...(update.squares === undefined ? {} : { squares: update.squares }),
    ...(update.openWater === undefined ? {} : { openWater: update.openWater }),
    ...(update.near === undefined ? {} : { near: update.near }),
    trouble: troubleAfter(held.trouble, update),
  };
}

/**
 * The part with the houses that came before it; undefined when they are not
 * here: the cell then stays as it is, and its key asks for a whole build.
 */
function withHouses(
  part: CityPart,
  byCell: ReadonlyMap<string, CityPart>,
): CityPart | undefined {
  if (part.housesAhead === undefined) return part;
  const before = byCell.get(part.cell);
  return before?.buildKey === part.housesAhead
    ? { ...part, buildings: before.buildings }
    : undefined;
}

function troubleAfter(before: CityTrouble, update: CityUpdate): CityTrouble {
  const cells = new Set(before.cells);
  if (update.part !== undefined) cells.delete(update.part.cell);
  if (update.failed !== undefined) cells.add(update.failed.cell);
  // Listed in every reply, so the note survives a lost failure reply.
  for (const cell of update.failedCells ?? []) cells.add(cell);
  return {
    cells: [...cells],
    paint:
      update.paintFailed !== undefined ||
      (before.paint && update.ground === undefined),
    squares:
      update.squaresFailed !== undefined ||
      (before.squares && update.squares === undefined),
    water:
      update.waterFailed !== undefined ||
      (before.water && update.openWater === undefined),
    near:
      update.nearFailed !== undefined ||
      (before.near && update.near === undefined),
    unanswered: false,
  };
}

/** The city when a refresh answers: it tried everything that failed again. */
export function withoutTrouble(held: HeldCity): HeldCity {
  return { ...held, trouble: NO_TROUBLE };
}

/** The city when a question for its next cell got no answer. */
export function withoutAnswer(held: HeldCity): HeldCity {
  return { ...held, trouble: { ...held.trouble, unanswered: true } };
}

/** What is missing, for the status line; empty when nothing is. */
export function cityTroubleNote({ trouble }: HeldCity): string {
  return [
    trouble.cells.length === 0
      ? ""
      : `⚠ map cells not built: ${trouble.cells.join(", ")}`,
    trouble.paint ? "⚠ ground paint missing" : "",
    trouble.squares ? "⚠ some squares may be missing" : "",
    trouble.water ? "⚠ the water is only painted" : "",
    trouble.near ? "⚠ details near the camera are missing" : "",
    trouble.unanswered ? "⚠ the city may be incomplete" : "",
  ]
    .filter((note) => note !== "")
    .join(" · ");
}

/**
 * A part that speaks for the whole city: one of the counted cells, all built
 * with the same choices. None while a cell is owed, because such a cell still
 * shows an older build, and none where no cell is built.
 */
export function wholeCityPart(held: HeldCity): CityPart | undefined {
  if (held.owed > 0) return undefined;
  return held.parts.find((part) => held.cells.includes(part.cell));
}

/** Whether both draw the same parts, count the same cells and paint alike. */
export function sameDrawing(a: HeldCity, b: HeldCity): boolean {
  const equal = <T>(one: readonly T[], other: readonly T[]): boolean =>
    one.length === other.length && one.every((item, i) => item === other[i]);
  return (
    equal(a.parts, b.parts) &&
    equal(a.cells, b.cells) &&
    a.ground === b.ground &&
    a.squares === b.squares &&
    a.openWater === b.openWater &&
    a.near === b.near
  );
}

/** The keys a request carries, so the worker knows what the page draws. */
export function drawnKeys(held: HeldCity): DrawnCityKeys {
  return {
    parts: Object.fromEntries(
      held.parts.map((part) => [part.cell, part.buildKey]),
    ),
    ...(held.ground === undefined ? {} : { ground: held.ground.key }),
    ...(held.squares === undefined ? {} : { squares: held.squares.buildKey }),
    ...(held.openWater === undefined ? {} : { openWater: held.openWater.key }),
    ...(held.near === undefined ? {} : { near: held.near.key }),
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

/**
 * The city with its ground paint moved into the frame at `frameOrigin`.
 *
 * The paint carries its place inside itself, so unlike a part it has to be
 * rewritten, and the same object comes back when nothing moved: a new one is
 * a new texture on the GPU.
 */
export function inFrame(held: HeldCity, frameOrigin: LatLng): HeldCity {
  const { ground } = held;
  if (ground?.tint === undefined) return held;
  const { x, y } = partShift(ground, { frameOrigin });
  if (x === 0 && y === 0) return held;
  const { originX, originY } = ground.tint;
  const tint = { ...ground.tint, originX: originX + x, originY: originY + y };
  return { ...held, ground: { ...ground, frameOrigin, tint } };
}

/** The held city, placed for the frame and reference height of now. */
export function placedCity(held: HeldCity, now: CityPlacement): PlacedCity {
  const named = new Set(held.cells);
  const place = (part: CityPart, isHeld: boolean): PlacedPart => ({
    part,
    shift: partShift(part, now),
    held: isHeld,
  });
  return {
    parts: [
      ...held.parts.map((part) => place(part, named.has(part.cell))),
      ...(held.squares === undefined ? [] : [place(held.squares, true)]),
    ],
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
