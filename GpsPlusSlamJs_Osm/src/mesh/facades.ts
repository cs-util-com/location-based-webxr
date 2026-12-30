/**
 * TRIAL. What stands on and in front of a city's walls and roofs, as plain
 * numbers: every wall with windows, the doors, the shops, and what belongs on
 * roofs and building sites. No geometry: the page makes it near the camera.
 */

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { featureKey, type OsmFeatureKey } from "../model/osm-feature.js";
import { outerRingsOf } from "./facade-rings.js";
import type { BuildingVolume } from "./buildings.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { PlacedFront } from "./wall-fronts.js";
import { mixedUnit as unit } from "./stable-jitter.js";

/** Numbers per wall in `CityFacades.walls`; the order is `WALL` below. */
export const FACADE_WALL = 36;
/** Numbers per door: x, y, ground, normal x, normal y, kind, seed, colour, wide. */
export const FACADE_DOOR = 9;
/** Numbers per shop: x, y, ground, normal x, y, width, height, kind, seed. */
export const FACADE_SHOP = 9;
/** Numbers per item: x, y, foot, yaw, kind, size x, y, up, colour, seed. */
export const FACADE_ITEM = 10;

/** What an item is. */
export const ITEM = {
  solar: 1,
  tankPlastic: 2,
  tankWood: 3,
  garden: 4,
  machine: 5,
  hut: 6,
  skylight: 7,
  cross: 8,
  crescent: 9,
  finial: 10,
  clock: 11,
  crane: 12,
  cabin: 13,
  heap: 14,
  dish: 15,
  vent: 16,
} as const;

export interface CityFacades {
  readonly walls: Float32Array;
  readonly doors: Float32Array;
  readonly shops: Float32Array;
  readonly items: Float32Array;
}

const DEAD_STREETS =
  /^(proposed|construction|corridor|elevator|platform|motorway|motorway_link|steps|path|cycleway|bridleway|track|footway)$/;
const SHOPS =
  /^(restaurant|cafe|fast_food|bar|pub|pharmacy|bank|ice_cream|post_office|biergarten|nightclub|bureau_de_change|dentist|clinic)$/;
const NO_ROOF_ITEMS =
  /^(church|cathedral|chapel|temple|mosque|synagogue|shrine|monastery|roof|carport|garage|garages|shed|hut|greenhouse|ruins|stadium|grandstand|kiosk|tent|tower|bridge|gate|triumphal_arch|container|toilets|construction|silo|storage_tank)$/;
const HALLS =
  /^(industrial|warehouse|retail|supermarket|commercial|factory|manufacture|hangar|sports_hall|sports_centre|train_station)$/;

/** What each front type is dressed as: 0 plain, 1 rich, 2 rich with iron rails, 3 house, 4 glass, 5 shed. */
const DRESS: Readonly<Record<string, number>> = {
  tenement: 1,
  "french-window": 2,
  paired: 1,
  "old-town": 1,
  civic: 1,
  "office-stone": 1,
  "office-brick-tower": 1,
  "school-old": 1,
  "station-old": 1,
  hotel: 1,
  terrace: 3,
  "terrace-wide": 3,
  cottage: 3,
  villa: 3,
  semi: 3,
  "house-warm": 3,
  "house-postwar": 3,
  "house-new": 3,
  "office-glass": 4,
  "office-ribbon": 4,
  "big-box": 5,
  "hall-strip": 5,
  "hall-gates": 5,
  works: 5,
  nave: 6,
};

class PointGrid<T> {
  private readonly cells = new Map<string, T[]>();
  private readonly sizeM: number;
  constructor(sizeM: number) {
    this.sizeM = sizeM;
  }
  private key(x: number, y: number): string {
    return `${Math.floor(x / this.sizeM)},${Math.floor(y / this.sizeM)}`;
  }
  addLine(a: EnuPoint, b: EnuPoint, item: T): void {
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (this.sizeM / 2)),
    );
    let last = "";
    for (let i = 0; i <= steps; i += 1) {
      const key = this.key(
        a.x + ((b.x - a.x) * i) / steps,
        a.y + ((b.y - a.y) * i) / steps,
      );
      if (key === last) continue;
      last = key;
      const list = this.cells.get(key);
      if (list === undefined) this.cells.set(key, [item]);
      else list.push(item);
    }
  }
  near(p: EnuPoint, rings = 1): T[] {
    const found = new Set<T>();
    for (let i = -rings; i <= rings; i += 1)
      for (let j = -rings; j <= rings; j += 1)
        for (const one of this.cells.get(
          this.key(p.x + i * this.sizeM, p.y + j * this.sizeM),
        ) ?? [])
          found.add(one);
    return [...found];
  }
}

