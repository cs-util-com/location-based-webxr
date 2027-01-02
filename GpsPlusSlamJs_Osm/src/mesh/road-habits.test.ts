import { describe, expect, it } from "vitest";

import {
  LANE_BLUE,
  LANE_GREEN,
  LANE_RED,
  roadHabitsAt,
} from "./road-habits.js";

/** A city by its latitude and longitude. */
type Place = readonly [name: string, lat: number, lng: number];

const LEFT: readonly Place[] = [
  ["London", 51.507, -0.128],
  ["Dublin", 53.35, -6.26],
  ["Dover", 51.13, 1.31],
  ["Belfast", 54.6, -5.93],
  ["Valletta", 35.9, 14.51],
  ["Nicosia", 35.17, 33.36],
  ["Tokyo", 35.69, 139.7],
  ["Sapporo", 43.06, 141.35],
  ["Fukuoka", 33.59, 130.4],
  ["Naha", 26.21, 127.68],
  ["Delhi", 28.61, 77.21],
  ["Mumbai", 19.08, 72.88],
  ["Kolkata", 22.57, 88.36],
  ["Karachi", 24.86, 67.01],
  ["Lahore", 31.55, 74.34],
  ["Dhaka", 23.81, 90.41],
  ["Kathmandu", 27.72, 85.32],
  ["Colombo", 6.93, 79.86],
  ["Bangkok", 13.76, 100.5],
  ["Kuala Lumpur", 3.14, 101.69],
  ["Singapore", 1.35, 103.82],
  ["Jakarta", -6.2, 106.85],
  ["Denpasar", -8.65, 115.22],
  ["Hong Kong", 22.3, 114.17],
  ["Sydney", -33.87, 151.21],
  ["Perth", -31.95, 115.86],
  ["Auckland", -36.85, 174.76],
  ["Nairobi", -1.29, 36.82],
  ["Kampala", 0.35, 32.58],
  ["Dar es Salaam", -6.79, 39.21],
  ["Lusaka", -15.39, 28.32],
  ["Harare", -17.83, 31.05],
  ["Maputo", -25.97, 32.57],
  ["Johannesburg", -26.2, 28.05],
  ["Cape Town", -33.92, 18.42],
  ["Windhoek", -22.56, 17.08],
  ["Kingston", 17.97, -76.79],
  ["Port of Spain", 10.65, -61.51],
  ["Georgetown", 6.8, -58.16],
];

const RIGHT: readonly Place[] = [
  ["Berlin", 52.52, 13.4],
  ["Paris", 48.86, 2.35],
  ["Calais", 50.95, 1.85],
  ["Ostend", 51.22, 2.92],
  ["Amsterdam", 52.37, 4.9],
  ["Rome", 41.9, 12.5],
  ["Palermo", 38.12, 13.36],
  ["Lisbon", 38.72, -9.14],
  ["Oslo", 59.91, 10.75],
  ["Bergen", 60.39, 5.32],
  ["Stockholm", 59.33, 18.07],
  ["Reykjavik", 64.15, -21.94],
  ["Moscow", 55.76, 37.62],
  ["Istanbul", 41.01, 28.98],
  ["Beirut", 33.89, 35.5],
  ["Cairo", 30.04, 31.24],
  ["Dubai", 25.2, 55.27],
  ["Tehran", 35.69, 51.39],
  ["Kabul", 34.53, 69.17],
  ["Yangon", 16.84, 96.17],
  ["Vientiane", 17.97, 102.63],
  ["Phnom Penh", 11.56, 104.92],
  ["Ho Chi Minh City", 10.78, 106.7],
  ["Hanoi", 21.03, 105.85],
  ["Shenzhen", 22.55, 114.06],
  ["Beijing", 39.9, 116.4],
  ["Seoul", 37.57, 126.98],
  ["Busan", 35.18, 129.08],
  ["Vladivostok", 43.12, 131.89],
  ["Taipei", 25.03, 121.57],
  ["Manila", 14.6, 120.98],
  ["Lagos", 6.45, 3.39],
  ["Kinshasa", -4.32, 15.31],
  ["Luanda", -8.84, 13.23],
  ["Kigali", -1.94, 30.06],
  ["Addis Ababa", 9.03, 38.74],
  ["Antananarivo", -18.88, 47.51],
  ["New York", 40.71, -74.01],
  ["Los Angeles", 34.05, -118.24],
  ["Anchorage", 61.22, -149.9],
  ["Mexico City", 19.43, -99.13],
  ["Havana", 23.11, -82.37],
  ["Santo Domingo", 18.49, -69.93],
  ["Caracas", 10.49, -66.88],
  ["Sao Paulo", -23.55, -46.63],
  ["Buenos Aires", -34.6, -58.38],
  ["Honolulu", 21.31, -157.86],
];

