/**
 * Why this test matters: the view core moved out of the globe lab as a pure
 * refactor (afterwards everything must look and perform exactly as before),
 * so what the lab's frame did, in its order, is now this module's contract:
 * - one frame fits the drawing buffer only when the canvas size changed,
 *   steps the sun and the clouds by the clock, lets the page drive the
 *   camera and update its layers, then clears, draws the sky pass (the
 *   page's air after it), and draws the scene between the page's two draw
 *   seams; a paused frame does nothing between its start and its end;
 * - the clear colour is magenta only for `holeColor`, and no sky pass is
 *   drawn without `sky`;
 * - the world frame moves under the camera without moving the view (the
 *   camera's ECEF pose is the same before and after), only when the
 *   target changes, and never while a gesture runs;
 * - a placed view stands at its altitude and looks along its heading and
 *   pitch, and refuses a pose that is not finite;
 * - the clouds' drift is summed per frame (a pinned clock with no drift
 *   stands still, a clock change re-seeds it).
 */

import * as THREE from "three";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import type { GlobeGradeName } from "./globe-grade.js";
import type { GlobeQualityName } from "./globe-quality.js";
import type { GlobeSurfaceLoader } from "./globe-map-loader.js";
import {
  createGlobeView,
  globeViewFitM,
  viewPoseEcef,
  type GlobeViewOptions,
  type GlobeViewSeams,
  type GlobeViewSettings,
} from "./globe-view.js";
import { greenwichSiderealAngleRad } from "./globe-stars.js";
import { sunDirectionEcef } from "./globe-sun.js";

const DEG = Math.PI / 180;

/** Node has no image loader: a blank texture per map, never finished. */
const stubLoader: GlobeSurfaceLoader = {
  loadTexture: () => new THREE.Texture(),
};

/** A renderer that records what the frame asks of it. */
function fakeRenderer(log: string[]) {
  let ratio = 1;
  return {
    toneMapping: THREE.NoToneMapping as THREE.ToneMapping,
    toneMappingExposure: 1,
    autoClear: true,
    setSize: (w: number, h: number) => log.push(`size ${w}x${h}`),
    setClearColor: (c: number) => log.push(`clearColor ${c.toString(16)}`),
    clear: () => log.push("clear"),
    render: (scene: THREE.Object3D) =>
      log.push(`render ${scene.userData.role ?? scene.type}`),
    dispose: () => log.push("renderer dispose"),
    getPixelRatio: () => ratio,
    setPixelRatio: (r: number) => {
      ratio = r;
    },
  };
}

const SETTINGS: GlobeViewSettings = {
  fovY: 50,
  worldFrame: 1,
  sky: 1,
  space: 0.1,
  holeColor: 0,
  cloudDrift: 0,
  cloudDriftFarKm: 2000,
  cloudWindMps: 10,
};

/** A view over a fake canvas and renderer, its settings and a clock. */
function makeView(
  overrides: Partial<GlobeViewSettings> = {},
  seams: GlobeViewSeams | ((log: string[]) => GlobeViewSeams) = {},
  solarPosition: (ms: number) => {
    elevationRad: number;
    azimuthRad: number;
  } = () => ({
    elevationRad: 0.3,
    azimuthRad: 1.2,
  }),
  extra: Partial<GlobeViewOptions> = {},
) {
  const log: string[] = [];
  const canvas = { clientWidth: 800, clientHeight: 400 };
  const settings = { ...SETTINGS, ...overrides };
  let mono = 1000;
  const view = createGlobeView({
    canvas: canvas as unknown as HTMLCanvasElement,
    fovYDeg: settings.fovY,
    settings: () => settings,
    solarPosition,
    mapLoader: stubLoader,
    createRenderer: () => fakeRenderer(log) as unknown as THREE.WebGLRenderer,
    monoNow: () => mono,
    seams: typeof seams === "function" ? seams(log) : seams,
    ...extra,
  });
  view.scene.userData.role = "scene";
  view.sky.scene.userData.role = "sky";
  view.startClock({ startMs: Date.UTC(2026, 9, 5, 11), scale: 0 });
  // Out in space over Bern (the camera at the Earth's centre has no view).
  view.placeView({
    lat: 46.9,
    lng: 7.4,
    altitudeKm: 20_000,
    headingDeg: 0,
    pitchDeg: -89,
  });
  return {
    view,
    log,
    canvas,
    settings,
    advance: (ms: number) => {
      mono += ms;
    },
  };
}

