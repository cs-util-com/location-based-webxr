/**
 * The exact surface of the open water as one mesh: rivers, lakes, ponds, the
 * sea beside a mapped coast and the basins of fountains.
 *
 * SQUARE BY SQUARE OF THE HEIGHT GRID, not area by area. The surface has to
 * lie on the ground's own triangles, so every area is cut at the grid anyway;
 * and inside one square the questions that are hard for whole areas are small:
 * which areas overlap, what is an island, what lies over the water, on which
 * side of the coast the sea is.
 *
 * @see water-surface.ts.md
 */

import {
  gridOffsets,
  heightfieldFrom,
  type HeightfieldData,
} from "../elevation/heightfield.js";
import { isBelowSurface } from "../model/below-surface.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { isFountainArea, resolveBarrier } from "./barriers.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { basinWaterLevelM } from "./fountain-basin.js";
import {
  enuPolygons,
  paintedPolygons,
  GROUND_CLASS_TIERS,
  groundClassOf,
  type EnuBox,
} from "./ground-tint.js";
import { openWaterAmong } from "./level-water.js";
import { coastOf, crossRows, firstFrom, seaMask } from "./sea.js";
import { triangulate } from "./triangulate.js";
import { SHORE_REACH_M, WaterBanks } from "./water-banks.js";
import { currentOf } from "./water-current.js";
import {
  POND_RANK,
  SEA_RANK,
  WATER_KINDS,
  waterLines,
  waterRankOf,
  type WaterLine,
} from "./water-kinds.js";
import { refineWater } from "./water-refine.js";
import { closeSeams } from "./water-seams.js";
import { wakesOf, type WaterPillar } from "./water-wakes.js";

/** How far a fountain's water stands over the plate of its basin, metres. */
const OVER_BASIN_M = 0.02;

/** Squares of the grid along one side of a block (`WaterSurfaceMesh.blocks`). */
const BLOCK = 8;

/** The posts of the flat ground that stands in until the heights come. */
const FLAT_SPACING_M = 12;

/** Plain buffers: this crosses a worker boundary. */
export interface WaterSurfaceMesh {
  /** East, up and minus north per vertex, metres; triangles face up. */
  readonly positions: Float32Array;
  /** How long the waves are at each vertex: a value of `WATER_WAVES`. */
  readonly waves: Float32Array;
  /**
   * How far the nearest bank is from each vertex, metres, at most
   * `SHORE_REACH_M`: exact at the vertices, straight between them.
   */
  readonly shoreM: Float32Array;
  /** How much foam lies at that bank, 0 to 1, by the kind of water. */
  readonly surf: Float32Array;
  /** The current, metres a second, two numbers each: east and minus north. */
  readonly flow: Float32Array;
  /** How much of a pillar's wake a vertex lies in, 0 to 1. */
  readonly wake: Float32Array;
  readonly indices: Uint32Array;
  /**
   * Spheres that hold all of the water, four numbers each: the middle as in
   * `positions`, then the radius. What a page asks to know whether any of the
   * water is near and in view.
   */
  readonly blocks: Float32Array;
}

export interface WaterSurfaceOptions {
  readonly frame: EnuFrame;
  /** The levelled heights the ground is drawn from; undefined is flat at 0. */
  readonly grid: HeightfieldData | undefined;
  /** Water is drawn in the grid's squares that touch this box. */
  readonly box: EnuBox;
  /** The pillars that stand in it (`City.waterPillars`), for their wakes. */
  readonly pillars?: readonly WaterPillar[];
}

/** The part of the grid that is looked at: its lines, and a post's height. */
interface Lattice {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly heightAt: (col: number, row: number) => number;
}

