/**
 * The desktop view's physical sky, and everything that must agree with it
 * (replaces `sky-rig.ts`).
 *
 * ONE OBJECT, because the pieces share one invariant: the visible sky, the
 * sun light, the environment light, the fog colour and the distance haze all
 * describe the same air under the same sun, and each goes visibly wrong on
 * its own if it is updated separately. The framework's `SkyAtmosphere` (a
 * Hillaire 2020 physical sky) supplies the sky, the environment map, the sun
 * light and the horizon colour; `AtmosphereHaze` fades distant geometry
 * toward the sky in its own view direction.
 *
 * WHAT IT REPLACES AND WHY. `sky-rig.ts` drew three's Preetham `Sky` into a
 * PMREM. Above ~20° of sun its disc overflowed the half-float environment map
 * and every standard material rendered black, and its fog colour was a
 * constant that matched the sky at one time of day. Both are gone with it.
 *
 * THE FALLBACK. A device without float render targets cannot run
 * `SkyAtmosphere`; it gets `fallbackSky`'s CPU colours instead: a gradient
 * dome, a `HemisphereLight`, the same sun light and fog colour. Never a black
 * sky, never an exception that takes the view with it.
 *
 * @see atmosphere-rig.ts.md
 */

import { fallbackSky } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-fallback";
import {
  AtmosphereHaze,
  type HazeGroundLayer,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import { CloudShadow } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-shadow";
import { checkedVeilRiseDeg } from "gps-plus-slam-app-framework/visualization/atmosphere/horizon-veil";
import {
  checkedMapLook,
  mapLookFill,
  type MapLook,
  type MapLookFill,
} from "gps-plus-slam-app-framework/visualization/atmosphere/map-look";
import {
  SkyAtmosphere,
  SkyAtmosphereUnsupportedError,
} from "gps-plus-slam-app-framework/visualization/atmosphere/sky-atmosphere";
import * as THREE from "three";

import type { HazeVeil } from "./haze-veil.js";
import type { SunAngles, Vector3Like } from "./sun-position.js";
import { sunDirection } from "./sun-position.js";
import { type VeilBlend, veilBlendOf } from "./veil-blend.js";
import {
  directSunShare,
  WEATHER_LIGHT,
  type WeatherLook,
} from "./weather-look.js";

/**
 * The demo's tone mapping, desktop AND AR (one grade; AR imports it): Khronos
 * PBR Neutral (shared with AR). It replaced ACES Filmic, whose hue shifts and
 * heavy shoulder bent both the twilight sky and the data colours; Neutral
 * keeps hues and is near-linear below its compression knee.
 */
export const TONE_MAPPING = THREE.NeutralToneMapping;

/**
 * `renderer.toneMappingExposure`, 0.5 / 0.6. three's ACES pass divided the
 * exposure by 0.6 before its curve; Neutral does not, so the old 0.5 would
 * have entered the curve 0.74 EV darker, the heat grid included (DEC-SUN-12).
 * This keeps the value that ENTERS the curve, not the look: Neutral has no
 * filmic shoulder, so the same input renders brighter and more saturated in
 * the mids and highlights (a 0.18 grey 80 → 93 of 255, a 1.0 grey 197 →
 * 230; M3 review finding 4), in AR as on the desktop. DEC-R4-5 requires the
 * affordance ramp to stay the loudest thing on screen; the e2e DEC-R4-5
 * sweep holds that. The sky's natural light is compensated instead: see
 * {@link NATURAL_LIGHT_COMPENSATION_EV}.
 */
export const TONE_MAPPING_EXPOSURE = 0.5 / 0.6;

/**
 * EV added to the sky's auto-exposure for the natural light (sky, sun,
 * environment). −2.75 under Khronos Neutral: this is a DATA view, where the
 * heat ramp must stay the loudest thing on screen, but a darker backdrop
 * ALWAYS raises that margin, so the EV is bounded from both sides:
 * - the heat grid's margin (bound 5; plain / default ground, 7 e2e sun
 *   points; the JUNE noon, the highest sun, always binds):
 *   −2 EV 4.93 (FAILS), −2.75 5.70 (114 %), −3.25 6.08, −3.75 6.78,
 *   −4.25 7.33, −4.5 7.89 (158 %);
 * - the LIT CITY (heat grid off; mean luma of the warm, low-saturation
 *   pixels, i.e. buildings and roads), boot / June noon / twilight −2.9°:
 *   the owner-approved ACES −2 look 42.6 / 64.7 / 20.8; Neutral −2
 *   48.0 / 75.7 / 23.4; **−2.75 32.0 / 49.5 / 14.7**; −3.75 19.7 / 25.0 /
 *   8.0; −4.5 13.9 / 13.5 / 5.2 (near-black buildings: Neutral's toe
 *   renders a grey below 0.08 as 6.25x²).
 * −2.75 is the brightest EV that passes the margin bound, with the lit city
 * about 25 % darker than the approved look; the e2e sweep holds the lit city
 * to at least half that look at every sun point. A 150 % margin could only be
 * met by blacking out the city (−4.5), so it is not applied and stays open.
 *
 * UNDER ACES (the grade until M3; e2e `heat ramp stays the loudest thing`,
 * 2026-09-23), the
 * chroma the heat grid adds on the plain ground (bound 5) at time of day
 * 0.0217 (3.7° morning) / 0.98 (the boot time, evening) / 0.1467 (24°) /
 * 0.2717 (41°) / 0.5217 (55°):
 * - −2 EV: 8.40 / 8.16 / 8.84 / 8.04 / 7.78 (mean luma 64…72 of 255);
 * - −1.5 EV: 7.21 / 7.05 / 6.80 / 6.10 / 5.70 (luma 72…82);
 * - −1 EV: 5.2 at 0.0217, 2.5 at 0.5217 (fails; 0.98 not measured);
 * - +1 EV (the page's photographic look): −4.0 at 0.0217, −9.2 at 0.5217.
 * The old Preetham sky gave 6.35, measured at 0.0217 only. The auto-exposure
 * lifts every surface to mid-grey and absolute chroma grows with
 * brightness, so a brighter backdrop out-shouts the data. −2 kept ≥ 148 %
 * of the bound at every sun the old day reached.
 *
 * −3.15 is the shipped pick from the light dialog, together with
 * {@link NATURAL_LIGHT_ADAPTATION}, {@link BUILDING_SKY_LIGHT} and
 * {@link NOON_SURFACE_GAIN}; the four were measured together at every sun
 * point (lowest margin 6.08, the 3.6° morning 17.6 against its lit-city floor
 * of 16.8).
 */
export const NATURAL_LIGHT_COMPENSATION_EV = -3.15;

/**
 * OsmDemo's auto-exposure adaptation (the framework's default is 0.75). It
 * acts almost only below the reference light, so it sets how dark dawn, dusk
 * and twilight get and barely moves noon. 0.83 lifts the 3.6° morning over
 * its lit-city floor with 0.8 to spare (0.82 passed by 0.3, inside the
 * run-to-run drift).
 */
export const NATURAL_LIGHT_ADAPTATION = 0.83;

/**
 * The sky light on the buildings: the scene environment's intensity on the
 * building materials, as a factor (`applyBuildingSkyLight`). The owner's
 * pick was 1.4 (DEC-LIGHT-9), chosen while the building colours entered the
 * shader as sRGB values, i.e. too bright.
 *
 * 3 SINCE r1158 (owner 2026-11-09, "Korrekt lassen, Licht anheben"): the
 * building chunks now carry LINEAR colours (`linearChunkColours`, r1135),
 * which darkened the lit city (June noon 64.3 -> 48.8 against its floor
 * 61.47 = 0.95 x 64.7), and the owner chose to keep the conversion and raise
 * the light. This knob, not the EV, because it lights only what the
 * conversion darkened: the buildings. Measured 2026-11-09 (OsmDemo e2e,
 * Cologne fixture, heat grid off; lit luma at June noon / Sep noon / 24
 * degrees / Nov 8 13:00; every heat-grid margin unchanged, the lowest 6.07
 * at June noon in `cpu-slope`):
 * - 1.4: 48.8 / 58.9 / 65.1 / 42.7
 * - 2: 54.7 / 64.6 / 69.7 / 46.9
 * - 2.5: 59.6 / 69.2 / 73.3 / 50.5 (below the June-noon floor)
 * - 3: 65.3 / 74.0 / 77.7 / 54.3 (clears it by 3.8)
 * The EV alternative first cleared the floor at -2.65 (64.3) but took the
 * June-noon margin from 6.07 to 5.43 and brightened the twilight points by
 * about a third (15.9 -> 21.7 at -2.9 degrees); the sky light at 3 moves it
 * by 1.3 (15.9 -> 17.2) and the night not at all (its environment is near
 * zero).
 * The verdict would flip only if the June-noon reading drifted down by more
 * than 3.8 between runs (it repeated to 0.1 across the r1155 and r1158 runs).
 */
export const BUILDING_SKY_LIGHT = 3;

/** The sun light's intensity at the model's reference elevation (45°): the demo's old white-light value. */
const SUN_INTENSITY = 1.1;

/**
 * Meteorological visibility, km. The middle of the look-dev presets (dawn 30,
 * golden 45, noon 60): at the 2400 m far plane the air keeps ~80 % of the
 * light, so distance reads as haze without hiding the plate. A taste value,
 * set on the page, not measured here. The shipped default of the light
 * dialog's haze visibility, which `setHaze` changes.
 */
export const HAZE_VISIBILITY_KM = 45;

/**
 * Where the haze's boundary fade starts, as a share of the draw distance
 * (`fog.near = ratio x fog.far`; `building-view.ts` applies it and says why
 * it is a ratio). The physical term `exp(-sigma d)` hazes every distance
 * from the camera on; this fade only adds to it, so the haze still
 * COMPLETES at the far plane. The shipped default of the light dialog's
 * haze start, which `setHaze` changes.
 */
export const HAZE_START_RATIO = 0.66;

/**
 * Where the haze starts covering the ground's rim, as a share of the
 * ground's extent from its centre (`setGroundRim`); it is complete at the
 * extent itself, where the ground stops. Applied only while a veil is on.
 */
export const HAZE_RIM_INNER_RATIO = 0.6;

/**
 * The sky's cloud cover, 0…1 (the share of the sky clouded): the look-dev
 * page's golden-hour preset. The heat-ramp margin and the lit-city floor are
 * measured with clouds on.
 */
export const CLOUD_COVER = 0.25;

/**
 * The noon brightening: the colour factor of the building and road materials,
 * 1 up to `fromDeg` of sun, rising linearly to `max` at `fullDeg` and
 * constant above. Those surfaces are nearly grey, so the lift adds brightness
 * without the colour that competes with the heat grid: measured at the June
 * noon, the heat-ramp margin stays 5.50 at ×1.6 while lit surfaces go
 * 48 → 70; an exposure lift to the same brightness broke the bound. ×1.45 was
 * the approved look's noon brightness (≈ 65) under −2.75 EV; ×1.8 from 18° to
 * 40° keeps it (64.4) under the darker −3.15 EV.
 */
export const NOON_SURFACE_GAIN = {
  max: 1.8,
  fromDeg: 18,
  fullDeg: 40,
} as const;

/** The ramp of the building and road colour factor (the light dialog tunes it). */
export interface SurfaceGainRamp {
  readonly max: number;
  readonly fromDeg: number;
  readonly fullDeg: number;
}

/**
 * The building and road colour factor for a sun elevation (radians), on the
 * shipped ramp or the given one.
 *
 * @throws RangeError for a non-finite elevation, or a ramp that does not
 *   rise (`fullDeg` ≤ `fromDeg`).
 */
export function surfaceGainAt(
  elevationRad: number,
  ramp: SurfaceGainRamp = NOON_SURFACE_GAIN,
): number {
  if (!Number.isFinite(elevationRad)) {
    throw new RangeError(`sun elevation must be finite, got ${elevationRad}`);
  }
  const { max, fromDeg, fullDeg } = ramp;
  if (!(fullDeg > fromDeg)) {
    throw new RangeError(
      `the gain ramp must rise, got ${fromDeg}° to ${fullDeg}°`,
    );
  }
  const t = ((elevationRad * 180) / Math.PI - fromDeg) / (fullDeg - fromDeg);
  return 1 + (max - 1) * Math.min(1, Math.max(0, t));
}

/**
 * The night floor (r1155, owner 2026-11-08: "Nachts Grundhelligkeit"): a faint,
 * cool ambient light standing in for moonlight and city glow. Below about -6°
 * the physical sky's environment light goes to nothing and the city went
 * black; with the floor the buildings, trees and roads stay just
 * distinguishable while the scene still reads as night.
 *
 * Zero down to `fromDeg` (the end of civil twilight), so no day or twilight
 * look the DEC-R4-5 sweep approved changes; rising linearly to `intensity`
 * at `fullDeg` (the end of nautical twilight) and constant below. A fixed
 * display-level light: the sky's exposure, which the light dialog tunes,
 * does not scale it.
 *
 * 0.15 is a recommendation pending the owner's pick, from the r1155 sweep
 * (Heidelberg 2026-11-08, mean frame luma 1440x900 at 18:30 / 22:00):
 * 0 → 0.8 / 0.8, 0.04 → 1.8 / 1.9, 0.08 → 3.1 / 3.1, 0.15 → 5.2 / 5.3,
 * 0.3 → 10.8 / 10.8. Below 0.08 the city stays black; 0.3 reads as dusk, not
 * night, and takes the heat grid's margin at −12.1° from 9.04 to 6.57.
 */
export const NIGHT_FLOOR = {
  intensity: 0.15,
  colour: 0x9fb4d8,
  fromDeg: -6,
  fullDeg: -12,
} as const;

/** The night floor light's object name (tests and the light check find it by it). */
export const NIGHT_FLOOR_NAME = "night-floor";

/**
 * The night floor's weight for a sun elevation (radians): 0 at and above
 * {@link NIGHT_FLOOR}.fromDeg, 1 at and below its `fullDeg`, linear between.
 *
 * @throws RangeError for a non-finite elevation.
 */
export function nightFloorWeight(elevationRad: number): number {
  if (!Number.isFinite(elevationRad)) {
    throw new RangeError(`sun elevation must be finite, got ${elevationRad}`);
  }
  const { fromDeg, fullDeg } = NIGHT_FLOOR;
  const t = (fromDeg - (elevationRad * 180) / Math.PI) / (fromDeg - fullDeg);
  return Math.min(1, Math.max(0, t));
}

/** The light dialog's haze, as `AtmosphereRig.setHaze` takes it. */
interface HazeSetting {
  readonly visibilityKm: number;
  readonly startRatio: number;
}

/** `setHaze`'s validation: the setting unchanged, or a RangeError. */
function assertHaze(haze: HazeSetting): HazeSetting {
  const { visibilityKm, startRatio } = haze;
  if (!(Number.isFinite(visibilityKm) && visibilityKm > 0)) {
    throw new RangeError(
      `haze visibility must be a positive finite number, got ${visibilityKm}`,
    );
  }
  if (!(Number.isFinite(startRatio) && startRatio >= 0 && startRatio < 1)) {
    throw new RangeError(
      `haze start must be in [0, 1) of the draw distance, got ${startRatio}`,
    );
  }
  return haze;
}

/** The exposure, as `AtmosphereRig.setExposure` takes it. */
interface ExposureSetting {
  readonly ev: number;
  readonly adaptation: number;
}

/** `setExposure`'s validation: the setting unchanged, or a RangeError. */
function assertExposure(exposure: ExposureSetting): ExposureSetting {
  const { ev, adaptation } = exposure;
  if (!Number.isFinite(ev)) {
    throw new RangeError(`exposure EV must be finite, got ${ev}`);
  }
  if (!(Number.isFinite(adaptation) && adaptation >= 0 && adaptation <= 1)) {
    throw new RangeError(
      `auto-exposure adaptation must be in [0, 1], got ${adaptation}`,
    );
  }
  return exposure;
}

/**
 * `setLight`'s veil check, made before anything changes: a strength in
 * [0, 1], a rise the haze takes and a colour of finite values >= 0 (a bad
 * one would otherwise reach the haze only after the sky had been configured).
 */
function assertVeil(veil: VeilBlend | null): void {
  if (veil === null) return;
  const { strength, colour, riseDeg = 0 } = veil;
  checkedVeilRiseDeg(riseDeg);
  if (!(strength >= 0 && strength <= 1)) {
    throw new RangeError(`veil strength must be in [0, 1], got ${strength}`);
  }
  if (!colour.every((c) => Number.isFinite(c) && c >= 0)) {
    throw new RangeError(
      `veil colour must be finite and >= 0, got ${colour.join(", ")}`,
    );
  }
}

/** The part of the map look only the rig can draw (`painted-light.ts`). */
interface MapLookSetting {
  /** The look's weight in [0, 1]: the fill light's share. */
  readonly weight: number;
  /** The multiplier on the haze's physical extinction, at least 0. */
  readonly densityScale: number;
  /** Whose fill it is: the framework's default look when left out. */
  readonly look?: MapLook;
}

/** A light without the map look: no fill, the air's own haze. */
const NO_MAP_LOOK: MapLookSetting = { weight: 0, densityScale: 1 };

/** `setLight`'s map-look check, made before anything changes. */
function assertMapLook(mapLook: MapLookSetting): MapLookSetting {
  const { weight, densityScale, look } = mapLook;
  if (!(weight >= 0 && weight <= 1)) {
    throw new RangeError(`map-look weight must be in [0, 1], got ${weight}`);
  }
  if (!(Number.isFinite(densityScale) && densityScale >= 0)) {
    throw new RangeError(
      `haze density scale must be finite and >= 0, got ${densityScale}`,
    );
  }
  if (look !== undefined) checkedMapLook(look);
  return mapLook;
}

/** Everything the light dialog (or a blend of looks) sets at once (`setLight`). */
export interface LightSetting {
  readonly exposure: ExposureSetting;
  readonly haze: HazeSetting;
  /** The veil as drawn, premultiplied (`veil-blend.ts`); null for none. */
  readonly veil: VeilBlend | null;
  readonly skyBalance: readonly [number, number, number] | null;
  /** The map look's fill and haze density; left out, there is neither. */
  readonly mapLook?: MapLookSetting;
}

/** The looks of the clouds' shadows (`?cloudshadow`); 1 is the usual. */
export type CloudShadowLook = 1 | 2 | 3;

export interface CloudShadowSetting {
  /** The share of the direct sun a thick cloud takes from the ground, 0 to 1. */
  readonly strength: number;
  /**
   * How often the sky's cloud pattern repeats in its 24 km tile
   * (`SkyAtmosphere.configure`): at 1 the clouds are 3 to 6 km wide with
   * edges hundreds of metres soft, so their shadow is only a veil to a
   * camera near the ground. The sky's clouds shrink with their shadows.
   */
  readonly cloudRepeat: number;
}

/**
 * The looks, chosen by eye at 400 to 1500 m from the ground: 2 is lighter,
 * 3 has larger clouds with softer edges.
 */
export const CLOUD_SHADOW_LOOKS: Readonly<
  Record<CloudShadowLook, CloudShadowSetting>
> = Object.freeze({
  1: { strength: 0.85, cloudRepeat: 8 },
  2: { strength: 0.6, cloudRepeat: 8 },
  3: { strength: 0.85, cloudRepeat: 4 },
});

/**
 * The wind that drives the sky's clouds while they cast shadows, km/s: the
 * globe's calm wind, and eastward as its clouds go (the clouds move against
 * the offset a positive wind adds).
 */
export const CLOUD_WIND_KM_PER_S = -0.01;

/** One step never drifts longer than this, s: a hidden tab resumes in place. */
const CLOUD_DRIFT_MAX_STEP_S = 1;

/**
 * The live weather's sky light's object name (tests find it by it): the even
 * light a grey sky gives back for the sun it takes (`setWeather`).
 */
export const WEATHER_SKY_LIGHT_NAME = "weather-sky-light";

/** `setWeather`'s validation: the look unchanged, or a RangeError. */
function assertWeather(look: WeatherLook | null): WeatherLook | null {
  if (look === null) return null;
  const { cloudCover, visibilityKm, wind } = look;
  if (cloudCover !== undefined && !(cloudCover >= 0 && cloudCover <= 1)) {
    throw new RangeError(`cloud cover must be in [0, 1], got ${cloudCover}`);
  }
  if (
    visibilityKm !== undefined &&
    !(Number.isFinite(visibilityKm) && visibilityKm > 0)
  ) {
    throw new RangeError(
      `weather visibility must be a positive finite number, got ${visibilityKm}`,
    );
  }
  if (
    wind !== undefined &&
    ![wind.kmPerS, ...wind.along].every((v) => Number.isFinite(v))
  ) {
    throw new RangeError(
      `the wind must be finite, got ${wind.kmPerS} along ${wind.along.join(", ")}`,
    );
  }
  for (const name of ["diffuseShare", "sunshineShare"] as const) {
    const share = look[name];
    if (share !== undefined && !(share >= 0 && share <= 1)) {
      throw new RangeError(`${name} must be in [0, 1], got ${share}`);
    }
  }
  return look;
}

/** What the rig uses of `SkyAtmosphere` (the seam its tests stub). */
export type SkyLike = Pick<
  SkyAtmosphere,
  | "configure"
  | "setExposureCompensation"
  | "setAutoExposureAdaptation"
  | "applySunLight"
  | "horizonColour"
  | "skyLight"
  | "setHorizonVeil"
  | "setSkyBalance"
  | "sharedUniforms"
  | "cloudUniforms"
  | "advanceClouds"
  | "visibilityKm"
  | "redrawTables"
  | "dispose"
>;

export interface AtmosphereRigOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  /** The view's sun; its colour and intensity are set here. */
  readonly sun: THREE.DirectionalLight;
  /**
   * The shadow the sky's clouds cast on every lit material, and how small
   * the clouds are for it. Absent: none, no material is patched and the
   * clouds keep their size. The fallback's sky has no clouds, so no shadows.
   */
  readonly cloudShadow?: CloudShadowSetting | undefined;
  /**
   * Build the haze able to take the mean air density along the line of
   * sight (`AtmosphereHazeOptions.alongView`), switched off: the city keeps
   * its own look in its own frame, and the world view switches it on for
   * the frames it draws under the globe's haze (`world-haze.ts`). Absent:
   * the haze has no such option.
   */
  readonly hazeAlongView?: boolean | undefined;
  /** The haze's low layer around the city (`city-surroundings.ts`), if any. */
  readonly hazeGroundLayer?: HazeGroundLayer | undefined;
  /**
   * Called on the colours of the sun and of the map look's fill each time
   * both were set from the sky, to change them in place (`noon-look.ts`).
   * Absent, or on the fallback sky: they stay.
   */
  readonly tintLights?:
    ((sun: THREE.Color, shade: THREE.Color) => void) | undefined;
  /**
   * Builds the sky. Defaults to a real `SkyAtmosphere`; tests substitute a
   * stub. Throwing `SkyAtmosphereUnsupportedError` selects the fallback.
   */
  readonly createSky?: (options: {
    readonly renderer: THREE.WebGLRenderer;
    readonly scene: THREE.Scene;
    readonly visibilityKm: number;
    readonly sunIntensity: number;
  }) => SkyLike;
}