describe("createGlobeView: dispose", () => {
  // Why: the editor mounts and unmounts the view. Everything the view
  // created must be freed with it: the surface (its tiles, maps and
  // shell), the sky pass and the renderer, the surface out of the scene.
  it("frees the surface, the sky and the renderer, and empties the scene", () => {
    const { view, log } = makeView();
    const globe = vi.spyOn(view.globe, "dispose");
    const sky = vi.spyOn(view.sky, "dispose");
    view.dispose();
    expect(globe).toHaveBeenCalledTimes(1);
    expect(sky).toHaveBeenCalledTimes(1);
    expect(log.at(-1)).toBe("renderer dispose");
    expect(view.scene.children).not.toContain(view.globe.group);
  });

  // Why this test matters: the map demo draws the globe with its own
  // renderer. Disposed with the globe, it would lose its programs and its
  // lists under the city it goes on drawing.
  it("frees its own parts and leaves a borrowed renderer to its lender", () => {
    const log: string[] = [];
    const lent = fakeRenderer(log);
    const own = lent.dispose;
    const makeOne = vi.fn();
    const { view } = makeView({}, {}, undefined, {
      borrowedRenderer: lent as unknown as THREE.WebGLRenderer,
      createRenderer: makeOne,
    });
    expect(view.renderer).toBe(lent);
    expect(makeOne).not.toHaveBeenCalled();
    const globe = vi.spyOn(view.globe, "dispose");
    const sky = vi.spyOn(view.sky, "dispose");
    view.dispose();
    expect(globe).toHaveBeenCalledTimes(1);
    expect(sky).toHaveBeenCalledTimes(1);
    expect(log).not.toContain("renderer dispose");
    // The lender's own dispose is still there, and it draws on.
    expect(lent.dispose).toBe(own);
    const city = new THREE.Scene();
    city.userData.role = "city";
    view.renderer.render(city, new THREE.PerspectiveCamera());
    expect(log.at(-1)).toBe("render city");
  });

  // Why: an editor that unmounts twice (a route change during a teardown)
  // must not free the surface and the renderer twice, and a frame that a
  // stale animation loop still asks for after the teardown must fail
  // loudly instead of drawing with freed resources.
  it("ignores a second dispose and refuses a frame afterwards", () => {
    const { view, log } = makeView();
    const globe = vi.spyOn(view.globe, "dispose");
    view.dispose();
    view.dispose();
    expect(globe).toHaveBeenCalledTimes(1);
    expect(log.filter((l) => l === "renderer dispose")).toHaveLength(1);
    expect(() => view.frame()).toThrow(/disposed/);
  });
});

/**
 * Why this test matters: the view is the one place the renderer's grade is
 * set, so an app that names no grade must get the default look, and a named
 * one must reach the renderer every pass draws through.
 */
