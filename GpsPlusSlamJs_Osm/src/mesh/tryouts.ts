/**
 * Trials of map data the city does not show yet, each behind its own name:
 * passages through houses, bridge cables, subway stairs, solar panels, masts
 * and flags, see-through fences with gates, murals, small street things.
 *
 * PROTOTYPES: built only when asked for, drawn near the camera in the one draw
 * of the near details.
 *
 * @see tryouts.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { barrierColour } from "./barrier-colours.js";
import { resolveBarrier } from "./barriers.js";
import { withBridgeDecks } from "./bridge-decks.js";
import { parseLengthMetres } from "./building-heights.js";
import { buildBuildings, type BuildingVolume } from "./buildings.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { facingYaws } from "./facing.js";
import type { Rgb } from "./feature-colours.js";
import { enuPolygons, type EnuBox } from "./ground-tint.js";
import {
  isInBox,
  shade,
  type NearDetailBuilder,
  type Point3,
} from "./near-details.js";
import { houseColour } from "./house-colours.js";
import { dedupe, isRoad, roadWidthM } from "./roads.js";
import { mixedUnit } from "./stable-jitter.js";
import { walkLine } from "./stair-steps.js";

/** The trials by the name a link gives them. */
export const TRYOUTS = [
  "passages",
  "cables",
  "metro",
  "solar",
  "masts",
  "fences",
  "murals",
  "things",
  "ropeways",
] as const;
export type Tryout = (typeof TRYOUTS)[number];

export interface TryoutOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  readonly box: EnuBox;
  readonly tries: readonly string[];
}

/** Everything a trial reads. */
interface Site {
  readonly out: NearDetailBuilder;
  readonly features: readonly OsmFeature[];
  readonly frame: EnuFrame;
  readonly box: EnuBox;
  readonly plain: Pick<TryoutOptions, "frame" | "groundHeightM">;
  readonly ground: (p: EnuPoint) => number;
  readonly houses: () => Houses;
}

const add = (a: EnuPoint, d: EnuPoint, m: number): EnuPoint => ({
  x: a.x + d.x * m,
  y: a.y + d.y * m,
});
const up = (p: EnuPoint, h: number): Point3 => ({ x: p.x, y: p.y, h });
const left = (d: EnuPoint): EnuPoint => ({ x: -d.y, y: d.x });
const between = (a: EnuPoint, b: EnuPoint): number =>
  Math.hypot(b.x - a.x, b.y - a.y);
const towards = (a: EnuPoint, b: EnuPoint): EnuPoint => {
  const m = between(a, b) || 1;
  return { x: (b.x - a.x) / m, y: (b.y - a.y) / m };
};
const clamp = (v: number, least: number, most: number): number =>
  Math.min(most, Math.max(least, v));
const middleOf = (ring: readonly EnuPoint[]): EnuPoint => ({
  x: ring.reduce((s, p) => s + p.x, 0) / ring.length,
  y: ring.reduce((s, p) => s + p.y, 0) / ring.length,
});
const isHighway = (tags: OsmTags): boolean => tags["highway"] !== undefined;

/** A face whose front looks along `front`, however its corners are given. */
function faceTo(
  out: NearDetailBuilder,
  corners: readonly Point3[],
  front: Point3,
  rgb: Rgb,
): void {
  const [a, b, c] = corners as [Point3, Point3, Point3];
  const u = [b.x - a.x, b.y - a.y, b.h - a.h] as const;
  const v = [c.x - a.x, c.y - a.y, c.h - a.h] as const;
  const dot =
    (u[1] * v[2] - u[2] * v[1]) * front.x +
    (u[2] * v[0] - u[0] * v[2]) * front.y +
    (u[0] * v[1] - u[1] * v[0]) * front.h;
  out.face(dot >= 0 ? corners : [...corners].reverse(), rgb);
}

/** A square bar from `a` to `b`, open at its ends. */
function bar(
  out: NearDetailBuilder,
  a: Point3,
  b: Point3,
  thick: number,
  rgb: Rgb,
): void {
  const flat = between(a, b);
  const s = flat < 1e-4 ? { x: 1, y: 0 } : left(towards(a, b));
  const length = Math.hypot(flat, b.h - a.h) || 1;
  const d = {
    x: (b.x - a.x) / length,
    y: (b.y - a.y) / length,
    h: (b.h - a.h) / length,
  };
  const w = {
    x: -d.h * s.y,
    y: d.h * s.x,
    h: d.x * s.y - d.y * s.x,
  };
  const r = thick / 2;
  const corner = (p: Point3, i: number, j: number): Point3 => ({
    x: p.x + (s.x * i + w.x * j) * r,
    y: p.y + (s.y * i + w.y * j) * r,
    h: p.h + w.h * j * r,
  });
  const ring = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  ring.forEach(([i, j], k) => {
    const [i1, j1] = ring[(k + 1) % 4]!;
    const [mi, mj] = [(i + i1) / 2, (j + j1) / 2];
    faceTo(
      out,
      [corner(a, i, j), corner(a, i1, j1), corner(b, i1, j1), corner(b, i, j)],
      { x: s.x * mi + w.x * mj, y: s.y * mi + w.y * mj, h: w.h * mj },
      rgb,
    );
  });
}

/** An upright round thing: its radii at heights over `base`, closed on top. */
function lathe(
  out: NearDetailBuilder,
  base: Point3,
  rings: readonly (readonly [radius: number, height: number])[],
  sides: number,
  rgb: (ring: number) => Rgb,
): void {
  const at = (k: number, [r, h]: readonly [number, number]): Point3 => {
    const a = (k / sides) * 2 * Math.PI;
    return {
      x: base.x + Math.cos(a) * r,
      y: base.y + Math.sin(a) * r,
      h: base.h + h,
    };
  };
  rings.slice(1).forEach((top, i) => {
    const foot = rings[i]!;
    for (let k = 0; k < sides; k += 1) {
      out.face(
        [at(k, foot), at(k + 1, foot), at(k + 1, top), at(k, top)],
        rgb(i),
      );
    }
  });
  const last = rings.at(-1)!;
  if (last[0] > 0.02) {
    out.face(
      Array.from({ length: sides }, (_, k) => at(k, last)),
      rgb(rings.length - 1),
    );
  }
}

/** The drawn buildings, asked by place. */
class Houses {
  private readonly cells = new Map<string, BuildingVolume[]>();
  /** The courtyards of a volume: rings inside its outer ones. */
  private readonly yards = new Map<string, readonly (readonly EnuPoint[])[]>();
  constructor(
    volumes: readonly BuildingVolume[],
    features: readonly OsmFeature[],
    frame: EnuFrame,
  ) {
    const drawn = new Set<string>(volumes.map((v) => v.feature));
    for (const f of features) {
      if (f.type !== "relation" || !drawn.has(featureKey(f))) continue;
      const holes = enuPolygons(f, frame).flatMap((rings) => rings.slice(1));
      if (holes.length > 0) this.yards.set(featureKey(f), holes);
    }
    for (const volume of volumes) {
      const all = volume.outerRings.flat();
      const xs = all.map((p) => Math.floor(p.x / 32));
      const ys = all.map((p) => Math.floor(p.y / 32));
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1) {
        for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1) {
          const key = `${x},${y}`;
          const cell = this.cells.get(key);
          if (cell === undefined) this.cells.set(key, [volume]);
          else cell.push(volume);
        }
      }
    }
  }
  /** Every ring a volume has a wall on. */
  ringsOf(v: BuildingVolume): readonly (readonly EnuPoint[])[] {
    return [...v.outerRings, ...(this.yards.get(v.feature) ?? [])];
  }
  /** Those whose box may reach `reachM` around `p`. */
  near(p: EnuPoint, reachM = 0): Set<BuildingVolume> {
    const found = new Set<BuildingVolume>();
    const cell = (v: number): number => Math.floor(v / 32);
    for (let x = cell(p.x - reachM); x <= cell(p.x + reachM); x += 1) {
      for (let y = cell(p.y - reachM); y <= cell(p.y + reachM); y += 1) {
        for (const v of this.cells.get(`${x},${y}`) ?? []) found.add(v);
      }
    }
    return found;
  }
  /** Those that stand on `p`, from below `underM` over their ground. */
  on(p: EnuPoint, underM = Infinity): BuildingVolume[] {
    return [...this.near(p)].filter(
      (v) =>
        v.heights.minHeightM < underM &&
        v.outerRings.some((ring) => containsPoint(ring, p)) &&
        !this.yards.get(v.feature)?.some((ring) => containsPoint(ring, p)),
    );
  }
  /** The highest roof over `p`. */
  roof(p: EnuPoint): number | undefined {
    let top: number | undefined;
    for (const { mesh } of this.on(p)) {
      const { positions: q, indices } = mesh;
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [
          indices[t]! * 3,
          indices[t + 1]! * 3,
          indices[t + 2]! * 3,
        ];
        const [ax, ay, bx, by, cx, cy] = [
          q[a]!,
          -q[a + 2]!,
          q[b]!,
          -q[b + 2]!,
          q[c]!,
          -q[c + 2]!,
        ];
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(area) < 1e-6) continue;
        const v = ((p.x - ax) * (cy - ay) - (cx - ax) * (p.y - ay)) / area;
        const w = ((bx - ax) * (p.y - ay) - (p.x - ax) * (by - ay)) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const h =
          q[a + 1]! + (q[b + 1]! - q[a + 1]!) * v + (q[c + 1]! - q[a + 1]!) * w;
        if (top === undefined || h > top) top = h;
      }
    }
    return top;
  }
  /** The nearest wall to `p` that a passer-by can see. */
  wall(p: EnuPoint, reachM: number): Wall | undefined {
    let best: Wall | undefined;
    let bestM = reachM;
    for (const volume of this.near(p, reachM)) {
      if (volume.heights.minHeightM > 1) continue;
      for (const ring of this.ringsOf(volume)) {
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length]!;
          const lengthM = between(a, b);
          if (lengthM < 1.5) return;
          const d = towards(a, b);
          const m = clamp((p.x - a.x) * d.x + (p.y - a.y) * d.y, 0, lengthM);
          const foot = add(a, d, m);
          const away = between(p, foot);
          if (away >= bestM) return;
          const out = [left(d), left({ x: -d.x, y: -d.y })].find(
            (n) => this.on(add(add(a, d, lengthM / 2), n, 0.7), 3).length === 0,
          );
          if (out === undefined) return;
          bestM = away;
          best = { a, d, lengthM, alongM: m, out, volume };
        });
      }
    }
    return best;
  }
}

interface Wall {
  readonly a: EnuPoint;
  readonly d: EnuPoint;
  readonly lengthM: number;
  readonly alongM: number;
  readonly out: EnuPoint;
  readonly volume: BuildingVolume;
}

