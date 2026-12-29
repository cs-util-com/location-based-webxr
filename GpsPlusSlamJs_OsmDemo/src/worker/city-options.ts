/**
 * The options the worker builds its city with (`buildCity`), from the build
 * choices of one full pass. Kept out of `demo-worker.ts`, which a test cannot
 * import (it registers its message listener at import time), so what the
 * demo asks of the library is pinned by a test.
 *
 * @see city-options.ts.md
 */

import type { CityOptions } from "osm-h3";

import { NO_CITY_DETAIL, type CityDetail } from "../city-detail.js";
import { lookBuildOf, type LookChoice } from "../look-choice.js";

/** The looks made of warm town colours: patchwork fields, green neutral. */
const WARM_TOWNS: readonly LookChoice[] = ["oldtown", "warmworld"];

/** The build choices of one full pass that reach `buildCity`. */
export interface DemoCityChoices {
  /** The build window: the fetched tiles cut to the drawn ground. */
  readonly window: CityOptions["window"];
  /** The colours to build in. */
  readonly scheme: LookChoice;
  /** Whether to rasterise the land-use ground tint (AR draws no ground). */
  readonly groundTint: boolean;
  /** Whether to invent roofs for the buildings the map says nothing about. */
  readonly inventedRoofs: boolean;
  /** Whether to paint zebras and draw the mapped pedestrian areas. */
  readonly markings: boolean;
  /** Whether the page draws the exact water over the paint near the camera. */
  readonly water?: boolean;
  /** The ground of towns and what is drawn near the camera; absent is none. */
  readonly detail?: CityDetail;
  /**
   * How far mapped colours are pulled into the look, 0 to 1, in place of the
   * scheme's own value. A scheme that softens none ignores it.
   */
  readonly tagSoftening?: number | undefined;
  /** Whether each road vertex carries its glow at night. */
  readonly nightStreets?: boolean | undefined;
  /** Whether to work out where the windows are; absent means not. */
  readonly windows?: boolean | undefined;
}

/** The colours of a choice, with the asked strength where it softens tags. */
function coloursFor({
  scheme,
  tagSoftening,
}: DemoCityChoices): ReturnType<typeof lookBuildOf> {
  const look = lookBuildOf(scheme);
  if (tagSoftening === undefined || look.colours.tagSoftening === 0) {
    return look;
  }
  return { ...look, colours: { ...look.colours, tagSoftening } };
}

/** The `buildCity` options of a full pass with these choices. */
export function demoCityOptions(choices: DemoCityChoices): CityOptions {
  const { window, scheme, groundTint, inventedRoofs, markings } = choices;
  const { cityGround } = choices.detail ?? NO_CITY_DETAIL;
  return {
    window,
    // LAMPS AND BOLLARDS ONLY: the POI
    // layer already draws benches and bins. Built whatever the layer switch
    // says: the switch filters at draw time, like every other layer.
    furniture: ["lamp", "bollard"],
    // ZEBRAS AND PEDESTRIAN AREAS ride in the road chunks: the layer
    // list's switch is a build choice, like the roofs.
    // PAVEMENTS too, but never in AR, where the real one is in the picture.
    roads: {
      markings,
      ...(cityGround === "pavement" || cityGround === "both"
        ? { pavements: true }
        : {}),
      ...(choices.nightStreets === true && { glow: true }),
    },
    // THE LAND-USE TINT: rasterised over the same window, so it ends where
    // the city's data ends. Built on every desktop full pass whatever the
    // layer switch says: the switch is a uniform on the page, and a rebuild
    // per toggle would cost a full mesh step. Skipped in AR, which draws no
    // ground plane: at the demo's window the tint is a ~4 MB class raster,
    // ~85 ms here and ~20 ms of texel expansion on the page
    // (`ground-tint.bench.ts`).
    groundTint,
    // FIELD PARCELS in the two old town looks only, whose fields are patches of
    // several tones. Every other look, the default's too, keeps the plain
    // class tint.
    parcels: WARM_TOWNS.includes(scheme),
    // TOWN GROUND WHERE THE MAP NAMES NONE, in the painted and the old town
    // schemes only: their neutral is a meadow green, so a city block with no
    // land use mapped would stand on a lawn. Every other scheme's is a grey.
    builtUpGround: scheme === "painted" || WARM_TOWNS.includes(scheme),
    // PAVED GROUND IN DENSE TOWNS, whatever district the map names there.
    ...(cityGround === "town" || cityGround === "both"
      ? { denseTown: true }
      : {}),
    // THE PAINT GIVES THE SHORE UP to the exact water where that is drawn.
    ...(choices.water === true ? { shore: true } : {}),
    // THE SCHEME'S COLOURS, passed even for the default: the library's
    // identity test holds that the explicit default builds byte-identical
    // buffers to none at all.
    // The time-of-day blend adds `looks`: the city baked in its four looks
    // at once, look 0 being `colours` (`lookBuildOf`).
    ...coloursFor(choices),
    // THE LAYER LIST'S SWITCH, the library default (on) when never touched.
    // The obstacle index follows it (`planRoute`), so agents walk the drawn
    // city.
    inventedRoofs,
    // THE WINDOWS only for a link that draws them: they cost bytes per vertex.
    wallFronts: choices.windows === true,
    ...(choices.detail?.tries === undefined
      ? {}
      : { tries: choices.detail.tries }),
  };
}
