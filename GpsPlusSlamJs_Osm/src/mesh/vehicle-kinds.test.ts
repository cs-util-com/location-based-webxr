import { describe, expect, it } from "vitest";

import { vehicleColours } from "./vehicle-colours.js";
import {
  cyclistsPerKm,
  drivesLeft,
  VEHICLE_KINDS,
  vehicleAreaAt,
  vehicleFor,
  vehicleNumber,
} from "./vehicle-kinds.js";

const at = (lat: number, lng: number) => ({ lat, lng });

describe("drivesLeft", () => {
  // Why this test matters: it turns the traffic of a whole country round. Both
  // sides of a border are in it, for the areas are only boxes.
  it("knows the side of traffic on both sides of borders", () => {
    const left = [
      at(51.5, -0.1),
      at(53.3, -6.3),
      at(35.68, 139.7),
      at(26.2, 127.7),
      at(28.6, 77.2),
      at(13.75, 100.5),
      at(1.35, 103.8),
      at(-6.2, 106.8),
      at(-37.8, 145),
      at(-36.8, 174.8),
      at(-33.9, 18.4),
      at(-1.3, 36.8),
      at(22.3, 114.17),
      at(35.1, 33.4),
    ];
    const right = [
      at(50.95, 1.86),
      at(48.85, 2.35),
      at(37.57, 127),
      at(25.03, 121.5),
      at(31.2, 121.5),
      at(21.03, 105.8),
      at(11.56, 104.9),
      at(14.6, 121),
      at(40.7, -74),
      at(19.4, -99.1),
      at(-23.5, -46.6),
      at(30, 31.2),
      at(-4.3, 15.3),
      at(36.2, 37.1),
    ];
    expect(left.filter((p) => !drivesLeft(p))).toEqual([]);
    expect(right.filter(drivesLeft)).toEqual([]);
  });
});

describe("cyclistsPerKm", () => {
  // Why this test matters: a town where everybody cycles looks wrong with two
  // cyclists in it, and one where few do looks wrong with a stream of them.
  it("has most where most people cycle", () => {
    const most = [at(52.37, 4.9), at(55.68, 12.57)].map(cyclistsPerKm);
    const some = [at(48.2, 16.37), at(35.68, 139.7)].map(cyclistsPerKm);
    const few = [at(40.7, -74), at(-37.8, 145)].map(cyclistsPerKm);
    expect(Math.min(...most)).toBeGreaterThan(1.5 * Math.max(...some));
    expect(Math.min(...some)).toBeGreaterThan(Math.max(...few));
    expect(Math.min(...few)).toBeGreaterThan(0);
  });
});

describe("vehicleAreaAt", () => {
  // Why this test matters: a pickup in every street of Japan, or a rickshaw in
  // Europe, is seen at once.
  it("finds the area of a place", () => {
    const areas = [
      [at(48.2, 16.4), "europe"],
      [at(38, 23.7), "europe"],
      [at(40.7, -74), "northAmerica"],
      [at(19.4, -99.1), "latinAmerica"],
      [at(35.68, 139.7), "japan"],
      [at(19.07, 72.9), "southAsia"],
      [at(13.75, 100.5), "southEastAsia"],
      [at(31.2, 121.5), "eastAsia"],
      [at(25.2, 55.3), "middleEast"],
      [at(6.5, 3.4), "africa"],
      [at(-37.8, 145), "oceania"],
    ] as const;
    for (const [place, area] of areas) expect(vehicleAreaAt(place)).toBe(area);
  });

  // Why this test matters: a share that is left over would be a car of the
  // wrong kind, and the numbers cross to the shader.
  it("has a vehicle for every share", () => {
    expect(vehicleFor("southAsia", 0)).toBe("hatch");
    expect(vehicleFor("southAsia", 0.5)).toBe("rickshaw");
    for (const share of [0, 0.3, 0.7, 0.9999999, 1]) {
      expect(VEHICLE_KINDS).toContain(vehicleFor("japan", share));
    }
    expect(VEHICLE_KINDS[vehicleNumber("bus")]).toBe("bus");
  });
});

describe("vehicleColours", () => {
  // Why this test matters: the same car has the same paint at every visit, and
  // a colour outside 0 to 1 glows.
  it("paints by the seed, buses by the town", () => {
    const seeds = Array.from({ length: 200 }, (_, i) => i / 200);
    const paints = seeds.map((s) => vehicleColours("hatch", s, "europe", 0.5));
    expect(paints).toEqual(
      seeds.map((s) => vehicleColours("hatch", s, "europe", 0.5)),
    );
    expect(new Set(paints.map(String)).size).toBeGreaterThan(50);
    for (const kind of VEHICLE_KINDS) {
      for (const seed of [0, 0.37, 0.9999999]) {
        const all = vehicleColours(kind, seed, "southAsia", 0.99).flat();
        expect(all.every((v) => v >= 0 && v <= 1)).toBe(true);
      }
    }
    const hue = (livery: number) => {
      const [[r, g]] = vehicleColours("bus", 0.2, "europe", livery);
      return (r / g).toFixed(3);
    };
    expect(hue(0.1)).not.toBe(hue(0.3));
  });
});
