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
  polygonAreaM2,
  type EnuBox,
} from "./ground-tint.js";
import { openWaterAmong } from "./level-water.js";
import { coastOf, crossRows, firstFrom, seaMask } from "./sea.js";
import { triangulate } from "./triangulate.js";

/**
 * How long the waves of each size of water are, as a share of the open sea's.
 * THREE STEPS, not a slope: a river is mapped in pieces of different width,
 * and the waves break off where two pieces with other values meet.
 */
export const WATER_WAVES = Object.freeze({ sea: 1, river: 0.45, pond: 0.16 });

/** Water at least this wide has the waves of a river, or of the sea, metres. */
const RIVER_WIDTH_M = 18;
const SEA_WIDTH_M = 160;

/** From this far on the bank's distance is no longer told, metres. */
export const SHORE_REACH_M = 12;

/** Nearer to its bank than this an edge between two corners is looked at. */
const NEAR_BANK_M = 2;
/** Pieces of water this close together are one, metres. */
const SEAM_M = 0.05;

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
  /** How long the waves are at each vertex: a value of {@link WATER_WAVES}. */
  readonly waves: Float32Array;
  /**
   * How far the nearest bank is from each vertex, metres, at most
   * {@link SHORE_REACH_M}: exact at the vertices, straight between them.
   */
  readonly shoreM: Float32Array;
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

/** One area: water with its waves, or what lies over the water. */
interface Body {
  /** The waves of its water; 0 for what lies over it. */
  readonly waves: number;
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

function wavesOf(polygon: readonly (readonly EnuPoint[])[]): number {
  let shoreM = 0;
  for (const ring of polygon) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      shoreM += Math.hypot(q.x - p.x, q.y - p.y);
    });
  }
  // The width of a long river, and half the width of a round pond.
  const widthM = (2 * polygonAreaM2(polygon)) / shoreM;
  if (widthM >= SEA_WIDTH_M) return WATER_WAVES.sea;
  return widthM >= RIVER_WIDTH_M ? WATER_WAVES.river : WATER_WAVES.pond;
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

/** The banks, in squares of the reach: a point asks its own and those beside. */
class Banks {
  private readonly squares = new Map<number, Edge[]>();

  private static square(value: number): number {
    return Math.floor(value / SHORE_REACH_M);
  }

  private static key(col: number, row: number): number {
    return row * 65_536 + col;
  }

  add(edge: Edge): void {
    const [a, b] = edge;
    // A stretch is no longer than a square of the grid: its box is small.
    const [west, east] = [Math.min(a.x, b.x), Math.max(a.x, b.x)].map((x) =>
      Banks.square(x),
    );
    const [south, north] = [Math.min(a.y, b.y), Math.max(a.y, b.y)].map((y) =>
      Banks.square(y),
    );
    for (let row = south!; row <= north!; row += 1) {
      for (let col = west!; col <= east!; col += 1) {
        const key = Banks.key(col, row);
        const edges = this.squares.get(key);
        if (edges === undefined) this.squares.set(key, [edge]);
        else edges.push(edge);
      }
    }
  }

  distanceM({ x, y }: EnuPoint): number {
    let nearest = SHORE_REACH_M;
    const [col, row] = [Banks.square(x), Banks.square(y)];
    for (let dRow = -1; dRow <= 1; dRow += 1) {
      for (let dCol = -1; dCol <= 1; dCol += 1) {
        const edges = this.squares.get(Banks.key(col + dCol, row + dRow));
        if (edges === undefined) continue;
        for (const [a, b] of edges) {
          const ux = b.x - a.x;
          const uy = b.y - a.y;
          const along = ((x - a.x) * ux + (y - a.y) * uy) / (ux * ux + uy * uy);
          const t = Math.min(1, Math.max(0, along));
          const [dx, dy] = [a.x + t * ux - x, a.y + t * uy - y];
          nearest = Math.min(nearest, Math.sqrt(dx * dx + dy * dy));
        }
      }
    }
    return nearest;
  }
}

/** Collects the triangles, and the block each of them lies in. */
class Surface {
  private readonly positions: number[] = [];
  private readonly waves: number[] = [];
  private readonly indices: number[] = [];
  private readonly boxes = new Map<number, number[]>();
  private readonly banks = new Banks();
  /** The first vertex of water that has no banks. */
  private bankless: number | undefined;

  /** Stretches of bank. */
  addBanks(edges: readonly Edge[]): void {
    for (const edge of edges) this.banks.add(edge);
  }

