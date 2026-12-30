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

/** Noon's light. */
const light = () => ({
  level: new THREE.Vector3(0.4, 0.4, 0.4),
  sun: new THREE.Vector3(0.35, 0.35, 0.35),
  sunUp: 0.9,
  sunEast: 0,
});

describe("surroundingsAtBoot", () => {
  // WHY THIS TEST MATTERS. It is a trial: a page without the key must build
  // none of it, or every visitor pays for a look nobody has chosen.
  it("is nothing without a key, and reads the strength", () => {
    for (const search of ["", "?cityhaze=0", "?cityhaze=off", "?fartown=1"]) {
      expect(surroundingsAtBoot(search), search).toBeUndefined();
    }
    expect(surroundingsAtBoot("?cityhaze=1")).toEqual({ haze: 1 });
    expect(surroundingsAtBoot("?cityhaze=99")).toEqual({ haze: 4 });
    for (const haze of ["a", "b", "c", "d", "m1", "m4"]) {
      expect(surroundingsAtBoot(`?cityhaze=${haze}`)).toEqual({ haze });
    }
    for (const search of [
      "?cityhaze=e",
      "?cityhaze=m5",
      "?cityhaze=toString",
    ]) {
      expect(surroundingsAtBoot(search), search).toBeUndefined();
    }
  });
});

describe("surroundingsShareAt", () => {
  // WHY: from high up the satellite picture shows the real land; a haze
  // over it would cover what is true.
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
    const made = createCitySurroundings({ haze: 2 });
    const air = made.near.uniforms.atmLayerAir.value;
    made.follow({ heightM: 100, light });
    expect(air.x).toBe(0);
    made.setCity(city([CELL]), FRAME);
    made.follow({ heightM: 100, light });
    expect(air.x).toBeCloseTo(2 * CITY_HAZE.densityPerM);
    made.follow({ heightM: 50_000, light });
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
    made.follow({ heightM: 100, light });
    expect(air.x).toBe(0);
    made.dispose();
  });

  // WHY: after a failed refresh, or with every layer off, no city stands there.
  // The old edge would leave a haze around an empty ground, and the same city
  // must get it back.
  it("draws nothing after the city was cleared, until it is back", () => {
    const made = createCitySurroundings({ haze: 1 });
    const air = made.near.uniforms.atmLayerAir.value;
    const parts = city([CELL]);
    const follow = () => {
      made.follow({ heightM: 100, light });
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
      const made = createCitySurroundings({ haze: 1 });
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
    const made = createCitySurroundings({ haze: 1 });
    const air = made.near.uniforms.atmLayerAir.value;
    const follow = () => {
      made.follow({ heightM: 100, light });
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
    const made = createCitySurroundings({ haze: 1 });
    expect(() => made.setCity(city(["squares"]), FRAME)).not.toThrow();
    made.follow({ heightM: 100, light });
    expect(made.near.uniforms.atmLayerAir.value.x).toBe(0);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. The haze lies on land only: over the
  // open sea it would draw a coast that is not there. The haze's own shader
  // reads the land from the macro.
  it("gives the ground and the globe's tiles their land", () => {
    const made = createCitySurroundings({ haze: 1 });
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
    made.dispose();
  });

  // WHY THIS TEST MATTERS. The haze's colour is the light on the ground. The
  // globe's scene has an exposure of its own, and at a low sun the city's
  // ground is lit up beside it: without both, one haze has two brightnesses
  // and a line where the scenes meet. A number keeps the haze without a look.
  it("lights a look alike in both scenes, and gives a number none", () => {
    const made = createCitySurroundings({ haze: "a" });
    const lightOf = (layer: typeof made.near) =>
      layer.look?.uniforms["hazeLight"]?.value as THREE.Vector3;
    made.setCity(city([CELL]), FRAME);
    made.follow({ heightM: 100, light });
    const plain = lightOf(made.near).clone();
    expect(plain.x).toBeCloseTo(0.4);
    const side = {
      nearFromWorld: new THREE.Matrix4(),
      lift: new THREE.Vector3(2, 3, 4),
      exposureRatio: 0.5,
      height: () => 0,
      landDrawn: 1,
    };
    // Twice in one frame must not light it up twice.
    made.matchGlobe(side);
    made.matchGlobe(side);
    expect(lightOf(made.near).z).toBeCloseTo(4 * plain.z);
    expect(lightOf(made.globe).z).toBeCloseTo(2 * plain.z);
    made.dispose();
    const numbered = createCitySurroundings({ haze: 1 });
    expect(numbered.near.look).toBeUndefined();
    expect(numbered.globe.look).toBeUndefined();
    numbered.dispose();
  });

  // WHY THIS TEST MATTERS. Until the far relief is drawn the globe there is a
  // smooth ball far below the hills. Haze over it stood as a flat grey wall
  // with a straight edge, so it comes with the relief, in the same frame.
  it("comes in with the far relief on the globe, and not before", () => {
    for (const haze of [1, "a"] as const) {
      const made = createCitySurroundings({ haze });
      made.setCity(city([CELL]), FRAME);
      const frame = (landDrawn: number) => {
        made.follow({ heightM: 100, light });
        made.matchGlobe({
          nearFromWorld: new THREE.Matrix4(),
          lift: new THREE.Vector3(1, 1, 1),
          exposureRatio: 1,
          height: () => 0,
          landDrawn,
        });
        const { near, globe } = made;
        const [x, other] = [near, globe].map(
          ({ uniforms }) => uniforms.atmLayerAir.value.x,
        );
        expect(other).toBe(x);
        return x!;
      };
      expect(frame(0)).toBe(0);
      const half = frame(0.5);
      const whole = frame(1);
      expect(half).toBeCloseTo(whole / 2);
      expect(whole).toBeGreaterThan(0);
      // And in the next frame before the globe's side has spoken again.
      frame(0);
      made.follow({ heightM: 100, light });
      expect(made.near.uniforms.atmLayerAir.value.x).toBe(0);
      made.dispose();
    }
  });

  // WHY: the two scenes of a frame share one drift and one noise, or a bank
  // breaks at the line between them; and the hour must reach the shader.
  it("gives a mix its noise, and its banks the hour, in both scenes", () => {
    const made = createCitySurroundings({ haze: "m2" });
    const uniform = (layer: typeof made.near, name: string) =>
      layer.look?.uniforms[name]?.value as unknown;
    made.setCity(city([CELL]), FRAME);
    const cover = (sunUp: number, sunEast: number) => {
      made.follow({
        heightM: 100,
        light: () => ({ ...light(), sunUp, sunEast }),
      });
      return (uniform(made.near, "hazeMix") as THREE.Vector4).z;
    };
    expect(cover(0.2, 0.9)).toBeGreaterThan(cover(0.95, 0));
    for (const name of ["hazeMix", "hazeNoise", "hazeTime", "hazeLand"]) {
      expect(uniform(made.near, name), name).toBeDefined();
      expect(uniform(made.globe, name), name).toBe(uniform(made.near, name));
    }
    made.dispose();
  });

  // WHY: a visitor who asked for less motion must not get drifting fog.
  it("drifts with the frame's time, and stands for less motion", () => {
    for (const still of [false, true]) {
      const made = createCitySurroundings({ haze: "c" }, { still });
      made.drift(5000);
      expect(made.near.look?.uniforms["hazeTime"]?.value).toBe(still ? 0 : 5);
      made.dispose();
    }
  });
});
