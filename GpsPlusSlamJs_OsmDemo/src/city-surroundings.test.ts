import { enuFrameAt } from "osm-h3";
import { cellToBoundary, cellToLatLng, latLngToCell } from "h3-js";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createCitySurroundings,
  fogPerfSection,
  surroundingsAtBoot,
  type CitySurroundings,
} from "./city-surroundings.js";
import type { PlacedCity } from "./held-city.js";

const CELL = latLngToCell(50.94, 6.95, 7);
const [lat, lng] = cellToLatLng(CELL);
const FRAME = enuFrameAt({ lat, lng });

const city = (cells: readonly string[]) =>
  ({
    parts: cells.map((cell) => ({
      part: { cell, buildings: [] },
      shift: { x: 0, y: 0, up: 0 },
      held: true,
    })),
  }) as unknown as PlacedCity;

/** Noon's light. */
const light = () => ({
  level: new THREE.Vector3(0.4, 0.4, 0.4),
  sun: new THREE.Vector3(0.35, 0.35, 0.35),
  sunUp: 0.9,
  sunEast: 0,
});

/** Draws frames until the land is read and the fog is whole; its density. */
function drawn(made: CitySurroundings, atMs = 0): number {
  for (let i = 1; i <= 200; i++) {
    made.follow({ heightM: 100, light });
    made.matchLand({
      nearFromWorld: new THREE.Matrix4(),
      lift: new THREE.Vector3(1, 1, 1),
      exposureRatio: 1,
      height: () => 0,
      landDrawn: 1,
      atMs: atMs + i * 16,
    });
  }
  return (made.near.uniforms["fogAir"]!.value as THREE.Vector3).x;
}
/** The edge map's middle (x, y) and half width (z). */
const square = (made: CitySurroundings) =>
  made.near.uniforms["fogEdge"]!.value as THREE.Vector3;

describe("surroundingsAtBoot", () => {
  // WHY THIS TEST MATTERS. The fog is part of the page now: a link without the
  // key has it, and one with a value of an earlier trial must not lose it.
  it("is m4 without a key, and reads m2 and off", () => {
    for (const search of ["", "?cityhaze=m4", "?cityhaze=1", "?cityhaze=a"]) {
      expect(surroundingsAtBoot(search), search).toBe("m4");
    }
    expect(surroundingsAtBoot("?lat=1&cityhaze=m2")).toBe("m2");
    expect(surroundingsAtBoot("?cityhaze=off&lat=1")).toBeUndefined();
  });
});

