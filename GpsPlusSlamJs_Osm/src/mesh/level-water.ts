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
import { pointToSegment } from "../spatial/segment-distance.js";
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
 * A peak on the bank goes when it is at most two posts wide and stands at least
 * this far over what lies around it, metres (`level-water.ts.md`).
 */
const FOOT_M = 8;

/** A peak farther than this from every bridge is a rock, metres. */
const FOOT_BRIDGE_M = 30;

/** The widest gap between posts at which two of them are no wider than a bridge. */
const FOOT_GAP_M = 15;

/**
 * A stored height below this is not the water's surface, metres: a pit by error,
 * or the bed of the sea, which one source holds. It stays and must not spread.
 * The Caspian Sea lies at -28 m; of the few lower waters none is levelled.
 */
const PIT_M = -30;

/**
 * The mark of the posts at a bridge's end, beside 1 for water and 0 for land:
 * land that is never cut, for the street begins there.
 */
const BRIDGE_END = 2;

/**
 * A higher bridge this near to a bridge's end, metres, may be what the heights
 * hold there: about one post (`level-water.ts.md` has the sweep).
 */
const UNDER_BRIDGE_M = 12;

/** So many posts to each side hold ground beside the deck of such a bridge. */
const DECK_POSTS = 2;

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

/** Where a bridge meets the land, and the bridge's `layer`. */
interface LandEnd {
  readonly at: EnuPoint;
  readonly layer: number;
}

/** A bridge without a `layer` is on the first one, as mappers take it. */
function layerOf({ tags }: OsmFeature): number {
  const layer = Number(tags["layer"] ?? 1);
  return Number.isFinite(layer) ? layer : 1;
}

/** A bridge's course, and its `layer`. */
interface BridgeLine {
  readonly layer: number;
  readonly points: readonly EnuPoint[];
}

const linesOf = (
  bridges: readonly OsmFeature[],
  frame: EnuFrame,
): BridgeLine[] =>
  bridges.flatMap((bridge) =>
    bridge.type === "way"
      ? [
          {
            layer: layerOf(bridge),
            points: bridge.geometry.map((p) => frame.toEnu(p)),
          },
        ]
      : [],
  );

/** Whether a bridge runs over a place, or beside it within `reachM`. */
const runsBy = (
  { points }: BridgeLine,
  at: EnuPoint,
  reachM: number,
): boolean =>
  points.slice(1).some((b, i) => pointToSegment(at, points[i]!, b) <= reachM);

