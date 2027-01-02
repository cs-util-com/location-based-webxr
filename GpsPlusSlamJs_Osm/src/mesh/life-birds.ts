/**
 * Where a city's birds are: flocks that circle over water and squares, groups
 * that swim, rows that follow a canal, and single ones on a bank.
 *
 * A BIRD NEVER FLIES THROUGH A HOUSE: each flock gets the widest circle whose
 * roofs and bridges it can clear at a height birds fly at, or none.
 *
 * @see life-birds.ts.md
 */

import { isBelowSurface } from "../model/below-surface.js";
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import type { Climate } from "../region/index.js";
import { BIRDS, birdOf, type Bird, type BirdHabitat } from "./bird-kinds.js";
import type { EnuPoint } from "./enu.js";
import { enuPolygons, isPedestrianArea, polygonAreaM2 } from "./ground-tint.js";
import { LIFE_COVER, type LifeGround } from "./life-ground.js";
import {
  joinedPaths,
  lifePaths,
  type LifePath,
  type PathPiece,
} from "./life-paths.js";
import { gridPlaces, lifeRandom, seedOfId } from "./life-random.js";
import { dedupe } from "./roads.js";

/**
 * The numbers per flock: east, up and minus north of the middle of its circle
 * on the ground, its radius, the height it flies at, the kind (an index of
 * `BIRDS`), how many, the seed, and where its perches start and how many.
 */
export const FLOCK_FIELDS = 10;
/** East, up, minus north. */
export const PERCH_FIELDS = 3;
/**
 * The numbers per group on the water or a bank: east, up and minus north, how
 * far they move about, the kind, how many, the seed.
 */
export const BIRD_GROUP_FIELDS = 7;

/** The kind of the paths that rows of ducks follow. */
export const DUCK_ROW = "duck-row";

/** Plain buffers: this crosses a worker boundary. */
export interface Birds {
  readonly flocks: Float32Array;
  readonly perches: Float32Array;
  readonly groups: Float32Array;
}

export interface BirdOptions {
  readonly ground: LifeGround;
  readonly climate: Climate;
  /** Metres the page draws its squares over the ground. */
  readonly roadLiftM: number;
}

const { house, water, road, rail, bridge, sea } = LIFE_COVER;

/** Room over the tallest thing under a circle, metres. */
const CLEAR_M = 4;
/** Over land birds keep over the trees, metres. */
const OVER_TREES_M = 13;
const OVER_WATER_M = 5;

/** A circle birds can fly: none where the houses stand too high and close. */
export function flightOver(
  ground: LifeGround,
  place: EnuPoint,
  radii: readonly number[],
  highestM: number,
): { readonly radiusM: number; readonly heightM: number } | undefined {
  for (const radiusM of radii) {
    const top = ground.topWithin(place, radiusM + 3);
    const isOpen = ground.isAll(place, radiusM, water, bridge | house);
    const heightM = Math.max(
      isOpen ? OVER_WATER_M : OVER_TREES_M,
      top === 0 ? 0 : top + CLEAR_M,
    );
    if (heightM <= highestM) return { radiusM, heightM };
  }
  return undefined;
}

/** Collects the birds' places. */
class Aviary {
  readonly flocks: number[] = [];
  readonly perches: number[] = [];
  readonly groups: number[] = [];

  private readonly ground: LifeGround;

  constructor(ground: LifeGround) {
    this.ground = ground;
  }

  flock(
    place: EnuPoint,
    flight: { readonly radiusM: number; readonly heightM: number },
    bird: Bird,
    count: number,
    seed: number,
    perches: readonly EnuPoint[] = [],
    liftM = 0,
  ): void {
    const first = this.perches.length / PERCH_FIELDS;
    for (const perch of perches) {
      this.perches.push(perch.x, this.ground.heightAt(perch) + liftM, -perch.y);
    }
    this.flocks.push(
      place.x,
      this.ground.heightAt(place),
      -place.y,
      flight.radiusM,
      flight.heightM,
      BIRDS.indexOf(bird),
      count,
      seed,
      first,
      perches.length,
    );
  }

