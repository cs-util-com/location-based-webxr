/**
 * What moves in a city, as lines and places: the lanes cars drive, the tracks
 * trains run on, the ways people walk, where boats lie, birds circle and cows
 * graze. Built once per city; the page puts models on it and moves them.
 *
 * THE MAP SAYS WHERE, never how many: numbers are guessed, and the same at
 * every visit because they are drawn from the place or the feature's id.
 *
 * @see city-life.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { toGeometry } from "../model/osm-geometry.js";
import { withBridgeDecks } from "./bridge-decks.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { groundFor, type HeightAt } from "./ground-for.js";
import type { EnuBox } from "./ground-tint.js";
import { isRailTrack } from "./rail-tracks.js";
import { dedupe, roadWidthM } from "./roads.js";

type Way = Extract<OsmFeature, { type: "way" }>;

export type LifeRouteKind =
  "car" | "tram" | "train" | "walk" | "bike" | "ferry" | "ship";

/** The numbers per point of a route: east, up, minus north, side, lanes. */
export const LIFE_ROUTE_FIELDS = 5;

export interface LifeRoute {
  readonly kind: LifeRouteKind;
  /**
   * {@link LIFE_ROUTE_FIELDS} numbers per point. `side`: how far the lanes of
   * one direction lie from the line, metres; `lanes`: how many those are.
   */
  readonly points: Float32Array;
  readonly bothWays: boolean;
  /** Things per kilometre and direction by day. */
  readonly perKm: number;
  /** Metres per second. */
  readonly speed: number;
  /** Metres along the line where trams and trains stop. */
  readonly stops: readonly number[];
  readonly seed: number;
}

/** East, up, minus north, heading (radians, 0 = north, clockwise), kind, seed. */
export const LIFE_SPOT_FIELDS = 6;

export interface CityLife {
  readonly routes: readonly LifeRoute[];
  /** Cars that stand: along kerbs and in car parks. */
  readonly parked: Float32Array;
  /** Boats that lie at a bank: kind 0 small, 1 sailing, 2 houseboat-long. */
  readonly moored: Float32Array;
  /** Sailing boats on open water: the heading field is their circle's radius. */
  readonly sailing: Float32Array;
  /** People who stand or sit: kind 0 standing. */
  readonly standing: Float32Array;
  /** Flocks: heading is the circle's radius; kind 0 gulls, 1 pigeons, 2 crows. */
  readonly flocks: Float32Array;
  /** Pigeons on the ground of squares; ducks (kind 1) on ponds. */
  readonly groundBirds: Float32Array;
  /** Animals on pastures: kind 0 cow, 1 sheep, 2 horse. */
  readonly grazing: Float32Array;
  /**
   * Flagpoles: heading the country as {@link flagCode}, kind the height.
   */
  readonly flags: Float32Array;
  /** The ISO code of the country, from the addresses; empty when none says. */
  readonly country: string;
  /** Wind turbines: heading unused, kind the height of the hub. */
  readonly turbines: Float32Array;
  readonly leftHand: boolean;
}

export interface CityLifeOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: HeightAt;
  readonly box: EnuBox;
  readonly roadLiftM: number;
  /** The exact water (`buildWaterSurface`), for what floats. */
  readonly water?: {
    readonly positions: Float32Array;
    readonly indices: Uint32Array;
  };
}

/** The buffers of a life, to be moved to the page. */
export const lifeBuffers = (life: CityLife): ArrayBufferLike[] => [
  ...life.routes.map(({ points }) => points.buffer),
  ...[
    life.parked,
    life.moored,
    life.sailing,
    life.standing,
    life.flocks,
    life.groundBirds,
    life.grazing,
    life.flags,
    life.turbines,
  ].map(({ buffer }) => buffer),
];

/** How far from the middle life is built, metres. */
const REACH_M = 1500;

const HOUSE = 1;
const WATER = 2;
const ROAD = 4;
const RAIL = 8;
/** A footway of the map: no car stands on it. */
const PATH = 16;
/** A bridge's outline or a paved area. */
const COVER = 64;
/** A car stands here: nobody walks through it. */
const CAR = 32;

/**
 * A country as a number, from its two letters: 0 for a flag of no country (a
 * firm's, a town's), -1 where nothing is mapped and it is that of the place.
 */
export const flagCode = (country: string): number =>
  /^[A-Z]{2}$/.test(country)
    ? (country.charCodeAt(0) - 64) * 32 + country.charCodeAt(1) - 64
    : 0;

