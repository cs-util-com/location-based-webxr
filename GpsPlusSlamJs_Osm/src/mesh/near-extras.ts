/**
 * How each extra that is seen near the camera only is built: one line for each
 * name of `city-extras.ts`, so a new one changes no code around it.
 *
 * @see near-extras.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { CityExtraName } from "./city-extras.js";
import type { CityColourScheme } from "./colour-scheme.js";
import type { EnuFrame } from "./enu.js";
import { buildGraves, type Graves } from "./graves.js";
import type { EnuBox } from "./ground-tint.js";
import type { NearDetailBuilder } from "./near-details.js";
import type { NearModelBuilder } from "./near-models.js";

/** What every detail near the camera is built with. */
export interface NearExtraOptions {
  readonly frame: EnuFrame;
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: (position: LatLng) => number;
  /** Details are built inside it only. */
  readonly box: EnuBox;
  /** The look the roads are drawn in. */
  readonly colours: CityColourScheme;
  /** Metres the page draws its roads and paths over the ground. */
  readonly roadLiftM: number;
}

/** What an extra brings as a part of its own: absent where there is none. */
export interface NearExtraParts {
  /** The gravestones: one draw more. */
  graves?: Graves;
}

/** Where an extra puts what it builds. */
export interface NearExtraTarget {
  /** Lines and things that are there once. */
  readonly out: NearDetailBuilder;
  /** What stands in many places. */
  readonly models: NearModelBuilder;
  /** Parts with a draw of their own; the page gets each under its name. */
  readonly parts: NearExtraParts;
}

type AddNearExtra = (
  to: NearExtraTarget,
  features: readonly OsmFeature[],
  options: NearExtraOptions,
) => void;

/**
 * In the order of the alphabet, which is the order of the build. An extra that
 * is built elsewhere (in the city itself, on the page) has no line.
 */
export const NEAR_EXTRAS: Readonly<
  Partial<Record<CityExtraName, AddNearExtra>>
> = {
  graves: (to, features, options) => {
    const graves = buildGraves(features, options);
    if (graves.blocks.length > 0) to.parts.graves = graves;
  },
};