  group(
    place: EnuPoint,
    roamM: number,
    bird: Bird,
    count: number,
    seed: number,
  ): void {
    this.groups.push(
      place.x,
      this.ground.heightAt(place),
      -place.y,
      roamM,
      BIRDS.indexOf(bird),
      count,
      seed,
    );
  }
}

export function buildBirds(
  features: readonly OsmFeature[],
  options: BirdOptions,
): { readonly birds: Birds; readonly paths: readonly LifePath[] } {
  const aviary = new Aviary(options.ground);
  addOverWater(aviary, options);
  addOnWater(aviary, options);
  addInSky(aviary, options);
  addOnLand(aviary, features, options);
  return {
    birds: {
      flocks: Float32Array.from(aviary.flocks),
      perches: Float32Array.from(aviary.perches),
      groups: Float32Array.from(aviary.groups),
    },
    paths: duckRows(features, options),
  };
}

/** A flock wider than this is single birds, each too small to be seen. */
const OVER_WATER_RADII = [36, 26, 17] as const;

function addOverWater(aviary: Aviary, { ground, climate }: BirdOptions): void {
  for (const { at, seed } of gridPlaces(ground.box, ground.frame, 95)) {
    if ((ground.at(at) & water) === 0) continue;
    // FAR OUT AT SEA is little to eat: birds keep to the shore.
    const isFarOut = ground.isAll(at, 90, water, 0);
    if (lifeRandom(seed, 3) > (isFarOut ? 0.25 : 0.75)) continue;
    const bird = birdOf("over-water", climate, seed);
    const flight = flightOver(ground, at, OVER_WATER_RADII, 36);
    if (bird === undefined || flight === undefined) continue;
    // Few in a narrow canal, now and then a crowd over a harbour.
    const room = flight.radiusM / OVER_WATER_RADII[0];
    const count = 3 + Math.floor(lifeRandom(seed, 4) ** 2 * 15 * room);
    aviary.flock(at, flight, bird, count, seed);
  }
}

/** So far from a bank birds swim at most, metres. */
const NEAR_BANK_M = 24;

function addOnWater(aviary: Aviary, { ground, climate }: BirdOptions): void {
  for (const { at, seed } of gridPlaces(ground.box, ground.frame, 42)) {
    const here = ground.at(at);
    if ((here & water) === 0) {
      addOnBank(aviary, ground, climate, at, seed);
      continue;
    }
    if (lifeRandom(seed, 3) > 0.5) continue;
    const roamM = [12, 8, 5, 3.5].find((m) =>
      ground.isAll(at, m, water, bridge | house),
    );
    if (roamM === undefined || ground.isAll(at, NEAR_BANK_M, water, 0))
      continue;
    const habitat: BirdHabitat = (here & sea) === 0 ? "afloat" : "at-sea";
    const bird = birdOf(habitat, climate, seed);
    if (bird === undefined) continue;
    const count =
      bird === "swan"
        ? 1 + Math.floor(lifeRandom(seed, 4) * 2.4)
        : 2 + Math.floor(lifeRandom(seed, 4) ** 1.6 * 7);
    aviary.group(at, roamM, bird, count, seed);
  }
}

/** A single bird with its feet at the water's edge. */
function addOnBank(
  aviary: Aviary,
  ground: LifeGround,
  climate: Climate,
  at: EnuPoint,
  seed: number,
): void {
  // THE CHEAP QUESTION FIRST: most places of a city are far from any water.
  const bird = birdOf("bank", climate, seed);
  if (bird === undefined || ground.share(at, 30, water) === 0) return;
  // The nearest bank, looked for in steps of a texel all round.
  for (let away = 2; away <= 30; away += 2) {
    for (let k = 0; k < 12; k += 1) {
      const a = (k / 12) * 2 * Math.PI + seed;
      const wet = {
        x: at.x + Math.sin(a) * away,
        y: at.y + Math.cos(a) * away,
      };
      if ((ground.at(wet) & (water | sea)) !== water) continue;
      const dry = {
        x: at.x + Math.sin(a) * (away - 3),
        y: at.y + Math.cos(a) * (away - 3),
      };
      if (ground.at(dry) !== 0 || !ground.isAll(dry, 2, 0, house | road | rail))
        return;
      aviary.group(dry, 0, bird, 1, seed);
      return;
    }
  }
}

