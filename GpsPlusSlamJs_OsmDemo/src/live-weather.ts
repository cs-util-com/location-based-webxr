/**
 * The live weather behind the `weather=live` link: its state in the store
 * (`idle`, `loading`, `ready`, `failed`, and the scene's hour) and the one
 * place the page asks Open-Meteo for it (`followLiveWeather`).
 *
 * THE RULES IT KEEPS (privacy toward a free service, and politeness to it):
 * - no request at all without the switch;
 * - the position rounded to 0.1 degree before it leaves (`open-meteo.ts`);
 * - one request per rounded position for the session, the answer (or the
 *   failure) kept in memory; one answer covers the day before yesterday to
 *   the end of tomorrow (UTC), so moving the sun through those days asks
 *   nothing, and a scene outside them asks nothing at all (its answer would
 *   hold no hour for it);
 * - a failed, refused or slow request (5 s) costs one console warning for
 *   the session and leaves the scene at today's values; nothing waits on it.
 *
 * The view reads the look through {@link selectWeatherLook}; the mapping is
 * `weather-look.ts`'s.
 *
 * @see live-weather.ts.md
 */

import {
  forecastRequestUrl,
  forecastWindow,
  hourAt,
  parseForecast,
  roundedPlace,
  type Forecast,
  type WeatherHour,
  type WeatherPlace,
} from "./open-meteo.js";
import { weatherLook, type WeatherLook } from "./weather-look.js";

/** How long a request may take before the page gives up on it, ms. */
export const LIVE_WEATHER_TIMEOUT_MS = 5000;

type LiveWeatherStatus = "idle" | "loading" | "ready" | "failed";

/** The weather in the store. */
export interface LiveWeatherState {
  readonly status: LiveWeatherStatus;
  /**
   * The forecast's hour for the scene's time while `ready`; null in every
   * other state and when the scene's time is outside the forecast's window
   * (then the scene keeps today's values).
   */
  readonly hour: WeatherHour | null;
}

const IDLE: LiveWeatherState = { status: "idle", hour: null };

const LOADING = "weather/loading";
const READY = "weather/ready";
const FAILED = "weather/failed";

/** A request for the scene's place went out. */
export function weatherLoading(): { readonly type: typeof LOADING } {
  return { type: LOADING };
}

/** The scene's hour arrived (null: outside the forecast's window). */
export function weatherReady(hour: WeatherHour | null): {
  readonly type: typeof READY;
  readonly payload: WeatherHour | null;
} {
  return { type: READY, payload: hour };
}

/** The service failed for the scene's place. */
export function weatherFailed(): { readonly type: typeof FAILED } {
  return { type: FAILED };
}

/** Whether a payload is an hour (or null); anything else is ignored. */
function isHourOrNull(value: unknown): value is WeatherHour | null {
  if (value === null) return true;
  return (
    typeof value === "object" &&
    Number.isFinite((value as { atMs?: unknown }).atMs)
  );
}

/** The weather reducer; a payload that is not an hour is ignored. */
export function liveWeatherReducer(
  state: LiveWeatherState = IDLE,
  action: { readonly type: string; readonly payload?: unknown },
): LiveWeatherState {
  switch (action.type) {
    case LOADING:
      return state.status === "loading"
        ? state
        : { status: "loading", hour: null };
    case READY:
      return isHourOrNull(action.payload)
        ? { status: "ready", hour: action.payload }
        : state;
    case FAILED:
      return state.status === "failed"
        ? state
        : { status: "failed", hour: null };
    default:
      return state;
  }
}

/** The part of the store this module reads. */
interface WeatherRootState {
  readonly weather: LiveWeatherState;
  readonly sun: { readonly instantMs: number; readonly place: WeatherPlace };
}

/** The weather in the store. */
export function selectLiveWeather(state: WeatherRootState): LiveWeatherState {
  return state.weather;
}

let lookOf: { weather: LiveWeatherState; look: WeatherLook | null } | undefined;

/**
 * What the sky takes from the weather: the ready hour's look, or null for
 * today's sky (off, loading, failed, or outside the window). The same object
 * for the same state, so a subscriber applies a change once.
 */
export function selectWeatherLook(state: WeatherRootState): WeatherLook | null {
  const weather = state.weather;
  if (lookOf?.weather !== weather) {
    lookOf = {
      weather,
      look:
        weather.status === "ready" && weather.hour !== null
          ? weatherLook(weather.hour)
          : null,
    };
  }
  return lookOf.look;
}