describe("createGlobeView: the grade", () => {
  const open = (grade?: GlobeGradeName) => {
    const renderer = fakeRenderer([]);
    const view = createGlobeView({
      canvas: { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement,
      fovYDeg: SETTINGS.fovY,
      settings: () => SETTINGS,
      solarPosition: () => ({ elevationRad: 0.3, azimuthRad: 1.2 }),
      mapLoader: stubLoader,
      createRenderer: () => renderer as unknown as THREE.WebGLRenderer,
      ...(grade === undefined ? {} : { grade }),
    });
    view.dispose();
    return renderer;
  };

  it("is the default grade when none is named", () => {
    const renderer = open();
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(renderer.toneMappingExposure).toBe(0.47);
  });

  it("sets a named grade on the renderer", () => {
    const renderer = open("neutral");
    expect(renderer.toneMapping).toBe(THREE.NeutralToneMapping);
    expect(renderer.toneMappingExposure).toBe(1);
  });
});

/**
 * Why this test matters: the quality name is what the sea and the near
 * clouds read off the view, so the view must hold the name it was made with
 * and a page that names none must get the fine-pointer tier.
 */
describe("createGlobeView: the sea", () => {
  const open = (options: { sea?: boolean; quality?: GlobeQualityName }) =>
    createGlobeView({
      canvas: { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement,
      fovYDeg: SETTINGS.fovY,
      settings: () => SETTINGS,
      solarPosition: () => ({ elevationRad: 0.3, azimuthRad: 1.2 }),
      mapLoader: stubLoader,
      createRenderer: () => fakeRenderer([]) as unknown as THREE.WebGLRenderer,
      ...options,
    });

  // Why: the sea is the globe's default look; a caller without a sky (or a
  // page that compares) must be able to do without it.
  it("is there by default and off on request", () => {
    expect(open({}).sea?.state()).toMatchObject({
      on: true,
      octaves: 8,
      shortestWaveM: 8,
    });
    expect(open({ sea: false }).sea).toBeNull();
  });

  // Why: the quality's wave count is what a phone is spared.
  it("takes its waves from the quality", () => {
    expect(open({ quality: "low" }).sea?.state()).toMatchObject({
      octaves: 6,
      shortestWaveM: 32,
    });
  });
});

describe("createGlobeView: the quality", () => {
  const open = (quality?: GlobeQualityName) => {
    const view = createGlobeView({
      canvas: { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement,
      fovYDeg: SETTINGS.fovY,
      settings: () => SETTINGS,
      solarPosition: () => ({ elevationRad: 0.3, azimuthRad: 1.2 }),
      mapLoader: stubLoader,
      createRenderer: () => fakeRenderer([]) as unknown as THREE.WebGLRenderer,
      ...(quality === undefined ? {} : { quality }),
    });
    view.dispose();
    return view.quality;
  };

  it("is the fine-pointer tier when none is named", () => {
    expect(open()).toBe("high");
  });

  it("holds a named tier", () => {
    expect(open("medium")).toBe("medium");
  });
});

describe("createGlobeView: the frame", () => {
  // Why: the frame's order is the look. The page's air (the ground sky)
  // is drawn over the sky pass and under the Earth; the speed dust before
  // and after the scene; the volumes and the atmosphere after it. A seam
  // run in another place draws the same parts in another order.
  it("runs the seams and the passes in the lab's order", () => {
    const { view, log } = makeView({}, (log) => {
      const seam = (name: string) => () => {
        log.push(name);
      };
      return {
        frameStart: seam("frameStart"),
        driveCamera: seam("driveCamera"),
        update: seam("update"),
        afterSky: seam("afterSky"),
        beforeScene: seam("beforeScene"),
        afterScene: seam("afterScene"),
        frameEnd: seam("frameEnd"),
      };
    });
    view.frame();
    expect(log).toEqual([
      "frameStart",
      "size 800x400",
      "driveCamera",
      "update",
      "clearColor 0",
      "clear",
      "render sky",
      "afterSky",
      "beforeScene",
      "render scene",
      "afterScene",
      "frameEnd",
    ]);
  });

  // Why: a paused frame (the recorder's refresh calibration) must do no
  // work at all, or the display's intervals measure the page.
  it("does nothing between start and end while paused", () => {
    const calls: string[] = [];
    const { view, log } = makeView(
      {},
      {
        frameStart: () => calls.push("start"),
        paused: () => true,
        driveCamera: () => calls.push("drive"),
        frameEnd: () => calls.push("end"),
      },
    );
    view.frame();
    expect(calls).toEqual(["start", "end"]);
    expect(log).toEqual([]);
  });

  // Why: resizing the drawing buffer every frame reallocates it; the lab
  // fits it only when the canvas size changes, or when a setting (the
  // field of view, the pixel ratio) asks for a refit.
  it("fits the buffer and the camera only when the size changes or a refit is asked", () => {
    const { view, log, canvas } = makeView();
    view.frame();
    view.frame();
    expect(log.filter((l) => l.startsWith("size"))).toEqual(["size 800x400"]);
    expect(view.camera.aspect).toBe(2);
    const fitWide = view.fitDistance();
    canvas.clientHeight = 1600;
    view.frame();
    expect(view.camera.aspect).toBe(0.5);
    // A portrait canvas fits the globe to its narrower width: the fit
    // distance grows.
    expect(view.fitDistance()).toBeGreaterThan(fitWide);
    // Why: a page that places the camera before the first frame (the
    // editor's approach, its canvas not laid out yet) computes the fit
    // with globeViewFitM; it must be the very distance the view fits to.
    expect(fitWide).toBeCloseTo(
      globeViewFitM({ radiusM: view.radius, fovYDeg: 50, aspect: 2 }),
      3,
    );
    expect(view.fitDistance()).toBeCloseTo(
      globeViewFitM({ radiusM: view.radius, fovYDeg: 50, aspect: 0.5 }),
      3,
    );
    view.refit();
    view.frame();
    expect(log.filter((l) => l.startsWith("size"))).toEqual([
      "size 800x400",
      "size 800x1600",
      "size 800x1600",
    ]);
  });

  // Why: the hole colour is how the smokes see an unclipped hole; the sky
  // pass and the page's air over it are off together with `sky=0`.
  it("clears magenta for holeColor and draws no sky pass without sky", () => {
    const seen: string[] = [];
    const { view, log } = makeView(
      { holeColor: 1, sky: 0 },
      { afterSky: () => seen.push("afterSky") },
    );
    view.frame();
    expect(log).toContain("clearColor ff00ff");
    expect(log).not.toContain("render sky");
    expect(seen).toEqual([]);
  });

  // Why: the sun, the clouds' offset and the stars' angle are the clock's
  // at THIS frame's instant, and the page's camera drive (the intro flight,
  // the controls) already sees them: a sun stepped after the drive, or from
  // another instant, lights the frame a frame late. The fake sun moves with
  // the time, so a stale value is a different value.
  it("counts the frame's instant and steps the sun by the clock before the camera drive", () => {
    const startMs = Date.UTC(2026, 9, 5, 11);
    const sunAt = (ms: number) => ({
      elevationRad: 0.3 + (ms - startMs) / 3_600_000,
      azimuthRad: 1.2,
    });
    const seen: { sun: THREE.Vector3; sidereal: number }[] = [];
    const made = makeView(
      {},
      {
        // Runs only inside view.frame(), after `made` is assigned.
        driveCamera: () => {
          seen.push({
            sun: made.view.globe.surfaceUniforms.uSunEcef.value.clone(),
            sidereal: made.view.state().siderealAngleRad,
          });
        },
      },
      sunAt,
    );
    const view = made.view;
    view.startClock({ startMs, scale: 1 });
    const expectAt = (
      ms: number,
      got: { sun: THREE.Vector3; sidereal: number },
    ) => {
      const sun = sunDirectionEcef(
        view.globe.tiles.ellipsoid,
        sunAt(ms),
      ).normalize();
      expect(got.sun.distanceTo(sun)).toBeLessThan(1e-12);
      expect(got.sidereal).toBe(greenwichSiderealAngleRad(ms));
    };
    view.frame();
    expect(view.state().frameAt).toBe(1000);
    expectAt(startMs, seen[0]!);
    expectAt(startMs, {
      sun: view.globe.surfaceUniforms.uSunEcef.value,
      sidereal: view.state().siderealAngleRad,
    });
    // Half an hour on: the next frame's drive sees the next frame's sun.
    made.advance(1_800_000);
    view.frame();
    expect(view.state().frameAt).toBe(1000 + 1_800_000);
    expectAt(startMs + 1_800_000, seen[1]!);
    expect(seen[1]!.sun.distanceTo(seen[0]!.sun)).toBeGreaterThan(1e-3);
  });
});

describe("createGlobeView: the sea's clock", () => {
  // Why: the editor holds the hour, and a sea on the scene's clock stands
  // still under it; the waves run on the drift clock, real time at most.
  it("keeps the waves moving while the hour is held", () => {
    const { view, advance } = makeView();
    const times: number[] = [];
    const step = view.sea!.step.bind(view.sea);
    view.sea!.step = (frame) => {
      times.push(frame.timeS);
      step(frame);
    };
    view.frame();
    advance(5000);
    view.frame();
    expect(times[1]! - times[0]!).toBeCloseTo(5, 6);
  });
});

describe("createGlobeView: the clouds' drift", () => {
  // Why: a pinned link with `cloudDrift=0` must hold the clouds still,
  // or two screenshots of one view differ.
  it("holds the clouds still with no drift", () => {
    const { view, advance } = makeView({ cloudDrift: 0 });
    view.frame();
    const first = view.globe.surfaceUniforms.uCloudLonOffset.value;
    advance(5000);
    view.frame();
    expect(view.globe.surfaceUniforms.uCloudLonOffset.value).toBe(first);
    expect(view.state().cloudDriftRate).toBe(0);
  });

  // Why: the drift is summed per frame at the altitude's rate (a product
  // of rate and time would jump the clouds at every change of height); a
  // pinned clock still drifts in real time.
  it("sums the drift per frame and re-seeds it on request", () => {
    const { view, advance, settings } = makeView({ cloudDrift: 0.01 });
    view.frame();
    const a = view.globe.surfaceUniforms.uCloudLonOffset.value;
    advance(1000);
    view.frame();
    const b = view.globe.surfaceUniforms.uCloudLonOffset.value;
    expect(b).toBeGreaterThan(a);
    const rate = view.state().cloudDriftRate;
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThanOrEqual(settings.cloudDrift);
    // A second at that rate, in radians.
    expect(b - a).toBeCloseTo(rate * DEG, 9);
    // The offset is read back as drawn: a page's check of the drift
    // measures what the shaders get.
    expect(view.state().cloudLonOffsetRad).toBe(b);
    view.resetCloudDrift();
    view.frame();
    expect(view.globe.surfaceUniforms.uCloudLonOffset.value).not.toBe(b);
  });

  // Why: a page about one place names its own first sky; the clock's seed is
  // another one every minute, with no cloud at all at some.
  it("starts the clouds where the page says, once", () => {
    const seen: number[] = [];
    const { view } = makeView({ cloudDrift: 0.01 }, undefined, undefined, {
      cloudSeedRad: (ms: number) => {
        seen.push(ms);
        return 1.25;
      },
    });
    view.frame();
    expect(view.state().cloudLonOffsetRad).toBe(1.25);
    view.frame();
    expect(seen).toEqual([Date.UTC(2026, 9, 5, 11)]);
  });
});

describe("createGlobeView: the live clouds", () => {
  // Why: the live picture puts the clouds where they are today; the drift
  // that animates the fixed map would slide them off their places, so with
  // the live clouds they hold still, whatever the drift setting says.
  it("holds the clouds at their real places, and requests the picture once", () => {
    const fetchPicture = vi.fn(() => new Promise<null>(() => {}));
    const { view, advance } = makeView({ cloudDrift: 0.01 }, {}, undefined, {
      liveClouds: { fetchPicture },
    });
    view.frame();
    advance(5000);
    view.frame();
    expect(view.globe.surfaceUniforms.uCloudLonOffset.value).toBe(0);
    expect(view.state().cloudDriftRate).toBe(0);
    expect(view.globe.liveClouds).not.toBeNull();
    expect(fetchPicture).toHaveBeenCalledTimes(1);
    view.dispose();
  });

  // Why: without the switch nothing changes: no live clouds, the drift as
  // before.
  it("has no live clouds without the option", () => {
    const { view } = makeView();
    expect(view.globe.liveClouds).toBeNull();
    view.dispose();
  });
});

describe("createGlobeView: the clouds' large pictures", () => {
  // Why: the page's hold passes through the view and the surface to the
  // cloud map, and it is optional on the way: dropped anywhere, everything
  // still compiles and the pictures take the line from the page's own data.
  it("wait while the page holds them, and are asked for after", () => {
    const asked: string[] = [];
    let previewIn = () => {};
    const mapLoader: GlobeSurfaceLoader = {
      loadTexture: (source, onLoad) => {
        asked.push(source.path);
        if (source.path.includes("/clouds-1024")) previewIn = onLoad;
        return new THREE.Texture();
      },
    };
    const large = () => asked.filter((path) => path.includes("/clouds-8192-"));
    let hold = true;
    const { view } = makeView({}, {}, undefined, {
      mapLoader,
      holdFullClouds: () => hold,
      createRenderer: () =>
        ({
          ...fakeRenderer([]),
          capabilities: { maxTextureSize: 16_384 },
        }) as unknown as THREE.WebGLRenderer,
    });
    previewIn();
    view.globe.updateClouds(view.renderer);
    view.globe.updateClouds(view.renderer);
    expect(large()).toEqual([]);
    hold = false;
    view.globe.updateClouds(view.renderer);
    expect(large().length).toBeGreaterThan(0);
    view.dispose();
  });
});

describe("createGlobeView: the world frame", () => {
  const ecefOf = (view: ReturnType<typeof makeView>["view"]) => {
    const p = view.ecefCamera();
    return { position: p.position.toArray(), quaternion: p.quaternion };
  };

  // Why: every pose is written and read through the frame; a frame move
  // that moved the view would jump the camera at every recentre.
  it("moves the frame under the camera, the view unchanged", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.double({ min: 0.5, max: 2000, noNaN: true }),
        (lat, lng, altitudeKm) => {
          const { view } = makeView();
          view.placeView({
            lat,
            lng,
            altitudeKm,
            headingDeg: 30,
            pitchDeg: -20,
          });
          const before = ecefOf(view);
          view.setFrameTarget({ lat: lat + 0.5, lng: lng - 0.5 });
          const after = ecefOf(view);
          for (let i = 0; i < 3; i++) {
            expect(after.position[i]).toBeCloseTo(before.position[i]!, 0);
          }
          expect(after.quaternion.angleTo(before.quaternion)).toBeLessThan(
            1e-6,
          );
        },
      ),
      { numRuns: 6 },
    );
  });

  it("tells the page about a change of target only when it changes", () => {
    const changes: unknown[] = [];
    const { view } = makeView({}, { frameChanged: (t) => changes.push(t) });
    view.setFrameTarget({ lat: 46.9, lng: 7.4 });
    view.setFrameTarget({ lat: 46.9, lng: 7.4 });
    view.setFrameTarget(null);
    expect(changes).toEqual([{ lat: 46.9, lng: 7.4 }, null]);
    expect(view.frameTarget()).toBeNull();
  });

  it("keeps ECEF when the world frame is off", () => {
    const { view } = makeView({ worldFrame: 0 });
    view.setFrameTarget({ lat: 46.9, lng: 7.4 });
    expect(view.frameTarget()).toBeNull();
    expect(view.globe.group.matrix.equals(new THREE.Matrix4())).toBe(true);
  });

  // Why: a frame move releases the controls, which ended a drag a second in;
  // the recentre waits while a gesture runs.
  it("recentres under a camera flown far from the origin, never under a gesture", () => {
    let busy = true;
    const { view } = makeView({}, { gestureBusy: () => busy });
    view.placeView({
      lat: 46.9,
      lng: 7.4,
      altitudeKm: 2,
      headingDeg: 0,
      pitchDeg: -10,
    });
    // The camera flies 300 km east with the frame left behind.
    const far = viewPoseEcef(view.globe.tiles.ellipsoid, {
      lat: 46.9,
      lng: 11.4,
      altitudeKm: 2,
      headingDeg: 0,
      pitchDeg: -10,
    });
    view.placeCameraEcef(far.position, far.quaternion);
    view.recentreFrame();
    expect(view.state().frameRecentres).toBe(0);
    busy = false;
    view.recentreFrame();
    expect(view.state().frameRecentres).toBe(1);
    expect(view.frameTarget()!.lng).toBeCloseTo(11.4, 3);
  });

  // Why: `placeView` is how a smoke, the Debug export and the intro stand
  // the camera somewhere; it is the composition of the pose, the frame
  // move and the placement. From a camera that started elsewhere (20 000 km
  // over Bern), the frame must end on the view's place and the camera on
  // the view's ECEF pose: a dropped placement leaves the camera where it
  // was. (The pose's and the frame move's order is not observable: the
  // pose depends on the ellipsoid alone, and a frame move keeps the
  // camera's ECEF pose.)
  it("places the frame on the view's place and the camera on its pose", () => {
    const { view } = makeView();
    const place = {
      lat: 47.5,
      lng: 8.5,
      altitudeKm: 3,
      headingDeg: 30,
      pitchDeg: -20,
    };
    view.placeView(place);
    expect(view.frameTarget()).toEqual({ lat: 47.5, lng: 8.5 });
    const want = viewPoseEcef(view.globe.tiles.ellipsoid, place);
    const got = ecefOf(view);
    for (let i = 0; i < 3; i++) {
      expect(got.position[i]).toBeCloseTo(want.position.toArray()[i]!, 3);
    }
    expect(Math.abs(got.quaternion.dot(want.quaternion))).toBeCloseTo(1, 9);
    // In the place's own frame the camera stands over the origin, 3 km up.
    expect(view.camera.position.length()).toBeCloseTo(3000, 0);
  });
});

