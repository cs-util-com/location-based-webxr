/**
 * The live weather's state and its one network boundary.
 *
 * WHY THESE TESTS MATTER. The privacy and politeness rules toward a free
 * service live here: no request at all without the link's switch, the position rounded
 * before it leaves, one request per rounded position for the session, a
 * failed or slow service costing one warning and never a wait. The fetch is
 * mocked at the boundary only; the store is the real one.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  followLiveWeather,
  LIVE_WEATHER_TIMEOUT_MS,
  selectLiveWeather,
  selectWeatherLook,
  weatherFailed,
  weatherLoading,
  weatherReady,
  type WeatherFetch,
} from "./live-weather.js";
import { createDemoStore, sunMoved, sunPlaceMoved } from "./osm-store.js";

const PLACE = { lat: 46.9822, lng: 7.7769 };
const NOON = Date.parse("2026-12-21T12:00Z");

/** A good body: three hours around noon, the service's shape. */
function body(): unknown {
  return {
    hourly: {
      time: ["2026-12-21T11:00", "2026-12-21T12:00", "2026-12-21T13:00"],
      cloud_cover: [10, 75, 100],
      visibility: [30000, 24000, 9000],
      wind_speed_850hPa: [4, 8, 12],
      wind_direction_850hPa: [180, 270, 0],
      direct_radiation: [300, 100, 0],
      diffuse_radiation: [80, 120, 90],
    },
  };
}

function demoStore() {
  return createDemoStore({
    start: PLACE,
    category: "all",
    sun: { instantMs: NOON, place: PLACE },
  }).store;
}

/** A fetch that answers `respond` and records every URL. */
function recordingFetch(respond: () => Promise<unknown>) {
  const urls: string[] = [];
  const fetch: WeatherFetch = async (url) => {
    urls.push(url);
    const value = await respond();
    return { ok: true, status: 200, json: () => Promise.resolve(value) };
  };
  return { urls, fetch };
}

