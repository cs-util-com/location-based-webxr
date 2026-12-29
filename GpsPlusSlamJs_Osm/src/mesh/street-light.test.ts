import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { buildCity } from "./city.js";
import { enuFrameAt } from "./enu.js";
import {
  STREET_LIGHT_STEP_M,
  STREET_LIGHT_STRIDE,
  buildStreetLights,
  joinStreetLights,
  streetGlow,
} from "./street-light.js";

const frame = enuFrameAt({ lat: 50.94, lng: 6.95 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
const WINDOW = { south: 50.9, west: 6.9, north: 51, east: 7 };

const way = (
  id: number,
  tags: Record<string, string>,
  ...points: (readonly [number, number])[]
): OsmFeature =>
  ({
    type: "way",
    id,
    tags,
    geometry: points.map(([x, y]) => at(x, y)),
  }) as unknown as OsmFeature;
const lamp = (id: number, x: number, y: number): OsmFeature =>
  ({
    type: "node",
    id,
    tags: { highway: "street_lamp" },
    position: at(x, y),
  }) as unknown as OsmFeature;

const lightsOf = (features: OsmFeature[]) =>
  buildStreetLights(features, { frame, window: WINDOW });
const listed = (data: Float32Array) =>
  Array.from({ length: data.length / STREET_LIGHT_STRIDE }, (_, i) => {
    const [x, y, z, strength, mapped] = data.subarray(i * STREET_LIGHT_STRIDE);
    return { x: x!, y: y!, z: z!, strength: strength!, mapped: mapped! };
  });
const points = (features: OsmFeature[]) => listed(lightsOf(features));

describe("streetGlow", () => {
  // WHY THIS TEST MATTERS. Lamps are mapped in some cities and in others not
  // at all, so the kind of road decides what is lit; `lit` corrects it where
  // somebody looked.
  it("lights main roads more than side streets, and paths only where mapped", () => {
    const glow = (highway: string, lit?: string) =>
      streetGlow({ highway, ...(lit === undefined ? {} : { lit }) });
    expect(glow("primary")).toBeGreaterThan(glow("tertiary"));
    expect(glow("tertiary")).toBeGreaterThan(glow("residential"));
    expect(glow("residential")).toBeGreaterThan(glow("service"));
    expect(glow("footway")).toBe(0);
    expect(glow("footway", "yes")).toBeGreaterThan(0);
    expect(glow("track")).toBe(0);
    expect(glow("primary", "no")).toBe(0);
    expect(glow("constructor")).toBe(0);
    expect(streetGlow({})).toBe(0);
  });
});

describe("buildStreetLights", () => {
  // WHY: a street without mapped lamps gets a light at regular steps beside
  // its middle, on alternate sides, over the ground.
  it("places lights at regular steps along a street, on both sides", () => {
    const found = points([
      way(1, { highway: "residential" }, [0, 0], [STREET_LIGHT_STEP_M * 4, 0]),
    ]);
    expect(found).toHaveLength(4);
    expect(
      found.map(({ x }) => Math.round(x / STREET_LIGHT_STEP_M - 0.5)),
    ).toEqual([0, 1, 2, 3]);
    expect(new Set(found.map(({ z }) => Math.sign(z))).size).toBe(2);
    for (const { y } of found) expect(y).toBeGreaterThan(4);
  });

  // WHY THIS TEST MATTERS. Where the map has the lamps, invented ones between
  // them would put lights where nobody sees one.
  it("takes the mapped lamps and invents none near them", () => {
    const found = points([
      way(1, { highway: "residential" }, [0, 0], [STREET_LIGHT_STEP_M * 4, 0]),
      ...[0, 1, 2, 3, 4].map((i) => lamp(10 + i, i * STREET_LIGHT_STEP_M, 6)),
    ]);
    expect(found).toHaveLength(5);
    for (const { z, mapped } of found) {
      expect(z).toBeCloseTo(-6, 1);
      expect(mapped).toBe(1);
    }
  });

  // WHY: a road mapped as two carriageways, or cut into many short ways, must
  // not get a double row of lights.
  it("keeps invented lights apart over all ways, and none on an unlit one", () => {
    const length = STREET_LIGHT_STEP_M * 4;
    const twice = points([
      way(1, { highway: "primary" }, [0, 0], [length, 0]),
      way(2, { highway: "primary" }, [0, 9], [length, 9]),
    ]);
    expect(twice.length).toBeLessThanOrEqual(5);
    expect(
      points([way(1, { highway: "primary", lit: "no" }, [0, 0], [length, 0])]),
    ).toEqual([]);
  });

  // WHY: a cell's data ends at the window.
  it("leaves out what is outside the window", () => {
    expect(
      points([way(2, { highway: "residential" }, [90_000, 0], [90_200, 0])]),
    ).toEqual([]);
  });
});

describe("joinStreetLights", () => {
  const STEP = STREET_LIGHT_STEP_M;
  const street = way(
    1,
    { highway: "residential" },
    [0, 0],
    [STEP * 2, 0],
    [STEP * 6, 0],
  );
  const mapped = [0, 1, 2].map((i) => lamp(10 + i, i * STEP + 8, 5));
  const other = way(2, { highway: "primary" }, [STEP, -60], [STEP, 90]);
  const STILL = { x: 0, y: 0, up: 0 };
  const joined = (...cells: Float32Array[]) =>
    listed(joinStreetLights(cells.map((lights) => ({ lights, shift: STILL }))));

  // WHY THIS TEST MATTERS. One cell knows a road and not the lamps a
  // neighbour's data has along it. Both rows drawn put two lights half a metre
  // apart, and which of them stood would hang on the network's order.
  it("keeps mapped lamps over invented ones, in any order of the cells", () => {
    const without = lightsOf([street]);
    const withLamps = lightsOf([street, other, ...mapped]);
    const third = lightsOf([other]);
    const one = joined(without, withLamps, third);
    expect(one.filter((l) => l.mapped === 1)).toHaveLength(mapped.length);
    for (const l of one.filter((l) => l.mapped === 0)) {
      for (const q of one) {
        if (q === l) continue;
        expect(Math.hypot(q.x - l.x, q.z - l.z)).toBeGreaterThan(23.9);
      }
    }
    for (const cells of [
      [without, third, withLamps],
      [withLamps, without, third],
      [withLamps, third, without],
      [third, without, withLamps],
      [third, withLamps, without],
    ]) {
      expect(joined(...cells)).toEqual(one);
    }
  });

  // WHY: a lamp in the data of two cells is one lamp, drawn at twice its
  // brightness otherwise; and a cell alone has nothing to thin.
  it("draws a light of two cells once, and a cell alone as it is", () => {
    const cell = lightsOf([street, other, ...mapped]);
    const alone = joined(cell);
    expect(alone).toHaveLength(cell.length / STREET_LIGHT_STRIDE);
    expect(joined(cell, cell)).toEqual(alone);
    expect(joined()).toEqual([]);
  });

  // WHY: cells built in an older frame are drawn moved. The lamps are compared
  // where they are drawn, or one lamp of two frames is two.
  it("compares the lights where they are drawn", () => {
    const here = lightsOf([lamp(1, 100, 40)]);
    const shift = { x: 60, y: 25, up: 3 };
    const [light, ...more] = listed(
      joinStreetLights([
        { lights: here, shift },
        { lights: lightsOf([lamp(1, 160, 65)]), shift: STILL },
      ]),
    );
    expect(more).toEqual([]);
    expect(light!.x).toBeCloseTo(160, 3);
    expect(light!.z).toBeCloseTo(-65, 3);
    const lifted = listed(joinStreetLights([{ lights: here, shift }]));
    expect(lifted[0]!.y).toBeCloseTo(listed(here)[0]!.y + 3, 4);
  });

  // WHY THIS TEST MATTERS. Two cells are built in two frames, so one lamp stands
  // a little apart in them. Compared exactly it is drawn twice, twice as bright.
  it("draws a lamp once that two cells place 30 cm apart", () => {
    const [one, other] = [100, 100.3].map((x) => lightsOf([lamp(1, x, 40)]));
    expect(joined(one!, other!)).toHaveLength(1);
    expect(joined(other!, one!)).toEqual(joined(one!, other!));
  });

  // WHY THIS TEST MATTERS. Where two lights are too close, the weaker one must
  // go: kept by its place or its cell, a main road's light would give way to a
  // side street's, and a corner be darker than the streets that meet there.
  it.each([
    ["mapped lamps", 1, 1],
    ["invented lights", 0, 10],
  ])("keeps the brighter of two %s", (_, mapped, apartM) => {
    const weak = new Float32Array([0, 6, 0, 0.5, mapped]);
    const bright = new Float32Array([apartM, 6, 0, 0.75, mapped]);
    for (const cells of [
      [weak, bright],
      [bright, weak],
    ]) {
      expect(joined(...cells).map((l) => l.strength)).toEqual([0.75]);
    }
  });

  // WHY: a buffer of another layout would put lamps at random places.
  it("refuses a buffer that is no whole number of lights", () => {
    expect(() =>
      joinStreetLights([{ lights: new Float32Array(4), shift: STILL }]),
    ).toThrow(RangeError);
  });
});

describe("buildCity with glowing roads", () => {
  const features = [
    way(1, { highway: "primary" }, [0, 0], [100, 0]),
    way(2, { highway: "footway" }, [0, 30], [100, 30]),
  ];
  // WHY THIS TEST MATTERS. The glow is a trial: a city built without it must
  // carry no byte of it, and with it each vertex must have its own road's.
  it("gives each road vertex its road's glow, only when asked", () => {
    const plain = buildCity(
      features,
      { frame },
      { window: WINDOW, roads: true },
    );
    expect(plain.roads.every((chunk) => chunk.glow === undefined)).toBe(true);
    const { roads } = buildCity(
      features,
      { frame },
      { window: WINDOW, roads: { glow: true } },
    );
    for (const { mesh, glow } of roads) {
      expect(glow).toHaveLength(mesh.positions.length / 3);
      glow!.forEach((value, i) => {
        const onFootway = mesh.positions[i * 3 + 2]! < -20;
        expect(value > 0).toBe(!onFootway);
      });
    }
  });

  // WHY THIS TEST MATTERS. White paint that glows more than its road is a light
  // of its own: on an unlit road the stripes would shine in the dark, and on a
  // main road paint that glows less would look like gaps in it.
  it("lets a zebra glow like the darkest road it lies on", () => {
    const crossing = { highway: "footway", crossing: "zebra" };
    const paint = (...all: OsmFeature[]) => {
      const { roads } = buildCity(
        all,
        { frame },
        { window: WINDOW, roads: { glow: true, markings: true } },
      );
      // The paint lies over every road: the highest vertices are its own.
      const top = Math.max(
        ...roads.flatMap(({ mesh }) =>
          [...mesh.positions].filter((_, i) => i % 3 === 1),
        ),
      );
      const found = roads.flatMap(({ mesh, glow }) =>
        [...glow!].filter(
          (_, i) => Math.abs(mesh.positions[i * 3 + 1]! - top) < 1e-6,
        ),
      );
      expect(found.length).toBeGreaterThan(0);
      return new Set(found);
    };
    const road = (id: number, tags: Record<string, string>, y = 0) =>
      way(id, tags, [-50, y], [0, y], [50, y]);
    const across = way(9, crossing, [0, -5], [0, 0], [0, 20], [0, 25]);
    const byte = (highway: string) => Math.round(255 * streetGlow({ highway }));

    for (const highway of ["primary", "residential", "service"]) {
      const on = new Set([byte(highway)]);
      expect(paint(road(1, { highway }), across), highway).toEqual(on);
      const node = {
        ...lamp(8, 0, 0),
        tags: { highway: "crossing", crossing: "zebra" },
      } as OsmFeature;
      expect(paint(road(1, { highway }), node), highway).toEqual(on);
    }
    const unlit = road(1, { highway: "primary", lit: "no" });
    expect(paint(unlit, across)).toEqual(new Set([0]));
    // One crossing over two roads, whichever comes first.
    const lit = road(2, { highway: "primary" }, 20);
    expect(paint(unlit, lit, across)).toEqual(new Set([0]));
    expect(paint(lit, unlit, across)).toEqual(new Set([0]));
    // On no road of the map there is nothing it could take its light from.
    expect(paint(way(7, crossing, [0, 40], [0, 46]))).toEqual(new Set([0]));
  });

  // WHY THIS TEST MATTERS. The lamps of a street stand on its pavement: a dark
  // band beside a glowing road would look like a ditch.
  it("lets a pavement glow like its street", () => {
    const street = { highway: "residential", sidewalk: "both" };
    const { roads } = buildCity(
      [way(1, street, [0, 0], [100, 0])],
      { frame },
      { window: WINDOW, roads: { glow: true, pavements: true } },
    );
    const band = roads.flatMap(({ mesh, glow }) =>
      [...glow!].filter((_, i) => Math.abs(mesh.positions[i * 3 + 2]!) > 3.5),
    );
    expect(band.length).toBeGreaterThan(0);
    // The glow is a byte per vertex.
    for (const value of band)
      expect(value / 255).toBeCloseTo(streetGlow(street), 2);
  });
});