/** The grid's lines around `box`, one square past it at most. */
function latticeOf(
  grid: HeightfieldData | undefined,
  box: EnuBox,
): Lattice | undefined {
  if (grid?.hasData !== true) {
    const lines = (from: number, to: number) => {
      const first = Math.floor(from / FLAT_SPACING_M);
      const length = Math.ceil(to / FLAT_SPACING_M) - first + 1;
      return Float64Array.from(
        { length },
        (_, i) => (first + i) * FLAT_SPACING_M,
      );
    };
    const xs = lines(box.minX, box.maxX);
    return { xs, ys: lines(box.minY, box.maxY), heightAt: () => 0 };
  }
  const { heights, side, datum, centreEnu } = grid;
  const offsets = gridOffsets(grid);
  const cut = (centre: number, from: number, to: number) => {
    const all = offsets.map((offset) => offset + centre);
    const first = Math.max(0, firstFrom(all, from + 1e-6) - 1);
    return { first, lines: all.slice(first, firstFrom(all, to) + 1) };
  };
  const x = cut(centreEnu.x, box.minX, box.maxX);
  const y = cut(centreEnu.y, box.minY, box.maxY);
  if (x.lines.length < 2 || y.lines.length < 2) return undefined;
  return {
    xs: x.lines,
    ys: y.lines,
    heightAt: (col, row) =>
      heights[(y.first + row) * side + x.first + col]! - datum,
  };
}

type Edge = readonly [a: EnuPoint, b: EnuPoint];

/** One area: water of some kind, or what lies over the water. */
interface Body {
  /** The rank of its water in `WATER_KINDS`; 0 for what lies over it. */
  readonly rank: number;
  readonly edges: readonly Edge[];
  /** The sea: its edges say which side is which, and close no area. */
  readonly isSea: boolean;
}

/** What the edges do inside one square. */
interface CutSquare {
  /** The bodies the square's south-west post lies in. */
  readonly from: Set<Body>;
  readonly pieces: { readonly edge: Edge; readonly body: Body }[];
}

const edgesOf = (polygon: readonly (readonly EnuPoint[])[]): Edge[] =>
  polygon.flatMap((ring) =>
    ring.map((p, i): Edge => [p, ring[(i + 1) % ring.length]!]),
  );

/** What the paint lays over the water: a pier, a pitch, a car park. */
const isOverWater = (feature: OsmFeature): boolean => {
  if (feature.type === "node" || isBelowSurface(feature)) return false;
  const cls = groundClassOf(feature.tags);
  return cls !== undefined && GROUND_CLASS_TIERS.get(cls) === 3;
};

/** Calls `visit` with every square an edge runs through, some more than once. */
function squaresAlong(
  { xs, ys }: Lattice,
  [a, b]: Edge,
  visit: (col: number, row: number) => void,
): void {
  const [low, high] = a.y <= b.y ? [a, b] : [b, a];
  const xAt = (y: number) =>
    high.y === low.y
      ? low.x
      : low.x + ((y - low.y) / (high.y - low.y)) * (high.x - low.x);
  const firstRow = Math.max(0, firstFrom(ys, low.y) - 1);
  for (
    let row = firstRow;
    row < ys.length - 1 && ys[row]! <= high.y;
    row += 1
  ) {
    const from = low.y === high.y ? low.x : xAt(Math.max(low.y, ys[row]!));
    const to = low.y === high.y ? high.x : xAt(Math.min(high.y, ys[row + 1]!));
    const east = Math.max(from, to);
    let col = Math.max(0, firstFrom(xs, Math.min(from, to)) - 1);
    for (; col < xs.length - 1 && xs[col]! <= east; col += 1) visit(col, row);
  }
}

/** Calls `visit` with every post inside a closed body. */
function postsInside(
  { xs, ys }: Lattice,
  { edges }: Body,
  visit: (col: number, row: number) => void,
): void {
  const rows: number[][] = [];
  for (const edge of edges) {
    crossRows(ys, ...edge, (row, x) => (rows[row] ??= []).push(x));
  }
  rows.forEach((crossings, row) => {
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      let col = firstFrom(xs, crossings[k]!);
      for (; col < xs.length && xs[col]! < crossings[k + 1]!; col += 1) {
        visit(col, row);
      }
    }
  });
}

/** Farther out than this corners are not shared: their key has no room. */
const WELD_REACH_M = 4000;

/** Collects the triangles, and the block each of them lies in. */
class Surface {
  private readonly positions: number[] = [];
  private readonly ranks: number[] = [];
  private readonly shoreM: number[] = [];
  private readonly flow: number[] = [];
  private readonly wake: number[] = [];
  private indices: number[] = [];
  private readonly boxes = new Map<number, number[]>();
  private readonly shared = new Map<number, number>();
  readonly banks = new WaterBanks();

