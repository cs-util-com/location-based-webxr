/**
 * Where grass grows round the middle of a city, what kind of grass it is and
 * how far the nearest edge is: one byte a square metre. Nothing is placed here:
 * `three/grass-field.ts` grows the blades near the camera from it.
 *
 * THE ROOM IS PART OF THE ANSWER. A tuft is wider than a texel, so a yes or no
 * alone would let it hang over every kerb.
 *
 * @see grass-cover.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { boundsOf } from "../spatial/clip.js";
import { isSolidBarrier, resolveBarrier } from "./barriers.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import {
  buildGroundTint,
  enuPolygons,
  fillPolygon,
  GROUND_CLASS_NAMES,
  type EnuBox,
  type GroundClass,
} from "./ground-tint.js";
import { FIELD_TONE_COUNT, MEADOW_TONE_COUNT } from "./field-parcels.js";
import { pavementSides, PAVEMENT_WIDTH_M } from "./pavements.js";
import { isRailTrack } from "./rail-tracks.js";
import { isRoad, roadWidthM } from "./roads.js";

export type GrassKind = "lawn" | "park" | "meadow" | "open" | "rough" | "marsh";

/** One kind of grass in one of the ground's colours. */
export interface GrassSlot {
  readonly kind: GrassKind;
  /** The entry of the ground tint's palette it stands on. */
  readonly palette: number;
  /** How high its blades usually are, metres. */
  readonly heightM: number;
}

const HEIGHT_M: Readonly<Record<GrassKind, number>> = {
  lawn: 0.09,
  park: 0.12,
  open: 0.27,
  meadow: 0.42,
  rough: 0.5,
  marsh: 0.7,
};

const slot = (kind: GrassKind, palette: number): GrassSlot => ({
  kind,
  palette,
  heightM: HEIGHT_M[kind],
});

const ofClass = (kind: GrassKind, cls: GroundClass): GrassSlot =>
  slot(kind, GROUND_CLASS_NAMES.indexOf(cls) + 1);

/** The ground tint's palette: 0, the classes, field tones, meadow tones, edges. */
const MEADOW_TONES_FROM = GROUND_CLASS_NAMES.length + 1 + FIELD_TONE_COUNT;
const MEADOW_EDGE = MEADOW_TONES_FROM + MEADOW_TONE_COUNT + 1;

/**
 * What the low four bits of a byte name, less one. NO PITCH: its lines are
 * painted on the ground and blades would hide them.
 */
export const GRASS_SLOTS: readonly GrassSlot[] = Object.freeze([
  slot("open", 0),
  ofClass("lawn", "grass"),
  ofClass("lawn", "cemetery"),
  ofClass("park", "park"),
  ofClass("meadow", "meadow"),
  ...Array.from({ length: MEADOW_TONE_COUNT }, (_, i) =>
    slot("meadow", MEADOW_TONES_FROM + i),
  ),
  slot("meadow", MEADOW_EDGE),
  ofClass("open", "orchard"),
  ofClass("rough", "scrub"),
  ofClass("marsh", "wetland"),
]);

/** Plain data: this crosses a worker boundary. */
export interface GrassCover {
  /**
   * Row by row from the south-west, a metre a texel: 0 for no grass, else the
   * slot plus one in the low four bits and the room in the high ones, in
   * {@link GRASS_CLEARANCE_STEP_M}.
   */
  readonly data: Uint8Array;
  /** Texels a side, 0 where no grass grows at all. */
  readonly side: number;
  /** The south-west corner, ENU metres. */
  readonly originX: number;
  readonly originY: number;
}

/** A step of the room in a byte, metres: 15 of them are 2.25 m. */
export const GRASS_CLEARANCE_STEP_M = 0.15;
const MAX_STEPS = 15;
const MAX_ROOM_M = MAX_STEPS * GRASS_CLEARANCE_STEP_M;

/**
 * Half the side of what is worked out, metres: blades are seen for 92 m, so the
 * eye can go 290 m before a new map. 512 took two thirds more time.
 */
const HALF_M = 384;

/** Free of grass beside a rail's ballast and a wall, metres. */
const TRACK_HALF_M = 1.9;

export interface GrassCoverOptions {
  readonly frame: EnuFrame;
  /** The ground that is painted: nowhere outside is anything known. */
  readonly box: EnuBox;
  /** Grass is worked out round this place. Default the middle of the box. */
  readonly middle?: EnuPoint;
  /** Whether ground without any land use is open country, not bare town. */
  readonly openCountry: boolean;
  /** Whether the ground's fields and meadows have tones. Default false. */
  readonly parcels?: boolean;
}

/** What is drawn on the ground and not painted into it: no grass on it. */
const COVERED_BY_KEY: Readonly<Record<string, ReadonlySet<string>>> = {
  landuse: new Set(["flowerbed"]),
  natural: new Set(["shrubbery", "bare_rock", "rock", "scree", "shingle"]),
  railway: new Set(["platform"]),
  public_transport: new Set(["platform"]),
  golf: new Set(["bunker"]),
};

