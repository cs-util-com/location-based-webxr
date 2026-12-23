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

import { cloudCoverShareAt } from "./world-cloud-veil.js";
import { createWorldGlobe, type WorldParts } from "./world-globe.js";
import { cloudShadowShares } from "./world-hand-over.js";

/** The camera's height in these frames, metres. */
const HEIGHT_M = 900;

/**
 * The Globe package without a GPU, on a flat world whose up is y: a view that
 * runs its seams in a frame's order, and an air that keeps the visibility it
 * was made with until a step names another, as the real one does.
 */
const air = vi.hoisted(() => ({ visibilityKm: 60 }));
/**
 * What the globe's clouds were last made with, and the cover share they got
 * in the air's last step: the real clouds ask for it there, not later.
 */
const clouds = vi.hoisted(() => ({
  options: undefined as { coverShare?: () => number } | undefined,
  steppedShare: undefined as number | undefined,
}));

vi.mock("gps-plus-slam-globe/view", async () => {
  const three = await import("three");
  const nothing = () => undefined;
  const tiles = { addEventListener: nothing, removeEventListener: nothing };
  return {
    GIBS_ACKNOWLEDGEMENT: "",
    GLOBE_CLOUD_DRIFT_DEG_PER_S: 0,
    GLOBE_CLOUD_DRIFT_LAW: { farM: 0, windMps: 0 },
    GLOBE_INTRO: { maxKm: 1 },
    createGlobeImagery: nothing,
    createGroundCutFollower: () => ({ follow: nothing, dispose: nothing }),
    creditsFor: () => [],
    globeViewClouds: (_view: unknown, options: typeof clouds.options) => {
      clouds.options = options;
    },
    globeZoomOutLimitM: () => 1,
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
    }: {
      seams: Record<string, (now: number) => void>;
    }) => {
      const camera = new three.PerspectiveCamera();
      return {
        camera,
        scene: new three.Scene(),
        globe: {
          group: new three.Group(),
          tiles,
          surfaceUniforms: {
            uGroundReturn: { value: new three.Vector2() },
            uGroundOn: { value: 0 },
            uGroundNear: { value: new three.Vector3() },
            uGroundMix: { value: 0 },
            uGroundGain: { value: 0 },
            uGroundAt: { value: new three.Vector3() },
          },
          activeSources: () => [],
        },
        ecefCamera: () => camera,
        setFrameTarget: nothing,
        startClock: nothing,
        dispose: nothing,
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
      dispose: nothing,
      step(frame: { visibilityKm?: number }) {
        air.visibilityKm = frame.visibilityKm ?? air.visibilityKm;
        clouds.steppedShare = clouds.options?.coverShare?.();
      },
      state: () => ({ weight: 1, groundSky: {} }),
      hazeSource: () => skyOf(air.visibilityKm),
    }),
  };
});

vi.mock("gps-plus-slam-globe/editor", async () => {
  const three = await import("three");
  const nothing = () => undefined;
  const unmoved = (_e: unknown, _at: unknown, out: THREE.Matrix4) =>
    out.identity();
  return {
    ecefFromCityAt: unmoved,
    worldFromEcefAt: unmoved,
    mapterhornRelief: nothing,
    reliefCredits: () => [],
    reliefTerrainOptions: () => ({}),
    createGlobeTerrain: () => ({
      tiles: {
        group: new three.Group(),
        errorTarget: 1,
        ellipsoid: {
          getPositionToCartographic: (at: THREE.Vector3, out: object) =>
            Object.assign(out, { height: at.y }),
          getPositionElevation: (at: THREE.Vector3) => at.y,
        },
        addEventListener: nothing,
        removeEventListener: nothing,
      },
      plugin: { sampleCartographicElevation: () => 0 },
      dispose: nothing,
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
    vi.stubGlobal("window", { innerWidth: 1200 });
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
    const globe = createWorldGlobe({
      parts,
      anchor: () => ({ lat: 0, lng: 0 }),
      sunMs: () => 0,
      coarsePointer: false,
      groundBase: {
        follow: () => undefined,
        setExtent: () => undefined,
        setCut: () => undefined,
        paintBare: () => undefined,
        near: new THREE.Vector3(),
      },
    });
    // The hour's weather changes while the page is open.
    for (const visibilityKm of [9, 20, 45]) {
      atmosphere.hazeVisibilityKm = visibilityKm;
      seen.length = 0;
      globe.frame(5000, true, 2);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.globeKm).toBe(visibilityKm);
      const expected = hazeExtinctionPerMetre(visibilityKm, HEIGHT_M / 1000);
      seen[0]!.city.forEach((value, i) =>
        expect(value, `${visibilityKm} km`).toBeCloseTo(expected[i]!, 12),
      );
    }
    globe.dispose();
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
        setCut: () => undefined,
        paintBare: () => undefined,
        near: new THREE.Vector3(),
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
        setCut: () => undefined,
        paintBare: () => undefined,
        near: new THREE.Vector3(),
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
        setCut: () => undefined,
        paintBare: () => undefined,
        near: new THREE.Vector3(),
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
});
