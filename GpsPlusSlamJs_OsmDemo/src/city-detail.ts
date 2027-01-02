/**
 * What the city shows beyond the map's plain areas and lines: the ground of
 * its towns, and the small things drawn near the camera only. Read once from
 * the link at boot, and sent with every build.
 *
 * @see city-detail.ts.md
 */

import { chooseCityExtras, cityExtrasInAr, type CityExtras } from "osm-h3";

import { grassLookAtBoot, type GrassLook } from "./grass-look.js";

/**
 * The ground between a city's houses: `off` leaves it as the map's land use
 * paints it, `town` gives dense towns a paved ground of their own, `pavement`
 * lays a pavement along their streets, `both` does the two.
 */
export type CityGroundLook = "off" | "town" | "pavement" | "both";

const CITY_GROUNDS: readonly CityGroundLook[] = [
  "off",
  "town",
  "pavement",
  "both",
];

/** The look a link without `cityground` shows. */
export const DEFAULT_CITY_GROUND: CityGroundLook = "both";

/** The choices of one page, the same for all its builds. */
export interface CityDetail {
  readonly cityGround: CityGroundLook;
  /** Lines of sports grounds, steps, jetties: whatever is seen near by only. */
  readonly near: boolean;
  /** The extras shown, by their names in the library's list. */
  readonly extras: CityExtras;
  /** Lines between the lanes of larger roads, and stop lines. */
  readonly laneLines: boolean;
  /** Trees scattered in parks that have none mapped. */
  readonly parkTrees: boolean;
  /** Blades of grass round the camera; absent for none. */
  readonly grass?: GrassLook;
}

/** Nothing of it: a request that names none. */
export const NO_CITY_DETAIL: CityDetail = Object.freeze({
  cityGround: "off",
  near: false,
  extras: [],
  laneLines: false,
  parkTrees: false,
});

/**
 * What of a page's choices is left in AR: no ground and nothing near the
 * camera, for the real street is in the picture, and the extras that may stand
 * there.
 */
export const cityDetailInAr = (detail: CityDetail): CityDetail => ({
  ...NO_CITY_DETAIL,
  extras: cityExtrasInAr(detail.extras),
});

/**
 * The choices of a link. Read-only boot keys (`url-state.ts`):
 *
 * - `cityground=off|town|pavement|both`; an unknown value is ignored with one
 *   warning. Without one `both`.
 * - `with=a,b` and `without=a,b` add extras and leave them out, by name or
 *   `all` (`chooseCityExtras`).
 * - `details=off` draws nothing near the camera and no extra at all.
 * - `graves=off` is `without=graves`, from before there was a list.
 * - `lanelines=1` and `parktrees=1`: off without them.
 * - `grass=a`: blades of grass near the camera (`grass-look.ts`).
 */
export function cityDetailAtBoot(
  search: string,
  warn: (message: string) => void = console.warn,
): CityDetail {
  const params = new URLSearchParams(search);
  const raw = params.get("cityground");
  const asked = CITY_GROUNDS.find((look) => look === raw);
  if (raw !== null && asked === undefined) {
    warn(`cityground "${raw}" ignored: it is off, town, pavement or both`);
  }
  const near = params.get("details") !== "off";
  const without = [
    params.get("without") ?? "",
    params.get("graves") === "off" ? "graves" : "",
  ].join(",");
  const grass = near ? grassLookAtBoot(search, warn) : undefined;
  return {
    cityGround: asked ?? DEFAULT_CITY_GROUND,
    near,
    extras: near
      ? chooseCityExtras({ with: params.get("with"), without }, warn)
      : [],
    laneLines: near && params.get("lanelines") === "1",
    parkTrees: params.get("parktrees") === "1",
    ...(grass === undefined ? {} : { grass }),
  };
}
