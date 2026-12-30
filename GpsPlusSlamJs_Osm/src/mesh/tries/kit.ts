/**
 * What every trial of street things shares: the streets, tracks and houses of
 * a build as lines and rings that can be asked for the nearest one, simple
 * solids, and a list of placed models that a page draws as instances.
 *
 * TRIALS ONLY: each is off without its key in `?try=`.
 *
 * @see index.ts.md
 */
import type { LatLng, OsmFeature, OsmTags } from "../../model/osm-feature.js";
import { isBelowSurface } from "../../model/below-surface.js";
import { containsPoint } from "../../spatial/point-in-ring.js";
import { isBuilding } from "../building-heights.js";
import type { EnuFrame, EnuPoint } from "../enu.js";
import type { Rgb } from "../feature-colours.js";
import type { GroundHeights } from "../ground-for.js";
import { enuPolygons, type EnuBox } from "../ground-tint.js";
import { junctionsOf, roadsOf, type Road } from "../lane-lines.js";
import {
  isInBox,
  NearDetailBuilder,
  type NearDetailMesh,
  type Point3,
} from "../near-details.js";
import { mixedUnit } from "../stable-jitter.js";
import { triangulate } from "../triangulate.js";

/** One model and all the places it stands at. */
export interface PropKind {
  readonly name: string;
  readonly mesh: NearDetailMesh;
  readonly reachM: number;
  /** East, up, minus north, turn about the vertical, and three sizes. */
  readonly places: Float32Array;
  /** The colour of what is white in the model, three bytes a place. */
  readonly tints: Uint8Array;
}
export const PROP_FIELDS = 7;

export type Way = OsmFeature & { type: "way" };
export type Node = OsmFeature & { type: "node" };

/** A line in a grid of 32 m cells. */
interface Segment<T> {
  readonly a: EnuPoint;
  readonly b: EnuPoint;
  readonly of: T;
}
export interface Near<T> {
  readonly d: number;
  /** The nearest point of the line, and the line's direction there. */
  readonly p: EnuPoint;
  readonly dir: EnuPoint;
  readonly of: T;
}
const CELL_M = 32;
export class Lines<T> {
  private readonly cells = new Map<string, Segment<T>[]>();
  add(points: readonly EnuPoint[], of: T): void {
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const seg = { a, b, of };
      const c = (v: number): number => Math.floor(v / CELL_M);
      for (let x = c(Math.min(a.x, b.x)); x <= c(Math.max(a.x, b.x)); x += 1) {
        for (
          let y = c(Math.min(a.y, b.y));
          y <= c(Math.max(a.y, b.y));
          y += 1
        ) {
          const key = `${x},${y}`;
          const list = this.cells.get(key);
          if (list === undefined) this.cells.set(key, [seg]);
          else list.push(seg);
        }
      }
    }
  }
  /** Every line within `maxM` (at most a cell), nearest first. */
  all(p: EnuPoint, maxM: number): Near<T>[] {
    const best = new Map<T, Near<T>>();
    const c = (v: number): number => Math.floor(v / CELL_M);
    for (let x = c(p.x - maxM); x <= c(p.x + maxM); x += 1) {
      for (let y = c(p.y - maxM); y <= c(p.y + maxM); y += 1) {
        for (const { a, b, of } of this.cells.get(`${x},${y}`) ?? []) {
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const len = Math.hypot(dx, dy);
          if (len < 1e-6) continue;
          const t = Math.min(
            1,
            Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len / len),
          );
          const q = { x: a.x + dx * t, y: a.y + dy * t };
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d > maxM || (best.get(of)?.d ?? Infinity) <= d) continue;
          best.set(of, { d, p: q, dir: { x: dx / len, y: dy / len }, of });
        }
      }
    }
    return [...best.values()].sort((m, n) => m.d - n.d);
  }
}

export interface Placed {
  readonly tint?: Rgb;
  readonly size?: readonly [x: number, y: number, z: number];
  /** Over the ground, metres. */
  readonly up?: number;
}

/** Where a model's front (its north) looks along `d`. */
export const yawOf = (d: EnuPoint): number => -Math.atan2(d.x, d.y);

export const left = (d: EnuPoint): EnuPoint => ({ x: -d.y, y: d.x });
export const step = (p: EnuPoint, d: EnuPoint, m: number): EnuPoint => ({
  x: p.x + d.x * m,
  y: p.y + d.y * m,
});

export interface TryOptions extends GroundHeights {
  readonly frame: EnuFrame;
  readonly box: EnuBox;
  readonly roadLiftM: number;
  readonly line: Rgb;
}

