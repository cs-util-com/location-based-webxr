/**
 * Opens a page whose address names no place over the larger city nearest to
 * the visitor.
 *
 * The city is asked for before the page starts and written into the address,
 * so everything that reads a place from there needs to know nothing of it.
 * No answer in time, or none that is usable, leaves the default place.
 *
 * @see visitor-start.ts.md
 */

import type { LatLng } from "osm-h3";

import type { AttributionEntry } from "./attribution-view.js";
import { cameraQuery, namesPlace, placeQuery } from "./url-state.js";

const ROUTE = "/api/visitor-city";

/** How long the start may wait. The answer comes from the nearest data
 *  centre, so later means a bad line, and the default city is better. */
export const VISITOR_CITY_WAIT_MS = 1500;

/** High enough to see over the roofs, near enough to tell the houses. */
export const CITY_VIEW_DISTANCE_M = 1500;

/** The credit the licence of the city list asks for (CC BY 4.0). */
export const CITY_LIST_CREDIT: AttributionEntry = Object.freeze({
  short: "GeoNames",
  full: "First city from GeoNames (CC BY 4.0)",
  href: "https://www.geonames.org/",
});

export interface VisitorCity {
  readonly name: string;
  readonly position: LatLng;
}

/** The answer's city, or undefined for anything else. */
export function readCity(body: unknown): VisitorCity | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const city = (body as { city?: unknown }).city;
  if (typeof city !== "object" || city === null) return undefined;
  const { name, lat, lng } = city as Record<string, unknown>;
  if (typeof name !== "string" || name === "") return undefined;
  if (typeof lat !== "number" || typeof lng !== "number") return undefined;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return undefined;
  return { name, position: { lat, lng } };
}

/**
 * The visitor's city, or undefined when the address tries to name a place, when
 * `near=off` asks for the default, or when no usable answer comes in time.
 * Never rejects. `near=<lat>,<lng>,<country>` tries another visitor's place.
 */
export async function visitorCity(
  search: string,
  options: {
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly timeZone: string | undefined;
    readonly waitMs?: number;
  },
): Promise<VisitorCity | undefined> {
  const params = new URLSearchParams(search);
  const near = params.get("near");
  if (near === "off" || namesPlace(params)) return undefined;
  const query = new URLSearchParams();
  if (options.timeZone) query.set("tz", options.timeZone);
  if (near) query.set("at", near);
  try {
    const response = await options.fetch(`${ROUTE}?${query.toString()}`, {
      signal: AbortSignal.timeout(options.waitMs ?? VISITOR_CITY_WAIT_MS),
    });
    return response.ok ? readCity(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

/** The page's query with the city's place and a view over its roofs. */
export function citySearch(search: string, city: VisitorCity): string {
  const params = new URLSearchParams(search);
  params.delete("near");
  return cameraQuery(placeQuery(`?${params.toString()}`, city), {
    target: city.position,
    distanceM: CITY_VIEW_DISTANCE_M,
  });
}