/** The fallback's sky: a dome of vertex colours, drawn first, behind everything. */
interface FallbackParts {
  readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  readonly hemisphere: THREE.HemisphereLight;
}

const DOME_NAME = "fallback-sky-dome";

export class AtmosphereRig {
  /** The distance haze; exposed so an AR session can switch it to stock fog. */
  readonly haze: AtmosphereHaze;
  /** The clouds' shadows (`AtmosphereRigOptions.cloudShadow`), if any. */
  private readonly cloudShadow: CloudShadow | undefined;
  private readonly tintLights: AtmosphereRigOptions["tintLights"];
  private readonly cloudShadowStrength: number;
  /** The share the view gave the cloud shadows (`setCloudShadowShare`). */
  private cloudShadowShare = 1;
  private cloudsDriftedAtMs: number | undefined;
  private readonly scene: THREE.Scene;
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: SkyLike | undefined;
  private readonly fallback: FallbackParts | undefined;
  /** The night floor, in both paths (see {@link NIGHT_FLOOR}). */
  private readonly nightFloor: THREE.AmbientLight;
  /**
   * The map look's fill light: out of the scene until a light first asks for
   * it, and never in it on the fallback, whose own hemisphere is the fill.
   */
  private readonly fill: MapLookFill;
  private mapLook = NO_MAP_LOOK;
  /** Removes the context-restore listener (physical sky only). */
  private readonly unsubscribeRestore: () => void;
  private sunSet = false;
  /** The last sun direction (the fallback re-derives from it). */
  private lastDirection: Vector3Like | undefined;
  /** The exposure the light dialog set (`setExposure`); the shipped look by default. */
  private exposureEv: number = NATURAL_LIGHT_COMPENSATION_EV;
  private adaptation: number = NATURAL_LIGHT_ADAPTATION;
  /** The air's visibility the light dialog set (`setHaze`), km. */
  private visibilityKm: number = HAZE_VISIBILITY_KM;
  /** The sun's last elevation, radians (the weather's light needs it). */
  private sunElevationRad: number | undefined;
  /** The live weather's look (`setWeather`); null for today's sky. */
  private weather: WeatherLook | null = null;
  /** The cover the sky is configured with. */
  private cloudCover: number = CLOUD_COVER;
  /** The weather's sky light: added the first time a grey sky asks for it. */
  private weatherSkyLight: THREE.AmbientLight | undefined;
  /** How much of the direct sun the weather leaves (`directSunShare`). */
  private sunShare = 1;
  private startRatio: number = HAZE_START_RATIO;
  /** The veil as drawn (`setVeilBlend`), premultiplied; none by default. */
  private veil: VeilBlend | null = null;
  /** The ground's centre and extent (`setGroundRim`), once the view set it. */
  private groundRim:
    | {
        readonly centre: { x: number; z: number };
        readonly extentM: number;
      }
    | undefined;