export class TryKit {
  readonly roads: readonly Road[];
  readonly ways: readonly Way[];
  readonly nodes: readonly Node[];
  readonly junctions: Map<string, number>;
  /** The nodes people cross a street at. */
  readonly crossings: ReadonlySet<string>;
  /** Every carriageway, for "does it stand on a street". */
  readonly streets = new Lines<Road>();
  private readonly houses = new Map<string, EnuPoint[][]>();
  private readonly kinds = new Map<
    string,
    { mesh: NearDetailMesh; reachM: number; places: number[]; tints: number[] }
  >();
  private readonly taken = new Map<string, EnuPoint[]>();

  readonly out: NearDetailBuilder;
  readonly features: readonly OsmFeature[];
  readonly options: TryOptions;

  constructor(
    out: NearDetailBuilder,
    features: readonly OsmFeature[],
    options: TryOptions,
  ) {
    this.out = out;
    this.features = features;
    this.options = options;
    const { frame } = options;
    this.ways = features.filter((f): f is Way => f.type === "way");
    this.nodes = features.filter(
      (f): f is Node => f.type === "node" && !isBelowSurface(f),
    );
    this.roads = roadsOf(features, frame).filter(
      ({ feature }) => !isBelowSurface(feature),
    );
    this.junctions = junctionsOf(this.roads);
    this.crossings = new Set(
      this.nodes
        .filter(({ tags }) => tags["highway"] === "crossing")
        .map(
          ({ position: { lat, lng } }) => `${lat.toFixed(7)},${lng.toFixed(7)}`,
        ),
    );
    for (const road of this.roads) this.streets.add(road.points, road);
    for (const feature of features) {
      if (!isBuilding(feature) || feature.type === "node") continue;
      for (const [ring] of enuPolygons(feature, frame)) {
        if (ring === undefined) continue;
        const c = (v: number): number => Math.floor(v / CELL_M);
        const xs = ring.map((p) => p.x);
        const ys = ring.map((p) => p.y);
        for (let x = c(Math.min(...xs)); x <= c(Math.max(...xs)); x += 1) {
          for (let y = c(Math.min(...ys)); y <= c(Math.max(...ys)); y += 1) {
            const list = this.houses.get(`${x},${y}`);
            if (list === undefined) this.houses.set(`${x},${y}`, [ring]);
            else list.push(ring);
          }
        }
      }
    }
  }

