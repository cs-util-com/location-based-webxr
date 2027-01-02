/**
 * The ways that something travels: mapped lines joined where one goes on into
 * the next, and read off every few metres with their heights.
 *
 * THE MAP SAYS WHERE, never how many: numbers are guessed by the caller.
 *
 * @see life-paths.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import type { EnuPoint } from "./enu.js";
import { seedOfId } from "./life-random.js";

/** The numbers per point of a path: east, up, minus north, side, lanes. */
export const LIFE_PATH_FIELDS = 5;

/** A way for one kind of traveller. Plain data: it crosses a worker boundary. */
export interface LifePath {
  /** Who travels here; the page looks it up among its kinds. */
  readonly kind: string;
  /**
   * {@link LIFE_PATH_FIELDS} numbers per point, at least two points. `side`:
   * how far the travellers of one direction keep from the line, metres;
   * `lanes`: how many lanes those have.
   */
  readonly points: Float32Array;
  readonly bothWays: boolean;
  /** Travellers per kilometre and direction by day. */
  readonly perKm: number;
  /** Metres per second. */
  readonly speed: number;
  /** Metres along the path where travellers wait a while, ascending. */
  readonly stops: readonly number[];
  readonly seed: number;
}

/** A mapped line, before it is joined. */
export interface PathPiece {
  readonly id: number;
  readonly tags: OsmTags;
  /** At least two points, no two alike in a row. */
  readonly line: readonly EnuPoint[];
  readonly oneWay: boolean;
  /** Height of what the line lies on, metres. */
  readonly heightAt: (place: EnuPoint) => number;
}

/** A piece as a path runs over it: along its line, or against it. */
export interface PathRun {
  readonly piece: PathPiece;
  readonly forward: boolean;
}

/** Two ends this close are one place: a twentieth of a metre. */
const endKey = ({ x, y }: EnuPoint): string =>
  `${Math.round(x * 20)},${Math.round(y * 20)}`;

const headingOf = (a: EnuPoint, b: EnuPoint): number =>
  Math.atan2(b.x - a.x, b.y - a.y);

const turnBetween = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const lengthOf = (line: readonly EnuPoint[]): number =>
  line
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p.x - line[i]!.x, p.y - line[i]!.y),
      0,
    );

const lineOf = ({ piece, forward }: PathRun): readonly EnuPoint[] =>
  forward ? piece.line : [...piece.line].reverse();

/**
 * Joins pieces that go on into each other, the straightest first, each used
 * once; a one-way piece is never run against its line.
 */
export function joinedPaths(
  pieces: readonly PathPiece[],
  {
    maxTurnRad,
    maxLengthM,
  }: { readonly maxTurnRad: number; readonly maxLengthM: number },
): PathRun[][] {
  const ends = new Map<string, PathRun[]>();
  for (const piece of pieces) {
    for (const forward of [true, false]) {
      const key = endKey(forward ? piece.line[0]! : piece.line.at(-1)!);
      const known = ends.get(key);
      if (known) known.push({ piece, forward });
      else ends.set(key, [{ piece, forward }]);
    }
  }
  const used = new Set<PathPiece>();
  /** The run that leaves `at` most nearly in the direction of `heading`. */
  const next = (
    at: EnuPoint,
    heading: number,
    isBefore: boolean,
  ): PathRun | undefined => {
    let best: PathRun | undefined;
    let least = maxTurnRad;
    for (const run of ends.get(endKey(at)) ?? []) {
      if (used.has(run.piece)) continue;
      // Before the path's start a piece is found at its end.
      if (run.piece.oneWay && run.forward === isBefore) continue;
      const line = lineOf(run);
      const turn = turnBetween(headingOf(line[0]!, line[1]!), heading);
      if (turn >= least) continue;
      least = turn;
      best = { piece: run.piece, forward: run.forward !== isBefore };
    }
    return best;
  };
  const paths: PathRun[][] = [];
  // BY ID, never by order of arrival: cells load in any order.
  for (const first of [...pieces].sort((a, b) => a.id - b.id)) {
    if (used.has(first)) continue;
    used.add(first);
    const path: PathRun[] = [{ piece: first, forward: true }];
    let length = lengthOf(first.line);
    for (const isBefore of [false, true]) {
      while (length <= maxLengthM) {
        const line = lineOf(isBefore ? path[0]! : path.at(-1)!);
        const [at, from] = isBefore
          ? [line[0]!, line[1]!]
          : [line.at(-1)!, line.at(-2)!];
        const run = next(at, headingOf(from, at), isBefore);
        if (run === undefined) break;
        used.add(run.piece);
        length += lengthOf(run.piece.line);
        if (isBefore) path.unshift(run);
        else path.push(run);
      }
    }
    paths.push(path);
  }
  return paths;
}