interface Seg {
  readonly a: EnuPoint;
  readonly b: EnuPoint;
}

function closest({ a, b }: Seg, p: EnuPoint): EnuPoint {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const l2 = dx * dx + dy * dy;
  const t =
    l2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

export interface FacadeInput {
  readonly features: readonly OsmFeature[];
  readonly fronts: readonly PlacedFront[];
  readonly volumes: readonly BuildingVolume[];
  readonly tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>;
  readonly coloursOf: (volume: BuildingVolume) => {
    readonly wall: number;
    readonly roof: number;
  };
  readonly frame: EnuFrame;
  readonly groundHeightM?: ((position: LatLng) => number) | undefined;
}

export function buildFacades(input: FacadeInput): CityFacades {
  const { features, fronts, volumes, tagsByKey, coloursOf, frame } = input;
  const groundAt = (p: EnuPoint): number =>
    input.groundHeightM?.(frame.toLatLng(p)) ?? 0;
  const warm = Math.abs(frame.origin.lat) < 33;
  const streets = new PointGrid<Seg>(24);
  for (const f of features) {
    const kind = f.tags["highway"];
    if (kind === undefined || DEAD_STREETS.test(kind)) continue;
    if (f.type !== "way" || f.tags["tunnel"] === "yes") continue;
    const line = f.geometry.map((p) => frame.toEnu(p));
    line.forEach((b, i) => {
      if (i > 0) streets.addLine(line[i - 1]!, b, { a: line[i - 1]!, b });
    });
  }
  /** How far the street in front of a wall is, 99 for none. */
  const streetFrom = (p: EnuPoint, n: EnuPoint): number => {
    let best = 99;
    for (const seg of streets.near(p)) {
      const q = closest(seg, p);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best && (q.x - p.x) * n.x + (q.y - p.y) * n.y > d * 0.35)
        best = d;
    }
    return best;
  };

  const covers = coverOf(volumes);
  const walls: number[] = [];
  const grid = new PointGrid<number>(12);
  const bySeed = new Map<string, number>();
  const mainOf = new Map<string, { at: number; score: number }>();
  for (const f of fronts) {
    const colours = coloursOf(f.volume);
    const { solved, choice } = f;
    const parts = (tagsByKey.get(f.volume.feature) ?? {})["building:part"];
    const seed = unit(f.root, "facade");
    bySeed.set(f.root, seed);
    for (const w of f.walls) {
      const at = walls.length / FACADE_WALL;
      const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
      // A WALL INSIDE ANOTHER HOUSE is not seen, and what stands on it would
      // stick out of that one.
      const hidden = [0.2, 0.5, 0.8].filter((t) =>
        covers(
          {
            x: w.a.x + (w.b.x - w.a.x) * t + w.normal.x * 0.35,
            y: w.a.y + (w.b.y - w.a.y) * t + w.normal.y * 0.35,
          },
          w.topM - 1,
        ),
      );
      if (hidden.length > 0) continue;
      const street = f.onGround ? streetFrom(mid, w.normal) : 99;
      const length = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      walls.push(
        ...[w.a.x, w.a.y, w.b.x, w.b.y, w.normal.x, w.normal.y],
        ...[w.baseM, w.topM, w.startM, solved.startM, solved.bayM, solved.bays],
        ...[solved.upperFloors, solved.floorM],
        solved.floorM * solved.groundRatio,
        ...[
          solved.widthShare * solved.bayM,
          solved.heightShare * solved.floorM,
        ],
        solved.sillShare * solved.floorM,
        ...[choice.pattern, choice.ground],
        (f.isMain ? 1 : 0) + (f.isEnd ? 2 : 0) + (f.onGround ? 4 : 0),
        DRESS[choice.id] ?? 0,
        ...[f.rand, colours.wall, colours.roof, street],
        ["old", "interwar", "postwar", "new"].indexOf(choice.era),
        warm ? 1 : 0,
        seed,
        f.onGround ? groundAt(mid) : w.baseM,
        ...[f.free[0], f.free[1]],
        f.volume.heights.totalHeightM - f.volume.heights.eaveHeightM,
        parts === undefined ? 0 : 1,
        length,
        choice.use === "house" ? 1 : choice.use === "flats" ? 2 : 3,
      );
      grid.addLine(w.a, w.b, at);
      if (f.onGround && !f.isEnd) {
        const score = Math.min(length, 12) - street * 0.8;
        const best = mainOf.get(f.root);
        if (best === undefined || score > best.score)
          mainOf.set(f.root, { at, score });
      }
    }
  }
  const W = (at: number, k: number): number => walls[at * FACADE_WALL + k]!;
  /** The nearest wall to a place, with the point on it. */
  const wallNear = (p: EnuPoint, reachM: number, wantsStreet: boolean) => {
    let best: { at: number; q: EnuPoint; score: number } | undefined;
    for (const at of grid.near(p)) {
      const q = closest(
        { a: { x: W(at, 0), y: W(at, 1) }, b: { x: W(at, 2), y: W(at, 3) } },
        p,
      );
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d > reachM || (W(at, 20) & 4) === 0) continue;
      const score = d + (wantsStreet && W(at, 25) > 30 ? 9 : 0);
      if (best === undefined || score < best.score) best = { at, q, score };
    }
    return best;
  };

  const doors: number[] = [];
  const hasDoor = new Set<number>();
  const shops: number[] = [];
  const shopBays = new Set<string>();
  const addDoor = (
    at: number,
    q: EnuPoint,
    kind: number,
    seed: number,
  ): void => {
    doors.push(q.x, q.y, groundAt(q), W(at, 4), W(at, 5));
    doors.push(kind, seed, W(at, 23), W(at, 21));
    hasDoor.add(W(at, 28));
  };
  const level = (tags: OsmTags): boolean =>
    tags["level"] === undefined || /(^|;)\s*0\s*(;|$)/.test(tags["level"]);
  for (const f of features) {
    if (f.type !== "node") continue;
    const { tags } = f;
    const key = featureKey(f);
    if (tags["entrance"] !== undefined && tags["entrance"] !== "no") {
      if (!level(tags)) continue;
      const p = frame.toEnu(f.position);
      const hit = wallNear(p, 1.2, false);
      if (hit === undefined) continue;
      const kind = /garage/.test(tags["entrance"])
        ? 2
        : /main|shop/.test(tags["entrance"]) || W(hit.at, 35) === 3
          ? 1
          : 0;
      addDoor(hit.at, hit.q, kind, unit(key, "door"));
      continue;
    }
  }
  // AFTER THE DOORS, which a shop front leaves free.
  for (const f of features) {
    if (f.type !== "node") continue;
    const { tags } = f;
    const key = featureKey(f);
    const isShop =
      tags["shop"] !== undefined || SHOPS.test(tags["amenity"] ?? "");
    if (!isShop || !level(tags) || tags["shop"] === "vacant") continue;
    const p = frame.toEnu(f.position);
    const hit = wallNear(p, 14, true);
    if (hit === undefined || W(hit.at, 34) < 3) continue;
    addShop(hit.at, hit.q, tags, unit(key, "shop"));
  }
  function addShop(at: number, q: EnuPoint, tags: OsmTags, seed: number): void {
    const [ax, ay] = [W(at, 0), W(at, 1)];
    const along = Math.hypot(q.x - ax, q.y - ay);
    // WHOLE BAYS, as many as make a shop front.
    const bayM = W(at, 10);
    const s0 = W(at, 9) - W(at, 8);
    const many = Math.max(1, Math.round(4.6 / bayM));
    const bays = W(at, 11);
    let first = Math.round((along - s0) / bayM - many / 2);
    first = Math.max(0, Math.min(bays - many, first));
    if (first < 0) return;
    for (let b = first; b < first + many; b += 1) {
      const from = s0 + b * bayM;
      if (from < -0.01 || from + bayM > W(at, 34) + 0.01) return;
      if (shopBays.has(`${at},${b}`)) return;
    }
    const mid = s0 + (first + many / 2) * bayM;
    const dx = (W(at, 2) - ax) / W(at, 34);
    const dy = (W(at, 3) - ay) / W(at, 34);
    const on = { x: ax + dx * mid, y: ay + dy * mid };
    const half = (many * bayM) / 2 + 0.9;
    for (let d = 0; d < doors.length; d += FACADE_DOOR)
      if (Math.hypot(doors[d]! - on.x, doors[d + 1]! - on.y) < half) return;
    for (let b = first; b < first + many; b += 1) shopBays.add(`${at},${b}`);
    const amenity = tags["amenity"] ?? "";
    const kind = /pharmacy/.test(amenity)
      ? 1
      : /cafe|restaurant|bar|pub|fast_food|ice_cream|biergarten/.test(amenity)
        ? 2
        : /bank|post_office|bureau/.test(amenity)
          ? 3
          : /bakery|greengrocer|butcher|florist|deli|convenience/.test(
                tags["shop"] ?? "",
              )
            ? 4
            : 0;
    walls[at * FACADE_WALL + 19] = 1;
    shops.push(on.x, on.y, groundAt(on), W(at, 4), W(at, 5));
    shops.push(many * bayM - 0.25, Math.min(3.9, W(at, 14)), kind, seed);
  }
  // SHOP FRONTS nobody named: ground floors that are built as shops, where a
  // street runs along them.
  for (let at = 0; at * FACADE_WALL < walls.length; at += 1) {
    if (W(at, 19) !== 1 || W(at, 25) > 26 || (W(at, 20) & 6) !== 4) continue;
    const many = Math.max(1, Math.round(4.6 / W(at, 10)));
    const s0 = W(at, 9) - W(at, 8);
    const l = W(at, 34);
    for (let b = 0; b + many <= W(at, 11); b += many) {
      const u = unit(`${Math.round(W(at, 0) * 10)},${b}`, "shop-front");
      if (u > 0.62) continue;
      const s = s0 + (b + many / 2) * W(at, 10);
      if (s < 0 || s > l) continue;
      const on = {
        x: W(at, 0) + ((W(at, 2) - W(at, 0)) * s) / l,
        y: W(at, 1) + ((W(at, 3) - W(at, 1)) * s) / l,
      };
      addShop(at, on, {}, u / 0.62);
    }
  }
  // A HOUSE WITHOUT A MAPPED DOOR gets one, in its best front to a street.
  for (const [root, { at }] of mainOf) {
    const seed = bySeed.get(root) ?? 0;
    if (hasDoor.has(W(at, 28)) || W(at, 21) === 6) continue;
    const bays = W(at, 11);
    const s0 = W(at, 9) - W(at, 8);
    const bay = Math.floor((W(at, 22) / 255) * 0.999 * bays);
    const s = s0 + (bay + 0.5) * W(at, 10);
    if (s < 0.8 || s > W(at, 34) - 0.8 || shopBays.has(`${at},${bay}`))
      continue;
    const l = W(at, 34);
    const q = {
      x: W(at, 0) + ((W(at, 2) - W(at, 0)) * s) / l,
      y: W(at, 1) + ((W(at, 3) - W(at, 1)) * s) / l,
    };
    addDoor(at, q, W(at, 21) === 5 ? 2 : W(at, 35) === 3 ? 1 : 0, seed);
  }

  const items: number[] = [];
  const put = (
    p: EnuPoint,
    foot: number,
    yaw: number,
    kind: number,
    size: readonly [number, number, number],
    colour: number,
    seed: number,
  ): void => {
    items.push(p.x, p.y, foot, yaw, kind, ...size, colour, seed);
  };
  roofItems({ ...input, warm, put });
  worshipItems({ ...input, put });
  siteItems({ ...input, groundAt, put });
  return {
    walls: new Float32Array(walls),
    doors: new Float32Array(doors),
    shops: new Float32Array(shops),
    items: new Float32Array(items),
  };
}