const at = ([, lat, lng]: Place) => roadHabitsAt({ lat, lng });
const names = (places: readonly Place[]) => places.map(([name]) => name);

describe("roadHabitsAt", () => {
  // Why this test matters: on the wrong side every stop line and every arrow
  // of a country is wrong. The pairs across a strait or a river (Dover and
  // Calais, Hong Kong and Shenzhen, Lahore and Kabul) hold the outlines tight.
  it("knows the side to keep to all over the Earth", () => {
    expect(names(LEFT.filter((place) => !at(place).keepsLeft))).toEqual([]);
    expect(names(RIGHT.filter((place) => at(place).keepsLeft))).toEqual([]);
  });

  // Why this test matters: the yellow line between the ways is the first thing
  // that tells an American street from a European one.
  it("knows where the line between the ways is yellow", () => {
    const yellow = [
      "Oslo",
      "Bergen",
      "New York",
      "Los Angeles",
      "Mexico City",
      "Sao Paulo",
      "Beijing",
      "Shenzhen",
      "Seoul",
      "Taipei",
      "Bangkok",
      "Ho Chi Minh City",
    ];
    const white = [
      "London",
      "Berlin",
      "Paris",
      "Stockholm",
      "Lagos",
      "Sydney",
      "Auckland",
      "Hong Kong",
      "Kingston",
      "Cairo",
      "Moscow",
    ];
    const all = [...LEFT, ...RIGHT];
    const colourOf = (name: string) =>
      at(all.find(([one]) => one === name)!).yellowCentre;
    expect(yellow.filter((name) => !colourOf(name))).toEqual([]);
    expect(white.filter(colourOf)).toEqual([]);
  });

  // Why this test matters: a coloured lane is seen from far off, and a green
  // one in the Netherlands or a red one in New York is plainly invented.
  it("gives cycle and bus lanes the colour of the place, or none", () => {
    const lanes = (lat: number, lng: number) => {
      const { cycleLane, busLane } = roadHabitsAt({ lat, lng });
      return [cycleLane, busLane];
    };
    expect(lanes(40.71, -74.01)).toEqual([LANE_GREEN, LANE_RED]);
    expect(lanes(52.37, 4.9)).toEqual([LANE_RED, undefined]);
    expect(lanes(51.507, -0.128)).toEqual([undefined, LANE_RED]);
    expect(lanes(35.69, 139.7)).toEqual([LANE_BLUE, undefined]);
    expect(lanes(-36.85, 174.76)).toEqual([LANE_GREEN, LANE_GREEN]);
    expect(lanes(52.52, 13.4)).toEqual([undefined, undefined]);
  });

  // Why this test matters: Latin letters on a lane in Seoul or Tokyo would be
  // an invention; the sign is left out there.
  it("writes BUS only where the letters are Latin", () => {
    expect(roadHabitsAt({ lat: 52.52, lng: 13.4 }).writesBus).toBe(true);
    expect(roadHabitsAt({ lat: 35.69, lng: 139.7 }).writesBus).toBe(false);
    expect(roadHabitsAt({ lat: 37.57, lng: 126.98 }).writesBus).toBe(false);
  });

  // Why this test matters: answers are kept by place, so one must not depend on
  // what was asked before it.
  it("answers the same however much was asked in between", () => {
    const first = roadHabitsAt({ lat: 51.507, lng: -0.128 });
    for (let i = 0; i < 1200; i += 1) {
      roadHabitsAt({ lat: 10 + i * 0.02, lng: 20 });
    }
    expect(roadHabitsAt({ lat: 51.507, lng: -0.128 })).toEqual(first);
    expect(roadHabitsAt({ lat: 51.5071, lng: -0.1279 })).toEqual(first);
  });
});