const isCovered = (feature: OsmFeature): boolean =>
  isBuilding(feature) ||
  isBuildingPart(feature) ||
  Object.entries(COVERED_BY_KEY).some(([key, values]) =>
    values.has(feature.tags[key] ?? ""),
  );

/** Half the width of what runs along a way, metres; undefined for nothing. */
function bandHalfM(
  feature: Extract<OsmFeature, { type: "way" }>,
): number | undefined {
  const { tags } = feature;
  if (isRoad(feature)) {
    const sides = pavementSides(tags).includes("yes") ? PAVEMENT_WIDTH_M : 0;
    return roadWidthM(tags) / 2 + sides;
  }
  if (isRailTrack(feature)) return TRACK_HALF_M;
  if (isSolidBarrier(feature)) {
    return resolveBarrier(tags).thicknessM / 2;
  }
  return undefined;
}

/** Beside the square still asked for: a wide street, a town's houses, metres. */
const MARGIN_M = 60;

/**
 * The features that can reach the square. A dense map holds ten times as many,
 * and each of the steps below would look at all of them.
 */
function featuresNear(
  features: readonly OsmFeature[],
  near: EnuBox,
  frame: EnuFrame,
): OsmFeature[] {
  const sw = frame.toLatLng({
    x: near.minX - MARGIN_M,
    y: near.minY - MARGIN_M,
  });
  const ne = frame.toLatLng({
    x: near.maxX + MARGIN_M,
    y: near.maxY + MARGIN_M,
  });
  return features.filter((feature) => {
    if (feature.type === "node") return false;
    // THE SEA is worked out from the whole coast, and a relation is an area
    // whose members lie anywhere.
    if (feature.type === "relation") return true;
    if (feature.tags["natural"] === "coastline") return true;
    const bounds = boundsOf(feature.geometry);
    return (
      bounds !== undefined &&
      bounds.south < ne.lat &&
      bounds.north > sw.lat &&
      bounds.west < ne.lng &&
      bounds.east > sw.lng
    );
  });
}

/** A new one each time: a worker gives the buffer of what it sends away. */
const noGrass = (): GrassCover => ({
  data: new Uint8Array(0),
  side: 0,
  originX: 0,
  originY: 0,
});

export function buildGrassCover(
  all: readonly OsmFeature[],
  options: GrassCoverOptions,
): GrassCover {
  const near = squareRound(options.middle, options.box);
  const side = near.maxX - near.minX;
  if (!(side > 1)) return noGrass();
  const features = featuresNear(all, near, options.frame);
  const data = slotsOf(features, near, side, options);
  if (!data.some((v) => v !== 0)) return noGrass();
  clearCovered(data, side, near, features, options.frame);
  const room = roomByTexels(data, side);
  clearBesideWays(room, side, near, features, options.frame);
  for (let i = 0; i < data.length; i += 1) {
    const steps = Math.floor(room[i]! / GRASS_CLEARANCE_STEP_M);
    data[i] = data[i] === 0 || steps < 1 ? 0 : data[i]! | (steps << 4);
  }
  return data.some((v) => v !== 0)
    ? { data, side, originX: near.minX, originY: near.minY }
    : noGrass();
}

/** Takes the grass from under what is drawn on the ground. */
function clearCovered(
  data: Uint8Array,
  side: number,
  near: EnuBox,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  const plan = { width: side, height: side, texelM: 1 };
  for (const feature of features) {
    if (feature.type === "node" || isBelowSurface(feature)) continue;
    if (!isCovered(feature)) continue;
    for (const rings of enuPolygons(feature, frame)) {
      fillPolygon(data, plan, near, rings, (_, r, c0, c1) => {
        data.fill(0, r * side + c0, r * side + c1 + 1);
      });
    }
  }
}

/** Takes the room that streets, tracks and walls need. */
function clearBesideWays(
  room: Float32Array,
  side: number,
  near: EnuBox,
  features: readonly OsmFeature[],
  frame: EnuFrame,
): void {
  for (const feature of features) {
    if (feature.type !== "way" || isBelowSurface(feature)) continue;
    const half = bandHalfM(feature);
    if (half === undefined) continue;
    const line = feature.geometry.map((p) => frame.toEnu(p));
    for (let i = 1; i < line.length; i += 1) {
      roomBeside(room, side, near, line[i - 1]!, line[i]!, half);
    }
  }
}

/**
 * A square in `box` on whole metres, as near round `middle` as the box allows:
 * beside the edge of the map the eye stands off its middle, and still in it.
 */