/* ---------------------------------------------------------- passages */

const PASSAGE_REACH_M = 420;

/**
 * An arch where a way runs into a house and out of it. THE HOUSE IS NOT CUT:
 * the arch is painted on its wall with the depth of the passage drawn in.
 */
function addPassages(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const done: EnuPoint[] = [];
  for (const feature of features) {
    if (feature.type !== "way" || !isHighway(feature.tags)) continue;
    if (
      feature.tags["tunnel"] !== "building_passage" ||
      isBelowSurface(feature)
    )
      continue;
    const line = dedupe(feature.geometry.map((p) => frame.toEnu(p)));
    if (line.length < 2 || !isInBox(box, line[0]!)) continue;
    const houses = site.houses();
    const { lengthM } = walkLine(line);
    // A HAND'S BREADTH LONGER at both ends: they are mapped on the wall.
    const ends = [
      [add(line[0]!, towards(line[1]!, line[0]!), 0.8), ...line],
    ].map((l) => [
      ...l,
      add(l.at(-1)!, towards(l.at(-2)!, l.at(-1)!), 0.8),
    ])[0]!;
    ends.slice(1).forEach((b, i) => {
      const a = ends[i]!;
      const along = towards(a, b);
      const around = houses.near(
        { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        between(a, b) / 2 + 2,
      );
      for (const volume of around) {
        if (volume.heights.minHeightM > 1.5) continue;
        for (const ring of houses.ringsOf(volume)) {
          ring.forEach((p, k) => {
            const q = ring[(k + 1) % ring.length]!;
            const at = crossing(a, b, p, q);
            if (at === undefined) return;
            const d = towards(p, q);
            const front = [left(d), left({ x: -d.x, y: -d.y })].find(
              (n) => houses.on(add(at, n, 0.6), 3).length === 0,
            );
            if (front === undefined) return;
            if (houses.on(add(at, front, -0.6), 3).length === 0) return;
            if (Math.abs(front.x * along.x + front.y * along.y) < 0.35) return;
            if (done.some((o) => between(o, at) < 1.5)) return;
            const isWide =
              !/^(footway|path|steps|pedestrian|corridor|cycleway)$/.test(
                feature.tags["highway"]!,
              );
            const wide = clamp(roadWidthM(feature.tags) + 0.3, 2.2, 7);
            const room =
              2 *
                Math.min(
                  straightM(ring, k, -1, at),
                  straightM(ring, k, 1, at),
                ) -
              0.3;
            const width = Math.min(wide, room);
            const eave = volume.heights.eaveHeightM;
            const tagged = parseLengthMetres(feature.tags["maxheight"]);
            const height = Math.min(
              clamp(tagged ?? (isWide ? 4 : 3.1), 2.4, 6),
              eave - 0.5,
            );
            if (width < 1.2 || height < 2) return;
            done.push(at);
            addArch(out, up(at, ground(at)), d, front, width, height, lengthM);
          });
        }
      }
    });
  }
}

/**
 * How far the wall runs on straight from `at` on side `k` of a ring: the end
 * of a passage is mostly a corner of the ring itself.
 */
function straightM(
  ring: readonly EnuPoint[],
  k: number,
  way: 1 | -1,
  at: EnuPoint,
): number {
  const n = ring.length;
  const corner = (i: number): EnuPoint => ring[((i % n) + n) % n]!;
  const d = towards(corner(k), corner(k + 1));
  let i = way === 1 ? k + 1 : k;
  let far = between(at, corner(i));
  for (let turns = 0; turns < n; turns += 1) {
    const e = towards(corner(i), corner(i + way));
    if ((e.x * d.x + e.y * d.y) * way < 0.98) break;
    i += way;
    far = between(at, corner(i));
  }
  return far;
}

function crossing(
  a: EnuPoint,
  b: EnuPoint,
  p: EnuPoint,
  q: EnuPoint,
): EnuPoint | undefined {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, q.x - p.x, q.y - p.y];
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) < 1e-9) return undefined;
  const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / cross;
  const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / cross;
  return t < 0 || t > 1 || u < 0 || u > 1
    ? undefined
    : { x: a.x + rx * t, y: a.y + ry * t };
}

function addArch(
  out: NearDetailBuilder,
  foot: Point3,
  d: EnuPoint,
  front: EnuPoint,
  width: number,
  height: number,
  lengthM: number,
): void {
  out.at(foot, PASSAGE_REACH_M);
  const rise = Math.min(width * 0.38, height * 0.4);
  /** The outline from the left foot over the top to the right one. */
  const outline = (
    scale: number,
    lift: number,
    off: number,
    grow = 0,
  ): Point3[] => {
    const half = (width / 2) * scale + grow;
    const spring = (height - rise) * scale + lift;
    const points: [number, number][] = [[-half, lift === 0 ? -0.3 : lift]];
    for (let k = 0; k <= 10; k += 1) {
      const a = Math.PI * (1 - k / 10);
      points.push([
        Math.cos(a) * half,
        spring + Math.sin(a) * (rise * scale + grow),
      ]);
    }
    points.push([half, lift === 0 ? -0.3 : lift]);
    return points.map(([s, h]) =>
      up(add(add(foot, d, s), front, off), foot.h + h),
    );
  };
  const look = up(front, 0);
  const near = outline(1, 0, 0.07);
  const far = outline(
    clamp(6 / (6 + lengthM), 0.22, 0.62),
    height * 0.12,
    0.07,
  );
  const n = near.length;
  // THE INSIDE as the eye sees it from the front: floor, walls and vault run
  // to a small bright far end.
  for (let k = 0; k + 1 < n; k += 1) {
    const isWall = k === 0 || k === n - 2;
    faceTo(
      out,
      [near[k]!, near[k + 1]!, far[k + 1]!, far[k]!],
      look,
      isWall ? 0x4a443e : 0x37322e,
    );
  }
  faceTo(out, [near[0]!, near[n - 1]!, far[n - 1]!, far[0]!], look, 0x6b655d);
  faceTo(out, far, look, 0xb9bdb8);
  const rim = outline(1, 0, 0.12, 0.26);
  const inner = outline(1, 0, 0.12);
  for (let k = 0; k + 1 < n; k += 1) {
    faceTo(
      out,
      [inner[k]!, inner[k + 1]!, rim[k + 1]!, rim[k]!],
      look,
      k % 2 ? 0xc9bfae : 0xbdb3a2,
    );
  }
}

/* ------------------------------------------------------------ cables */

const CABLES_REACH_M = 1020;

function toSegmentM(p: EnuPoint, a: EnuPoint, b: EnuPoint): number {
  const d = towards(a, b);
  const m = clamp((p.x - a.x) * d.x + (p.y - a.y) * d.y, 0, between(a, b));
  return between(p, add(a, d, m));
}

/**
 * The line a bridge runs along with its reach and width. FROM ITS PYLONS where
 * there are two: an outline can hold a bent viaduct on land too.
 */
function axisOf(
  ring: readonly EnuPoint[],
  pylons: readonly EnuPoint[],
): {
  readonly c: EnuPoint;
  readonly d: EnuPoint;
  readonly half: number;
  readonly halfWide: number;
} {
  let area = 0;
  let round = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    area += (p.x * q.y - q.x * p.y) / 2;
    round += between(p, q);
  });
  const halfWide = Math.abs(area) / round;
  const c = pylons.length > 1 ? middleOf(pylons) : middleOf(ring);
  const [xx, yy, xy] = (pylons.length > 1 ? pylons : ring).reduce(
    ([a, b, e], p): [number, number, number] => [
      a + (p.x - c.x) ** 2,
      b + (p.y - c.y) ** 2,
      e + (p.x - c.x) * (p.y - c.y),
    ],
    [0, 0, 0] as [number, number, number],
  );
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const d = { x: Math.cos(angle), y: Math.sin(angle) };
  const along = ring
    .filter(
      (p) =>
        pylons.length < 2 ||
        Math.abs((p.x - c.x) * -d.y + (p.y - c.y) * d.x) < halfWide + 25,
    )
    .map((p) => (p.x - c.x) * d.x + (p.y - c.y) * d.y);
  const [least, most] = [Math.min(...along), Math.max(...along)];
  return {
    c: add(c, d, (least + most) / 2),
    d,
    half: (most - least) / 2,
    halfWide,
  };
}