type Put = (
  p: EnuPoint,
  foot: number,
  yaw: number,
  kind: number,
  size: readonly [number, number, number],
  colour: number,
  seed: number,
) => void;

const areaOf = (ring: readonly EnuPoint[]): number => {
  let twice = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  });
  return Math.abs(twice) / 2;
};
const insideRing = (ring: readonly EnuPoint[], p: EnuPoint): boolean => {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  });
  return inside;
};
const edgeFrom = (ring: readonly EnuPoint[], p: EnuPoint): number =>
  ring.reduce((best, a, i) => {
    const q = closest({ a, b: ring[(i + 1) % ring.length]! }, p);
    return Math.min(best, Math.hypot(q.x - p.x, q.y - p.y));
  }, Infinity);
/** The heading of the longest side, and the ring's box along it. */
function boxOf(ring: readonly EnuPoint[]) {
  let [best, yaw] = [0, 0];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > best) [best, yaw] = [l, Math.atan2(b.y - a.y, b.x - a.x)];
  });
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const us = ring.map((p) => p.x * c + p.y * s);
  const vs = ring.map((p) => -p.x * s + p.y * c);
  const [u0, u1] = [Math.min(...us), Math.max(...us)];
  const [v0, v1] = [Math.min(...vs), Math.max(...vs)];
  const at = (u: number, v: number): EnuPoint => ({
    x: u * c - v * s,
    y: u * s + v * c,
  });
  return { yaw, u0, u1, v0, v1, at };
}

