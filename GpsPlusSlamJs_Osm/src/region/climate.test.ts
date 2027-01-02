import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  climateAt,
  climateSharesAt,
  drynessAt,
  treeLineM,
  type Climate,
} from "./climate.js";

/**
 * Well-known places with the climate their Koeppen-Geiger code stands for.
 * Places that publications give two codes, such as Mumbai or Warsaw, are left
 * out: both answers would be right there.
 */
// prettier-ignore
const PLACES: readonly (readonly [string, number, number, Climate])[] = [
  ["Singapore", 1.35, 103.82, "tropical-wet"],
  ["Manaus", -3.1, -60.02, "tropical-wet"],
  ["Kuala Lumpur", 3.14, 101.69, "tropical-wet"],
  ["Jakarta", -6.2, 106.85, "tropical-wet"],
  ["Douala", 4.05, 9.7, "tropical-wet"],
  ["Cairns", -16.92, 145.77, "tropical-wet"],
  ["Bangkok", 13.75, 100.5, "tropical-dry"],
  ["Kano", 12.0, 8.52, "tropical-dry"],
  ["Ho Chi Minh City", 10.78, 106.7, "tropical-dry"],
  ["Lagos", 6.52, 3.38, "tropical-dry"],
  ["Darwin", -12.46, 130.84, "tropical-dry"],
  ["Brasilia", -15.79, -47.88, "tropical-dry"],
  ["Kinshasa", -4.33, 15.31, "tropical-dry"],
  ["Las Vegas", 36.17, -115.14, "desert"],
  ["Phoenix", 33.45, -112.07, "desert"],
  ["Cairo", 30.04, 31.24, "desert"],
  ["Dubai", 25.2, 55.27, "desert"],
  ["Riyadh", 24.71, 46.68, "desert"],
  ["Lima", -12.05, -77.04, "desert"],
  ["Karachi", 24.86, 67.01, "desert"],
  ["Khartoum", 15.5, 32.56, "desert"],
  ["Alice Springs", -23.7, 133.88, "desert"],
  ["Antofagasta", -23.65, -70.4, "desert"],
  ["Turpan", 42.95, 89.19, "desert"],
  ["Denver", 39.74, -104.99, "steppe"],
  ["Dakar", 14.72, -17.47, "steppe"],
  ["Ulaanbaatar", 47.92, 106.92, "steppe"],
  ["Windhoek", -22.56, 17.08, "steppe"],
  ["Kabul", 34.53, 69.17, "steppe"],
  ["Rome", 41.9, 12.5, "mediterranean"],
  ["Athens", 37.98, 23.73, "mediterranean"],
  ["Lisbon", 38.72, -9.14, "mediterranean"],
  ["San Francisco", 37.77, -122.42, "mediterranean"],
  ["Santiago", -33.45, -70.67, "mediterranean"],
  ["Cape Town", -33.92, 18.42, "mediterranean"],
  ["Perth", -31.95, 115.86, "mediterranean"],
  ["Beirut", 33.89, 35.5, "mediterranean"],
  ["London", 51.51, -0.13, "temperate"],
  ["Paris", 48.86, 2.35, "temperate"],
  ["Cologne", 50.94, 6.96, "temperate"],
  ["Tokyo", 35.68, 139.77, "temperate"],
  ["Shanghai", 31.23, 121.47, "temperate"],
  ["Hong Kong", 22.3, 114.17, "temperate"],
  ["Buenos Aires", -34.6, -58.38, "temperate"],
  ["Sydney", -33.87, 151.21, "temperate"],
  ["Auckland", -36.85, 174.76, "temperate"],
  ["Atlanta", 33.75, -84.39, "temperate"],
  ["Durban", -29.86, 31.02, "temperate"],
  ["Addis Ababa", 9.03, 38.74, "temperate"],
  ["Moscow", 55.75, 37.62, "continental"],
  ["Toronto", 43.65, -79.38, "continental"],
  ["Chicago", 41.88, -87.63, "continental"],
  ["Kyiv", 50.45, 30.52, "continental"],
  ["Helsinki", 60.17, 24.94, "continental"],
  ["Sapporo", 43.06, 141.35, "continental"],
  ["Harbin", 45.8, 126.53, "continental"],
  ["Novosibirsk", 55.03, 82.92, "continental"],
  ["Rovaniemi", 66.5, 25.73, "boreal"],
  ["Yakutsk", 62.03, 129.73, "boreal"],
  ["Fairbanks", 64.84, -147.72, "boreal"],
  ["Yellowknife", 62.45, -114.37, "boreal"],
  ["Nuuk", 64.18, -51.72, "polar"],
  ["Longyearbyen", 78.22, 15.65, "polar"],
  ["McMurdo", -77.85, 166.67, "polar"],
];

function leading(lat: number, lng: number): string {
  return climateSharesAt({ lat, lng }).reduce((a, b) =>
    b.share > a.share ? b : a,
  ).kind;
}