  /** What follows stands in a basin. */
  endOfBanks(): void {
    this.bankless = this.waves.length;
  }

  /** A vertex of block `block`; returns its index. */
  vertex(x: number, y: number, up: number, waves: number, block: number) {
    this.positions.push(x, up, -y);
    this.waves.push(waves);
    const box = this.boxes.get(block);
    if (box === undefined) this.boxes.set(block, [x, up, -y, x, up, -y]);
    else {
      [x, up, -y].forEach((value, i) => {
        box[i] = Math.min(box[i]!, value);
        box[i + 3] = Math.max(box[i + 3]!, value);
      });
    }
    return this.waves.length - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /**
   * The distance of every vertex to the bank. AN EDGE FROM BANK TO BANK gets a
   * corner in its middle, or the bank would seem to be all along it. Both of its
   * triangles do the same, so no seam opens.
   */
  private measureBanks(): number[] {
    const { positions, waves, indices } = this;
    const at = (i: number): EnuPoint => ({
      x: positions[i * 3]!,
      y: -positions[i * 3 + 2]!,
    });
    const shoreM = waves.map((_, i) =>
      i < (this.bankless ?? Infinity)
        ? this.banks.distanceM(at(i))
        : SHORE_REACH_M,
    );
    const middleOf = (a: number, b: number): number | undefined => {
      if (shoreM[a]! > NEAR_BANK_M || shoreM[b]! > NEAR_BANK_M)
        return undefined;
      const [p, q] = [at(a), at(b)];
      const far = this.banks.distanceM({
        x: (p.x + q.x) / 2,
        y: (p.y + q.y) / 2,
      });
      if (far - (shoreM[a]! + shoreM[b]!) / 2 < NEAR_BANK_M / 4)
        return undefined;
      for (let k = 0; k < 3; k += 1) {
        positions.push((positions[a * 3 + k]! + positions[b * 3 + k]!) / 2);
      }
      waves.push(waves[a]!);
      return shoreM.push(far) - 1;
    };
    const triangles = indices.length;
    for (let i = 0; i < triangles; i += 3) {
      const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!] as const;
      const [a, b, c] = corners;
      const split = [middleOf(a, b), middleOf(b, c), middleOf(c, a)];
      const rim = corners.flatMap((corner, k) => {
        const middle = split[k];
        return middle === undefined ? [corner] : [corner, middle];
      });
      if (rim.length === 3) continue;
      // From a new corner, so that no triangle is flat.
      const from = rim.findIndex((corner) => split.includes(corner));
      const around = [...rim.slice(from), ...rim.slice(0, from)];
      for (let k = 1; k + 1 < around.length; k += 1) {
        const triangle = [around[0]!, around[k]!, around[k + 1]!];
        if (k === 1) triangle.forEach((corner, n) => (indices[i + n] = corner));
        else indices.push(...triangle);
      }
    }
    return shoreM;
  }