function addCables(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const decks = withBridgeDecks(site.plain, features);
  const ringsOf = (f: OsmFeature): EnuPoint[][] =>
    enuPolygons(f, frame).map((r) => [...r[0]!]);
  const pylons = features.flatMap((f) => {
    const support = f.tags["bridge:support"];
    if (support !== "pylon" && !/pylon/.test(f.tags["man_made"] ?? ""))
      return [];
    const ring = f.type === "node" ? undefined : ringsOf(f)[0];
    const height = parseLengthMetres(f.tags["height"]);
    if (ring === undefined || height === undefined || height < 15) return [];
    return [
      {
        ring,
        height,
        at: middleOf(ring),
        rgb: houseColour(f.tags["building:colour"] ?? f.tags["colour"]),
      },
    ];
  });
  const outlines = features.filter(
    (f) => f.type !== "node" && f.tags["man_made"] === "bridge",
  );
  for (const bridge of outlines) {
    const structure = bridge.tags["bridge:structure"] ?? "";
    const ring = ringsOf(bridge).sort((a, b) => b.length - a.length)[0];
    if (ring === undefined || !ring.some((p) => isInBox(box, p))) continue;
    const beside = pylons.filter(
      (t) =>
        containsPoint(ring, t.at) ||
        ring.some(
          (a, i) => toSegmentM(t.at, a, ring[(i + 1) % ring.length]!) < 15,
        ),
    );
    const { c, d, half, halfWide } = axisOf(
      ring,
      beside.map((t) => t.at),
    );
    const s = left(d);
    const across = (p: EnuPoint): number =>
      (p.x - c.x) * s.x + (p.y - c.y) * s.y;
    const along = (p: EnuPoint): number =>
      (p.x - c.x) * d.x + (p.y - c.y) * d.y;
    const ways = features.filter(
      (f) =>
        f.type === "way" &&
        f.tags["bridge"] !== undefined &&
        (isHighway(f.tags) || f.tags["railway"] !== undefined) &&
        f.geometry.some((g) => containsPoint(ring, frame.toEnu(g))),
    );
    /** The height of the deck at a distance along the bridge. */
    const profile = ways
      .flatMap((way) => {
        if (way.type !== "way") return [];
        const heightAt = decks.heightFor?.(way);
        if (heightAt === undefined) return [];
        const line = dedupe(way.geometry.map((g) => frame.toEnu(g)));
        if (line.length < 2) return [];
        const walk = walkLine(line);
        const count = Math.max(1, Math.ceil(walk.lengthM / 12));
        return Array.from(
          { length: count + 1 },
          (_, i) => walk.at((walk.lengthM * i) / count).p,
        )
          .filter((p) => Math.abs(across(p)) < halfWide + 4)
          .map((p) => [along(p), heightAt(frame.toLatLng(p))] as const);
      })
      .sort((a, b) => a[0] - b[0]);
    if (profile.length === 0) continue;
    const deckAt = (m: number): number => {
      let best = profile[0]!;
      let top = -Infinity;
      for (const one of profile) {
        if (Math.abs(one[0] - m) < Math.abs(best[0] - m)) best = one;
        if (Math.abs(one[0] - m) < 9) top = Math.max(top, one[1]);
      }
      return Number.isFinite(top) ? top : best[1];
    };
    const own = beside
      .map((t) => ({
        m: along(t.at),
        top: ground(t.at) + t.height,
        rgb: t.rgb,
      }))
      .sort((a, b) => a.m - b.m)
      .filter((t, i, all) => i === 0 || t.m - all[i - 1]!.m > 25);
    if (/truss/.test(structure)) {
      addTruss(out, c, d, s, half, halfWide, deckAt);
      continue;
    }
    // A MAPPED PYLON ALONE says nothing: an arch bridge has some too.
    const isStayed = structure === "cable-stayed";
    const longest = Math.max(0, ...own.slice(1).map((t, i) => t.m - own[i]!.m));
    const isHung =
      /suspension/.test(structure) || (structure === "" && longest >= 200);
    if (own.length === 0 || (!isStayed && !isHung)) continue;
    const rgb = own[0]!.rgb === undefined ? 0xaab0b4 : shade(own[0]!.rgb, 0.8);
    for (const side of [-1, 1]) {
      const place = (m: number, h: number): Point3 =>
        up(add(add(c, d, m), s, side * Math.max(1.5, halfWide - 0.8)), h);
      if (isStayed) {
        own.forEach((t, i) => {
          for (const way of [-1, 1]) {
            const other = own[i + way]?.m;
            const reach =
              other === undefined
                ? Math.min(half + way * -t.m, (t.top - deckAt(t.m)) * 3.2)
                : Math.abs(other - t.m) / 2;
            const count = clamp(Math.round(reach / 14), 3, 12);
            for (let k = 1; k <= count; k += 1) {
              const m = t.m + (way * reach * (k - 0.1)) / count;
              const h =
                t.top -
                1.5 -
                (count - k) *
                  Math.min(2.2, (t.top - deckAt(t.m)) / (count * 2.4));
              out.at(place(m, 0), CABLES_REACH_M);
              bar(out, place(t.m, h), place(m, deckAt(m) + 0.3), 0.28, rgb);
            }
          }
        });
        continue;
      }
      const spans: [number, number, number, number][] = [];
      const first = own[0]!;
      const last = own.at(-1)!;
      // THE SHORE SPANS are as long as the towers' height asks for: a cable
      // comes down at about one in four.
      const shore = (t: { m: number; top: number }, end: number): number =>
        Math.sign(end - t.m) *
          Math.min(
            Math.abs(end - t.m),
            Math.max(longest * 0.58, (t.top - deckAt(t.m)) * 3.4),
          ) +
        t.m;
      spans.push([shore(first, -half), first.m, NaN, first.top]);
      own
        .slice(1)
        .forEach((t, i) => spans.push([own[i]!.m, t.m, own[i]!.top, t.top]));
      spans.push([last.m, shore(last, half), last.top, NaN]);
      for (const [m0, m1, h0, h1] of spans) {
        const [a, b] = [
          Number.isNaN(h0) ? deckAt(m0) + 1 : h0 - 0.5,
          Number.isNaN(h1) ? deckAt(m1) + 1 : h1 - 0.5,
        ];
        const isMain = !Number.isNaN(h0) && !Number.isNaN(h1);
        const low = deckAt((m0 + m1) / 2) + 2.5;
        const sag = isMain ? (a + b) / 2 - low : Math.abs(a - b) * 0.12;
        const cableAt = (t: number): number =>
          a + (b - a) * t - 4 * sag * t * (1 - t);
        const count = Math.max(6, Math.round((m1 - m0) / 12));
        for (let k = 0; k < count; k += 1) {
          const [t0, t1] = [k / count, (k + 1) / count];
          const [p, q] = [
            place(m0 + (m1 - m0) * t0, cableAt(t0)),
            place(m0 + (m1 - m0) * t1, cableAt(t1)),
          ];
          out.at(p, CABLES_REACH_M);
          bar(out, p, q, 0.75, rgb);
          const foot = deckAt(m0 + (m1 - m0) * t1);
          if (k + 1 < count && q.h - foot > 1)
            bar(out, { ...q, h: foot }, q, 0.22, rgb);
        }
      }
    }
  }
}

/** A steel truss along both sides of a short bridge. */
function addTruss(
  out: NearDetailBuilder,
  c: EnuPoint,
  d: EnuPoint,
  s: EnuPoint,
  half: number,
  halfWide: number,
  deckAt: (m: number) => number,
): void {
  const tall = clamp((2 * half) / 9, 2.4, 8);
  const count = 2 * Math.max(2, Math.round((2 * half) / tall / 2));
  const step = (2 * half) / count;
  const rgb = 0x6f7f86;
  for (const side of [-1, 1]) {
    const at = (k: number, h: number): Point3 => {
      const m = -half + k * step;
      return up(add(add(c, d, m), s, side * (halfWide - 0.3)), deckAt(m) + h);
    };
    out.at(at(count / 2, 0), 700);
    for (let k = 0; k < count; k += 1) {
      bar(out, at(k, 0.2), at(k + 1, 0.2), 0.35, rgb);
      const first = k === 0;
      const last = k === count - 1;
      if (!first && !last) bar(out, at(k, tall), at(k + 1, tall), 0.4, rgb);
      const rises = k < count / 2;
      if (first) bar(out, at(0, 0), at(1, tall), 0.4, rgb);
      else if (last) bar(out, at(k, tall), at(count, 0), 0.4, rgb);
      else
        bar(
          out,
          at(k, rises ? tall : 0),
          at(k + 1, rises ? 0 : tall),
          0.2,
          rgb,
        );
      if (k > 0) bar(out, at(k, 0), at(k, tall), 0.24, rgb);
    }
  }
}

/* ------------------------------------------------------------- metro */

/** Stairs down into the ground, with a parapet and a sign. */
function addMetro(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const nodes = features.filter(
    (f) => f.type === "node" && f.tags["railway"] === "subway_entrance",
  );
  const key = (p: LatLng): string => `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`;
  const wanted = new Set(
    nodes.map((f) => (f.type === "node" ? key(f.position) : "")),
  );
  const ways = new Map<
    string,
    {
      readonly to: EnuPoint;
      readonly isDown: boolean;
      readonly isStair: boolean;
    }[]
  >();
  for (const f of features) {
    if (f.type !== "way" || !isHighway(f.tags)) continue;
    f.geometry.forEach((p, i) => {
      const k = key(p);
      if (!wanted.has(k)) return;
      const isDown =
        isBelowSurface(f) ||
        f.tags["tunnel"] === "yes" ||
        f.tags["indoor"] === "yes";
      for (const other of [f.geometry[i - 1], f.geometry[i + 1]]) {
        if (other === undefined) continue;
        const list = ways.get(k) ?? [];
        list.push({
          to: frame.toEnu(other),
          isDown,
          isStair: f.tags["highway"] === "steps",
        });
        ways.set(k, list);
      }
    });
  }
  for (const f of nodes) {
    if (f.type !== "node") continue;
    const level = f.tags["level"];
    if (isBelowSurface(f) && !/^(0|-1;0|0;-1)$/.test(level ?? "")) continue;
    const p = frame.toEnu(f.position);
    if (!isInBox(box, p)) continue;
    const list = ways.get(key(f.position)) ?? [];
    const down =
      list.find((w) => w.isDown && w.isStair) ??
      list.find((w) => w.isStair) ??
      list.find((w) => w.isDown);
    const from = list.find((w) => w !== down && !w.isDown);
    const d =
      down !== undefined
        ? towards(p, down.to)
        : from !== undefined
          ? towards(from.to, p)
          : undefined;
    const g = ground(p);
    out.at(p, 420);
    const isInHouse = site.houses().on(p, 3).length > 0;
    if (
      d === undefined ||
      isInHouse ||
      site.houses().on(add(p, d, 3), 3).length > 0
    ) {
      const wall = site.houses().wall(p, 4);
      if (wall === undefined) continue;
      const q = add(add(wall.a, wall.d, wall.alongM), wall.out, 0.9);
      metroSign(out, up(q, ground(q)), wall.d, f.tags, 4);
      continue;
    }
    const s = left(d);
    const [half, long] = [1.7, 6.2];
    const at = (m: number, side: number, h: number): Point3 =>
      up(add(add(p, d, m), s, side), g + h);
    // THE STAIRS as painted steps that darken: the ground over them is closed.
    const steps = 12;
    const lift = Math.max(
      ...[0, 0.5, 1].map((t) => ground(add(p, d, long * t)) - g),
      0,
    );
    for (let k = 0; k < steps; k += 1) {
      const dark = 0.04 + 0.9 * (1 - k / (steps - 1)) ** 1.5;
      const [a, b, m] = [
        (k * long) / steps,
        ((k + 1) * long) / steps,
        ((k + 0.72) * long) / steps,
      ];
      const face = (from: number, to: number, light: number): void =>
        faceTo(
          out,
          [
            at(from, half, lift + 0.2),
            at(from, -half, lift + 0.2),
            at(to, -half, lift + 0.2),
            at(to, half, lift + 0.2),
          ],
          { x: 0, y: 0, h: 1 },
          shade(0xb5b0a6, light),
        );
      face(a, m, dark);
      face(m, b, dark * 0.62);
    }
    const stone = 0xa9a59c;
    for (const side of [-1, 1]) {
      out.box(
        at(long / 2, side * (half + 0.13), 0),
        d,
        [long, 0.26, 0.55],
        stone,
      );
      const rail = 0x3f4a45;
      for (let m = 0.2; m <= long; m += 1.48)
        bar(
          out,
          at(m, side * (half + 0.13), 0.5),
          at(m, side * (half + 0.13), 1.15),
          0.07,
          rail,
        );
      bar(
        out,
        at(0, side * (half + 0.13), 1.15),
        at(long + 0.1, side * (half + 0.13), 1.15),
        0.09,
        rail,
      );
      bar(
        out,
        at(0, side * (half + 0.13), 0.85),
        at(long + 0.1, side * (half + 0.13), 0.85),
        0.05,
        rail,
      );
    }
    out.box(at(long + 0.13, 0, 0), d, [0.26, 2 * half + 0.52, 1.15], stone);
    metroSign(out, at(-0.2, half + 0.45, 0), s, f.tags, 3.6);
  }
}

