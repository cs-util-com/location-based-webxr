/**
 * Why this suite matters: the whole city changes its colours by these rules,
 * on every page load and without anyone asking for it. A wrong hemisphere or
 * snow in a summer town would be seen by everybody.
 */
import { describe, expect, it } from "vitest";

import {
  frostAt,
  leafSeasonAt,
  seasonAt,
  snowLineM,
  townSnowFrom,
} from "./season-rules.js";

const at = (date: string, lat: number, lng = 10, heightM = 0) => ({
  instantMs: Date.parse(`${date}T12:00:00Z`),
  lat,
  lng,
  heightM,
});

describe("leafSeasonAt", () => {
  it("turns the leaves in autumn and not in summer, in both hemispheres", () => {
    // Why: half a year apart, or the south turns red in its spring. The
    // southern place is a valley in New Zealand, whose poplars peak in April.
    expect(leafSeasonAt(at("2026-10-25", 50)).autumn).toBeGreaterThan(0.6);
    expect(leafSeasonAt(at("2026-07-15", 50)).autumn).toBe(0);
    expect(
      leafSeasonAt(at("2026-04-25", -45, 169, 400)).autumn,
    ).toBeGreaterThan(0.5);
    expect(leafSeasonAt(at("2026-10-25", -45)).autumn).toBe(0);
  });

  it("knows no season between the tropics", () => {
    // Why: a tree in Singapore or Nairobi is green all year.
    for (const date of ["2026-01-10", "2026-04-10", "2026-10-25"]) {
      for (const lat of [-20, -1, 1.3, 20]) {
        expect(leafSeasonAt(at(date, lat))).toMatchObject({
          autumn: 0,
          winter: 0,
          blossom: 0,
          fresh: 0,
        });
      }
    }
  });

  it("flowers in spring, earlier in the south", () => {
    // Why: the blossom is a week or two, so its date has to be right.
    expect(leafSeasonAt(at("2026-04-02", 35.7)).blossom).toBeGreaterThan(0.5);
    expect(leafSeasonAt(at("2026-04-02", 60)).blossom).toBe(0);
    expect(leafSeasonAt(at("2026-05-10", 60)).blossom).toBeGreaterThan(0.3);
    expect(leafSeasonAt(at("2026-08-10", 50)).blossom).toBe(0);
  });

  it("turns earlier the higher a place lies", () => {
    // Why: a mountain wood turns from the top down.
    const low = leafSeasonAt(at("2026-10-05", 47, 8, 300));
    const high = leafSeasonAt(at("2026-10-05", 47, 8, 1500));
    expect(high.autumn).toBeGreaterThan(low.autumn + 0.2);
  });

  it("is quiet in winter and green in summer", () => {
    expect(leafSeasonAt(at("2026-01-15", 50)).winter).toBe(1);
    expect(leafSeasonAt(at("2026-06-21", 50)).winter).toBe(0);
  });

  it("leaves more trees green round the Mediterranean and turns more red in the east", () => {
    // Why: olive, holm oak and pine do not turn; the red maples stand in
    // eastern North America and eastern Asia, Europe turns yellow.
    const day = "2026-11-05";
    expect(leafSeasonAt(at(day, 37, 14)).turning).toBeLessThan(
      leafSeasonAt(at(day, 52, 14)).turning - 0.2,
    );
    // Sydney's figs and eucalyptus do not turn either.
    expect(leafSeasonAt(at("2026-05-25", -34, 151)).turning).toBeLessThan(0.6);
    expect(leafSeasonAt(at(day, 42, -72)).red).toBeGreaterThan(
      leafSeasonAt(at(day, 48, 10)).red + 0.2,
    );
  });
});

