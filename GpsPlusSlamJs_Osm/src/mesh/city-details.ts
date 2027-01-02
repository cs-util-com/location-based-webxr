/**
 * Everything a city shows near the camera only, from one call: the lines of
 * its sports grounds, its steps, jetties, lane lines and gravestones, and the
 * extras that are asked for (`city-extras.ts`).
 *
 * @see city-details.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { withBridgeDecks } from "./bridge-decks.js";
import type { CityExtraName, CityExtras } from "./city-extras.js";
import { roadColour } from "./feature-colours.js";
import type { Graves } from "./graves.js";
import { addLaneLines } from "./lane-lines.js";
import { NearDetailBuilder, type NearDetailMesh } from "./near-details.js";
import {
  NEAR_EXTRAS,
  type NearExtraOptions,
  type NearExtraTarget,
} from "./near-extras.js";
import { NearModelBuilder, type NearModels } from "./near-models.js";
import { addPierDecks } from "./pier-decks.js";
import { addSportsMarks } from "./sports-marks.js";
import { addStairSteps } from "./stair-steps.js";

export interface CityDetailsOptions extends NearExtraOptions {
  /** Lines between lanes, and stop lines. Default false. */
  readonly laneLines?: boolean;
  /** The extras to build (`city-extras.ts`). Absent: none. */
  readonly extras?: CityExtras;
}

export interface CityDetails {
  /** The lines, steps and decks: one draw. */
  readonly mesh: NearDetailMesh;
  /** The gravestones: one draw more, absent where there are none. */
  readonly graves?: Graves;
  /** Models that stand in many places, absent where none does. */
  readonly models?: NearModels;
}

/** Builds the details of `features`, every feature once. */
export function buildCityDetails(
  features: readonly OsmFeature[],
  options: CityDetailsOptions,
): CityDetails {
  const { frame, box, colours, roadLiftM, extras = [] } = options;
  const plain = {
    frame,
    ...(options.groundHeightM && { groundHeightM: options.groundHeightM }),
  };
  const out = new NearDetailBuilder();
  addSportsMarks(out, features, { ...plain, box, line: colours.markings });
  addStairSteps(out, features, {
    ...plain,
    box,
    roadLiftM,
    colourOf: (tags) => roadColour(tags, colours),
  });
  addPierDecks(out, features, { ...plain, box });
  if (options.laneLines === true) {
    addLaneLines(out, features, {
      // LANES RUN OVER BRIDGES. Working these out takes half of a build, and
      // no mapped stairs were found on a deck or a ramp.
      ...withBridgeDecks(plain, features),
      box,
      roadLiftM,
      line: colours.markings,
    });
  }
  const to: NearExtraTarget = { out, models: new NearModelBuilder() };
  for (const name of Object.keys(NEAR_EXTRAS) as CityExtraName[]) {
    if (extras.includes(name)) NEAR_EXTRAS[name]?.(to, features, options);
  }
  const { graves } = to;
  const standing = to.models.build();
  return {
    mesh: out.build(),
    ...(graves === undefined || graves.blocks.length === 0 ? {} : { graves }),
    ...(standing === undefined ? {} : { models: standing }),
  };
}
