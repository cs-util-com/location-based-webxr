/**
 * Small things on roofs, `roofdetails=1` to `3`, by the kind of house, its
 * size and its roof:
 *
 * 1. chimneys on sloped roofs, roof boxes (stairs, lifts) on large flat ones
 * 2. also air vents and a low parapet on flat roofs
 * 3. also dormers on steep roofs
 *
 * EVERYTHING IS A BOX, so a whole map cell is one draw. The places are drawn
 * from the house's own key, so a visit repeats.
 *
 * @see roof-details.ts.md
 */

import { signedArea2, unit, type BuildingVolume, type EnuPoint } from "osm-h3";

/**
 * Numbers per box: metres east, north and up of the middle of its base, yaw,
 * width, height, depth, and its packed sRGB colour.
 */
export const ROOF_ITEM = 8;

type Tags = Readonly<Record<string, string | undefined>>;

const BRICK = [0x9a5f4c, 0x8c7a6c, 0xa89f94] as const;
const HUT = 0xb3b0a9;
const VENT = 0x9ba1a5;
const PARAPET = 0xb9b3a8;
const DORMER = 0xcbc3b4;
const DORMER_ROOF = 0x8b7f78;
const WINDOW = 0x34434d;

/** Kinds of building that carry none of it. */
const BARE: ReadonlySet<string> = new Set([
  ...["church", "cathedral", "chapel", "temple", "mosque", "synagogue"],
  ...["shrine", "monastery", "roof", "carport", "garage", "garages", "shed"],
  ...["hut", "greenhouse", "ruins", "stadium", "grandstand", "kiosk", "tent"],
  ...["tower", "bridge", "gate", "triumphal_arch", "container", "toilets"],
]);
/** Kinds without a hearth: larger machines, no chimney. */
const WORKPLACES: ReadonlySet<string> = new Set([
  ...["commercial", "office", "retail", "industrial", "warehouse", "hospital"],
  ...["supermarket", "train_station", "parking", "hangar", "school"],
]);

/** Below this a roof is a shed's, square metres. */
const SMALLEST_M2 = 35;
const PARAPET_M = 0.55;
/** A steeper roof is taken for a spire, a flatter one gives no room. */
const DORMER_SLOPE = { least: 0.45, most: 2.2 };
const DORMER_RISE_M = 2.4;

interface RoofPoint {
  readonly heightM: number;
  /** How far the roof falls per metre, towards the east and the north. */
  readonly fall: EnuPoint;
}

/** The roof over a place, from the drawn mesh; undefined beside the house. */
export function roofHeightAt(
  volume: BuildingVolume,
  p: EnuPoint,
): RoofPoint | undefined {
  const { positions, indices } = volume.mesh;
  let best: RoofPoint | undefined;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [
      indices[t]! * 3,
      indices[t + 1]! * 3,
      indices[t + 2]! * 3,
    ];
    // ENU north is stored as -z.
    const [ax, ay] = [positions[a]!, -positions[a + 2]!];
    const [ux, uy] = [positions[b]! - ax, -positions[b + 2]! - ay];
    const [vx, vy] = [positions[c]! - ax, -positions[c + 2]! - ay];
    const area = ux * vy - uy * vx;
    // A wall has no area from above.
    if (Math.abs(area) < 1e-6) continue;
    const [px, py] = [p.x - ax, p.y - ay];
    const s = (px * vy - py * vx) / area;
    const r = (ux * py - uy * px) / area;
    if (s < -1e-6 || r < -1e-6 || s + r > 1 + 1e-6) continue;
    const up = positions[a + 1]!;
    const du = positions[b + 1]! - up;
    const dv = positions[c + 1]! - up;
    const heightM = up + s * du + r * dv;
    if (best !== undefined && heightM <= best.heightM) continue;
    best = {
      heightM,
      fall: {
        x: -(du * vy - dv * uy) / area,
        y: -(dv * ux - du * vx) / area,
      },
    };
  }
  return best;
}

/** Metres from `p` to the outline. */
function edgeDistance(ring: readonly EnuPoint[], p: EnuPoint): number {
  let nearest = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) continue;
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
    const t = Math.max(0, Math.min(1, along));
    nearest = Math.min(
      nearest,
      Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y),
    );
  }
  return nearest;
}

