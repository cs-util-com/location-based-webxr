/**
 * The desktop view's physical sky.
 *
 * WHY THESE TESTS MATTER, AND WHY THEY ARE NOT ABOUT PIXELS. CI's unit stage
 * has no GPU; the look-dev page's smoke owns the pixels. What can go wrong
 * silently HERE is the wiring between the sky and everything that must agree
 * with it: the fog that must be the sky's horizon colour (it was a constant
 * that was wrong at every time of day but one), the sun light that must come
 * from the same model, the haze that must be re-applied to materials built
 * after the sky, the grading that must leave the heat grid alone, and the
 * fallback a device without float render targets gets instead of a black sky.
 */

import * as THREE from "three";
import {
  MAP_LOOK,
  OLD_TOWN_LOOK,
  type MapLook,
} from "gps-plus-slam-app-framework/visualization/atmosphere/map-look";
import { SkyAtmosphereUnsupportedError } from "gps-plus-slam-app-framework/visualization/atmosphere/sky-atmosphere";
import { describe, expect, it } from "vitest";

import {
  AtmosphereRig,
  BUILDING_SKY_LIGHT,
  HAZE_START_RATIO,
  HAZE_VISIBILITY_KM,
  NATURAL_LIGHT_ADAPTATION,
  NATURAL_LIGHT_COMPENSATION_EV,
  NIGHT_FLOOR,
  NIGHT_FLOOR_NAME,
  nightFloorWeight,
  surfaceGainAt,
  CLOUD_COVER,
  CLOUD_SHADOW_LOOKS,
  type CloudShadowSetting,
  CLOUD_WIND_KM_PER_S,
  NOON_SURFACE_GAIN,
  TONE_MAPPING,
  TONE_MAPPING_EXPOSURE,
  type SkyLike,
  HAZE_RIM_INNER_RATIO,
  WEATHER_SKY_LIGHT_NAME,
} from "./atmosphere-rig.js";
import { applyArEnvironment } from "./ar-scene-environment.js";
import { veilDisplayLinear, veilSceneColour } from "./haze-veil.js";
import { DEFAULT_LIGHT_SETTINGS } from "./light-settings.js";
import { lookWeightsAt } from "./look-driver.js";
import { blendLookLight, lookLightSettings } from "./look-light.js";
import { sunDirection, type SunAngles } from "./sun-position.js";
import { blendVeils, veilBlendOf } from "./veil-blend.js";
import { WEATHER_LIGHT } from "./weather-look.js";

/** A sun at an elevation and an azimuth, degrees (the rig does not care how it was chosen). */
const sunAt = (elevationDeg: number, azimuthDeg = 250): SunAngles => ({
  elevationRad: (elevationDeg * Math.PI) / 180,
  azimuthRad: (azimuthDeg * Math.PI) / 180,
});

/** A sky that records what the rig asks of it. */
class StubSky {
  readonly calls: string[] = [];
  sun = new THREE.Vector3(0, 1, 0);
  ev = Number.NaN;
  disposed = false;
  visibilityKm = 60;
  readonly sharedUniforms = {
    atmMieExtinction: { value: 0.05 },
    atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
    atmObserverRadius: { value: 6360.2 },
    atmRadianceToScene: { value: 0.004 },
    atmSkyViewLut: { value: new THREE.Texture() },
  };

  readonly cloudUniforms = {
    atmCloudTexture: { value: new THREE.Texture() },
    atmCloudThreshold: { value: 0.6 },
    atmCloudOffset: { value: new THREE.Vector2(0.1, 0.2) },
    atmCloudRepeat: { value: 1 },
  };
  /** Every drift, as [seconds, km per second], and its direction when given. */
  readonly drifts: (readonly unknown[])[] = [];
  advanceClouds(
    seconds: number,
    windKmPerSecond = 0.012,
    along?: readonly [number, number],
  ): void {
    this.drifts.push(
      along === undefined
        ? [seconds, windKmPerSecond]
        : [seconds, windKmPerSecond, along],
    );
  }

  cloudCover: number | undefined = undefined;
  cloudRepeat = 1;
  /** Every `configure` change, in order. */
  readonly configured: object[] = [];
  /** How often the rig re-read the sky's light (`applySunLight`). */
  syncs = 0;

  configure(change: {
    sunDirection?: { x: number; y: number; z: number };
    cloudCover?: number;
    cloudRepeat?: number;
    visibilityKm?: number;
    skyBalance?: readonly [number, number, number] | null;
  }): void {
    this.calls.push("configure");
    this.configured.push(change);
    if (change.skyBalance !== undefined) this.skyBalance = change.skyBalance;
    if (change.cloudCover !== undefined) this.cloudCover = change.cloudCover;
    if (change.cloudRepeat !== undefined) {
      this.cloudRepeat = change.cloudRepeat;
      this.cloudUniforms.atmCloudRepeat.value = change.cloudRepeat;
    }
    if (change.visibilityKm !== undefined) {
      this.visibilityKm = change.visibilityKm;
    }
    if (change.sunDirection) {
      this.sun
        .set(
          change.sunDirection.x,
          change.sunDirection.y,
          change.sunDirection.z,
        )
        .normalize();
      this.sharedUniforms.atmSunDirection.value.copy(this.sun);
    }
  }

  setExposureCompensation(ev: number): void {
    this.ev = ev;
  }

  /** The framework's default, until the rig hands the sky OsmDemo's own. */
  adaptation = 0.75;
  setAutoExposureAdaptation(adaptation: number): void {
    this.adaptation = adaptation;
  }

  applySunLight(light: THREE.DirectionalLight): void {
    this.syncs++;
    light.color.setRGB(1, 0.8, 0.6);
    // Exposure-dependent, like the real sky: the light holds a COPY.
    light.intensity =
      (3 + this.sun.y) *
      2 ** (this.ev - NATURAL_LIGHT_COMPENSATION_EV) *
      (this.adaptation / NATURAL_LIGHT_ADAPTATION);
  }

  /** The horizon veil the rig set (not a call: a uniform, nothing rebuilt). */
  horizonVeil: { colour: readonly number[]; riseDeg: number } | null = null;
  horizonVeilStrength = 1;
  setHorizonVeil(
    colour: readonly [number, number, number] | null,
    riseDeg = 0,
    strength = 1,
  ): void {
    this.horizonVeil = colour === null ? null : { colour, riseDeg };
    this.horizonVeilStrength = strength;
  }

  /** The sky balance the rig set (a re-bake in the real sky, not a call here). */
  skyBalance: readonly number[] | null = null;
  setSkyBalance(gain: readonly [number, number, number] | null): void {
    this.skyBalance = gain;
  }

  horizonColour(): THREE.Color {
    // Depends on the sun, so a fog colour taken once would go stale.
    return new THREE.Color(0.2, 0.3 + 0.1 * this.sun.y, 0.5);
  }

  skyLight(): THREE.Color {
    return new THREE.Color(0.1, 0.2, 0.4);
  }

  redrawTables(): void {
    this.calls.push("redrawTables");
  }

  dispose(): void {
    this.disposed = true;
  }
}

function rig(
  options: {
    unsupported?: boolean;
    cloudShadow?: CloudShadowSetting;
    hazeAlongView?: boolean;
    tintLights?: (sun: THREE.Color, shade: THREE.Color) => void;
  } = {},
) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x000000, 100, 200);
  const sun = new THREE.DirectionalLight();
  const sky = new StubSky();
  const view = new AtmosphereRig({
    renderer: {} as unknown as THREE.WebGLRenderer,
    scene,
    sun,
    cloudShadow: options.cloudShadow,
    tintLights: options.tintLights,
    ...(options.hazeAlongView === undefined
      ? {}
      : { hazeAlongView: options.hazeAlongView }),
    createSky: () => {
      if (options.unsupported) throw new SkyAtmosphereUnsupportedError();
      return sky as unknown as SkyLike;
    },
  });
  return { view, scene, sun, sky };
}

