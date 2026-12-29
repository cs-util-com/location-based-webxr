/**
 * Levels the heights under open water.
 *
 * The height data holds a bridge as part of the ground, and between two posts
 * it smears the bank into the river. So the water climbed a hill under every
 * larger bridge, and the bridge, which never goes under the ground, climbed
 * over it. A river has no one level, for it falls along its way: here a height
 * gives way only where the water on both sides of it is lower.
 *
 * @see level-water.ts.md
 */

import { cellToBoundary } from "h3-js";

import { gridOffsets, type HeightfieldData } from "../elevation/heightfield.js";
import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { isBridgeWay } from "./bridge-decks.js";
import { nodeKey } from "./bridge-ramps.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { enuPolygons, groundClassOf } from "./ground-tint.js";
import { coastOf, crossRows, seaMask } from "./sea.js";

/**
 * A hump goes when it is at most twice this wide along the water, metres
 * (`level-water.ts.md` has the sweep).
 */
const REACH_M = 180;

/**
 * A stored height below this is not the water's surface, metres: a pit by error,
 * or the bed of the sea, which one source holds. It stays and must not spread.
 * The Caspian Sea lies at -28 m; of the few lower waters none is levelled.
 */
const PIT_M = -30;

/** The open water among `features`: its areas, and the coast of the sea. */
export function openWaterAmong(features: Iterable<OsmFeature>): OsmFeature[] {
  return [...features].filter(
    (feature) =>
      feature.type !== "node" &&
      (feature.tags["natural"] === "coastline" ||
        (groundClassOf(feature.tags) === "water" && !isBelowSurface(feature))),
  );
}

/** What a leveller reads of `features`: the open water, and the bridges. */
export function levelledByAmong(features: Iterable<OsmFeature>): OsmFeature[] {
  const all = [...features];
  return [...openWaterAmong(all), ...all.filter(isBridgeWay)];
}

/** Where bridges meet the land: the ends that no two of their ways share. */
function landEndsOf(
  bridges: readonly OsmFeature[],
  frame: EnuFrame,
): EnuPoint[] {
  const ends = new Map<string, EnuPoint | undefined>();
  for (const bridge of bridges) {
    if (bridge.type !== "way") continue;
    const { geometry } = bridge;
    for (const position of [geometry[0]!, geometry.at(-1)!]) {
      const key = nodeKey(position);
      ends.set(key, ends.has(key) ? undefined : frame.toEnu(position));
    }
  }
  return [...ends.values()].filter((end) => end !== undefined);
}

/** The posts at the corners of the grid's square that holds `p`. */
function postsAround(xs: Float64Array, ys: Float64Array, p: EnuPoint) {
  const [col, row] = [
    xs.findIndex((x) => x > p.x),
    ys.findIndex((y) => y > p.y),
  ];
  if (col < 1 || row < 1) return [];
  const post = row * xs.length + col;
  return [post, post - 1, post - xs.length, post - xs.length - 1];
}

/** Marks the grid's points inside a polygon, its holes left out. */
function markPolygon(
  mask: Uint8Array,
  xs: Float64Array,
  ys: Float64Array,
  polygon: readonly (readonly EnuPoint[])[],
): void {
  const rows = new Map<number, number[]>();
  for (const ring of polygon) {
    ring.forEach((a, i) => {
      crossRows(ys, a, ring[(i + 1) % ring.length]!, (row, x) => {
        const found = rows.get(row);
        if (found === undefined) rows.set(row, [x]);
        else found.push(x);
      });
    });
  }
  for (const [row, crossings] of rows) {
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const end = crossings[k + 1]!;
      let col = xs.findIndex((x) => x >= crossings[k]!);
      for (; col >= 0 && xs[col]! < end; col += 1) {
        mask[row * xs.length + col] = 1;
      }
    }
  }
}