/** The letter on a sign as strokes in a square of 1. */
const LETTERS: Readonly<
  Record<string, readonly (readonly [number, number, number, number])[]>
> = {
  M: [
    [-0.3, -0.32, -0.3, 0.32],
    [-0.3, 0.32, 0, -0.1],
    [0, -0.1, 0.3, 0.32],
    [0.3, 0.32, 0.3, -0.32],
  ],
  U: [
    [-0.24, 0.32, -0.24, -0.14],
    [-0.24, -0.14, -0.1, -0.31],
    [-0.1, -0.31, 0.1, -0.31],
    [0.1, -0.31, 0.24, -0.14],
    [0.24, -0.14, 0.24, 0.32],
  ],
};

function metroSign(
  out: NearDetailBuilder,
  foot: Point3,
  face: EnuPoint,
  tags: OsmTags,
  tall: number,
): void {
  bar(out, foot, { ...foot, h: foot.h + tall }, 0.12, 0x4b5257);
  const rgb = 0x1d4f91;
  const size = 0.95;
  const c = { ...foot, h: foot.h + tall };
  out.box({ ...c, h: c.h - 0.1 }, face, [size, 0.18, size], rgb);
  const isU =
    /U-Bahn|U_Bahn/i.test(
      `${tags["network"] ?? ""} ${tags["name"] ?? ""} ${tags["description"] ?? ""}`,
    ) || tags["entrance_marker:subway"] === "U";
  const front = left(face);
  for (const way of [-1, 1]) {
    for (const [x0, y0, x1, y1] of LETTERS[isU ? "U" : "M"]!) {
      const at = (x: number, y: number): Point3 =>
        up(
          add(add(c, face, x * size * way), front, 0.1 * way),
          c.h - 0.1 + size / 2 + y * size,
        );
      bar(out, at(x0, y0), at(x1, y1), 0.12, 0xf2f2ec);
    }
  }
}

/* ------------------------------------------------------------- solar */

/** Dark panels where solar plants are mapped, on the roof under them. */
function addSolar(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const isNorth = frame.toLatLng({ x: 0, y: 0 }).lat >= 0;
  for (const f of features) {
    if (f.type === "node" || f.tags["generator:source"] !== "solar") continue;
    if (
      f.tags["building"] !== undefined ||
      f.tags["location"] === "underground"
    )
      continue;
    for (const [ring] of enuPolygons(f, frame)) {
      if (ring === undefined || !isInBox(box, ring[0]!)) continue;
      const longest = ring
        .map((a, i) => [a, ring[(i + 1) % ring.length]!] as const)
        .sort((a, b) => between(...b) - between(...a))[0]!;
      const d = towards(...longest);
      const s = left(d);
      const o = ring[0]!;
      const [us, vs] = [d, s].map((e) =>
        ring.map((p) => (p.x - o.x) * e.x + (p.y - o.y) * e.y),
      ) as [number[], number[]];
      const [u0, u1, v0, v1] = [
        Math.min(...us),
        Math.max(...us),
        Math.min(...vs),
        Math.max(...vs),
      ];
      const areaM2 = (u1 - u0) * (v1 - v0);
      const houses = site.houses();
      const top = (p: EnuPoint): number => houses.roof(p) ?? ground(p) + 0.7;
      const mid = middleOf(ring);
      const probe = [mid, add(mid, d, 0.8), add(mid, s, 0.8)].map(top) as [
        number,
        number,
        number,
      ];
      const isFlat =
        Math.abs(probe[1] - probe[0]) < 0.12 &&
        Math.abs(probe[2] - probe[0]) < 0.12;
      // ON A FLAT ROOF the rows stand up a little towards the noon sun.
      const noon = isNorth ? -1 : 1;
      const lean = isFlat ? Math.sign((s.y || 1e-6) * noon) : 0;
      const grow = Math.max(1, Math.sqrt(areaM2 / 2600));
      const [w, h] = [2.1 * grow, 1.75 * grow];
      const gap = isFlat ? 0.7 * grow : 0.07;
      const rows = Math.max(1, Math.floor((v1 - v0 + gap) / (h + gap)));
      const columns = Math.max(1, Math.floor((u1 - u0 + 0.07) / (w + 0.07)));
      const [lu, lv] = [Math.min(w, u1 - u0), Math.min(h, v1 - v0)];
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < columns; c += 1) {
          const u = u0 + (columns === 1 ? 0 : c * (w + 0.07));
          const v = v0 + (rows === 1 ? 0 : r * (h + gap));
          const at = (i: number, j: number): EnuPoint =>
            add(add(o, d, u + lu * i), s, v + lv * j);
          if (!containsPoint(ring, at(0.5, 0.5))) continue;
          const tilt = isFlat ? lv * 0.22 : 0;
          const lift = (j: number): number =>
            0.12 + (lean > 0 ? 1 - j : j) * tilt;
          const quad = (
            i0: number,
            i1: number,
            j0: number,
            j1: number,
            over: number,
            rgb: Rgb,
          ): void => {
            const base = isFlat ? top(at(0.5, 0.5)) : undefined;
            const p = (i: number, j: number): Point3 =>
              up(
                at(i, j),
                (base ?? top(at(clamp(i, 0.04, 0.96), clamp(j, 0.04, 0.96)))) +
                  lift(j) +
                  over,
              );
            faceTo(
              out,
              [p(i0, j0), p(i1, j0), p(i1, j1), p(i0, j1)],
              { x: 0, y: 0, h: 1 },
              rgb,
            );
          };
          out.at(at(0.5, 0.5), 620);
          quad(0, 1, 0, 1, 0, 0x8f9aa3);
          const tone = shade(
            0x0e1a30,
            0.92 + 0.22 * mixedUnit(`${featureKey(f)}:${r}:${c}`, "sun"),
          );
          quad(0.025, 0.485, 0.03, 0.97, 0.03, tone);
          quad(0.515, 0.975, 0.03, 0.97, 0.03, tone);
          if (isFlat && tilt > 0) {
            const j = lean > 0 ? 0 : 1;
            const base = top(at(0.5, 0.5));
            const back = {
              x: s.x * (j === 0 ? -1 : 1),
              y: s.y * (j === 0 ? -1 : 1),
              h: 0,
            };
            faceTo(
              out,
              [
                up(at(0, j), base),
                up(at(1, j), base),
                up(at(1, j), base + 0.12 + tilt),
                up(at(0, j), base + 0.12 + tilt),
              ],
              back,
              0x767c80,
            );
          }
        }
      }
    }
  }
}

/* ------------------------------------------------------------- masts */

/** Flags of plain stripes: `|` upright, `-` lying, then the colours. */
const FLAGS: Readonly<Record<string, readonly [string, ...Rgb[]]>> = {
  FR: ["|", 0x24407a, 0xf0efea, 0xc23b3b],
  IT: ["|", 0x2f7d4f, 0xf0efea, 0xc23b3b],
  IE: ["|", 0x2f8a5b, 0xf0efea, 0xdd8a45],
  BE: ["|", 0x2b2b2b, 0xe3c044, 0xc23b3b],
  RO: ["|", 0x24407a, 0xe3c044, 0xc23b3b],
  MX: ["|", 0x2f6b4c, 0xf0efea, 0xb8353b],
  PE: ["|", 0xc23b3b, 0xf0efea, 0xc23b3b],
  NG: ["|", 0x2f7d4f, 0xf0efea, 0x2f7d4f],
  CA: ["|", 0xc8393b, 0xf0efea, 0xf0efea, 0xc8393b],
  DE: ["-", 0x2b2b2b, 0xc23b3b, 0xe3c044],
  NL: ["-", 0xb0343a, 0xf0efea, 0x2c4a86],
  AT: ["-", 0xc8393b, 0xf0efea, 0xc8393b],
  HU: ["-", 0xb83c44, 0xf0efea, 0x47705a],
  BG: ["-", 0xf0efea, 0x2f8a6b, 0xc23b3b],
  RU: ["-", 0xf0efea, 0x2c4a86, 0xc23b3b],
  PL: ["-", 0xf0efea, 0xc8394d],
  UA: ["-", 0x3568ad, 0xe8cf4e],
  ID: ["-", 0xc23b3b, 0xf0efea],
  ES: ["-", 0xb5343a, 0xe6b93e, 0xe6b93e, 0xb5343a],
  AR: ["-", 0x84b3dc, 0xf0efea, 0x84b3dc],
  IN: ["-", 0xe79a48, 0xf0efea, 0x3a8048],
  LU: ["-", 0xd8474c, 0xf0efea, 0x5fb0d8],
  TR: ["-", 0xc8353c],
  CN: ["-", 0xc8353c],
  JP: ["-", 0xf0efea],
  CH: ["-", 0xc8353c],
  VN: ["-", 0xc8353c],
  GB: ["-", 0x2b3f77, 0xc23b3b, 0x2b3f77],
  AU: ["-", 0x2b3f77],
  NZ: ["-", 0x2b3f77],
  PT: ["|", 0x2f6b45, 0xc23b3b, 0xc23b3b],
  BR: ["-", 0x2f8a50],
  CZ: ["-", 0xf0efea, 0xc8393b],
  SE: ["-", 0x2f629c, 0xe8c845, 0x2f629c],
  FI: ["-", 0xf0efea, 0x2c4a86, 0xf0efea],
  DK: ["-", 0xc23b44, 0xf0efea, 0xc23b44],
  NO: ["-", 0xb83844, 0x2b3f77, 0xb83844],
  SG: ["-", 0xd0393f, 0xf0efea],
  KE: ["-", 0x2b2b2b, 0xb0343a, 0x2f6b45],
  US: [
    "-",
    0xb5383f,
    0xf0efea,
    0xb5383f,
    0xf0efea,
    0xb5383f,
    0xf0efea,
    0xb5383f,
  ],
};

/** The tones an unknown flag takes two or three of. */
const FLAG_TONES: readonly Rgb[] = [
  0xc23b3b, 0x2c4a86, 0xf0efea, 0xe3c044, 0x2f7d4f, 0x5f9fd0,
];

/** A flag of plain stripes for one whose picture the map does not name. */
function unknownFlag(key: string): readonly [string, ...Rgb[]] {
  const first = Math.floor(mixedUnit(key, "tone") * 6);
  const step = 1 + Math.floor(mixedUnit(key, "step") * 5);
  const tone = (k: number): Rgb => FLAG_TONES[(first + k * step) % 6]!;
  return [
    mixedUnit(key, "way") < 0.45 ? "|" : "-",
    tone(0),
    tone(1),
    mixedUnit(key, "third") < 0.5 ? tone(0) : 0xf0efea,
  ];
}

