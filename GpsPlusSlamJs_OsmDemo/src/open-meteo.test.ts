/**
 * The Open-Meteo forecast: the request, the parser and the hour pick.
 *
 * WHY THESE TESTS MATTER. The weather comes from a service the page does
 * not control. A field it leaves out, a string where a number was, a cover
 * of 150 % or a negative visibility must leave that one value at today's
 * look instead of reaching the sky (a cover above 1 throws there), and the
 * position must be rounded before it leaves the page.
 */

import { describe, expect, it } from "vitest";

import {
  forecastRequestUrl,
  forecastWindow,
  hourAt,
  OPEN_METEO_CREDIT,
  parseForecast,
  roundedPlace,
} from "./open-meteo.js";

/**
 * Trimmed from a real response (made on the day this was written), four
 * hours of it, the position changed: the field names, the units and the
 * time format are the service's. The request asked then for the cover by
 * height and the weather code too, which `forecastRequestUrl` no longer
 * asks for; they stay to show that fields the parser does not read are
 * ignored.
 */
const RESPONSE = {
  latitude: 50.0,
  longitude: 8.0,
  generationtime_ms: 0.2,
  utc_offset_seconds: 0,
  timezone: "GMT",
  timezone_abbreviation: "GMT",
  elevation: 600,
  hourly_units: {
    time: "iso8601",
    cloud_cover: "%",
    cloud_cover_low: "%",
    cloud_cover_mid: "%",
    cloud_cover_high: "%",
    visibility: "m",
    wind_speed_850hPa: "m/s",
    wind_direction_850hPa: "°",
    direct_radiation: "W/m²",
    diffuse_radiation: "W/m²",
    weather_code: "wmo code",
  },
  hourly: {
    time: [
      "2026-12-21T07:00",
      "2026-12-21T08:00",
      "2026-12-21T09:00",
      "2026-12-21T10:00",
    ],
    cloud_cover: [100, 100, 92, 40],
    cloud_cover_low: [100, 100, 86, 30],
    cloud_cover_mid: [100, 37, 34, 10],
    cloud_cover_high: [0, 0, 0, 0],
    visibility: [12560, 19420, 28480, 30000],
    wind_speed_850hPa: [9.64, 10.76, 11.68, 12.1],
    wind_direction_850hPa: [240, 243, 247, 250],
    direct_radiation: [0, 0.3, 6.3, 80],
    diffuse_radiation: [0, 5.8, 33.8, 60],
    weather_code: [80, 80, 3, 2],
  },
};

const at = (iso: string) => Date.parse(iso);

/** The response with one hourly field replaced. */
function withField(name: string, values: unknown[]): unknown {
  return { ...RESPONSE, hourly: { ...RESPONSE.hourly, [name]: values } };
}

describe("the request", () => {
  // Why this test matters: the position leaves the page only rounded to a
  // tenth of a degree (about 11 km): the service needs no more to give the
  // place's weather.
  it("rounds the position to 0.1 degree", () => {
    expect(roundedPlace({ lat: 46.9822, lng: 7.7769 })).toEqual({
      lat: 47,
      lng: 7.8,
    });
    expect(roundedPlace({ lat: -33.849, lng: -151.21 })).toEqual({
      lat: -33.8,
      lng: -151.2,
    });
  });

  // Why this test matters: the parser reads these exact names and units; a
  // request without `wind_speed_unit=ms` would hand it km/h.
  // The forecast's days count today: "2" ends the window at the end of
  // tomorrow, the window the docs name.
  it("asks for the hourly fields in UTC, m/s, two days back and to the end of tomorrow", () => {
    const url = new URL(forecastRequestUrl({ lat: 46.9822, lng: 7.7769 }));
    expect(url.origin + url.pathname).toBe(
      "https://api.open-meteo.com/v1/forecast",
    );
    const q = url.searchParams;
    expect(q.get("latitude")).toBe("47");
    expect(q.get("longitude")).toBe("7.8");
    expect(q.get("hourly")).toBe(
      "cloud_cover,visibility,wind_speed_850hPa,wind_direction_850hPa," +
        "direct_radiation,diffuse_radiation",
    );
    expect(q.get("timezone")).toBe("UTC");
    expect(q.get("past_days")).toBe("2");
    expect(q.get("forecast_days")).toBe("2");
    expect(q.get("wind_speed_unit")).toBe("ms");
  });
});