  enu(p: LatLng): EnuPoint {
    return this.options.frame.toEnu(p);
  }
  line(way: Way): EnuPoint[] {
    return way.geometry.map((p) => this.enu(p));
  }
  has(p: EnuPoint): boolean {
    return isInBox(this.options.box, p);
  }
  /** The ground as the streets are drawn on it. */
  h(p: EnuPoint): number {
    const { groundHeightM, frame, roadLiftM } = this.options;
    return (groundHeightM?.(frame.toLatLng(p)) || 0) + roadLiftM;
  }
  house(p: EnuPoint): EnuPoint[] | undefined {
    const c = (v: number): number => Math.floor(v / CELL_M);
    return this.houses
      .get(`${c(p.x)},${c(p.y)}`)
      ?.find((ring) => containsPoint(ring, p));
  }
  housesNear(p: EnuPoint): EnuPoint[][] {
    const c = (v: number): number => Math.floor(v / CELL_M);
    return this.houses.get(`${c(p.x)},${c(p.y)}`) ?? [];
  }
  /** Whether a carriageway covers `p`, with `marginM` beside it. */
  onStreet(p: EnuPoint, marginM = 0): boolean {
    return this.streets.all(p, 14).some((s) => s.d < s.of.widthM / 2 + marginM);
  }
  /** Claims a place of a group; false when another one is closer than `m`. */
  claim(group: string, p: EnuPoint, m: number): boolean {
    const c = (v: number): number => Math.floor(v / m);
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const near = this.taken.get(`${group},${c(p.x) + i},${c(p.y) + j}`);
        if (near?.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < m)) {
          return false;
        }
      }
    }
    const key = `${group},${c(p.x)},${c(p.y)}`;
    this.taken.set(key, [...(this.taken.get(key) ?? []), p]);
    return true;
  }

  private readonly mastCells = new Map<string, EnuPoint[]>();
  masts(p: EnuPoint): void {
    const key = `${Math.floor(p.x / 10)},${Math.floor(p.y / 10)}`;
    this.mastCells.set(key, [...(this.mastCells.get(key) ?? []), p]);
  }
  /** The nearest mast within `m` metres, at most 10. */
  nearMast(p: EnuPoint, m: number): EnuPoint | undefined {
    let best: EnuPoint | undefined;
    let least = m;
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        for (const q of this.mastCells.get(
          `${Math.floor(p.x / 10) + i},${Math.floor(p.y / 10) + j}`,
        ) ?? []) {
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d < least) [best, least] = [q, d];
        }
      }
    }
    return best;
  }

  /** Stands a model at `p`, its front along `facing`. */
  put(
    name: string,
    reachM: number,
    model: (b: NearDetailBuilder) => void,
    p: EnuPoint,
    facing: EnuPoint,
    { tint = 0xffffff, size = [1, 1, 1], up = 0 }: Placed = {},
  ): void {
    if (!this.has(p)) return;
    let kind = this.kinds.get(name);
    if (kind === undefined) {
      const b = new NearDetailBuilder();
      b.at({ x: 0, y: 0 }, reachM);
      model(b);
      kind = { mesh: b.build(), reachM, places: [], tints: [] };
      this.kinds.set(name, kind);
    }
    const h = this.h(p) + up;
    if (!Number.isFinite(p.x + p.y + h)) return;
    kind.places.push(p.x, h, -p.y, yawOf(facing), ...size);
    kind.tints.push((tint >> 16) & 255, (tint >> 8) & 255, tint & 255);
  }

  props(): PropKind[] {
    return [...this.kinds].map(([name, k]) => ({
      name,
      mesh: k.mesh,
      reachM: k.reachM,
      places: Float32Array.from(k.places),
      tints: Uint8Array.from(k.tints),
    }));
  }

  /** A flat patch over the ground, cut so that it follows it. */
  patch(
    rings: readonly (readonly EnuPoint[])[],
    rgb: Rgb,
    reachM: number,
    upM: number,
  ): void {
    const { vertices, indices } = triangulate(rings);
    const cut = (a: EnuPoint, b: EnuPoint, c: EnuPoint, depth: number) => {
      const side = (p: EnuPoint, q: EnuPoint) =>
        Math.hypot(p.x - q.x, p.y - q.y);
      const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
      const most = Math.max(ab, bc, ca);
      if (most > 14 && depth < 12) {
        const [p, q, r] =
          ab === most ? [a, b, c] : bc === most ? [b, c, a] : [c, a, b];
        const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        cut(p, m, r, depth + 1);
        cut(m, q, r, depth + 1);
        return;
      }
      const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
      const t = (ccw ? [a, b, c] : [a, c, b]).map((p) => ({
        ...p,
        h: this.h(p) + upM,
      }));
      this.out.at(a, reachM).face(t, rgb);
    };
    for (let i = 0; i + 2 < indices.length; i += 3) {
      cut(
        vertices[indices[i]!]!,
        vertices[indices[i + 1]!]!,
        vertices[indices[i + 2]!]!,
        0,
      );
    }
  }

  /** A strip along a line, from `t0` to `t1` left of it, on the ground. */
  strip(
    a: EnuPoint,
    b: EnuPoint,
    [t0, t1]: readonly [number, number],
    rgb: Rgb,
    reachM: number,
    upM: number,
    pieceM = 8,
  ): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.05) return;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const n = Math.max(1, Math.ceil(len / pieceM));
    const w = Math.max(1, Math.ceil((t1 - t0) / 12));
    const at = (s: number, t: number): Point3 => {
      const p = step(step(a, d, s), left(d), t);
      return { ...p, h: this.h(p) + upM };
    };
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < w; j += 1) {
        const [s0, s1] = [(len * i) / n, (len * (i + 1)) / n];
        const [u0, u1] = [
          t0 + ((t1 - t0) * j) / w,
          t0 + ((t1 - t0) * (j + 1)) / w,
        ];
        this.out
          .at(at(s0, u0), reachM)
          .face([at(s0, u0), at(s1, u0), at(s1, u1), at(s0, u1)], rgb);
      }
    }
  }

  /** A wire between two points, `sagM` lower in its middle. */
  wire(
    a: Point3,
    b: Point3,
    sagM: number,
    thickM: number,
    rgb: Rgb,
    reachM: number,
    pieces = sagM > 0 ? 6 : 1,
  ): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.01) return;
    const n = {
      x: (-(b.y - a.y) / len) * thickM * 0.5,
      y: ((b.x - a.x) / len) * thickM * 0.5,
    };
    const at = (k: number): Point3 => {
      const t = k / pieces;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        h: a.h + (b.h - a.h) * t - sagM * 4 * t * (1 - t),
      };
    };
    const half = thickM / 2;
    for (let k = 0; k < pieces; k += 1) {
      const [p, q] = [at(k), at(k + 1)];
      this.out.at(p, reachM);
      const top: Point3[] = [
        { x: p.x - n.x, y: p.y - n.y, h: p.h },
        { x: q.x - n.x, y: q.y - n.y, h: q.h },
        { x: q.x + n.x, y: q.y + n.y, h: q.h },
        { x: p.x + n.x, y: p.y + n.y, h: p.h },
      ];
      const side: Point3[] = [
        { ...p, h: p.h - half },
        { ...q, h: q.h - half },
        { ...q, h: q.h + half },
        { ...p, h: p.h + half },
      ];
      for (const f of [top, side]) {
        this.out.face(f, rgb);
        this.out.face([...f].reverse(), rgb);
      }
    }
  }
}