const DULL_FLAGS: readonly Rgb[] = [
  0x7c93ab, 0xb4695c, 0xc9b26a, 0x6d927c, 0xd9d4c6,
];

function addFlag(
  out: NearDetailBuilder,
  foot: Point3,
  tall: number,
  key: string,
  tags: OsmTags,
): void {
  const thick = tall > 15 ? 0.22 : 0.13;
  bar(out, foot, { ...foot, h: foot.h + tall }, thick, 0xdadcda);
  const country = (tags["country"] ?? tags["subject:country"] ?? "")
    .slice(0, 2)
    .toUpperCase();
  const mapped = houseColour(tags["flag:colour"]?.split(";")[0]);
  const [kind, ...tones] =
    (tags["flag:type"] === undefined || tags["flag:type"] === "national"
      ? FLAGS[country]
      : undefined) ??
    (mapped === undefined ? unknownFlag(key) : (["-", mapped] as const));
  const high = clamp(tall * 0.17, 1, 3.4);
  const long = high * 1.6;
  // ONE WIND for a city; each flag hangs a little differently in it.
  const wind = 0.5 + (mixedUnit(key, "wind") - 0.5) * 0.5;
  const d = { x: Math.cos(wind), y: Math.sin(wind) };
  const s = left(d);
  const parts = 6;
  const p = (i: number, j: number): Point3 => {
    const m = (i / parts) * long;
    const wave =
      Math.sin((i / parts) * 5 + mixedUnit(key, "phase") * 6) *
      0.13 *
      high *
      (i / parts);
    return up(
      add(add(foot, d, m), s, wave),
      foot.h + tall - 0.15 - j * high - (i / parts) ** 2 * high * 0.22,
    );
  };
  const isUpright = kind === "|";
  for (let i = 0; i < parts; i += 1) {
    const rows = isUpright ? 1 : tones.length;
    for (let r = 0; r < rows; r += 1) {
      const isCanton =
        country === "US" && tones.length === 7 && i < 2.4 && r < 4;
      const tone = isCanton
        ? 0x2b3a68
        : isUpright
          ? tones[
              Math.min(
                tones.length - 1,
                Math.floor(((i + 0.5) / parts) * tones.length),
              )
            ]!
          : tones[r]!;
      const quad = [
        p(i, r / rows),
        p(i, (r + 1) / rows),
        p(i + 1, (r + 1) / rows),
        p(i + 1, r / rows),
      ];
      out.face(quad, tone);
      out.face([...quad].reverse(), shade(tone, 0.9));
    }
  }
}

function addMasts(site: Site): void {
  const { out, features, frame, box, ground } = site;
  for (const f of features) {
    const kind = f.tags["man_made"];
    if (
      kind === undefined ||
      isBelowSurface(f) ||
      f.tags["building"] !== undefined ||
      f.tags["building:part"] !== undefined
    )
      continue;
    const key = featureKey(f);
    const mapped = parseLengthMetres(f.tags["height"]);
    if (f.type !== "node") {
      if (!["storage_tank", "silo", "obelisk"].includes(kind)) continue;
      for (const [ring] of enuPolygons(f, frame)) {
        if (ring === undefined || ring.length < 4 || !isInBox(box, ring[0]!))
          continue;
        const c = middleOf(ring);
        const r = Math.max(...ring.map((p) => between(c, p)));
        const base = up(
          c,
          kind === "storage_tank" && f.tags["location"] === "roof"
            ? (site.houses().roof(c) ?? ground(c))
            : ground(c),
        );
        if (kind === "obelisk") {
          const tall =
            mapped ?? parseLengthMetres(f.tags["obelisk:height"]) ?? 12;
          out.at(c, 1020);
          obelisk(out, base, Math.min(r, tall * 0.14), tall);
          continue;
        }
        // The city draws those with a height itself.
        if (mapped !== undefined) continue;
        out.at(c, 1020);
        const tall =
          kind === "silo" ? clamp(r * 5, 8, 22) : clamp(r * 1.1, 2.4, 15);
        const tone = [0xd6d8d4, 0xc7ccca, 0xdcd6c8][
          Math.floor(mixedUnit(key, "tank") * 3)
        ]!;
        lathe(
          out,
          base,
          [
            [r, -1],
            [r, tall * 0.94],
            [r * 1.02, tall * 0.94],
            [r * 1.02, tall],
            [r * 0.99, tall],
            [0, tall + r * 0.16],
          ],
          r > 6 ? 24 : 14,
          (i) => (i === 1 || i === 2 ? shade(tone, 0.82) : tone),
        );
      }
      continue;
    }
    const p = frame.toEnu(f.position);
    if (!isInBox(box, p)) continue;
    const place = f.tags["location"] ?? "";
    if (/indoor|underground/.test(place) || f.tags["mimics"] !== undefined)
      continue;
    const type = f.tags["tower:type"] ?? "";
    if (
      !["flagpole", "mast", "tower", "antenna", "chimney", "obelisk"].includes(
        kind,
      )
    )
      continue;
    if (
      kind === "tower" &&
      !/communication|lighting|radar|lightning/.test(type)
    )
      continue;
    const roof = site.houses().roof(p);
    // THE HEIGHT IS THE THING'S OWN, so one on a roof starts there.
    const foot = up(p, roof ?? ground(p));
    const isOnRoof = roof !== undefined;
    out.at(p, kind === "flagpole" ? 700 : 1020);
    if (kind === "flagpole") {
      addFlag(
        out,
        foot,
        clamp(mapped ?? (isOnRoof ? 5 : 9), 2, 60),
        key,
        f.tags,
      );
    } else if (kind === "chimney") {
      const tall = isOnRoof
        ? clamp((mapped ?? 0) - (foot.h - ground(p)), 4, 60)
        : (mapped ?? 24);
      const r = clamp(tall / 18, 0.4, 3);
      const tone =
        f.tags["material"] === "metal" || f.tags["material"] === "steel"
          ? 0xa9adb0
          : 0xa5674f;
      lathe(
        out,
        foot,
        [
          [r, -0.5],
          [r * 0.68, tall * 0.95],
          [r * 0.8, tall * 0.95],
          [r * 0.8, tall],
        ],
        12,
        (i) => (i === 0 ? tone : i === 3 ? 0x2a2624 : shade(tone, 0.8)),
      );
    } else if (kind === "obelisk") {
      obelisk(out, foot, (mapped ?? 8) * 0.07, mapped ?? 8);
    } else if (/lighting/.test(type)) {
      const tall = clamp(mapped ?? 18, 6, 60);
      bar(out, foot, up(p, foot.h + tall), 0.32, 0xaab0b2);
      const a = mixedUnit(key, "turn") * Math.PI;
      const d = { x: Math.cos(a), y: Math.sin(a) };
      for (const row of [0, 0.75]) {
        bar(
          out,
          up(add(p, d, -1.5), foot.h + tall - row),
          up(add(p, d, 1.5), foot.h + tall - row),
          0.12,
          0x8b9194,
        );
        for (const m of [-1.2, -0.4, 0.4, 1.2])
          out.box(
            up(add(p, d, m), foot.h + tall - row),
            d,
            [0.55, 0.35, 0.45],
            0xe9e9e0,
          );
      }
    } else if (/lightning/.test(type)) {
      bar(out, foot, up(p, foot.h + (mapped ?? 12)), 0.12, 0xb4babc);
    } else {
      mast(
        out,
        foot,
        clamp(mapped ?? (isOnRoof || kind === "antenna" ? 4.5 : 30), 3, 160),
        isOnRoof || kind === "antenna",
      );
    }
  }
}

function obelisk(
  out: NearDetailBuilder,
  base: Point3,
  r: number,
  tall: number,
): void {
  const w = clamp(tall * 0.055, 0.25, 1.6) * Math.SQRT2;
  const stone = 0xc0a48c;
  out.box(
    base,
    { x: Math.SQRT1_2, y: Math.SQRT1_2 },
    [Math.max(r, w) * 1.5, Math.max(r, w) * 1.5, tall * 0.16],
    0xcac2b2,
  );
  lathe(
    out,
    base,
    [
      [w, tall * 0.16],
      [w * 0.66, tall * 0.93],
      [0, tall],
    ],
    4,
    () => stone,
  );
}

/** A radio mast: a lattice when it is tall, a pole with panels when not. */
function mast(
  out: NearDetailBuilder,
  foot: Point3,
  tall: number,
  isPole: boolean,
): void {
  const top = foot.h + tall;
  const panel = (r: number, h: number, high: number): void => {
    for (let k = 0; k < 3; k += 1) {
      const a = (k / 3) * 2 * Math.PI + 0.4;
      const e = { x: Math.cos(a), y: Math.sin(a) };
      out.box(up(add(foot, e, r), h), left(e), [0.35, 0.16, high], 0xe6e7e3);
    }
  };
  if (isPole || tall < 14) {
    bar(out, foot, up(foot, top), 0.14, 0x9aa0a3);
    panel(0.32, top - 1.9, 1.7);
    return;
  }
  const isBanded = tall >= 45;
  const w = clamp(tall / 14, 1, 7);
  const parts = Math.max(5, Math.round(tall / (w * 1.6)));
  const wide = (t: number): number => (w * (1 - t) + 0.7 * t) / 2;
  const corner = (k: number, t: number): Point3 => {
    const [i, j] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ][k % 4] as [number, number];
    return {
      x: foot.x + i * wide(t),
      y: foot.y + j * wide(t),
      h: foot.h + tall * 0.93 * t,
    };
  };
  for (let n = 0; n < parts; n += 1) {
    const [t0, t1] = [n / parts, (n + 1) / parts];
    const rgb = isBanded
      ? Math.floor((n / parts) * 7) % 2
        ? 0xe8e6e0
        : 0xb8493f
      : 0x8d9599;
    for (let k = 0; k < 4; k += 1) {
      bar(out, corner(k, t0), corner(k, t1), 0.2, rgb);
      bar(out, corner(k + (n % 2), t0), corner(k + 1 - (n % 2), t1), 0.11, rgb);
      bar(out, corner(k, t1), corner(k + 1, t1), 0.11, rgb);
    }
  }
  bar(out, up(foot, foot.h + tall * 0.93), up(foot, top), 0.14, 0xdadad6);
  panel(0.75, foot.h + tall * 0.93 - 2.4, 2.2);
  panel(0.95, foot.h + tall * 0.8, 2);
}

/* ------------------------------------------------------------ fences */

const isVehicle = (tags: OsmTags): boolean =>
  /^(service|residential|unclassified|tertiary|secondary|primary|track|living_street)$/.test(
    tags["highway"] ?? "",
  );

