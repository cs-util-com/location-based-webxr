/**
 * Bushes, dry grass, stones, agaves and cacti on the open ground of dry
 * country, where a damp one has lawn.
 *
 * INVENTED, AND SO ONLY WHERE THE MAP LEAVES ROOM: on ground the city paints as
 * open land, clear of houses, roads, rails, water and everything paved. Parks
 * and mapped lawns are watered and get none.
 *
 * THE SAME AT EVERY VISIT: every place comes from a grid over the whole Earth
 * and everything about a plant from its place in it.
 *
 * @see dry-plants.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { buildingRegionSharesAt } from "../region/building-region.js";
import { climateSharesAt, drynessAt } from "../region/climate.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import {
  addDryPlantModels,
  DRY_PLANT_KINDS,
  toneOf,
  type DryPlantKind,
} from "./dry-plant-models.js";
import {
  NOMINAL_METRES_PER_DEG_LAT,
  NOMINAL_METRES_PER_DEG_LNG_EQUATOR,
  type EnuFrame,
  type EnuPoint,
} from "./enu.js";
import {
  buildGroundTint,
  DEFAULT_GROUND_RGB,
  enuPolygons,
  fillPolygon,
  GROUND_CLASS_NAMES,
  type EnuBox,
  type GroundClass,
} from "./ground-tint.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { isInBox } from "./near-details.js";
import type { NearModelBuilder } from "./near-models.js";
import { isTrackKind } from "./rail-tracks.js";
import { fillPolylineBand, type ByteRaster } from "./raster-band.js";
import { isRoad, roadWidthM } from "./roads.js";
import { mixedBits } from "./stable-jitter.js";

export interface DryPlantOptions {
  readonly frame: EnuFrame;
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: (position: LatLng) => number;
  /** Plants stand inside it only. */
  readonly box: EnuBox;
}

/** One plant or stone. */
export interface DryPlant extends EnuPoint {
  readonly kind: DryPlantKind;
  /** Its own number, 32 bits: all that differs about it comes from it. */
  readonly seed: number;
}

/** A place dries out from this dryness on, and is fully dry country here. */
const DRY_FROM = 0.28;
const DRY_FULL = 0.6;
/** The side of the grid's squares, metres: one plant or none in each. */
const STEP_M = 8;
/** The size of a thicket and of the bare ground beside it, metres. */
const PATCH_M = 34;
/**
 * Plants stand this far from the middle of a box at most, metres. They are seen
 * from a quarter of it, and the whole box would hold six times as many.
 */
const REACH_M = 1000;
/** The raster of what is taken. */
const TEXEL_M = 1.5;
/** Free beside a house, a road's edge and a rail, metres: a footway's width. */
const HOUSE_CLEAR_M = 1.8;
const ROAD_CLEAR_M = 3.5;
const RAIL_CLEAR_M = 4;
const RUNWAY_HALF_M = 35;
const STREAM_HALF_M = 3;

/** What share of its squares each open ground fills; 0 for any other. */
const FILLS: ReadonlyMap<GroundClass | "open", number> = new Map<
  GroundClass | "open",
  number
>([
  ["open", 0.55],
  ["scrub", 0.85],
  ["meadow", 0.6],
  ["sand", 0.25],
  ["residential", 0.2],
  ["institutional", 0.1],
]);

/** How often each kind grows, before the place has its say. */
type Mix = Readonly<Record<DryPlantKind, number>>;

/** What the rules know of a square of about a kilometre. */
interface Country {
  /** 0 for damp country: nothing grows there by this rule. */
  readonly density: number;
  readonly mix: Mix;
}

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/**
 * What grows at a place. CACTI ARE AMERICAN, and the tall ones need winters
 * without hard frost; prickly pears and agaves have also gone wild round the
 * Mediterranean. Elsewhere dry land has bushes, grass and stones.
 */
