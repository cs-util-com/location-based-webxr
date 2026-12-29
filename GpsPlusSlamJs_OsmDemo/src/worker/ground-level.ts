/**
 * Levels the ground under the water of the map cells the worker holds, and
 * tells each cell whether that changed its own ground.
 *
 * WHY PER CELL. The map comes one cell at a time, after the terrain, and each
 * new cell can bring more water. One stamp for the whole grid would build every
 * drawn cell again each time; the heights that change nearly always lie in the
 * new cell alone.
 *
 * Outside `demo-worker.ts` because a test cannot import that file.
 *
 * @see ground-level.ts.md
 */

import {
  createLevelWater,
  enuFrameAt,
  gridOffsets,
  levelledByAmong,
  type HeightfieldData,
  type LatLng,
  type OsmFeature,
  type OsmTileResult,
} from "osm-h3";

import { tileBounds } from "../fetch-extent.js";
import type { GroundWater } from "./city-builder.js";
import type { HeldTerrain } from "./held-terrain.js";

/**
 * How far beside a cell a height still counts for it, metres: a way of the cell
 * reaches over its edge. A larger margin builds more cells again.
 */
const MARGIN_M = 50;

/** Where the leveller reads the map from. */
export interface GroundLevelSources {
  /** The cells whose data is held, in any order. */
  held(): Iterable<string>;
  resultOf(cell: string): OsmTileResult | undefined;
  /** The origin of the frame the grid lies in. */
  frameOrigin(): LatLng | undefined;
}

/** The leveller `createHeldTerrain` takes. */
export function createGroundLevel(
  sources: GroundLevelSources,
): (raw: HeightfieldData) => HeightfieldData {
  const level = createLevelWater();
  /** Each download's water, found once. */
  const waterOf = new WeakMap<OsmTileResult, readonly OsmFeature[]>();
  return (raw) => {
    const origin = sources.frameOrigin();
    if (origin === undefined) return raw;
    const cells: string[] = [];
    const water = [...sources.held()].flatMap((cell) => {
      const result = sources.resultOf(cell);
      if (result === undefined) return [];
      cells.push(cell);
      const known = waterOf.get(result) ?? levelledByAmong(result.features);
      waterOf.set(result, known);
      return known;
    });
    return level(raw, enuFrameAt(origin), water, cells);
  };
}

/** What the city builder asks of the held terrain's water. */
export function createGroundWater(options: {
  readonly terrain: Pick<HeldTerrain, "grid" | "raw" | "version" | "relevel">;
  readonly frameOrigin: () => LatLng | undefined;
  /** Where the held grid was sampled for. */
  readonly centre: () => LatLng | undefined;
}): GroundWater {
  const { terrain } = options;
  /** The stamps of the grid of `version`. */
  let stamps = new Map<string, number>();
  let of: number | undefined;

  const stampNow = (cell: string): number => {
    const { grid, raw } = terrain;
    const origin = options.frameOrigin();
    if (grid === undefined || raw === undefined || grid === raw) return 0;
    if (origin === undefined) return 0;
    const { south, west, north, east } = tileBounds(cell);
    const frame = enuFrameAt(origin);
    const low = frame.toEnu({ lat: south, lng: west });
    const high = frame.toEnu({ lat: north, lng: east });
    const offsets = gridOffsets(grid);
    const linesIn = (from: number, to: number, centre: number): number[] =>
      [...offsets.keys()].filter((i) => {
        const at = offsets[i]! + centre;
        return at >= from - MARGIN_M && at <= to + MARGIN_M;
      });
    const cols = linesIn(low.x, high.x, grid.centreEnu.x);
    let stamp = 0;
    for (const row of linesIn(low.y, high.y, grid.centreEnu.y)) {
      for (const col of cols) {
        const at = row * grid.side + col;
        const height = grid.heights[at]!;
        if (height === raw.heights[at]) continue;
        stamp = Math.imul(stamp ^ at, 16_777_619);
        stamp = Math.imul(stamp ^ Math.round(height * 1000), 16_777_619);
      }
    }
    return stamp;
  };

  return {
    relevel: () => terrain.relevel(),
    stampOf(cell) {
      if (of !== terrain.version) {
        of = terrain.version;
        stamps = new Map();
      }
      const known = stamps.get(cell) ?? stampNow(cell);
      stamps.set(cell, known);
      return known;
    },
    heightsFor(position) {
      const { grid, version } = terrain;
      const centre = options.centre();
      return grid === undefined ||
        centre?.lat !== position.lat ||
        centre.lng !== position.lng
        ? undefined
        : { version, field: grid };
    },
  };
}
