/**
 * Everything in a city that moves by itself, as plain places and paths: built
 * once in the worker, and moved by the page (`osm-h3/three`, `LifeView`).
 *
 * ONE PART PER KIND OF LIFE, each in a file of its own. A new one is a field
 * of `CityLife`, a line in `buildCityLife` and a line in `lifeBuffers`.
 *
 * @see city-life.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { climateAt, type Climate } from "../region/index.js";
import { buildBirds, type Birds } from "./life-birds.js";
import { buildLifeGround, type LifeGroundOptions } from "./life-ground.js";
import type { LifePath } from "./life-paths.js";

/** Plain buffers: this crosses a worker boundary. */
export interface CityLife {
  /** The ways of all kinds together. */
  readonly paths: readonly LifePath[];
  readonly birds: Birds;
}

export interface CityLifeOptions extends LifeGroundOptions {
  /** The climate the birds are chosen by. Absent: that of the place. */
  readonly climate?: Climate;
  /** Metres the page draws its roads and squares over the ground. */
  readonly roadLiftM: number;
}

/** A town lies within one cell of this many to a degree, mostly. */
const CLIMATE_CELLS = 10;

/**
 * ONE CLIMATE FOR ALL: near a border single places differ, and a town would
 * have the birds of two. Asked at the middle of a cell of the Earth, so that a
 * frame that starts a few streets away gets the same answer.
 */
function climateOf({ frame }: CityLifeOptions): Climate {
  const { lat, lng } = frame.toLatLng({ x: 0, y: 0 });
  const middle = (degrees: number): number =>
    (Math.floor(degrees * CLIMATE_CELLS) + 0.5) / CLIMATE_CELLS;
  return climateAt({ lat: middle(lat), lng: middle(lng) });
}

/** Builds the life of `features`, every feature once. */
export function buildCityLife(
  features: readonly OsmFeature[],
  options: CityLifeOptions,
): CityLife {
  const { climate = climateOf(options), roadLiftM } = options;
  const ground = buildLifeGround(features, options);
  const { birds, paths } = buildBirds(features, { ground, climate, roadLiftM });
  return { paths, birds };
}

/** The buffers of a life, to be moved to the page instead of copied. */
export const lifeBuffers = ({ paths, birds }: CityLife): ArrayBufferLike[] =>
  [
    ...paths.map(({ points }) => points),
    birds.flocks,
    birds.perches,
    birds.groups,
  ].map(({ buffer }) => buffer);