export function dryCountryAt(at: LatLng): Country {
  const density = clamp01((drynessAt(at) - DRY_FROM) / (DRY_FULL - DRY_FROM));
  const regions = new Map<string, number>(
    buildingRegionSharesAt(at).map(({ kind, share }) => [kind, share]),
  );
  const among = (...names: readonly string[]): number =>
    names.reduce((sum, name) => sum + (regions.get(name) ?? 0), 0);
  const american = among("north-america", "central-america", "south-america");
  const gardened = among("mediterranean");
  const desert =
    climateSharesAt(at).find(({ kind }) => kind === "desert")?.share ?? 0;
  // ALMOST NOTHING GROWS in the great deserts of the old world.
  const bare =
    desert *
    among("north-africa", "sub-saharan-africa", "middle-east", "central-asia");
  const warm = clamp01((38.5 - Math.abs(at.lat)) / 3);
  return {
    density: density * (1 - 0.6 * bare),
    mix: {
      bush: 0.42 * (1 - 0.6 * bare),
      tuft: 0.34 * (1 - 0.3 * bare),
      stone: 0.14 + 0.2 * bare,
      agave: 0.06 * american * (0.3 + 0.7 * warm) + 0.02 * gardened,
      pear: 0.05 * american + 0.02 * gardened,
      barrel: 0.04 * american * warm,
      column: 0.035 * american * warm,
    },
  };
}

const hash = (i: number, j: number, salt: number): number =>
  Math.imul(i, 0x9e3779b1) ^
  Math.imul(j, 0x85ebca6b) ^
  Math.imul(salt, 0xcc9e2d51);
const rollOf = (i: number, j: number, salt: number): number =>
  mixedBits(hash(i, j, salt));
/** The `n`th number in [0, 1) of a plant. */
const drawn = (seed: number, n: number): number =>
  mixedBits(seed ^ Math.imul(n + 1, 0xcc9e2d51));

/** Thick and thin: 0..1, soft over `PATCH_M`, in metres of the world's grid. */
function patchAt(x: number, y: number): number {
  const [i, j] = [Math.floor(x / PATCH_M), Math.floor(y / PATCH_M)];
  const soft = (t: number): number => t * t * (3 - 2 * t);
  const [s, t] = [soft(x / PATCH_M - i), soft(y / PATCH_M - j)];
  const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
  return mix(
    mix(rollOf(i, j, 9), rollOf(i + 1, j, 9), s),
    mix(rollOf(i, j + 1, 9), rollOf(i + 1, j + 1, 9), s),
    t,
  );
}

function pickKind(mix: Mix, roll: number): DryPlantKind {
  const total = DRY_PLANT_KINDS.reduce((sum, kind) => sum + mix[kind], 0);
  let left = roll * total;
  for (const kind of DRY_PLANT_KINDS) {
    left -= mix[kind];
    if (left < 0) return kind;
  }
  return "bush";
}

/** How wide the strip along a line is that nothing may stand in; 0 for none. */
function clearOfLineM({ tags }: OsmFeature): number {
  if (isTrackKind(tags)) return RAIL_CLEAR_M;
  if (tags["waterway"] !== undefined) return STREAM_HALF_M;
  if (tags["aeroway"] !== undefined) return RUNWAY_HALF_M;
  return tags["barrier"] === undefined ? 0 : 1;
}

/** Where a house, a road, a rail or a stream leaves no room. */
function takenGround(
  features: readonly OsmFeature[],
  { frame, box }: DryPlantOptions,
): ByteRaster {
  const [width, height] = [
    Math.ceil((box.maxX - box.minX) / TEXEL_M),
    Math.ceil((box.maxY - box.minY) / TEXEL_M),
  ];
  const taken: ByteRaster = {
    data: new Uint8Array(width * height),
    width,
    height,
    texelM: TEXEL_M,
    originX: box.minX,
    originY: box.minY,
  };
  const line = (feature: OsmFeature, halfM: number): void => {
    if (feature.type !== "way") return;
    const points = feature.geometry.map((p) => frame.toEnu(p));
    fillPolylineBand(taken, points, false, halfM, 1);
  };
  for (const feature of features) {
    if (feature.type === "node" || isBelowSurface(feature)) continue;
    if (isBuilding(feature) || isBuildingPart(feature)) {
      for (const rings of enuPolygons(feature, frame)) {
        fillPolygon(taken.data, taken, box, rings, (data, r, c0, c1) => {
          data.fill(1, r * width + c0, r * width + c1 + 1);
        });
        for (const ring of rings) {
          fillPolylineBand(taken, ring, true, HOUSE_CLEAR_M, 1);
        }
      }
    } else if (isRoad(feature)) {
      line(feature, roadWidthM(feature.tags) / 2 + ROAD_CLEAR_M);
    } else {
      line(feature, clearOfLineM(feature));
    }
  }
  return taken;
}