  constructor(options: AtmosphereRigOptions) {
    this.scene = options.scene;
    this.sun = options.sun;
    this.tintLights = options.tintLights;
    this.haze = new AtmosphereHaze({
      visibilityKm: this.visibilityKm,
      alongView: options.hazeAlongView === true,
      groundLayer: options.hazeGroundLayer,
    });
    if (options.hazeAlongView === true) this.haze.setAlongView(false);
    this.nightFloor = new THREE.AmbientLight(NIGHT_FLOOR.colour, 0);
    this.nightFloor.name = NIGHT_FLOOR_NAME;
    this.scene.add(this.nightFloor);
    this.fill = mapLookFill(this.scene);
    const create =
      options.createSky ??
      ((o: Parameters<NonNullable<AtmosphereRigOptions["createSky"]>>[0]) =>
        new SkyAtmosphere(o));
    let sky: SkyLike | undefined;
    try {
      sky = create({
        renderer: options.renderer,
        scene: this.scene,
        visibilityKm: this.visibilityKm,
        sunIntensity: SUN_INTENSITY,
      });
    } catch (error) {
      // ONLY the missing capability selects the fallback; anything else is a
      // defect and must surface where it happened.
      if (!(error instanceof SkyAtmosphereUnsupportedError)) throw error;
    }
    this.sky = sky;
    const shadow = options.cloudShadow;
    this.cloudShadowStrength = shadow?.strength ?? 0;
    sky?.configure({ cloudCover: this.cloudCover });
    if (sky !== undefined && shadow !== undefined) {
      sky.configure({ cloudRepeat: shadow.cloudRepeat });
      this.cloudShadow = new CloudShadow();
      this.cloudShadow.setStrength(shadow.strength);
    }
    if (sky === undefined) {
      this.fallback = this.buildFallback();
      this.unsubscribeRestore = () => {};
    } else {
      this.fallback = undefined;
      sky.setExposureCompensation(this.exposureEv);
      sky.setAutoExposureAdaptation(this.adaptation);
      // A context restore makes the sky rebuild and RE-MEASURE its exposure;
      // the sun light, the fog colour and the haze hold copies of
      // exposure-dependent values, so they are re-read after it (M3 review,
      // finding 5). Registered after the sky's own listener, so DOM order
      // runs it after the rebuild.
      const canvas = (options.renderer as Partial<THREE.WebGLRenderer>)
        .domElement;
      const onRestored = () => {
        if (this.sunSet) this.syncFromSky(sky);
      };
      canvas?.addEventListener("webglcontextrestored", onRestored);
      this.unsubscribeRestore = () =>
        canvas?.removeEventListener("webglcontextrestored", onRestored);
    }
  }