  mesh(): WaterSurfaceMesh {
    const shoreM = this.measureBanks();
    const blocks = [...this.boxes.values()].flatMap((box) => {
      const middle = [0, 1, 2].map((i) => (box[i]! + box[i + 3]!) / 2);
      const radius = Math.hypot(...middle.map((at, i) => box[i + 3]! - at));
      return [...middle, radius];
    });
    return {
      positions: Float32Array.from(this.positions),
      waves: Float32Array.from(this.waves),
      shoreM: Float32Array.from(shoreM),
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
  { frame, grid, box }: WaterSurfaceOptions,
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
  addOpenWater(surface, lattice, features, frame);
  surface.endOfBanks();
  addBasins(surface, features, frame, grid, box);
  return surface.mesh();
}

function addOpenWater(
  surface: Surface,
  lattice: Lattice,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const { xs, ys } = lattice;
  const width = xs.length - 1;
  const near = (points: readonly EnuPoint[]) => reaches(points, xs, ys);
  const bodiesOf = (feature: OsmFeature, isWater: boolean): Body[] =>
    (isWater ? enuPolygons : paintedPolygons)(feature, frame)
      .filter((polygon) => near(polygon[0]!))
      .map((polygon) => ({
        waves: isWater ? wavesOf(polygon) : 0,
        edges: edgesOf(polygon),
        isSea: false,
      }));
  const open = openWaterAmong(features).filter(
    // Its water stands in the basin, not on the ground.
    (feature) => !isFountainArea(feature),
  );
  const coast = coastOf(open, frame);
  const sea: Body = { waves: WATER_WAVES.sea, edges: coast, isSea: true };
  const mask = seaMask(coast, xs, ys);
  const waters = open
    .filter((feature) => feature.tags["natural"] !== "coastline")
    .flatMap((feature) => bodiesOf(feature, true));

  const cuts = new Map<number, CutSquare>();
  /** The longest waves of the water that holds a whole square; 0 is dry. */
  const covered = new Float32Array(width * (ys.length - 1));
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
      covered[at] = Math.max(covered[at]!, body.waves);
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
      if (body.waves === 0) covered[at] = 0;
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

/** A rectangle of squares, from its south-west post to its north-east one. */
interface Rectangle {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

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

/**
 * The squares that are water from edge to edge. Level ones are joined to
 * rectangles, inside a block each, so that a block's sphere stays small.
 */
function addWholeSquares(
  surface: Surface,
  lattice: Lattice,
  covered: Float32Array,
): void {
  const { xs, ys } = lattice;
  const width = xs.length - 1;
  for (let row = 0; row < ys.length - 1; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const waves = covered[row * width + col]!;
      if (waves === 0) continue;
      const taken = joinedFrom(lattice, covered, col, row);
      for (let r = taken.south; r < taken.north; r += 1) {
        covered.fill(0, r * width + taken.west, r * width + taken.east);
      }
      addRectangle(surface, lattice, taken, waves);
    }
  }
}

/** The largest rectangle of alike level water, first eastward, then north. */
function joinedFrom(
  lattice: Lattice,
  covered: Float32Array,
  col: number,
  row: number,
): Rectangle {
  const width = lattice.xs.length - 1;
  const height = lattice.ys.length - 1;
  const level = levelOf(lattice, col, row);
  let [east, north] = [col + 1, row + 1];
  const rectangle = () => ({ west: col, south: row, east, north });
  if (level === undefined) return rectangle();
  const waves = covered[row * width + col];
  const joins = (c: number, r: number) =>
    covered[r * width + c] === waves && levelOf(lattice, c, r) === level;
  const endOf = (at: number) => (Math.floor(at / BLOCK) + 1) * BLOCK;
  const lastCol = Math.min(width, endOf(col));
  const lastRow = Math.min(height, endOf(row));
  while (east < lastCol && joins(east, row)) east += 1;
  const rowJoins = (r: number): boolean => {
    for (let c = col; c < east; c += 1) if (!joins(c, r)) return false;
    return true;
  };
  while (north < lastRow && rowJoins(north)) north += 1;
  return rectangle();
}

function addRectangle(
  surface: Surface,
  { xs, ys, heightAt }: Lattice,
  { west, south, east, north }: Rectangle,
  waves: number,
): void {
  const vertex = (x: number, y: number, up: number) =>
    surface.vertex(x, y, up, waves, blockOf(west, south));
  const at = (c: number, r: number) => vertex(xs[c]!, ys[r]!, heightAt(c, r));
  if (east - west === 1 && north - south === 1) {
    const [sw, se] = [at(west, south), at(east, south)];
    const [ne, nw] = [at(east, north), at(west, north)];
    // Along the ground's own diagonal.
    surface.triangle(sw, se, ne);
    surface.triangle(sw, ne, nw);
    return;
  }
  // EVERY POST ON THE RIM is a corner, as it is one of the squares beside: a
  // long edge along several short ones leaves pixels open between them.
  const rim: number[] = [];
  for (let c = west; c < east; c += 1) rim.push(at(c, south));
  for (let r = south; r < north; r += 1) rim.push(at(east, r));
  for (let c = east; c > west; c -= 1) rim.push(at(c, north));
  for (let r = north; r > south; r -= 1) rim.push(at(west, r));
  const middle = vertex(
    (xs[west]! + xs[east]!) / 2,
    (ys[south]! + ys[north]!) / 2,
    heightAt(west, south),
  );
  rim.forEach((corner, k) => {
    surface.triangle(middle, corner, rim[(k + 1) % rim.length]!);
  });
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
  readonly waves: number;
  readonly isEast: boolean;
}

/** Where a line is crossed on the way east. */
interface Crossing {
  readonly x: number;
  readonly line: Edge;
}

/**
 * Notes a bank where the waves change from or to none. TWO PIECES OF ONE RIVER
 * share a line, and between them is no bank.
 */
function noteBank(
  banks: Crossing[],
  at: Crossing,
  waves: number,
  next: number,
): void {
  if (waves > 0 && next > 0) return;
  const last = banks.at(-1);
  const isSeam = waves === 0 && last !== undefined && at.x - last.x < SEAM_M;
  if (isSeam) banks.pop();
  else banks.push(at);
}

/** The part of a line between two heights. */
const cutTo = (line: Edge, low: number, high: number): Edge => [
  { x: xOn(line, low), y: low },
  { x: xOn(line, high), y: high },
];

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

/** The waves of the water the bodies leave open: 0 is dry. */
function wavesIn(bodies: ReadonlySet<Body>): number {
  let waves = 0;
  for (const body of bodies) {
    if (body.waves === 0) return 0;
    waves = Math.max(waves, body.waves);
  }
  return waves;
}

/** Lets the spans of a band go on from those below; returns the ones that end. */
function goOn(below: readonly Span[], spans: readonly Span[]): Span[] {
  return below.filter((ends) => {
    const next = spans.find(
      ({ left, right, waves }) =>
        left === ends.left && right === ends.right && waves === ends.waves,
    );
    if (next !== undefined) next.low = ends.low;
    return next === undefined;
  });
}

type Piece = CutSquare["pieces"][number];

/** The edges crossed on the west side between a post and a height, upward. */
function stepsUpWest(
  pieces: readonly Piece[],
  west: number,
  south: number,
  top: number,
): { readonly y: number; readonly body: Body; readonly isSea: boolean }[] {
  return pieces
    .flatMap(({ edge: [a, b], body }) => {
      if (a.x < west === b.x < west) return [];
      const y = a.y + ((west - a.x) / (b.x - a.x)) * (b.y - a.y);
      return y >= south && y < top ? [{ y, body, isSea: b.x < a.x }] : [];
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

/**
 * The water in a square some edge runs through: cut into bands between which
 * nothing begins, ends or crosses, each walked from west to east.
 */
function addCutSquare(
  surface: Surface,
  { xs, ys, heightAt }: Lattice,
  col: number,
  row: number,
  { from, pieces }: CutSquare,
): void {
  const isWater = (body: Body) => body.waves > 0;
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
  const add = ({ left, right, low, high, waves, isEast }: Span): void => {
    const vertex = (line: Edge, y: number): number => {
      const x = Math.min(east, Math.max(west, xOn(line, y)));
      const u = (x - west) / (east - west);
      const v = (y - south) / (north - south);
      const up = isEast
        ? sw + u * (se - sw) + v * (ne - se)
        : sw + v * (nw - sw) + u * (ne - nw);
      return surface.vertex(x, y, up, waves, block);
    };
    const isOpen = (y: number) => xOn(right, y) - xOn(left, y) > 1e-6;
    // A CORNER where the two lines meet is one vertex, not two.
    const [a, d] = [vertex(left, low), vertex(left, high)];
    const b = isOpen(low) ? vertex(right, low) : a;
    const c = isOpen(high) ? vertex(right, high) : d;
    if (b !== a) surface.triangle(a, b, c);
    if (c !== d) surface.triangle(a, c, d);
  };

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
    /** Steps over an edge; `isSea` is the sea's side of it. */
    const step = (body: Body, isSea: boolean): void => {
      if (body.isSea ? isSea : !now.has(body)) now.add(body);
      else now.delete(body);
    };
    // UP THE WEST SIDE first, from the post to this band.
    const climbed = stepsUpWest(pieces, west, south, middle);
    for (const { body, isSea } of climbed) step(body, isSea);

    const steps = stepsEast(pieces, west, east, middle);
    let left = westSide;
    let waves = wavesIn(now);
    let isEast = false;
    /** Where water begins or ends, from the west: in turns. */
    const banks: Crossing[] = [];
    const upTo = (line: Edge, next: number, nextIsEast: boolean): void => {
      if (waves > 0) {
        spans.push({ left, right: line, low, high, waves, isEast });
      }
      [left, waves, isEast] = [line, next, nextIsEast];
    };
    const turnX = xOn(diagonal, middle);
    for (const { x, line, body, isSea } of steps) {
      if (!isEast && x > turnX) upTo(diagonal, waves, true);
      step(body, isSea);
      const next = wavesIn(now);
      if (next === waves) continue;
      noteBank(banks, { x, line }, waves, next);
      upTo(line, next, isEast);
    }
    surface.addBanks(banks.map(({ line }) => cutTo(line, low, high)));
    if (!isEast) upTo(diagonal, waves, true);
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
        surface.vertex(x, y, up, WATER_WAVES.pond, block),
      )[0]!;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3);
        surface.triangle(first + a!, first + b!, first + c!);
      }
    }
  }
}
