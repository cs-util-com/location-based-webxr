/**
 * Everything a city shows near the camera only, from one call: the lines of
 * its sports grounds, its steps, jetties, lane lines and gravestones, and the
 * extras that are asked for (`city-extras.ts`).
 *
 * @see city-details.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { withBridgeDecks } from "./bridge-decks.js";
import type { CityColourScheme } from "./colour-scheme.js";
import type { CityExtras } from "./city-extras.js";
import type { EnuFrame } from "./enu.js";
import { roadColour } from "./feature-colours.js";
import { buildGrassCover, type GrassCover } from "./grass-cover.js";
import { buildGraves, type Graves } from "./graves.js";
import type { EnuBox } from "./ground-tint.js";
import { addLaneLines } from "./lane-lines.js";
import { NearDetailBuilder, type NearDetailMesh } from "./near-details.js";
import { NearModelBuilder, type NearModels } from "./near-models.js";
import { addPierDecks } from "./pier-decks.js";
import { addSportsMarks } from "./sports-marks.js";
import { addStairSteps } from "./stair-steps.js";

export interface CityDetailsOptions {
  readonly frame: EnuFrame;
  /** Ground elevation at a position, metres. Absent: flat at 0. */
  readonly groundHeightM?: (position: LatLng) => number;
  /** Details are built inside it only. */
  readonly box: EnuBox;
  /** The look the roads are drawn in. */
  readonly colours: CityColourScheme;
  /** Metres the page draws its roads and paths over the ground. */
  readonly roadLiftM: number;
  /** Lines between lanes, and stop lines. Default false. */
  readonly laneLines?: boolean;
  /** The extras to build (`city-extras.ts`). Absent: none. */
  readonly extras?: CityExtras;
  /** Where grass is worked out. Absent: nowhere. */
  readonly grassBox?: EnuBox;
}

export interface CityDetails {
  /** The lines, steps and decks: one draw. */
  readonly mesh: NearDetailMesh;
  /** The gravestones: one draw more, absent where there are none. */
  readonly graves?: Graves;
  /** Models that stand in many places, absent where none does. */
  readonly models?: NearModels;
  /** Where blades of grass stand, when asked for. */
  readonly grass?: GrassCover;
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
  const models = new NearModelBuilder();
  // AN EXTRA IS ONE LINE HERE: `if (extras.includes("name")) addIt(...)`, into
  // `out` what is there once and into `models` what stands in many places.
  const graves = extras.includes("graves")
    ? buildGraves(features, { ...plain, box })
    : undefined;
  const standing = models.build();
  return {
    mesh: out.build(),
    ...(graves === undefined || graves.blocks.length === 0 ? {} : { graves }),
    ...(standing === undefined ? {} : { models: standing }),
    // WITHOUT A MAP all ground would be guessed as open.
    ...(options.grassBox === undefined || features.length === 0
      ? {}
      : {
          grass: buildGrassCover(features, {
            ...plain,
            box: options.grassBox,
          }),
        }),
  };
}