  /** True when the device could not run the physical sky. */
  get usingFallback(): boolean {
    return this.sky === undefined;
  }

  /**
   * Points the sky at a sun and re-derives everything that depends on it:
   * the sun light, the environment, the fog colour and the haze.
   *
   * Returns the unit direction toward the sun, so the caller places its
   * `DirectionalLight` along the SAME vector the sky uses.
   */
  setSun(angles: SunAngles): Vector3Like {
    const direction = this.takeSun(angles);
    if (this.sky !== undefined) {
      this.sky.configure({ sunDirection: direction });
      this.syncFromSky(this.sky);
    } else {
      this.applyFallback(direction);
    }
    return direction;
  }

  /**
   * Draws the sky's tables and its environment again and re-reads every
   * copy: for a view whose first change of the sky was only compiled.
   */
  redraw(): void {
    this.sky?.redrawTables();
    this.resync();
  }

  /** Holds a new sun and sets the night floor; the sky is left to the caller. */
  private takeSun(angles: SunAngles): Vector3Like {
    const direction = sunDirection(angles);
    this.sunSet = true;
    this.sunElevationRad = angles.elevationRad;
    this.lastDirection = direction;
    this.nightFloor.intensity =
      NIGHT_FLOOR.intensity * nightFloorWeight(angles.elevationRad);
    return direction;
  }