describe("createCitySurroundings", () => {
  // WHY THIS TEST MATTERS. The fog's limit is the loaded cells: with none it
  // must be off, or a page that is still loading stands in fog.
  it("draws nothing until a cell is there, then around it", () => {
    const made = createCitySurroundings("m4");
    expect(drawn(made)).toBe(0);
    made.setCity(city([CELL]), FRAME);
    expect(drawn(made)).toBeGreaterThan(0);
    // The cell is about 2.4 km wide and the map goes on around it.
    expect(square(made).z).toBeGreaterThan(2500);
    expect(square(made).z).toBeLessThan(3500);
    made.setCity(city([]), FRAME);
    expect(drawn(made)).toBe(0);
    made.dispose();
  });

  // WHY: after a failed refresh, or with every layer off, no city stands there.
  // The old edge would leave a fog around an empty ground, and the same city
  // must get it back.
  it("draws nothing after the city was cleared, until it is back", () => {
    const made = createCitySurroundings("m4");
    const parts = city([CELL]);
    const follow = () => drawn(made);
    made.setCity(parts, FRAME);
    expect(follow()).toBeGreaterThan(0);
    made.clear();
    expect(follow()).toBe(0);
    made.setCity(parts, FRAME);
    expect(follow()).toBeGreaterThan(0);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. Beside longitude 180 a cell's corners have
  // longitudes of both signs. Taken as they are, the cell is as wide as the
  // Earth, and its map asks for more memory than any machine has.
  it("draws a cell on the antimeridian as wide as any other", () => {
    const at = { lat: -16.8, lng: 180 };
    const cell = latLngToCell(at.lat, at.lng, 7);
    const signs = cellToBoundary(cell).map(([, lng]) => Math.sign(lng));
    expect(new Set(signs).size).toBe(2);
    for (const lng of [180, -180, 179.99, -179.99]) {
      const made = createCitySurroundings("m4");
      made.setCity(city([cell]), enuFrameAt({ lat: at.lat, lng }));
      const { x, y, z } = square(made);
      expect(z, String(lng)).toBeLessThan(3500);
      expect(Math.hypot(x, y), String(lng)).toBeLessThan(5000);
      made.dispose();
    }
  });

  // WHY: a city counted as drawn is not looked at again. After a failure the
  // edge of the city before would stay for as long as this one stands.
  it("tries a city again after its edge could not be made", () => {
    const made = createCitySurroundings("m4");
    const follow = () => drawn(made);
    const parts = city([CELL]);
    const broken = {
      ...FRAME,
      toEnu: () => {
        throw new RangeError("no place");
      },
    };
    expect(() => made.setCity(parts, broken)).toThrow(RangeError);
    expect(follow()).toBe(0);
    made.setCity(parts, FRAME);
    expect(follow()).toBeGreaterThan(0);
    // And a city that fails after one that stood does not wear its edge.
    expect(() => made.setCity(city([CELL]), broken)).toThrow(RangeError);
    expect(follow()).toBe(0);
    made.dispose();
  });

  // WHY: the border squares between cells are drawn as a part of their own,
  // under a name that is no map cell. Their outline is unknown.
  it("skips a part that is no map cell", () => {
    const made = createCitySurroundings("m4");
    expect(() => made.setCity(city(["squares"]), FRAME)).not.toThrow();
    expect(drawn(made)).toBe(0);
    made.dispose();
  });

  // WHY: the frame's zero moves to another city. The heights read before are
  // those of another country and would put its hills under this fog.
  it("waits for new land at another place, not for a new cell", () => {
    const made = createCitySurroundings("m4");
    made.setCity(city([CELL]), FRAME);
    drawn(made);
    const one = () => {
      made.follow({ heightM: 100, light });
      made.matchLand({
        nearFromWorld: new THREE.Matrix4(),
        lift: new THREE.Vector3(1, 1, 1),
        exposureRatio: 1,
        height: () => 0,
        landDrawn: 1,
        atMs: 10_000,
      });
      return made.share();
    };
    made.setCity(city([CELL, CELL]), FRAME);
    expect(one()).toBe(1);
    made.setCity(city([CELL]), enuFrameAt({ lat: lat + 0.01, lng }));
    expect(one()).toBe(0);
    made.dispose();
  });
});

describe("fogPerfSection", () => {
  // WHY THIS TEST MATTERS. A link without the key now has the fog. A log of it
  // that said nothing of it would be read as the page without.
  it("names the look and how much of it is drawn, also for off", () => {
    const made = createCitySurroundings("m4");
    made.setCity(city([CELL]), FRAME);
    expect(fogPerfSection(made)).toEqual({
      lines: ["fog m4 · share 0 · never whole"],
      json: { look: "m4", share: 0, wholeAtMs: null },
    });
    drawn(made, 5000);
    const { json } = fogPerfSection(made);
    expect(json).toMatchObject({ look: "m4", share: 1 });
    const { wholeAtMs } = json as { wholeAtMs: number };
    // The land is read, then it comes in over 1.5 s.
    expect(wholeAtMs).toBeGreaterThan(6500);
    expect(wholeAtMs).toBeLessThan(7500);
    drawn(made, 20_000);
    expect(fogPerfSection(made).json).toMatchObject({ wholeAtMs });
    expect(fogPerfSection(undefined).json).toEqual({ look: "off" });
    made.dispose();
  });
});
