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

import type * as GlobeEditor from "gps-plus-slam-globe/editor";

import { createWorldGlobe, type WorldParts } from "./world-globe.js";

/** The camera's height in these frames, metres. */
const HEIGHT_M = 900;

/**
 * The Globe package without a GPU, on a flat world whose up is y: a view that
 * runs its seams in a frame's order, and an air that keeps the visibility it
 * was made with until a step names another, as the real one does.
 */
const air = vi.hoisted(() => ({ visibilityKm: 60 }));
/** The device class the relief was last made for. */
const relief = vi.hoisted(() => ({ device: "" }));
/** The renderer the globe's view was lent. */
const lent = vi.hoisted((): { renderer: unknown } => ({ renderer: null }));
/** What the globe has freed, in order; the air's clean-up may throw. */
const freed = vi.hoisted(() => ({
  log: [] as string[],
  airError: undefined as Error | undefined,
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
    globeViewClouds: nothing,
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
      borrowedRenderer,
    }: {
      seams: Record<string, (now: number) => void>;
      borrowedRenderer?: unknown;
    }) => {
      lent.renderer = borrowedRenderer;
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
      step(frame: { visibilityKm?: number }) {
        air.visibilityKm = frame.visibilityKm ?? air.visibilityKm;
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
        addEventListener: nothing,
        removeEventListener: nothing,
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
const worldOf = (parts: WorldParts, coarsePointer = false) =>
  createWorldGlobe({
    parts,
    anchor: () => ({ lat: 0, lng: 0 }),
    sunMs: () => 0,
    coarsePointer,
    groundBase: {
      follow: () => undefined,
      setExtent: () => undefined,
      setCut: () => undefined,
      paintBare: () => undefined,
      near: new THREE.Vector3(),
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
      const expected = hazeExtinctionPerMetre(visibilityKm, HEIGHT_M / 1000);
      seen[0]!.city.forEach((value, i) =>
        expect(value, `${visibilityKm} km`).toBeCloseTo(expected[i]!, 12),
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