  /** A vertex of block `block`; returns its index. */
  vertex(x: number, y: number, up: number, rank: number, block: number) {
    const box = this.boxes.get(block);
    if (box === undefined) this.boxes.set(block, [x, up, -y, x, up, -y]);
    else {
      [x, up, -y].forEach((value, i) => {
        box[i] = Math.min(box[i]!, value);
        box[i + 3] = Math.max(box[i + 3]!, value);
      });
    }
    const isShared = Math.max(Math.abs(x), Math.abs(y)) < WELD_REACH_M;
    // TO THE MILLIMETRE: two squares work out the same corner on their own.
    const key =
      ((Math.round(x * 1000) + 2 ** 22) * 2 ** 23 +
        (Math.round(y * 1000) + 2 ** 22)) *
        8 +
      rank;
    const known = isShared && block >= 0 ? this.shared.get(key) : undefined;
    if (known !== undefined) return known;
    this.positions.push(x, up, -y);
    this.shoreM.push(SHORE_REACH_M);
    this.flow.push(0, 0);
    this.wake.push(0);
    const index = this.ranks.push(rank) - 1;
    if (isShared && block >= 0) this.shared.set(key, index);
    return index;
  }

  triangle(a: number, b: number, c: number): void {
    // Two corners nearer than a millimetre are one, and nothing is between.
    if (a !== b && b !== c && c !== a) this.indices.push(a, b, c);
  }

  /** Says everything of the open water that hangs on its surroundings. */
  finish(lines: readonly WaterLine[], pillars: readonly WaterPillar[]): void {
    const { positions, ranks, shoreM, flow, wake, banks } = this;
    this.indices = closeSeams(positions, this.indices);
    const current = currentOf(lines);
    const wakes = wakesOf(pillars, current);
    ranks.forEach((rank, i) => {
      const [x, y] = [positions[i * 3]!, -positions[i * 3 + 2]!];
      shoreM[i] = banks.distanceM(x, y);
      if (!WATER_KINDS[rank]!.flows) return;
      const [east, north] = current(x, y);
      flow[i * 2] = east;
      flow[i * 2 + 1] = -north;
    });
    const middle = (a: number, b: number): number => {
      for (let k = 0; k < 3; k += 1) {
        positions.push((positions[a * 3 + k]! + positions[b * 3 + k]!) / 2);
      }
      for (let k = 0; k < 2; k += 1) {
        flow.push((flow[a * 2 + k]! + flow[b * 2 + k]!) / 2);
      }
      shoreM.push(0);
      wake.push(0);
      return ranks.push(ranks[a]!) - 1;
    };
    this.indices = refineWater({ positions, shoreM, middle }, this.indices, {
      shoreAt: (x, y) => banks.distanceM(x, y),
      isWake: wakes.isNear,
    });
    ranks.forEach((rank, i) => {
      if (!WATER_KINDS[rank]!.flows) return;
      const at = wakes.at(positions[i * 3]!, -positions[i * 3 + 2]!);
      wake[i] = at.wake;
      flow[i * 2]! += at.flow[0];
      flow[i * 2 + 1]! -= at.flow[1];
    });
  }

  mesh(): WaterSurfaceMesh {
    const blocks = [...this.boxes.values()].flatMap((box) => {
      const middle = [0, 1, 2].map((i) => (box[i]! + box[i + 3]!) / 2);
      const radius = Math.hypot(...middle.map((at, i) => box[i + 3]! - at));
      return [...middle, radius];
    });
    const { ranks } = this;
    return {
      positions: Float32Array.from(this.positions),
      waves: Float32Array.from(ranks, (rank) => WATER_KINDS[rank]!.waves),
      shoreM: Float32Array.from(this.shoreM),
      surf: Float32Array.from(ranks, (rank) => WATER_KINDS[rank]!.surf),
      flow: Float32Array.from(this.flow),
      wake: Float32Array.from(this.wake),
      indices: Uint32Array.from(this.indices),
      blocks: Float32Array.from(blocks),
    };
  }
}