describe("snowLineM", () => {
  it("has the Alps white in January and free up to the glaciers in August", () => {
    const january = snowLineM(at("2026-01-20", 46.6));
    expect(january).toBeGreaterThan(700);
    expect(january).toBeLessThan(1400);
    expect(snowLineM(at("2026-08-15", 46.6))).toBeGreaterThan(2800);
  });

  it("never lies in a low town by the date alone", () => {
    // Why: whether it snows in a town is weather, and the page would claim it.
    for (const lat of [-54, 0, 41, 48, 60, 69]) {
      for (let month = 1; month <= 12; month++) {
        const date = `2026-${String(month).padStart(2, "0")}-15`;
        expect(snowLineM(at(date, lat))).toBeGreaterThanOrEqual(500);
      }
    }
  });

  it("is higher where it hardly rains", () => {
    // Why: the dry Andes and the Sahara's mountains are bare at heights where
    // wetter ranges of the same latitude carry snow.
    const dry = snowLineM(at("2026-01-20", 30, 5));
    const wet = snowLineM(at("2026-01-20", 30, 110));
    expect(dry).toBeGreaterThan(wet + 400);
  });

  it("stays on the summits near the equator all year", () => {
    expect(snowLineM(at("2026-01-15", -3))).toBeGreaterThan(4800);
    expect(snowLineM(at("2026-07-15", -3))).toBeGreaterThan(4800);
  });
});

describe("frostAt", () => {
  const frost = (date: string, lat: number, sunDeg: number, rising = true) =>
    frostAt({
      ...at(date, lat),
      sunElevationRad: (sunDeg * Math.PI) / 180,
      rising,
    });
  /** The most frost of a month's mornings: single days may be mild. */
  const most = (month: string, lat: number, sunDeg = 1, rising = true) =>
    Math.max(
      ...Array.from({ length: 28 }, (_, d) =>
        frost(
          `${month}-${String(d + 1).padStart(2, "0")}`,
          lat,
          sunDeg,
          rising,
        ),
      ),
    );

  it("lies on cold mornings only", () => {
    expect(most("2026-02", 50)).toBeGreaterThan(0.5);
    expect(most("2026-02", 50, 1, false)).toBe(0);
    expect(most("2026-02", 50, 35)).toBe(0);
    expect(most("2026-07", 50)).toBe(0);
    expect(most("2026-01", 5)).toBe(0);
  });

  it("skips some mornings, always the same ones", () => {
    // Why: frost every winter morning is as false as none.
    const days = Array.from({ length: 28 }, (_, d) =>
      frost(`2026-02-${String(d + 1).padStart(2, "0")}`, 50, 1),
    );
    expect(days.filter((f) => f === 0).length).toBeGreaterThan(5);
    expect(days.filter((f) => f > 0).length).toBeGreaterThan(5);
    expect(frost("2026-02-05", 50, 1)).toBe(frost("2026-02-05", 50, 1));
  });

  it("follows a weather report where there is one", () => {
    const february = {
      ...at("2026-07-05", 50),
      sunElevationRad: 0.02,
      rising: true,
    };
    expect(
      frostAt({ ...february, weather: { temperatureC: -4, cloudCover: 0.1 } }),
    ).toBeGreaterThan(0.5);
    expect(
      frostAt({ ...february, weather: { temperatureC: 6, cloudCover: 0.1 } }),
    ).toBe(0);
    expect(
      frostAt({ ...february, weather: { temperatureC: -4, cloudCover: 1 } }),
    ).toBe(0);
  });
});

describe("townSnowFrom", () => {
  it("lies after snowfall in the cold and not after rain or a thaw", () => {
    const hour = (snowMmPerH: number, temperatureC: number) => ({
      snowMmPerH,
      temperatureC,
    });
    expect(townSnowFrom([hour(1, -2), hour(1, -2)])).toBeGreaterThan(0.6);
    expect(townSnowFrom([hour(0, -2)])).toBe(0);
    expect(townSnowFrom([])).toBe(0);
    expect(townSnowFrom([{}])).toBe(0);
    // Snowfall, then a warm day.
    expect(
      townSnowFrom([
        hour(1, -1),
        ...Array.from({ length: 20 }, () => hour(0, 7)),
      ]),
    ).toBeLessThan(0.1);
  });
});

describe("seasonAt", () => {
  it("gives a foot and a top, so a shader can go between by height", () => {
    const state = seasonAt({ ...at("2026-10-05", 47, 8, 600) });
    expect(state.top.autumn).toBeGreaterThan(state.foot.autumn);
    expect(state.topM).toBeGreaterThan(state.footM);
  });
});
