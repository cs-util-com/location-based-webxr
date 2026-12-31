import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AtmosphereHaze,
  hazeExtinctionPerMetre,
  type HazeSource,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import {
  EARTH_ATMOSPHERE,
  mieExtinctionForVisibility,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";
import type { Heightfield } from "osm-h3";
import type * as GlobeEditor from "gps-plus-slam-globe/editor";

import type { CitySurroundings } from "./city-surroundings.js";
import type { NightBase } from "./night-base.js";
import { cloudCoverShareAt } from "./world-cloud-veil.js";
import { createWorldGlobe, type WorldParts } from "./world-globe.js";
import { cloudShadowShares } from "./world-hand-over.js";
import { hazeShareAt } from "./world-haze.js";

/** The camera's height in these frames, metres. */
const HEIGHT_M = 900;

/**
 * The Globe package without a GPU, on a flat world whose up is y: a view that
 * runs its seams in a frame's order, and an air that keeps the visibility it
 * was made with until a step names another, as the real one does.
 */
const air = vi.hoisted((): { visibilityKm: number; skyGlow: unknown } => ({
  visibilityKm: 60,
  /** The night's glow in its last step. */
  skyGlow: undefined,
}));
/** Who listens to the globe's and the relief's tiles, in order. */
const heard = vi.hoisted(() => ({
  globe: [] as unknown[],
  relief: [] as unknown[],
}));
/**
 * What the globe's clouds were last made with, and the cover share they got
 * in the air's last step: the real clouds ask for it there, not later.
 */
const clouds = vi.hoisted(() => ({
  options: undefined as
    { coverShare?: () => number; before?: boolean } | undefined,
  steppedShare: undefined as number | undefined,
}));
/** The device class the relief was last made for. */
const relief = vi.hoisted(() => ({ device: "" }));
/** The renderer the globe's view was lent. */
const lent = vi.hoisted((): { renderer: unknown } => ({ renderer: null }));
/** The sky the globe's view was told to turn its clouds to. */
const sky = vi.hoisted(
  (): { seedRad: ((sceneMs: number) => number) | undefined } => ({
    seedRad: undefined,
  }),
);
/** What the globe has freed, in order; the air's clean-up may throw. */
const freed = vi.hoisted(() => ({
  log: [] as string[],
  airError: undefined as Error | undefined,
}));

vi.mock("gps-plus-slam-globe/view", async () => {
  const three = await import("three");
  const nothing = () => undefined;
  const tiles = {
    addEventListener: (_type: string, listener: unknown) =>
      heard.globe.push(listener),
    removeEventListener: (_type: string, listener: unknown) => {
      heard.globe = heard.globe.filter((one) => one !== listener);
    },
  };
  return {
    GIBS_ACKNOWLEDGEMENT: "",
    GLOBE_CLOUD_DRIFT_DEG_PER_S: 0,
    GLOBE_CLOUD_DRIFT_LAW: { farM: 0, windMps: 0 },
    GLOBE_INTRO: { maxKm: 1 },
    createGlobeImagery: nothing,
    createGroundCutFollower: () => ({ follow: nothing, dispose: nothing }),
    creditsFor: () => [],
    fairCloudOffsetRad: (at: { lat: number; lng: number }, ms: number) =>
      at.lat * 1e6 + at.lng * 1e3 + ms,
    globeViewClouds: (_view: unknown, options: typeof clouds.options) => {
      clouds.options = options;
    },
    globeZoomOutLimitM: () => 1,
    levelGroundLight: () => [1, 1, 1],
    resolveGlobeQuality: () => "high",
    mountGlobeRelief: () => ({
      step: nothing,
      draw: nothing,
      dispose: nothing,
      reliefSettled: () => true,
      shareClouds: () => 1,
    }),
    createGlobeView: ({
      seams,
      borrowedRenderer,
      cloudSeedRad,
    }: {
      seams: Record<string, (now: number) => void>;
      borrowedRenderer?: unknown;
      cloudSeedRad?: (sceneMs: number) => number;
    }) => {
      lent.renderer = borrowedRenderer;
      sky.seedRad = cloudSeedRad;
      const camera = new three.PerspectiveCamera();
      return {
        camera,
        scene: new three.Scene(),
        globe: {
          group: new three.Group(),
          tiles,
          sunExposure: { value: 5 },
          surfaceUniforms: {
            uGroundReturn: { value: new three.Vector2() },
            uGroundOn: { value: 0 },
            uGroundNear: { value: new three.Vector3() },
            uGroundSea: { value: new three.Vector3() },
            uGroundMix: { value: 0 },
            uGroundPicture: { value: 0 },
            uGroundGain: { value: new three.Vector3() },
            uSkyShare: { value: 0.2 },
            uSkyFloor: { value: 0.5 },
            uCarrierShare: { value: 1 },
            uGroundAt: { value: new three.Vector3() },
          },
          activeSources: () => [],
        },
        ecefCamera: () => camera,
        setFrameTarget: nothing,
        startClock: nothing,
        dispose: () => freed.log.push("view"),
        frame() {
          for (const seam of [
            "driveCamera",
            "update",
            "afterSky",
            "beforeScene",
            "afterScene",
          ]) {
            seams[seam]?.(0);
          }
        },
      };
    },
    mountGlobeViewAir: () => ({
      afterSky: nothing,
      afterScene: nothing,
      haze: nothing,
      hazeFill: nothing,
      dispose() {
        if (freed.airError !== undefined) throw freed.airError;
        freed.log.push("air");
      },
      step(frame: { visibilityKm?: number; skyGlow?: unknown }) {
        air.skyGlow = frame.skyGlow;
        air.visibilityKm = frame.visibilityKm ?? air.visibilityKm;
        clouds.steppedShare = clouds.options?.coverShare?.();
      },
      state: () => ({ weight: 1, groundSky: {} }),
      hazeSource: () => skyOf(air.visibilityKm),
    }),
  };
});

vi.mock("gps-plus-slam-globe/editor", async (importOriginal) => {
  const { reliefDeviceClass } = await importOriginal<typeof GlobeEditor>();
  const three = await import("three");
  const nothing = () => undefined;
  const unmoved = (_e: unknown, _at: unknown, out: THREE.Matrix4) =>
    out.identity();
  return {
    ecefFromCityAt: unmoved,
    worldFromEcefAt: unmoved,
    mapterhornRelief: nothing,
    reliefCredits: () => [],
    reliefDeviceClass,
    reliefTerrainOptions: (_source: unknown, device: string) => {
      relief.device = device;
      return {};
    },
    createGlobeTerrain: () => ({
      tiles: {
        group: new three.Group(),
        errorTarget: 1,
        ellipsoid: {
          getPositionToCartographic: (at: THREE.Vector3, out: object) =>
            Object.assign(out, { height: at.y }),
          getPositionElevation: (at: THREE.Vector3) => at.y,
        },
        addEventListener: (_type: string, listener: unknown) =>
          heard.relief.push(listener),
        removeEventListener: (_type: string, listener: unknown) => {
          heard.relief = heard.relief.filter((one) => one !== listener);
        },
      },
      plugin: { sampleCartographicElevation: () => 0 },
      dispose: () => freed.log.push("relief"),
    }),
  };
});

/** The globe's sky as a haze reads it. */
function skyOf(visibilityKm: number): HazeSource {
  return {
    visibilityKm,
    sharedUniforms: {
      atmMieExtinction: { value: mieExtinctionForVisibility(visibilityKm) },
      atmTransmittanceLut: { value: new THREE.Texture() },
      atmMultiScatteringLut: { value: new THREE.Texture() },
      atmSkyViewLut: { value: new THREE.Texture() },
      atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
      atmSunCosZenith: { value: 1 },
      atmObserverRadius: {
        value: EARTH_ATMOSPHERE.groundRadiusKm + HEIGHT_M / 1000,
      },
      atmRadianceToScene: { value: 0.004 },
    },
  };
}

/** A globe around `parts`, on a ground that takes any colour. */
const worldOf = (
  parts: WorldParts,
  coarsePointer = false,
  more: Partial<
    Pick<
      Parameters<typeof createWorldGlobe>[0],
      "anchor" | "cloudsBefore" | "nightBase" | "surroundings"
    >
  > = {},
) =>
  createWorldGlobe({
    anchor: () => ({ lat: 0, lng: 0 }),
    ...more,
    parts,
    sunMs: () => 0,
    coarsePointer,
    groundBase: {
      follow: () => undefined,
      setExtent: () => undefined,
      setHeights: () => undefined,
      setCut: () => undefined,
      paintBare: () => undefined,
      paintCity: () => undefined,
      near: new THREE.Vector3(),
      sea: new THREE.Vector3(),
      gain: new THREE.Vector3(1, 1, 1),
      lift: new THREE.Vector3(1, 1, 1),
      matchGlobe: () => undefined,
      litNeutral: (into: THREE.Vector3) => into,
    },
  });

/** The demo's side of the frame, its draws handed to `onRender`. */
function demo(visibilityKm: number, onRender: () => void) {
  const nothing = () => undefined;
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, HEIGHT_M, 0);
  const atmosphere = {
    haze: new AtmosphereHaze({ visibilityKm, alongView: true }),
    hazeVisibilityKm: visibilityKm,
    castsCloudShadows: false,
    setCloudShadowShare: nothing,
  };
  const parts = {
    renderer: {
      domElement: {},
      autoClear: true,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      getClearColor: (into: THREE.Color) => into,
      getClearAlpha: () => 1,
      setClearColor: nothing,
      dispose: nothing,
      render: onRender,
    },
    scene: new THREE.Scene(),
    camera,
    controls: { target: new THREE.Vector3() },
    container: {},
    ground: new THREE.Mesh(),
    city: new THREE.Group(),
    atmosphere,
    fog: new THREE.Fog(0xffffff),
    terrain: nothing,
  } as unknown as WorldParts;
  return { parts, atmosphere };
}