/** One house under construction: its roof and what was put on it. */
interface House {
  readonly key: string;
  readonly volume: BuildingVolume;
  readonly ring: readonly EnuPoint[];
  readonly areaM2: number;
  /** The yaw of its longest wall: everything stands square to it. */
  readonly yaw: number;
  readonly put: (
    at: EnuPoint,
    up: number,
    yaw: number,
    size: readonly [number, number, number],
    colour: number,
  ) => void;
}

/** Seeded places on the roof, at least `marginM` inside the outline. */
function placesOn(
  { key, volume, ring }: House,
  salt: string,
  tries: number,
  marginM: number,
): (RoofPoint & { readonly at: EnuPoint })[] {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
  const [spanX, spanY] = [Math.max(...xs) - minX, Math.max(...ys) - minY];
  const places = [];
  for (let i = 0; i < tries; i++) {
    const at = {
      x: minX + unit(`${key}${i}`, `${salt}x`) * spanX,
      y: minY + unit(`${key}${i}`, `${salt}y`) * spanY,
    };
    if (edgeDistance(ring, at) < marginM) continue;
    const roof = roofHeightAt(volume, at);
    if (roof !== undefined) places.push({ ...roof, at });
  }
  return places;
}

/** The first `count` of `places` that keep `apartM` from each other. */
function spread<T extends { readonly at: EnuPoint }>(
  places: readonly T[],
  count: number,
  apartM: number,
): T[] {
  const kept: T[] = [];
  for (const place of places) {
    if (kept.length === count) break;
    const free = kept.every(
      ({ at }) => Math.hypot(at.x - place.at.x, at.y - place.at.y) >= apartM,
    );
    if (free) kept.push(place);
  }
  return kept;
}

/** Chimneys near the ridge: the highest of some seeded places. */
function chimneys(house: House): void {
  const colour = BRICK[Math.floor(unit(house.key, "brick") * BRICK.length)]!;
  const places = placesOn(house, "chimney", 14, 0.9).sort(
    (a, b) => b.heightM - a.heightM,
  );
  const count = Math.min(3, 1 + Math.floor(house.areaM2 / 170));
  for (const { at, heightM } of spread(places, count, 4)) {
    house.put(at, heightM - 0.7, house.yaw, [0.95, 1.95, 0.6], colour);
  }
}

/** The huts over stairs and lifts of a large flat roof. */
function roofHuts(house: House, workplace: boolean): void {
  if (house.areaM2 < 140 || house.volume.heights.totalHeightM < 9) return;
  const count = Math.min(3, 1 + Math.floor(house.areaM2 / 600));
  const size = workplace
    ? ([4.6, 2.6, 3.4] as const)
    : ([3.2, 2.4, 2.6] as const);
  for (const place of spread(placesOn(house, "hut", 16, 2.9), count, 8)) {
    house.put(place.at, place.heightM - 0.05, house.yaw, size, HUT);
  }
}

function vents(house: House, workplace: boolean): void {
  const count = Math.min(6, 1 + Math.floor(house.areaM2 / 110));
  for (const place of spread(placesOn(house, "vent", 20, 1.4), count, 2.2)) {
    const size = workplace
      ? ([1.9, 1.15, 1.2] as const)
      : ([0.6, 0.75, 0.6] as const);
    house.put(place.at, place.heightM - 0.05, house.yaw, size, VENT);
  }
}

/** Walls of a ring, each with its length, middle and the way out. */
function wallsOf(ring: readonly EnuPoint[]) {
  const side = signedArea2(ring) > 0 ? 1 : -1;
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const lengthM = Math.hypot(b.x - a.x, b.y - a.y);
    if (lengthM < 0.4) return [];
    return [
      {
        a,
        lengthM,
        along: { x: (b.x - a.x) / lengthM, y: (b.y - a.y) / lengthM },
        out: {
          x: (side * (b.y - a.y)) / lengthM,
          y: (-side * (b.x - a.x)) / lengthM,
        },
      },
    ];
  });
}