describe("AtmosphereRig with the physical sky", () => {
  // One sun vector, every consumer: the sky, the light's placement (the
  // caller's), and the haze's lookup.
  it("points the sky at the sun and returns the same unit direction", () => {
    const { view, sky } = rig();
    const angles = sunAt(45, 150);
    const direction = view.setSun(angles);
    const expected = sunDirection(angles);
    expect(direction.x).toBeCloseTo(expected.x, 12);
    expect(direction.y).toBeCloseTo(expected.y, 12);
    expect(sky.sun.y).toBeCloseTo(expected.y, 12);
  });

  // THE FOG FOLLOWS THE SKY (far-field's old check could only confirm a
  // constant was a colour). The horizon changes with the sun, so it is read
  // on every sun change.
  it("takes the fog colour from the sky's horizon at every sun change", () => {
    const { view, scene, sky } = rig();
    view.setSun(sunAt(17, 108));
    const fog = scene.fog as THREE.Fog;
    expect(fog.color.equals(sky.horizonColour())).toBe(true);
    view.setSun(sunAt(55, 180));
    expect(fog.color.equals(sky.horizonColour())).toBe(true);
  });

  // WHY: the view compiles the sky's first draw without drawing it, so the
  // exposure, the sun light and the fog were read from empty tables. The
  // real draw has to come first and every copy has to be read again after.
  it("draws the sky again and re-reads what depends on it", () => {
    const { view, scene, sun, sky } = rig();
    view.setSun(sunAt(55, 180));
    sky.redrawTables = () => {
      sky.horizonColour = () => new THREE.Color(0.9, 0.1, 0.1);
      sky.applySunLight = (light) => {
        light.intensity = 42;
      };
    };
    view.redraw();
    expect(sun.intensity).toBe(42);
    expect((scene.fog as THREE.Fog).color.r).toBeCloseTo(0.9, 6);
  });

  // Why this matters: the sky sets the sun's colour anew at every step, and
  // again when its first tables are drawn. A tint put on from outside would
  // be gone with that first frame.
  it("has the lights tinted each time the sky has set them", () => {
    const sums: number[] = [];
    const { view } = rig({
      tintLights: (sun, shade) => {
        sums.push(shade.r);
        sun.setRGB(1, 0, 0);
        shade.setRGB(9, 9, 9);
      },
    });
    view.setSun(sunAt(55, 180));
    const calls = sums.length;
    view.redraw();
    expect(sums.length).toBeGreaterThan(calls);
    // Never on a colour it has tinted before.
    expect(sums.every((r) => r < 2)).toBe(true);
  });

  it("lights the sun from the sky model", () => {
    const { view, sun, sky } = rig();
    view.setSun(sunAt(55, 180));
    expect(sun.intensity).toBeCloseTo(3 + sky.sun.y, 12);
    expect(sun.color.g).toBeCloseTo(0.8, 12);
  });

  // THE GRADING CONTRACT. Khronos Neutral at exposure 0.5 / 0.6: three's ACES
  // divided the exposure by 0.6 before its curve and Neutral does not, so
  // without the correction the whole frame, the heat grid included, would
  // enter 0.74 EV darker (keeping the heat grid's brightness). The sky's
  // natural light gets its own EV, chosen so the data layer stays the loudest
  // thing on screen at every sun (measured in the e2e suite; see
  // NATURAL_LIGHT_COMPENSATION_EV). Here: the rig hands the sky exactly that
  // EV, and the tone-mapping exposure is untouched by it.
  it("applies the natural-light EV to the sky, leaving the tone mapping alone", () => {
    const { sky } = rig();
    expect(sky.ev).toBe(NATURAL_LIGHT_COMPENSATION_EV);
    // And OsmDemo's own adaptation: the sky's default is the framework's.
    expect(sky.adaptation).toBe(NATURAL_LIGHT_ADAPTATION);
    expect(TONE_MAPPING).toBe(THREE.NeutralToneMapping);
    expect(TONE_MAPPING_EXPOSURE).toBeCloseTo(0.5 / 0.6, 12);
    // A data view: darker than the look-dev page's photographic grading.
    expect(
      2 ** NATURAL_LIGHT_COMPENSATION_EV * TONE_MAPPING_EXPOSURE,
    ).toBeLessThan(1);
  });

  // THE SHIPPED LIGHT DEFAULTS: the gain raised so June noon keeps its
  // approved brightness, the adaptation raised so the 3.6° morning keeps the
  // lit-city floor. Each was measured at every sun point; changing one
  // re-opens that measurement. The sky light was raised from 1.4 to 3 for
  // linear building colours.
  it("ships the owner's light defaults", () => {
    expect(NATURAL_LIGHT_COMPENSATION_EV).toBe(-3.15);
    expect(NATURAL_LIGHT_ADAPTATION).toBe(0.83);
    expect(BUILDING_SKY_LIGHT).toBe(3);
    expect(NOON_SURFACE_GAIN).toEqual({ max: 1.8, fromDeg: 18, fullDeg: 40 });
  });

  // The noon brightening: the building and road colour factor is 1 up to an
  // 18° sun (the boot, mornings, evenings and twilight keep their look),
  // rises linearly, and is x1.8 from 40° up.
  it("brightens the neutral surfaces only at a high sun", () => {
    const at = (deg: number) => surfaceGainAt((deg * Math.PI) / 180);
    expect(at(-6)).toBe(1);
    expect(at(0)).toBe(1);
    expect(at(18)).toBe(1);
    expect(at(29)).toBeCloseTo(1.4, 12);
    expect(at(40)).toBeCloseTo(1.8, 12);
    expect(at(62.5)).toBeCloseTo(1.8, 12);
    expect(at(90)).toBeCloseTo(1.8, 12);
    for (let deg = -10; deg < 90; deg += 0.5) {
      expect(at(deg + 0.5)).toBeGreaterThanOrEqual(at(deg));
    }
    expect(() => surfaceGainAt(Number.NaN)).toThrow(RangeError);
  });

  // The physical sky enables the look-dev page's cloud layer by default.
  it("turns the sky's clouds on", () => {
    const { sky } = rig();
    expect(sky.cloudCover).toBe(CLOUD_COVER);
    expect(CLOUD_COVER).toBeGreaterThan(0);
  });

  // The haze reads the sky's state through its OWN uniforms (it copies them
  // in sync), so a sun change that is not synced leaves every hazed material
  // looking the old way.
  it("syncs the haze after every sun change", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(32, 126));
    expect(view.haze.uniforms.atmSunDirection.value.equals(sky.sun)).toBe(true);
    expect(view.haze.uniforms.atmHazeMode.value).toBe(1);
  });

  // Materials are built long after the sky (buildings, cells, the route):
  // the pre-frame pass is what hazes them. It would also heal a hook a later
  // installer re-assigned (a guard; none does today).
  it("hazes materials added after construction, and heals replaced hooks", () => {
    const { view, scene } = rig();
    const material = new THREE.MeshStandardMaterial();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    view.prepareFrame(new THREE.PerspectiveCamera());
    const hazed = material.onBeforeCompile;
    expect(material.customProgramCacheKey()).toContain("atmosphere-haze");
    material.onBeforeCompile = () => {};
    view.prepareFrame(new THREE.PerspectiveCamera());
    expect(material.onBeforeCompile).not.toBe(hazed);
    expect(material.customProgramCacheKey()).toContain("atmosphere-haze");
  });

  // Why this test matters: the world view draws the city under the globe's
  // haze, which takes the mean air along the line of sight; the city's haze
  // must be built able to (the option is compiled in) yet keep its own look
  // in its own frame, so it starts switched off. Without the option there
  // is no switch at all.
  it("builds the haze able to take the mean air along the view, off", () => {
    const { view } = rig({ hazeAlongView: true });
    expect(view.haze.uniforms.atmHazeAlongView?.value).toBe(0);
    expect("atmHazeAlongView" in rig().view.haze.uniforms).toBe(false);
  });

  it("disposes the sky and the haze", () => {
    const { view, sky } = rig();
    view.dispose();
    expect(sky.disposed).toBe(true);
  });
});

/**
 * WHY THESE MATTER: a lit material without the shadow stands bright in a
 * shadow that covers everything around it, a shadow applied after the haze
 * darkens the haze, and one left on in AR darkens a room with no clouds.
 */