describe("parseForecast", () => {
  // Why this test matters: the real shape, read whole.
  it("reads every hour of a good response", () => {
    const forecast = parseForecast(RESPONSE);
    expect(forecast.hours).toHaveLength(4);
    expect(forecast.hours[1]).toEqual({
      atMs: at("2026-12-21T08:00Z"),
      cloudCover: 1,
      visibilityM: 19420,
      wind: { speedMs: 10.76, fromDeg: 243 },
      radiation: { directWm2: 0.3, diffuseWm2: 5.8 },
    });
    expect(forecast.hours[3]!.cloudCover).toBeCloseTo(0.4, 12);
  });

  // Why this test matters: a field the service leaves out leaves only that
  // value at today's look; the others still arrive.
  it("leaves out a missing field and keeps the rest", () => {
    const hourly: Record<string, unknown> = { ...RESPONSE.hourly };
    delete hourly["visibility"];
    delete hourly["wind_direction_850hPa"];
    const forecast = parseForecast({ ...RESPONSE, hourly });
    const hour = forecast.hours[2]!;
    expect(hour.visibilityM).toBeUndefined();
    expect(hour.wind).toBeUndefined();
    expect(hour.cloudCover).toBeCloseTo(0.92, 12);
    expect(hour.radiation).toEqual({ directWm2: 6.3, diffuseWm2: 33.8 });
  });

  // Why this test matters: JSON null (the service's gap), a string and a
  // NaN are not numbers the sky can take.
  it("leaves out a value of the wrong type", () => {
    const forecast = parseForecast(
      withField("cloud_cover", [null, "90", Number.NaN, 40]),
    );
    expect(forecast.hours.map((h) => h.cloudCover)).toEqual([
      undefined,
      undefined,
      undefined,
      0.4,
    ]);
    const radiation = parseForecast(
      withField("direct_radiation", [0, "x", 6.3, 80]),
    );
    expect(radiation.hours[1]!.radiation).toBeUndefined();
  });

  // Why this test matters: a cover outside 0 to 100 % would throw in the
  // sky; a negative visibility or radiation and a negative wind mean
  // nothing.
  it("leaves out a value out of range", () => {
    expect(
      parseForecast(withField("cloud_cover", [-1, 101, 0, 100])).hours.map(
        (h) => h.cloudCover,
      ),
    ).toEqual([undefined, undefined, 0, 1]);
    expect(
      parseForecast(withField("visibility", [-5, 0, 1, 2])).hours.map(
        (h) => h.visibilityM,
      ),
    ).toEqual([undefined, 0, 1, 2]);
    expect(
      parseForecast(withField("wind_speed_850hPa", [-1, 0, 1, 2])).hours[0]!
        .wind,
    ).toBeUndefined();
    expect(
      parseForecast(withField("diffuse_radiation", [-1, 0, 1, 2])).hours[0]!
        .radiation,
    ).toBeUndefined();
  });

  // Why this test matters: a direction is read modulo a turn, so 360 and
  // 0 are the same wind and a service's -10 is 350.
  it("folds the wind direction into 0 to 360", () => {
    const forecast = parseForecast(
      withField("wind_direction_850hPa", [360, -10, 725, 90]),
    );
    expect(forecast.hours.map((h) => h.wind?.fromDeg)).toEqual([0, 350, 5, 90]);
  });

  // Why this test matters: without a time line there is no hour to pick;
  // the caller must see a failure, not an empty forecast that looks fine.
  it("refuses a response without a time line", () => {
    for (const bad of [
      null,
      "x",
      {},
      { hourly: {} },
      { hourly: { time: "2026" } },
      { hourly: { time: ["not a time"] } },
      // An empty time line is no forecast, not a ready one with no hour.
      { hourly: { time: [] } },
      { error: true, reason: "Cannot initialize WeatherVariable" },
    ]) {
      expect(() => parseForecast(bad)).toThrow(TypeError);
    }
  });

  // Why this test matters: a column shorter than the time line must not
  // shift the values onto the wrong hours.
  it("leaves out a column that does not match the time line", () => {
    const forecast = parseForecast(withField("cloud_cover", [10, 20]));
    expect(forecast.hours.every((h) => h.cloudCover === undefined)).toBe(true);
  });
});