function addFences(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const key = (p: LatLng): string => `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`;
  const gates = new Map<string, OsmTags>();
  for (const f of features) {
    if (f.type !== "node") continue;
    if (
      /^(gate|lift_gate|swing_gate|kissing_gate|entrance|cycle_barrier)$/.test(
        f.tags["barrier"] ?? "",
      )
    )
      gates.set(key(f.position), f.tags);
  }
  const through = new Map<
    string,
    { readonly d: EnuPoint; readonly tags: OsmTags }
  >();
  for (const f of features) {
    if (f.type !== "way" || !isRoad(f)) continue;
    f.geometry.forEach((p, i) => {
      const k = key(p);
      if (!gates.has(k)) return;
      const other = f.geometry[i + 1] ?? f.geometry[i - 1];
      if (other !== undefined)
        through.set(k, {
          d: towards(frame.toEnu(p), frame.toEnu(other)),
          tags: f.tags,
        });
    });
  }
  const gateWidth = (k: string): number => {
    const way = through.get(k);
    return way === undefined ? 1.4 : isVehicle(way.tags) ? 4 : 2;
  };
  const closed = new Set<string>();
  for (const f of features) {
    if (f.type !== "way" || isBelowSurface(f)) continue;
    const kind = f.tags["barrier"];
    const isFence = kind === "fence";
    if (!isFence && kind !== "wall" && kind !== "hedge") continue;
    if (f.tags["building"] !== undefined) continue;
    const pts = f.geometry.map((p) => frame.toEnu(p));
    if (!isInBox(box, pts[0]!)) continue;
    const { heightM, thicknessM } = resolveBarrier(f.tags);
    const { lengthM, at } = walkLine(dedupe(pts));
    if (!(lengthM > 0.5)) continue;
    // Where its gates are, along the line.
    let m = 0;
    const holes = f.geometry.flatMap((p, i) => {
      if (i > 0) m += between(pts[i - 1]!, pts[i]!);
      const k = key(p);
      if (!gates.has(k)) return [];
      return [{ m, half: gateWidth(k) / 2, k }];
    });
    const wood = /wood|split_rail|paling|post_and_rail/.test(
      `${f.tags["fence_type"] ?? ""} ${f.tags["material"] ?? ""}`,
    );
    const mesh = /chain_link|wire/.test(f.tags["fence_type"] ?? "");
    const tone =
      houseColour(f.tags["colour"]) ??
      (wood ? 0x93775a : mesh ? 0x7f8b86 : 0x46504e);
    for (const { m: g, half, k } of holes) {
      if (closed.has(k)) continue;
      closed.add(k);
      const barrier = gates.get(k)!["barrier"];
      const { d } = at(clamp(g, 0.01, lengthM - 0.01));
      const c = at(g).p;
      if (!isFence) {
        // THE CITY LEAVES EIGHT METRES OPEN at a gate: the wall comes back.
        const rgb = barrierColour(f.tags);
        for (const side of [-1, 1]) {
          const room = clamp(side < 0 ? g : lengthM - g, 0, 4);
          if (room <= half + 0.2) continue;
          const q = at(g + (side * (half + room)) / 2);
          out.at(q.p, 500);
          out.box(
            up(q.p, ground(q.p)),
            q.d,
            [room - half, thicknessM, heightM],
            rgb,
          );
        }
      }
      if (
        barrier === "entrance" ||
        barrier === "lift_gate" ||
        barrier === "swing_gate"
      )
        continue;
      const tall = clamp(heightM, 1.1, 2.4);
      addGate(
        out,
        up(c, ground(c)),
        d,
        half,
        tall,
        isFence ? tone : 0x4a4f50,
        mixedUnit(k, "open"),
      );
    }
    if (!isFence) continue;
    const isOpen = (x: number): boolean =>
      holes.some((h) => Math.abs(h.m - x) < h.half);
    const post = wood ? 2.2 : 2.5;
    const n = Math.max(1, Math.round(lengthM / post));
    const step = lengthM / n;
    const height = (x: number): Point3 => {
      const { p } = at(x);
      return up(p, ground(p));
    };
    for (let i = 0; i < n; i += 1) {
      const [x0, x1] = [i * step, (i + 1) * step];
      const [a, b] = [height(x0), height(x1)];
      if (isOpen((x0 + x1) / 2)) continue;
      out.at(a, 260);
      const lift = (p: Point3, h: number): Point3 => ({ ...p, h: p.h + h });
      bar(
        out,
        lift(a, -0.2),
        lift(a, heightM + 0.06),
        wood ? 0.12 : 0.08,
        tone,
      );
      bar(
        out,
        lift(a, heightM - 0.05),
        lift(b, heightM - 0.05),
        wood ? 0.09 : 0.05,
        tone,
      );
      bar(
        out,
        lift(a, wood ? heightM * 0.5 : 0.12),
        lift(b, wood ? heightM * 0.5 : 0.12),
        wood ? 0.09 : 0.045,
        tone,
      );
      out.at(a, 90);
      const d = towards(a, b);
      const s = left(d);
      const count = Math.max(
        1,
        Math.round(between(a, b) / (wood ? 0.16 : mesh ? 0.5 : 0.17)),
      );
      const w = wood ? 0.055 : 0.014;
      for (let j = 0; j < count; j += 1) {
        const t = (j + 0.5) / count;
        const p = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          h: a.h + (b.h - a.h) * t,
        };
        const strip = (m0: number, m1: number): Point3[] => [
          up(add(p, d, m0 - w), p.h + 0.08),
          up(add(p, d, m0 + w), p.h + 0.08),
          up(add(p, d, m1 + w), p.h + heightM - 0.06),
          up(add(p, d, m1 - w), p.h + heightM - 0.06),
        ];
        for (const quad of mesh
          ? [strip(-0.5, 0.5), strip(0.5, -0.5)]
          : [strip(0, 0)]) {
          faceTo(out, quad, up(s, 0), tone);
          faceTo(out, quad, { x: -s.x, y: -s.y, h: 0 }, tone);
        }
      }
    }
  }
  // A BOOM across the road at each lift gate.
  for (const f of features) {
    if (
      f.type !== "node" ||
      f.tags["barrier"] !== "lift_gate" ||
      isBelowSurface(f)
    )
      continue;
    const way = through.get(key(f.position));
    const p = frame.toEnu(f.position);
    if (way === undefined || !isInBox(box, p)) continue;
    const s = left(way.d);
    const half = clamp(roadWidthM(way.tags) / 2, 1.5, 4);
    const g = ground(p);
    out.at(p, 220);
    const post = add(p, s, half + 0.3);
    out.box(up(post, g), s, [0.4, 0.4, 1.05], 0xd9a63a);
    const parts = 6;
    for (let k = 0; k < parts; k += 1) {
      const m = (t: number): Point3 =>
        up(add(p, s, half + 0.2 - (2 * half + 0.2) * t), g + 0.95);
      bar(
        out,
        m(k / parts),
        m((k + 1) / parts),
        0.11,
        k % 2 ? 0xc23f3a : 0xf0efea,
      );
    }
  }
}

/** Two posts and a gate of bars, standing a little open now and then. */
function addGate(
  out: NearDetailBuilder,
  c: Point3,
  d: EnuPoint,
  half: number,
  tall: number,
  rgb: Rgb,
  luck: number,
): void {
  out.at(c, 220);
  const leaves = half > 0.9 ? [-1, 1] : [-1];
  for (const side of [-1, 1])
    out.box(
      up(add(c, d, side * half), c.h),
      d,
      [0.18, 0.18, tall + 0.18],
      shade(rgb, 0.9),
    );
  const angle = luck < 0.3 ? 1.1 : 0;
  for (const side of leaves) {
    const hinge = add(c, d, side * half);
    const inward = { x: -side * d.x, y: -side * d.y };
    const e = {
      x: inward.x * Math.cos(angle) - inward.y * Math.sin(angle),
      y: inward.x * Math.sin(angle) + inward.y * Math.cos(angle),
    };
    const wide = leaves.length === 2 ? half - 0.05 : 2 * half - 0.1;
    const at = (m: number, h: number): Point3 => up(add(hinge, e, m), c.h + h);
    for (const h of [0.15, tall * 0.55, tall])
      bar(out, at(0.05, h), at(wide, h), 0.06, rgb);
    const bars = Math.max(3, Math.round(wide / 0.2));
    for (let k = 0; k <= bars; k += 1)
      bar(
        out,
        at(0.05 + ((wide - 0.05) * k) / bars, 0.15),
        at(0.05 + ((wide - 0.05) * k) / bars, tall),
        0.03,
        rgb,
      );
  }
}

/* ------------------------------------------------------------ murals */

const PALETTES: readonly (readonly Rgb[])[] = [
  [0x24485e, 0xe0704f, 0xf0c869, 0x7fb2a6, 0xf0e7d4, 0x9c3f4b],
  [0x3a2f55, 0xdc6a86, 0xf2b880, 0x5a9bb8, 0xf3ead9, 0x6d4c8c],
  [0x1f4a43, 0xe59a4c, 0xd9574a, 0x9ec27c, 0xf2e8cf, 0x2e7d86],
  [0x263a63, 0xf0d060, 0xd8584a, 0x6fb7c9, 0xf4eee0, 0x3f6fa3],
];