describe("AtmosphereRig's cloud shadows", () => {
  const SHADOW: CloudShadowSetting = { strength: 0.6, cloudRepeat: 4 };
  const eye = new THREE.PerspectiveCamera();
  const meshOf = (material: THREE.Material | THREE.Material[]) =>
    new THREE.Mesh(new THREE.BoxGeometry(), material);
  /** The far woods' stand-ins: their own shader, which asks for both. */
  const standIn = () => {
    const material = new THREE.ShaderMaterial({ lights: true, fog: true });
    material.userData["atmosphereHaze"] = true;
    material.userData["cloudShadow"] = true;
    return material;
  };
  const strengthIn = (material: THREE.Material) => {
    const shader = {
      vertexShader: THREE.ShaderLib.lambert.vertexShader,
      fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
      uniforms: {} as Record<string, THREE.IUniform>,
    };
    material.onBeforeCompile(shader as never, {} as never);
    return shader.uniforms;
  };

  it("reach every lit material, far woods included, before the haze", () => {
    const { view, scene } = rig({ cloudShadow: SHADOW });
    const ground = new THREE.MeshLambertMaterial();
    const water = new THREE.MeshStandardMaterial();
    const building = new THREE.MeshStandardMaterial();
    const woods = standIn();
    scene.add(meshOf([ground, water]), meshOf(building), meshOf(woods));
    view.prepareFrame(eye);
    for (const material of [ground, water, building, woods]) {
      const key = material.customProgramCacheKey();
      expect(key).toContain("cloud-shadow");
      expect(key.indexOf("cloud-shadow")).toBeLessThan(
        key.indexOf("atmosphere-haze"),
      );
    }
  });

  it("patch nothing and drift nothing unless asked for", () => {
    const { view, scene, sky } = rig();
    const ground = new THREE.MeshLambertMaterial();
    scene.add(meshOf(ground));
    view.prepareFrame(eye);
    view.driftClouds(0);
    view.driftClouds(500);
    expect(view.castsCloudShadows).toBe(false);
    expect(ground.customProgramCacheKey()).not.toContain("cloud-shadow");
    expect(sky.drifts).toEqual([]);
    expect(sky.cloudRepeat).toBe(1);
  });

  // WHY: at their full size the clouds' edges spread over hundreds of
  // metres, so from near the ground a shadow was only a veil. Sky and shadow
  // must shrink together, or the shadow no longer fits the cloud above it.
  it("shrink the clouds that cast them, in the sky and on the ground", () => {
    const { view, scene, sky } = rig({ cloudShadow: SHADOW });
    view.setSun(sunAt(32));
    const ground = new THREE.MeshLambertMaterial();
    scene.add(meshOf(ground));
    view.prepareFrame(eye);
    expect(sky.cloudRepeat).toBe(4);
    expect(strengthIn(ground)["atmShadowCloudRepeat"]!.value).toBe(4);
  });

  // WHY: a strength over 1 would make the sun negative, a broken repeat
  // would throw while the page starts, and equal looks would be one link
  // too many.
  it("come in three looks that differ and can be drawn", () => {
    const looks = Object.values(CLOUD_SHADOW_LOOKS);
    for (const look of looks) {
      expect(look.strength).toBeGreaterThan(0);
      expect(look.strength).toBeLessThanOrEqual(1);
      expect(Number.isInteger(look.cloudRepeat)).toBe(true);
      expect(look.cloudRepeat).toBeGreaterThan(1);
    }
    expect(new Set(looks.map((look) => JSON.stringify(look))).size).toBe(3);
  });

  it("fall from the sky's own clouds, at the strength times the share", () => {
    const { view, scene, sky } = rig({ cloudShadow: SHADOW });
    view.setSun(sunAt(32));
    const ground = new THREE.MeshLambertMaterial();
    scene.add(meshOf(ground));
    view.prepareFrame(eye);
    const uniforms = strengthIn(ground);
    expect(uniforms["atmShadowCloudOffset"]!.value).toBe(
      sky.cloudUniforms.atmCloudOffset.value,
    );
    expect(uniforms["atmShadowCloudThreshold"]!.value).toBe(0.6);
    expect(uniforms["atmShadowCloudStrength"]!.value).toBe(0.6);
    view.setCloudShadowShare(0.5);
    expect(uniforms["atmShadowCloudStrength"]!.value).toBeCloseTo(0.3, 12);
  });

  it("are off in AR and back after it", () => {
    const { view, scene } = rig({ cloudShadow: SHADOW });
    const ground = new THREE.MeshLambertMaterial();
    scene.add(meshOf(ground));
    view.prepareFrame(eye);
    const uniforms = strengthIn(ground);
    view.setCloudShadows(false);
    expect(uniforms["atmShadowCloudOn"]!.value).toBe(0);
    expect(view.castsCloudShadows).toBe(false);
    view.setCloudShadows(true);
    expect(uniforms["atmShadowCloudOn"]!.value).toBe(1);
  });

  it("drift by the time between frames, never by a long pause", () => {
    const { view, sky } = rig({ cloudShadow: SHADOW });
    view.driftClouds(1000);
    view.driftClouds(1100);
    view.driftClouds(61_100);
    expect(sky.drifts).toEqual([
      [0.1, CLOUD_WIND_KM_PER_S],
      [1, CLOUD_WIND_KM_PER_S],
    ]);
  });

  it("need the physical sky: the fallback's has no clouds", () => {
    const { view } = rig({ unsupported: true, cloudShadow: SHADOW });
    expect(view.castsCloudShadows).toBe(false);
  });
});

describe("AtmosphereRig.setExposure (light dialog)", () => {
  // WHY (cold review H1): the sun light, the fog colour and the haze hold
  // COPIES of the sky's exposure; changing the EV or the adaptation on the
  // sky alone would leave the main light at the old exposure until the sun
  // moved. The rig re-syncs every copy.
  it("reaches the sky and every copy of its exposure", () => {
    const { view, sun, sky } = rig();
    view.setSun(sunAt(55, 180));
    const before = sun.intensity;
    view.setExposure({
      ev: NATURAL_LIGHT_COMPENSATION_EV + 1,
      adaptation: 0.6,
    });
    expect(sky.ev).toBe(NATURAL_LIGHT_COMPENSATION_EV + 1);
    expect(sky.adaptation).toBe(0.6);
    expect(sun.intensity).toBeCloseTo(
      before * 2 * (0.6 / NATURAL_LIGHT_ADAPTATION),
      12,
    );
  });

  it("before any sun, sets the sky and syncs with the first sun", () => {
    const { view, sun, sky } = rig();
    view.setExposure({ ev: -2, adaptation: NATURAL_LIGHT_ADAPTATION });
    expect(sky.ev).toBe(-2);
    view.setSun(sunAt(55, 180));
    expect(sun.intensity).toBeCloseTo(
      (3 + sky.sun.y) * 2 ** (-2 - NATURAL_LIGHT_COMPENSATION_EV),
      12,
    );
  });

  // WHY: on the fallback the same sliders must do the same thing.
  it("brightens the fallback's sun by the EV", () => {
    const { view, sun } = rig({ unsupported: true });
    view.setSun(sunAt(55, 180));
    const before = sun.intensity;
    view.setExposure({
      ev: NATURAL_LIGHT_COMPENSATION_EV + 1,
      adaptation: NATURAL_LIGHT_ADAPTATION,
    });
    expect(sun.intensity).toBeCloseTo(before * 2, 9);
  });

  it("refuses a value it cannot use, changing nothing", () => {
    const { view, sky } = rig();
    expect(() =>
      view.setExposure({ ev: Number.NaN, adaptation: 0.75 }),
    ).toThrow(RangeError);
    expect(() => view.setExposure({ ev: -2, adaptation: 2 })).toThrow(
      RangeError,
    );
    expect(sky.ev).toBe(NATURAL_LIGHT_COMPENSATION_EV);
    expect(sky.adaptation).toBe(NATURAL_LIGHT_ADAPTATION);
  });
});

