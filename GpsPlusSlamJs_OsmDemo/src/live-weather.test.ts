/**
 * The live weather's state, on the real store and the real weather source;
 * only the network is replaced.
 *
 * WHY THESE TESTS MATTER. The page must ask nobody without the link's
 * switch, must never show one place's weather at another, and must not
 * resync the sky for a sun step inside one hour. How a service is asked, and
 * what is kept, is tested with the source in the framework.
 */

import {
  createWeatherSource,
  type WeatherCredit,
  type WeatherFetch,
} from "gps-plus-slam-app-framework/weather";
import { describe, expect, it, vi } from "vitest";

import {
  followLiveWeather,
  selectLiveWeather,
  selectWeatherLook,
  weatherCreditEntries,
  weatherFailed,
  weatherLoading,
  weatherReady,
} from "./live-weather.js";
import { createDemoStore, sunMoved, sunPlaceMoved } from "./osm-store.js";

const PLACE = { lat: 46.9822, lng: 7.7769 };
const NOON = Date.parse("2026-12-21T12:00Z");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ORIGIN = {
  service: "bright-sky",
  fetchedAtMs: NOON,
  kind: "forecast",
} as const;

/** A good Bright Sky body: three hours around noon. */
function body(): unknown {
  const cover = [10, 75, 100];
  return {
    weather: cover.map((cloud_cover, i) => ({
      timestamp: `2026-12-21T${11 + i}:00:00+00:00`,
      cloud_cover,
      precipitation: 0,
      condition: "dry",
    })),
  };
}

function demoStore() {
  return createDemoStore({
    start: PLACE,
    category: "all",
    sun: { instantMs: NOON, place: PLACE },
  }).store;
}

/** Follows with a source whose first service is Bright Sky. */
function follow(
  store: ReturnType<typeof demoStore>,
  respond: () => unknown,
  { enabled = true, now = NOON } = {},
) {
  const urls: string[] = [];
  const warn = vi.fn();
  const credits: (WeatherCredit | undefined)[] = [];
  let nowMs = now;
  const fetch: WeatherFetch = async (url) => {
    urls.push(url);
    const value = await respond();
    return { ok: true, status: 200, json: () => Promise.resolve(value) };
  };
  const source = createWeatherSource({
    fetch,
    store: null,
    random: () => 0.99,
    now: () => nowMs,
    warn,
  });
  const stop = followLiveWeather(store, {
    enabled,
    source,
    showCredit: (credit) => credits.push(credit),
    now: () => nowMs,
  });
  return {
    urls,
    warn,
    credits,
    stop,
    setNow: (ms: number) => {
      nowMs = ms;
    },
  };
}

