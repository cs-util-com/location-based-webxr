import { enuFrameAt } from "osm-h3";
import { cellToBoundary, cellToLatLng, latLngToCell } from "h3-js";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  CITY_HAZE,
  createCitySurroundings,
  surroundingsAtBoot,
  surroundingsShareAt,
} from "./city-surroundings.js";
import type { PlacedCity } from "./held-city.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;

function compiled(material: THREE.Material): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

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

describe("surroundingsAtBoot", () => {
  // WHY THIS TEST MATTERS. Both are trials: a page without the keys must build
  // none of it, or every visitor pays for a look nobody has chosen.
  it("is nothing without a key, and reads each strength alone", () => {
    for (const search of ["", "?cityhaze=0", "?cityhaze=off&fartown=0"]) {
      expect(surroundingsAtBoot(search), search).toBeUndefined();
    }
    expect(surroundingsAtBoot("?cityhaze=1")).toEqual({ haze: 1, town: 0 });
    expect(surroundingsAtBoot("?fartown=0.5")).toEqual({ haze: 0, town: 0.5 });
    expect(surroundingsAtBoot("?cityhaze=99&fartown=9")).toEqual({
      haze: 4,
      town: 1,
    });
  });
});

describe("surroundingsShareAt", () => {
  // WHY: from high up the satellite picture shows the real land; a haze or a
  // made-up town over it would cover what is true.
  it("is whole near the ground and nothing from high up", () => {
    expect(surroundingsShareAt(2)).toBe(1);
    expect(surroundingsShareAt(2500)).toBe(1);
    expect(surroundingsShareAt(20_000)).toBe(0);
    expect(surroundingsShareAt(6000)).toBeGreaterThan(0);
    expect(surroundingsShareAt(6000)).toBeLessThan(1);
  });
});