/** A painting of large seeded shapes, laid as small tiles on the wall. */
function addMurals(site: Site): void {
  const hung: { readonly p: EnuPoint; readonly half: number }[] = [];
  const { out, features, frame, box, ground } = site;
  for (const f of features) {
    if (
      !/mural|graffiti|street_art|mosaic|azulejo|tilework/.test(
        f.tags["artwork_type"] ?? "",
      )
    )
      continue;
    if (isBelowSurface(f) || f.tags["indoor"] === "yes") continue;
    const p =
      f.type === "node"
        ? frame.toEnu(f.position)
        : f.type === "way"
          ? middleOf(f.geometry.map((g) => frame.toEnu(g)))
          : undefined;
    if (p === undefined || !isInBox(box, p)) continue;
    const wall = site.houses().wall(p, 12);
    if (wall === undefined) continue;
    const key = featureKey(f);
    const r = (salt: string): number => mixedUnit(key, salt);
    const isSmall = /mosaic|azulejo|tilework/.test(f.tags["artwork_type"]!);
    const base = ground(add(wall.a, wall.d, wall.alongM));
    const eave = wall.volume.heights.eaveHeightM;
    const high = Math.min(eave - 0.6, isSmall ? 2.4 : 4 + r("high") * 7);
    const wide = Math.min(
      wall.lengthM - 0.4,
      isSmall ? 3.2 : high * (0.9 + r("wide") * 0.9),
    );
    if (wide < 1.2 || high < 1.4) continue;
    const from = clamp(wall.alongM - wide / 2, 0.2, wall.lengthM - wide - 0.2);
    // ONE PAINTING per piece of wall: several are often mapped side by side.
    const spot = add(wall.a, wall.d, from + wide / 2);
    if (hung.some((o) => between(o.p, spot) < o.half + wide / 2)) continue;
    hung.push({ p: spot, half: wide / 2 });
    const colours = PALETTES[Math.floor(r("palette") * PALETTES.length)]!;
    // THIN ROWS cut exactly where a tone ends: smooth shapes, few faces.
    const [nx, ny] = [260, clamp(Math.round(high / 0.045), 30, 150)];
    const at = (i: number, j: number): Point3 =>
      up(
        add(add(wall.a, wall.d, from + (i / nx) * wide), wall.out, 0.06),
        base + 0.35 + (j / ny) * high,
      );
    const rounds = Array.from(
      { length: 5 },
      (_, k) => [r(`x${k}`), r(`y${k}`), 0.12 + r(`r${k}`) * 0.3, k] as const,
    );
    const paint = (x: number, y: number): number => {
      let tone =
        y + 0.12 * Math.sin(x * 7 + r("w") * 6) < 0.3
          ? 0
          : y > 0.72 + 0.1 * Math.sin(x * 5 + r("v") * 6)
            ? 3
            : 4;
      for (const [cx, cy, size, k] of rounds) {
        const [dx, dy] = [(x - cx) * (wide / high), y - cy];
        const far = Math.hypot(dx, dy);
        const petal =
          size *
          (1 +
            0.32 *
              Math.cos(Math.atan2(dy, dx) * (3 + (k % 4)) + r(`p${k}`) * 6));
        if (far < petal)
          tone =
            far < petal * 0.45
              ? (k + 2) % 6
              : far < petal * 0.72
                ? (k + 5) % 6
                : (k + 1) % 6;
      }
      return tone;
    };
    out.at(p, 420);
    for (let j = 0; j < ny; j += 1) {
      // A RUN OF ONE TONE is one face.
      let start = 0;
      let tone = paint(0.5 / nx, (j + 0.5) / ny);
      for (let i = 1; i <= nx; i += 1) {
        const next = i === nx ? -1 : paint((i + 0.5) / nx, (j + 0.5) / ny);
        if (next === tone) continue;
        faceTo(
          out,
          [at(start, j), at(i, j), at(i, j + 1), at(start, j + 1)],
          up(wall.out, 0),
          colours[tone]!,
        );
        [start, tone] = [i, next];
      }
    }
  }
}

/* ------------------------------------------------------------ things */

/** The kinds this trial draws in place of a plain pin. */
export const DRAWN_THINGS: ReadonlySet<string> = new Set([
  "amenity=telephone",
  "amenity=clock",
  "amenity=bicycle_rental",
  "amenity=charging_station",
  "amenity=motorcycle_parking",
  "amenity=taxi",
  "historic=monument",
  "historic=wayside_shrine",
  "historic=tomb",
]);

/** Everyday things of the street at their real size. */
function addThings(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const found = features.flatMap((f) => {
    if (f.type !== "node" || isBelowSurface(f) || f.tags["indoor"] === "yes")
      return [];
    const kind = ["amenity", "historic"]
      .map((k) => `${k}=${f.tags[k] ?? ""}`)
      .find((k) => DRAWN_THINGS.has(k));
    const position = frame.toEnu(f.position);
    return kind === undefined || !isInBox(box, position)
      ? []
      : [{ f, kind, position }];
  });
  const yaws = facingYaws(found, features, frame);
  found.forEach(({ f, kind, position: p }, i) => {
    if (site.houses().on(p, 3).length > 0) return;
    const key = featureKey(f);
    const yaw = yaws[i] ?? mixedUnit(key, "yaw") * 6.28;
    // THE FRONT of the thing, and its width across that.
    const e = { x: -Math.sin(yaw), y: Math.cos(yaw) };
    const d = left(e);
    const g = ground(p);
    const at = (along: number, front: number, h: number): Point3 =>
      up(add(add(p, d, along), e, front), g + h);
    out.at(p, 240);
    if (kind === "amenity=telephone") {
      if (f.tags["covered"] === "no" || f.tags["booth"] === "no") {
        bar(out, at(0, 0, 0), at(0, 0, 1.9), 0.1, 0x596268);
        out.box(at(0, 0, 1.05), d, [0.5, 0.32, 0.85], 0x9aa3a8);
        out.box(at(0, 0.18, 1.2), d, [0.26, 0.06, 0.42], 0x2a3034);
        return;
      }
      const tone =
        houseColour(f.tags["colour"]) ??
        (/^K\d/.test(f.tags["booth"] ?? "") ? 0xa8322e : 0x8d979c);
      out.box(at(0, 0, 0), d, [0.95, 0.95, 0.12], shade(tone, 0.8));
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const)
        bar(
          out,
          at(a * 0.43, b * 0.43, 0),
          at(a * 0.43, b * 0.43, 2.25),
          0.09,
          tone,
        );
      out.box(at(0, 0, 0.12), d, [0.8, 0.8, 2.0], 0x9fb4bb);
      for (const h of [0.55, 0.95, 1.35, 1.75])
        for (const side of [-1, 1]) {
          bar(
            out,
            at(-0.42, side * 0.43, h),
            at(0.42, side * 0.43, h),
            0.05,
            tone,
          );
          bar(
            out,
            at(side * 0.43, -0.42, h),
            at(side * 0.43, 0.42, h),
            0.05,
            tone,
          );
        }
      out.box(at(0, 0, 2.12), d, [0.98, 0.98, 0.28], tone);
      out.box(at(0, 0, 2.4), d, [0.7, 0.7, 0.12], tone);
    } else if (kind === "amenity=clock") {
      if (/wall|building/.test(f.tags["support"] ?? "")) return;
      lathe(
        out,
        up(p, g),
        [
          [0.2, 0],
          [0.2, 0.3],
          [0.08, 0.45],
          [0.07, 3],
        ],
        8,
        () => 0x37423f,
      );
      const c = at(0, 0, 3.45);
      for (const side of [-1, 1]) {
        const dial = (r: number, off: number, rgb: Rgb): void =>
          faceTo(
            out,
            Array.from({ length: 16 }, (_, k) =>
              up(
                add(add(c, d, Math.cos((k / 16) * 6.2832) * r), e, side * off),
                c.h + Math.sin((k / 16) * 6.2832) * r,
              ),
            ),
            { x: e.x * side, y: e.y * side, h: 0 },
            rgb,
          );
        dial(0.5, 0.13, 0x37423f);
        dial(0.42, 0.16, 0xf3f0e4);
        const hand = (a: number, r: number): void =>
          bar(
            out,
            up(add(c, e, side * 0.18), c.h),
            up(
              add(add(c, d, Math.cos(a) * r), e, side * 0.18),
              c.h + Math.sin(a) * r,
            ),
            0.05,
            0x22282a,
          );
        hand(2.62, 0.24);
        hand(1.0, 0.34);
      }
      lathe(
        out,
        { ...at(0, 0, 2.95) },
        [
          [0.13, 0],
          [0.13, 0.05],
        ],
        8,
        () => 0x37423f,
      );
    } else if (
      kind === "amenity=bicycle_rental" ||
      kind === "amenity=motorcycle_parking"
    ) {
      const isBike = kind === "amenity=bicycle_rental";
      const mapped = Number.parseInt(f.tags["capacity"] ?? "", 10);
      const count = clamp(
        Number.isFinite(mapped) ? mapped : isBike ? 12 : 6,
        3,
        30,
      );
      const brand = [0x2f6fa8, 0xb8413c, 0x3a8a5c, 0xd9963a][
        Math.floor(
          mixedUnit(f.tags["network"] ?? f.tags["brand"] ?? "bike", "brand") *
            4,
        )
      ]!;
      const step = isBike ? 0.75 : 1;
      // ALONG THE KERB: the row runs across the way it faces.
      for (let k = 0; k < count; k += 1) {
        const m = (k - (count - 1) / 2) * step;
        if (isBike) out.box(at(m, -0.75, 0), d, [0.16, 0.24, 0.85], 0x6d767b);
        if (mixedUnit(`${key}:${k}`, "taken") > 0.68) continue;
        if (isBike) bicycle(out, at, m, brand);
        else
          scooter(
            out,
            at,
            m,
            DULL_FLAGS[Math.floor(mixedUnit(`${key}:${k}`, "tone") * 4)]!,
          );
      }
      if (isBike) {
        const m = (-(count + 1) / 2) * step;
        out.box(at(m, -0.6, 0), d, [0.55, 0.22, 2], 0x59636a);
        out.box(at(m, -0.48, 1.05), d, [0.45, 0.05, 0.8], brand);
      }
    } else if (kind === "amenity=charging_station") {
      const mapped = Number.parseInt(f.tags["capacity"] ?? "", 10);
      const count = clamp(
        Math.ceil((Number.isFinite(mapped) ? mapped : 2) / 2),
        1,
        6,
      );
      for (let k = 0; k < count; k += 1) {
        const m = (k - (count - 1) / 2) * 5;
        out.box(at(m, 0, 0), d, [0.42, 0.3, 1.55], 0xe4e6e3);
        out.box(at(m, 0.14, 1.05), d, [0.28, 0.06, 0.3], 0x25343b);
        out.box(at(m, 0, 1.55), d, [0.44, 0.32, 0.09], 0x3f9a6a);
        bar(
          out,
          at(m + 0.24, 0.05, 1.1),
          at(m + 0.3, 0.2, 0.35),
          0.05,
          0x222729,
        );
        bar(
          out,
          at(m + 0.3, 0.2, 0.35),
          at(m + 0.24, 0.05, 0.75),
          0.05,
          0x222729,
        );
      }
    } else if (kind === "amenity=taxi") {
      bar(out, at(0, 0, 0), at(0, 0, 2.6), 0.09, 0x6d767b);
      out.box(at(0, 0, 2.05), d, [0.85, 0.12, 0.5], 0xe0b63c);
      for (let k = 0; k < 4; k += 1)
        out.box(
          at(-0.3 + k * 0.2, 0.05, 2.14 + (k % 2) * 0.1),
          d,
          [0.1, 0.06, 0.1],
          0x2a2d2e,
        );
    } else if (kind === "historic=wayside_shrine") {
      const stone = 0xd9cfbc;
      out.box(at(0, 0, 0), d, [0.9, 0.8, 0.35], shade(stone, 0.85));
      out.box(at(0, 0, 0.35), d, [0.62, 0.55, 1.1], stone);
      out.box(at(0, 0, 1.45), d, [0.85, 0.75, 0.95], stone);
      out.box(at(0, 0.36, 1.6), d, [0.5, 0.05, 0.62], 0x4d5f78);
      const roof = [
        at(-0.52, -0.46, 2.4),
        at(0.52, -0.46, 2.4),
        at(0.52, 0.46, 2.4),
        at(-0.52, 0.46, 2.4),
      ];
      const tip = at(0, 0, 2.95);
      roof.forEach((a, k) => {
        const b = roof[(k + 1) % 4]!;
        const mid = {
          x: (a.x + b.x) / 2 - p.x,
          y: (a.y + b.y) / 2 - p.y,
          h: 0.5,
        };
        faceTo(out, [a, b, tip], mid, 0x9a5b48);
      });
    } else {
      // A MONUMENT OR A TOMB of no known shape: steps, a die and a top.
      const isTomb = kind === "historic=tomb";
      const tall = clamp(
        parseLengthMetres(f.tags["height"]) ?? (isTomb ? 1.3 : 4.2),
        0.8,
        30,
      );
      const w = isTomb ? 1.1 : clamp(tall * 0.3, 0.8, 5);
      const stone = 0xc4bcab;
      out.box(
        at(0, 0, 0),
        d,
        [w * 1.9, w * 1.9, tall * 0.07],
        shade(stone, 0.86),
      );
      out.box(
        at(0, 0, tall * 0.07),
        d,
        [w * 1.5, w * 1.5, tall * 0.07],
        shade(stone, 0.93),
      );
      out.box(at(0, 0, tall * 0.14), d, [w, w, tall * 0.4], stone);
      out.box(
        at(0, 0, tall * 0.54),
        d,
        [w * 1.18, w * 1.18, tall * 0.05],
        shade(stone, 0.93),
      );
      if (!isTomb)
        lathe(
          out,
          at(0, 0, tall * 0.59),
          [
            [w * 0.4, 0],
            [w * 0.24, tall * 0.34],
            [0, tall * 0.41],
          ],
          4,
          () => stone,
        );
    }
  });
}