/** Lets the fetch's promise chain settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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
    const hour = { atMs: NOON, cloudCover: 0.5, origin: ORIGIN };
    store.dispatch(weatherReady(hour));
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "ready",
      hour,
    });
    store.dispatch(weatherReady({ atMs: Number.NaN, origin: ORIGIN }));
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
    store.dispatch(
      weatherReady({ atMs: NOON, cloudCover: 0.5, origin: ORIGIN }),
    );
    const look = selectWeatherLook(store.getState());
    expect(look).toMatchObject({ cloudCover: 0.5 });
    expect(selectWeatherLook(store.getState())).toBe(look);
  });
});

describe("followLiveWeather", () => {
  // Why this test matters: without `weather=live` the page must never ask
  // a service, whatever the sun does.
  it("asks nothing without the switch", async () => {
    const store = demoStore();
    const { urls, credits } = follow(store, body, { enabled: false });
    store.dispatch(sunMoved(NOON + HOUR));
    store.dispatch(sunPlaceMoved({ lat: 10, lng: 10 }, NOON));
    await settle();
    expect(urls).toEqual([]);
    expect(credits).toEqual([]);
    expect(selectLiveWeather(store.getState()).status).toBe("idle");
  });

  // Why this test matters: the scene's hour is picked from the answer, and
  // the page says that it is on its way until then.
  it("puts the scene's hour in the store", async () => {
    const store = demoStore();
    const { urls } = follow(store, body);
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    await settle();
    expect(urls).toHaveLength(1);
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
    const { urls } = follow(store, body);
    await settle();
    // Just past the stamp: the amounts are now the next hour's.
    store.dispatch(sunMoved(NOON + 60_000));
    const before = selectLiveWeather(store.getState());
    expect(before.status).toBe("ready");
    store.dispatch(sunMoved(NOON + 120_000));
    store.dispatch(sunMoved(NOON + 600_000));
    expect(selectLiveWeather(store.getState())).toBe(before);
    store.dispatch(sunMoved(NOON + HOUR));
    expect(selectLiveWeather(store.getState())).not.toBe(before);
    expect(selectLiveWeather(store.getState()).hour?.cloudCover).toBe(1);
    expect(urls).toHaveLength(1);
  });

  // Why this test matters: a scene outside every service's window (a
  // recording's date= in the link) keeps today's sky, a ready state without
  // an hour, and asks nobody, until its time comes into the window.
  it("keeps today's sky outside the window and asks nothing", async () => {
    const store = demoStore();
    const now = NOON + 30 * DAY;
    const { urls } = follow(store, body, { now });
    await settle();
    expect(urls).toEqual([]);
    expect(selectLiveWeather(store.getState())).toEqual({
      status: "ready",
      hour: null,
    });
    expect(selectWeatherLook(store.getState())).toBeNull();
    store.dispatch(sunMoved(now));
    await settle();
    expect(urls.length).toBeGreaterThan(0);
  });

  describe("an hour of today that is past, where no service has past hours", () => {
    const FAR = { lat: 40.71, lng: -74.01 };

    /** MET Norway's answer at `now`: every hour of the next 6 days. */
    const met = (now: number, cover: number) => ({
      properties: {
        timeseries: Array.from({ length: 6 * 24 }, (_, i) => ({
          time: new Date(now + i * HOUR).toISOString().replace(".000", ""),
          data: {
            instant: { details: { cloud_area_fraction: cover } },
            next_1_hours: { details: { precipitation_amount: 0 } },
          },
        })),
      },
    });

    // Why this test matters: the page opens in the afternoon's sun. In the
    // evening that hour is past, and outside part of Europe no service knows
    // past hours, so without this the plain link would show no weather.
    it("shows the weather of now", async () => {
      const store = demoStore();
      const now = NOON + 5 * HOUR;
      store.dispatch(sunPlaceMoved(FAR, NOON));
      const { urls } = follow(store, () => met(now, 90), { now });
      await settle();
      await settle();
      expect(urls).toHaveLength(1);
      const { status, hour } = selectLiveWeather(store.getState());
      expect(status).toBe("ready");
      expect(hour?.cloudCover).toBe(0.9);
      // Yesterday, the weather of now would be a made-up sky.
      store.dispatch(sunMoved(NOON - 12 * HOUR));
      await settle();
      expect(selectLiveWeather(store.getState()).hour).toBeNull();
      expect(urls).toHaveLength(1);
    });

    // Why this test matters: the page opens on the viewer's date in the
    // sun of the place. Far to the east that hour is more than 12 hours past
    // on the viewer's evening, and is still the "today" the page shows.
    it("counts the viewer's whole day for a place far to the east", async () => {
      const store = demoStore();
      const now = new Date(2026, 11, 21, 20, 0).getTime();
      const tokyo = { lat: 35.68, lng: 139.77 };
      store.dispatch(sunPlaceMoved(tokyo, Date.parse("2026-12-21T05:10Z")));
      const { urls } = follow(store, () => met(now, 90), { now });
      await settle();
      await settle();
      expect(urls).toHaveLength(1);
      expect(selectLiveWeather(store.getState()).hour?.cloudCover).toBe(0.9);
    });

    // Why this test matters: an answer of days ago knows the hour too, and
    // no service can be asked about it any more; without a look at now, each
    // later evening would show a forecast days old and ask nobody.
    it("replaces the forecast of an earlier evening", async () => {
      const store = demoStore();
      let now = NOON + 5 * HOUR;
      let cover = 90;
      store.dispatch(sunPlaceMoved(FAR, NOON));
      const { urls, setNow } = follow(store, () => met(now, cover), { now });
      await settle();
      await settle();
      now += 3 * DAY;
      cover = 20;
      setNow(now);
      store.dispatch(sunMoved(NOON + 3 * DAY));
      await settle();
      await settle();
      expect(urls).toHaveLength(2);
      expect(selectLiveWeather(store.getState()).hour?.cloudCover).toBe(0.2);
    });
  });

  // Why this test matters: when no service answers, the scene keeps
  // today's values with one warning, and the place is asked again after
  // 10 minutes, not on every store change.
  it("falls back to today's sky and asks again after 10 minutes", async () => {
    const store = demoStore();
    const { urls, warn, setNow } = follow(store, () => ({ error: true }));
    await settle();
    expect(selectLiveWeather(store.getState()).status).toBe("failed");
    expect(selectWeatherLook(store.getState())).toBeNull();
    // Both services were tried.
    expect(urls).toHaveLength(2);
    store.dispatch(sunMoved(NOON + 60_000));
    await settle();
    expect(urls).toHaveLength(2);
    setNow(NOON + 600_000);
    store.dispatch(sunMoved(NOON + 120_000));
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    await settle();
    expect(urls).toHaveLength(4);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: an answer that arrives after the user moved on
  // must not put the old place's weather on the new place, and is there
  // when they come back.
  it("keeps an answer for a place the scene has left off the scene", async () => {
    const store = demoStore();
    let answer: (value: unknown) => void = () => {};
    let asked = 0;
    const { urls } = follow(
      store,
      () =>
        new Promise((resolve) => {
          if (++asked === 1) answer = resolve;
        }),
    );
    await settle();
    store.dispatch(sunPlaceMoved({ lat: 50, lng: 9 }, NOON));
    answer(body());
    await settle();
    expect(selectLiveWeather(store.getState()).status).toBe("loading");
    expect(urls).toHaveLength(2);
    store.dispatch(sunPlaceMoved(PLACE, NOON));
    expect(selectLiveWeather(store.getState()).hour?.cloudCover).toBe(0.75);
    expect(urls).toHaveLength(2);
  });

  // Why this test matters: the credit is owed to the service that answered,
  // known only then; a place without an answer owes none.
  it("tells the credit of who answered, once per change", async () => {
    const store = demoStore();
    const { credits } = follow(store, body);
    expect(credits).toEqual([]);
    await settle();
    store.dispatch(sunMoved(NOON + HOUR));
    expect(credits.map((credit) => credit?.text)).toEqual([
      "Weather data: Deutscher Wetterdienst via Bright Sky",
    ]);
    store.dispatch(sunPlaceMoved({ lat: 50, lng: 9 }, NOON));
    expect(credits.at(-1)).toBeUndefined();
    expect(credits).toHaveLength(2);
  });

  // Why this test matters: a stopped view must not go on asking.
  it("stops with its unsubscribe", async () => {
    const store = demoStore();
    const { urls, stop } = follow(store, body);
    stop();
    await settle();
    store.dispatch(sunPlaceMoved({ lat: 50, lng: 9 }, NOON));
    await settle();
    expect(urls).toHaveLength(1);
    expect(selectLiveWeather(store.getState()).hour).toBeNull();
  });
});

describe("weatherCreditEntries", () => {
  // Why this test matters: both services ask for their name, and their
  // licence for a link to it; the Credits view shows one link per row.
  it("lists the data and its licence, and nothing without an answer", () => {
    expect(weatherCreditEntries(undefined)).toEqual([]);
    expect(
      weatherCreditEntries({
        short: "A",
        text: "Data by A",
        href: "https://a.example/",
        licence: { name: "CC", href: "https://cc.example/" },
      }),
    ).toEqual([
      { short: "A", full: "Data by A", href: "https://a.example/" },
      {
        short: "CC",
        full: "Licence of the weather data: CC",
        href: "https://cc.example/",
      },
    ]);
  });
});