describe("AtmosphereRig.setHaze (light dialog, haze inside the city)", () => {
  // WHY: the shipped look must not move. The sky is built at today's
  // visibility and the haze starts at today's share of the draw distance
  // until the dialog says otherwise.
  it("starts at today's haze", () => {
    let built: number | undefined;
    const view = new AtmosphereRig({
      renderer: {} as unknown as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      sun: new THREE.DirectionalLight(),
      createSky: (o) => {
        built = o.visibilityKm;
        return new StubSky() as unknown as SkyLike;
      },
    });
    expect(built).toBe(HAZE_VISIBILITY_KM);
    expect(view.hazeStartRatio).toBe(HAZE_START_RATIO);
  });

  // WHY: the visibility is the AIR's, so the sky and the haze on the city
  // must change together (the rig's one invariant); a haze-only change would
  // fade the city toward a sky drawn for other air.
  it("moves the sky's visibility and the haze on the city together", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    const before = view.haze.uniforms.atmHazeExtinction.value.x;
    view.setHaze({ visibilityKm: 15, startRatio: 0.2 });
    expect(sky.visibilityKm).toBe(15);
    expect(view.haze.uniforms.atmHazeExtinction.value.x).toBeGreaterThan(
      before * 2,
    );
    expect(view.hazeStartRatio).toBe(0.2);
  });

  // WHY: every dialog change re-applies all settings; a visibility that did
  // not change must not rebuild the sky's tables on every exposure drag.
  it("leaves the sky alone when the visibility is unchanged", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setHaze({ visibilityKm: 15, startRatio: 0.66 });
    const calls = sky.calls.length;
    view.setHaze({ visibilityKm: 15, startRatio: 0.3 });
    expect(sky.calls.length).toBe(calls);
    expect(view.hazeStartRatio).toBe(0.3);
  });

  it("refuses a value it cannot use, changing nothing", () => {
    const { view, sky } = rig();
    for (const bad of [
      { visibilityKm: 0, startRatio: 0.5 },
      { visibilityKm: Number.NaN, startRatio: 0.5 },
      { visibilityKm: 20, startRatio: 1 },
      { visibilityKm: 20, startRatio: -0.1 },
    ]) {
      expect(() => view.setHaze(bad)).toThrow(RangeError);
    }
    expect(sky.visibilityKm).toBe(60);
    expect(view.hazeStartRatio).toBe(HAZE_START_RATIO);
  });

  // WHY: on the fallback the same slider must reach the fallback's colours.
  it("re-derives the fallback's horizon from the new visibility", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(25, 200));
    const before = (scene.fog as THREE.Fog).color.clone();
    view.setHaze({ visibilityKm: 9, startRatio: HAZE_START_RATIO });
    expect((scene.fog as THREE.Fog).color.equals(before)).toBe(false);
  });
});

describe("AtmosphereRig on a device without float render targets", () => {
  // The fallback must LIGHT the scene and colour the fog; a black sky, or an
  // exception that takes the whole view with it, is the failure it replaces.
  it("falls back to CPU colours, a sky dome and a hemisphere light", () => {
    const { view, scene, sun } = rig({ unsupported: true });
    expect(view.usingFallback).toBe(true);
    view.setSun(sunAt(55, 180));
    const hemisphere = scene.children.find(
      (c) => c instanceof THREE.HemisphereLight,
    );
    expect(hemisphere).toBeDefined();
    const fog = scene.fog as THREE.Fog;
    expect(fog.color.b).toBeGreaterThan(0);
    expect(sun.intensity).toBeGreaterThan(0);
    // A noon-ish sky is blue at the top of the dome.
    const dome = scene.getObjectByName("fallback-sky-dome") as THREE.Mesh;
    expect(dome).toBeDefined();
    expect(dome.frustumCulled).toBe(false);
    // No LUT exists, so the haze stays on three's stock fog.
    expect(view.haze.uniforms.atmHazeMode.value).toBe(0);
  });

  it("keeps the dome on the camera, so it never clips", () => {
    const { view, scene } = rig({ unsupported: true });
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(120, 40, -300);
    view.prepareFrame(camera);
    const dome = scene.getObjectByName("fallback-sky-dome") as THREE.Mesh;
    expect(dome.position.equals(camera.position)).toBe(true);
  });

  it("removes what it added on dispose", () => {
    const { view, scene } = rig({ unsupported: true });
    view.dispose();
    expect(scene.getObjectByName("fallback-sky-dome")).toBeUndefined();
    expect(scene.children.some((c) => c instanceof THREE.HemisphereLight)).toBe(
      false,
    );
  });

  // Only the missing capability selects the fallback; any other failure is a
  // defect and must surface.
  it("does not swallow other construction errors", () => {
    expect(
      () =>
        new AtmosphereRig({
          renderer: {} as unknown as THREE.WebGLRenderer,
          scene: new THREE.Scene(),
          sun: new THREE.DirectionalLight(),
          createSky: () => {
            throw new TypeError("boom");
          },
        }),
    ).toThrow(TypeError);
  });
});

describe("AtmosphereRig, M3 review fixes", () => {
  // FINDING 1. three's stock fog blends AFTER tone mapping, in display
  // space, toward an un-tone-mapped fog colour; the fallback's haze stays on
  // that stock fog. A tone-mapped dome therefore met its own fogged geometry
  // at a different brightness (1.3-2.2x off, measured). The dome must skip
  // tone mapping too, and its horizon must BE the fog colour.
  it("grades the fallback dome like the fog it meets", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(45, 150));
    const dome = scene.getObjectByName("fallback-sky-dome") as THREE.Mesh<
      THREE.SphereGeometry,
      THREE.MeshBasicMaterial
    >;
    expect(dome.material.toneMapped).toBe(false);
    const positions = dome.geometry.attributes.position!;
    const colours = dome.geometry.attributes.color!;
    const fog = (scene.fog as THREE.Fog).color;
    for (let i = 0; i < positions.count; i++) {
      if (positions.getY(i) > 0) continue; // at and below the horizon
      expect(colours.getX(i)).toBeCloseTo(fog.r, 6);
      expect(colours.getY(i)).toBeCloseTo(fog.g, 6);
      expect(colours.getZ(i)).toBeCloseTo(fog.b, 6);
    }
  });

  // FINDING 5. A context restore rebuilds the sky and re-measures its
  // exposure, but the sun light, the fog colour and the haze hold COPIES of
  // exposure-dependent values; they must be re-read after the rebuild, not
  // only at the next sun change.
  it("re-syncs the sun light, fog and haze after a WebGL context restore", () => {
    const canvas = new EventTarget();
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x000000, 100, 200);
    const sun = new THREE.DirectionalLight();
    const sky = new StubSky();
    const view = new AtmosphereRig({
      renderer: { domElement: canvas } as unknown as THREE.WebGLRenderer,
      scene,
      sun,
      createSky: () => sky as unknown as SkyLike,
    });
    view.setSun(sunAt(55, 180));
    // The rebuild changed what the sky reports.
    sky.sharedUniforms.atmRadianceToScene.value = 0.02;
    sky.horizonColour = () => new THREE.Color(0.9, 0.1, 0.1);
    sky.applySunLight = (light) => {
      light.intensity = 42;
    };
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(sun.intensity).toBe(42);
    expect(scene.fog.color.r).toBeCloseTo(0.9, 6);
    expect(view.haze.uniforms.atmRadianceToScene.value).toBeCloseTo(0.02, 12);
    view.dispose();
    sky.applySunLight = (light) => {
      light.intensity = 7;
    };
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(sun.intensity).toBe(42);
  });
});

describe("AtmosphereRig night floor (r1155, owner: Nachts Grundhelligkeit)", () => {
  // WHY: below about -6 deg the physical sky's environment goes to nothing and
  // the city went black. The owner wants it still clearly night, but the
  // buildings, trees and roads just distinguishable. A faint, cool ambient
  // light that fades in only after civil twilight is that floor. It must not
  // touch the day or the twilight looks the DEC-R4-5 sweep approved, so the
  // weight is pinned to exactly 0 above the ramp.
  const floorOf = (scene: THREE.Scene) =>
    scene.getObjectByName(NIGHT_FLOOR_NAME) as THREE.AmbientLight | undefined;

  it("fades in only after civil twilight, full from the ramp's end down", () => {
    const at = (deg: number) => nightFloorWeight((deg * Math.PI) / 180);
    expect(at(30)).toBe(0);
    expect(at(0)).toBe(0);
    expect(at(-2.9)).toBe(0);
    expect(at(NIGHT_FLOOR.fromDeg)).toBe(0);
    expect(at((NIGHT_FLOOR.fromDeg + NIGHT_FLOOR.fullDeg) / 2)).toBeCloseTo(
      0.5,
      12,
    );
    expect(at(NIGHT_FLOOR.fullDeg)).toBe(1);
    expect(at(-30)).toBe(1);
    expect(at(-90)).toBe(1);
    expect(() => nightFloorWeight(Number.NaN)).toThrow(RangeError);
  });

  it("adds one cool ambient light, off by day, at the floor at night", () => {
    const { view, scene } = rig();
    const floor = floorOf(scene);
    expect(floor).toBeInstanceOf(THREE.AmbientLight);
    view.setSun(sunAt(45));
    expect(floor!.intensity).toBe(0);
    view.setSun(sunAt(-2.9));
    expect(floor!.intensity).toBe(0);
    view.setSun(sunAt(-30));
    expect(floor!.intensity).toBeCloseTo(NIGHT_FLOOR.intensity, 12);
    expect(NIGHT_FLOOR.intensity).toBeGreaterThan(0);
    // Cool: moonlight and city glow read blue, never warm like the sun.
    expect(floor!.color.b).toBeGreaterThan(floor!.color.r);
    expect(
      scene.children.filter((c) => c.name === NIGHT_FLOOR_NAME),
    ).toHaveLength(1);
  });

  // The light dialog's exposure must not move the floor: it is a fixed
  // display-level light, not a copy of the sky's exposure.
  it("keeps the floor through an exposure change", () => {
    const { view, scene } = rig();
    view.setSun(sunAt(-30));
    view.setExposure({ ev: -1, adaptation: 0.5 });
    expect(floorOf(scene)!.intensity).toBeCloseTo(NIGHT_FLOOR.intensity, 12);
  });

  it("lights the fallback's night the same way", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(-30));
    expect(floorOf(scene)!.intensity).toBeCloseTo(NIGHT_FLOOR.intensity, 12);
    view.setSun(sunAt(20));
    expect(floorOf(scene)!.intensity).toBe(0);
  });

  it("removes the floor on dispose, on both paths", () => {
    for (const unsupported of [false, true]) {
      const { view, scene } = rig({ unsupported });
      view.dispose();
      expect(floorOf(scene)).toBeUndefined();
    }
  });
});