function addInSky(aviary: Aviary, { ground, climate }: BirdOptions): void {
  for (const { at, seed } of gridPlaces(ground.box, ground.frame, 650)) {
    const bird = birdOf("sky", climate, seed);
    if (bird === undefined) continue;
    const flight = flightOver(ground, at, [80, 50], 150);
    if (flight === undefined) continue;
    const heightM = Math.max(flight.heightM + 8, 45 + 60 * lifeRandom(seed, 5));
    const count = 1 + Math.floor(lifeRandom(seed, 4) * 4);
    aviary.flock(at, { ...flight, heightM }, bird, count, seed);
  }
}

const isSquare = (tags: OsmTags): boolean =>
  tags["place"] === "square" ||
  (tags["highway"] === "pedestrian" && isPedestrianArea(tags));

/** The smallest square and park that has a flock, square metres. */
const SQUARE_M2 = 500;
const PARK_M2 = 4000;
/** Two flocks on the ground keep this distance, metres. */
const FLOCKS_APART_M = 45;
/** Flocks of one large park or square at most. */
const MOST_FLOCKS = 6;

function addOnLand(
  aviary: Aviary,
  features: readonly OsmFeature[],
  { ground, climate, roadLiftM }: BirdOptions,
): void {
  const taken: EnuPoint[] = [];
  const isOnLand = (feature: OsmFeature): boolean =>
    feature.type !== "node" &&
    (isSquare(feature.tags) || feature.tags["leisure"] === "park") &&
    !isBelowSurface(feature);
  // BY ID: which of two overlapping areas is first must not hang on loading.
  for (const feature of features.filter(isOnLand).sort((a, b) => a.id - b.id)) {
    const habitat = isSquare(feature.tags) ? "square" : "park";
    for (const polygon of enuPolygons(feature, ground.frame)) {
      const area = polygonAreaM2(polygon);
      if (area < (habitat === "square" ? SQUARE_M2 : PARK_M2)) continue;
      const wanted = Math.min(
        MOST_FLOCKS,
        Math.ceil(area / (habitat === "square" ? 6000 : 22_000)),
      );
      for (let k = 0; k < wanted; k += 1) {
        const seed = seedOfId(feature.id + k * 7919);
        const bird = birdOf(habitat, climate, seed);
        const hub = openPlace(ground, polygon, seed);
        if (bird === undefined || hub === undefined) continue;
        if (
          taken.some(
            (other) =>
              Math.hypot(other.x - hub.x, other.y - hub.y) < FLOCKS_APART_M,
          )
        )
          continue;
        taken.push(hub);
        addFlockAt(
          aviary,
          ground,
          hub,
          bird,
          seed,
          habitat === "square" ? roadLiftM : 0,
        );
      }
    }
  }
}

/** Nobody sits here. */
const NO_PERCH = house | water | road | rail | bridge;

/** The place of a few tried in the area that is farthest from every house. */
function openPlace(
  ground: LifeGround,
  polygon: readonly (readonly EnuPoint[])[],
  seed: number,
): EnuPoint | undefined {
  const outer = polygon[0]!;
  const xs = outer.map(({ x }) => x);
  const ys = outer.map(({ y }) => y);
  const [west, south] = [Math.min(...xs), Math.min(...ys)];
  const [wide, high] = [Math.max(...xs) - west, Math.max(...ys) - south];
  let best: EnuPoint | undefined;
  let most = 0;
  for (let k = 0; k < 40; k += 1) {
    const place = {
      x: west + wide * lifeRandom(seed, 100 + k * 2),
      y: south + high * lifeRandom(seed, 101 + k * 2),
    };
    if (!isInside(polygon, place)) continue;
    const room = [24, 16, 10, 6, 3].find((m) =>
      ground.isAll(place, m, 0, NO_PERCH),
    );
    if (room === undefined || room <= most) continue;
    most = room;
    best = place;
  }
  return best;
}