/** A number in 0..1 from an integer, the same on every machine. */
export function lifeRandom(seed: number): number {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One byte of flags per square metre around the middle. */
class Raster {
  readonly size: number;
  readonly cells: Uint8Array;
  readonly minX: number;
  readonly minY: number;
  constructor(minX: number, minY: number, sideM: number) {
    this.minX = minX;
    this.minY = minY;
    this.size = Math.ceil(sideM);
    this.cells = new Uint8Array(this.size * this.size);
  }

  at(x: number, y: number): number {
    const i = Math.floor(x - this.minX);
    const j = Math.floor(y - this.minY);
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return 0;
    return this.cells[j * this.size + i]!;
  }

  has(x: number, y: number): boolean {
    const i = x - this.minX;
    const j = y - this.minY;
    return i >= 0 && j >= 0 && i < this.size && j < this.size;
  }

  /** Even-odd over all rings. */
  fill(rings: readonly (readonly EnuPoint[])[], flag: number): void {
    let low = Infinity;
    let high = -Infinity;
    for (const ring of rings) {
      for (const { y } of ring) {
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
    }
    const from = Math.max(0, Math.floor(low - this.minY));
    const to = Math.min(this.size - 1, Math.ceil(high - this.minY));
    const cuts: number[] = [];
    for (let j = from; j <= to; j += 1) {
      const y = this.minY + j + 0.5;
      cuts.length = 0;
      for (const ring of rings) {
        for (let k = 0, n = ring.length; k < n; k += 1) {
          const a = ring[k]!;
          const b = ring[(k + 1) % n]!;
          if (a.y > y === b.y > y) continue;
          cuts.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
      }
      cuts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const i0 = Math.max(0, Math.round(cuts[k]! - this.minX));
        const i1 = Math.min(this.size, Math.round(cuts[k + 1]! - this.minX));
        for (let i = i0; i < i1; i += 1) this.cells[j * this.size + i]! |= flag;
      }
    }
  }

  stroke(line: readonly EnuPoint[], halfM: number, flag: number): void {
    for (let k = 1; k < line.length; k += 1) {
      const a = line[k - 1]!;
      const b = line[k]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (-(b.y - a.y) / length) * halfM;
      const ny = ((b.x - a.x) / length) * halfM;
      this.fill(
        [
          [
            { x: a.x + nx, y: a.y + ny },
            { x: b.x + nx, y: b.y + ny },
            { x: b.x - nx, y: b.y - ny },
            { x: a.x - nx, y: a.y - ny },
          ],
        ],
        flag,
      );
    }
  }

  /** The share of points on a circle's disc that have `flag`. */
  share(x: number, y: number, radiusM: number, flag: number): number {
    let hits = 0;
    let count = 0;
    for (let a = -1; a <= 1.001; a += 0.25) {
      for (let b = -1; b <= 1.001; b += 0.25) {
        if (a * a + b * b > 1) continue;
        count += 1;
        if (this.at(x + a * radiusM, y + b * radiusM) & flag) hits += 1;
      }
    }
    return hits / count;
  }
}

/** Where traffic keeps left: boxes of south, west, north, east in degrees. */
const LEFT_HAND: readonly (readonly [number, number, number, number])[] = [
  [49.8, -10.7, 61, 1.8], // Britain and Ireland
  [35.7, 14.1, 36.1, 14.6], // Malta
  [34.5, 32.2, 35.7, 34.6], // Cyprus
  [30, 129, 45.6, 146], // Japan
  [24, 122.9, 30, 131.5], // its southern islands
  [6, 68, 27, 88.2], // India, Sri Lanka
  [27, 68, 35, 80], // Pakistan, northern India
  [20.6, 88, 26.7, 92.6], // Bangladesh
  [5.6, 97.4, 20.4, 105.6], // Thailand
  [-11, 95, 5.6, 119.3], // Malaysia, Singapore, western Indonesia
  [-11, 119.3, 2, 141], // eastern Indonesia
  [22.1, 113.8, 22.6, 114.5], // Hong Kong
  [-48, 112, -10, 180], // Australia, New Zealand
  [-35, 16, -17, 33], // southern Africa
  [-27, 30, -4.4, 41], // Mozambique, Tanzania
  [-5, 33.9, 4.6, 41.9], // Kenya
  [-1.5, 29.6, 4.2, 35], // Uganda
  [17.7, -78.4, 18.6, -76.1], // Jamaica
];

export const drivesLeft = ({ lat, lng }: LatLng): boolean =>
  LEFT_HAND.some(
    ([s, w, n, e]) => lat >= s && lat <= n && lng >= w && lng <= e,
  );

/** Cars per kilometre and direction, and how fast they go (m/s). */
const TRAFFIC: ReadonlyMap<string, readonly [perKm: number, speed: number]> =
  new Map([
    ["motorway", [24, 24]],
    ["trunk", [27, 16]],
    ["primary", [27, 12]],
    ["secondary", [22.5, 11]],
    ["tertiary", [15, 9.5]],
    ["motorway_link", [12, 14]],
    ["trunk_link", [12, 11]],
    ["primary_link", [12, 9]],
    ["secondary_link", [9, 9]],
    ["unclassified", [6, 8.5]],
    ["residential", [3.6, 7.5]],
  ]);

/** Streets along whose kerb cars stand where the map does not say. */
const KERB_GUESS: ReadonlyMap<string, number> = new Map([
  ["residential", 0.62],
  ["living_street", 0.3],
  ["unclassified", 0.4],
  ["tertiary", 0.35],
]);

interface Piece {
  readonly tags: OsmTags;
  readonly id: number;
  readonly line: readonly EnuPoint[];
  readonly heightAt: HeightAt | undefined;
  readonly oneWay: boolean;
}

const pointKey = ({ x, y }: EnuPoint): string =>
  `${Math.round(x * 20)},${Math.round(y * 20)}`;

const headingOf = (a: EnuPoint, b: EnuPoint): number =>
  Math.atan2(b.x - a.x, b.y - a.y);

const turnOf = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A piece run along its line, or against it. */
type Run = readonly [piece: Piece, forward: boolean];

/** Joins pieces that go on into each other, the straightest first. */
function chained(
  pieces: readonly Piece[],
  maxTurn: number,
  maxLengthM: number,
  /** Whether a piece serves every line that runs over it: a track does. */
  shared = false,
): Run[][] {
  const ends = new Map<string, { piece: Piece; atStart: boolean }[]>();
  for (const piece of pieces) {
    for (const atStart of [true, false]) {
      const key = pointKey(atStart ? piece.line[0]! : piece.line.at(-1)!);
      const known = ends.get(key);
      if (known) known.push({ piece, atStart });
      else ends.set(key, [{ piece, atStart }]);
    }
  }
  const used = new Set<Piece>();
  let own = new Set<Piece>();
  const out: Run[][] = [];
  const lengthOf = ({ line }: Piece): number =>
    line.reduce(
      (sum, p, i) =>
        i === 0
          ? 0
          : sum + Math.hypot(p.x - line[i - 1]!.x, p.y - line[i - 1]!.y),
      0,
    );
  /** The next run from a place with a heading; `back`: the one before it. */
  const next = (at: EnuPoint, heading: number, back: boolean) => {
    let best: Run | undefined;
    let least = maxTurn;
    for (const { piece, atStart } of ends.get(pointKey(at)) ?? []) {
      if ((shared ? own : used).has(piece)) continue;
      if (piece.oneWay && atStart === back) continue;
      const { line } = piece;
      const away = atStart
        ? headingOf(line[0]!, line[1]!)
        : headingOf(line.at(-1)!, line.at(-2)!);
      const turn = turnOf(away, heading);
      if (turn >= least) continue;
      least = turn;
      best = [piece, back ? !atStart : atStart];
    }
    return best;
  };
  for (const first of [...pieces].sort((a, b) => a.id - b.id)) {
    if (used.has(first)) continue;
    used.add(first);
    own = new Set([first]);
    const chain: Run[] = [[first, true]];
    let length = lengthOf(first);
    for (const back of [false, true]) {
      for (;;) {
        if (length > maxLengthM) break;
        const [piece, forward] = back ? chain[0]! : chain.at(-1)!;
        const line = forward ? piece.line : [...piece.line].reverse();
        const [at, before] = back
          ? [line[0]!, line[1]!]
          : [line.at(-1)!, line.at(-2)!];
        const run = next(at, headingOf(before, at), back);
        if (run === undefined) break;
        used.add(run[0]);
        own.add(run[0]);
        length += lengthOf(run[0]);
        if (back) chain.unshift(run);
        else chain.push(run);
      }
    }
    out.push(chain);
  }
  return out;
}

class Spots {
  private readonly numbers: number[] = [];
  add(
    p: EnuPoint,
    up: number,
    heading: number,
    kind: number,
    seed: number,
  ): void {
    if (!Number.isFinite(p.x + p.y + up + heading)) return;
    this.numbers.push(p.x, up, -p.y, heading, kind, seed);
  }
  done(): Float32Array {
    return Float32Array.from(this.numbers);
  }
}

/** Walks a line and calls back every `stepM`. */
function along(
  line: readonly EnuPoint[],
  stepM: number,
  each: (p: EnuPoint, heading: number, s: number) => void,
): number {
  let s = 0;
  let due = stepM / 2;
  for (let k = 1; k < line.length; k += 1) {
    const a = line[k - 1]!;
    const b = line[k]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    while (due <= s + length && length > 0) {
      const t = (due - s) / length;
      each(
        { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        headingOf(a, b),
        due,
      );
      due += stepM;
    }
    s += length;
  }
  return s;
}

const beside = (p: EnuPoint, heading: number, right: number): EnuPoint => ({
  x: p.x + Math.cos(heading) * right,
  y: p.y - Math.sin(heading) * right,
});

const ahead = (p: EnuPoint, heading: number, by: number): EnuPoint => ({
  x: p.x + Math.sin(heading) * by,
  y: p.y + Math.cos(heading) * by,
});

function areaOf(ring: readonly EnuPoint[]): number {
  let sum = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    sum += a.x * b.y - b.x * a.y;
  });
  return Math.abs(sum) / 2;
}

/** Builds the life of `features`, every feature once. */
export function buildCityLife(
  features: readonly OsmFeature[],
  options: CityLifeOptions,
): CityLife {
  const { frame, box, roadLiftM } = options;
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  const raster = new Raster(midX - REACH_M, midY - REACH_M, 2 * REACH_M);
  const plain = {
    frame,
    ...(options.groundHeightM && { groundHeightM: options.groundHeightM }),
  };
  const ground = withBridgeDecks(plain, features);
  const groundAt = (p: EnuPoint): number =>
    options.groundHeightM?.(frame.toLatLng(p)) ?? 0;

  /** The rings of an area in ENU metres; none for what is not an area here. */
  const ringsOf = (feature: OsmFeature): EnuPoint[][] => {
    const result = toGeometry(feature);
    if (!result.ok) return [];
    const { geometry } = result;
    const polygons =
      geometry.kind === "polygon"
        ? [geometry.rings]
        : geometry.kind === "multipolygon"
          ? geometry.polygons
          : [];
    return polygons.flat().map((ring) => ring.map((p) => frame.toEnu(p)));
  };
  const middleOf = (feature: OsmFeature): EnuPoint | undefined => {
    if (feature.type === "node") return frame.toEnu(feature.position);
    const ring = ringsOf(feature)[0];
    if (ring === undefined || ring.length === 0) return undefined;
    const sum = ring.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }), {
      x: 0,
      y: 0,
    });
    return { x: sum.x / ring.length, y: sum.y / ring.length };
  };

  const roads: Piece[] = [];
  const tramWays: Piece[] = [];
  const trainWays: Piece[] = [];
  const yards: Piece[] = [];
  const footWays: Piece[] = [];
  const bikeWays: Piece[] = [];
  const ferries: Piece[] = [];
  const rivers: Piece[] = [];
  const stops: { readonly p: EnuPoint; readonly tram: boolean }[] = [];
  const junctions = new Map<string, number>();
  const kerbless = new Set<string>();
  /** Shops and places to eat, per square of 60 m: how busy a street is. */
  const busyCells = new Map<string, number>();
  const busyKey = (p: EnuPoint): string =>
    `${Math.floor(p.x / 60)},${Math.floor(p.y / 60)}`;
  const countries = new Map<string, number>();

  for (const feature of features) {
    const { tags } = feature;
    const country = tags["addr:country"];
    if (country !== undefined && /^[A-Z]{2}$/.test(country)) {
      countries.set(country, (countries.get(country) ?? 0) + 1);
    }
    if (
      tags["shop"] ??
      (/^(cafe|restaurant|bar|pub|fast_food|ice_cream|marketplace|theatre|cinema)$/.test(
        tags["amenity"] ?? "",
      ) ||
        tags["tourism"] === "attraction")
    ) {
      const p = middleOf(feature);
      if (p) busyCells.set(busyKey(p), (busyCells.get(busyKey(p)) ?? 0) + 1);
    }
    if (
      tags["building"] !== undefined &&
      tags["building"] !== "no" &&
      !isBelowSurface(feature)
    ) {
      if (tags["building"] !== "roof") raster.fill(ringsOf(feature), HOUSE);
      continue;
    }
    if (feature.type === "node") {
      const p = frame.toEnu(feature.position);
      if (
        tags["highway"] === "crossing" ||
        tags["highway"] === "traffic_signals"
      ) {
        kerbless.add(pointKey(p));
      }
      if (tags["railway"] === "tram_stop") stops.push({ p, tram: true });
      if (
        tags["railway"] === "stop" ||
        (tags["public_transport"] === "stop_position" &&
          tags["train"] === "yes")
      ) {
        stops.push({ p, tram: false });
      }
      continue;
    }
    if (feature.type !== "way" || feature.geometry.length < 2) continue;
    const way: Way = feature;
    if (isBelowSurface(way)) continue;
    const line = dedupe(way.geometry.map((p) => frame.toEnu(p)));
    if (line.length < 2) continue;
    if (!line.some((p) => raster.has(p.x, p.y))) continue;
    const piece = (oneWay: boolean): Piece => ({
      tags,
      id: way.id,
      line: tags["oneway"] === "-1" ? [...line].reverse() : line,
      heightAt: groundFor(way, ground),
      oneWay,
    });
    if (isRailTrack(way)) {
      raster.stroke(line, 1.5, RAIL);
      if (tags["railway"] === "tram")
        tramWays.push(piece(tags["oneway"] === "yes"));
      else if (tags["service"] !== undefined) yards.push(piece(false));
      else if (tags["railway"] !== "funicular") trainWays.push(piece(false));
      continue;
    }
    if (tags["route"] === "ferry") {
      ferries.push(piece(false));
      continue;
    }
    if (tags["waterway"] === "river" || tags["waterway"] === "canal") {
      rivers.push(piece(false));
      continue;
    }
    // What a bridge or a paved square covers is no open water.
    if (
      tags["man_made"] === "bridge" ||
      tags["area:highway"] !== undefined ||
      (tags["highway"] !== undefined && tags["area"] === "yes")
    ) {
      raster.fill(ringsOf(way), COVER);
    }
    const highway = tags["highway"];
    if (highway === undefined || tags["area"] === "yes") continue;
    const oneWay =
      tags["oneway"] === "yes" ||
      tags["oneway"] === "-1" ||
      tags["junction"] === "roundabout" ||
      (highway === "motorway" && tags["oneway"] !== "no");
    if (TRAFFIC.has(highway) || highway === "living_street") {
      roads.push(piece(oneWay));
      raster.stroke(line, roadWidthM(tags) / 2, ROAD);
      line.forEach((p, i) => {
        const key = pointKey(p);
        const arms = i === 0 || i === line.length - 1 ? 1 : 2;
        junctions.set(key, (junctions.get(key) ?? 0) + arms);
      });
    } else if (highway === "cycleway") {
      bikeWays.push(piece(tags["oneway"] === "yes"));
    } else if (
      /^(footway|pedestrian|path)$/.test(highway) &&
      tags["footway"] !== "crossing" &&
      tags["indoor"] !== "yes" &&
      !/^(no|private)$/.test(tags["access"] ?? "")
    ) {
      footWays.push(piece(false));
      raster.stroke(line, 1, PATH);
    }
  }

  // THE EXACT WATER, the sea included: no list of tags is copied here.
  if (options.water) {
    const { positions, indices } = options.water;
    for (let t = 0; t < indices.length; t += 3) {
      raster.fill(
        [
          [0, 1, 2].map((k) => ({
            x: positions[indices[t + k]! * 3]!,
            y: -positions[indices[t + k]! * 3 + 2]!,
          })),
        ],
        WATER,
      );
    }
  }

  const busyAt = (p: EnuPoint): number => {
    let sum = 0;
    for (const dx of [-60, 0, 60]) {
      for (const dy of [-60, 0, 60]) {
        sum += busyCells.get(busyKey({ x: p.x + dx, y: p.y + dy })) ?? 0;
      }
    }
    return Math.min(1, sum / 28);
  };

  const routes: LifeRoute[] = [];
  /** The points of a chain, closer than 6 m, cut to the raster. */
  const route = (
    chain: readonly Run[],
    of: {
      readonly kind: LifeRouteKind;
      readonly perKm: number;
      readonly speed: number;
      readonly liftM: number;
      readonly sideOf: (piece: Piece) => readonly [side: number, lanes: number];
      readonly stopsAt?: readonly EnuPoint[];
      readonly goesOn?: (p: EnuPoint) => boolean;
      readonly minM?: number;
    },
  ): void => {
    const bothWays = !chain.some(([piece]) => piece.oneWay);
    let numbers: number[] = [];
    let last: EnuPoint | undefined;
    let length = 0;
    let marks: number[] = [];
    let part = 0;
    const close = (): void => {
      if (length >= (of.minM ?? 25)) {
        routes.push({
          kind: of.kind,
          points: Float32Array.from(numbers),
          bothWays,
          perKm: of.perKm,
          speed: of.speed,
          stops: marks.sort((a, b) => a - b),
          seed: (chain[0]![0].id % 1_000_003) + part * 7919,
        });
        part += 1;
      }
      numbers = [];
      marks = [];
      last = undefined;
      length = 0;
    };
    for (const [piece, forward] of chain) {
      const line = forward ? piece.line : [...piece.line].reverse();
      const [side, lanes] = of.sideOf(piece);
      const heightAt = piece.heightAt;
      for (let k = 0; k < line.length; k += 1) {
        const b = line[k]!;
        const a = k === 0 ? b : line[k - 1]!;
        const count = Math.max(
          1,
          Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6),
        );
        for (let i = k === 0 ? count : 1; i <= count; i += 1) {
          const p = {
            x: a.x + ((b.x - a.x) * i) / count,
            y: a.y + ((b.y - a.y) * i) / count,
          };
          if (!raster.has(p.x, p.y) || of.goesOn?.(p) === false) {
            close();
            continue;
          }
          if (last !== undefined) {
            const step = Math.hypot(p.x - last.x, p.y - last.y);
            if (step < 0.05) continue;
            length += step;
          }
          for (const stop of of.stopsAt ?? []) {
            if (Math.hypot(stop.x - p.x, stop.y - p.y) > 5) continue;
            if (marks.every((mark) => Math.abs(mark - length) > 60)) {
              marks.push(length);
            }
          }
          const up = heightAt?.(frame.toLatLng(p)) ?? 0;
          numbers.push(
            p.x,
            (Number.isFinite(up) ? up : 0) + of.liftM,
            -p.y,
            side,
            lanes,
          );
          last = p;
        }
      }
    }
    close();
  };

  // Trams and trains.
  for (const chain of chained(tramWays, 0.7, 5000, true)) {
    route(chain, {
      kind: "tram",
      perKm: 1.5,
      speed: 9,
      liftM: roadLiftM + 0.06,
      sideOf: () => [0, 1],
      stopsAt: stops.filter(({ tram }) => tram).map(({ p }) => p),
      minM: 90,
    });
  }
  for (const chain of chained(trainWays, 0.3, 8000, true)) {
    route(chain, {
      kind: "train",
      perKm: 0.7,
      speed: 17,
      liftM: roadLiftM + 0.1,
      sideOf: () => [0, 1],
      stopsAt: stops.filter(({ tram }) => !tram).map(({ p }) => p),
      minM: 160,
    });
  }
  for (const chain of chained(yards, 0.3, 700)) {
    if (lifeRandom(chain[0]![0].id) > 0.4) continue;
    route(chain, {
      kind: "train",
      perKm: -1,
      speed: 0,
      liftM: roadLiftM + 0.1,
      sideOf: () => [0, 1],
      minM: 110,
    });
  }

  // Cars, and bicycles on the same streets.
  const lanesOf = ({ tags, oneWay }: Piece): readonly [number, number] => {
    const width = roadWidthM(tags);
    const mapped = Number.parseInt(tags["lanes"] ?? "", 10);
    const total = mapped > 0 && mapped < 13 ? mapped : oneWay ? 1 : 2;
    return oneWay
      ? [0, total]
      : [Math.max(1.5, width / 4), Math.max(1, Math.floor(total / 2))];
  };
  const driven = roads.filter(({ tags }) => TRAFFIC.has(tags["highway"]!));
  for (const chain of chained(driven, 0.9, 2500)) {
    let perKm = 0;
    let speed = 0;
    for (const [piece] of chain) {
      const [n, v] = TRAFFIC.get(piece.tags["highway"]!)!;
      perKm += n / chain.length;
      speed += v / chain.length;
    }
    const all = chain.flatMap(([{ line }]) => line);
    // A TRAM DRIVES THROUGH CARS: few of them share its street.
    const onRails = all.filter((p) => raster.at(p.x, p.y) & RAIL).length;
    if (onRails > all.length * 0.2) perKm *= 0.4;
    route(chain, {
      kind: "car",
      perKm,
      speed,
      liftM: roadLiftM + 0.03,
      sideOf: lanesOf,
      minM: 60,
    });
  }
  const streetsWithBikes = driven.filter(({ tags }) =>
    Object.keys(tags).some((key) => key.startsWith("cycleway")),
  );
  for (const [pieces, own] of [
    [bikeWays, true],
    [streetsWithBikes, false],
  ] as const) {
    for (const chain of chained(pieces, 0.8, 1500)) {
      route(chain, {
        kind: "bike",
        perKm: own ? 7 : 5,
        speed: 4.6,
        liftM: roadLiftM + 0.03,
        sideOf: ({ tags }) => [own ? 0.7 : roadWidthM(tags) / 2 - 0.6, 1],
        minM: 40,
      });
    }
  }

  // Cars at the kerb.
  const parked = new Spots();
  const park = (
    p: EnuPoint,
    up: number,
    heading: number,
    kind: number,
    seed: number,
  ): void => {
    parked.add(p, up, heading, kind, seed);
    raster.stroke([ahead(p, heading, -2.4), ahead(p, heading, 2.4)], 1.2, CAR);
  };
  /** Whether a car fits: no house, no track, no water under it. */
  const fits = (p: EnuPoint, heading: number, blocked: number): boolean =>
    [-2.1, 0, 2.1].every((by) =>
      [-0.9, 0.9].every((side) => {
        const q = beside(ahead(p, heading, by), heading, side);
        return raster.has(q.x, q.y) && (raster.at(q.x, q.y) & blocked) === 0;
      }),
    );
  for (const { tags, line, id, heightAt } of roads) {
    if (tags["bridge"] !== undefined && tags["bridge"] !== "no") continue;
    const width = roadWidthM(tags);
    const guess = KERB_GUESS.get(tags["highway"]!) ?? 0;
    for (const side of ["left", "right"] as const) {
      const mapped = tags[`parking:${side}`] ?? tags["parking:both"];
      if (mapped === "no" || mapped === "separate") continue;
      const old = tags[`parking:lane:${side}`] ?? tags["parking:lane:both"];
      if (old !== undefined && /^no/.test(old)) continue;
      const known = mapped !== undefined || old !== undefined;
      let share = known ? 0.8 : guess;
      if (!known) {
        const middle = line[Math.floor(line.length / 2)]!;
        // A village has its cars in its yards: a town has them in the street.
        share *=
          Math.min(1, raster.share(middle.x, middle.y, 60, HOUSE) / 0.32) **
          1.5;
      }
      if (share <= 0) continue;
      const way =
        tags[`parking:${side}:orientation`] ??
        tags["parking:both:orientation"] ??
        old ??
        "parallel";
      const across =
        way === "perpendicular" ? Math.PI / 2 : way === "diagonal" ? 0.8 : 0;
      const sign = side === "right" ? 1 : -1;
      const outside = mapped === "street_side" || mapped === "on_kerb";
      const off = width / 2 + (outside ? 1.1 : 0.15) + (across > 0 ? 1.6 : 0);
      let k = 0;
      const clear: EnuPoint[] = line.filter(
        (p) =>
          (junctions.get(pointKey(p)) ?? 0) > 2 || kerbless.has(pointKey(p)),
      );
      along(line, across === 0 ? 5.9 : 2.7, (p, heading) => {
        k += 1;
        const seed = (id % 1_000_003) * 31 + k * 2 + (sign > 0 ? 1 : 0);
        if (lifeRandom(seed) > share) return;
        // Whole stretches stay empty: a gate, a bus stop.
        if (lifeRandom(Math.floor(k / 5) * 97 + (id % 9973)) < 0.16) return;
        if (clear.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 9)) return;
        const at = beside(p, heading, sign * off);
        const turned =
          heading +
          (sign > 0 || lifeRandom(seed + 5) < 0.2 ? 0 : Math.PI) +
          sign * across;
        if (!fits(at, turned, HOUSE | WATER | RAIL | PATH | CAR)) return;
        // Not on the lane of a street beside this one.
        const outer = beside(
          p,
          heading,
          sign * (off + (across > 0 ? 2.4 : 1.4)),
        );
        if (raster.at(outer.x, outer.y) & ROAD) return;
        const up = heightAt?.(frame.toLatLng(at)) ?? 0;
        park(at, up + roadLiftM, turned, 0, seed);
      });
    }
  }

  // Car parks: rows along the longest side.
  for (const feature of features) {
    const { tags, id } = feature;
    if (tags["amenity"] === "parking_space") {
      const ring = ringsOf(feature)[0];
      if (ring === undefined || lifeRandom(id % 1_000_003) > 0.66) continue;
      const area = areaOf(ring);
      const middle = middleOf(feature)!;
      if (area > 40 || !raster.has(middle.x, middle.y)) continue;
      const [a, b] = longest(ring);
      if (fits(middle, headingOf(a, b), HOUSE | WATER | CAR))
        park(
          middle,
          groundAt(middle) + roadLiftM,
          headingOf(a, b),
          0,
          id % 1_000_003,
        );
      continue;
    }
    if (
      tags["amenity"] !== "parking" ||
      /^(underground|multi-storey|rooftop|street_side|lane)$/.test(
        tags["parking"] ?? "",
      ) ||
      isBelowSurface(feature)
    )
      continue;
    const rings = ringsOf(feature);
    const outer = rings[0];
    if (outer === undefined || areaOf(outer) < 120) continue;
    const [a, b] = longest(outer);
    if (!raster.has(a.x, a.y)) continue;
    const heading = headingOf(a, b);
    const inside = (p: EnuPoint): boolean =>
      rings.filter((ring) => near(ring, p)).length % 2 === 1;
    const sideways = outer.some(
      (p) =>
        (p.x - a.x) * Math.cos(heading) - (p.y - a.y) * Math.sin(heading) > 2.6,
    )
      ? 1
      : -1;
    const reach = Math.max(
      ...outer.map((p) => Math.hypot(p.x - a.x, p.y - a.y)),
    );
    let row = 0;
    for (let v = 2.8; v < reach; v += row % 2 === 1 ? 5.2 : 11.2, row += 1) {
      for (let u = -reach; u < reach; u += 2.6) {
        const p = beside(ahead(a, heading, u), heading, sideways * v);
        const seed = (id % 1_000_003) * 23 + row * 409 + Math.round(u / 2.6);
        if (lifeRandom(seed) > 0.64) continue;
        const turned = heading + Math.PI / 2 + (row % 2 === 0 ? Math.PI : 0);
        const corners = [-2.4, 2.4].map((by) => ahead(p, turned, by));
        if (!corners.every(inside) || !fits(p, turned, HOUSE | WATER | CAR))
          continue;
        park(p, groundAt(p) + roadLiftM, turned, 0, seed);
      }
    }
  }

  // People: on footways, and on the pavements of streets with houses.
  const free = (p: EnuPoint): boolean =>
    (raster.at(p.x, p.y) & (HOUSE | ROAD | RAIL | CAR)) === 0;
  const perKmWalking = (chain: readonly Run[]): number => {
    const all = chain.flatMap(([{ line }]) => line);
    const p = all[Math.floor(all.length / 2)]!;
    const near = raster.share(p.x, p.y, 150, HOUSE);
    return 4 + 46 * busyAt(p) + 10 * Math.min(1, near * 4);
  };
  for (const chain of chained(footWays, 0.9, 700)) {
    route(chain, {
      kind: "walk",
      perKm: perKmWalking(chain),
      speed: 1.25,
      liftM: roadLiftM + 0.02,
      sideOf: ({ tags }) => [
        tags["highway"] === "pedestrian"
          ? Math.max(1, roadWidthM(tags) / 3)
          : 0.5,
        1,
      ],
      goesOn: free,
      minM: 15,
    });
  }
  for (const road of roads) {
    const { tags, line } = road;
    if (/^(motorway|trunk)/.test(tags["highway"]!)) continue;
    if (/^(no|none|separate)$/.test(tags["sidewalk"] ?? "")) continue;
    const middle = line[Math.floor(line.length / 2)]!;
    if (raster.share(middle.x, middle.y, 60, HOUSE) < 0.12) continue;
    for (const side of [-1, 1]) {
      const off = side * (roadWidthM(tags) / 2 + 2.2);
      const shifted = line.map((p, i) => {
        const a = line[Math.max(0, i - 1)]!;
        const b = line[Math.min(line.length - 1, i + 1)]!;
        return beside(p, headingOf(a, b), off);
      });
      const chain: Run[] = [[{ ...road, line: shifted, oneWay: false }, true]];
      route(chain, {
        kind: "walk",
        perKm: perKmWalking(chain) * 0.7,
        speed: 1.3,
        liftM: roadLiftM + 0.05,
        sideOf: () => [0.35, 1],
        goesOn: (p) => free(p) && (raster.at(p.x, p.y) & WATER) === 0,
        minM: 15,
      });
    }
  }

  const moored = new Spots();
  const sailing = new Spots();
  const standing = new Spots();
  const flocks = new Spots();
  const groundBirds = new Spots();
  const grazing = new Spots();
  const flags = new Spots();
  const turbines = new Spots();
  const inWater = (p: EnuPoint): boolean => (raster.at(p.x, p.y) & WATER) !== 0;
  /** Open sky over the water: no quay, bridge or jetty. */
  const isOpen = (p: EnuPoint): boolean =>
    (raster.at(p.x, p.y) & (WATER | HOUSE | ROAD | PATH | RAIL | COVER)) ===
    WATER;
  /** A boat along a bank: its middle and its corners float. */
  const floats = (
    p: EnuPoint,
    heading: number,
    half: number,
    wide: number,
  ): boolean =>
    [-half, 0, half].every((by) =>
      [-wide, wide].every((side) =>
        isOpen(beside(ahead(p, heading, by), heading, side)),
      ),
    );
  const boatPlaces: EnuPoint[] = [];
  const moor = (
    p: EnuPoint,
    heading: number,
    kind: number,
    seed: number,
  ): void => {
    const [half, wide] =
      kind === 2 ? [7.6, 2] : kind === 1 ? [4, 1.4] : [3, 1.2];
    if (!floats(p, heading, half, wide)) return;
    if (boatPlaces.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < half + 1.2))
      return;
    boatPlaces.push(p);
    moored.add(p, groundAt(p), heading, kind, seed);
  };
  const stepsAlong = (
    ring: readonly EnuPoint[],
    step: number,
    each: (p: EnuPoint, heading: number, k: number) => void,
  ): void => {
    let k = 0;
    along(ring, step, (p, heading) => each(p, heading, k++));
  };

  for (const feature of features) {
    const { tags } = feature;
    const { id } = feature;
    if (isBelowSurface(feature)) continue;
    if (tags["man_made"] === "pier" && feature.type === "way") {
      const line = feature.geometry.map((p) => frame.toEnu(p));
      if (!raster.has(line[0]!.x, line[0]!.y)) continue;
      const wide = Number.parseFloat(tags["width"] ?? "") || 2.4;
      for (const side of [-1, 1]) {
        stepsAlong(line, 4.2, (p, heading, k) => {
          const seed = (id % 1_000_003) * 13 + k * 2 + (side > 0 ? 1 : 0);
          if (lifeRandom(seed) > 0.62) return;
          const sails =
            lifeRandom((id % 1_000_003) + 3) < 0.45 &&
            lifeRandom(seed + 9) < 0.7;
          // Bow to the jetty, as in a marina, or along it.
          const bow = lifeRandom(id % 1_000_003) < 0.7;
          const at = beside(
            p,
            heading,
            side * (wide / 2 + (bow ? (sails ? 5 : 3.4) : 1.4)),
          );
          moor(
            at,
            bow ? heading + (side * Math.PI) / 2 : heading,
            sails ? 1 : 0,
            seed,
          );
        });
      }
      continue;
    }
    const isWater =
      tags["natural"] === "water" ||
      tags["waterway"] === "riverbank" ||
      tags["waterway"] === "dock";
    if (isWater) {
      const rings = ringsOf(feature);
      const area = rings[0] ? areaOf(rings[0]) : 0;
      const canal =
        tags["water"] === "canal" ||
        tags["waterway"] === "dock" ||
        tags["water"] === "harbour" ||
        rivers.some(
          ({ tags: t, line }) =>
            t["waterway"] === "canal" &&
            line.some((p) => rings[0] !== undefined && near(rings[0], p)),
        );
      const pond =
        area > 150 && area < 60_000 && !canal && tags["water"] !== "river";
      for (const ring of rings) {
        const closed = [...ring, ring[0]!];
        if (canal) {
          for (const side of [-1, 1]) {
            stepsAlong(closed, 7.2, (p, heading, k) => {
              const seed = (id % 1_000_003) * 17 + k * 2 + (side > 0 ? 1 : 0);
              // Boats lie in rows, with free bank between them.
              if (lifeRandom(Math.floor(k / 7) * 131 + (id % 9973)) < 0.4)
                return;
              if (lifeRandom(seed) > 0.75) return;
              const long = lifeRandom(seed + 3) < 0.12;
              moor(
                beside(p, heading, side * (long ? 2.4 : 1.5)),
                heading,
                long ? 2 : 0,
                seed,
              );
            });
          }
        } else if (pond) {
          for (const side of [-1, 1]) {
            stepsAlong(closed, 9, (p, heading, k) => {
              const seed = (id % 1_000_003) * 19 + k * 2 + (side > 0 ? 1 : 0);
              if (lifeRandom(Math.floor(k / 3) * 53 + (id % 9973)) > 0.4)
                return;
              const at = beside(p, heading, side * (2 + 5 * lifeRandom(seed)));
              if (!inWater(at)) return;
              groundBirds.add(
                at,
                groundAt(at),
                lifeRandom(seed + 1) * 6.28,
                1,
                seed,
              );
            });
          }
        }
      }
      continue;
    }
    const isSquare =
      tags["place"] === "square" ||
      (tags["highway"] === "pedestrian" && tags["area"] === "yes");
    const isPark = tags["leisure"] === "park";
    const isPasture =
      tags["meadow"] === "pasture" ||
      tags["landuse"] === "animal_keeping" ||
      tags["landuse"] === "meadow";
    if (isSquare || isPark || isPasture) {
      const rings = ringsOf(feature);
      const outer = rings[0];
      if (outer === undefined) continue;
      const area = areaOf(outer);
      const middle = middleOf(feature)!;
      if (!raster.has(middle.x, middle.y) || area < 300) continue;
      const xs = outer.map(({ x }) => x);
      const ys = outer.map(({ y }) => y);
      const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
      const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
      const seed = id % 1_000_003;
      /** A place in the area that nothing stands on. */
      const placeIn = (k: number): EnuPoint | undefined => {
        for (let t = 0; t < 8; t += 1) {
          const p = {
            x: x0 + w * lifeRandom(seed * 7 + k * 41 + t * 2),
            y: y0 + h * lifeRandom(seed * 11 + k * 43 + t * 2 + 1),
          };
          if (
            rings.filter((ring) => near(ring, p)).length % 2 === 1 &&
            (raster.at(p.x, p.y) & (HOUSE | ROAD | WATER | RAIL | CAR)) === 0
          )
            return p;
        }
        return undefined;
      };
      if (isPasture) {
        if (area < 3000) continue;
        const certain =
          tags["meadow"] === "pasture" ||
          tags["landuse"] === "animal_keeping" ||
          tags["livestock"] !== undefined;
        if (
          !certain &&
          (lifeRandom(seed) > 0.55 ||
            raster.share(middle.x, middle.y, 300, HOUSE) > 0.06)
        )
          continue;
        const kind =
          lifeRandom(seed + 1) < 0.7 ? 0 : lifeRandom(seed + 2) < 0.7 ? 1 : 2;
        const count = Math.min(
          kind === 1 ? 40 : 24,
          Math.ceil(area / (kind === 1 ? 500 : 900)),
        );
        const herd: EnuPoint[] = [];
        const hub = placeIn(999);
        for (let k = 0; k < count; k += 1) {
          // A HERD KEEPS TOGETHER: most of it stands around one place.
          const own = placeIn(k);
          if (own === undefined || hub === undefined) continue;
          const pull =
            lifeRandom(seed + k * 3) < 0.75
              ? Math.max(0, 1 - 45 / Math.hypot(own.x - hub.x, own.y - hub.y))
              : 0;
          const p = {
            x: own.x + (hub.x - own.x) * pull,
            y: own.y + (hub.y - own.y) * pull,
          };
          if (
            raster.at(p.x, p.y) !== 0 ||
            rings.filter((ring) => near(ring, p)).length % 2 === 0
          )
            continue;
          if (herd.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 3)) continue;
          herd.push(p);
          grazing.add(
            p,
            groundAt(p),
            1.2 +
              lifeRandom(seed + k * 5) * 2.4 +
              (lifeRandom(seed + k) < 0.4 ? Math.PI : 0),
            kind,
            seed + k,
          );
        }
        continue;
      }
      if (isSquare) {
        const people = Math.min(
          60,
          Math.round((area / 130) * (0.25 + busyAt(middle))),
        );
        for (let k = 0; k < people; k += 1) {
          const p = placeIn(k);
          if (p === undefined) continue;
          // In twos and threes, turned to each other.
          const size = 1 + Math.floor(lifeRandom(seed + k) * 3);
          for (let m = 0; m < size; m += 1) {
            const a = (m / size) * 6.28 + k;
            const at =
              size === 1
                ? p
                : { x: p.x + Math.sin(a) * 0.68, y: p.y + Math.cos(a) * 0.68 };
            standing.add(
              at,
              groundAt(at) + roadLiftM,
              size === 1 ? a : a + Math.PI,
              0,
              seed + k * 7 + m,
            );
          }
        }
        const hub = placeIn(500);
        if (hub !== undefined && area > 700) {
          flocks.add(
            middle,
            groundAt(middle),
            Math.min(45, Math.sqrt(area) / 2 + 8),
            1,
            seed,
          );
          for (let k = 0; k < 16; k += 1) {
            const p = {
              x: hub.x + (lifeRandom(seed + k * 3) - 0.5) * 7,
              y: hub.y + (lifeRandom(seed + k * 3 + 1) - 0.5) * 7,
            };
            groundBirds.add(
              p,
              groundAt(p) + roadLiftM,
              lifeRandom(k + seed) * 6.28,
              0,
              seed + k,
            );
          }
        }
      } else if (area > 4000) {
        flocks.add(middle, groundAt(middle), 40, 2, seed);
      }
      continue;
    }
    // NOT THE SMALL ONES on a roof or a tower: those are no mast of their own.
    const wind =
      tags["generator:source"] === "wind" &&
      tags["generator:type"] !== "vertical_axis" &&
      tags["min_height"] === undefined &&
      !/roof/.test(tags["generator:location"] ?? tags["location"] ?? "");
    if (wind) {
      const p = middleOf(feature);
      const hub =
        Number.parseFloat(tags["height:hub"] ?? tags["height"] ?? "") || 95;
      if (p && raster.has(p.x, p.y))
        turbines.add(p, groundAt(p), 0, Math.min(170, hub), id % 1_000_003);
    }
    if (tags["man_made"] === "flagpole" && feature.type === "node") {
      const p = frame.toEnu(feature.position);
      const height = Number.parseFloat(tags["height"] ?? "") || 8;
      const own = tags["country"] ?? tags["flag:country"];
      const national = /^(national|)$/.test(tags["flag:type"] ?? "");
      if (raster.has(p.x, p.y))
        flags.add(
          p,
          groundAt(p),
          own !== undefined ? flagCode(own) : national ? -1 : 0,
          Math.min(40, Math.max(3, height)),
          id % 1_000_003,
        );
    }
    if (tags["amenity"] === "townhall") {
      const p = middleOf(feature);
      if (p === undefined || !raster.has(p.x, p.y)) continue;
      // Three poles on the side of the street, a little off the wall.
      for (let r = 6; r < 70; r += 1.5) {
        let best: EnuPoint | undefined;
        for (let a = 0; a < 6.28 && best === undefined; a += 0.4) {
          const q = { x: p.x + Math.sin(a) * r, y: p.y + Math.cos(a) * r };
          const out = {
            x: p.x + Math.sin(a) * (r + 14),
            y: p.y + Math.cos(a) * (r + 14),
          };
          if (
            raster.at(q.x, q.y) === 0 &&
            raster.share(q.x, q.y, 3.5, HOUSE) === 0 &&
            raster.share(out.x, out.y, 8, ROAD) > 0
          )
            best = q;
        }
        if (best === undefined) continue;
        const heading = headingOf(p, best);
        for (const k of [-1, 0, 1]) {
          const q = beside(best, heading, k * 3.2);
          if (raster.at(q.x, q.y) === 0)
            flags.add(q, groundAt(q), -1, 9, (id % 1_000_003) + k);
        }
        break;
      }
    }
  }

  // Gulls over open water, sailing boats where there is room, ships on rivers.
  for (let x = -REACH_M + 100; x < REACH_M; x += 200) {
    for (let y = -REACH_M + 100; y < REACH_M; y += 200) {
      const p = { x: midX + x, y: midY + y };
      const seed =
        Math.round((frame.origin.lat + p.y / 111_000) * 20_000) * 7 +
        Math.round((frame.origin.lng + p.x / 111_000) * 20_000);
      const wet = raster.share(p.x, p.y, 110, WATER);
      if (wet > 0.12) flocks.add(p, groundAt(p), 45, 0, seed);
      if (wet > 0.97 && lifeRandom(seed) < 0.55)
        sailing.add(p, groundAt(p), 45 + 40 * lifeRandom(seed + 1), 1, seed);
    }
  }
  for (const chain of chained(ferries, 1.2, 5000)) {
    route(chain, {
      kind: "ferry",
      perKm: 0.35,
      speed: 5,
      liftM: 0,
      sideOf: () => [6, 1],
      goesOn: inWater,
      minM: 120,
    });
  }
  const wide = (p: EnuPoint): boolean =>
    raster.share(p.x, p.y, 11, WATER) > 0.92;
  for (const chain of chained(rivers, 1, 5000)) {
    const big = chain.some(([{ tags }]) => tags["waterway"] === "river");
    route(chain, {
      kind: "ship",
      perKm: big ? 2.2 : 3.5,
      speed: big ? 3.4 : 1.9,
      liftM: 0,
      sideOf: () => [big ? 7 : 2.6, 1],
      goesOn: big ? wide : (p) => raster.share(p.x, p.y, 5, WATER) > 0.85,
      minM: 90,
    });
  }

  const country = [...countries].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  return {
    routes,
    parked: parked.done(),
    moored: moored.done(),
    sailing: sailing.done(),
    standing: standing.done(),
    flocks: flocks.done(),
    groundBirds: groundBirds.done(),
    grazing: grazing.done(),
    flags: flags.done(),
    country,
    turbines: turbines.done(),
    leftHand: drivesLeft(frame.origin),
  };
}

/** Whether a point lies in a ring. */
function near(ring: readonly EnuPoint[], p: EnuPoint): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

function longest(ring: readonly EnuPoint[]): readonly [EnuPoint, EnuPoint] {
  let best: readonly [EnuPoint, EnuPoint] = [ring[0]!, ring[1]!];
  let most = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > most) [best, most] = [[a, b], length];
  });
  return best;
}
