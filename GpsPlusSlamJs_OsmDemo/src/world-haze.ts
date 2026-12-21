/**
 * The globe's haze on the demo's materials, for one drawn frame of the globe
 * around the city (`?world`, a trial): uniforms only, so nothing compiles,
 * and put back after it.
 *
 * @see world-haze.ts.md
 */
import {
  hazeExtinctionPerMetre,
  type HazeSource,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import { EARTH_ATMOSPHERE } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";

import type { AtmosphereRig } from "./atmosphere-rig.js";

/** The tables and the sun of the globe's ground sky. */
type GroundSkyUniforms = HazeSource["sharedUniforms"];

/**
 * Gives the demo's materials the globe's haze, whole: the globe's sky at the
 * camera's height and its `strength`, in place of the demo's own sky colour,
 * pale veil and rim. `exposureRatio` is the globe's exposure over the city's,
 * so the same haze is equally bright in both. Returns the way back.
 */
export function takeGlobeHaze(
  { haze, hazeVisibilityKm }: Pick<AtmosphereRig, "haze" | "hazeVisibilityKm">,
  sky: GroundSkyUniforms,
  strength: number,
  exposureRatio: number,
): () => void {
  const u = haze.uniforms;
  const own = {
    extinction: u.atmHazeExtinction.value.clone(),
    veil: u.atmHazeVeil.value.clone(),
    veilOn: u.atmHazeVeilOn.value,
    rimOn: u.atmHazeRimOn.value,
    balance: u.atmHazeSkyBalance.value.clone(),
    skyView: u.atmHazeSkyView.value,
    mie: u.atmMieExtinction.value,
    sun: u.atmSunDirection.value.clone(),
    radius: u.atmObserverRadius.value,
    radiance: u.atmRadianceToScene.value,
    alongView: u.atmHazeAlongView?.value as number | undefined,
  };
  const altitudeKm =
    sky.atmObserverRadius.value - EARTH_ATMOSPHERE.groundRadiusKm;
  u.atmHazeExtinction.value
    .set(...hazeExtinctionPerMetre(hazeVisibilityKm, Math.max(0, altitudeKm)))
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
    if (u.atmHazeAlongView !== undefined && own.alongView !== undefined) {
      u.atmHazeAlongView.value = own.alongView;
    }
  };
}