describe("createCitySurroundings", () => {
  // WHY THIS TEST MATTERS. The haze's limit is the loaded cells: with none it
  // must be off, or a page that is still loading stands in fog.
  it("draws nothing until a cell is there, then a haze by its strength", () => {
    const made = createCitySurroundings({ haze: 2, town: 0 });
    const air = made.near.uniforms.atmLayerAir.value;
    made.follow({ heightM: 100, neutral: 0x8fa870 });
    expect(air.x).toBe(0);
    made.setCity(city([CELL]), FRAME);
    made.follow({ heightM: 100, neutral: 0x8fa870 });
    expect(air.x).toBeCloseTo(2 * CITY_HAZE.densityPerM);
    made.follow({ heightM: 50_000, neutral: 0x8fa870 });
    expect(air.x).toBe(0);
    // The cell is about 2.4 km wide and the map goes on around it.
    const square = made.near.uniforms.atmLayerSquare.value;
    expect(square.z).toBeGreaterThan(2500);
    expect(square.z).toBeLessThan(3500);
    // Both scenes of a frame show the same edge.
    expect(made.globe.uniforms.atmLayerMap.value).toBe(
      made.near.uniforms.atmLayerMap.value,
    );
    expect(made.globe.uniforms.atmLayerSquare.value).toEqual(square);
    made.setCity(city([]), FRAME);
    made.follow({ heightM: 100, neutral: 0x8fa870 });
    expect(air.x).toBe(0);
    made.dispose();
  });

  // WHY: after a failed refresh, or with every layer off, no city stands there.
  // The old edge would leave a haze and a town around an empty ground, and the
  // same city must get both back.
  it("draws nothing after the city was cleared, until it is back", () => {
    const made = createCitySurroundings({ haze: 1, town: 0 });
    const air = made.near.uniforms.atmLayerAir.value;
    const parts = city([CELL]);
    const follow = () => {
      made.follow({ heightM: 100, neutral: 0 });
      return air.x;
    };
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
      const made = createCitySurroundings({ haze: 1, town: 0 });
      made.setCity(city([cell]), enuFrameAt({ lat: at.lat, lng }));
      const { x, y, z } = made.near.uniforms.atmLayerSquare.value;
      expect(z, String(lng)).toBeLessThan(3500);
      expect(Math.hypot(x, y), String(lng)).toBeLessThan(5000);
      made.dispose();
    }
  });

  // WHY: a city counted as drawn is not looked at again. After a failure the
  // edge of the city before would stay for as long as this one stands.
  it("tries a city again after its edge could not be made", () => {
    const made = createCitySurroundings({ haze: 1, town: 0 });
    const air = made.near.uniforms.atmLayerAir.value;
    const follow = () => {
      made.follow({ heightM: 100, neutral: 0 });
      return air.x;
    };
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
    const made = createCitySurroundings({ haze: 1, town: 0 });
    expect(() => made.setCity(city(["squares"]), FRAME)).not.toThrow();
    made.follow({ heightM: 100, neutral: 0 });
    expect(made.near.uniforms.atmLayerAir.value.x).toBe(0);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. The town and the haze lie on land only: over the
  // open sea both would draw a coast that is not there. The haze's own shader
  // reads the land from the macro.
  it("gives the ground and the globe's tiles their land and their town", () => {
    const made = createCitySurroundings({ haze: 1, town: 1 });
    const lit = new THREE.MeshStandardMaterial();
    made.paintGround(lit);
    const ground = compiled(lit).fragmentShader;
    expect(ground).toContain("#define ATM_HAZE_LAND surroundLand");
    expect(ground).toContain("groundBaseWater");

    const tile = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial(),
    );
    made.onTile({ scene: tile });
    const once = tile.material.customProgramCacheKey();
    made.onTile({ scene: tile });
    expect(tile.material.customProgramCacheKey()).toBe(once);
    const shader = compiled(tile.material);
    expect(shader.fragmentShader).toContain("surroundLand = globeLand");
    expect(shader.fragmentShader).not.toContain("groundBaseWater");
    // The globe shows a colour in its own light: divided by the gain.
    made.follow({ heightM: 100, neutral: 0xffffff });
    made.matchGlobe(
      { gain: new THREE.Vector3(2, 2, 4), lift: new THREE.Vector3(1, 1, 1) },
      new THREE.Matrix4(),
    );
    const near = compiled(lit).uniforms["surroundTown"]!.value as THREE.Vector3;
    const far = shader.uniforms["surroundTown"]!.value as THREE.Vector3;
    expect(far.x).toBeCloseTo(near.x / 2);
    expect(far.z).toBeCloseTo(near.z / 4);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. At a low sun the city's ground takes a part of the
  // globe's stronger light on its own side. A town painted there without it
  // would end in a dark line where the globe's tiles go on with it.
  it("shows one town on both sides when the city's ground is lit up", () => {
    const made = createCitySurroundings({ haze: 0, town: 1 });
    const lit = new THREE.MeshStandardMaterial();
    const tile = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial(),
    );
    made.paintGround(lit);
    made.onTile({ scene: tile });
    const near = compiled(lit).uniforms["surroundTown"]!.value as THREE.Vector3;
    const far = compiled(tile.material).uniforms["surroundTown"]!
      .value as THREE.Vector3;
    const own = 0.02;
    for (const lift of [1, 1.5, 4]) {
      const gain = 20;
      const globeLight = own * gain * lift;
      made.follow({ heightM: 2500, neutral: 0x8fa870 });
      const plain = near.x;
      const sides = {
        gain: new THREE.Vector3().setScalar(gain),
        lift: new THREE.Vector3().setScalar(lift),
      };
      made.matchGlobe(sides, new THREE.Matrix4());
      // Twice in one frame must not light it up twice.
      made.matchGlobe(sides, new THREE.Matrix4());
      expect(near.x).toBeCloseTo(plain * lift, 9);
      expect(far.x * globeLight).toBeCloseTo(near.x * own, 9);
    }
    // Without the globe the ground is the city's own again.
    const lifted = near.x;
    made.follow({ heightM: 2500, neutral: 0x8fa870 });
    expect(near.x).toBeCloseTo(lifted / 4, 9);
    made.dispose();
  });
});