  /**
   * The exposure the light dialog tunes: the EV on top of the auto-exposure
   * and its adaptation. Re-derives every COPY of the sky's exposure (the sun
   * light, the fog colour, the haze), which a change on the sky alone would
   * leave stale until the sun moved. On the fallback it re-derives the
   * fallback's lights. Validated before any change.
   *
   * @throws RangeError for a non-finite EV or an adaptation outside [0, 1].
   */
  setExposure(exposure: ExposureSetting): void {
    this.applyExposure(assertExposure(exposure));
    this.resync();
  }

  private applyExposure({ ev, adaptation }: ExposureSetting): void {
    this.exposureEv = ev;
    this.adaptation = adaptation;
    this.sky?.setExposureCompensation(ev);
    this.sky?.setAutoExposureAdaptation(adaptation);
  }

  /** Re-derives the copies of the sky's state (or the fallback's lights). */
  private resync(): void {
    if (this.sky !== undefined) {
      if (this.sunSet) this.syncFromSky(this.sky);
    } else if (this.lastDirection !== undefined) {
      this.applyFallback(this.lastDirection);
    }
  }

  /**
   * The exposure, haze, veil and sky balance in ONE update (the time-of-day
   * blend): every value validated before any change, the sky configured
   * once (its visibility and balance together, so one rebuild or one bake,
   * never one per setter) and its copies re-derived once. The light
   * dialog's apply and each step of a blend of looks go through here.
   *
   * WITH `sun`, THIS IS THE WHOLE SUN STEP: the sun direction rides the
   * same `configure`, so a step that moves the sun and the light together
   * costs one table rebuild and one bake, never a light update followed by
   * a `setSun` (two rebuilds and two bakes). Returns the unit direction
   * toward that sun, as `setSun` does; undefined without one.
   *
   * @throws RangeError for any value its single setter refuses; nothing
   *   changes then.
   */
  setLight(light: LightSetting, sun?: SunAngles): Vector3Like | undefined {
    const exposure = assertExposure(light.exposure);
    const { visibilityKm, startRatio } = assertHaze(light.haze);
    assertVeil(light.veil);
    const mapLook = assertMapLook(light.mapLook ?? NO_MAP_LOOK);
    // The haze checks its gain, and nothing else has changed if it throws.
    this.haze.setSkyBalance(light.skyBalance);
    this.haze.setDensityScale(mapLook.densityScale);
    this.mapLook = mapLook;
    this.applyExposure(exposure);
    this.startRatio = startRatio;
    const visibilityChanged = this.rebuildsAirFor(visibilityKm);
    this.visibilityKm = visibilityKm;
    const direction = sun === undefined ? undefined : this.takeSun(sun);
    this.sky?.configure({
      ...(direction === undefined ? {} : { sunDirection: direction }),
      ...(visibilityChanged ? { visibilityKm: this.airKm } : {}),
      skyBalance: light.skyBalance,
    });
    this.applyVeil(light.veil);
    this.resync();
    return direction;
  }

