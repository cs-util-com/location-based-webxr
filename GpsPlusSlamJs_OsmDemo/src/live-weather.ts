/**
 * The live weather behind the `weather=live` link: its state in the store
 * (`idle`, `loading`, `ready`, `failed`, and the scene's hour) and what
 * keeps it on the scene's place and hour (`followLiveWeather`).
 *
 * Who is asked, how often, and what stays on the device is the weather
 * source's (`gps-plus-slam-app-framework/weather`). What this module adds:
 * without the switch the source is never touched, so nothing is asked and
 * nothing is stored; and the store changes only when the scene's weather
 * does.
 *
 * The view reads the look through {@link selectWeatherLook}; the mapping is
 * `weather-look.ts`'s.
 *
 * @see live-weather.ts.md
 */

import type {
  WeatherCredit,
  WeatherHour,
  WeatherPlace,
  WeatherSource,
} from "gps-plus-slam-app-framework/weather";
import type { AttributionEntry } from "./attribution-view.js";
import { sunDateOf, viewerToday } from "./sun-clock.js";
import { weatherLook, type WeatherLook } from "./weather-look.js";

type LiveWeatherStatus = "idle" | "loading" | "ready" | "failed";

/** The weather in the store. */
export interface LiveWeatherState {
  readonly status: LiveWeatherStatus;
  /**
   * The hour of the scene's time while `ready`; null in every other state
   * and when no hour is known for that time (then the scene keeps today's
   * values).
   */
  readonly hour: WeatherHour | null;
}

const IDLE: LiveWeatherState = { status: "idle", hour: null };

const LOADING = "weather/loading";
const READY = "weather/ready";
const FAILED = "weather/failed";

/** The first answer for the scene's place is on its way. */
export function weatherLoading(): { readonly type: typeof LOADING } {
  return { type: LOADING };
}

/** The scene's hour arrived (null: none is known for it). */
export function weatherReady(hour: WeatherHour | null): {
  readonly type: typeof READY;
  readonly payload: WeatherHour | null;
} {
  return { type: READY, payload: hour };
}

/** Every service failed for the scene's place. */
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
 * today's sky (off, loading, failed, or no hour known). The same object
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

/** A credit as the map's Credits view lists it: the data, then its licence. */
export function weatherCreditEntries(
  credit: WeatherCredit | undefined,
): readonly AttributionEntry[] {
  if (credit === undefined) return [];
  const { short, text, href, licence } = credit;
  return [
    { short, full: text, href },
    {
      short: licence.name,
      full: `Licence of the weather data: ${licence.name}`,
      href: licence.href,
    },
  ];
}

export interface LiveWeatherOptions {
  /** The link's switch (`weather=live`); off, the source is never touched. */
  readonly enabled: boolean;
  readonly source: WeatherSource;
  /** Told each time another service's answer (or none) is in use. */
  readonly showCredit: (credit: WeatherCredit | undefined) => void;
  /** `Date.now` by default. */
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

/**
 * How long ago an hour may be to show the weather of now when its own is not
 * known, ms: from the afternoon sun the page opens in to past midnight.
 */
const NOW_COUNTS_MS = 12 * 3_600_000;

/**
 * Whether a past hour may show the weather of now: one of the last
 * {@link NOW_COUNTS_MS}, or of the viewer's today. The page opens on the
 * viewer's date in the place's sun, which far to the east is longer ago.
 */
function nowCounts(
  place: WeatherPlace,
  instantMs: number,
  nowMs: number,
): boolean {
  if (instantMs >= nowMs) return false;
  if (nowMs - instantMs <= NOW_COUNTS_MS) return true;
  const date = sunDateOf(instantMs, place);
  const today = viewerToday(new Date(nowMs));
  return (
    date.day === today.day &&
    date.month === today.month &&
    date.year === today.year
  );
}

/**
 * The instant whose weather the scene shows: its own, or now for a past hour
 * that is not known and close enough ({@link nowCounts}). Sees to it that
 * the source looks after it.
 */
function lookAfter(
  source: WeatherSource,
  { place, instantMs }: { place: WeatherPlace; instantMs: number },
  nowMs: number,
): number {
  source.load(place, instantMs);
  if (
    !nowCounts(place, instantMs, nowMs) ||
    source.status(place) === "loading"
  ) {
    return instantMs;
  }
  // Also when the hour is known: by an answer of days ago, perhaps, which
  // only a question about now can renew where no service has past hours.
  source.load(place, nowMs);
  return source.at(place, instantMs) === undefined ? nowMs : instantMs;
}

/** Puts what the source knows of an instant at the scene in the store. */
function show(store: WeatherStore, source: WeatherSource, atMs: number): void {
  const { sun, weather } = store.getState();
  const status = source.status(sun.place);
  if (status === "loading" || status === "failed") {
    if (weather.status === status) return;
    store.dispatch(status === "loading" ? weatherLoading() : weatherFailed());
    return;
  }
  // The source gives the same object for the same hour, so a sun step
  // inside it dispatches nothing.
  const hour = source.at(sun.place, atMs) ?? null;
  if (weather.status !== "ready" || weather.hour !== hour) {
    store.dispatch(weatherReady(hour));
  }
}

/**
 * Keeps the store's weather on the scene's place and hour (the store's
 * sun). Disabled, it does nothing at all. Returns the unsubscribe.
 */
export function followLiveWeather(
  store: WeatherStore,
  { enabled, source, showCredit, now = Date.now }: LiveWeatherOptions,
): () => void {
  if (!enabled) return () => {};
  let credited: WeatherCredit | undefined;

  const update = (): void => {
    const { sun } = store.getState();
    // On every change, not only the sun's: it costs nothing while the
    // weather is known, and is what refreshes it after hours.
    const atMs = lookAfter(source, sun, now());
    const credit = source.credit(sun.place);
    if (credit !== credited) {
      credited = credit;
      showCredit(credit);
    }
    show(store, source, atMs);
  };

  const stopSource = source.subscribe(update);
  const stopStore = store.subscribe(update);
  update();
  return () => {
    stopSource();
    stopStore();
  };
}
