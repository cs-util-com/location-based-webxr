/**
 * The map look: a painted-map reading of the physical scene (a brighter
 * exposure, a hemisphere fill under the sun, and a horizon haze built from
 * the haze's existing veil, density scale and rim), as parameters of one
 * weight from 0 (today's physical look) to 1 (the full map look).
 *
 * WHY PARAMETERS, NOT A LIGHT LAYER. Each part of the look already has a
 * module that writes it: the exposure compensation, `AtmosphereHaze`'s veil
 * and density scale, the app's fog distances. `mapLookParameters` only
 * computes what each writer should be given at a weight; it writes no scene,
 * fog or material. The one object the module owns is the fill light
 * (`mapLookFill`), since no writer has one.
 *
 * `altitudeBlend` is the smoothstep band a descending camera blends by,
 * shared with the globe's sky hand-over.
 *
 * @see map-look.ts.md
 */

import * as THREE from 'three';

import { smoothstep } from '../../utils/smoothstep.js';

/** The tone curves the map look has an exposure entry for. */
export type MapLookToneCurve = 'neutral' | 'aces';

/**
 * One look as numbers: what the writers of each part are given at weight 1.
 * Every colour is an sRGB hex value.
 */
export interface MapLook {
  /** EV added to the exposure compensation, per curve; `null`: refused. */
  readonly exposureOffsetEv: Readonly<{ neutral: number; aces: number | null }>;
  /** The hemisphere light under the sun. */
  readonly fill: Readonly<{
    skyColour: number;
    groundColour: number;
    /** The fill's intensity over the sun's. */
    sunRatio: number;
  }>;
  readonly haze: Readonly<{
    /** The veil the far ground fades toward, a display colour. */
    veilColour: number;
    /** The fog's start over the draw distance. */
    startRatio: number;
    /** The weight by which the physical extinction is gone. */
    densityKneeWeight: number;
  }>;
}

/**
 * The default look's measured constants (their measurements: the sidecar). Every colour is
 * an sRGB hex value: the fill's are light colours, as three.js takes them,
 * and the veil's is the display colour the far haze should show.
 */
export const MAP_LOOK: MapLook = Object.freeze({
  /**
   * EV added to the exposure compensation at weight 1, per tone curve: one
   * offset cannot give the same lightness under two curves. `null`: not
   * measured yet, refused by `mapLookParameters`.
   */
  exposureOffsetEv: Object.freeze({
    neutral: 2.15,
    aces: null,
  }),
  fill: Object.freeze({
    /** The hemisphere's sky colour. */
    skyColour: 0xb8d0f0,
    /** The hemisphere's ground colour. */
    groundColour: 0x6e5f3e,
    /** The fill's intensity over the sun's at weight 1. */
    sunRatio: 0.75 / 4.6,
  }),
  haze: Object.freeze({
    /** The veil the far ground fades toward, a display colour. */
    veilColour: 0xdcdfd6,
    /** The fog's start over the draw distance at weight 1. */
    startRatio: 0.55,
    /** The weight by which the physical extinction is gone (provisional). */
    densityKneeWeight: 0.5,
  }),
});

/**
 * A warm, hand-tinted old town: soft, even daylight that keeps long shadows
 * readable, and a light warm haze at the far edge. Tuned by eye on rendered
 * towns under the Neutral curve, not measured against a reference (what was
 * swept: the sidecar).
 */
export const OLD_TOWN_LOOK: MapLook = Object.freeze({
  exposureOffsetEv: Object.freeze({ neutral: 2.15, aces: null }),
  fill: Object.freeze({
    skyColour: 0xf4e8d2,
    groundColour: 0xb89f74,
    sunRatio: 0.45,
  }),
  haze: Object.freeze({
    veilColour: 0xe0d6bf,
    startRatio: 0.6,
    densityKneeWeight: 0.5,
  }),
});

/** What the writers of each part of the look are given at a weight. */
export interface MapLookParameters {
  /**
   * EV added to the app's natural-light exposure compensation (never to
   * `renderer.toneMappingExposure`, which would also scale emissive
   * materials); 0 at weight 0.
   */
  readonly exposureOffsetEv: number;
  /**
   * The haze veil: a display colour and its strength (the weight), or
   * `null`, no veil, at weight 0. `AtmosphereHaze.setVeil` takes the
   * premultiplied scene-linear colour that the caller's tone curve shows as
   * this display colour: the caller inverts its curve at its exposure.
   */
  readonly veil: { readonly colour: number; readonly strength: number } | null;
  /** The multiplier on the haze's physical extinction; 1 at weight 0. */
  readonly densityScale: number;
  /**
   * The fog's start over the draw distance, the caller's own at weight 0;
   * only for a caller that gives `todayStartRatio`.
   */
  readonly hazeStartRatio?: number;
}