/** The fetch the page hands in (the network boundary the tests mock). */
export type WeatherFetch = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}>;

export interface LiveWeatherOptions {
  /** The link's switch (`weather=live`); off, nothing is ever asked. */
  readonly enabled: boolean;
  readonly fetch: WeatherFetch;
  /** The one warning for the session; `console.warn` by default. */
  readonly warn?: (message: string) => void;
  /** The clock that places the forecast's window; `Date.now` by default. */
  readonly now?: () => number;
}

/** The store this follows. */
interface WeatherStore {
  getState(): WeatherRootState;
  dispatch(action: {
    readonly type: string;
    readonly payload?: unknown;
  }): unknown;
  subscribe(listener: () => void): () => void;
}

/** A place's request: under way, answered, or failed. */
type Asked = "loading" | Forecast | "failed";

/** The cache key of a rounded place. */
function placeKey(place: WeatherPlace): string {
  return `${place.lat},${place.lng}`;
}

/** Puts a ready hour (null: today's sky) in the store unless it is there. */
function showHour(
  store: WeatherStore,
  weather: LiveWeatherState,
  hour: WeatherHour | null,
): void {
  if (weather.status !== "ready" || weather.hour !== hour) {
    store.dispatch(weatherReady(hour));
  }
}

/**
 * Puts what is known of the scene's place in the store: nothing asked (the
 * scene is outside the window) is today's sky.
 */
function show(
  store: WeatherStore,
  known: Asked | undefined,
  weather: LiveWeatherState,
  instantMs: number,
): void {
  if (known === "loading") {
    if (weather.status !== "loading") store.dispatch(weatherLoading());
  } else if (known === "failed") {
    if (weather.status !== "failed") store.dispatch(weatherFailed());
  } else {
    // hourAt gives the same object for the same hour, so a sun step inside
    // it dispatches nothing.
    showHour(
      store,
      weather,
      known === undefined ? null : (hourAt(known, instantMs) ?? null),
    );
  }
}

/** One request, given up after {@link LIVE_WEATHER_TIMEOUT_MS}. */
async function requestForecast(
  fetch: WeatherFetch,
  place: WeatherPlace,
): Promise<Forecast> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_WEATHER_TIMEOUT_MS);
  try {
    const response = await fetch(forecastRequestUrl(place), {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseForecast(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps the store's weather on the scene's place and hour (the store's
 * sun): asks the service once per rounded place and picks the hour from
 * the answer. Disabled, it does nothing at all. Returns the unsubscribe.
 */
export function followLiveWeather(
  store: WeatherStore,
  options: LiveWeatherOptions,
): () => void {
  if (!options.enabled) return () => {};
  // eslint-disable-next-line no-console -- the one report of a failed service
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const now = options.now ?? Date.now;
  const asked = new Map<string, Asked>();
  let warned = false;
  let shown:
    { key: string; hourOf: Asked | undefined; atMs: number } | undefined;

  const warnOnce = (error: unknown): void => {
    if (warned) return;
    warned = true;
    warn(
      `live weather unavailable, the city keeps today's sky: ${error instanceof Error ? error.message : String(error)}`,
    );
  };

  const ask = (key: string, place: WeatherPlace): void => {
    asked.set(key, "loading");
    store.dispatch(weatherLoading());
    requestForecast(options.fetch, place).then(
      (forecast) => {
        asked.set(key, forecast);
        update();
      },
      (error: unknown) => {
        asked.set(key, "failed");
        warnOnce(error);
        update();
      },
    );
  };

  const update = (): void => {
    const { sun, weather } = store.getState();
    const place = roundedPlace(sun.place);
    const key = placeKey(place);
    const known = asked.get(key);
    if (
      shown?.key === key &&
      shown.hourOf === known &&
      shown.atMs === sun.instantMs
    ) {
      return;
    }
    const { startMs, endMs } = forecastWindow(now());
    const inWindow = sun.instantMs >= startMs && sun.instantMs < endMs;
    if (known === undefined && inWindow) {
      shown = { key, hourOf: "loading", atMs: sun.instantMs };
      ask(key, place);
      return;
    }
    shown = { key, hourOf: known, atMs: sun.instantMs };
    show(store, known, weather, sun.instantMs);
  };

  update();
  return store.subscribe(update);
}
