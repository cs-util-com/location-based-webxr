/**
 * The Open-Meteo forecast the `weather=live` link asks for: the request,
 * the parser and the pick of the scene's hour. Pure: no fetch, no clock,
 * no store (the fetch and the cache are `live-weather.ts`'s).
 *
 * WHAT IS ASKED FOR. The hourly forecast in UTC from the start of the day
 * before yesterday to the end of tomorrow (`past_days=2`, `forecast_days=2`:
 * the forecast's days count today), wind in m/s, and only the fields the
 * city's look reads: the total cover, the visibility, the 850 hPa wind and
 * the two radiations.
 *
 * WHAT IS TRUSTED. Nothing: every value is checked on its own, and one that
 * is missing, not a finite number, or out of range is left out, so only
 * that value stays at today's look. A response without a time line is
 * refused whole (`TypeError`).
 *
 * @see open-meteo.ts.md
 */

import type { AttributionEntry } from "./attribution-view.js";

/**
 * The credit the service asks for ("Weather data by Open-Meteo.com", linked
 * to its site), for the map's Credits view while the live weather is on.
 */
export const OPEN_METEO_CREDIT: AttributionEntry = Object.freeze({
  short: "Open-Meteo",
  full: "Weather data by Open-Meteo.com",
  href: "https://open-meteo.com/",
});

/** The service's forecast endpoint. */
const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

/** The hourly fields asked for, in the order the request names them. */
const HOURLY_FIELDS = [
  "cloud_cover",
  "visibility",
  "wind_speed_850hPa",
  "wind_direction_850hPa",
  "direct_radiation",
  "diffuse_radiation",
] as const;

/** How far the picked hour may lie from the scene's time, ms: half an hour. */
const HALF_HOUR_MS = 30 * 60 * 1000;
const HOUR_MS = 2 * HALF_HOUR_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The span an answer asked at `nowMs` covers, ms since the epoch: from the
 * start of the UTC day before yesterday to the end of tomorrow (the last
 * stamp, 23:00 tomorrow, stands for the hour up to midnight). A scene
 * outside it gets no hour from the answer, so the page need not ask.
 */
export function forecastWindow(nowMs: number): {
  readonly startMs: number;
  readonly endMs: number;
} {
  const todayMs = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return { startMs: todayMs - 2 * DAY_MS, endMs: todayMs + 2 * DAY_MS };
}

/** A place in degrees. */
export interface WeatherPlace {
  readonly lat: number;
  readonly lng: number;
}

/** One hour of the forecast; a value the parser refused is absent. */
export interface WeatherHour {
  /** The hour, ms since the epoch (UTC). */
  readonly atMs: number;
  /** The share of the sky clouded, 0 to 1. */
  readonly cloudCover?: number;
  /** The meteorological visibility, metres, at least 0. */
  readonly visibilityM?: number;
  /** The wind at 850 hPa (about 1.5 km up, where the clouds drift). */
  readonly wind?: {
    /** m/s, at least 0. */
    readonly speedMs: number;
    /** Where it blows FROM, degrees clockwise from north, 0 to 360. */
    readonly fromDeg: number;
  };
  /**
   * The sun's light on the ground, W/m², each at least 0: the service's
   * mean over the hour BEFORE `atMs`.
   */
  readonly radiation?: {
    readonly directWm2: number;
    readonly diffuseWm2: number;
  };
}

/** A parsed forecast: its hours in the service's order. */
export interface Forecast {
  readonly hours: readonly WeatherHour[];
}

/** One tenth of a degree, about 11 km: all the service learns of a position. */
function roundTenth(degrees: number): number {
  return Math.round(degrees * 10) / 10;
}

/** The position rounded to 0.1 degree, as the request sends it. */
export function roundedPlace(place: WeatherPlace): WeatherPlace {
  return { lat: roundTenth(place.lat), lng: roundTenth(place.lng) };
}

/** The forecast request for a position (rounded here, whatever is passed). */
export function forecastRequestUrl(place: WeatherPlace): string {
  const { lat, lng } = roundedPlace(place);
  const query = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    hourly: HOURLY_FIELDS.join(","),
    timezone: "UTC",
    past_days: "2",
    forecast_days: "2",
    wind_speed_unit: "ms",
  });
  return `${OPEN_METEO_FORECAST_URL}?${query.toString()}`;
}

/** The service's hour stamps in UTC: `2026-12-21T08:00`. */
const HOUR_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * A column of the hourly block; one of `length` gaps when it is not one
 * value per hour, so every value of it is left out.
 */
function column(
  hourly: Record<string, unknown>,
  name: (typeof HOURLY_FIELDS)[number],
  length: number,
): readonly unknown[] {
  const values = hourly[name];
  return Array.isArray(values) && values.length === length
    ? values
    : new Array<unknown>(length).fill(undefined);
}

/** The value as a finite number in [min, max], or undefined. */
function inRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : undefined;
}

