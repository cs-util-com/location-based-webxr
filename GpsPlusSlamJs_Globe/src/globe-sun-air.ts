/**
 * The low sun on the land: the sunlight that is left after its way through
 * the air, by the sun's height, and how much of the view's calmer camera a
 * low sun gets. The exposure climbs as the light falls, so a sun that the air
 * does not dim turns every slope that faces it white.
 *
 * @see globe-sun-air.ts.md
 */
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

import { smoothstep } from "./globe-ease.js";
import { skyLevel } from "./sky-level.js";

const DEG = Math.PI / 180;

/** The air's way and depth, fitted to the framework's `sunLight`. */
export const SUN_AIR = Object.freeze({
  /** From this height up the sun is as the day's look has it. */
  fromDeg: 20,
  /** What one more air mass takes from red, green and blue (60 km of view). */
  depth: Object.freeze([0.124, 0.198, 0.33] as const),
  /** Rozenberg's air mass, 1 / (sin h + a exp(-b sin h)): 40 at the horizon. */
  curveA: 0.025,
  curveB: 11,
  /** The sine of the sun's height over which its disc sets. */
  setFrom: -0.005,
  setTo: 0.01,
});

/** Where the low sun's own look applies. */
export const LOW_SUN = Object.freeze({
  /** Whole at and below this sun, none from `SUN_AIR.fromDeg` up. */
  wholeDeg: 8,
  /** The camera's height (km): its adaptation is the street's up to here ... */
  groundKm: 1.5,
  /** ... and the low sun's from here on. */
  airKm: 8,
});

function requireSine(sunUp: number): void {
  if (!Number.isFinite(sunUp)) {
    throw new RangeError(`the sun's height must be finite, got ${sunUp}`);
  }
}

const airMass = (sunUp: number) =>
  1 / (sunUp + SUN_AIR.curveA * Math.exp(-SUN_AIR.curveB * sunUp));

const MASS_FROM = airMass(Math.sin(SUN_AIR.fromDeg * DEG));

/**
 * The share of the sunlight that reaches the ground at a sun of sine `sunUp`,
 * [r, g, b], over that at 20 degrees: 1 from there up, 0 once the sun has set.
 * The shader's `globeSunThroughAir`.
 *
 * @throws RangeError for a height that is not finite.
 */
export function sunThroughAir(sunUp: number): [number, number, number] {
  requireSine(sunUp);
  const { depth, setFrom, setTo } = SUN_AIR;
  const more = Math.max(0, airMass(Math.max(0, sunUp)) - MASS_FROM);
  const disc = smoothstep((sunUp - setFrom) / (setTo - setFrom));
  const through = (d: number) => disc * Math.exp(-d * more);
  return [through(depth[0]), through(depth[1]), through(depth[2])];
}

/**
 * How low the sun stands, eased in its sine: 1 at and below 8 degrees, 0 from
 * 20 up. The shader's `globeLowSunShare`.
 *
 * @throws RangeError for a height that is not finite.
 */
export function lowSunShare(sunUp: number): number {
  requireSine(sunUp);
  const high = Math.sin(SUN_AIR.fromDeg * DEG);
  const low = Math.sin(LOW_SUN.wholeDeg * DEG);
  return smoothstep((high - sunUp) / (high - low));
}

/**
 * How far the camera is off the street, by its height `altitudeKm`, eased in
 * the height's logarithm: 0 up to 1.5 km, 1 from 8 km up.
 */
export function aloftShare(altitudeKm: number): number {
  const { groundKm, airKm } = LOW_SUN;
  const up = Math.log(Math.max(altitudeKm, 1e-3) / groundKm);
  return smoothstep(up / Math.log(airKm / groundKm));
}

/**
 * The share of the calmer camera (`GLOBE_SKY_HAND_OVER.exposureAdaptation`)
 * for a sun of sine `sunUp` and a camera `altitudeKm` up (`aloftShare`).
 *
 * @throws RangeError for a sun height that is not finite.
 */
export function lowSunAdaptationShare(
  sunUp: number,
  altitudeKm: number,
): number {
  return lowSunShare(sunUp) * aloftShare(altitudeKm);
}

/**
 * The light the surface gives level ground at a sun of sine `sunUp`, over the
 * sun's radiance, [r, g, b]: the sun through the air and the sky's fill
 * (`uSkyShare`, `uSkyFloor`). The relief has the whole fill, the globe's own
 * tiles only the relief's share of the pixels (`carrier`, `uCarrierShare`),
 * so none while the relief is not drawn; between the two, their mean.
 *
 * @throws RangeError for a sun height that is not finite.
 */
export function levelGroundLight(
  sunUp: number,
  sky: {
    readonly share: number;
    readonly floor: number;
    readonly carrier: number;
  },
): [number, number, number] {
  const share = sky.share * sky.carrier * (2 - sky.carrier);
  const direct = (1 - share) * Math.max(0, sunUp);
  const fill = share * skyLevel(sunUp, sky.floor);
  const [r, g, b] = sunThroughAir(sunUp);
  return [direct * r + fill, direct * g + fill, direct * b + fill];
}

/** The GLSL twins, at a program's global scope. */
export const SUN_AIR_GLSL = /* glsl */ `
vec3 globeSunThroughAir( float sunUp ) {
  float up = max( sunUp, 0.0 );
  float more = max( 0.0, 1.0 / ( up + ${glslFloat(SUN_AIR.curveA)} * exp( -${glslFloat(SUN_AIR.curveB)} * up ) ) - ${glslFloat(MASS_FROM)} );
  return smoothstep( ${glslFloat(SUN_AIR.setFrom)}, ${glslFloat(SUN_AIR.setTo)}, sunUp ) * exp( -vec3( ${SUN_AIR.depth.map(glslFloat).join(", ")} ) * more );
}
float globeLowSunShare( float sunUp ) {
  return 1.0 - smoothstep( ${glslFloat(Math.sin(LOW_SUN.wholeDeg * DEG))}, ${glslFloat(Math.sin(SUN_AIR.fromDeg * DEG))}, sunUp );
}`;