  /**
   * The haze the light dialog tunes: the air's meteorological visibility
   * and where the boundary fade starts (a share of the draw distance, read
   * back as {@link hazeStartRatio} by whoever sets the fog's near and far).
   * The visibility is the SKY's: the sky's tables are rebuilt with it and
   * the haze on the city re-reads it, so the city fades toward a sky drawn
   * for the same air. An unchanged visibility touches nothing. Validated
   * before any change.
   *
   * @throws RangeError for a visibility that is not a positive finite
   *   number, or a start outside [0, 1).
   */
  setHaze(haze: HazeSetting): void {
    const { visibilityKm, startRatio } = assertHaze(haze);
    this.startRatio = startRatio;
    if (visibilityKm === this.visibilityKm) return;
    const airChanged = this.rebuildsAirFor(visibilityKm);
    this.visibilityKm = visibilityKm;
    if (!airChanged) return;
    if (this.sky !== undefined) {
      this.sky.configure({ visibilityKm });
      if (this.sunSet) this.syncFromSky(this.sky);
    } else if (this.lastDirection !== undefined) {
      this.applyFallback(this.lastDirection);
    }
  }

  /**
   * The haze veil the light dialog tunes (`haze-veil.ts`): the colour a
   * fully hazed distance shows, in place of the sky's colour in that
   * direction; null gives the sky's colour back. The haze gets the scene
   * colour that the renderer's exposure tone maps to the veil. Uniforms
   * only: the sky is not rebuilt, and the physical path leaves the scene fog
   * (which AR swaps for its own) alone. On the fallback, whose haze is the
   * stock fog, the veil is the fog colour. Validated before any change.
   *
   * @throws RangeError for a veil `veilSceneColour` refuses.
   */
  setHazeVeil(veil: HazeVeil | null): void {
    this.setVeilBlend(veilBlendOf(veil, TONE_MAPPING_EXPOSURE));
  }

  /**
   * The veil as drawn (`veil-blend.ts`): a premultiplied colour at a
   * strength, as a blend of looks gives it; null for none. The haze, the
   * visible sky's horizon and the ground's rim follow the strength, and the
   * fallback's fog is the sky's horizon `* (1 - strength)` plus the
   * premultiplied display colour. Uniforms only.
   *
   * @throws RangeError for a strength outside [0, 1] or a colour the haze
   *   refuses.
   */
  setVeilBlend(veil: VeilBlend | null): void {
    this.applyVeil(veil);
    if (this.fallback !== undefined && this.lastDirection !== undefined) {
      this.applyFallback(this.lastDirection);
    }
  }