describe("hourAt", () => {
  const forecast = parseForecast(RESPONSE);

  // Why this test matters: the scene's time (the sun's) picks the hour; it
  // need not be on the hour.
  it("picks the hour nearest the scene's time inside the window", () => {
    expect(hourAt(forecast, at("2026-12-21T08:29Z"))?.atMs).toBe(
      at("2026-12-21T08:00Z"),
    );
    expect(hourAt(forecast, at("2026-12-21T08:31Z"))?.atMs).toBe(
      at("2026-12-21T09:00Z"),
    );
    expect(hourAt(forecast, at("2026-12-21T10:30Z"))?.atMs).toBe(
      at("2026-12-21T10:00Z"),
    );
  });

  // Why this test matters: the service's radiation is the mean over the
  // hour BEFORE its stamp. Taken from the nearest stamp it could describe
  // an hour centred up to an hour away (around sunset, partly darkness);
  // the stamp that ends at or after the scene's time covers the scene's
  // time itself.
  it("takes the radiation from the hour that covers the scene's time", () => {
    const early = hourAt(forecast, at("2026-12-21T08:20Z"));
    expect(early?.cloudCover).toBe(1);
    expect(early?.radiation).toEqual({ directWm2: 6.3, diffuseWm2: 33.8 });
    expect(hourAt(forecast, at("2026-12-21T09:00Z"))?.radiation).toEqual({
      directWm2: 6.3,
      diffuseWm2: 33.8,
    });
    // After the last stamp no hour covers the scene's time: no reading.
    const late = hourAt(forecast, at("2026-12-21T10:20Z"));
    expect(late?.cloudCover).toBe(0.4);
    expect(late?.radiation).toBeUndefined();
  });

  // Why this test matters: a scene a year back or ahead has no weather in
  // the window; it must fall back to today's look, not borrow an hour.
  it("gives nothing outside the window", () => {
    expect(hourAt(forecast, at("2026-12-21T06:29Z"))).toBeUndefined();
    expect(hourAt(forecast, at("2026-12-21T11:00Z"))).toBeUndefined();
    expect(hourAt(forecast, at("2025-06-21T12:00Z"))).toBeUndefined();
    expect(hourAt(forecast, Number.NaN)).toBeUndefined();
  });

  // Why this test matters: the window runs to the end of tomorrow, but its
  // last stamp is 23:00; a scene at 23:45 tomorrow is still inside it and
  // must get that hour, not today's sky.
  it("gives the last hour up to the window's end", () => {
    const end = parseForecast({
      hourly: {
        time: ["2026-12-22T22:00", "2026-12-22T23:00"],
        cloud_cover: [10, 80],
      },
    });
    expect(hourAt(end, at("2026-12-22T23:45Z"))?.cloudCover).toBe(0.8);
    expect(hourAt(end, at("2026-12-22T23:59Z"))?.cloudCover).toBe(0.8);
    expect(hourAt(end, at("2026-12-23T00:00Z"))).toBeUndefined();
  });

  // Why this test matters: the window starts at its first stamp (00:00 of
  // the day before yesterday). A scene just before it lies outside the
  // window and gets today's sky, not the first stamp's hour.
  it("gives nothing before the first stamp", () => {
    expect(hourAt(forecast, at("2026-12-21T06:45Z"))).toBeUndefined();
    expect(hourAt(forecast, at("2026-12-21T06:59Z"))).toBeUndefined();
    expect(hourAt(forecast, at("2026-12-21T07:00Z"))?.atMs).toBe(
      at("2026-12-21T07:00Z"),
    );
  });
});

describe("forecastWindow", () => {
  // Why this test matters: the page asks nothing for a scene outside this
  // span, so it must be the span one answer covers: from the start of the
  // UTC day before yesterday to the end of tomorrow.
  it("runs from two days back to the end of tomorrow, UTC", () => {
    expect(forecastWindow(at("2026-12-21T09:41Z"))).toEqual({
      startMs: at("2026-12-19T00:00Z"),
      endMs: at("2026-12-23T00:00Z"),
    });
  });
});

// Why this test matters: the free service's terms ask for this credit with
// a link; a reworded or unlinked credit would not meet them.
describe("the service's credit", () => {
  it("says the words the service asks for and links its site", () => {
    expect(OPEN_METEO_CREDIT.full).toBe("Weather data by Open-Meteo.com");
    expect(OPEN_METEO_CREDIT.href).toBe("https://open-meteo.com/");
  });
});