/** Whether a volume at least this high stands over a place. */
function coverOf(
  volumes: readonly BuildingVolume[],
): (p: EnuPoint, topM: number) => boolean {
  const cell = 24;
  const cells = new Map<string, BuildingVolume[]>();
  for (const v of volumes) {
    const xs = v.footprint.map((p) => Math.floor(p.x / cell));
    const ys = v.footprint.map((p) => Math.floor(p.y / cell));
    for (let i = Math.min(...xs); i <= Math.max(...xs); i += 1)
      for (let j = Math.min(...ys); j <= Math.max(...ys); j += 1) {
        const list = cells.get(`${i},${j}`);
        if (list === undefined) cells.set(`${i},${j}`, [v]);
        else list.push(v);
      }
  }
  return (p, topM) =>
    (
      cells.get(`${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`) ?? []
    ).some((v) => v.topHeightM >= topM && insideRing(v.footprint, p));
}

function kindOf(
  volume: BuildingVolume,
  tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>,
): string {
  const own = tagsByKey.get(volume.feature) ?? {};
  const outline =
    volume.parentFeature === undefined
      ? undefined
      : tagsByKey.get(volume.parentFeature);
  const kind = own["building"] ?? own["building:part"] ?? "yes";
  return kind === "yes" ? (outline?.["building"] ?? "yes") : kind;
}