  private applyVeil(veil: VeilBlend | null): void {
    this.haze.setVeil(
      veil?.colour ?? null,
      veil?.strength ?? 1,
      veil?.riseDeg ?? 0,
    );
    this.sky?.setHorizonVeil(
      veil?.colour ?? null,
      veil?.riseDeg ?? 0,
      veil?.strength ?? 1,
    );
    this.veil = veil;
    this.applyRim();
  }

  /**
   * The sky balance the light dialog tunes (`sky-balance.ts`): a gain on the
   * sky's own light, handed to the visible sky (which re-bakes, so the
   * surfaces' sky light takes it too) and to the haze, so the distance
   * fades toward the balanced sky. null takes it off. The fallback sky is
   * a dome of fixed colours with no radiance to balance, so there only the
   * (unused) haze uniform changes. Validated before any change.
   *
   * @throws RangeError for a gain that is not three finite values of at
   *   least 0.
   */
  setSkyBalance(gain: readonly [number, number, number] | null): void {
    this.haze.setSkyBalance(gain);
    this.sky?.setSkyBalance(gain);
  }

  /**
   * Where the ground is and how far it reaches from its centre, metres, in
   * the scene's horizontal plane (x, z). While a veil is on, the haze covers
   * the ground's rim fully (from `HAZE_RIM_INNER_RATIO` of the extent to the
   * extent), so the tile's edge vanishes into the veil the way the horizon
   * does; without a veil the haze is the shipped one. Validated first.
   *
   * @throws RangeError for a centre that is not finite or an extent that is
   *   not positive and finite.
   */
  setGroundRim(centre: { x: number; z: number }, extentM: number): void {
    if (!(Number.isFinite(centre.x) && Number.isFinite(centre.z))) {
      throw new RangeError(
        `the ground's centre must be finite, got ${centre.x}, ${centre.z}`,
      );
    }
    if (!(Number.isFinite(extentM) && extentM > 0)) {
      throw new RangeError(
        `the ground's extent must be positive, got ${extentM}`,
      );
    }
    this.groundRim = { centre: { x: centre.x, z: centre.z }, extentM };
    this.applyRim();
  }

  private applyRim(): void {
    const rim = this.groundRim;
    if (this.veil === null || rim === undefined) {
      this.haze.setRim(null);
      return;
    }
    this.haze.setRim(
      rim.centre,
      rim.extentM * HAZE_RIM_INNER_RATIO,
      rim.extentM,
      this.veil.strength,
    );
  }

  /**
   * The air's visibility the sky's tables are built for, km: the live
   * weather's while it gives one, else the light dialog's.
   */
  get hazeVisibilityKm(): number {
    return this.airKm;
  }

  /**
   * Whether the light dialog's visibility would rebuild the sky's tables:
   * not while the live weather's visibility holds them.
   */
  rebuildsAirFor(visibilityKm: number): boolean {
    return (this.weather?.visibilityKm ?? visibilityKm) !== this.airKm;
  }

  private get airKm(): number {
    return this.weather?.visibilityKm ?? this.visibilityKm;
  }

  /**
   * The live weather on the sky (`weather-look.ts`; null gives today's sky
   * back): its cover and visibility in ONE configure, and only when they
   * change; the clouds drift with its wind; under a diffuse sky the sun
   * light weakens, an even sky light gives part of it back and the clouds'
   * shadows fade, by `directSunShare` while the sun is up. Every field the
   * look leaves out keeps today's value. Validated before any change.
   *
   * @throws RangeError for a cover, diffuse or sunshine share outside
   *   [0, 1], a visibility that is not positive and finite, or a wind that is not
   *   finite.
   */
  setWeather(look: WeatherLook | null): void {
    const weather = assertWeather(look);
    const airBefore = this.airKm;
    this.weather = weather;
    const cloudCover = weather?.cloudCover ?? CLOUD_COVER;
    const coverChanged = cloudCover !== this.cloudCover;
    this.cloudCover = cloudCover;
    const air = this.airKm;
    if (coverChanged || air !== airBefore) {
      this.sky?.configure({
        ...(coverChanged ? { cloudCover } : {}),
        ...(air !== airBefore ? { visibilityKm: air } : {}),
      });
    }
    this.resync();
  }

  /** Where the haze's boundary fade starts, as a share of the draw distance. */
  get hazeStartRatio(): number {
    return this.startRatio;
  }

  /**
   * The physical sky's light on level ground, which reaches the materials
   * through the environment; undefined in the fallback, whose sky is a light.
   */
  skyLight(): THREE.Color | undefined {
    return this.sky?.skyLight();
  }

  /** Whether the sky's clouds cast shadows: they drift, so frames must go on. */
  get castsCloudShadows(): boolean {
    return this.cloudShadow?.enabled === true;
  }

  /**
   * The share of their strength the cloud shadows have this frame, 0 to 1:
   * the globe's take over as the camera rises (`cloudShadowShares`).
   */
  setCloudShadowShare(share: number): void {
    this.cloudShadowShare = share;
    this.applyCloudShadowStrength();
  }

  /** The shadows' strength: the look's, times the view's share and the sun the weather leaves. */
  private applyCloudShadowStrength(): void {
    this.cloudShadow?.setStrength(
      this.cloudShadowStrength * this.cloudShadowShare * this.sunShare,
    );
  }

  /**
   * The cloud shadows on or off, for an AR session: the materials it borrows
   * are patched, and its world is lit by the room.
   */
  setCloudShadows(on: boolean): void {
    this.cloudShadow?.setEnabled(on);
  }

  /**
   * Drifts the sky's clouds, and their shadows with them, to `atMs`, with
   * the live weather's wind while it gives one. Only while they cast
   * shadows: without them the sky stands still.
   */
  driftClouds(atMs: number): void {
    if (!this.castsCloudShadows) return;
    const seconds = (atMs - (this.cloudsDriftedAtMs ?? atMs)) / 1000;
    this.cloudsDriftedAtMs = atMs;
    if (!(seconds > 0)) return;
    const step = Math.min(seconds, CLOUD_DRIFT_MAX_STEP_S);
    const wind = this.weather?.wind;
    if (wind === undefined) {
      this.sky?.advanceClouds(step, CLOUD_WIND_KM_PER_S);
    } else {
      this.sky?.advanceClouds(step, wind.kmPerS, wind.along);
    }
  }