/** Even-odd over all rings. */
function isInside(
  polygon: readonly (readonly EnuPoint[])[],
  { x, y }: EnuPoint,
): boolean {
  let inside = false;
  for (const ring of polygon) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      if (a.y > y === b.y > y) return;
      if (x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside;
    });
  }
  return inside;
}

/** How many of a kind sit together at most, and how far apart, metres. */
const ON_LAND: Readonly<Partial<Record<Bird, readonly [number, number]>>> = {
  pigeon: [22, 5.5],
  crow: [6, 9],
  egret: [5, 9],
};

function addFlockAt(
  aviary: Aviary,
  ground: LifeGround,
  hub: EnuPoint,
  bird: Bird,
  seed: number,
  liftM: number,
): void {
  const [most, spreadM] = ON_LAND[bird] ?? [4, 6];
  const wanted = Math.ceil(most * (0.35 + 0.65 * lifeRandom(seed, 6)));
  const perches: EnuPoint[] = [];
  for (let k = 0; k < wanted; k += 1) {
    const a = lifeRandom(seed, 200 + k * 2) * 2 * Math.PI;
    // Denser in the middle, where somebody let bread fall.
    const away = spreadM * lifeRandom(seed, 201 + k * 2) ** 0.8;
    const perch = {
      x: hub.x + Math.sin(a) * away,
      y: hub.y + Math.cos(a) * away,
    };
    if (!ground.has(perch) || (ground.at(perch) & NO_PERCH) !== 0) continue;
    if (perches.some((p) => Math.hypot(p.x - perch.x, p.y - perch.y) < 0.45))
      continue;
    perches.push(perch);
  }
  if (perches.length === 0) return;
  // THE WAY UP IS A STRAIGHT LINE from the perch: no roof may reach into the
  // circle, however low it is.
  const radiusM = [34, 24, 16, 11].find((m) =>
    ground.isAll(hub, m + 2, 0, house | bridge),
  );
  aviary.flock(
    hub,
    {
      radiusM: radiusM ?? 0,
      heightM: OVER_TREES_M + 7 * lifeRandom(seed, 7),
    },
    bird,
    perches.length,
    seed,
    perches,
    liftM,
  );
}

/** Rows of ducks that follow canals and rivers, where those are mapped. */
function duckRows(
  features: readonly OsmFeature[],
  { ground, climate }: BirdOptions,
): LifePath[] {
  if (climate === "desert" || climate === "polar") return [];
  const pieces: PathPiece[] = [];
  for (const feature of features) {
    if (feature.type !== "way" || isBelowSurface(feature)) continue;
    if (!/^(canal|river)$/.test(feature.tags["waterway"] ?? "")) continue;
    const line = dedupe(
      feature.geometry.map((place) => ground.frame.toEnu(place)),
    );
    if (line.length < 2) continue;
    pieces.push({
      id: feature.id,
      tags: feature.tags,
      line,
      oneWay: false,
      heightAt: (place) => ground.heightAt(place),
    });
  }
  return joinedPaths(pieces, { maxTurnRad: 1, maxLengthM: 1500 }).flatMap(
    (runs) =>
      lifePaths(runs, {
        kind: DUCK_ROW,
        perKm: 5,
        speed: 0.45,
        liftM: 0,
        sideOf: () => [2.5, 1],
        isOpen: (place) => ground.isAll(place, 5, water, house | sea),
        minM: 30,
      }),
  );
}