describe("AtmosphereRig.setHazeVeil (city look, a bright bluish veil)", () => {
  // WHY: the shipped look must not move: until the dialog sets a veil, the
  // haze takes the sky's colour, exactly as before.
  it("starts with no veil", () => {
    const { view } = rig();
    expect(view.haze.veil).toBeNull();
    expect(view.haze.uniforms.atmHazeVeilOn.value).toBe(0);
  });

  // WHY: the veil is a colour on SCREEN; the haze blends before tone
  // mapping, so the rig hands it the scene colour that shows it at the
  // renderer's exposure. Uniforms only: the sky is neither rebuilt nor
  // re-read, and the fog object (which AR swaps for its own) is untouched.
  it("sets the haze colour, and touches neither the sky nor the fog", () => {
    const { view, sky, scene } = rig();
    view.setSun(sunAt(25, 200));
    const calls = sky.calls.length;
    const fog = (scene.fog as THREE.Fog).color.clone();
    const veil = { lightness: 80, tint: -4 };
    view.setHazeVeil(veil);
    expect(view.haze.veil).toEqual(
      veilSceneColour(veil, TONE_MAPPING_EXPOSURE),
    );
    expect(sky.calls.length).toBe(calls);
    expect((scene.fog as THREE.Fog).color.equals(fog)).toBe(true);
    view.setHazeVeil(null);
    expect(view.haze.veil).toBeNull();
  });

  // WHY: a sun move or an exposure change re-syncs the haze from the sky;
  // the veil is the dialog's and must survive both.
  it("keeps the veil through a sun move and an exposure change", () => {
    const { view } = rig();
    view.setSun(sunAt(25, 200));
    view.setHazeVeil({ lightness: 75, tint: -6 });
    const set = view.haze.veil;
    view.setSun(sunAt(40, 180));
    view.setExposure({ ev: -2, adaptation: 0.8 });
    expect(view.haze.veil).toEqual(set);
  });

  // WHY: on the fallback the haze is three's stock fog, whose colour is the
  // scene fog's; the veil must reach it there, and leave it for the
  // fallback's horizon again when cleared.
  it("colours the fallback's fog, and gives it back to the horizon", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(25, 200));
    const horizon = (scene.fog as THREE.Fog).color.clone();
    const veil = { lightness: 80, tint: -4 };
    view.setHazeVeil(veil);
    const fog = (scene.fog as THREE.Fog).color;
    const want = veilDisplayLinear(veil);
    expect([fog.r, fog.g, fog.b]).toEqual([...want]);
    view.setHazeVeil(null);
    expect((scene.fog as THREE.Fog).color.equals(horizon)).toBe(true);
  });

  // WHY: the rise reaches the sky last, after the haze and the veil were
  // set; a rise the sky refuses must be refused before any of it changes.
  it("refuses a rise that is not a number in 0..90, changing nothing", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setHazeVeil({ lightness: 70, tint: -4, riseDeg: 3 });
    const set = view.haze.veil;
    const skyVeil = sky.horizonVeil;
    for (const riseDeg of [Number.NaN, -1, 91, Number.POSITIVE_INFINITY]) {
      expect(() =>
        view.setHazeVeil({ lightness: 80, tint: -6, riseDeg }),
      ).toThrow(RangeError);
      expect(view.haze.veil).toEqual(set);
      expect(sky.horizonVeil).toEqual(skyVeil);
    }
  });

  it("refuses a veil it cannot show, changing nothing", () => {
    const { view } = rig();
    view.setHazeVeil({ lightness: 70, tint: -4 });
    const set = view.haze.veil;
    expect(() => view.setHazeVeil({ lightness: 99, tint: -4 })).toThrow(
      RangeError,
    );
    expect(view.haze.veil).toEqual(set);
  });
});

describe("AtmosphereRig: the veil up the sky and at the ground's rim", () => {
  // WHY: a far tower stands before the sky above the horizon, where the veil
  // has already fallen off. The haze must fall off by the very same rise, or
  // the tower stands near white before a dark sky.
  it("hands the haze the rise it hands the sky", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setHazeVeil({ lightness: 72, tint: -4, riseDeg: 3 });
    expect(sky.horizonVeil?.riseDeg).toBe(3);
    expect(view.haze.uniforms.atmHazeVeilRise.value).toBeCloseTo(
      Math.sin((3 * Math.PI) / 180),
      12,
    );
  });

  // WHY: the far ground is hazed toward the veil; the sky right above it
  // must take the same colour at the horizon, or the two meet in a step.
  // The sky gets the very scene colour the haze gets, and the veil's rise.
  it("hands the sky the haze's veil colour and the rise, and takes it off with the veil", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setHazeVeil({ lightness: 72, tint: -4, riseDeg: 3 });
    expect(sky.horizonVeil).toEqual({
      colour: veilSceneColour(
        { lightness: 72, tint: -4 },
        TONE_MAPPING_EXPOSURE,
      ),
      riseDeg: 3,
    });
    view.setHazeVeil({ lightness: 72, tint: -4 });
    expect(sky.horizonVeil?.riseDeg).toBe(0);
    view.setHazeVeil(null);
    expect(sky.horizonVeil).toBeNull();
  });

  // WHY: the ground is a tile of a few km and stops; with a veil on, its
  // edge must vanish into the veil like the horizon does. Scoped to the
  // veil, so the shipped look (no veil) keeps its haze exactly.
  it("hazes the ground's rim fully while a veil is on, and only then", () => {
    const { view } = rig();
    view.setSun(sunAt(25, 200));
    view.setGroundRim({ x: 100, z: -50 }, 2400);
    expect(view.haze.rim).toBeNull();
    view.setHazeVeil({ lightness: 72, tint: -4 });
    expect(view.haze.rim).toEqual({
      centre: { x: 100, z: -50 },
      innerM: 2400 * HAZE_RIM_INNER_RATIO,
      outerM: 2400,
      strength: 1,
    });
    view.setGroundRim({ x: 0, z: 0 }, 2400);
    expect(view.haze.rim?.centre).toEqual({ x: 0, z: 0 });
    view.setHazeVeil(null);
    expect(view.haze.rim).toBeNull();
  });

  it("refuses a ground extent that is not positive, changing nothing", () => {
    const { view } = rig();
    view.setHazeVeil({ lightness: 72, tint: -4 });
    view.setGroundRim({ x: 0, z: 0 }, 2400);
    expect(() => view.setGroundRim({ x: 0, z: 0 }, 0)).toThrow(RangeError);
    expect(() => view.setGroundRim({ x: Number.NaN, z: 0 }, 2400)).toThrow(
      RangeError,
    );
    expect(view.haze.rim?.outerM).toBe(2400);
  });
});