function roofItems(
  input: FacadeInput & { readonly warm: boolean; readonly put: Put },
): void {
  const { volumes, tagsByKey, features, frame, warm, put } = input;
  const flat: {
    v: BuildingVolume;
    ring: readonly EnuPoint[];
    box: number[];
  }[] = [];
  for (const v of volumes) {
    const kind = kindOf(v, tagsByKey);
    const { totalHeightM, eaveHeightM } = v.heights;
    const ring = v.footprint;
    const xs = ring.map((p) => p.x);
    const ys = ring.map((p) => p.y);
    if (totalHeightM - eaveHeightM > 0.4) continue;
    flat.push({
      v,
      ring,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    });
    const area = areaOf(ring);
    if (NO_ROOF_ITEMS.test(kind) || area < 45 || totalHeightM < 3) continue;
    const key = v.feature;
    const u = (salt: string): number => unit(key, salt);
    const top = v.topHeightM;
    const box = boxOf(ring);
    const taken: { p: EnuPoint; r: number }[] = [];
    /** A free seeded place `r` metres round, or undefined. */
    const place = (salt: string, r: number): EnuPoint | undefined => {
      for (let i = 0; i < 14; i += 1) {
        const p = box.at(
          box.u0 + u(`${salt}u${i}`) * (box.u1 - box.u0),
          box.v0 + u(`${salt}v${i}`) * (box.v1 - box.v0),
        );
        if (!insideRing(ring, p) || edgeFrom(ring, p) < r + 0.5) continue;
        if (taken.some((t) => Math.hypot(t.p.x - p.x, t.p.y - p.y) < t.r + r))
          continue;
        taken.push({ p, r });
        return p;
      }
      return undefined;
    };
    const add = (
      salt: string,
      item: number,
      size: readonly [number, number, number],
      colour: number,
    ): void => {
      const p = place(salt, Math.hypot(size[0], size[1]) / 2);
      if (p !== undefined) put(p, top, box.yaw, item, size, colour, u(salt));
    };
    const hall = HALLS.test(kind);
    if (hall && area > 500 && totalHeightM < 16) {
      // LONG STRIPS OF GLASS, or solar panels in rows, across the hall.
      const solar = u("solar") < 0.3;
      const wide = box.v1 - box.v0;
      const strips = Math.min(12, Math.floor(wide / (solar ? 5 : 9)));
      for (let i = 0; i < strips; i += 1) {
        const v0 = box.v0 + ((i + 0.5) * wide) / strips;
        const run = stripIn(ring, box, v0);
        if (run === undefined) continue;
        const [a, b] = run;
        const p = box.at((a + b) / 2, v0);
        if (solar) put(p, top, box.yaw, ITEM.solar, [b - a, 3.4, 0], 0, 0.5);
        else
          put(
            p,
            top,
            box.yaw,
            ITEM.skylight,
            [(b - a) * 0.86, 1.6, 0.5],
            0,
            u("sky"),
          );
      }
      if (!solar) add("m0", ITEM.machine, [3.4, 2.2, 1.7], 0xb9bcbc);
      continue;
    }
    if (area > 140 && totalHeightM > 8) {
      add("hut", ITEM.hut, [3.4, 2.8, 2.6], 0xc4bfb5);
      if (area > 700) add("hut2", ITEM.hut, [4.6, 3.4, 2.9], 0xb9b5ad);
    }
    const old = /^(19[0-3]|18)/.test(
      (tagsByKey.get(v.parentFeature ?? key) ?? {})["start_date"] ?? "",
    );
    if (!warm && totalHeightM > 22 && totalHeightM < 90 && area > 180) {
      if (u("wood") < (old ? 0.8 : 0.25))
        add("tank", ITEM.tankWood, [3.6, 3.6, 5.6], 0x7a6350);
    }
    if (warm && totalHeightM < 26) {
      const many = u("tanks") < 0.7 ? 1 + Math.floor(area / 130) : 0;
      for (let i = 0; i < Math.min(5, many); i += 1)
        add(
          `tank${i}`,
          ITEM.tankPlastic,
          [1.25, 1.25, 1.7],
          u("tankc") < 0.6 ? 0x2b2c2e : 0xdfe3e4,
        );
    }
    const gardens = u("garden");
    if (gardens < 0.14 && area > 90 && totalHeightM > 6)
      add(
        "garden",
        ITEM.garden,
        [Math.min(9, Math.sqrt(area) * 0.45), 4.4, 0],
        0x6f8f4d,
      );
    const machines = Math.min(
      7,
      Math.floor(
        area / (kind === "office" || kind === "commercial" ? 90 : 170),
      ),
    );
    for (let i = 0; i < machines; i += 1) {
      const big = u(`big${i}`) < 0.35;
      add(
        `mach${i}`,
        big ? ITEM.machine : ITEM.vent,
        big ? [2.8, 1.7, 1.5] : [0.7, 0.7, 0.9],
        0xb4b8b8,
      );
    }
    if (u("dish") < 0.35 && totalHeightM > 5)
      add("dish", ITEM.dish, [0.9, 0.9, 1.1], 0xdadcdb);
  }
  // MAPPED SOLAR PANELS: laid on the flat roof they stand on.
  for (const f of features) {
    if (
      f.tags["generator:source"] !== "solar" ||
      (f.tags["location"] !== undefined && f.tags["location"] !== "roof")
    )
      continue;
    for (const ring of outerRingsOf(f, frame)) {
      if (ring.length < 3) continue;
      const box = boxOf(ring);
      const mid = box.at((box.u0 + box.u1) / 2, (box.v0 + box.v1) / 2);
      const roof = flat.find(
        (r) =>
          mid.x > r.box[0]! &&
          mid.y > r.box[1]! &&
          mid.x < r.box[2]! &&
          mid.y < r.box[3]! &&
          insideRing(r.ring, mid),
      );
      if (roof === undefined) continue;
      const rows = Math.max(1, Math.round((box.v1 - box.v0) / 2.6));
      for (let i = 0; i < Math.min(40, rows); i += 1) {
        const v0 = box.v0 + ((i + 0.5) * (box.v1 - box.v0)) / rows;
        const run = stripIn(ring, box, v0, 0);
        if (run !== undefined)
          put(
            box.at((run[0] + run[1]) / 2, v0),
            roof.v.topHeightM,
            box.yaw,
            ITEM.solar,
            [run[1] - run[0], 1.8, 0],
            0,
            0.5,
          );
      }
    }
  }
}