/** Levels a grid for the open water known so far. */
export type LevelWater = (
  grid: HeightfieldData,
  frame: EnuFrame,
  /** What `levelledByAmong` found, all of it; the same one twice does no harm. */
  water: Iterable<OsmFeature>,
  /** The map cells the water came from (H3): only there the sea is known. */
  cells: Iterable<string>,
) => HeightfieldData;

/** What the marks of a water mask mean: they hold for no other grid. */
const placeOf = (
  { side, extentM, fine, centreEnu }: HeightfieldData,
  { origin }: EnuFrame,
): string => JSON.stringify([side, extentM, fine, centreEnu, origin]);

/** The water marked on one grid so far. */
function waterMarks(grid: HeightfieldData, frame: EnuFrame) {
  const offsets = gridOffsets(grid);
  const xs = offsets.map((offset) => offset + grid.centreEnu.x);
  const ys = offsets.map((offset) => offset + grid.centreEnu.y);
  const areas = new Uint8Array(grid.heights.length);
  const held = new Uint8Array(grid.heights.length);
  const coast: OsmFeature[] = [];
  const bridges: OsmFeature[] = [];
  const known = new Set<OsmFeatureKey>();
  const cells = new Set<string>();
  return {
    offsets,
    /** Marks the ground of one more map cell; false when it is marked already. */
    addCell(cell: string): boolean {
      if (cells.has(cell)) return false;
      cells.add(cell);
      const ring = cellToBoundary(cell).map(([lat, lng]) =>
        frame.toEnu({ lat, lng }),
      );
      markPolygon(held, xs, ys, [ring]);
      return true;
    },
    /** Marks one more; false when it is marked already. */
    add(feature: OsmFeature): boolean {
      const key = featureKey(feature);
      if (known.has(key)) return false;
      known.add(key);
      if (feature.tags["natural"] === "coastline") coast.push(feature);
      else if (isBridgeWay(feature)) bridges.push(feature);
      else {
        for (const polygon of enuPolygons(feature, frame)) {
          markPolygon(areas, xs, ys, polygon);
        }
      }
      return true;
    },
    mask(): Uint8Array {
      const sea = seaMask(coastOf(coast, frame), xs, ys);
      // ONLY IN A HELD CELL: beyond them the nearest coast guesses, and what
      // it takes for a hump in the sea is a real hill.
      return (
        sea?.map((isSea, i) => (isSea & held[i]!) | areas[i]!) ?? areas.slice()
      );
    },
    /** The posts round the places where a bridge meets the land. */
    endPosts: (): number[] =>
      landEndsOf(bridges, frame).flatMap((end) => postsAround(xs, ys, end)),
  };
}

/** The heights with the humps in the marked water cut off. */
function levelled(
  heights: Float32Array,
  marks: ReturnType<typeof waterMarks>,
): Float32Array {
  const mask = marks.mask();
  heights.forEach((height, i) => {
    if (height < PIT_M) mask[i] = 0;
  });
  const level = opened(heights, mask, marks.offsets);
  // A BRIDGE ENDS ON LAND, also where the map has its end over the water's
  // edge: lowered with the river, it dragged street and deck down. PUT BACK
  // AFTERWARDS: as land from the start, two ends dammed a narrow canal.
  for (const post of marks.endPosts()) level[post] = heights[post]!;
  return level;
}

/**
 * Makes a leveller. Its result is `grid` with the ground under the open water
 * lowered or left as it is, and the land untouched: THE SAME OBJECT when no
 * height changes, so a caller can tell. Hand in the raw grid each time.
 *
 * IT REMEMBERS THE WATER IT HAS MARKED, because a map arrives cell by cell and
 * the areas of an archipelago take half a second to put together. Water and
 * cells that are no longer handed in count until the grid lies elsewhere.
 */