describe("AtmosphereRig.setVeilBlend (a veil at a strength)", () => {
  const full = veilBlendOf({ lightness: 72, tint: -4, riseDeg: 3 }, 1)!;
  const half = blendVeils([null, full], [0.5, 0.5])!;

  // WHY: a blend of looks draws a veil at a strength; the haze, the sky's
  // horizon and the ground's rim must all take the SAME strength, or the
  // ground's edge and the horizon fade in at different rates.
  it("hands the haze, the sky and the rim one strength", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setGroundRim({ x: 0, z: 0 }, 2400);
    view.setVeilBlend(half);
    expect(view.haze.veil).toEqual(half.colour);
    expect(view.haze.veilStrength).toBe(0.5);
    expect(sky.horizonVeil).toEqual({ colour: half.colour, riseDeg: 3 });
    expect(sky.horizonVeilStrength).toBe(0.5);
    expect(view.haze.rim?.strength).toBe(0.5);
  });

  // WHY: on the fallback the veil is the fog colour; at a strength it must
  // keep the horizon's share, so a half veil is the mean, not a dark veil.
  it("mixes the fallback's fog with the horizon by the strength", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(25, 200));
    const horizon = (scene.fog as THREE.Fog).color.clone();
    view.setVeilBlend(half);
    const fog = (scene.fog as THREE.Fog).color;
    const want = horizon
      .toArray()
      .map((c, i) => c * 0.5 + (half.display[i] ?? 0));
    fog.toArray().forEach((c, i) => expect(c).toBeCloseTo(want[i] ?? 0, 6));
  });
});

describe("AtmosphereRig.setLight (one combined update)", () => {
  const light = (visibilityKm: number) => ({
    exposure: { ev: -2.5, adaptation: 0.8 },
    haze: { visibilityKm, startRatio: 0.5 },
    veil: veilBlendOf({ lightness: 72, tint: -4 }, TONE_MAPPING_EXPOSURE),
    skyBalance: [0.9, 1, 1.1] as const,
  });

  // WHY: each setter configured or re-synced the sky on its own, so a step
  // that moves the visibility AND the balance cost two rebuilds or a rebuild
  // and a bake; the combined update configures once and re-reads the sky's
  // copies once (one rebuild per update).
  it("configures the sky once and re-reads it once", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    const configures = sky.calls.length;
    const syncs = sky.syncs;
    view.setLight(light(30));
    expect(sky.calls.length - configures).toBe(1);
    expect(sky.configured.at(-1)).toEqual({
      visibilityKm: 30,
      skyBalance: [0.9, 1, 1.1],
    });
    expect(sky.syncs - syncs).toBe(1);
    expect(sky.ev).toBe(-2.5);
    expect(view.hazeStartRatio).toBe(0.5);
    expect(view.haze.skyBalance).toEqual([0.9, 1, 1.1]);
    expect(view.haze.veil).toEqual(light(30).veil?.colour);
    // An unchanged visibility is not sent (it would rebuild every table).
    view.setLight(light(30));
    expect(sky.configured.at(-1)).toEqual({ skyBalance: [0.9, 1, 1.1] });
  });

  // WHY: a bad value must not half-apply (a new exposure with the old haze
  // would show a look nobody chose).
  it("refuses any bad value before anything changes", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(25, 200));
    view.setLight(light(30));
    const calls = sky.calls.length;
    const bad = [
      { ...light(30), exposure: { ev: Number.NaN, adaptation: 0.8 } },
      { ...light(30), haze: { visibilityKm: -1, startRatio: 0.5 } },
      { ...light(20), skyBalance: [1, Number.NaN, 1] as const },
      { ...light(20), veil: { ...light(20).veil!, strength: 2 } },
      // Checked with the strength, before the sky is configured.
      {
        ...light(20),
        veil: { ...light(20).veil!, colour: [0.1, Number.NaN, 0.1] as const },
      },
      {
        ...light(20),
        veil: { ...light(20).veil!, colour: [-1, 0, 0] as const },
      },
      { ...light(20), veil: { ...light(20).veil!, riseDeg: -1 } },
    ];
    for (const setting of bad) {
      expect(() => view.setLight(setting)).toThrow(RangeError);
      expect(sky.calls.length).toBe(calls);
      expect(sky.ev).toBe(-2.5);
      expect(sky.visibilityKm).toBe(30);
    }
  });
});

describe("AtmosphereRig.setLight with a sun (the sun step)", () => {
  const light = {
    exposure: { ev: -1.5, adaptation: 0.8 },
    haze: { visibilityKm: 45, startRatio: 0.5 },
    veil: veilBlendOf({ lightness: 65, tint: 22 }, TONE_MAPPING_EXPOSURE),
    skyBalance: [0.8, 1, 1.2] as const,
  };

  // WHY: on the measured phone a separate `setSun` after the light update
  // cost a second rebuild and bake (about 17 + 31 ms against a 50 ms
  // budget); with the sun inside the same `configure` a time-of-day step is
  // one rebuild, one bake and one re-read of the sky's copies.
  it("configures the sky once and re-reads it once per sun step", () => {
    const { view, sky, scene } = rig();
    view.setSun(sunAt(25, 200));
    for (const elevation of [8, 4, 0, -3]) {
      const configures = sky.configured.length;
      const syncs = sky.syncs;
      const direction = view.setLight(light, sunAt(elevation, 260));
      expect(sky.configured.length - configures).toBe(1);
      expect(sky.syncs - syncs).toBe(1);
      expect(direction).toEqual(sunDirection(sunAt(elevation, 260)));
      expect(sky.configured.at(-1)).toMatchObject({
        sunDirection: direction,
        skyBalance: [0.8, 1, 1.2],
      });
      const floor = scene.getObjectByName(NIGHT_FLOOR_NAME) as THREE.Light;
      expect(floor.intensity).toBeCloseTo(
        NIGHT_FLOOR.intensity *
          nightFloorWeight(sunAt(elevation, 260).elevationRad),
        12,
      );
    }
    // Without a sun nothing about the sun is sent.
    expect(view.setLight(light)).toBeUndefined();
    expect(sky.configured.at(-1)).not.toHaveProperty("sunDirection");
  });

  // WHY: a visibility change rebuilds every sky table (31 ms on the
  // measured phone against 17 for the sun alone). Inside the day to golden
  // hour blend the looks' visibilities differ (45 and 60 km), so a sun step
  // must reach the sky as the sun alone while the blended visibility rounds
  // to the same kilometre.
  it("takes a sun step inside a golden hour blend as the sun alone", () => {
    const { view, sky } = rig();
    const perLook = lookLightSettings(
      DEFAULT_LIGHT_SETTINGS,
      DEFAULT_LIGHT_SETTINGS,
      new Set(),
    );
    const stepAt = (elevation: number) =>
      view.setLight(
        blendLookLight(perLook, lookWeightsAt(elevation, false)).light,
        sunAt(elevation, 260),
      );
    stepAt(7.4);
    expect(sky.configured.at(-1)).toHaveProperty("visibilityKm");
    // The view reads it to tell a sun-only step from one with every table.
    expect(view.hazeVisibilityKm).toBe(sky.visibilityKm);
    stepAt(7.39);
    expect(sky.configured.at(-1)).toHaveProperty("sunDirection");
    expect(sky.configured.at(-1)).not.toHaveProperty("visibilityKm");
  });

  // WHY: on the fallback the step must re-derive the fog and lights from
  // the NEW sun, not the previous one.
  it("re-derives the fallback from the new sun", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(40, 200));
    const high = (scene.fog as THREE.Fog).color.clone();
    view.setLight(light, sunAt(-4, 260));
    const low = (scene.fog as THREE.Fog).color;
    expect(low.equals(high)).toBe(false);
    const again = rig({ unsupported: true });
    again.view.setLight(light);
    again.view.setSun(sunAt(-4, 260));
    expect(low.toArray()).toEqual(
      (again.scene.fog as THREE.Fog).color.toArray(),
    );
  });
});