describe("createWorldGlobe", () => {
  beforeEach(() => {
    air.visibilityKm = 60;
    freed.log.length = 0;
    freed.airError = undefined;
    vi.stubGlobal("window", {
      innerWidth: 1200,
      screen: { width: 1920, height: 1080 },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Why this test matters: the globe's air starts at 60 km and learns the
  // city's visibility only from this module's step. Without it the city
  // stands under a clear sky's haze while its weather says 9 km, and nothing
  // else fails: both sides still read one sky.
  it("draws the city and the globe in the city's visibility at every frame", () => {
    const seen: { globeKm: number; city: number[] }[] = [];
    const { parts, atmosphere } = demo(9, () => {
      seen.push({
        globeKm: air.visibilityKm,
        city: atmosphere.haze.uniforms.atmHazeExtinction.value.toArray(),
      });
    });
    const globe = worldOf(parts);
    // The hour's weather changes while the page is open.
    for (const visibilityKm of [9, 20, 45]) {
      atmosphere.hazeVisibilityKm = visibilityKm;
      seen.length = 0;
      globe.frame(5000, true, 2);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.globeKm).toBe(visibilityKm);
      const expected = hazeExtinctionPerMetre(
        visibilityKm,
        HEIGHT_M / 1000,
      ).map((perM) => perM * hazeShareAt(HEIGHT_M));
      seen[0]!.city.forEach((value, i) =>
        expect(value, `${visibilityKm} km`).toBeCloseTo(expected[i]!, 12),
      );
    }
    globe.dispose();
  });

  // Why this test matters: the comparing link's answer is made on the page
  // and drawn by the globe; lost between the two it shows the same clouds
  // twice, and without the key nobody may get the look before.
  it("hands on the clouds' look before only when asked", () => {
    for (const cloudsBefore of [undefined, false, true]) {
      const { parts } = demo(60, () => undefined);
      const globe = worldOf(
        parts,
        false,
        cloudsBefore === undefined ? {} : { cloudsBefore },
      );
      expect(clouds.options?.before).toBe(cloudsBefore === true);
      globe.dispose();
    }
  });

  // Why this test matters: the choice of a fair sky and the view that turns to
  // it are each tested alone. Unless this module joins them, with the place the
  // page stands at now, the sky falls back to one picked by the minute, which
  // may be overcast at noon.
  it("turns the clouds to the fair sky of the page's place and instant", () => {
    let at = { lat: 47, lng: 8 };
    const { parts } = demo(60, () => undefined);
    const globe = worldOf(parts, false, { anchor: () => at });
    expect(sky.seedRad?.(5)).toBe(47_008_005);
    at = { lat: 50, lng: 14 };
    expect(sky.seedRad?.(7)).toBe(50_014_007);
    globe.dispose();
  });

  // Why this test matters: the night's sky and the land around the city are
  // the globe's to draw. Not handed on, the sky stays black over a lit city,
  // and the land beyond its edge keeps the curve of the day.
  it("hands the night's glow to the sky and its curve to every tile", () => {
    const { parts } = demo(60, () => undefined);
    const glow = { colour: [0.1, 0.2, 0.3] as const, riseDeg: 12 };
    const onTile = vi.fn();
    const skyGlow = vi.fn(() => glow);
    const nightBase = { skyGlow, onTile } as unknown as NightBase;
    const globe = worldOf(parts, false, { nightBase });
    expect(heard.globe).toContain(onTile);
    expect(heard.relief).toContain(onTile);
    globe.frame(5000, true, 2);
    // In the globe's own exposure, which the renderer had when it was made.
    expect(skyGlow).toHaveBeenLastCalledWith(1);
    expect(air.skyGlow).toBe(glow);
    globe.dispose();
    expect(heard).toEqual({ globe: [], relief: [] });
    // Without the trial there is no glow.
    const plain = worldOf(demo(60, () => undefined).parts);
    plain.frame(5000, true, 2);
    expect(air.skyGlow).toBeUndefined();
    plain.dispose();
  });

  // Why this test matters: the fog reads the land again when it is told of
  // other heights, 36,864 of them. The globe's own tiles are pictures on a
  // smooth ball: they bring none, and most tiles of a first load are theirs.
  it("tells the fog of the relief's tiles, not of the globe's own", () => {
    const { parts } = demo(60, () => undefined);
    const landChanged = vi.fn();
    const surroundings = { landChanged } as unknown as CitySurroundings;
    const globe = worldOf(parts, false, { surroundings });
    expect(heard.relief).toContain(landChanged);
    expect(heard.globe).not.toContain(landChanged);
    globe.dispose();
    expect(heard).toEqual({ globe: [], relief: [] });
  });

  // Why this test matters: the clouds between the camera and the place thin
  // out by the camera's height over the sea. A globe that does not hand that
  // share on, or hands on a height from an earlier frame, stays veiled while
  // every test of the law itself passes. The share is read inside the air's
  // step: after the frame a height that came too late looks right.
  it("thins the globe's clouds by the camera's height at every frame", () => {
    const { parts } = demo(60, () => undefined);
    const globe = createWorldGlobe({
      parts,
      anchor: () => ({ lat: 0, lng: 0 }),
      sunMs: () => 0,
      coarsePointer: false,
      groundBase: {
        follow: () => undefined,
        setExtent: () => undefined,
        setHeights: () => undefined,
        setCut: () => undefined,
        paintBare: () => undefined,
        paintCity: () => undefined,
        near: new THREE.Vector3(),
        sea: new THREE.Vector3(),
        gain: new THREE.Vector3(1, 1, 1),
        lift: new THREE.Vector3(1, 1, 1),
        matchGlobe: () => undefined,
        litNeutral: (into: THREE.Vector3) => into,
      },
    });
    for (const heightM of [HEIGHT_M, 3000, 5000, 11_000, 30_000, HEIGHT_M]) {
      parts.camera.position.y = heightM;
      clouds.steppedShare = undefined;
      globe.frame(heightM, true, 2);
      expect(clouds.steppedShare, `${heightM} m`).toBe(
        cloudCoverShareAt(heightM),
      );
    }
    globe.dispose();
  });

  // Why this test matters: with the city's own cloud shadows on, they stay
  // until 4 km over the ground, where the globe already draws a fifth of its
  // cover. Whole shadows of clouds that are not in the picture would darken
  // the streets; the share has to be the clouds' and the hand-over's at once.
  it("thins the city's cloud shadows with the globe's clouds", () => {
    const { parts, atmosphere } = demo(60, () => undefined);
    const setCloudShadowShare = vi.fn<(share: number) => void>();
    Object.assign(atmosphere, { castsCloudShadows: true, setCloudShadowShare });
    const globe = createWorldGlobe({
      parts,
      anchor: () => ({ lat: 0, lng: 0 }),
      sunMs: () => 0,
      coarsePointer: false,
      groundBase: {
        follow: () => undefined,
        setExtent: () => undefined,
        setHeights: () => undefined,
        setCut: () => undefined,
        paintBare: () => undefined,
        paintCity: () => undefined,
        near: new THREE.Vector3(),
        sea: new THREE.Vector3(),
        gain: new THREE.Vector3(1, 1, 1),
        lift: new THREE.Vector3(1, 1, 1),
        matchGlobe: () => undefined,
        litNeutral: (into: THREE.Vector3) => into,
      },
    });
    // Under the deck, in it, above it with some of the city's shadow left,
    // and where the globe's shadows have taken over.
    for (const heightM of [HEIGHT_M, 3000, 3700, 5000]) {
      parts.camera.position.y = heightM;
      globe.frame(heightM, true, 2);
      expect(setCloudShadowShare.mock.lastCall?.[0], `${heightM} m`).toBe(
        cloudShadowShares(heightM).city * cloudCoverShareAt(heightM),
      );
    }
    globe.dispose();
  });

  // Why this test matters: at the sea both heights are one number. On high
  // ground the clouds thin by the height over the sea, where their deck is,
  // while the two shadows change over by the height over the ground. A frame
  // that mixes them up clears the sky at the wrong height there, and only
  // there.
  it("tells the height over the sea from the height over high ground", () => {
    const { parts, atmosphere } = demo(60, () => undefined);
    const setCloudShadowShare = vi.fn<(share: number) => void>();
    Object.assign(atmosphere, { castsCloudShadows: true, setCloudShadowShare });
    const datum = 2240;
    const field = {
      side: 2,
      extentM: 2400,
      heights: new Float32Array(4).fill(datum),
      datum,
    } as unknown as Heightfield;
    Object.assign(parts, { terrain: () => field });
    const globe = createWorldGlobe({
      parts,
      anchor: () => ({ lat: 0, lng: 0 }),
      sunMs: () => 0,
      coarsePointer: false,
      groundBase: {
        follow: () => undefined,
        setExtent: () => undefined,
        setHeights: () => undefined,
        setCut: () => undefined,
        paintBare: () => undefined,
        paintCity: () => undefined,
        near: new THREE.Vector3(),
        sea: new THREE.Vector3(),
        gain: new THREE.Vector3(1, 1, 1),
        lift: new THREE.Vector3(1, 1, 1),
        matchGlobe: () => undefined,
        litNeutral: (into: THREE.Vector3) => into,
      },
    });
    // Under the deck, in it, and twice above it while the city's shadows go.
    for (const altitudeM of [2700, 3300, 5000, 5800]) {
      // The demo's scene stands on its ground, the camera with it.
      parts.camera.position.y = altitudeM - datum;
      clouds.steppedShare = undefined;
      globe.frame(altitudeM - datum, true, 2);
      const cover = cloudCoverShareAt(altitudeM);
      expect(clouds.steppedShare, `${altitudeM} m`).toBe(cover);
      expect(setCloudShadowShare.mock.lastCall?.[0], `${altitudeM} m`).toBe(
        cloudShadowShares(altitudeM - datum).city * cover,
      );
    }
    globe.dispose();
  });

  // Why this test matters: a phone held sideways is wider than a small
  // tablet, and a laptop scaled to 150 % has a screen as low as one. Judged
  // by the size alone, one of them gets the other's budget of tiles.
  it("gives the relief a phone's budget on a phone, not on a scaled laptop", () => {
    const { parts } = demo(60, () => undefined);
    for (const [width, height, coarse, device] of [
      [1920, 1080, false, "desktop"],
      [1280, 720, false, "desktop"],
      [844, 390, true, "phone"],
      [1024, 768, true, "desktop"],
    ] as const) {
      vi.stubGlobal("window", { innerWidth: width, screen: { width, height } });
      worldOf(parts, coarse).dispose();
      expect(relief.device, `${width} x ${height}`).toBe(device);
    }
  });

  // Why this test matters: the renderer goes on drawing the city, also after
  // AR has freed the globe, so the view must know that it is only lent.
  it("lends its renderer to the globe's view and leaves its dispose alone", () => {
    const { parts } = demo(60, () => undefined);
    const own = vi.fn();
    parts.renderer.dispose = own;
    worldOf(parts).dispose();
    expect(lent.renderer).toBe(parts.renderer);
    expect(parts.renderer.dispose).toBe(own);
    expect(own).not.toHaveBeenCalled();
  });

  // Why this test matters: the globe's textures and tiles are hundreds of
  // megabytes, and AR asks for that memory. A clean-up that stops at its
  // first failing step keeps all of it, on a page that goes on.
  it("frees everything past a clean-up step that throws, and warns", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { parts } = demo(60, () => undefined);
    const globe = worldOf(parts);
    freed.airError = new Error("air stuck");
    expect(() => {
      globe.dispose();
    }).not.toThrow();
    expect(freed.log).toEqual(["relief", "view"]);
    expect(parts.renderer.toneMappingExposure).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]).toContain(freed.airError);
    warn.mockRestore();
  });
});
