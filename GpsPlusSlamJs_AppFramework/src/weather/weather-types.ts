/**
 * The weather block's data: one hour of weather in plain numbers, the answer
 * of one service, and what a service has to offer to take part.
 *
 * Every field but the stamp is optional: missing means NOT KNOWN, never
 * zero, so a reader cannot take a gap for a dry or a clear hour.
 *
 * @see weather-types.ts.md
 */

/** A place in degrees. */
export interface WeatherPlace {
  readonly lat: number;
  readonly lng: number;
}

/** The services the block knows. */
export type WeatherServiceId = 'met-norway' | 'bright-sky';

/** One hour's values as a service gave them, checked one by one. */
export interface WeatherValues {
  /** The stamp, ms since the epoch (UTC). */
  readonly atMs: number;
  /** Whether the values were measured or forecast. */
  readonly kind: 'measured' | 'forecast';

  // At the stamp.
  /** The share of the sky clouded, 0 to 1. */
  readonly cloudCover?: number;
  /** The same by height, each 0 to 1. */
  readonly cloudLayers?: {
    readonly low: number;
    readonly mid: number;
    readonly high: number;
  };
  /** The meteorological visibility, metres. */
  readonly visibilityM?: number;
  /** The share of the area in fog, 0 to 1. */
  readonly fogFraction?: number;
  /** 0 to 1. */
  readonly relativeHumidity?: number;
  readonly temperatureC?: number;
  /** The wind 10 m over the ground. */
  readonly windGround?: {
    readonly speedMs: number;
    /** Where it blows FROM, degrees clockwise from north, [0, 360). */
    readonly fromDeg: number;
  };

  // Over the hour BEFORE the stamp.
  /** Rain, sleet included, mm per hour. */
  readonly rainMmPerH?: number;
  /** Snow as water, mm per hour. */
  readonly snowMmPerH?: number;
  /** The part of the hour with sunshine, 0 to 1; missing at night. */
  readonly sunshineShare?: number;
}

/** One hour of weather as the source gives it. */
export interface WeatherHour extends Omit<WeatherValues, 'kind'> {
  readonly origin: {
    readonly service: WeatherServiceId;
    /** When the service was asked, ms since the epoch. */
    readonly fetchedAtMs: number;
    readonly kind: WeatherValues['kind'];
  };
}

/** The credit a service's data asks for. */
export interface WeatherCredit {
  readonly short: string;
  readonly text: string;
  readonly href: string;
  readonly licence: { readonly name: string; readonly href: string };
}

/** A span of time, ms since the epoch, the end excluded. */
export interface WeatherWindow {
  readonly startMs: number;
  readonly endMs: number;
}

/** What a weather service has to offer to take part. */
export interface WeatherService {
  readonly id: WeatherServiceId;
  readonly credit: WeatherCredit;
  /** Whether the service has complete data at a place. */
  covers(place: WeatherPlace): boolean;
  /** The span an answer asked for at `nowMs` holds. */
  window(nowMs: number): WeatherWindow;
  /** The request for an already rounded place. */
  requestUrl(place: WeatherPlace, nowMs: number): string;
  /**
   * The hours in a response body, by stamp.
   *
   * @throws TypeError for a body without any usable hour.
   */
  parse(body: unknown, place: WeatherPlace): readonly WeatherValues[];
}

/** One service's answer for one rounded place. */
export interface WeatherAnswer {
  readonly service: WeatherServiceId;
  readonly fetchedAtMs: number;
  /** Before this the service does not want the same request again. */
  readonly expiresAtMs?: number;
  /** By stamp, no stamp twice. */
  readonly hours: readonly WeatherValues[];
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** The start of the UTC day of an instant. */
export function utcDayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** The end of the sixth day after today (UTC): as far ahead as is asked for. */
export function lastAskedMs(nowMs: number): number {
  return utcDayStart(nowMs) + 7 * DAY_MS;
}

/**
 * The place rounded to 0.1 degree (about 11 km), the longitude wrapped into
 * [-180, 180): all that a service or the storage learns of a position.
 * Undefined for a place that is none.
 */
export function roundedPlace(place: WeatherPlace): WeatherPlace | undefined {
  const { lat, lng } = place;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90) {
    return undefined;
  }
  const tenth = (degrees: number): number => Math.round(degrees * 10) / 10 + 0;
  const wrapped = tenth(lng - 360 * Math.floor((lng + 180) / 360));
  return { lat: tenth(lat), lng: wrapped === 180 ? -180 : wrapped };
}