describe("AtmosphereRig.setLight with a map look (the painted light)", () => {
  const light = blendLookLight(
    lookLightSettings(
      DEFAULT_LIGHT_SETTINGS,
      DEFAULT_LIGHT_SETTINGS,
      new Set(),
    ),
    [1, 0, 0, 0],
  ).light;
  const painted = (weight: number, densityScale = 0) => ({
    ...light,
    mapLook: { weight, densityScale },
  });
  const hemispheres = (scene: THREE.Scene) =>
    scene.children.filter(
      (c): c is THREE.HemisphereLight => c instanceof THREE.HemisphereLight,
    );
  const extinction = (view: AtmosphereRig) =>
    (
      view.haze as unknown as {
        uniforms: { atmHazeExtinction: { value: THREE.Vector3 } };
      }
    ).uniforms.atmHazeExtinction.value.clone();

  // WHY: a light joining the scene recompiles every lit material, so a view
  // that never draws a map look must never get one, and a look that
  // comes and goes at dusk must not add and remove it each evening.
  it("adds one fill at first use, keeps it dark after, and none before", () => {
    const { view, scene } = rig();
    view.setLight(light, sunAt(30));
    view.setLight(painted(0, 1), sunAt(30));
    expect(hemispheres(scene)).toHaveLength(0);
    view.setLight(painted(1));
    expect(hemispheres(scene)).toHaveLength(1);
    view.setLight(light);
    expect(hemispheres(scene)).toHaveLength(1);
    expect(hemispheres(scene)[0]!.intensity).toBe(0);
    view.setLight(painted(0.5));
    expect(hemispheres(scene)).toHaveLength(1);
    view.dispose();
    expect(hemispheres(scene)).toHaveLength(0);
  });

  // WHY: the fill stands for the sky's share of the same daylight. One that
  // kept its value when the sun's intensity moved would light the ground on
  // its own at dusk.
  it("holds the fill at the sun's intensity times the ratio and the weight", () => {
    const { view, scene, sun } = rig();
    const ratio = MAP_LOOK.fill.sunRatio;
    view.setLight(painted(1), sunAt(40));
    const [fill] = hemispheres(scene);
    expect(fill!.intensity).toBeCloseTo(sun.intensity * ratio, 12);
    view.setSun(sunAt(5));
    expect(fill!.intensity).toBeCloseTo(sun.intensity * ratio, 12);
    view.setExposure({ ev: -1, adaptation: 0.8 });
    expect(fill!.intensity).toBeCloseTo(sun.intensity * ratio, 12);
    view.setLight(painted(0.25));
    expect(fill!.intensity).toBeCloseTo(sun.intensity * ratio * 0.25, 12);
  });

  // WHY: the fill is set again at every re-sync, long after the light was
  // given; a rig that kept only the weight would fall back to the default
  // look's fill with the next sun step.
  it("keeps the given look's fill through a sun step", () => {
    const { view, scene, sun } = rig();
    view.setLight(
      {
        ...light,
        mapLook: { weight: 1, densityScale: 0, look: OLD_TOWN_LOOK },
      },
      sunAt(40),
    );
    view.setSun(sunAt(20));
    const [fill] = hemispheres(scene);
    expect(fill!.color.getHex()).toBe(OLD_TOWN_LOOK.fill.skyColour);
    expect(fill!.intensity).toBeCloseTo(
      sun.intensity * OLD_TOWN_LOOK.fill.sunRatio,
      12,
    );
    view.setLight(painted(1));
    expect(fill!.color.getHex()).toBe(MAP_LOOK.fill.skyColour);
  });

  // WHY: the fill is set last, after the haze, the exposure and the sky. A
  // look refused only there leaves the light half changed, and a look kept
  // after its refusal would throw again at every later sun step. The fallback
  // sets no fill, so there it would not be refused at all.
  it.each([false, true])(
    "refuses a look it cannot draw before anything changes (fallback: %s)",
    (unsupported) => {
      const { view, scene, sun } = rig({ unsupported });
      view.setLight(light, sunAt(30));
      const haze = extinction(view).toArray();
      const lamps = hemispheres(scene).length;
      const bad: MapLook = {
        ...OLD_TOWN_LOOK,
        fill: { ...OLD_TOWN_LOOK.fill, sunRatio: -1 },
      };
      const before = sun.intensity;
      expect(() =>
        view.setLight({
          ...light,
          exposure: { ev: light.exposure.ev - 3, adaptation: 0.5 },
          mapLook: { weight: 1, densityScale: 0, look: bad },
        }),
      ).toThrow(RangeError);
      expect(extinction(view).toArray()).toEqual(haze);
      expect(hemispheres(scene)).toHaveLength(lamps);
      expect(sun.intensity).toBe(before);
      view.setSun(sunAt(30));
      expect(sun.intensity).toBe(before);
    },
  );

  // WHY: the fallback sky brings its own hemisphere; a second one would
  // light the scene twice.
  it("adds no fill on the fallback, whose own hemisphere stays the one", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setLight(light, sunAt(30));
    const before = hemispheres(scene)[0]!.intensity;
    view.setLight(painted(1));
    expect(hemispheres(scene)).toHaveLength(1);
    expect(hemispheres(scene)[0]!.intensity).toBe(before);
    view.dispose();
    expect(hemispheres(scene)).toHaveLength(0);
  });

  // WHY: the scale is the painted light's alone; left behind, every other
  // scheme would lose its distance haze after one look at painted.
  it("scales the haze's extinction, and gives it back without a map look", () => {
    const { view } = rig();
    view.setLight(light, sunAt(30));
    const today = extinction(view);
    expect(today.length()).toBeGreaterThan(0);
    view.setLight(painted(0.25, 0.5));
    expect(extinction(view).x).toBeCloseTo(today.x / 2, 15);
    view.setLight(painted(1, 0));
    expect(extinction(view).length()).toBe(0);
    view.setLight(light);
    expect(extinction(view).toArray()).toEqual(today.toArray());
  });

  // WHY: AR draws the same city in its own scene under the phone's camera
  // picture. A fill there, or fog at the painted haze's distances, would be
  // a light no one chose for it.
  it("leaves an AR session its own lights and fog", () => {
    const { view } = rig();
    const session = (): THREE.Scene => {
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 0.5));
      applyArEnvironment(scene, new THREE.PerspectiveCamera(), null, view.haze);
      return scene;
    };
    view.setLight(light, sunAt(30));
    const today = session().fog as THREE.Fog;
    view.setLight(painted(1));
    const ar = session();
    expect(view.haze.mode).toBe("fog");
    expect(hemispheres(ar)).toHaveLength(0);
    expect(ar.children).toHaveLength(1);
    const fog = ar.fog as THREE.Fog;
    expect([fog.near, fog.far, fog.color.getHex()]).toEqual([
      today.near,
      today.far,
      today.color.getHex(),
    ]);
  });

  it("refuses a bad weight or density before anything changes", () => {
    const { view, scene, sky } = rig();
    view.setLight(light, sunAt(30));
    const calls = sky.calls.length;
    for (const [weight, density] of [
      [1.1, 0],
      [-0.1, 0],
      [Number.NaN, 0],
      [1, -1],
      [1, Number.NaN],
    ] as const) {
      expect(() => view.setLight(painted(weight, density))).toThrow(RangeError);
    }
    expect(sky.calls).toHaveLength(calls);
    expect(hemispheres(scene)).toHaveLength(0);
  });
});

describe("AtmosphereRig.setSkyBalance (a colour cast on the sky)", () => {
  // WHY: the cast must reach the visible sky (and through it the bake) AND
  // the haze, or the distance fades toward a sky other than the one on
  // screen; null must take it off both.
  it("hands the same gain to the sky and the haze, and null takes it off", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(-1, 230));
    view.setSkyBalance([0.8, 1, 1.2]);
    expect(sky.skyBalance).toEqual([0.8, 1, 1.2]);
    expect(view.haze.skyBalance).toEqual([0.8, 1, 1.2]);
    view.setSkyBalance(null);
    expect(sky.skyBalance).toBeNull();
    expect(view.haze.skyBalance).toBeNull();
  });

  // WHY: the fallback sky is a dome of fixed colours with no radiance to
  // balance; the setting must not break it.
  it("is accepted on the fallback, where it changes nothing drawn", () => {
    const { view, scene } = rig({ unsupported: true });
    view.setSun(sunAt(25, 200));
    const fog = (scene.fog as THREE.Fog).color.clone();
    view.setSkyBalance([0.8, 1, 1.2]);
    expect((scene.fog as THREE.Fog).color.equals(fog)).toBe(true);
  });

  it("refuses a gain it cannot draw before anything changes", () => {
    const { view, sky } = rig();
    view.setSkyBalance([0.9, 1, 1.1]);
    expect(() => view.setSkyBalance([1, Number.NaN, 1])).toThrow(RangeError);
    expect(sky.skyBalance).toEqual([0.9, 1, 1.1]);
    expect(view.haze.skyBalance).toEqual([0.9, 1, 1.1]);
  });
});

