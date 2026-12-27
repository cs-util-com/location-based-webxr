import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  AtmosphereHaze,
  hazeExtinctionPerMetre,
  hazeMeanExtinction,
  hazeTransmittance,
  type HazeSource,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import {
  EARTH_ATMOSPHERE,
  mieExtinctionForVisibility,
  type Rgb,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";

import { globeAirFrame, hazeShareAt, takeGlobeHaze } from "./world-haze.js";

/** A sky as the haze reads it: its visibility and its aerosols agree. */
function sky(radiance: number, visibilityKm = 60, heightKm = 5): HazeSource {
  const sharedUniforms = {
    atmMieExtinction: { value: mieExtinctionForVisibility(visibilityKm) },
    atmTransmittanceLut: { value: new THREE.Texture() },
    atmMultiScatteringLut: { value: new THREE.Texture() },
    atmSkyViewLut: { value: new THREE.Texture() },
    atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
    atmSunCosZenith: { value: 1 },
    atmObserverRadius: { value: EARTH_ATMOSPHERE.groundRadiusKm + heightKm },
    atmRadianceToScene: { value: radiance },
  };
  return { sharedUniforms, visibilityKm };
}

/** The demo's haze with its pale veil and rim on, as the map look has them. */
function demoAir() {
  const haze = new AtmosphereHaze({ visibilityKm: 45 });
  haze.sync(sky(0.002, 45));
  haze.setVeil([0.8, 0.85, 0.9], 0.5);
  haze.setRim({ x: 0, z: 0 }, 100, 200);
  return haze;
}

const values = (haze: AtmosphereHaze) =>
  Object.fromEntries(
    Object.entries(haze.uniforms).map(([name, { value }]) => [
      name,
      value instanceof THREE.Vector3 || value instanceof THREE.Vector4
        ? value.toArray()
        : value,
    ]),
  );

/** The haze's share (0 to 1) of ground `wayM` away, as its shader has it. */
function hazeShare({ uniforms: u }: AtmosphereHaze, wayM: number): Rgb {
  const ground = 0;
  const [r, g, b] = hazeMeanExtinction(
    u.atmHazeGround.value.w / 1000,
    ground,
    u.atmMieExtinction.value,
  );
  const perM = (u.atmHazeAlongScale?.value as number) / 1000;
  const keep = hazeTransmittance(wayM, [r * perM, g * perM, b * perM]);
  return [1 - keep[0], 1 - keep[1], 1 - keep[2]];
}

describe("globeAirFrame", () => {
  // Why this test matters: this is the only way the city's visibility gets
  // to the globe. Left out, the globe keeps the air it was made with and
  // stands clear behind a hazy city. The hour's weather changes it while the
  // page is open, so it is read at every frame.
  it("carries the city's visibility of this very frame", () => {
    const city = { hazeVisibilityKm: 9 };
    const relief = { shareClouds: () => 1 };
    expect(globeAirFrame(city, relief, 0).visibilityKm).toBe(9);
    city.hazeVisibilityKm = 20;
    expect(globeAirFrame(city, relief, 0).visibilityKm).toBe(20);
  });

  // Why this test matters: asked with the clouds off, the relief gives the
  // cloud shell no share, and the globe's clouds would be missing.
  it("asks the relief for the cloud shell's share, with the clouds on", () => {
    const asked: [boolean, number][] = [];
    const frame = globeAirFrame(
      { hazeVisibilityKm: 9 },
      {
        shareClouds(clouds, flat) {
          asked.push([clouds, flat]);
          return 0.25;
        },
      },
      0,
    );
    expect(frame.shareClouds(0.75)).toBe(0.25);
    expect(asked).toEqual([[true, 0.75]]);
  });
});

describe("hazeShareAt", () => {
  // Why this test matters: the whole of the air's haze, seen from above, laid
  // a blue veil over all the land at 15 to 40 km. The street keeps its air.
  it("is whole near the street and from space, a fifth between, without a step", () => {
    for (const m of [-400, 0, 2, 800]) expect(hazeShareAt(m)).toBe(1);
    for (const m of [3e6, 1e7]) expect(hazeShareAt(m)).toBeCloseTo(1, 9);
    for (const m of [6000, 20_000, 80_000]) {
      expect(hazeShareAt(m)).toBeCloseTo(0.2, 9);
    }
    for (let m = 500; m < 1e7; m *= 1.005) {
      const step = hazeShareAt(m * 1.005) - hazeShareAt(m);
      expect(Math.abs(step)).toBeLessThan(0.01);
    }
  });

  it("goes to the globe's air with the frame's height", () => {
    const relief = { shareClouds: () => 1 };
    const frame = globeAirFrame({ hazeVisibilityKm: 9 }, relief, 3000);
    expect(frame.hazeShare).toBe(hazeShareAt(3000));
  });
});

describe("takeGlobeHaze", () => {
  // Why this matters: the veil's colour is premultiplied by its strength, and
  // the shader adds it as it is. With the strength alone at zero, the city under
  // the globe's haze has a pale film that the globe beside it has not.
  it("takes the veil's colour out, not only its strength, and puts it back", () => {
    const air = demoAir();
    const before = values(air);
    expect(air.uniforms.atmHazeVeil.value.length()).toBeGreaterThan(0);
    const putBack = takeGlobeHaze(air, sky(0.004), 1, 1, 0);
    expect(air.uniforms.atmHazeVeil.value.toArray()).toEqual([0, 0, 0]);
    expect(air.uniforms.atmHazeVeilOn.value).toBe(0);
    expect(air.uniforms.atmHazeRimOn.value).toBe(0);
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
      takeGlobeHaze(air, globeSky, 1, globe / city, 0);
      const shown = air.uniforms.atmRadianceToScene.value * city;
      expect(shown).toBeCloseTo(
        globeSky.sharedUniforms.atmRadianceToScene.value * globe,
        12,
      );
    }
  });

  // Why this matters: the globe's air thins out with height through its
  // strength; a city that ignored it would stay veiled from far out.
  it("takes the globe's sky, and its strength whole at every distance", () => {
    const air = demoAir();
    const full = demoAir();
    const globeSky = sky(0.004);
    takeGlobeHaze(full, globeSky, 1, 1, 0);
    takeGlobeHaze(air, globeSky, 0.25, 1, 0);
    const u = air.uniforms;
    expect(u.atmHazeSkyView.value).toBe(
      globeSky.sharedUniforms.atmSkyViewLut.value,
    );
    expect(u.atmObserverRadius.value).toBe(6365);
    expect(u.atmHazeExtinction.value.y).toBeCloseTo(
      full.uniforms.atmHazeExtinction.value.y / 4,
      12,
    );
    // The mean along the view has its own scale, and takes it too.
    const along = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    takeGlobeHaze(along, globeSky, 0.25, 1, 0);
    expect(along.uniforms.atmHazeAlongScale?.value).toBe(0.25);
  });

  // Why this test matters: the city is drawn under the globe's haze in the
  // world view, and the globe's haze takes the mean air along the line of
  // sight; the city's must too, or the land turns a different colour at the
  // square's edge from about 10 km up. Its own frame keeps the air at its
  // height.
  it("takes the mean air along the view for the frame and puts it back", () => {
    const haze = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    haze.sync(sky(0.002, 45));
    haze.setAlongView(false);
    const before = values(haze);
    // A strength other than the haze's own scale, or its way back is unseen.
    const putBack = takeGlobeHaze(haze, sky(0.004), 0.25, 1, 0);
    expect(haze.uniforms.atmHazeAlongView?.value).toBe(1);
    putBack();
    expect(values(haze)).toEqual(before);
    // A haze without the option is left without it.
    const plain = demoAir();
    takeGlobeHaze(plain, sky(0.004), 1, 1, 0)();
    expect("atmHazeAlongView" in plain.uniforms).toBe(false);
  });

  // Why this test matters: the light along the view is read from two tables
  // of the sky. With the city's own tables under the globe's sun, the land
  // takes another colour at the square's edge; left behind after the frame,
  // the city's own haze would read another sky's.
  it("reads the light along the view from the globe sky's tables, and puts its own back", () => {
    const haze = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    haze.sync(sky(0.002, 45));
    const before = values(haze);
    const globeSky = sky(0.004);
    const tables = () => [
      haze.uniforms.atmHazeTransmittanceLut?.value as unknown,
      haze.uniforms.atmHazeMultiScatteringLut?.value as unknown,
    ];
    const own = tables();
    const putBack = takeGlobeHaze(haze, globeSky, 1, 1, 0);
    const { atmTransmittanceLut, atmMultiScatteringLut } =
      globeSky.sharedUniforms;
    expect(tables()[0]).toBe(atmTransmittanceLut.value);
    expect(tables()[1]).toBe(atmMultiScatteringLut.value);
    expect(tables()[0]).not.toBe(own[0]);
    putBack();
    expect(tables()[0]).toBe(own[0]);
    expect(tables()[1]).toBe(own[1]);
    expect(values(haze)).toEqual(before);
  });

  // Why this test matters: the globe's haze starts the mean along the view
  // at the camera's true height (its ground), not at the sky's rounded
  // observer. The city under it must start at the same height, or the
  // square's land takes a different haze from the globe's beside it.
  it("gives the city the camera's true height as its ground for the frame", () => {
    const haze = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    haze.sync(sky(0.002, 45));
    const before = values(haze);
    const putBack = takeGlobeHaze(haze, sky(0.004), 1, 1, 12345);
    expect(haze.uniforms.atmHazeGround.value.toArray()).toEqual([
      0, 1, 0, 12345,
    ]);
    putBack();
    expect(values(haze)).toEqual(before);
    // Below the ground sphere there is no ground to cut at.
    takeGlobeHaze(haze, sky(0.004), 1, 1, -20);
    expect(haze.uniforms.atmHazeGround.value.w).toBe(0);
  });

  // Why this test matters: haze only grows with distance, so the first metre
  // behind the city's edge may never have less of it than the last metre
  // before, in any air, or the edge shows as a border. Both sides get one sky
  // here: the test guards what the city takes from it (its scale along the
  // view, the ground's height, its aerosols and the extinction at the camera),
  // not that the globe's sky has the city's visibility
  // (`world-globe.test.ts`).
  it("never has less haze behind the city's edge than before it", () => {
    for (const visibilityKm of [9, 20, 45, 60]) {
      for (const heightM of [300, 900, 3000, 9000]) {
        // The edge's distance over the ground: under the camera, and beyond.
        for (const overGroundM of [1, 5600, 8000, 14_000]) {
          const edgeM = Math.hypot(heightM, overGroundM);
          const globeSky = sky(0.004, visibilityKm, heightM / 1000);
          const globe = new AtmosphereHaze({
            visibilityKm: 60,
            alongView: true,
          });
          globe.sync(globeSky);
          globe.setGround({
            up: { x: 0, y: 1, z: 0 },
            heightM,
            radiusM: EARTH_ATMOSPHERE.groundRadiusKm * 1000,
          });
          // The demo's own air, whatever it is: the frame is the globe's.
          for (const ownKm of [9, 45, 60]) {
            const haze = new AtmosphereHaze({
              visibilityKm: ownKm,
              alongView: true,
            });
            haze.sync(sky(0.002, ownKm, 0.2));
            takeGlobeHaze(haze, globeSky, 1, 1, heightM);
            const city = hazeShare(haze, edgeM);
            const behind = hazeShare(globe, edgeM + 1);
            const at = `${visibilityKm} km air, own ${ownKm}, ${heightM} m up, edge ${overGroundM} m`;
            const extinction = haze.uniforms.atmHazeExtinction.value.toArray();
            hazeExtinctionPerMetre(visibilityKm, heightM / 1000).forEach(
              (perM, c) => expect(extinction[c], at).toBeCloseTo(perM, 12),
            );
            city.forEach((share, c) => {
              expect(behind[c], at).toBeGreaterThanOrEqual(share - 1e-9);
              expect(behind[c]! - share, at).toBeLessThan(0.002);
            });
            // The city's own share grows with the distance.
            const nearer = hazeShare(haze, edgeM * 0.7);
            city.forEach((share, c) =>
              expect(share, at).toBeGreaterThan(nearer[c]!),
            );
          }
        }
      }
    }
  });
});