/** Where a line along the box lies inside the ring, metres along it. */
function stripIn(
  ring: readonly EnuPoint[],
  box: ReturnType<typeof boxOf>,
  v: number,
  marginM = 1.5,
): readonly [number, number] | undefined {
  let best: [number, number] | undefined;
  let from: number | undefined;
  const step = 1;
  for (let u = box.u0; u <= box.u1 + step; u += step) {
    const p = box.at(u, v);
    const good = insideRing(ring, p) && edgeFrom(ring, p) >= marginM;
    if (good && from === undefined) from = u;
    if (!good && from !== undefined) {
      if (best === undefined || u - from > best[1] - best[0])
        best = [from, u - step];
      from = undefined;
    }
  }
  return best !== undefined && best[1] - best[0] > 3 - marginM
    ? best
    : undefined;
}

const WORSHIP =
  /^(church|cathedral|chapel|basilica|monastery|mosque|temple|synagogue|shrine|pagoda)$/;

function worshipItems(input: FacadeInput & { readonly put: Put }): void {
  const { volumes, tagsByKey, put } = input;
  const groups = new Map<OsmFeatureKey, BuildingVolume[]>();
  for (const v of volumes) {
    const root = v.parentFeature ?? v.enclosingFeature ?? v.feature;
    const tags = tagsByKey.get(root) ?? {};
    if (
      tags["amenity"] !== "place_of_worship" &&
      !WORSHIP.test(tags["building"] ?? "")
    )
      continue;
    groups.set(root, [...(groups.get(root) ?? []), v]);
  }
  for (const [root, group] of groups) {
    const tags = tagsByKey.get(root) ?? {};
    const faith =
      tags["religion"] ??
      (tags["building"] === "mosque"
        ? "muslim"
        : /temple|shrine|pagoda/.test(tags["building"] ?? "")
          ? "other"
          : tags["building"] === "synagogue"
            ? "jewish"
            : "christian");
    const highest = Math.max(...group.map((v) => v.topHeightM));
    const foot = Math.min(
      ...group.map((v) => v.topHeightM - v.heights.totalHeightM),
    );
    const kind =
      faith === "christian"
        ? ITEM.cross
        : faith === "muslim"
          ? ITEM.crescent
          : faith === "jewish"
            ? 0
            : ITEM.finial;
    const done: EnuPoint[] = [];
    for (const v of [...group].sort((a, b) => b.topHeightM - a.topHeightM)) {
      if (kind === 0 || done.length >= 10) break;
      if (v.topHeightM < foot + (highest - foot) * 0.55) continue;
      // ONLY A POINTED TOP: a spire, a dome, the end of a ridge.
      if (v.heights.totalHeightM - v.heights.eaveHeightM < 0.8) continue;
      const area = areaOf(v.footprint);
      const p = v.mesh.positions;
      let at: EnuPoint | undefined;
      let [n, sx, sy] = [0, 0, 0];
      for (let i = 0; i < p.length; i += 3) {
        if (p[i + 1]! < v.topHeightM - 0.05) continue;
        n += 1;
        sx += p[i]!;
        sy -= p[i + 2]!;
        at ??= { x: p[i]!, y: -p[i + 2]! };
      }
      if (n === 0 || at === undefined) continue;
      if (area < 260) at = { x: sx / n, y: sy / n };
      if (done.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < 3)) continue;
      done.push(at);
      const size = Math.max(
        0.5,
        Math.min(4.2, (v.topHeightM - foot) * 0.05, Math.sqrt(area) * 0.5),
      );
      put(
        at,
        v.topHeightM - 0.1,
        boxOf(v.footprint).yaw,
        kind,
        [size, size, size],
        0xc9a44c,
        0,
      );
    }
    // CLOCKS on the tower a town looks at: square, slim, and the highest.
    if (faith !== "christian") continue;
    const tower = group
      .filter((v) => {
        const area = areaOf(v.footprint);
        return (
          area > 14 &&
          area < 170 &&
          v.heights.eaveHeightM > 14 &&
          v.heights.eaveHeightM < 60 &&
          v.footprint.length <= 5
        );
      })
      .sort((a, b) => b.heights.eaveHeightM - a.heights.eaveHeightM)[0];
    if (tower === undefined) continue;
    const eave =
      tower.topHeightM -
      (tower.heights.totalHeightM - tower.heights.eaveHeightM);
    const ring = tower.footprint;
    const turn = signedTwice(ring) > 0 ? 1 : -1;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 3.4) return;
      const out = { x: (turn * (b.y - a.y)) / l, y: (-turn * (b.x - a.x)) / l };
      const r = Math.min(1.7, l * 0.24);
      put(
        {
          x: (a.x + b.x) / 2 + out.x * 0.06,
          y: (a.y + b.y) / 2 + out.y * 0.06,
        },
        eave - r * 2 - 1.2,
        Math.atan2(out.y, out.x),
        ITEM.clock,
        [r, r, r],
        0,
        unit(root, "clock"),
      );
    });
  }
}