/** What travels on a joined path, and where it may go. */
export interface PathTravel {
  readonly kind: string;
  readonly perKm: number;
  readonly speed: number;
  /** Metres over what the path lies on. */
  readonly liftM: number;
  /** Metres a direction keeps from the line, and its lanes. */
  readonly sideOf: (piece: PathPiece) => readonly [side: number, lanes: number];
  /** Where they wait. */
  readonly stopsAt?: readonly EnuPoint[];
  /** The path is cut where this is false. Default: nowhere. */
  readonly isOpen?: (place: EnuPoint) => boolean;
  /** Shorter pieces are left out, metres. */
  readonly minM: number;
}

/** Two points of a path are never farther apart, metres. */
export const PATH_STEP_M = 6;
/** So near to the path a stop is one of its own, metres. */
const STOP_REACH_M = 5;
/** Two stops of one path keep this distance, metres. */
const STOP_APART_M = 60;

/** The paths of one joined line: several where it is cut, none when short. */
export function lifePaths(
  runs: readonly PathRun[],
  travel: PathTravel,
): LifePath[] {
  const paths: LifePath[] = [];
  const bothWays = !runs.some(({ piece }) => piece.oneWay);
  const seed = Math.min(...runs.map(({ piece }) => seedOfId(piece.id)));
  let numbers: number[] = [];
  let stops: number[] = [];
  let last: EnuPoint | undefined;
  let length = 0;
  const close = (): void => {
    if (length >= travel.minM && numbers.length >= 2 * LIFE_PATH_FIELDS) {
      paths.push({
        kind: travel.kind,
        points: Float32Array.from(numbers),
        bothWays,
        perKm: travel.perKm,
        speed: travel.speed,
        stops,
        seed: seed + paths.length * 7919,
      });
    }
    [numbers, stops, last, length] = [[], [], undefined, 0];
  };
  for (const run of runs) {
    const line = lineOf(run);
    const [side, lanes] = travel.sideOf(run.piece);
    for (const place of inSteps(line)) {
      if (travel.isOpen?.(place) === false) {
        close();
        continue;
      }
      const step =
        last === undefined ? 0 : Math.hypot(place.x - last.x, place.y - last.y);
      // The next piece begins where this one ends.
      if (last !== undefined && step < 0.05) continue;
      length += step;
      for (const stop of travel.stopsAt ?? []) {
        if (Math.hypot(stop.x - place.x, stop.y - place.y) > STOP_REACH_M)
          continue;
        if (stops.every((known) => length - known > STOP_APART_M))
          stops.push(length);
      }
      const up = run.piece.heightAt(place);
      numbers.push(
        place.x,
        (Number.isFinite(up) ? up : 0) + travel.liftM,
        -place.y,
        side,
        lanes,
      );
      last = place;
    }
  }
  close();
  return paths;
}

/** The points of a line with others between them, {@link PATH_STEP_M} apart. */
function inSteps(line: readonly EnuPoint[]): EnuPoint[] {
  const points = [line[0]!];
  for (let k = 1; k < line.length; k += 1) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const count = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / PATH_STEP_M),
    );
    for (let i = 1; i <= count; i += 1) {
      points.push({
        x: a.x + ((b.x - a.x) * i) / count,
        y: a.y + ((b.y - a.y) * i) / count,
      });
    }
  }
  return points;
}