/**
 * Builds the water's surface. Empty buffers where there is none. Never throws
 * for what a map can hold: an area that is none is left out.
 *
 * @throws RangeError for a box that is empty or not finite.
 */
export function buildWaterSurface(
  input: Iterable<OsmFeature>,
  { frame, grid, box, pillars = [] }: WaterSurfaceOptions,
): WaterSurfaceMesh {
  const { minX, minY, maxX, maxY } = box;
  if (!(
    maxX > minX &&
    maxY > minY &&
    Number.isFinite(maxX - minX + maxY - minY)
  )) {
    throw new RangeError("the water needs a non-empty finite box");
  }
  const features = [...input];
  const surface = new Surface();
  const lattice = latticeOf(grid, box);
  if (lattice === undefined) return surface.mesh();
  const lines = waterLines(features, frame);
  addOpenWater(surface, lattice, features, frame, lines);
  surface.finish(lines, pillars);
  addBasins(surface, features, frame, grid, box);
  return surface.mesh();
}

function addOpenWater(
  surface: Surface,
  lattice: Lattice,
  features: readonly OsmFeature[],
  frame: EnuFrame,
  lines: readonly WaterLine[],
): void {
  const { xs, ys } = lattice;
  const width = xs.length - 1;
  const near = (points: readonly EnuPoint[]) => reaches(points, xs, ys);
  const bodiesOf = (feature: OsmFeature, isWater: boolean): Body[] =>
    (isWater ? enuPolygons : paintedPolygons)(feature, frame)
      .filter((polygon) => near(polygon[0]!))
      .map((polygon) => ({
        rank: isWater ? waterRankOf(feature.tags, polygon, lines) : 0,
        edges: edgesOf(polygon),
        isSea: false,
      }));
  const open = openWaterAmong(features).filter(
    // Its water stands in the basin, not on the ground.
    (feature) => !isFountainArea(feature),
  );
  const coast = coastOf(open, frame);
  const sea: Body = { rank: SEA_RANK, edges: coast, isSea: true };
  const mask = seaMask(coast, xs, ys);
  const waters = open
    .filter((feature) => feature.tags["natural"] !== "coastline")
    .flatMap((feature) => bodiesOf(feature, true));

  const cuts = new Map<number, CutSquare>();
  /** The highest rank of the water that holds a whole square; 0 is dry. */
  const covered = new Uint8Array(width * (ys.length - 1));
  const cut = (body: Body, isWanted: (at: number) => boolean): void => {
    for (const edge of body.edges) {
      squaresAlong(lattice, edge, (col, row) => {
        const at = row * width + col;
        if (!isWanted(at)) return;
        let square = cuts.get(at);
        if (square === undefined) {
          cuts.set(at, (square = { from: new Set(), pieces: [] }));
        }
        const last = square.pieces.at(-1);
        if (last?.edge !== edge) square.pieces.push({ edge, body });
      });
    }
  };
  const fill = (
    body: Body,
    inside: (col: number, row: number) => void,
  ): void => {
    if (!body.isSea) return postsInside(lattice, body, inside);
    mask?.forEach((isSea, i) => {
      if (isSea === 1) inside(i % xs.length, Math.floor(i / xs.length));
    });
  };
  const isSquare = (col: number, row: number) =>
    col < width && row < ys.length - 1;

  const wet = [...waters, ...(mask === undefined ? [] : [sea])];
  for (const body of wet) cut(body, () => true);
  for (const body of wet) {
    fill(body, (col, row) => {
      if (!isSquare(col, row)) return;
      const at = row * width + col;
      covered[at] = Math.max(covered[at]!, body.rank);
    });
  }
  // ONLY WHERE WATER IS: a city has thousands of car parks and few piers.
  const isWet = (at: number) => covered[at]! > 0 || cuts.has(at);
  const over = features
    .filter(isOverWater)
    .flatMap((feature) => bodiesOf(feature, false));
  for (const body of over) cut(body, isWet);
  for (const body of [...wet, ...over]) {
    fill(body, (col, row) => {
      if (!isSquare(col, row)) return;
      const at = row * width + col;
      cuts.get(at)?.from.add(body);
      if (body.rank === 0) covered[at] = 0;
    });
  }
  for (const [at, square] of cuts) {
    covered[at] = 0;
    addCutSquare(surface, lattice, at % width, Math.floor(at / width), square);
  }
  addWholeSquares(surface, lattice, covered);
}

