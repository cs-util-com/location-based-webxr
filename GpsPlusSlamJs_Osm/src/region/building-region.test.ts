import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BUILDING_REGIONS,
  buildingRegionAt,
  buildingRegionSharesAt,
  type BuildingRegion,
} from "./building-region.js";

// prettier-ignore
const PLACES: readonly (readonly [string, number, number, BuildingRegion])[] = [
  ["New York", 40.71, -74.01, "north-america"],
  ["Los Angeles", 34.05, -118.24, "north-america"],
  ["Miami", 25.76, -80.19, "north-america"],
  ["Anchorage", 61.22, -149.9, "north-america"],
  ["Honolulu", 21.31, -157.86, "north-america"],
  ["St. John's", 47.56, -52.71, "north-america"],
  ["Mexico City", 19.43, -99.13, "central-america"],
  ["Monterrey", 25.67, -100.31, "central-america"],
  ["Havana", 23.11, -82.37, "central-america"],
  ["San Juan", 18.47, -66.11, "central-america"],
  ["Panama City", 8.98, -79.52, "central-america"],
  ["Bogota", 4.71, -74.07, "south-america"],
  ["Lima", -12.05, -77.04, "south-america"],
  ["Rio de Janeiro", -22.91, -43.17, "south-america"],
  ["Recife", -8.05, -34.88, "south-america"],
  ["Ushuaia", -54.8, -68.3, "south-america"],
  ["London", 51.51, -0.13, "british-isles"],
  ["Dublin", 53.35, -6.26, "british-isles"],
  ["Inverness", 57.48, -4.22, "british-isles"],
  ["Stockholm", 59.33, 18.07, "nordic"],
  ["Copenhagen", 55.68, 12.57, "nordic"],
  ["Helsinki", 60.17, 24.94, "nordic"],
  ["Reykjavik", 64.15, -21.94, "nordic"],
  ["Nuuk", 64.18, -51.72, "nordic"],
  ["Paris", 48.86, 2.35, "western-europe"],
  ["Amsterdam", 52.37, 4.9, "western-europe"],
  ["Nice", 43.7, 7.26, "western-europe"],
  ["Cologne", 50.94, 6.96, "central-europe"],
  ["Zurich", 47.37, 8.54, "central-europe"],
  ["Prague", 50.08, 14.44, "central-europe"],
  ["Warsaw", 52.23, 21.01, "central-europe"],
  ["Budapest", 47.5, 19.04, "central-europe"],
  ["Rome", 41.9, 12.5, "mediterranean"],
  ["Lisbon", 38.72, -9.14, "mediterranean"],
  ["Palermo", 38.12, 13.36, "mediterranean"],
  ["Athens", 37.98, 23.73, "mediterranean"],
  ["Istanbul", 41.01, 28.98, "mediterranean"],
  ["Las Palmas", 28.12, -15.43, "mediterranean"],
  ["Moscow", 55.75, 37.62, "eastern-europe"],
  ["Riga", 56.95, 24.11, "eastern-europe"],
  ["Bucharest", 44.43, 26.1, "eastern-europe"],
  ["Vladivostok", 43.12, 131.89, "eastern-europe"],
  ["Anadyr", 64.73, 177.5, "eastern-europe"],
  ["Cairo", 30.04, 31.24, "north-africa"],
  ["Marrakesh", 31.63, -7.99, "north-africa"],
  ["Khartoum", 15.5, 32.56, "north-africa"],
  ["Nairobi", -1.29, 36.82, "sub-saharan-africa"],
  ["Lagos", 6.52, 3.38, "sub-saharan-africa"],
  ["Antananarivo", -18.88, 47.51, "sub-saharan-africa"],
  ["Cape Town", -33.92, 18.42, "southern-africa"],
  ["Windhoek", -22.56, 17.08, "southern-africa"],
  ["Dubai", 25.2, 55.27, "middle-east"],
  ["Tehran", 35.69, 51.39, "middle-east"],
  ["Jerusalem", 31.77, 35.21, "middle-east"],
  ["Tashkent", 41.3, 69.24, "central-asia"],
  ["Almaty", 43.24, 76.89, "central-asia"],
  ["Ulaanbaatar", 47.92, 106.92, "central-asia"],
  ["Delhi", 28.61, 77.21, "south-asia"],
  ["Colombo", 6.93, 79.86, "south-asia"],
  ["Dhaka", 23.81, 90.41, "south-asia"],
  ["Beijing", 39.9, 116.41, "china"],
  ["Hong Kong", 22.3, 114.17, "china"],
  ["Taipei", 25.03, 121.57, "china"],
  ["Urumqi", 43.83, 87.62, "china"],
  ["Seoul", 37.57, 126.98, "korea"],
  ["Busan", 35.18, 129.08, "korea"],
  ["Tokyo", 35.68, 139.77, "japan"],
  ["Sapporo", 43.06, 141.35, "japan"],
  ["Naha", 26.21, 127.68, "japan"],
  ["Bangkok", 13.75, 100.5, "southeast-asia"],
  ["Hanoi", 21.03, 105.85, "southeast-asia"],
  ["Manila", 14.6, 120.98, "southeast-asia"],
  ["Singapore", 1.35, 103.82, "southeast-asia"],
  ["Sydney", -33.87, 151.21, "australasia"],
  ["Darwin", -12.46, 130.84, "australasia"],
  ["Auckland", -36.85, 174.76, "australasia"],
  ["Suva", -18.14, 178.44, "pacific-islands"],
  ["Apia", -13.83, -171.77, "pacific-islands"],
  ["Port Moresby", -9.44, 147.18, "pacific-islands"],
];

describe("building region of well-known places", () => {
  // Why this test matters: the outlines are drawn by hand, and a swapped
  // corner or a torn ring at the date line moves whole countries.
  it.each(PLACES)("%s", (_name, lat, lng, region) => {
    const shares = buildingRegionSharesAt({ lat, lng });
    const most = shares.reduce((a, b) => (b.share > a.share ? b : a));
    expect(most.kind).toBe(region);
  });
});

describe("the shares of a place", () => {
  // Why this test matters: outlines that overlap or leave a gap would make the
  // region jump, and a jump is a line through a town.
  it("change smoothly everywhere and add up to 1", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -60, max: 75, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          const here = buildingRegionSharesAt({ lat, lng });
          // A region with two outlines near each other counts once.
          expect(new Set(here.map(({ kind }) => kind)).size).toBe(here.length);
          const near = buildingRegionSharesAt({ lat: lat + 0.0009, lng });
          expect(here.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 9);
          for (const region of BUILDING_REGIONS) {
            const of = (shares: typeof here) =>
              shares
                .filter(({ kind }) => kind === region)
                .reduce((sum, { share }) => sum + share, 0);
            expect(Math.abs(of(here) - of(near))).toBeLessThan(0.02);
          }
        },
      ),
    );
  });

  // Why this test matters: on a border both ways of building occur among each
  // other, and a second visit has to find the same houses.
  it("mix on a border, the same at every visit", () => {
    const houses = Array.from({ length: 200 }, (_, i) => ({
      lat: 47.6,
      lng: 7.4 + i * 0.001,
    }));
    const found = houses.map((house) => buildingRegionAt(house));
    expect(new Set(found)).toEqual(
      new Set(["western-europe", "central-europe"]),
    );
    expect(houses.map((house) => buildingRegionAt({ ...house }))).toEqual(
      found,
    );
  });

  // Why this test matters: a broken position must not get some region.
  it("refuse a place that is none", () => {
    expect(() => buildingRegionAt({ lat: 0, lng: NaN })).toThrow(RangeError);
  });
});