const signedTwice = (ring: readonly EnuPoint[]): number =>
  ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);

function siteItems(
  input: FacadeInput & {
    readonly groundAt: (p: EnuPoint) => number;
    readonly put: Put;
  },
): void {
  const { features, volumes, frame, groundAt, put } = input;
  const tops = volumes.map((v) => ({
    p: v.footprint[0]!,
    h: v.heights.totalHeightM,
  }));
  const cranes: EnuPoint[] = [];
  const covers = coverOf(volumes);
  for (const f of features) {
    const site =
      f.tags["landuse"] === "construction" ||
      f.tags["building"] === "construction";
    if (!site) continue;
    const key = featureKey(f);
    for (const ring of outerRingsOf(f, frame)) {
      const area = areaOf(ring);
      if (ring.length < 3 || area < 350) continue;
      const box = boxOf(ring);
      const u = (salt: string): number => unit(key, salt);
      const place = (salt: string, r: number): EnuPoint | undefined => {
        for (let i = 0; i < 20; i += 1) {
          const p = box.at(
            box.u0 + u(`${salt}u${i}`) * (box.u1 - box.u0),
            box.v0 + u(`${salt}v${i}`) * (box.v1 - box.v0),
          );
          if (!insideRing(ring, p) || edgeFrom(ring, p) <= r) continue;
          // NOT ON A HOUSE that stands on the site already.
          if (f.tags["building"] === undefined && covers(p, -Infinity))
            continue;
          return p;
        }
        return undefined;
      };
      const many = Math.min(3, 1 + Math.floor(area / 6000));
      for (let i = 0; i < many; i += 1) {
        const p = place(`crane${i}`, 2);
        if (
          p === undefined ||
          cranes.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 35)
        )
          continue;
        cranes.push(p);
        const near = tops.filter(
          (t) => Math.hypot(t.p.x - p.x, t.p.y - p.y) < 55,
        );
        const high = Math.min(
          110,
          Math.max(30, 16 + Math.max(0, ...near.map((t) => t.h))) + i * 7,
        );
        const jib = Math.max(26, Math.min(52, Math.sqrt(area) * 0.9));
        put(
          p,
          groundAt(p),
          u(`yaw${i}`) * 6.283,
          ITEM.crane,
          [jib, 1.7, high],
          [0xe0a92e, 0xd8c14a, 0xc2473a, 0xdedfdc][Math.floor(u(`c${i}`) * 4)]!,
          u(`s${i}`),
        );
      }
      if (f.tags["building"] !== undefined) continue;
      for (let i = 0; i < Math.min(6, 2 + Math.floor(area / 1500)); i += 1) {
        const p = place(`cabin${i}`, 3.5);
        if (p !== undefined)
          put(
            p,
            groundAt(p),
            box.yaw,
            ITEM.cabin,
            [6, 2.4, u(`h${i}`) < 0.4 ? 5.2 : 2.6],
            [0xd8d9d6, 0x5f7f9c, 0xc9883f][Math.floor(u(`cc${i}`) * 3)]!,
            u(`cs${i}`),
          );
      }
      for (let i = 0; i < Math.min(4, 1 + Math.floor(area / 2500)); i += 1) {
        const p = place(`heap${i}`, 5);
        if (p !== undefined)
          put(
            p,
            groundAt(p),
            u(`hy${i}`) * 6,
            ITEM.heap,
            [8 + u(`hs${i}`) * 5, 6, 2.2 + u(`hh${i}`)],
            0x8c7355,
            u(`hs${i}`),
          );
      }
    }
  }
}