/** Lets the fetch's promise chain settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

describe("the live weather's state", () => {
  // Why this test matters: the four states are what the view and a person
  // reading the store see; a bad payload must not land.
  it("moves through idle, loading, ready and failed", () => {
    const store = demoStore();
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "idle",
      hour: null,
    });
    store.dispatch(weatherLoading());
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    const hour = { atMs: NOON, cloudCover: 0.5 };
    store.dispatch(weatherReady(hour));
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "ready",
      hour,
    });
    store.dispatch(weatherReady({ atMs: Number.NaN }));
    expect(selectLiveWeather(store.getState()).hour).toEqual(hour);
    store.dispatch(weatherFailed());
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "failed",
      hour: null,
    });
  });

  // Why this test matters: the view reads the look through this selector;
  // anything but a ready hour is today's sky (null), and an unchanged state
  // gives the same object, so the view re-applies nothing.
  it("gives the view a look only for a ready hour", () => {
    const store = demoStore();
    expect(selectWeatherLook(store.getState())).toBeNull();
    store.dispatch(weatherReady(null));
    expect(selectWeatherLook(store.getState())).toBeNull();
    store.dispatch(weatherReady({ atMs: NOON, cloudCover: 0.5 }));
    const look = selectWeatherLook(store.getState());
    expect(look).toEqual({ cloudCover: 0.5 });
    expect(selectWeatherLook(store.getState())).toBe(look);
  });
});

describe("followLiveWeather", () => {
  // Why this test matters: without `weather=live` the page must never ask
  // the service, whatever the sun does.
  it("asks nothing without the switch", async () => {
    const store = demoStore();
    const { urls, fetch } = recordingFetch(() => Promise.resolve(body()));
    followLiveWeather(store, { enabled: false, fetch });
    store.dispatch(sunMoved(NOON + 3_600_000));
    store.dispatch(sunPlaceMoved({ lat: 10, lng: 10 }, NOON));
    await settle();
    expect(urls).toEqual([]);
    expect(selectLiveWeather(store.getState()).status).toBe("idle");
  });

  // Why this test matters: the request carries the rounded position only,
  // and the scene's hour is picked from the answer.
  it("asks once for the rounded position and picks the scene's hour", async () => {
    const store = demoStore();
    const { urls, fetch } = recordingFetch(() => Promise.resolve(body()));
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch });
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    await settle();
    expect(urls).toHaveLength(1);
    const q = new URL(urls[0]!).searchParams;
    expect([q.get("latitude"), q.get("longitude")]).toEqual(["47", "7.8"]);
    const state = selectLiveWeather(store.getState());
    expect(state.status).toBe("ready");
    expect(state.hour?.atMs).toBe(NOON);
    expect(state.hour?.cloudCover).toBe(0.75);
  });

  // Why this test matters: a timelapse moves the sun every frame; each new
  // weather state rebuilds the look and resyncs the sky outside the
  // timelapse's own throttle, so steps inside one hour must leave the
  // weather state untouched.
  it("changes nothing for sun steps inside the same hour", async () => {
    const store = demoStore();
    const { fetch } = recordingFetch(() => Promise.resolve(body()));
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch });
    await settle();
    // Just past the stamp: the radiation is now the next hour's mean.
    store.dispatch(sunMoved(NOON + 60_000));
    const before = selectLiveWeather(store.getState());
    expect(before.status).toBe("ready");
    store.dispatch(sunMoved(NOON + 120_000));
    store.dispatch(sunMoved(NOON + 600_000));
    expect(selectLiveWeather(store.getState())).toBe(before);
    store.dispatch(sunMoved(NOON + 3_600_000));
    expect(selectLiveWeather(store.getState())).not.toBe(before);
  });

  // Why this test matters: moving the sun through the day, or the user
  // within the same tenth of a degree, must not ask again; another place
  // asks once more.
  it("asks once per rounded position for the session", async () => {
    const store = demoStore();
    const { urls, fetch } = recordingFetch(() => Promise.resolve(body()));
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch });
    await settle();
    store.dispatch(sunMoved(NOON + 3_600_000));
    expect(selectLiveWeather(store.getState()).hour?.cloudCover).toBe(1);
    store.dispatch(sunPlaceMoved({ lat: 46.96, lng: 7.81 }, NOON));
    await settle();
    expect(urls).toHaveLength(1);
    store.dispatch(sunPlaceMoved({ lat: 48.5, lng: 9.1 }, NOON));
    await settle();
    expect(urls).toHaveLength(2);
    store.dispatch(sunPlaceMoved(PLACE, NOON));
    await settle();
    expect(urls).toHaveLength(2);
  });

  // Why this test matters: a scene outside the forecast's window keeps
  // today's sky (a ready state without an hour), with no new request.
  it("keeps today's sky outside the window", async () => {
    const store = demoStore();
    const { urls, fetch } = recordingFetch(() => Promise.resolve(body()));
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch });
    await settle();
    store.dispatch(sunMoved(NOON - 30 * 86_400_000));
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "ready",
      hour: null,
    });
    expect(selectWeatherLook(store.getState())).toBeNull();
    expect(urls).toHaveLength(1);
  });

  // Why this test matters: an answer holds hours from the day before
  // yesterday to the end of tomorrow only; a scene years back (a recording's
  // date= in the link) would send the position for an answer with no hour
  // for it. It asks nothing and keeps today's sky until the scene's time
  // comes into the window.
  it("asks nothing for a scene outside the forecast's window", async () => {
    const store = demoStore();
    const { urls, fetch } = recordingFetch(() => Promise.resolve(body()));
    const now = NOON + 30 * 86_400_000;
    followLiveWeather(store, { enabled: true, now: () => now, fetch });
    await settle();
    expect(urls).toEqual([]);
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "ready",
      hour: null,
    });
    store.dispatch(sunMoved(now));
    await settle();
    expect(urls).toHaveLength(1);
  });

  // Why this test matters: a failed service costs one console warning and
  // leaves the scene at today's values, and it is not asked again for the
  // same place.
  it("warns once on a failure and asks no more for that place", async () => {
    const store = demoStore();
    const warn = vi.fn();
    const urls: string[] = [];
    const fetch: WeatherFetch = (url) => {
      urls.push(url);
      // A good body: only the status may turn this into a failure.
      return Promise.resolve({
        ok: false,
        status: 503,
        json: () => Promise.resolve(body()),
      });
    };
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch, warn });
    await settle();
    expect(selectLiveWeather(store.getState()).status).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
    store.dispatch(sunMoved(NOON + 3_600_000));
    store.dispatch(sunPlaceMoved({ lat: 40, lng: 3 }, NOON));
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(urls).toHaveLength(2);
    store.dispatch(sunPlaceMoved(PLACE, NOON));
    await settle();
    expect(urls).toHaveLength(2);
    expect(selectLiveWeather(store.getState()).status).toBe("failed");
  });

  // Why this test matters: a body the parser refuses is a failure like a
  // network error, not a ready state with nothing in it.
  it("fails on a body without a forecast", async () => {
    const store = demoStore();
    const warn = vi.fn();
    const { fetch } = recordingFetch(() => Promise.resolve({ error: true }));
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch, warn });
    await settle();
    expect(selectLiveWeather(store.getState()).status).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a slow service must not hold the scene; after
  // the timeout the request is aborted and the state says failed.
  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    const store = demoStore();
    const warn = vi.fn();
    let signal: AbortSignal | undefined;
    const fetch: WeatherFetch = (_url, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });
    };
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch, warn });
    expect(LIVE_WEATHER_TIMEOUT_MS).toBe(5000);
    await vi.advanceTimersByTimeAsync(LIVE_WEATHER_TIMEOUT_MS - 1);
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(selectLiveWeather(store.getState()).status).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: an answer that arrives after the user moved on
  // must not put the old place's weather on the new place.
  it("drops an answer for a place the scene has left", async () => {
    const store = demoStore();
    let answer: (value: unknown) => void = () => {};
    const urls: string[] = [];
    const fetch: WeatherFetch = async (url) => {
      urls.push(url);
      const value = await new Promise((resolve) => {
        if (urls.length === 1) answer = resolve;
      });
      return { ok: true, status: 200, json: () => Promise.resolve(value) };
    };
    followLiveWeather(store, { enabled: true, now: () => NOON, fetch });
    store.dispatch(sunPlaceMoved({ lat: 30, lng: 30 }, NOON));
    answer(body());
    await settle();
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    expect(urls).toHaveLength(2);
  });
});