const valueAt = (raster: ByteRaster, { x, y }: EnuPoint): number | undefined =>
  raster.data[
    Math.floor((y - raster.originY) / raster.texelM) * raster.width +
      Math.floor((x - raster.originX) / raster.texelM)
  ];

/** How thickly a place is grown by what the city paints there. */
function fillOfGround(
  features: readonly OsmFeature[],
  { frame, box }: DryPlantOptions,
): (p: EnuPoint) => number {
  const [sw, ne] = [
    frame.toLatLng({ x: box.minX, y: box.minY }),
    frame.toLatLng({ x: box.maxX, y: box.maxY }),
  ];
  const { landUse, fieldTones, meadowTones, fieldBoundary } =
    DEFAULT_CITY_COLOUR_SCHEME;
  // THE PAINT ITSELF, so that a bush never stands on what looks paved.
  const ground = buildGroundTint(features, {
    frame,
    window: { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng },
    parcels: false,
    builtUpGround: true,
    denseTown: true,
    ground: DEFAULT_GROUND_RGB,
    landUse,
    fieldTones,
    meadowTones,
    fieldBoundary,
  });
  const raster: ByteRaster = { ...ground, data: ground.classes };
  const fills = ["open" as const, ...GROUND_CLASS_NAMES].map(
    (name) => FILLS.get(name) ?? 0,
  );
  return (p) => fills[valueAt(raster, p) ?? -1] ?? 0;
}

/** The squares of the Earth's grid over a box, row by row. */
function* squaresOver(
  frame: EnuFrame,
  box: EnuBox,
): Generator<readonly [i: number, j: number, at: LatLng]> {
  const sw = frame.toLatLng({ x: box.minX, y: box.minY });
  const ne = frame.toLatLng({ x: box.maxX, y: box.maxY });
  const dLat = STEP_M / NOMINAL_METRES_PER_DEG_LAT;
  for (let j = Math.floor(sw.lat / dLat); j * dLat <= ne.lat; j += 1) {
    // ONE WIDTH FOR A WHOLE DEGREE, or the thickets would shear from row to row.
    const band = Math.min(85, Math.abs(Math.round(j * dLat)));
    const dLng =
      STEP_M /
      (NOMINAL_METRES_PER_DEG_LNG_EQUATOR * Math.cos((band * Math.PI) / 180));
    for (let i = Math.floor(sw.lng / dLng); i * dLng <= ne.lng; i += 1) {
      yield [
        i,
        j,
        {
          lat: (j + rollOf(i, j, 1)) * dLat,
          lng: (i + rollOf(i, j, 2)) * dLng,
        },
      ];
    }
  }
}

/** A box as far as {@link REACH_M} about its middle. */
function aroundMiddle({ minX, minY, maxX, maxY }: EnuBox): EnuBox {
  const [x, y] = [(minX + maxX) / 2, (minY + maxY) / 2];
  return {
    minX: Math.max(minX, x - REACH_M),
    minY: Math.max(minY, y - REACH_M),
    maxX: Math.min(maxX, x + REACH_M),
    maxY: Math.min(maxY, y + REACH_M),
  };
}