export function createLevelWater(): LevelWater {
  let place: string | undefined;
  let marks: ReturnType<typeof waterMarks>;
  let last: { from: HeightfieldData; to: HeightfieldData } | undefined;
  return (grid, frame, water, cells) => {
    if (!grid.hasData) return grid;
    const here = placeOf(grid, frame);
    if (here !== place) {
      place = here;
      marks = waterMarks(grid, frame);
      last = undefined;
    }
    for (const feature of water) {
      if (marks.add(feature)) last = undefined;
    }
    for (const cell of cells) {
      if (marks.addCell(cell)) last = undefined;
    }
    if (last?.from !== grid) {
      const heights = levelled(grid.heights, marks);
      const isSame = heights.every((height, i) => height === grid.heights[i]);
      last = { from: grid, to: isSame ? grid : { ...grid, heights } };
    }
    return last.to;
  };
}

/**
 * The posts in the water within `rounds` steps through it of a change of
 * height. ALL OTHERS STAY: around them it is level already, as nearly
 * everywhere at sea.
 */
function unevenPosts(
  heights: Float32Array,
  mask: Uint8Array,
  side: number,
  rounds: number,
): number[] {
  const near = (post: number): number[] => {
    const col = post % side;
    const found: number[] = [];
    for (const row of [post - side, post, post + side]) {
      for (const at of [row - 1, row, row + 1]) {
        if (mask[at] === 1 && Math.abs((at % side) - col) <= 1) found.push(at);
      }
    }
    return found;
  };
  const taken = new Uint8Array(mask.length);
  let front: number[] = [];
  for (let post = 0; post < mask.length; post += 1) {
    if (mask[post] !== 1) continue;
    const height = heights[post];
    if (near(post).every((at) => heights[at] === height)) continue;
    taken[post] = 1;
    front.push(post);
  }
  const posts = [...front];
  for (let round = 0; round <= rounds; round += 1) {
    const next: number[] = [];
    for (const at of front.flatMap(near)) {
      if (taken[at] === 1) continue;
      taken[at] = 1;
      next.push(at);
    }
    for (const at of next) posts.push(at);
    front = next;
  }
  return posts;
}

/**
 * The heights with every hump in the water cut off: first each post takes the
 * lowest height within reach, then the highest of those within reach. What
 * only falls or only rises comes back, what stands between two lower waters
 * does not (a grey opening). The steps go through the water alone, so a dam
 * parts what lies on its two sides.
 */
function opened(
  heights: Float32Array,
  mask: Uint8Array,
  offsets: Float64Array,
): Float32Array {
  const side = offsets.length;
  const gaps = offsets.slice(1).map((offset, i) => offset - offsets[i]!);
  const spacing = Math.min(...gaps);
  const rounds = Math.round(REACH_M / spacing);
  const posts = unevenPosts(heights, mask, side, rounds);
  /** In how many rounds a step over the gap behind line `i` is taken once. */
  const every = gaps.map((gap) => Math.round(gap / spacing));
  const step = (
    from: Float32Array,
    round: number,
    isBetter: (a: number, b: number) => boolean,
  ): Float32Array => {
    const to = from.slice();
    /** The first and last line a post on line `i` can step to. */
    const first = (i: number) =>
      i > 0 && round % every[i - 1]! === 0 ? i - 1 : i;
    const last = (i: number) =>
      i < side - 1 && round % every[i]! === 0 ? i + 1 : i;
    for (const post of posts) {
      const col = post % side;
      const row = (post - col) / side;
      let best = from[post]!;
      const [west, east] = [first(col), last(col)];
      for (let y = first(row), north = last(row); y <= north; y += 1) {
        for (let x = west; x <= east; x += 1) {
          const at = y * side + x;
          if (mask[at] === 1 && isBetter(from[at]!, best)) best = from[at]!;
        }
      }
      to[post] = best;
    }
    return to;
  };
  let now = heights;
  for (let round = 1; round <= rounds; round += 1) {
    now = step(now, round, (a, b) => a < b);
  }
  // BACK IN THE OPPOSITE ORDER, or a post could end higher than it was.
  for (let round = rounds; round >= 1; round -= 1) {
    now = step(now, round, (a, b) => a > b);
  }
  return now;
}