function parapet(house: House): void {
  // A ROUND HOUSE of many short walls would cost a box for each.
  const walls = wallsOf(house.ring);
  if (walls.length > 24) return;
  for (const { a, lengthM, along, out } of walls) {
    const at = {
      x: a.x + (along.x * lengthM) / 2 - out.x * 0.14,
      y: a.y + (along.y * lengthM) / 2 - out.y * 0.14,
    };
    const yaw = -Math.atan2(out.x, out.y);
    const up = house.volume.topHeightM - 0.05;
    house.put(at, up, yaw, [lengthM, PARAPET_M, 0.26], PARAPET);
  }
}

/** A row of dormers over each wall whose roof slopes down to it. */
function dormers(house: House): void {
  const { eaveHeightM, totalHeightM } = house.volume.heights;
  if (totalHeightM - eaveHeightM < DORMER_RISE_M || eaveHeightM < 4.5) return;
  // NOT EVERY HOUSE HAS THEM.
  if (unit(house.key, "dormers") > 0.6) return;
  for (const { a, lengthM, along, out } of wallsOf(house.ring)) {
    const count = Math.min(6, Math.floor((lengthM - 1.5) / 3.6));
    const yaw = -Math.atan2(out.x, out.y);
    for (let i = 0; i < count; i++) {
      const s = (lengthM * (i + 0.5)) / count;
      const on = (inM: number): EnuPoint => ({
        x: a.x + along.x * s - out.x * inM,
        y: a.y + along.y * s - out.y * inM,
      });
      const roof = roofHeightAt(house.volume, on(1));
      const slope = roof && roof.fall.x * out.x + roof.fall.y * out.y;
      if (roof === undefined || slope === undefined) continue;
      if (slope < DORMER_SLOPE.least || slope > DORMER_SLOPE.most) continue;
      // AS DEEP AS IT TAKES to reach the slope behind its own top.
      const deepM = 1.45 / slope;
      const back = roofHeightAt(house.volume, on(1 + deepM));
      if (back === undefined || back.heightM < roof.heightM + 1.2) continue;
      const up = roof.heightM - 0.05;
      house.put(on(1 + deepM / 2), up, yaw, [1.35, 1.4, deepM], DORMER);
      const lid = [1.65, 0.13, deepM + 0.25] as const;
      house.put(on(0.9 + deepM / 2), up + 1.4, yaw, lid, DORMER_ROOF);
      house.put(on(0.99), up + 0.3, yaw, [0.95, 0.95, 0.06], WINDOW);
    }
  }
}

/** The yaw of the ring's longest wall. */
function yawOfLongest(ring: readonly EnuPoint[]): number {
  const [longest] = wallsOf(ring).sort((a, b) => b.lengthM - a.lengthM);
  return longest === undefined ? 0 : -Math.atan2(longest.out.x, longest.out.y);
}

/**
 * The boxes of look `look` on the roofs of `volumes`, `ROOF_ITEM` numbers
 * each. `tagsOf` gives the tags of a volume's feature.
 */
export function roofDetails(
  look: number,
  volumes: readonly BuildingVolume[],
  tagsOf: (key: string) => Tags | undefined,
): Float32Array {
  const items: number[] = [];
  for (const volume of volumes) {
    const tags = tagsOf(volume.feature) ?? {};
    const own = tags["building"] ?? tags["building:part"] ?? "yes";
    const kind =
      own === "yes" && volume.parentFeature !== undefined
        ? (tagsOf(volume.parentFeature)?.["building"] ?? "yes")
        : own;
    const ring = volume.footprint;
    const areaM2 = Math.abs(signedArea2(ring)) / 2;
    if (BARE.has(kind) || areaM2 < SMALLEST_M2) continue;
    const house: House = {
      key: volume.feature,
      volume,
      ring,
      areaM2,
      yaw: yawOfLongest(ring),
      put: (at, up, yaw, [width, height, depth], colour) => {
        items.push(at.x, at.y, up, yaw, width, height, depth, colour);
      },
    };
    const workplace = WORKPLACES.has(kind);
    const { eaveHeightM, totalHeightM } = volume.heights;
    if (totalHeightM - eaveHeightM < 0.5) {
      roofHuts(house, workplace);
      if (look >= 2) {
        vents(house, workplace);
        if (totalHeightM > 6) parapet(house);
      }
      continue;
    }
    if (!workplace) chimneys(house);
    if (look >= 3) dormers(house);
  }
  return new Float32Array(items);
}