type Placed = (along: number, front: number, h: number) => Point3;

function bicycle(
  out: NearDetailBuilder,
  at: Placed,
  m: number,
  rgb: Rgb,
): void {
  const wheel = (f: number): void => {
    const ring = (r: number, k: number): Point3 =>
      at(
        m,
        f + Math.cos((k / 10) * 6.2832) * r,
        0.34 + Math.sin((k / 10) * 6.2832) * r,
      );
    for (let k = 0; k < 10; k += 1)
      bar(out, ring(0.31, k), ring(0.31, k + 1), 0.045, 0x2b2f31);
  };
  wheel(-0.5);
  wheel(0.56);
  bar(out, at(m, -0.5, 0.34), at(m, 0.02, 0.32), 0.05, rgb);
  bar(out, at(m, 0.02, 0.32), at(m, -0.14, 0.85), 0.06, rgb);
  bar(out, at(m, 0.02, 0.32), at(m, 0.44, 0.8), 0.07, rgb);
  bar(out, at(m, 0.56, 0.34), at(m, 0.42, 1.02), 0.05, rgb);
  bar(out, at(m - 0.27, 0.36, 1.03), at(m + 0.27, 0.36, 1.03), 0.045, 0x2b2f31);
  bar(out, at(m, -0.28, 0.9), at(m, -0.03, 0.9), 0.1, 0x2b2f31);
  bar(out, at(m, -0.82, 0.62), at(m, -0.32, 0.7), 0.12, rgb);
}

function scooter(
  out: NearDetailBuilder,
  at: Placed,
  m: number,
  rgb: Rgb,
): void {
  for (const f of [-0.55, 0.6]) {
    for (let k = 0; k < 8; k += 1) {
      const r = (n: number): Point3 =>
        at(
          m,
          f + Math.cos((n / 8) * 6.2832) * 0.2,
          0.25 + Math.sin((n / 8) * 6.2832) * 0.2,
        );
      bar(out, r(k), r(k + 1), 0.11, 0x2b2f31);
    }
  }
  bar(out, at(m, -0.7, 0.55), at(m, 0.0, 0.5), 0.34, rgb);
  bar(out, at(m, -0.7, 0.8), at(m, 0.02, 0.76), 0.24, 0x2b2f31);
  bar(out, at(m, 0.0, 0.32), at(m, 0.45, 0.32), 0.24, rgb);
  bar(out, at(m, 0.6, 0.3), at(m, 0.42, 1.0), 0.2, rgb);
  bar(out, at(m - 0.32, 0.4, 1.02), at(m + 0.32, 0.4, 1.02), 0.06, 0x2b2f31);
}

/* ---------------------------------------------------------- ropeways */

/** The ropes of cable cars and gondolas, their towers and their cabins. */
function addRopeways(site: Site): void {
  const { out, features, frame, box, ground } = site;
  const key = (p: LatLng): string => `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`;
  const pylons = new Map<string, number>();
  for (const f of features) {
    if (f.type !== "node" || f.tags["aerialway"] !== "pylon") continue;
    pylons.set(
      key(f.position),
      clamp(parseLengthMetres(f.tags["height"]) ?? 18, 5, 120),
    );
  }
  for (const f of features) {
    const kind = f.tags["aerialway"] ?? "";
    if (
      f.type !== "way" ||
      !/^(cable_car|gondola|mixed_lift|chair_lift)$/.test(kind)
    )
      continue;
    const pts = f.geometry.map((p) => frame.toEnu(p));
    if (pts.length < 2 || !pts.some((p) => isInBox(box, p))) continue;
    const isBig = kind === "cable_car";
    const tone =
      houseColour(f.tags["colour"]) ??
      [0xc8463c, 0xd9a83a, 0x3d7ea6][
        Math.floor(mixedUnit(featureKey(f), "cabin") * 3)
      ]!;
    const stops = f.geometry.flatMap((g, i) => {
      const p = pts[i]!;
      const isEnd = i === 0 || i === pts.length - 1;
      const tall = pylons.get(key(g));
      if (!isEnd && tall === undefined) return [];
      const h = ground(p) + (tall ?? 7);
      if (tall !== undefined && !isEnd) {
        const [a, b] = [pts[i - 1]!, pts[i + 1]!];
        const s = left(towards(a, b));
        out.at(p, 1020);
        mast(out, up(p, ground(p)), Math.max(tall, 14), false);
        bar(out, up(add(p, s, -3), h), up(add(p, s, 3), h), 0.5, 0x7b8488);
      }
      return [{ p, h }];
    });
    let run = 0;
    stops.slice(1).forEach((b, i) => {
      const a = stops[i]!;
      const lengthM = between(a.p, b.p);
      if (lengthM < 5) return;
      const s = left(towards(a.p, b.p));
      const count = Math.max(4, Math.ceil(lengthM / 20));
      const straight = (t: number): number => a.h + (b.h - a.h) * t;
      const spot = (t: number): EnuPoint => ({
        x: a.p.x + (b.p.x - a.p.x) * t,
        y: a.p.y + (b.p.y - a.p.y) * t,
      });
      // IT HANGS as far as the ground under it allows.
      let sag = lengthM * 0.045;
      for (let k = 1; k < count; k += 1) {
        const t = k / count;
        const room = straight(t) - ground(spot(t)) - (isBig ? 9 : 6);
        sag = Math.min(sag, Math.max(0, room / (4 * t * (1 - t))));
      }
      const rope = (t: number, side: number): Point3 =>
        up(
          add(spot(t), s, side * (isBig ? 4 : 2.6)),
          straight(t) - 4 * sag * t * (1 - t),
        );
      for (const side of [-1, 1]) {
        for (let k = 0; k < count; k += 1) {
          const [p, q] = [rope(k / count, side), rope((k + 1) / count, side)];
          out.at(p, 1020);
          bar(out, p, q, isBig ? 0.3 : 0.2, 0x3d4447);
        }
      }
      const cabins: (readonly [number, number])[] = isBig
        ? [
            [0.36, -1],
            [0.64, 1],
          ]
        : [];
      if (!isBig) {
        for (let m = 45 - (run % 90); m < lengthM; m += 90) {
          if (m < 12) continue;
          cabins.push([m / lengthM, -1], [1 - m / lengthM, 1]);
        }
      }
      run += lengthM;
      const d = towards(a.p, b.p);
      const size = isBig ? ([6.5, 3.2, 3] as const) : ([2.2, 1.8, 2] as const);
      for (const [t, side] of cabins) {
        const top = rope(t, side);
        const foot = { ...top, h: top.h - size[2] - (isBig ? 3 : 1.8) };
        out.at(top, 1020);
        bar(
          out,
          { ...foot, h: foot.h + size[2] },
          top,
          isBig ? 0.4 : 0.2,
          0x3d4447,
        );
        const [long, wide, high] = size;
        out.box(foot, d, [long, wide, high * 0.36], tone);
        out.box(
          { ...foot, h: foot.h + high * 0.36 },
          d,
          [long * 0.97, wide * 0.97, high * 0.44],
          0x33444d,
        );
        out.box(
          { ...foot, h: foot.h + high * 0.8 },
          d,
          [long, wide, high * 0.2],
          tone,
        );
        // Its floor: a cabin is mostly seen from below.
        const e = left(d);
        const corner = (i: number, j: number): Point3 => ({
          ...add(add(foot, d, (i * long) / 2), e, (j * wide) / 2),
          h: foot.h,
        });
        faceTo(
          out,
          [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
          { x: 0, y: 0, h: -1 },
          shade(tone, 0.6),
        );
      }
    });
  }
}

const BUILDERS: Readonly<Record<Tryout, (site: Site) => void>> = {
  passages: addPassages,
  cables: addCables,
  metro: addMetro,
  solar: addSolar,
  masts: addMasts,
  fences: addFences,
  murals: addMurals,
  things: addThings,
  ropeways: addRopeways,
};

/** Adds the trials asked for; an unknown name adds nothing. */
export function addTryouts(
  out: NearDetailBuilder,
  features: readonly OsmFeature[],
  options: TryoutOptions,
): void {
  const { frame, box, tries, groundHeightM } = options;
  if (tries.length === 0) return;
  const plain = { frame, ...(groundHeightM && { groundHeightM }) };
  let houses: Houses | undefined;
  const site: Site = {
    out,
    features,
    frame,
    box,
    plain,
    ground: (p) => {
      const h = groundHeightM?.(frame.toLatLng(p)) ?? 0;
      return Number.isFinite(h) ? h : 0;
    },
    houses: () =>
      (houses ??= new Houses(
        buildBuildings(features, { ...plain, inventedRoofs: true }),
        features,
        frame,
      )),
  };
  for (const name of TRYOUTS) if (tries.includes(name)) BUILDERS[name](site);
}
