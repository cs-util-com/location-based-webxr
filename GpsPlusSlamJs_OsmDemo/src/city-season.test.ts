/**
 * Why this suite matters: the season is on for every visitor. Snow that no
 * report names in a low town, or frost on a summer evening, would be a false
 * statement about a real place.
 */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  citySeasonAtBoot,
  citySeasonDay,
  createCitySeason,
  type CitySeasonOptions,
} from "./city-season.js";

const VIENNA = { lat: 48.21, lng: 16.37 };
const at = (
  iso: string,
  more: Partial<CitySeasonOptions> = {},
): CitySeasonOptions => ({
  mode: "auto",
  now: () => ({ instantMs: Date.parse(iso), place: VIENNA }),
  // A sun that rises all the time, 3 degrees high at the asked moment.
  sunHeight: (ms) => 0.052 + (ms - Date.parse(iso)) * 1e-8,
  ...more,
});

describe("citySeasonAtBoot", () => {
  it("goes by the date without a key, reads its words and warns of others", () => {
    const warn = vi.fn();
    expect(citySeasonAtBoot("", warn)).toBe("auto");
    expect(citySeasonAtBoot("?season=frost", warn)).toBe("frost");
    expect(citySeasonAtBoot("?season=snow", warn)).toBe("snow");
    expect(warn).not.toHaveBeenCalled();
    expect(citySeasonAtBoot("?season=mars", warn)).toBe("auto");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("citySeasonDay", () => {
  it("shows no snow in a low town without a report", () => {
    const day = citySeasonDay(at("2026-01-20T07:00:00Z"), 170);
    expect(day.townSnow).toBe(0);
    expect(day.state.snowLineM).toBeGreaterThan(170 + 300);
  });

  it("shows it after reported snowfall, from the hours before the moment", () => {
    const range = vi.fn(() => [
      { snowMmPerH: 1.5, temperatureC: -3 },
      { snowMmPerH: 1.5, temperatureC: -3 },
    ]);
    const weather = { at: () => undefined, range };
    const iso = "2026-01-20T07:00:00Z";
    expect(citySeasonDay(at(iso, { weather }), 170).townSnow).toBeGreaterThan(
      0.9,
    );
    const [, from, to] = range.mock.calls[0] as unknown as [
      unknown,
      number,
      number,
    ];
    expect(to).toBe(Date.parse(iso));
    expect(from).toBeLessThan(to);
  });

  it("forces snow and frost by the link, whatever the day", () => {
    const summer = "2026-07-20T07:00:00Z";
    expect(citySeasonDay(at(summer, { mode: "snow" }), 170).townSnow).toBe(1);
    expect(citySeasonDay(at(summer, { mode: "frost" }), 170).frost).toBe(1);
    expect(citySeasonDay(at(summer), 170)).toMatchObject({
      townSnow: 0,
      frost: 0,
    });
  });

  it("has no frost while the sun goes down", () => {
    const iso = "2026-02-03T16:00:00Z";
    const sunHeight = (ms: number) => 0.05 - (ms - Date.parse(iso)) * 1e-8;
    const weather = {
      at: () => ({ temperatureC: -6, cloudCover: 0 }),
      range: () => [],
    };
    expect(citySeasonDay(at(iso, { sunHeight, weather }), 170).frost).toBe(0);
    expect(citySeasonDay(at(iso, { weather }), 170).frost).toBeGreaterThan(0.5);
  });
});

describe("createCitySeason", () => {
  const frame = () => ({
    scene: new THREE.Group(),
    eye: new THREE.Vector3(),
    datumM: 170,
  });

  it("works the day out once a minute of the scene, not once a frame", () => {
    const sunHeight = vi.fn(() => 0.05);
    let ms = Date.parse("2026-01-20T07:00:00Z");
    const season = createCitySeason({
      mode: "auto",
      now: () => ({ instantMs: ms, place: VIENNA }),
      sunHeight,
    });
    season.prepareFrame(frame());
    const once = sunHeight.mock.calls.length;
    ms += 16;
    season.prepareFrame(frame());
    expect(sunHeight.mock.calls.length).toBe(once);
    ms += 60_000;
    season.prepareFrame(frame());
    expect(sunHeight.mock.calls.length).toBe(2 * once);
  });

  it("takes a report that arrives while the clock stands still", () => {
    // Why: the page opens at a fixed moment, and the report comes later.
    const reports: { temperatureC: number }[] = [];
    const range = vi.fn(() => []);
    const season = createCitySeason({
      ...at("2026-01-20T07:00:00Z"),
      weather: { at: () => reports[0], range },
    });
    season.prepareFrame(frame());
    reports.push({ temperatureC: -5 });
    season.prepareFrame(frame());
    expect(range).toHaveBeenCalledTimes(2);
  });
});