describe("climate of well-known places", () => {
  // Why this test matters: a grid with a row or column shifted, a wrong sign
  // or a mistaken class still gives plausible answers everywhere. Only places
  // whose climate is known from elsewhere tell.
  it.each(PLACES)("%s", (_name, lat, lng, climate) => {
    expect(leading(lat, lng)).toBe(climate);
  });
});

describe("the shares of a place", () => {
  // Why this test matters: a colour that follows the dryness shows a line on
  // the ground wherever the shares jump, also across a cell's middle, where
  // the four cells around a place change, and across the date line.
  it("change smoothly: 100 m never change the dryness by more than 1 %", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -85, max: 85, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          const here = drynessAt({ lat, lng });
          const north = drynessAt({ lat: lat + 0.0009, lng });
          const east = drynessAt({ lat, lng: lng + 0.0009 });
          expect(Math.abs(north - here)).toBeLessThan(0.01);
          expect(Math.abs(east - here)).toBeLessThan(0.01);
        },
      ),
    );
  });

  // Why this test matters: a longitude may come in from either side of the
  // date line, and a pole has no row beyond it.
  it("add up to 1 everywhere, and a turn round the Earth changes nothing", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.integer({ min: -180, max: 180 }),
        (lat, lng) => {
          const shares = climateSharesAt({ lat, lng });
          const sum = shares.reduce((all, { share }) => all + share, 0);
          expect(sum).toBeCloseTo(1, 9);
          expect(climateSharesAt({ lat, lng: lng + 360 })).toEqual(shares);
        },
      ),
    );
  });

  // Why this test matters: a broken position must not draw some climate.
  it("refuse a place that is none", () => {
    expect(() => climateAt({ lat: NaN, lng: 0 })).toThrow(RangeError);
    expect(() => climateAt({ lat: 0, lng: Infinity })).toThrow(RangeError);
  });
});

describe("near a border of two climates", () => {
  // Open land east of the Rocky Mountains: steppe to the west, continental to
  // the east, and a small cell of temperate between them.
  const row = Array.from({ length: 400 }, (_, i) => ({
    lat: 41.3,
    lng: -102.5 + i * 0.005,
  }));

  // Why this test matters: a hard border would put lawns on one side of a
  // street and gravel on the other; mixed places must lie among each other.
  it("both occur side by side, and the same at every visit", () => {
    const climates = row.map((place) => climateAt(place));
    const changes = climates.filter((c, i) => i > 0 && c !== climates[i - 1]);
    expect(changes.length).toBeGreaterThan(10);
    expect(row.map((place) => climateAt({ ...place }))).toEqual(climates);
  });

  // Why this test matters: each climate has to come up as often as its share,
  // or the mix would itself end in a line.
  it("each comes up as often as its share", () => {
    const places = row.flatMap(({ lat, lng }) =>
      [0, 1, 2, 3, 4].map((i) => ({ lat: lat + i * 0.0001, lng })),
    );
    const expected = places.reduce(
      (sum, place) =>
        sum +
        (climateSharesAt(place).find(({ kind }) => kind === "steppe")?.share ??
          0),
      0,
    );
    const found = places.filter((p) => climateAt(p) === "steppe").length;
    expect(Math.abs(found - expected) / places.length).toBeLessThan(0.04);
  });
});

describe("height", () => {
  // Why this test matters: a cell of 50 km holds a valley with vines and a
  // glacier above it, and only the height tells them apart.
  it("turns the ground above the tree line polar", () => {
    const valley = { lat: 46.0, lng: 7.75 };
    expect(climateAt({ ...valley, elevationM: 3800 })).toBe("polar");
    expect(climateSharesAt({ ...valley, elevationM: 500 })).toEqual(
      climateSharesAt(valley),
    );
  });

  // Why this test matters: the line is a rule of thumb; these are its known
  // heights in the Himalaya, the Alps and Lapland, give or take 400 m.
  it("has its tree line where it is known to lie", () => {
    expect(Math.abs(treeLineM(28) - 4000)).toBeLessThan(400);
    expect(Math.abs(treeLineM(46.5) - 2200)).toBeLessThan(400);
    expect(Math.abs(treeLineM(67) - 600)).toBeLessThan(400);
    expect(treeLineM(-80)).toBe(0);
  });
});

describe("dryness", () => {
  // Why this test matters: lawns and bare ground are chosen by this number.
  it("is 0 in wet places, 1 in a desert and between them elsewhere", () => {
    expect(drynessAt({ lat: 51.51, lng: -0.13 })).toBe(0);
    expect(drynessAt({ lat: 1.35, lng: 103.82 })).toBe(0);
    expect(drynessAt({ lat: 25.2, lng: 55.27 })).toBe(1);
    const denver = drynessAt({ lat: 39.74, lng: -104.99 });
    expect(denver).toBeGreaterThan(0.3);
    expect(denver).toBeLessThan(0.9);
  });
});