/** An hour's wind, or nothing when either value is refused. */
function windPart(
  speed: unknown,
  direction: unknown,
): Pick<WeatherHour, "wind"> {
  const speedMs = inRange(speed, 0, Infinity);
  const fromDeg = inRange(direction, -Infinity, Infinity);
  return speedMs === undefined || fromDeg === undefined
    ? {}
    : { wind: { speedMs, fromDeg: ((fromDeg % 360) + 360) % 360 } };
}

/** An hour's radiation, or nothing when either value is refused. */
function radiationPart(
  direct: unknown,
  diffuse: unknown,
): Pick<WeatherHour, "radiation"> {
  const directWm2 = inRange(direct, 0, Infinity);
  const diffuseWm2 = inRange(diffuse, 0, Infinity);
  return directWm2 === undefined || diffuseWm2 === undefined
    ? {}
    : { radiation: { directWm2, diffuseWm2 } };
}

/**
 * The forecast in a response body (`JSON.parse`d).
 *
 * @throws TypeError for a body without an hourly time line of hour stamps,
 *   an empty one and the service's error object included.
 */
export function parseForecast(body: unknown): Forecast {
  const hourly =
    typeof body === "object" && body !== null
      ? (body as { hourly?: unknown }).hourly
      : undefined;
  if (typeof hourly !== "object" || hourly === null) {
    throw new TypeError("the forecast has no hourly block");
  }
  const block = hourly as Record<string, unknown>;
  const time = block["time"];
  if (
    !Array.isArray(time) ||
    time.length === 0 ||
    !time.every((t) => typeof t === "string" && HOUR_STAMP.test(t))
  ) {
    throw new TypeError("the forecast has no time line of hour stamps");
  }
  const n = time.length;
  const cover = column(block, "cloud_cover", n);
  const visibility = column(block, "visibility", n);
  const speed = column(block, "wind_speed_850hPa", n);
  const direction = column(block, "wind_direction_850hPa", n);
  const direct = column(block, "direct_radiation", n);
  const diffuse = column(block, "diffuse_radiation", n);
  const hours = (time as string[]).map((stamp, i): WeatherHour => {
    const coverPct = inRange(cover[i], 0, 100);
    const visibilityM = inRange(visibility[i], 0, Infinity);
    return {
      atMs: Date.parse(`${stamp}Z`),
      ...(coverPct === undefined ? {} : { cloudCover: coverPct / 100 }),
      ...(visibilityM === undefined ? {} : { visibilityM }),
      ...windPart(speed[i], direction[i]),
      ...radiationPart(direct[i], diffuse[i]),
    };
  });
  return { hours };
}

/**
 * The forecast's hour nearest `atMs`, or undefined when the scene's time is
 * outside the window (see {@link hourAt}).
 */
function nearestHour(
  forecast: Forecast,
  atMs: number,
): WeatherHour | undefined {
  // The window starts at the first stamp: before it, nothing.
  if (forecast.hours.every((hour) => hour.atMs > atMs)) return undefined;
  let best: { hour: WeatherHour; gap: number } | undefined;
  for (const hour of forecast.hours) {
    const gap = Math.abs(hour.atMs - atMs);
    if (gap < (best?.gap ?? Infinity)) best = { hour, gap };
  }
  if (best === undefined || best.gap <= HALF_HOUR_MS) return best?.hour;
  const afterLast = forecast.hours.every((hour) => hour.atMs < atMs);
  return afterLast && best.gap < HOUR_MS ? best.hour : undefined;
}

/**
 * The forecast's hour nearest `atMs`, or undefined when the scene's time is
 * outside the window: before the first stamp, or no stamp within half an
 * hour of it and not in the hour after the last stamp (the last stamp
 * stands for the hour up to the window's end, so 23:45 tomorrow still has
 * its weather). Its radiation is the one of the hour that covers `atMs`
 * (the first stamp at or after it, since each stamp's radiation is the mean
 * of the hour before it), and left out when no stamp covers it.
 *
 * The same forecast and the same pair of stamps give the SAME object, so a
 * caller can tell "still this hour" by reference: a timelapse moving the
 * sun inside one hour changes nothing downstream.
 */
export function hourAt(
  forecast: Forecast,
  atMs: number,
): WeatherHour | undefined {
  const best = nearestHour(forecast, atMs);
  if (best === undefined) return undefined;
  const covering = forecast.hours.find(
    (hour) => hour.atMs >= atMs && hour.atMs - atMs < HOUR_MS,
  );
  const memo = picked.get(forecast) ?? new Map<string, WeatherHour>();
  picked.set(forecast, memo);
  const memoKey = `${best.atMs}|${covering?.atMs ?? ""}`;
  const known = memo.get(memoKey);
  if (known !== undefined) return known;
  const { radiation: _nearest, ...rest } = best;
  const hour =
    covering?.radiation === undefined
      ? rest
      : { ...rest, radiation: covering.radiation };
  memo.set(memoKey, hour);
  return hour;
}

/** `hourAt`'s answers per forecast, by its pair of stamps. */
const picked = new WeakMap<Forecast, Map<string, WeatherHour>>();