function squareRound(middle: EnuPoint | undefined, box: EnuBox): EnuBox {
  const [x0, y0] = [Math.ceil(box.minX), Math.ceil(box.minY)];
  const [x1, y1] = [Math.floor(box.maxX), Math.floor(box.maxY)];
  const side = Math.min(2 * HALF_M, x1 - x0, y1 - y0);
  const from = (at: number, low: number, high: number): number =>
    Math.max(low, Math.min(high - side, Math.round(at - side / 2)));
  const minX = from(middle?.x ?? (x0 + x1) / 2, x0, x1);
  const minY = from(middle?.y ?? (y0 + y1) / 2, y0, y1);
  return { minX, minY, maxX: minX + side, maxY: minY + side };
}

/** The slot plus one of each texel, as the ground is painted. */
function slotsOf(
  features: readonly OsmFeature[],
  near: EnuBox,
  side: number,
  { frame, openCountry, parcels = false }: GrassCoverOptions,
): Uint8Array {
  const sw = frame.toLatLng({ x: near.minX, y: near.minY });
  const ne = frame.toLatLng({ x: near.maxX, y: near.maxY });
  const { ground, landUse, fieldTones, meadowTones, fieldBoundary } =
    DEFAULT_CITY_COLOUR_SCHEME;
  const tint = buildGroundTint(features, {
    // ONLY THE CLASSES ARE READ: which colours is all the same.
    ...{ ground, landUse, fieldTones, meadowTones, fieldBoundary },
    frame,
    window: { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng },
    texelM: 1,
    parcels,
    builtUpGround: openCountry,
    denseTown: true,
  });
  const slotOf = new Uint8Array(256);
  GRASS_SLOTS.forEach(({ palette }, i) => {
    if (palette !== 0 || openCountry) slotOf[palette] = i + 1;
  });
  const data = new Uint8Array(side * side);
  const columns = Math.min(side, tint.width);
  for (let r = 0; r < Math.min(side, tint.height); r += 1) {
    for (let c = 0; c < columns; c += 1) {
      data[r * side + c] = slotOf[tint.classes[r * tint.width + c]!]!;
    }
  }
  return data;
}

/**
 * How far each texel is from the nearest one without grass, metres: two sweeps
 * that add up steps, which is up to a twelfth too far on a slant.
 */
function roomByTexels(data: Uint8Array, side: number): Float32Array {
  const room = new Float32Array(data.length);
  const slant = 1.34;
  // A texel's edge is half a metre nearer than its middle.
  const first = 0.5;
  const sweep = (at: number, back: number, up: number): void => {
    if (data[at] === 0) return;
    room[at] = Math.min(
      room[at]!,
      room[at - back]! + 1,
      room[at - up]! + 1,
      room[at - up - back]! + slant,
      room[at - up + back]! + slant,
    );
  };
  for (let i = 0; i < data.length; i += 1) {
    room[i] = data[i] === 0 ? first - 1 : MAX_ROOM_M;
  }
  for (let r = 1; r < side - 1; r += 1) {
    for (let c = 1; c < side - 1; c += 1) sweep(r * side + c, 1, side);
  }
  for (let r = side - 2; r > 0; r -= 1) {
    for (let c = side - 2; c > 0; c -= 1) sweep(r * side + c, -1, -side);
  }
  return room;
}

/** Takes from the room what lies within `half` of the segment a to b. */
function roomBeside(
  room: Float32Array,
  side: number,
  near: EnuBox,
  a: EnuPoint,
  b: EnuPoint,
  half: number,
): void {
  const reach = half + MAX_ROOM_M;
  const first = (v: number, from: number) =>
    Math.max(0, Math.floor(v - reach - from));
  const last = (v: number, from: number) =>
    Math.min(side - 1, Math.ceil(v + reach - from));
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const square = dx * dx + dy * dy;
  const r1 = last(Math.max(a.y, b.y), near.minY);
  const c0 = first(Math.min(a.x, b.x), near.minX);
  const c1 = last(Math.max(a.x, b.x), near.minX);
  for (let r = first(Math.min(a.y, b.y), near.minY); r <= r1; r += 1) {
    const py = near.minY + r + 0.5 - a.y;
    for (let c = c0; c <= c1; c += 1) {
      const at = r * side + c;
      if (room[at]! <= 0) continue;
      const px = near.minX + c + 0.5 - a.x;
      const t =
        square > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / square)) : 0;
      const away = Math.hypot(px - t * dx, py - t * dy) - half;
      if (away < room[at]!) room[at] = away;
    }
  }
}

/** The grass at a place, as the page's shader reads it; undefined for none. */
export function grassAt(
  cover: GrassCover,
  { x, y }: EnuPoint,
): { readonly slot: GrassSlot; readonly roomM: number } | undefined {
  const c = Math.floor(x - cover.originX);
  const r = Math.floor(y - cover.originY);
  if (c < 0 || r < 0 || c >= cover.side || r >= cover.side) return undefined;
  const value = cover.data[r * cover.side + c]!;
  if (value === 0) return undefined;
  return {
    slot: GRASS_SLOTS[(value & 15) - 1]!,
    roomM: (value >> 4) * GRASS_CLEARANCE_STEP_M,
  };
}