/** The kind and the place of every plant in the box. */
export function dryPlantsOf(
  features: readonly OsmFeature[],
  asked: DryPlantOptions,
): DryPlant[] {
  const { frame } = asked;
  const box = aroundMiddle(asked.box);
  const options: DryPlantOptions = { ...asked, box };
  // BY THE KILOMETRE: the climate does not change faster, and asking for each
  // plant would cost more than all the rest.
  const countries = new Map<string, Country>();
  const countryAt = ({ lat, lng }: LatLng): Country => {
    const [r, c] = [Math.floor(lat * 100), Math.floor(lng * 100)];
    const key = `${r},${c}`;
    let country = countries.get(key);
    if (country === undefined) {
      country = dryCountryAt({ lat: (r + 0.5) / 100, lng: (c + 0.5) / 100 });
      countries.set(key, country);
    }
    return country;
  };
  // A DAMP CITY PAYS NOTHING. The corners and the middle: a climate is far
  // larger than a box.
  const { minX, minY, maxX, maxY } = box;
  const isDry = [
    [minX, minY],
    [maxX, minY],
    [minX, maxY],
    [maxX, maxY],
    [(minX + maxX) / 2, (minY + maxY) / 2],
  ].some(([x, y]) => countryAt(frame.toLatLng({ x: x!, y: y! })).density > 0);
  if (!isDry) return [];

  const fillAt = fillOfGround(features, options);
  const taken = takenGround(features, options);
  const isFree = (p: EnuPoint): boolean =>
    isInBox(box, p) && valueAt(taken, p) === 0;
  const plants: DryPlant[] = [];
  for (const [i, j, at] of squaresOver(frame, box)) {
    const p = frame.toEnu(at);
    if (!isFree(p)) continue;
    const fill = fillAt(p);
    if (fill === 0) continue;
    const { density, mix } = countryAt(at);
    const patch = patchAt(i * STEP_M, j * STEP_M);
    if (rollOf(i, j, 3) >= fill * density * 2 * patch * patch) continue;
    const seed = hash(i, j, 4);
    const kind = pickKind(mix, drawn(seed, 0));
    plants.push({ ...p, kind, seed });
    plants.push(
      ...companionsOf(p, kind, seed).filter(
        (one) => isFree(one) && fillAt(one) > 0,
      ),
    );
  }
  return plants;
}

/** Grass and stones gather at the foot of a larger plant. */
function companionsOf(
  p: EnuPoint,
  kind: DryPlantKind,
  seed: number,
): DryPlant[] {
  const count = Math.floor(drawn(seed, 1) * (kind === "tuft" ? 4 : 2.6));
  return Array.from({ length: count }, (_, k) => {
    const own = seed ^ Math.imul(k + 1, 0x1b873593);
    const angle = 2 * Math.PI * drawn(own, 2);
    const away = 0.9 + 1.8 * drawn(own, 3);
    return {
      x: p.x + away * Math.cos(angle),
      y: p.y + away * Math.sin(angle),
      kind: drawn(own, 4) < 0.75 ? "tuft" : "stone",
      seed: own,
    };
  });
}

/** Adds the plants of `features` to the models of a city. */
export function addDryPlants(
  models: NearModelBuilder,
  features: readonly OsmFeature[],
  options: DryPlantOptions,
): void {
  const plants = dryPlantsOf(features, options);
  if (plants.length === 0) return;
  const shapes = addDryPlantModels(models);
  const { frame, groundHeightM } = options;
  for (const { x, y, kind, seed } of plants) {
    const choice = shapes[kind];
    const angle = 2 * Math.PI * drawn(seed, 5);
    const size = 0.65 + 0.75 * drawn(seed, 6);
    const ground = groundHeightM?.(frame.toLatLng({ x, y })) ?? 0;
    models.put(
      choice[Math.floor(drawn(seed, 7) * choice.length)]!,
      { x, y, h: Number.isFinite(ground) ? ground : 0 },
      {
        facing: { x: Math.sin(angle), y: Math.cos(angle) },
        size: [
          size * (0.85 + 0.3 * drawn(seed, 8)),
          size * (0.85 + 0.3 * drawn(seed, 9)),
          size * (0.85 + 0.3 * drawn(seed, 10)),
        ],
        tint: toneOf(kind, drawn(seed, 11), drawn(seed, 12)),
      },
    );
  }
}
