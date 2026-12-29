/**
 * What the city shows beyond the map's plain areas and lines: the ground of
 * its towns, and the small things drawn near the camera only. Read once from
 * the link at boot, and sent with every build.
 *
 * @see city-detail.ts.md
 */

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
/**
 * And on a phone: the pavements are 130,000 to 250,000 triangles in a dense
 * city, not measured there yet. `town` is paint only.
 */
const PHONE_CITY_GROUND: CityGroundLook = "town";

/** The choices of one page, the same for all its builds. */
export interface CityDetail {
  readonly cityGround: CityGroundLook;
  /** Lines of sports grounds, steps, jetties: whatever is seen near by only. */
  readonly near: boolean;
  /** Gravestones in cemeteries that name none, and a few trees there. */
  readonly graves: boolean;
  /** Lines between the lanes of larger roads, and stop lines. */
  readonly laneLines: boolean;
  /** Trees scattered in parks that have none mapped. */
  readonly parkTrees: boolean;
}

/** Nothing of it: AR, and a request that names none. */
export const NO_CITY_DETAIL: CityDetail = Object.freeze({
  cityGround: "off",
  near: false,
  graves: false,
  laneLines: false,
  parkTrees: false,
});

/**
 * The choices of a link. Read-only boot keys (`url-state.ts`):
 *
 * - `cityground=off|town|pavement|both`; an unknown value is ignored with one
 *   warning. Without one `both`, on a phone `town`.
 * - `details=off` draws nothing near the camera, the gravestones included.
 * - `graves=on|off`: on, but off on a phone, where their cost is not measured.
 * - `lanelines=1` and `parktrees=1`: off without them.
 */
export function cityDetailAtBoot(
  search: string,
  device: { readonly coarsePointer: boolean },
  warn: (message: string) => void = console.warn,
): CityDetail {
  const params = new URLSearchParams(search);
  const raw = params.get("cityground");
  const asked = CITY_GROUNDS.find((look) => look === raw);
  if (raw !== null && asked === undefined) {
    warn(`cityground "${raw}" ignored: it is off, town, pavement or both`);
  }
  const near = params.get("details") !== "off";
  const graves = params.get("graves");
  return {
    cityGround:
      asked ?? (device.coarsePointer ? PHONE_CITY_GROUND : DEFAULT_CITY_GROUND),
    near,
    graves:
      near && (graves === "on" || (graves !== "off" && !device.coarsePointer)),
    laneLines: near && params.get("lanelines") === "1",
    parkTrees: params.get("parktrees") === "1",
  };
}