/** Whether an outline can reach into the lattice. */
function reaches(
  points: readonly EnuPoint[],
  xs: Float64Array,
  ys: Float64Array,
): boolean {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  return (
    west <= xs.at(-1)! &&
    east >= xs[0]! &&
    south <= ys.at(-1)! &&
    north >= ys[0]!
  );
}

const blockOf = (col: number, row: number): number =>
  Math.floor(row / BLOCK) * 65_536 + Math.floor(col / BLOCK);

/** The height of a square with four equal posts. */
function levelOf(
  { heightAt }: Lattice,
  col: number,
  row: number,
): number | undefined {
  const height = heightAt(col, row);
  return heightAt(col + 1, row) === height &&
    heightAt(col, row + 1) === height &&
    heightAt(col + 1, row + 1) === height
    ? height
    : undefined;
}

type RankAt = (col: number, row: number) => number;

/**
 * Whether four squares are alike level water, by their south-west post, whose
 * two numbers are even.
 */
function largeSquares(
  lattice: Lattice,
  rankAt: RankAt,
): (col: number, row: number) => boolean {
  const known = new Map<number, boolean>();
  const isAlike = (col: number, row: number): boolean => {
    const rank = rankAt(col, row);
    const level = rank === 0 ? undefined : levelOf(lattice, col, row);
    const joins = (c: number, r: number): boolean =>
      rankAt(c, r) === rank && levelOf(lattice, c, r) === level;
    return (
      level !== undefined &&
      joins(col + 1, row) &&
      joins(col, row + 1) &&
      joins(col + 1, row + 1)
    );
  };
  return (col, row) => {
    if (col < 0 || row < 0) return false;
    const at = row * lattice.xs.length + col;
    let answer = known.get(at);
    if (answer === undefined) known.set(at, (answer = isAlike(col, row)));
    return answer;
  };
}

/**
 * The squares that are water from edge to edge. Four level ones are drawn as
 * one, always the same four, so that large ones meet large ones.
 */
function addWholeSquares(
  surface: Surface,
  lattice: Lattice,
  covered: Uint8Array,
): void {
  const { xs, ys, heightAt } = lattice;
  const width = xs.length - 1;
  const rankAt: RankAt = (col, row) =>
    col < width && row < ys.length - 1 ? covered[row * width + col]! : 0;
  const isLarge = largeSquares(lattice, rankAt);
  const add = (col: number, row: number, rank: number): void => {
    const vertex = (c: number, r: number) =>
      surface.vertex(xs[c]!, ys[r]!, heightAt(c, r), rank, blockOf(col, row));
    const [sw, se] = [vertex(col, row), vertex(col + 1, row)];
    const [ne, nw] = [vertex(col + 1, row + 1), vertex(col, row + 1)];
    // Along the ground's own diagonal.
    surface.triangle(sw, se, ne);
    surface.triangle(sw, ne, nw);
  };
  const addLarge = (col: number, row: number, rank: number): void => {
    const vertex = (c: number, r: number) =>
      surface.vertex(xs[c]!, ys[r]!, heightAt(c, r), rank, blockOf(col, row));
    // A POST BETWEEN TWO CORNERS is a corner too where small squares lie
    // beside: a long edge along two short ones leaves pixels open.
    const between = (isWhole: boolean, c: number, r: number) =>
      isWhole ? [] : [vertex(c, r)];
    const rim = [
      vertex(col, row),
      ...between(isLarge(col, row - 2), col + 1, row),
      vertex(col + 2, row),
      ...between(isLarge(col + 2, row), col + 2, row + 1),
      vertex(col + 2, row + 2),
      ...between(isLarge(col, row + 2), col + 1, row + 2),
      vertex(col, row + 2),
      ...between(isLarge(col - 2, row), col, row + 1),
    ];
    // Without any between them, two triangles do.
    const from = rim.length === 4 ? rim[0]! : vertex(col + 1, row + 1);
    rim.forEach((corner, k) => {
      surface.triangle(from, corner, rim[(k + 1) % rim.length]!);
    });
  };
  for (let row = 0; row < ys.length - 1; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const rank = rankAt(col, row);
      if (rank === 0) continue;
      const [west, south] = [col - (col % 2), row - (row % 2)];
      if (!isLarge(west, south)) add(col, row, rank);
      else if (west === col && south === row) addLarge(col, row, rank);
    }
  }
}