export interface MapLookOptions {
  /**
   * The app's own haze start ratio, the weight-0 end (each app has its own
   * draw distance and fog start).
   */
  readonly todayStartRatio?: number;
  /** The look to read; `MAP_LOOK` when left out. */
  readonly look?: MapLook;
}

/** @throws RangeError unless `weight` is finite and in [0, 1]. */
function checkedWeight(weight: number): number {
  if (!(Number.isFinite(weight) && weight >= 0 && weight <= 1)) {
    throw new RangeError(
      `the map-look weight must be a finite number in [0, 1], got ${weight}`
    );
  }
  return weight;
}

/** @throws RangeError naming `name` unless `ok` accepts the value. */
function checkRange(
  name: string,
  value: number,
  range: string,
  ok: (value: number) => boolean
): void {
  if (!ok(value)) {
    throw new RangeError(`${name} must be ${range}, got ${value}`);
  }
}

/** A haze start at the draw distance would leave the fog no depth. */
function checkStartRatio(name: string, value: number): void {
  checkRange(name, value, 'in [0, 1)', (v) => v >= 0 && v < 1);
}

function checkColour(name: string, value: number): void {
  checkRange(
    name,
    value,
    'an integer in [0, 0xffffff]',
    (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffff
  );
}

/**
 * A look is an input (an app can bring its own), so both functions that read
 * one check the whole of it: a bad value is refused, not drawn. Exported for
 * an app that keeps a look and has to refuse it before it changes anything
 * else.
 *
 * @throws RangeError for any value outside its range.
 */
export function checkedMapLook(look: MapLook): MapLook {
  const { exposureOffsetEv, fill, haze } = look;
  for (const [curve, offset] of Object.entries(exposureOffsetEv)) {
    if (offset === null) continue; // not measured: `measuredOffset` refuses it
    checkRange(`exposureOffsetEv.${curve}`, offset, 'finite', Number.isFinite);
  }
  checkColour('fill.skyColour', fill.skyColour);
  checkColour('fill.groundColour', fill.groundColour);
  checkRange(
    'fill.sunRatio',
    fill.sunRatio,
    'finite and at least 0',
    (v) => Number.isFinite(v) && v >= 0
  );
  checkColour('haze.veilColour', haze.veilColour);
  checkStartRatio('haze.startRatio', haze.startRatio);
  checkRange(
    'haze.densityKneeWeight',
    haze.densityKneeWeight,
    'in (0, 1]',
    (v) => v > 0 && v <= 1
  );
  return look;
}

/** @throws RangeError for a curve that is unknown or has no measured offset. */
function measuredOffset(look: MapLook, toneCurve: MapLookToneCurve): number {
  if (!Object.hasOwn(look.exposureOffsetEv, toneCurve)) {
    throw new RangeError(`unknown tone curve "${String(toneCurve)}"`);
  }
  const offset = look.exposureOffsetEv[toneCurve];
  if (offset === null) {
    throw new RangeError(
      `the map look has no measured exposure offset for "${toneCurve}" yet`
    );
  }
  return offset;
}

/**
 * The map look's parameters at `weight` in [0, 1]. Pure: it writes nothing.
 *
 * - the exposure offset, linear in EV: weight x the curve's offset;
 * - the veil: the map look's colour at strength = weight, `null` at 0;
 * - the density scale: max(0, 1 - weight / knee), 0 from the knee on;
 * - the haze start ratio, only for a caller that gives `todayStartRatio`:
 *   linear from it to the map look's, exact at both ends.
 *
 * The fill's intensity is `mapLookFill`'s alone. At weight 0 every value is
 * today's: offset 0, no veil, density scale 1, the caller's start ratio.
 *
 * @throws RangeError for a weight outside [0, 1] or not finite, a tone
 *   curve without a measured offset (ACES today) or unknown, a
 *   `todayStartRatio` outside [0, 1), or a look with a value out of range.
 */
export function mapLookParameters(
  weight: number,
  toneCurve: MapLookToneCurve,
  { todayStartRatio, look = MAP_LOOK }: MapLookOptions = {}
): MapLookParameters {
  const w = checkedWeight(weight);
  const { haze } = checkedMapLook(look);
  const offset = measuredOffset(look, toneCurve);
  if (todayStartRatio !== undefined) {
    checkStartRatio('todayStartRatio', todayStartRatio);
  }
  const parameters = {
    exposureOffsetEv: w * offset,
    veil: w === 0 ? null : { colour: haze.veilColour, strength: w },
    densityScale: Math.max(0, 1 - w / haze.densityKneeWeight),
  };
  if (todayStartRatio === undefined) return parameters;
  return {
    ...parameters,
    // Weighted sum, not today + delta * w: each end is exact.
    hazeStartRatio: todayStartRatio * (1 - w) + haze.startRatio * w,
  };
}

/** A blend band below an edge altitude (`altitudeBlend`). */
export interface AltitudeBand {
  /** The band's top: weight 0 at and above it, km. */
  readonly edgeKm: number;
  /** The band's depth: weight 1 at and below `edgeKm - widthKm`, km. */
  readonly widthKm: number;
}

/**
 * The weight at `altitudeKm` in a band below an edge: 0 at and above
 * `edgeKm`, 1 at and below `edgeKm - widthKm`, smoothstep between, so the
 * frame has no kink at either end.
 *
 * @throws RangeError for a non-finite altitude, an edge that is not finite
 *   and positive, or a width not in (0, edgeKm].
 */
export function altitudeBlend(
  altitudeKm: number,
  { edgeKm, widthKm }: AltitudeBand
): number {
  if (!Number.isFinite(altitudeKm)) {
    throw new RangeError(`altitudeKm must be finite, got ${altitudeKm}`);
  }
  if (!(Number.isFinite(edgeKm) && edgeKm > 0)) {
    throw new RangeError(`edgeKm must be finite and positive, got ${edgeKm}`);
  }
  if (!(widthKm > 0 && widthKm <= edgeKm)) {
    throw new RangeError(
      `widthKm must be in (0, edgeKm = ${edgeKm}], got ${widthKm}`
    );
  }
  // Edges 0 and 1 leave the share as it is, so this is the plain clamped
  // Hermite ease of (edge - altitude) / width, bit for bit.
  return smoothstep(0, 1, (edgeKm - altitudeKm) / widthKm);
}

/** The map look's fill light (`mapLookFill`). */
export interface MapLookFill {
  /**
   * The hemisphere light: out of the scene until its first weight above 0,
   * then in it until `dispose`.
   */
  readonly light: THREE.HemisphereLight;
  /**
   * Set the fill to `sunIntensity` x the look's `fill.sunRatio` x `weight`,
   * in the look's colours (`MAP_LOOK`'s when left out).
   * The light joins the scene at the first weight above 0 and stays,
   * dark at weight 0: until then the scene is today's, light for light,
   * and the lit materials recompile at most once, not at each crossing.
   *
   * @throws RangeError for a sun intensity that is not finite and at least
   *   0, a weight outside [0, 1], or a look with a value out of range
   *   (nothing changes); Error after dispose.
   */
  setIntensity(sunIntensity: number, weight: number, look?: MapLook): void;
  /** Take the light out of the scene; later sets throw. Idempotent. */
  dispose(): void;
}

/**
 * The one hemisphere light the map look owns: the sky colour over the
 * ground colour, at a fixed ratio to the sun, so it fades with the sun by
 * construction. Created out of the scene, at intensity 0.
 */
export function mapLookFill(scene: THREE.Object3D): MapLookFill {
  const light = new THREE.HemisphereLight(
    MAP_LOOK.fill.skyColour,
    MAP_LOOK.fill.groundColour,
    0
  );
  light.name = 'map-look-fill';
  let disposed = false;
  return {
    light,
    setIntensity(
      sunIntensity: number,
      weight: number,
      look: MapLook = MAP_LOOK
    ): void {
      if (disposed) throw new Error('the map-look fill is disposed');
      if (!(Number.isFinite(sunIntensity) && sunIntensity >= 0)) {
        throw new RangeError(
          `the sun intensity must be finite and at least 0, got ${sunIntensity}`
        );
      }
      const w = checkedWeight(weight);
      const { fill } = checkedMapLook(look);
      light.color.setHex(fill.skyColour);
      light.groundColor.setHex(fill.groundColour);
      light.intensity = sunIntensity * fill.sunRatio * w;
      if (w > 0 && light.parent !== scene) scene.add(light);
    },
    dispose(): void {
      disposed = true;
      light.removeFromParent();
      light.dispose();
    },
  };
}
