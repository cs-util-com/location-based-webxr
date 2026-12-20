import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  AtmosphereHaze,
  type HazeSource,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";

import { takeGlobeHaze } from "./world-haze.js";

type Sky = HazeSource["sharedUniforms"];

function sky(radiance: number): Sky {
  return {
    atmMieExtinction: { value: 0.03 },
    atmTransmittanceLut: { value: new THREE.Texture() },
    atmMultiScatteringLut: { value: new THREE.Texture() },
    atmSkyViewLut: { value: new THREE.Texture() },
    atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
    atmSunCosZenith: { value: 1 },
    atmObserverRadius: { value: 6365 },
    atmRadianceToScene: { value: radiance },
  };
}

/** The demo's haze with its pale veil and rim on, as the map look has them. */
function demoAir() {
  const haze = new AtmosphereHaze({ visibilityKm: 45 });
  haze.sync({ sharedUniforms: sky(0.002), visibilityKm: 45 });
  haze.setVeil([0.8, 0.85, 0.9], 0.5);
  haze.setRim({ x: 0, z: 0 }, 100, 200);
  return { haze, hazeVisibilityKm: 45 };
}

const values = ({ haze }: ReturnType<typeof demoAir>) =>
  Object.fromEntries(
    Object.entries(haze.uniforms).map(([name, { value }]) => [
      name,
      value instanceof THREE.Vector3 || value instanceof THREE.Vector4
        ? value.toArray()
        : value,
    ]),
  );

describe("takeGlobeHaze", () => {
  // Why this matters: the veil's colour is premultiplied by its strength, and
  // the shader adds it as it is. With the strength alone at zero, the city under the globe's
  // haze got a pale film that the globe beside it has not.
  it("takes the veil's colour out, not only its strength, and puts it back", () => {
    const air = demoAir();
    const before = values(air);
    expect(air.haze.uniforms.atmHazeVeil.value.length()).toBeGreaterThan(0);
    const putBack = takeGlobeHaze(air, sky(0.004), 1, 1);
    expect(air.haze.uniforms.atmHazeVeil.value.toArray()).toEqual([0, 0, 0]);
    expect(air.haze.uniforms.atmHazeVeilOn.value).toBe(0);
    expect(air.haze.uniforms.atmHazeRimOn.value).toBe(0);
    putBack();
    expect(values(air)).toEqual(before);
  });

  // Why this matters: the globe and the city are drawn with an exposure each.
  // The same air then shows as a step at the city's edge unless the city's
  // share of it is turned into the city's exposure.
  it("is as bright on the city's side of the edge as on the globe's, with unequal exposures", () => {
    for (const [globe, city] of [
      [1.6, 0.7],
      [0.4, 1.1],
      [1, 1],
    ] as const) {
      const air = demoAir();
      const globeSky = sky(0.004);
      takeGlobeHaze(air, globeSky, 1, globe / city);
      const shown = air.haze.uniforms.atmRadianceToScene.value * city;
      expect(shown).toBeCloseTo(globeSky.atmRadianceToScene.value * globe, 12);
    }
  });

  // Why this matters: the globe's air thins out with height through its
  // strength; a city that ignored it would stay veiled from far out.
  it("takes the globe's sky, and its strength whole at every distance", () => {
    const air = demoAir();
    const full = demoAir();
    const globeSky = sky(0.004);
    takeGlobeHaze(full, globeSky, 1, 1);
    takeGlobeHaze(air, globeSky, 0.25, 1);
    const u = air.haze.uniforms;
    expect(u.atmHazeSkyView.value).toBe(globeSky.atmSkyViewLut.value);
    expect(u.atmObserverRadius.value).toBe(6365);
    expect(u.atmHazeExtinction.value.y).toBeCloseTo(
      full.haze.uniforms.atmHazeExtinction.value.y / 4,
      12,
    );
  });
});