/** Where the line through two points is at height `y`. */
const xOn = ([a, b]: Edge, y: number): number =>
  a.y === b.y ? a.x : a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);

/** Water between two lines and two heights, within one ground triangle. */
interface Span {
  readonly left: Edge;
  readonly right: Edge;
  low: number;
  readonly high: number;
  readonly rank: number;
  readonly isEast: boolean;
}

/** The heights at which something begins, ends or crosses in a square. */
function levelsIn(
  lines: readonly Edge[],
  [low, high]: readonly [number, number],
): number[] {
  const levels = [low, high];
  const add = (y: number) => {
    if (y > low && y < high) levels.push(y);
  };
  lines.forEach(([a, b], i) => {
    add(a.y);
    add(b.y);
    for (const [c, d] of lines.slice(i + 1)) {
      const [ux, uy] = [b.x - a.x, b.y - a.y];
      const [vx, vy] = [d.x - c.x, d.y - c.y];
      const cross = ux * vy - uy * vx;
      if (cross === 0) continue;
      const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / cross;
      const s = ((c.x - a.x) * uy - (c.y - a.y) * ux) / cross;
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1) add(a.y + t * uy);
    }
  });
  return levels.sort((p, q) => p - q);
}

/** The rank of the water the bodies leave open: 0 is dry. */
function rankIn(bodies: ReadonlySet<Body>): number {
  let rank = 0;
  for (const body of bodies) {
    if (body.rank === 0) return 0;
    rank = Math.max(rank, body.rank);
  }
  return rank;
}

/** Lets the spans of a band go on from those below; returns the ones that end. */
function goOn(below: readonly Span[], spans: readonly Span[]): Span[] {
  return below.filter((ends) => {
    const next = spans.find(
      ({ left, right, rank }) =>
        left === ends.left && right === ends.right && rank === ends.rank,
    );
    if (next !== undefined) next.low = ends.low;
    return next === undefined;
  });
}

type Piece = CutSquare["pieces"][number];

/**
 * The edges crossed on the west side between a post and a height, upward. What
 * lies exactly on that side is left of it, as for the posts.
 */
function stepsUpWest(
  pieces: readonly Piece[],
  west: number,
  south: number,
  top: number,
): { readonly y: number; readonly body: Body; readonly isSea: boolean }[] {
  return pieces
    .flatMap(({ edge: [a, b], body }) => {
      if (a.x <= west === b.x <= west) return [];
      const y = a.y + ((west - a.x) / (b.x - a.x)) * (b.y - a.y);
      // THE POST ITSELF counts as right of an edge that runs through it: only one
      // that rises to the east is still to be stepped over. The sea is not toggled.
      const isPast =
        y === south && !body.isSea && (b.y - a.y) * (b.x - a.x) <= 0;
      return y >= south && y < top && !isPast
        ? [{ y, body, isSea: b.x < a.x }]
        : [];
    })
    .sort((p, q) => p.y - q.y);
}

/** The edges crossed at a height between the two sides, from the west. */
function stepsEast(
  pieces: readonly Piece[],
  west: number,
  east: number,
  y: number,
) {
  return pieces
    .flatMap(({ edge, body }) => {
      const [a, b] = edge;
      if (a.y < y === b.y < y) return [];
      const x = xOn(edge, y);
      return x > west && x < east
        ? [{ x, line: edge, body, isSea: b.y > a.y }]
        : [];
    })
    .sort((p, q) => p.x - q.x);
}