  /**
   * Call before every render. Hazes materials built since the last frame
   * (buildings, cells, routes are rebuilt all the time). It would also heal
   * a material whose `onBeforeCompile` a LATER installer re-assigned; none
   * does today (the ground installers run in the constructor, the cell
   * emissive patches a new material), so that half is a guard. An unchanged
   * material costs a WeakMap lookup. The cloud shadows go on the same
   * materials first (the haze fades what they dimmed). In the fallback, keeps
   * the sky dome on the camera.
   */
  prepareFrame(camera: THREE.Camera): void {
    this.cloudShadow?.applyToObject(this.scene);
    this.haze.applyToObject(this.scene);
    this.fallback?.dome.position.copy(camera.position);
  }

  /** Releases the sky, the haze's texture and the fallback's objects. */
  dispose(): void {
    this.unsubscribeRestore();
    this.scene.remove(this.nightFloor);
    this.nightFloor.dispose();
    if (this.weatherSkyLight !== undefined) {
      this.scene.remove(this.weatherSkyLight);
      this.weatherSkyLight.dispose();
    }
    this.fill.dispose();
    this.sky?.dispose();
    this.haze.dispose();
    if (this.fallback !== undefined) {
      const { dome, hemisphere } = this.fallback;
      this.scene.remove(dome, hemisphere);
      dome.geometry.dispose();
      dome.material.dispose();
      hemisphere.dispose();
    }
  }

  /** Everything that holds a copy of the sky's exposure-dependent state. */
  private syncFromSky(sky: SkyLike): void {
    sky.applySunLight(this.sun);
    this.applyWeatherLight();
    const { weight, look } = this.mapLook;
    this.fill.setIntensity(this.sun.intensity, weight, look);
    this.tintLights?.(this.sun.color, this.fill.light.color);
    this.setFogColour(sky.horizonColour());
    this.haze.sync(sky);
    this.cloudShadow?.sync(sky);
  }

  /**
   * The weather's share of the sun light, on a sun light the sky (or the
   * fallback) has just set: the sun keeps `sunFloor` plus the rest times
   * the direct share, `skyShare` of what it lost returns as an even sky
   * light, and the clouds' shadows fade with the direct sun.
   */
  private applyWeatherLight(): void {
    const elevation = this.sunElevationRad ?? 0;
    this.sunShare = directSunShare(this.weather, elevation);
    this.applyCloudShadowStrength();
    const { sunFloor, skyShare } = WEATHER_LIGHT;
    const lost = this.sun.intensity * (1 - sunFloor) * (1 - this.sunShare);
    this.sun.intensity -= lost;
    if (lost > 0 && this.weatherSkyLight === undefined) {
      this.weatherSkyLight = new THREE.AmbientLight(0xffffff, 0);
      this.weatherSkyLight.name = WEATHER_SKY_LIGHT_NAME;
      this.scene.add(this.weatherSkyLight);
    }
    if (this.weatherSkyLight !== undefined) {
      this.weatherSkyLight.intensity = lost * skyShare;
    }
  }

  private setFogColour(colour: THREE.Color): void {
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(colour);
  }

  private buildFallback(): FallbackParts {
    const geometry = new THREE.SphereGeometry(10, 24, 12);
    geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        new Float32Array(geometry.attributes.position!.count * 3),
        3,
      ),
    );
    const dome = new THREE.Mesh(
      geometry,
      // NOT tone-mapped, to match the fog it meets: in the fallback the haze
      // stays on three's stock fog, which blends AFTER tone mapping toward
      // an un-tone-mapped fog colour. A tone-mapped dome met its own fogged
      // geometry 1.3-2.2x off (M3 review, finding 1). The dome's horizon IS
      // the fog colour, so distance dissolves into the sky behind it. Drawn
      // first, never depth-tested, so its size is irrelevant.
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    dome.name = DOME_NAME;
    dome.renderOrder = -1e6;
    dome.frustumCulled = false;
    const hemisphere = new THREE.HemisphereLight();
    this.scene.add(dome, hemisphere);
    return { dome, hemisphere };
  }

  private applyFallback(direction: Vector3Like): void {
    const parts = this.fallback;
    if (parts === undefined) return;
    const sky = fallbackSky(direction, {
      visibilityKm: this.airKm,
      sunIntensity: SUN_INTENSITY,
      exposureCompensationEv: this.exposureEv,
      autoExposureAdaptation: this.adaptation,
    });
    this.sun.color.setRGB(...sky.sun.colour);
    this.sun.intensity = sky.sun.intensity;
    this.applyWeatherLight();
    const veil = this.veil;
    const keep = 1 - (veil?.strength ?? 0);
    this.setFogColour(
      new THREE.Color(
        ...sky.horizon.map((c, i) => c * keep + (veil?.display[i] ?? 0)),
      ),
    );
    // Radiance-coloured, so π turns it into the irradiance three's
    // hemisphere term expects; the zenith's hue is an approximation of the
    // whole sky's (it is a fallback).
    parts.hemisphere.color.setRGB(...sky.zenith);
    parts.hemisphere.groundColor.setRGB(...sky.ground);
    parts.hemisphere.intensity = Math.PI;
    // Horizon at and below the horizon, easing to the zenith overhead.
    const positions = parts.dome.geometry.attributes.position!;
    const colours = parts.dome.geometry.attributes.color!;
    for (let i = 0; i < positions.count; i++) {
      const up = Math.max(0, positions.getY(i) / 10);
      const t = Math.sqrt(up);
      colours.setXYZ(
        i,
        sky.horizon[0] + (sky.zenith[0] - sky.horizon[0]) * t,
        sky.horizon[1] + (sky.zenith[1] - sky.horizon[1]) * t,
        sky.horizon[2] + (sky.zenith[2] - sky.horizon[2]) * t,
      );
    }
    colours.needsUpdate = true;
  }
}
