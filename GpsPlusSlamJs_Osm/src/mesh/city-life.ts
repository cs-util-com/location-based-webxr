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
import type { BirdClimate } from "./bird-kinds.js";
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
  readonly climate: BirdClimate;
  /** Metres the page draws its roads and squares over the ground. */
  readonly roadLiftM: number;
}

/** Builds the life of `features`, every feature once. */
export function buildCityLife(
  features: readonly OsmFeature[],
  options: CityLifeOptions,
): CityLife {
  const { climate, roadLiftM } = options;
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