/** Notes a bank where the water ends or begins on the way east over a line. */
function noteBank(
  banks: WaterBanks,
  line: Edge,
  [low, high]: readonly [number, number],
  [west, east]: readonly [number, number],
): void {
  if (west > 0 === east > 0) return;
  const at = (y: number): EnuPoint => ({ x: xOn(line, y), y });
  banks.add(at(low), at(high), east === 0);
}

/** Steps over an edge of `body`; `isSea` is whether that leads into the sea. */
function stepInto(now: Set<Body>, body: Body, isSea: boolean): void {
  if (body.isSea ? isSea : !now.has(body)) now.add(body);
  else now.delete(body);
}

/**
 * Notes the bank along edges that lie on a square's west side: a walk to the
 * east begins past them. `now` is what holds the water right of them.
 */
function noteWestBank(
  banks: WaterBanks,
  pieces: readonly Piece[],
  west: number,
  [low, high]: readonly [number, number],
  now: ReadonlySet<Body>,
): void {
  const middle = (low + high) / 2;
  const on = pieces.filter(
    ({ edge: [a, b] }) =>
      a.x === west && b.x === west && a.y < middle !== b.y < middle,
  );
  if (on.length === 0) return;
  const beyond = new Set(now);
  for (const { edge, body } of on) {
    stepInto(beyond, body, edge[1].y < edge[0].y);
  }
  noteBank(banks, on[0]!.edge, [low, high], [rankIn(beyond), rankIn(now)]);
}

/**
 * Notes the banks along edges of equal y. The bands lie between such lines and
 * never step over one. The line on a square's south side is its own, the one on
 * its north side the next square's.
 */
function noteLevelBanks(
  banks: WaterBanks,
  { from, pieces }: CutSquare,
  [west, east]: readonly [number, number],
  [south, north]: readonly [number, number],
): void {
  const level = pieces.filter(
    ({ edge: [a, b] }) => a.y === b.y && a.y >= south && a.y < north,
  );
  for (const y of new Set(level.map(({ edge }) => edge[0].y))) {
    const here = level.filter(({ edge }) => edge[0].y === y);
    const above = y + 1e-6;
    const ends = [
      ...here.flatMap(({ edge: [a, b] }) => [a.x, b.x]),
      ...stepsEast(pieces, west, east, above).map(({ x }) => x),
    ];
    const xs = [west, ...ends.filter((x) => x > west && x < east), east];
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 1) {
      const [left, right] = [xs[i]!, xs[i + 1]!];
      const middle = (left + right) / 2;
      const over = here.filter(
        ({ edge: [a, b] }) => a.x < middle !== b.x < middle,
      );
      if (over.length === 0) continue;
      const now = new Set(from);
      for (const { body, isSea } of [
        ...stepsUpWest(pieces, west, south, above),
        ...stepsEast(pieces, west, middle, above),
      ]) {
        stepInto(now, body, isSea);
      }
      const isWetNorth = rankIn(now) > 0;
      // And down over the line: the sea lies to the right of its coast.
      for (const { edge, body } of over) {
        stepInto(now, body, edge[1].x > edge[0].x);
      }
      if (rankIn(now) > 0 !== isWetNorth) {
        banks.addLevel(left, right, y, !isWetNorth);
      }
    }
  }
}

/**
 * The water in a square some edge runs through: cut into bands between which
 * nothing begins, ends or crosses, each walked from west to east.
 */
