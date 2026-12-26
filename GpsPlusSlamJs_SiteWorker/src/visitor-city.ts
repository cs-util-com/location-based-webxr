/**
 * The larger city nearest to a visitor, for a page that opens without a
 * place. The place comes from what the edge already derived from the
 * connection (`request.cf`); this code neither answers, sends on nor writes
 * down anything of the visitor. The platform's own request log may.
 *
 * @see visitor-city.ts.md
 */

import { corsHeaders } from "./drive-proxy";
import { START_CITIES, type StartCity } from "./start-cities";

export const VISITOR_CITY_PATH = "/api/visitor-city";

/** What is known of a visitor; every field may be missing or unusable. */
export interface VisitorHints {
  readonly lat?: number | undefined;
  readonly lng?: number | undefined;
  /** ISO 3166-1, of the address. */
  readonly country?: string | undefined;
  /** IANA, of the address. */
  readonly addressTimeZone?: string | undefined;
  /** IANA, of the visitor's own device. */
  readonly deviceTimeZone?: string | undefined;
}

const RAD = Math.PI / 180;

/** Grows with the distance between two places; only good for comparing. */
function apartness(aLat: number, aLng: number, bLat: number, bLng: number) {
  const north = Math.sin(((aLat - bLat) * RAD) / 2);
  const east = Math.sin(((aLng - bLng) * RAD) / 2);
  return (
    north * north + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * east * east
  );
}

/** Minutes a zone is ahead of UTC at `at`, or undefined for no known zone. */
function offsetMinutes(zone: string | undefined, at: Date): number | undefined {
  if (!zone) return undefined;
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    const match = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(name ?? "");
    if (!match) return undefined;
    const [, sign, hours = "0", minutes = "0"] = match;
    return (
      (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) || 0
    );
  } catch {
    return undefined;
  }
}

/** Names browsers still report for zones the list holds by their current name. */
const RENAMED_ZONES: Readonly<Record<string, string>> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

export function currentZone(zone: string | undefined): string | undefined {
  return zone !== undefined && Object.hasOwn(RENAMED_ZONES, zone)
    ? RENAMED_ZONES[zone]
    : zone;
}

/** Whether both clocks are known and differ: the address is then not where
 *  the device is (a VPN, a company network, roaming). */
function clocksDiffer(hints: VisitorHints, at: Date): boolean {
  const address = offsetMinutes(hints.addressTimeZone, at);
  const device = offsetMinutes(hints.deviceTimeZone, at);
  return address !== undefined && device !== undefined && address !== device;
}

/**
 * The city to open for a visitor, or undefined when nothing usable is known.
 *
 * - The nearest city of the visitor's own country, never one across a border:
 *   a country without a city in the list gives none.
 * - When the device's clock contradicts the address, the address is not where
 *   the visitor is: the most populous city of the device's time zone, or none.
 * - Without coordinates, that city if it lies in the address's country.
 */
export function cityFor(
  hints: VisitorHints,
  at: Date = new Date(),
  cities: readonly StartCity[] = START_CITIES,
): StartCity | undefined {
  const { lat, lng, country } = hints;
  const placed =
    lat !== undefined &&
    lng !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180;
  const elsewhere = clocksDiffer(hints, at);
  if (!placed || elsewhere) {
    const zone = currentZone(hints.deviceTimeZone);
    return cities.find(
      (city) =>
        city[4] === zone && (elsewhere || !country || city[1] === country),
    );
  }
  let best: StartCity | undefined;
  let least = Infinity;
  for (const city of cities) {
    if (city[1] !== country) continue;
    const apart = apartness(lat, lng, city[2], city[3]);
    if (apart < least) {
      least = apart;
      best = city;
    }
  }
  return best;
}

/** The fields of Cloudflare's `request.cf` read here; all may be missing. */
interface EdgePlace {
  readonly latitude?: unknown;
  readonly longitude?: unknown;
  readonly country?: unknown;
  readonly timezone?: unknown;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

const degrees = (value: unknown): number | undefined => {
  const given = text(value);
  const number = given === undefined ? NaN : Number(given);
  return Number.isFinite(number) ? number : undefined;
};

/**
 * Answers `GET /api/visitor-city?tz=<device time zone>` with
 * `{ city: { name, country, lat, lng } | null }`, never cached. `at=<lat>,
 * <lng>,<country>` stands in for the visitor's own place, to try another.
 */
export function handleVisitorCity(request: Request): Response {
  const headers = corsHeaders(request);
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  if (request.method !== "GET") {
    headers.set("allow", "GET");
    return new Response(JSON.stringify({ error: "only GET" }), {
      status: 405,
      headers,
    });
  }
  const query = new URL(request.url).searchParams;
  const deviceTimeZone = text(query.get("tz"));
  const tried = query.get("at")?.split(",");
  const edge = (request as { cf?: EdgePlace }).cf ?? {};
  const city = cityFor(
    tried
      ? {
          lat: degrees(tried[0]),
          lng: degrees(tried[1]),
          country: text(tried[2]),
        }
      : {
          lat: degrees(edge.latitude),
          lng: degrees(edge.longitude),
          country: text(edge.country),
          addressTimeZone: text(edge.timezone),
          deviceTimeZone,
        },
  );
  return new Response(
    JSON.stringify({
      city: city
        ? { name: city[0], country: city[1], lat: city[2], lng: city[3] }
        : null,
    }),
    { headers },
  );
}