describe("viewPoseEcef", () => {
  // Why: the Debug export's pose is how a smoke stands where the view was
  // exported; a heading or pitch read the other way round points elsewhere.
  it("stands at the altitude and looks along the heading and pitch", () => {
    const { view } = makeView();
    const ellipsoid = view.globe.tiles.ellipsoid;
    const pose = viewPoseEcef(ellipsoid, {
      lat: 10,
      lng: 20,
      altitudeKm: 3,
      headingDeg: 90,
      pitchDeg: 0,
    });
    expect(ellipsoid.getPositionElevation(pose.position)).toBeCloseTo(3000, 3);
    const east = new THREE.Vector3();
    const north = new THREE.Vector3();
    const up = new THREE.Vector3();
    ellipsoid.getEastNorthUpAxes(10 * DEG, 20 * DEG, east, north, up);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
      pose.quaternion,
    );
    expect(forward.dot(east)).toBeCloseTo(1, 9);
    const down = viewPoseEcef(ellipsoid, {
      lat: 10,
      lng: 20,
      altitudeKm: 3,
      headingDeg: 0,
      pitchDeg: -30,
    });
    const f2 = new THREE.Vector3(0, 0, -1).applyQuaternion(down.quaternion);
    expect(Math.asin(f2.dot(up)) / DEG).toBeCloseTo(-30, 6);
    expect(f2.dot(north)).toBeGreaterThan(0);
  });

  // Why: a view straight down (pitch -90, how the Tour Viewer's approach
  // falls from space) is where `lookAt` has no up to cross with: its
  // right axis came out of rounding noise, different for each place, so a
  // camera flying straight down spun and tipped (up to 180 degrees) from
  // one frame to the next - a visible flicker. At every pitch, the poles of
  // the view included, the camera must look along the heading and pitch and
  // keep its right axis level, turned by the heading: straight down, the
  // heading is the turn about the view.
  it("is exact straight down and up: the heading turns the view about its axis", () => {
    const { view } = makeView();
    const ellipsoid = view.globe.tiles.ellipsoid;
    const east = new THREE.Vector3();
    const north = new THREE.Vector3();
    const up = new THREE.Vector3();
    const check = (
      lat: number,
      lng: number,
      headingDeg: number,
      pitchDeg: number,
    ) => {
      const pose = viewPoseEcef(ellipsoid, {
        lat,
        lng,
        altitudeKm: 500,
        headingDeg,
        pitchDeg,
      });
      ellipsoid.getEastNorthUpAxes(lat * DEG, lng * DEG, east, north, up);
      const h = headingDeg * DEG;
      const p = pitchDeg * DEG;
      const wantForward = east
        .clone()
        .multiplyScalar(Math.sin(h) * Math.cos(p))
        .addScaledVector(north, Math.cos(h) * Math.cos(p))
        .addScaledVector(up, Math.sin(p));
      const wantRight = east
        .clone()
        .multiplyScalar(Math.cos(h))
        .addScaledVector(north, -Math.sin(h));
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
        pose.quaternion,
      );
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(pose.quaternion);
      expect(Math.abs(pose.quaternion.length() - 1)).toBeLessThan(1e-9);
      expect(forward.distanceTo(wantForward)).toBeLessThan(1e-9);
      expect(right.distanceTo(wantRight)).toBeLessThan(1e-9);
    };
    // The approach's own path (from 35 degrees west and 12 south of
    // Munich, straight down, north up): random places alone hit the
    // noise only now and then; on this path it was most frames.
    for (let i = 0; i <= 100; i++) {
      check(36.14 + 0.12 * i, -23.42 + 0.35 * i, 0, -90);
    }
    fc.assert(
      fc.property(
        fc.double({ min: -85, max: 85, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.double({ min: 0, max: 360, noNaN: true, maxExcluded: true }),
        fc.constantFrom(-90, 90, -89.999999, 89.999999, -45, 0),
        check,
      ),
      { numRuns: 1000 },
    );
  });

  it("refuses a pose that is not finite", () => {
    const { view } = makeView();
    expect(() =>
      viewPoseEcef(view.globe.tiles.ellipsoid, {
        lat: Number.NaN,
        lng: 0,
        altitudeKm: 1,
        headingDeg: 0,
        pitchDeg: 0,
      }),
    ).toThrow(RangeError);
  });
});