function addCutSquare(
  surface: Surface,
  { xs, ys, heightAt }: Lattice,
  col: number,
  row: number,
  square: CutSquare,
): void {
  const { from, pieces } = square;
  const isWater = (body: Body) => body.rank > 0;
  if (![...from, ...pieces.map(({ body }) => body)].some(isWater)) return;
  const [west, east] = [xs[col]!, xs[col + 1]!];
  const [south, north] = [ys[row]!, ys[row + 1]!];
  const [sw, se] = [heightAt(col, row), heightAt(col + 1, row)];
  const [nw, ne] = [heightAt(col, row + 1), heightAt(col + 1, row + 1)];
  const diagonal: Edge = [
    { x: west, y: south },
    { x: east, y: north },
  ];
  const westSide: Edge = [diagonal[0], { x: west, y: north }];
  const eastSide: Edge = [{ x: east, y: south }, diagonal[1]];
  const block = blockOf(col, row);

  /** The water between two lines, on the ground's triangle it lies in. */
  const add = ({ left, right, low, high, rank, isEast }: Span): void => {
    const vertex = (line: Edge, y: number): number => {
      const x = Math.min(east, Math.max(west, xOn(line, y)));
      const u = (x - west) / (east - west);
      const v = (y - south) / (north - south);
      const up = isEast
        ? sw + u * (se - sw) + v * (ne - se)
        : sw + v * (nw - sw) + u * (ne - nw);
      return surface.vertex(x, y, up, rank, block);
    };
    const isOpen = (y: number) => xOn(right, y) - xOn(left, y) > 1e-6;
    // A CORNER where the two lines meet is one vertex, not two.
    const [a, d] = [vertex(left, low), vertex(left, high)];
    const b = isOpen(low) ? vertex(right, low) : a;
    const c = isOpen(high) ? vertex(right, high) : d;
    if (b !== a) surface.triangle(a, b, c);
    if (c !== d) surface.triangle(a, c, d);
  };

  noteLevelBanks(surface.banks, square, [west, east], [south, north]);
  const levels = levelsIn(
    [...pieces.map(({ edge }) => edge), diagonal, westSide, eastSide],
    [south, north],
  );
  /** What the band below left open at its top: it goes on or it is drawn. */
  let open: Span[] = [];
  for (let i = 0; i + 1 < levels.length; i += 1) {
    const [low, high] = [levels[i]!, levels[i + 1]!];
    if (high - low < 1e-6) continue;
    const middle = (low + high) / 2;
    const spans: Span[] = [];
    const now = new Set(from);
    // UP THE WEST SIDE first, from the post to this band.
    const climbed = stepsUpWest(pieces, west, south, middle);
    for (const { body, isSea } of climbed) stepInto(now, body, isSea);
    noteWestBank(surface.banks, pieces, west, [low, high], now);

    const steps = stepsEast(pieces, west, east, middle);
    let left = westSide;
    let rank = rankIn(now);
    let isEast = false;
    const upTo = (line: Edge, next: number, nextIsEast: boolean): void => {
      if (rank > 0) {
        spans.push({ left, right: line, low, high, rank, isEast });
      }
      [left, rank, isEast] = [line, next, nextIsEast];
    };
    const turnX = xOn(diagonal, middle);
    for (const { x, line, body, isSea } of steps) {
      if (!isEast && x > turnX) upTo(diagonal, rank, true);
      stepInto(now, body, isSea);
      const next = rankIn(now);
      if (next === rank) continue;
      noteBank(surface.banks, line, [low, high], [rank, next]);
      upTo(line, next, isEast);
    }
    if (!isEast) upTo(diagonal, rank, true);
    upTo(eastSide, 0, true);
    goOn(open, spans).forEach(add);
    open = spans;
  }
  open.forEach(add);
}

const isIn = ({ x, y }: EnuPoint, box: EnuBox): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** The water in the fountains' basins, where `fountain-basin.ts` has it. */
function addBasins(
  surface: Surface,
  features: readonly OsmFeature[],
  frame: EnuFrame,
  grid: HeightfieldData | undefined,
  box: EnuBox,
): void {
  const field = grid === undefined ? undefined : heightfieldFrom(grid);
  const groundAt = (point: EnuPoint) => field?.heightAt(point) ?? 0;
  for (const feature of features) {
    if (!isFountainArea(feature) || isBelowSurface(feature)) continue;
    for (const [ring] of enuPolygons(feature, frame)) {
      if (!isIn(ring![0]!, box)) continue;
      const { heightM } = resolveBarrier(feature.tags);
      const up = basinWaterLevelM(ring!, heightM, groundAt) + OVER_BASIN_M;
      const { vertices, indices } = triangulate([ring!]);
      const block = -1 - feature.id;
      const first = vertices.map(({ x, y }) =>
        surface.vertex(x, y, up, POND_RANK, block),
      )[0]!;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3);
        surface.triangle(first + a!, first + b!, first + c!);
      }
    }
  }
}