export const pick = <T>(list: readonly T[], key: string, salt: string): T =>
  list[Math.floor(mixedUnit(key, salt) * list.length)]!;

export const P = (x: number, y: number, h: number): Point3 => ({ x, y, h });
export const EAST: EnuPoint = { x: 1, y: 0 };
export const NORTH: EnuPoint = { x: 0, y: 1 };

/** A face and its back. */
export function both(
  b: NearDetailBuilder,
  f: readonly Point3[],
  rgb: Rgb,
): void {
  b.face(f, rgb);
  b.face([...f].reverse(), rgb);
}

/** A round post or drum: `r0` at its foot, `r1` at its top. */
export function drum(
  b: NearDetailBuilder,
  c: Point3,
  r0: number,
  r1: number,
  height: number,
  rgb: Rgb,
  n = 6,
  top = true,
): void {
  const at = (k: number, r: number, h: number): Point3 => {
    const a = (k * 2 * Math.PI) / n;
    return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, h: c.h + h };
  };
  for (let k = 0; k < n; k += 1) {
    b.face(
      r1 === 0
        ? [at(k, r0, 0), at(k + 1, r0, 0), at(k, 0, height)]
        : [
            at(k, r0, 0),
            at(k + 1, r0, 0),
            at(k + 1, r1, height),
            at(k, r1, height),
          ],
      rgb,
    );
  }
  if (top && r1 > 0) {
    b.face(
      Array.from({ length: n }, (_, k) => at(k, r1, height)),
      rgb,
    );
  }
}

/** A flat disc on an upright plane that looks north. */
export function shield(
  b: NearDetailBuilder,
  c: Point3,
  r: number,
  n: number,
  rgb: Rgb,
  turn = 0,
): void {
  b.face(
    Array.from({ length: n }, (_, k) => {
      const a = turn - (k * 2 * Math.PI) / n;
      return { x: c.x + Math.cos(a) * r, y: c.y, h: c.h + Math.sin(a) * r };
    }),
    rgb,
  );
}

/** A bar between two points, square, seen from every side but its ends. */
export function bar(
  b: NearDetailBuilder,
  p: Point3,
  q: Point3,
  w: number,
  rgb: Rgb,
): void {
  const d = [q.x - p.x, q.y - p.y, q.h - p.h] as const;
  const len = Math.hypot(...d);
  const flat = Math.hypot(d[0], d[1]);
  const u = flat < 1e-6 ? [1, 0, 0] : [-d[1] / flat, d[0] / flat, 0];
  const v = [
    (d[1] * u[2]! - d[2] * u[1]!) / len,
    (d[2] * u[0]! - d[0] * u[2]!) / len,
    (d[0] * u[1]! - d[1] * u[0]!) / len,
  ];
  const at = (o: Point3, s: number, t: number): Point3 => ({
    x: o.x + ((u[0]! * s + v[0]! * t) * w) / 2,
    y: o.y + ((u[1]! * s + v[1]! * t) * w) / 2,
    h: o.h + ((u[2]! * s + v[2]! * t) * w) / 2,
  });
  const ring = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  ring.forEach(([s, t], i) => {
    const [s1, t1] = ring[(i + 1) % 4]!;
    // Seen from outside whichever way the bar runs.
    b.face([at(p, s, t), at(p, s1, t1), at(q, s1, t1), at(q, s, t)], rgb);
  });
}

/** Whether traffic keeps left at a place: rough boxes round those countries. */
export function keepsLeft({ lat, lng }: LatLng): boolean {
  const boxes = [
    [49.8, 61, -11, 1.8], // Great Britain and Ireland
    [24, 46, 128.5, 146], // Japan
    [-48, -10, 112, 180], // Australia and New Zealand
    [5, 30, 68, 89.5], // India and its neighbours
    [-11, 20, 97.5, 106], // Thailand, Malaysia, Singapore
    [-11, 6, 106, 141], // Indonesia
    [22.1, 22.6, 113.8, 114.5], // Hong Kong
    [-35, -1, 26, 42], // the south and east of Africa
    [-35, -17, 16, 26],
    [-5, 4.5, 29.5, 42],
  ] as const;
  return boxes.some(([s, n, w, e]) => lat > s && lat < n && lng > w && lng < e);
}

export const isTrue = (tags: OsmTags, key: string): boolean =>
  tags[key] !== undefined && tags[key] !== "no";
