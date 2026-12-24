/**
 * The globe's haze on the demo's materials, for one drawn frame of the globe
 * around the city (`?world`): uniforms only, so nothing compiles,
 * and put back after it.
 *
 * @see world-haze.ts.md
 */
import {
  hazeExtinctionPerMetre,
  type AtmosphereHaze,
  type HazeSource,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import type * as THREE from "three";
import { EARTH_ATMOSPHERE } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";

import { smoothstep } from "./easing.js";

/** The haze's share by the camera's height over the sea. */
const HAZE_SHARE = Object.freeze({
  /** Whole up to here: the street's air. */
  wholeToM: 800,
  /** And this much from here on: a veil only towards the horizon. */
  leastFromM: 6000,
  least: 0.2,
  /** The whole Earth has its air again: the blue rim is its look. */
  riseFromM: 80_000,
  riseToM: 3_000_000,
});

/**
 * How much of the air's haze lies over the ground. The whole of it seen from
 * above veils all the land in blue, so it thins on the way up; the far rays
 * still pass enough of it to meet the sky. From space it comes back.
 */
export function hazeShareAt(altitudeM: number): number {
  const { wholeToM, leastFromM, least, riseFromM, riseToM } = HAZE_SHARE;
  const share = (from: number, to: number) => {
    const way = Math.log(Math.max(altitudeM, 1) / from) / Math.log(to / from);
    return smoothstep(Math.min(1, Math.max(0, way)));
  };
  const thinned = share(wholeToM, leastFromM) - share(riseFromM, riseToM);
  return 1 - (1 - least) * thinned;
}

/**
 * What the globe's air takes from the city's at every frame: its visibility
 * (the look's, or the hour's with live weather), so that both stand in one
 * air, the cloud shell's share from the globe's relief, and the haze's share
 * for the camera's height over the sea.
 */
export function globeAirFrame(
  city: { readonly hazeVisibilityKm: number },
  relief: { shareClouds(clouds: boolean, flat: number): number },
  altitudeM: number,
) {
  return {
    shareClouds: (flat: number) => relief.shareClouds(true, flat),
    visibilityKm: city.hazeVisibilityKm,
    hazeShare: hazeShareAt(altitudeM),
  };
}

/**
 * Gives the demo's materials the globe's haze, whole: the globe's sky at the
 * camera's height, in that sky's visibility, and its `strength`, in place of
 * the demo's own air, sky colour, pale veil and rim. All of the air comes
 * from the one sky the globe's haze reads, so the two cannot differ.
 * `exposureRatio` is the globe's exposure over the city's, so the same haze
 * is equally bright in both. `cameraHeightM` is the
 * camera's true height over the ground sphere: the city's ground for the
 * frame, as the globe's haze has it (no ground at 0 or below). Returns the
 * way back.
 */
export function takeGlobeHaze(
  haze: AtmosphereHaze,
  globeSky: HazeSource,
  strength: number,
  exposureRatio: number,
  cameraHeightM: number,
): () => void {
  const sky = globeSky.sharedUniforms;
  const u = haze.uniforms;
  const own = {
    extinction: u.atmHazeExtinction.value.clone(),
    veil: u.atmHazeVeil.value.clone(),
    veilOn: u.atmHazeVeilOn.value,
    rimOn: u.atmHazeRimOn.value,
    balance: u.atmHazeSkyBalance.value.clone(),
    skyView: u.atmHazeSkyView.value,
    sunLut: u.atmHazeTransmittanceLut?.value as THREE.Texture | undefined,
    multipleLut: u.atmHazeMultiScatteringLut?.value as
      THREE.Texture | undefined,
    mie: u.atmMieExtinction.value,
    sun: u.atmSunDirection.value.clone(),
    radius: u.atmObserverRadius.value,
    radiance: u.atmRadianceToScene.value,
    alongView: u.atmHazeAlongView?.value as number | undefined,
    alongScale: u.atmHazeAlongScale?.value as number | undefined,
    ground: u.atmHazeGround.value.clone(),
  };
  const altitudeKm =
    sky.atmObserverRadius.value - EARTH_ATMOSPHERE.groundRadiusKm;
  u.atmHazeExtinction.value
    .set(
      ...hazeExtinctionPerMetre(globeSky.visibilityKm, Math.max(0, altitudeKm)),
    )
    .multiplyScalar(strength);
  // The veil's colour is premultiplied by its strength: clear both.
  u.atmHazeVeilOn.value = 0;
  u.atmHazeVeil.value.set(0, 0, 0);
  u.atmHazeRimOn.value = 0;
  u.atmHazeSkyBalance.value.set(1, 1, 1);
  u.atmHazeSkyView.value = sky.atmSkyViewLut.value;
  u.atmMieExtinction.value = sky.atmMieExtinction.value;
  u.atmSunDirection.value.copy(sky.atmSunDirection.value);
  u.atmObserverRadius.value = sky.atmObserverRadius.value;
  u.atmRadianceToScene.value = sky.atmRadianceToScene.value * exposureRatio;
  // The globe's haze takes the mean air along the line of sight (its
  // `alongView`); a haze built with the option follows it for the frame.
  if (u.atmHazeAlongView !== undefined) u.atmHazeAlongView.value = 1;
  if (u.atmHazeAlongScale !== undefined) u.atmHazeAlongScale.value = strength;
  // The light along it comes from the globe sky's own tables.
  if (u.atmHazeTransmittanceLut !== undefined) {
    u.atmHazeTransmittanceLut.value = sky.atmTransmittanceLut.value;
  }
  if (u.atmHazeMultiScatteringLut !== undefined) {
    u.atmHazeMultiScatteringLut.value = sky.atmMultiScatteringLut.value;
  }
  // The mean starts at the camera's true height, as the globe's does (its
  // ground), not at the sky's rounded observer; the city's up is its y.
  u.atmHazeGround.value.set(0, 1, 0, Math.max(0, cameraHeightM));
  return () => {
    u.atmHazeExtinction.value.copy(own.extinction);
    u.atmHazeVeil.value.copy(own.veil);
    u.atmHazeVeilOn.value = own.veilOn;
    u.atmHazeRimOn.value = own.rimOn;
    u.atmHazeSkyBalance.value.copy(own.balance);
    u.atmHazeSkyView.value = own.skyView;
    u.atmMieExtinction.value = own.mie;
    u.atmSunDirection.value.copy(own.sun);
    u.atmObserverRadius.value = own.radius;
    u.atmRadianceToScene.value = own.radiance;
    u.atmHazeGround.value.copy(own.ground);
    if (u.atmHazeAlongView !== undefined && own.alongView !== undefined) {
      u.atmHazeAlongView.value = own.alongView;
    }
    if (u.atmHazeAlongScale !== undefined && own.alongScale !== undefined) {
      u.atmHazeAlongScale.value = own.alongScale;
    }
    if (u.atmHazeTransmittanceLut !== undefined) {
      u.atmHazeTransmittanceLut.value = own.sunLut;
    }
    if (u.atmHazeMultiScatteringLut !== undefined) {
      u.atmHazeMultiScatteringLut.value = own.multipleLut;
    }
  };
}