describe("AtmosphereRig.setWeather (the live weather, weather=live)", () => {
  const SHADOW: CloudShadowSetting = { strength: 0.6, cloudRepeat: 4 };
  const { sunFloor, skyShare } = WEATHER_LIGHT;
  const skyLight = (scene: THREE.Scene) =>
    scene.getObjectByName(WEATHER_SKY_LIGHT_NAME) as
      THREE.AmbientLight | undefined;
  const shadowStrength = (view: AtmosphereRig, scene: THREE.Scene) => {
    const ground = new THREE.MeshLambertMaterial();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), ground));
    view.prepareFrame(new THREE.PerspectiveCamera());
    const shader = {
      vertexShader: THREE.ShaderLib.lambert.vertexShader,
      fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
      uniforms: {} as Record<string, THREE.IUniform>,
    };
    ground.onBeforeCompile(shader as never, {} as never);
    return shader.uniforms["atmShadowCloudStrength"]!;
  };

  // WHY: the switch must not move the shipped look until an hour arrives,
  // and an hour that lacks a value must leave today's for it, not a zero.
  it("keeps today's sky without weather and for every field an hour lacks", () => {
    const { view, scene, sun, sky } = rig();
    view.setSun(sunAt(32));
    const intensity = sun.intensity;
    const configured = sky.configured.length;
    expect(skyLight(scene)).toBeUndefined();
    view.setWeather({});
    expect(sky.configured.length).toBe(configured);
    expect(sky.cloudCover).toBe(CLOUD_COVER);
    expect(view.hazeVisibilityKm).toBe(HAZE_VISIBILITY_KM);
    expect(sun.intensity).toBe(intensity);
    expect(skyLight(scene)?.intensity ?? 0).toBe(0);
  });

  // WHY: cover and visibility are the sky's tables; one configure keeps it
  // to one rebuild, and the haze on the city must read the same air. The
  // weather's visibility wins over the dialog's while it holds, and the
  // dialog's comes back when it goes.
  it("takes the hour's cover and visibility in one configure, and gives today's back", () => {
    const { view, sky } = rig();
    view.setSun(sunAt(32));
    const configured = sky.configured.length;
    const syncs = sky.syncs;
    view.setWeather({ cloudCover: 0.9, visibilityKm: 12 });
    expect(sky.configured.slice(configured)).toEqual([
      { cloudCover: 0.9, visibilityKm: 12 },
    ]);
    expect(sky.syncs).toBe(syncs + 1);
    expect(view.hazeVisibilityKm).toBe(12);
    expect(view.rebuildsAirFor(30)).toBe(false);
    view.setHaze({ visibilityKm: 30, startRatio: 0.5 });
    expect(sky.visibilityKm).toBe(12);
    expect(view.hazeStartRatio).toBe(0.5);
    view.setWeather(null);
    expect(sky.cloudCover).toBe(CLOUD_COVER);
    expect(sky.visibilityKm).toBe(30);
    expect(view.hazeVisibilityKm).toBe(30);
    expect(view.rebuildsAirFor(30)).toBe(false);
    expect(view.rebuildsAirFor(20)).toBe(true);
  });

  // WHY: under a grey sky the light comes from everywhere: the sun must
  // weaken, the sky's light must stand in for part of it, and the clouds'
  // shadows must fade, or a closed deck would cast sharp cloud shadows
  // under a full sun.
  it("softens the sun by the diffuse share, returns part as sky light, and fades the cloud shadows", () => {
    const { view, scene, sun } = rig({ cloudShadow: SHADOW });
    view.setSun(sunAt(32));
    const intensity = sun.intensity;
    const strength = shadowStrength(view, scene);
    expect(strength.value).toBe(0.6);

    view.setWeather({ diffuseShare: 1 });
    expect(sun.intensity).toBeCloseTo(intensity * sunFloor, 12);
    expect(skyLight(scene)!.intensity).toBeCloseTo(
      intensity * (1 - sunFloor) * skyShare,
      12,
    );
    expect(strength.value).toBe(0);

    view.setWeather({ diffuseShare: 0.6 });
    const direct = 0.4 / (1 - WEATHER_LIGHT.clearDiffuseShare);
    expect(sun.intensity).toBeCloseTo(
      intensity * (sunFloor + (1 - sunFloor) * direct),
      12,
    );
    expect(strength.value).toBeCloseTo(0.6 * direct, 12);
    view.setCloudShadowShare(0.5);
    expect(strength.value).toBeCloseTo(0.3 * direct, 12);

    view.setWeather({ diffuseShare: 0.1 });
    expect(sun.intensity).toBe(intensity);
    expect(skyLight(scene)!.intensity).toBe(0);
    expect(strength.value).toBeCloseTo(0.3, 12);
  });

  // WHY: the sky re-derives the sun light at every step; the softening must
  // ride along, not be lost at the next sun or exposure change.
  it("keeps the softening through a sun step and an exposure change", () => {
    const plain = rig();
    const { view, sun } = rig();
    view.setWeather({ diffuseShare: 1 });
    for (const r of [plain.view, view]) {
      r.setSun(sunAt(20));
      r.setExposure({ ev: -2, adaptation: 0.5 });
    }
    expect(sun.intensity).toBeCloseTo(plain.sun.intensity * sunFloor, 12);
  });

  // WHY: the hour's sunshine reaches the light too, and only by day: at a
  // low sun its instrument reads 0 under a clear sky.
  it("takes the hour's sunshine at a high sun, the cover's share at a low one", () => {
    const plain = rig();
    const { view, sun } = rig();
    view.setWeather({ diffuseShare: 0.2, sunshineShare: 0.5 });
    for (const [elevation, direct] of [
      [32, 0.5],
      [3, 1],
    ] as const) {
      plain.view.setSun(sunAt(elevation));
      view.setSun(sunAt(elevation));
      expect(sun.intensity).toBeCloseTo(
        plain.sun.intensity * (sunFloor + (1 - sunFloor) * direct),
        12,
      );
    }
  });

  // WHY: at night the hour has no sun to take away; the night
  // floor is the city's light then, and the weather must not touch it.
  it("leaves the night alone", () => {
    const { view, scene, sun } = rig();
    view.setSun(sunAt(-10));
    const intensity = sun.intensity;
    view.setWeather({ diffuseShare: 1, cloudCover: 1 });
    expect(sun.intensity).toBe(intensity);
    expect(skyLight(scene)?.intensity ?? 0).toBe(0);
  });

  // WHY: the clouds should move the way the hour's wind blows them, and go
  // back to today's drift when the weather goes.
  it("drifts the clouds with the hour's wind", () => {
    const { view, sky } = rig({ cloudShadow: SHADOW });
    view.setWeather({ wind: { kmPerS: 0.02, along: [0, -1] } });
    view.driftClouds(1000);
    view.driftClouds(1100);
    view.setWeather(null);
    view.driftClouds(1300);
    expect(sky.drifts).toEqual([
      [0.1, 0.02, [0, -1]],
      [0.2, CLOUD_WIND_KM_PER_S],
    ]);
  });

  // WHY: a look the sky cannot draw must fail where it was made, before
  // anything changes, never as a broken sky.
  it("refuses a look it cannot draw, changing nothing", () => {
    const { view, sky, sun } = rig();
    view.setSun(sunAt(32));
    const intensity = sun.intensity;
    const configured = sky.configured.length;
    for (const bad of [
      { cloudCover: 1.5 },
      { visibilityKm: 0 },
      { visibilityKm: Number.POSITIVE_INFINITY },
      { diffuseShare: Number.NaN },
      { sunshineShare: 1.5 },
      { wind: { kmPerS: Number.NaN, along: [1, 0] as const } },
      { wind: { kmPerS: 0.01, along: [Number.NaN, 0] as const } },
    ]) {
      expect(() => view.setWeather(bad)).toThrow(RangeError);
    }
    expect(sky.configured.length).toBe(configured);
    expect(sun.intensity).toBe(intensity);
  });

  // WHY: the fallback's sun is the same light; a grey day must soften it
  // there too, and its haze must take the hour's visibility.
  it("softens the fallback's sun and takes its visibility", () => {
    const plain = rig({ unsupported: true });
    const { view, sun } = rig({ unsupported: true });
    plain.view.setSun(sunAt(32));
    view.setSun(sunAt(32));
    view.setWeather({ diffuseShare: 1 });
    expect(sun.intensity).toBeCloseTo(plain.sun.intensity * sunFloor, 12);
    view.setWeather({ visibilityKm: 12 });
    expect(view.hazeVisibilityKm).toBe(12);
  });

  // Why this test matters: the weather's sky light is added to the shared
  // scene lazily; a disposed rig that left it behind would keep lighting
  // the next view.
  it("removes the sky light on dispose", () => {
    const { view, scene } = rig();
    view.setSun(sunAt(32));
    view.setWeather({ diffuseShare: 1 });
    expect(skyLight(scene)).toBeDefined();
    view.dispose();
    expect(skyLight(scene)).toBeUndefined();
  });
});