/** Where bridges meet the land: the ends that no two of their ways share. */
function landEndsOf(
  bridges: readonly OsmFeature[],
  frame: EnuFrame,
): LandEnd[] {
  const ends = new Map<string, LandEnd | undefined>();
  for (const bridge of bridges) {
    if (bridge.type !== "way") continue;
    const { geometry } = bridge;
    for (const position of [geometry[0]!, geometry.at(-1)!]) {
      const key = nodeKey(position);
      ends.set(
        key,
        ends.has(key)
          ? undefined
          : {
              at: frame.toEnu(position),
              layer: layerOf(bridge),
            },
      );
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
    endPosts: () => {
      const lines = linesOf(bridges, frame);
      return landEndsOf(bridges, frame).map(({ at, layer }) => ({
        posts: postsAround(xs, ys, at),
        isUnderBridge: lines.some(
          (line) => line.layer > layer && runsBy(line, at, UNDER_BRIDGE_M),
        ),
      }));
    },
    /** Tells whether a bridge is near enough to a post to have a foot there. */
    footAsker(): (post: number) => boolean {
      const lines = linesOf(bridges, frame);
      return (post) => {
        const at = {
          x: xs[post % xs.length]!,
          y: ys[Math.floor(post / xs.length)]!,
        };
        return lines.some((line) => runsBy(line, at, FOOT_BRIDGE_M));
      };
    },
  };
}

/** The heights of a grid, level under the water that is marked. */
function levelled(
  raw: Float32Array,
  marks: ReturnType<typeof waterMarks>,
): Float32Array {
  const mask = marks.mask();
  raw.forEach((height, i) => {
    if (height < PIT_M) mask[i] = 0;
  });
  const heights = opened(raw, mask, marks.offsets);
  // A BRIDGE ENDS ON LAND, also where the map has its end over the water's
  // edge: lowered with the river, it dragged street and deck down. PUT BACK
  // AFTERWARDS: as land from the start, two ends dammed a narrow canal.
  const ends = marks.endPosts();
  /** Where the heights may hold the bridge above and not the ground. */
  const doubted: number[] = [];
  for (const { posts, isUnderBridge } of ends) {
    for (const post of posts) {
      heights[post] = raw[post]!;
      if (isUnderBridge) doubted.push(post);
      else mask[post] = BRIDGE_END;
    }
  }
  cutUpperDecks(
    heights,
    raw,
    doubted.filter((post) => mask[post] !== BRIDGE_END),
    marks.offsets,
  );
  cutFeet(heights, mask, marks.offsets, marks.footAsker());
  return heights;
}

/**
 * Makes a leveller. Its result is `grid` with the ground under the open water
 * lowered or left as it is, and the land untouched but for the feet of bridges
 * right beside the water (`cutFeet`): THE SAME OBJECT when no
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

/** The posts of the three by three around `post`, which is not on the rim. */
const around = (post: number, side: number): number[] =>
  [post - side, post, post + side].flatMap((at) => [at - 1, at, at + 1]);

/**
 * Takes the deck of an upper bridge off the end of the one below it, in place:
 * a post that stands in a peak no wider than such a deck, and FOOT_M or more over
 * the ground beside it, takes that ground's height (a grey opening). ASKED OF THE
 * RAW HEIGHTS: beside the levelled water every quay looks like a peak.
 */
function cutUpperDecks(
  heights: Float32Array,
  raw: Float32Array,
  posts: readonly number[],
  offsets: Float64Array,
): void {
  const side = offsets.length;
  const reach = DECK_POSTS;
  const steps = Array.from({ length: 2 * reach + 1 }, (_, i) => i - reach);
  const near = (post: number): number[] =>
    steps.flatMap((row) => steps.map((col) => post + row * side + col));
  const isWithin = (post: number): boolean =>
    [Math.floor(post / side), post % side].every(
      (line) =>
        line >= 2 * reach &&
        line < side - 2 * reach &&
        offsets[line + 2 * reach]! - offsets[line - 2 * reach]! <=
          4 * reach * FOOT_GAP_M,
    );
  const cut = posts.filter(isWithin).map((post) => {
    const lowest = near(post).map((at) =>
      Math.min(...near(at).map((beside) => raw[beside]!)),
    );
    return [post, Math.max(...lowest)] as const;
  });
  for (const [post, height] of cut) {
    if (heights[post]! - height >= FOOT_M) heights[post] = height;
  }
}

/**
 * Takes the feet of bridges off the bank, in place. The heights hold a bridge
 * over land too, and from its last post there the ground falls to the water
 * within one square: a face of 40 m that the water climbs. ON LAND A PEAK CAN
 * BE REAL, so only one that is narrow, high, right beside the water and near a bridge goes: the
 * post takes the highest of the lowest heights around it (a grey opening).
 */
function cutFeet(
  heights: Float32Array,
  mask: Uint8Array,
  offsets: Float64Array,
  hasBridge: (post: number) => boolean,
): void {
  const side = offsets.length;
  const isFine = (i: number) =>
    offsets[i + 1]! - offsets[i]! <= FOOT_GAP_M &&
    offsets[i]! - offsets[i - 1]! <= FOOT_GAP_M;
  const isWithin = (post: number): boolean => {
    const [row, col] = [Math.floor(post / side), post % side];
    return row > 1 && col > 1 && row < side - 2 && col < side - 2;
  };
  const isFineSquare = (post: number): boolean =>
    isFine(post % side) && isFine(Math.floor(post / side));
  const lowest = (post: number) =>
    Math.min(...around(post, side).map((at) => heights[at]!));
  /** What a foot is cut down to; undefined for any other post. */
  const cutTo = (post: number): number | undefined => {
    // MOST BANKS END HERE: nothing around them is that much lower.
    if (heights[post]! - lowest(post) < FOOT_M) return undefined;
    const open = Math.max(...around(post, side).map(lowest));
    return heights[post]! - open >= FOOT_M ? open : undefined;
  };
  const bank = new Set<number>();
  mask.forEach((isWater, post) => {
    if (isWater !== 1 || !isWithin(post)) return;
    for (const at of around(post, side)) if (mask[at] === 0) bank.add(at);
  });
  const feet = new Map<number, number>();
  for (const post of bank) {
    if (!isWithin(post) || !isFineSquare(post)) continue;
    const height = cutTo(post);
    if (height !== undefined && hasBridge(post)) feet.set(post, height);
  }
  for (const [at, height] of feet) heights[at] = height;
}
