/**
 * The upper side of an outline whose sides bend with the ground.
 *
 * `triangulate` looks at an outline from above and knows nothing of heights:
 * along a strip it joins a corner at one end to one at the other, straight
 * over every bend of the ground between them. Here an edge joins points that
 * are near each other, so the top bends where the sides do.
 *
 * @see draped-area.ts.md
 */

import type { EnuPoint } from "./enu.js";
import { triangulate, type TriangulationResult } from "./triangulate.js";

/** A triangle with less than this is none, square metres (twice the area). */
const NO_AREA_M2 = 1e-6;

/** A corner nearer than this to the line past it is none, metres. */
const ON_LINE_M = 0.001;

/** The sine by which two angles must pass 180 degrees: more than rounding. */
const EVEN = 1e-9;

/** More points than any outline has, so that two indices make one number. */
const STRIDE = 2 ** 26;

const doubleArea = (a: EnuPoint, b: EnuPoint, c: EnuPoint): number =>
  (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);

/** Sine and cosine of the angle at `at` between `a` and `b`. */
function angleAt(at: EnuPoint, a: EnuPoint, b: EnuPoint) {
  const [u, v] = [a, b].map((p) => ({ x: p.x - at.x, y: p.y - at.y })) as [
    EnuPoint,
    EnuPoint,
  ];
  const scale = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
  return {
    sin: Math.abs(u.x * v.y - u.y * v.x) / scale,
    cos: (u.x * v.x + u.y * v.y) / scale,
  };
}

type Side = readonly EnuPoint[];

/** Whether an outline runs straight on from side `a` into side `b`. */
function isStraightOn(a: Side, b: Side): boolean {
  const [from, at, to] = [a[0]!, b[0]!, b.at(-1)!];
  const ahead =
    (at.x - from.x) * (to.x - at.x) + (at.y - from.y) * (to.y - at.y);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return ahead > 0 && Math.abs(doubleArea(from, at, to)) < ON_LINE_M * length;
}

/** The sides from one real corner to the next, a straight one in one piece. */
function joined(sides: readonly Side[]): readonly Side[] {
  const start = sides.findIndex(
    (side, i) => !isStraightOn(sides.at(i - 1)!, side),
  );
  const found: EnuPoint[][] = [];
  for (const side of [...sides.slice(start), ...sides.slice(0, start)]) {
    const last = found.at(-1);
    if (last !== undefined && isStraightOn([last[0]!], side)) {
      // The point where they meet is in both, and `side` has the caller's.
      last.splice(-1, 1, ...side);
    } else {
      found.push([...side]);
    }
  }
  return found;
}

/** Triangles that know their neighbours. */
class Net {
  /** By an edge, counter-clockwise: the third corner of its triangle. */
  private readonly thirds = new Map<number, number>();
  /** Edges not looked at since a triangle beside them changed. */
  private readonly open: (readonly [number, number])[] = [];

  readonly points: EnuPoint[];

  constructor(points: readonly EnuPoint[]) {
    this.points = [...points];
  }

  private third(a: number, b: number): number | undefined {
    return this.thirds.get(a * STRIDE + b);
  }

  add(a: number, b: number, c: number): void {
    for (const [p, q, r] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ] as const) {
      this.thirds.set(p * STRIDE + q, r);
      this.open.push([p, q]);
    }
  }

  private remove(a: number, b: number, c: number): void {
    this.thirds.delete(a * STRIDE + b);
    this.thirds.delete(b * STRIDE + c);
    this.thirds.delete(c * STRIDE + a);
  }

  /** Puts `point` on the edge from `a` to `b`, if there is one; its index. */
  divide(a: number, b: number, point: EnuPoint): number {
    const sides = [
      [a, b, this.third(a, b)],
      [b, a, this.third(b, a)],
    ] as const;
    if (sides.every(([, , c]) => c === undefined)) return a;
    const m = this.points.push(point) - 1;
    for (const [p, q, c] of sides) {
      if (c === undefined) continue;
      this.remove(p, q, c);
      this.add(p, m, c);
      this.add(m, q, c);
    }
    return m;
  }

  /** Turns every edge inside whose two triangles have a better one. */
  tighten(): void {
    for (let edge = this.open.pop(); edge; edge = this.open.pop()) {
      const [a, b] = edge;
      const [c, d] = [this.third(a, b), this.third(b, a)];
      if (c === undefined || d === undefined || !this.isTurned(a, b, c, d)) {
        continue;
      }
      this.remove(a, b, c);
      this.remove(b, a, d);
      this.add(a, d, c);
      this.add(d, b, c);
    }
  }

  /**
   * Whether `c` to `d` is better than `a` to `b`: the rule of Delaunay, that
   * the two angles facing an edge are 180 degrees at most. It always ends.
   */
  private isTurned(a: number, b: number, c: number, d: number): boolean {
    const [from, to, left, right] = [a, b, c, d].map(
      (i) => this.points[i]!,
    ) as [EnuPoint, EnuPoint, EnuPoint, EnuPoint];
    const [one, other] = [angleAt(left, from, to), angleAt(right, from, to)];
    return (
      this.third(c, d) === undefined &&
      this.third(d, c) === undefined &&
      one.sin * other.cos + one.cos * other.sin < -EVEN &&
      doubleArea(from, right, left) > NO_AREA_M2 &&
      doubleArea(right, to, left) > NO_AREA_M2
    );
  }

  /** Each triangle once, from its lowest corner. */
  indices(): number[] {
    return [...this.thirds].flatMap(([edge, c]) => {
      const [a, b] = [Math.floor(edge / STRIDE), edge % STRIDE];
      return a < b && a < c ? [a, b, c] : [];
    });
  }
}

/**
 * The triangles of an area, counter-clockwise, as `triangulate` gives them.
 * `rings` holds the sides of the outline and of each hole: the points of a side
 * from one corner to the next, both included. The vertices are the very points
 * given, a corner the first point of its side.
 */
export function drapeArea(
  rings: readonly (readonly (readonly EnuPoint[])[])[],
): TriangulationResult {
  // WITHOUT THE BENDS: they lie on one line, and rounding makes some of them an
  // ear without an area, which `triangulate` drops, and the bend with it.
  const outlines = rings.map(joined);
  const flat = triangulate(outlines.map((sides) => sides.map(([a]) => a!)));
  // AN OUTLINE THAT CROSSES ITSELF has triangles over each other, and none of
  // them has one neighbour to turn an edge with.
  if (flat.forcedEars > 0) {
    return triangulate(
      rings.map((sides) => sides.flatMap((side) => side.slice(0, -1))),
    );
  }
  const net = new Net(flat.vertices);
  for (let i = 0; i + 2 < flat.indices.length; i += 3) {
    const [a, b, c] = flat.indices.slice(i, i + 3) as [number, number, number];
    net.add(a, b, c);
  }
  const indexOf = new Map(net.points.map((point, i) => [point, i]));
  for (const sides of outlines) {
    sides.forEach((side, s) => {
      let from = indexOf.get(side[0]!);
      const to = indexOf.get(sides[(s + 1) % sides.length]![0]!);
      if (from === undefined || to === undefined) return;
      for (const bend of side.slice(1, -1)) from = net.divide(from, to, bend);
    });
  }
  net.tighten();
  return { ...flat, vertices: net.points, indices: net.indices() };
}
