import { readFileSync } from "node:fs";

import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BuildingView } from "./building-view.js";
import { DEFAULT_LIGHT_SETTINGS } from "./light-settings.js";

type Parts = Parameters<BuildingView["render"]>[0]["parts"];

/**
 * WHY THESE TESTS MATTER. The frame callback is the only place that keeps
 * the first frame, and the first with a city, from waiting for their
 * shaders (`first-draw-compile.ts`). `BuildingView` builds a
 * `WebGLRenderer` and cannot be constructed here, so these run the REAL
 * methods on a minimal view.
 */
afterEach(() => vi.unstubAllGlobals());

function minimalView(holds: () => boolean) {
  const callbacks: ((atMs: number) => void)[] = [];
  vi.stubGlobal("requestAnimationFrame", (run: (atMs: number) => void) =>
    callbacks.push(run),
  );
  const drawFrame = vi.fn();
  const task = vi.fn();
  const view = Object.assign(Object.create(BuildingView.prototype) as object, {
    suspended: false,
    framesHeld: false,
    frame: undefined as number | undefined,
    firstDraw: { holds, arrived: vi.fn(), dispose: vi.fn() },
    skyDraw: { holds: () => false, dispose: vi.fn() },
    drawFrame,
    frameTask: task as (() => void) | undefined,
  });
  const requestFrame = () => {
    (
      BuildingView.prototype as unknown as { requestFrame(this: unknown): void }
    ).requestFrame.call(view);
  };
  return { view, callbacks, drawFrame, task, requestFrame };
}

/** A sky whose every change draws, on the view's renderer. */
function viewWithSky(skyDue: boolean) {
  const order: string[] = [];
  const renderer = {
    render: () => order.push("drawn"),
    compile: () => {
      order.push("compiled");
      return new Set();
    },
    properties: { get: () => ({}) },
    getRenderTarget: () => null,
    debug: { checkShaderErrors: false, onShaderError: null },
  };
  const draws = (name: string) => () => {
    order.push(name);
    (renderer.render as (scene: object) => void)({});
    return { x: 0, y: 1, z: 0 };
  };
  const { view, callbacks, requestFrame } = minimalView(() => false);
  Object.assign(view, {
    skyDue,
    renderer,
    atmosphere: {
      setSun: draws("sun"),
      setWeather: draws("weather"),
      setLight: draws("light"),
      rebuildsAirFor: () => false,
      redraw: draws("sky again"),
      setCloudShadows: vi.fn(),
    },
    finishSunStep: vi.fn(),
    drawFrame: () => order.push("frame"),
  });
  const aimSun = () => {
    (BuildingView.prototype as unknown as { aimSun(): void }).aimSun.call(view);
  };
  return { view, order, callbacks, requestFrame, aimSun };
}

/**
 * WHY THESE TESTS MATTER. The sky's tables and the environment bake drew in
 * the view's constructor, and each waited for its own shader: one to three
 * seconds in which the page stood still, before the first picture.
 */
describe("BuildingView's sky before the first frame", () => {
  it("compiles the sky's shaders without waiting, then draws it for the first frame", () => {
    const { view, order, callbacks, requestFrame, aimSun } = viewWithSky(true);
    aimSun();
    // The live weather can land before the first frame as well.
    BuildingView.prototype.setWeather.call(view, null);
    expect(order).toEqual(["sun", "compiled", "weather", "compiled"]);
    order.length = 0;
    // The weather asked for a frame already; the queued task runs first, so
    // a sun step in it is part of the one draw.
    Object.assign(view, { frameTask: aimSun });
    callbacks.shift()?.(16);
    // Without the second draw the scene would keep empty tables: a black
    // sky and no light on any surface.
    expect(order).toEqual(["sun", "compiled", "sky again", "drawn", "frame"]);
    order.length = 0;
    requestFrame();
    callbacks.shift()?.(32);
    expect(order).toEqual(["frame"]);
  });

  // Why: the time slider and the light dialog can move the sun before the
  // first frame. Drawn at once, that step waits for each of the sky's
  // shaders in turn, the standstill the first aim no longer has.
  it("only compiles the sky for a sun step before the first frame", () => {
    const { view, order } = viewWithSky(true);
    const light = { haze: { visibilityKm: 40 } };
    Object.assign(view, {
      viewFog: { near: 0, far: 100 },
      requestFrame: vi.fn(),
    });
    BuildingView.prototype.setSunAndLight.call(
      view,
      { elevationRad: 0.5, azimuthRad: 1 },
      {} as never,
      light as never,
    );
    expect(order).toEqual(["light", "compiled"]);
  });

  // Why: the lamps and the base light know the time of day from here alone.
  // Without these calls the night stays dark, and no error says so.
  it("tells the lamps, the cars and the base light where the sun is, at every step", () => {
    const setSunHeight = vi.fn();
    const setSunOfCars = vi.fn();
    const setSun = vi.fn();
    const setLifeSun = vi.fn();
    const sun = {
      position: { set: vi.fn(), copy: vi.fn() },
      target: { position: { set: vi.fn() }, updateMatrixWorld: vi.fn() },
    };
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cityShadows: { sunChanged: vi.fn() },
        nightStreets: { setSunHeight },
        near: { traffic: { setSun: setSunOfCars } },
        nightBase: { setSun },
        life: { setSun: setLifeSun },
        sunAngles: { elevationRad: -0.2, azimuthRad: 1 },
        sunSteps: 0,
        container: { dataset: {} },
        sun,
        groundUniforms: { uPaintSunDir: { value: new Vector3() } },
        cityLook: { setSurfaceGain: vi.fn() },
        lightSettings: DEFAULT_LIGHT_SETTINGS,
      },
    );
    const step = (direction: Vector3) => {
      (
        BuildingView.prototype as unknown as {
          finishSunStep(this: unknown, direction: Vector3): void;
        }
      ).finishSunStep.call(view, direction);
    };
    step(new Vector3(0.6, -0.2, 0.7));
    Object.assign(view, { sunAngles: { elevationRad: 0.4, azimuthRad: 1 } });
    step(new Vector3(0.6, 0.4, 0.7));
    expect(setSunHeight.mock.calls).toEqual([[-0.2], [0.4]]);
    expect(setSun.mock.calls).toEqual([[-0.2], [0.4]]);
    // Without it the pigeons are out at midnight.
    const directions = [
      [0.6, -0.2, 0.7],
      [0.6, 0.4, 0.7],
    ];
    expect(setLifeSun.mock.calls).toEqual(directions);
    // And without this one the cars drive unlit at night.
    expect(setSunOfCars.mock.calls).toEqual(directions);
  });

  // Why: a lost context can make the one draw of the sky throw. Counted as
  // drawn, the scene would keep empty tables, a black sky and no light, for
  // good. And a sky that always throws must not stop the frames.
  it("draws the sky again in the next frame after its draw threw", () => {
    const { view, order, callbacks, requestFrame } = viewWithSky(true);
    const redraw = vi.fn((): void => {
      throw new Error("context lost");
    });
    Object.assign(view, {
      atmosphere: { redraw },
      frameTask: undefined,
      runFrameTask: vi.fn(),
    });
    for (const attempt of [1, 2, 3]) {
      requestFrame();
      expect(() => callbacks.shift()?.(16 * attempt)).toThrow("context lost");
      expect(redraw).toHaveBeenCalledTimes(attempt);
      expect(order).toEqual(Array(attempt).fill("frame"));
    }
    redraw.mockImplementation(() => undefined);
    requestFrame();
    callbacks.shift()?.(64);
    requestFrame();
    callbacks.shift()?.(80);
    expect(redraw).toHaveBeenCalledTimes(4);
  });

  it("draws the sky at once after the first frame", () => {
    const { order, aimSun } = viewWithSky(false);
    aimSun();
    expect(order).toEqual(["sun", "drawn"]);
  });

  // Why: an AR session borrows the scene and draws it without this view's
  // frames; it must not get the lights of a sky that was never drawn.
  it("draws the sky before an AR session takes the scene", () => {
    const { view, order } = viewWithSky(true);
    Object.assign(view, {
      cityShadows: { suspend: vi.fn() },
      container: { style: {} },
      frameTask: undefined,
    });
    BuildingView.prototype.suspend.call(view);
    expect(order).toEqual(["sky again", "drawn"]);
  });

  // Why: AR draws the city's own roads and houses over the camera's picture. At
  // night the page's lamps and base light would glow in a real street.
  it("switches the night's own lights off for an AR session and on after it", () => {
    const { view } = viewWithSky(true);
    const nightStreets = { setEnabled: vi.fn() };
    const nightBase = { setEnabled: vi.fn() };
    Object.assign(view, {
      atmosphere: { redraw: vi.fn(), setCloudShadows: vi.fn() },
      cityShadows: { suspend: vi.fn(), resume: vi.fn() },
      container: { style: {} },
      frameTask: undefined,
      nightStreets,
      nightBase,
    });
    BuildingView.prototype.suspend.call(view);
    BuildingView.prototype.resume.call(view);
    for (const { setEnabled } of [nightStreets, nightBase]) {
      expect(setEnabled.mock.calls).toEqual([[false], [true]]);
    }
  });

  // Why: an AR start calls `suspend` once and goes on with its own steps. A
  // sky that cannot be drawn must not stop them, nor leave the shadow maps'
  // memory taken and the map's canvas over the camera picture.
  it("hides the view for an AR session also when the sky's draw throws", () => {
    const { view } = viewWithSky(true);
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const lost = new Error("context lost");
    const suspendShadows = vi.fn();
    const frameTask = vi.fn();
    const container = { style: { visibility: "" } };
    Object.assign(view, {
      atmosphere: {
        redraw: () => {
          throw lost;
        },
        setCloudShadows: vi.fn(),
      },
      cityShadows: { suspend: suspendShadows },
      container,
      frameTask,
    });
    try {
      BuildingView.prototype.suspend.call(view);
      expect(suspendShadows).toHaveBeenCalledTimes(1);
      expect(frameTask).toHaveBeenCalledTimes(1);
      expect(container.style.visibility).toBe("hidden");
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String), lost);
      // Still due: the first frame after the session draws it.
      expect(view).toHaveProperty("skyDue", true);
    } finally {
      warn.mockRestore();
    }
  });

  // Why: the hold waits only for the shaders its own draw uses; without the
  // sky in it, the first frame would wait for the sky's.
  it("has the sky in the draw that is compiled before the first frame", () => {
    const hold = /createFirstDrawCompile\(\{[\s\S]*?\n {4}\}\);/.exec(
      readFileSync(new URL("./building-view.ts", import.meta.url), "utf8"),
    );
    expect(hold?.[0]).toMatch(
      /if \(this\.skyDue\) this\.atmosphere\.redraw\(\);[\s\S]*this\.renderer\.render\(/,
    );
  });
});

/**
 * WHY THESE TESTS MATTER. With the globe in front the city's shaders must not
 * hold the frames, but the first frame draws the sky, whose light the globe's
 * first picture takes. Drawn before its shaders were linked it stopped the
 * page for about a second, the longest standstill of the start.
 */
describe("BuildingView's first frame with the globe in front", () => {
  function behindGlobe(skyDue: boolean) {
    const cityHolds = vi.fn(() => true);
    const made = minimalView(cityHolds);
    const order: string[] = [];
    const sky = { held: true, asked: vi.fn() };
    Object.assign(made.view, {
      world: { drawsAlone: () => true },
      skyDue,
      skyDraw: {
        holds: () => {
          sky.asked();
          return sky.held;
        },
      },
      atmosphere: { redraw: () => order.push("sky") },
      drawFrame: () => order.push("frame"),
    });
    return { ...made, cityHolds, order, sky };
  }

  it("waits for the sky's shaders, then draws the sky and the frame", () => {
    const { callbacks, cityHolds, order, sky, task, requestFrame } =
      behindGlobe(true);
    requestFrame();
    callbacks.shift()?.(16);
    expect(order).toEqual([]);
    expect(task).not.toHaveBeenCalled();
    sky.held = false;
    requestFrame();
    callbacks.shift()?.(32);
    expect(order).toEqual(["sky", "frame"]);
    expect(task).toHaveBeenCalledTimes(1);
    expect(cityHolds).not.toHaveBeenCalled();
  });

  it("holds no frame once the sky is drawn", () => {
    const { callbacks, order, sky, requestFrame } = behindGlobe(false);
    requestFrame();
    callbacks.shift()?.(16);
    expect(order).toEqual(["frame"]);
    expect(sky.asked).not.toHaveBeenCalled();
  });

  // Why: a wait for anything but the sky would bring back the wait for the
  // city's shaders, a second or more in which the globe could be seen.
  it("compiles the sky alone for that wait", () => {
    const source = readFileSync(
      new URL("./building-view.ts", import.meta.url),
      "utf8",
    );
    expect(source).toMatch(
      /this\.skyDraw = createFirstDrawCompile\(\{\s*renderer: this\.renderer,\s*draw: \(\) => this\.atmosphere\.redraw\(\),\s*released: \(\) => this\.requestFrame\(\),\s*\}\);/,
    );
  });
});

describe("BuildingView's frames while the first draw compiles", () => {
  it("draws nothing while held, then draws with the queued task", () => {
    let held = true;
    const { view, callbacks, drawFrame, task, requestFrame } = minimalView(
      () => held,
    );
    requestFrame();
    callbacks.shift()?.(16);
    expect(drawFrame).not.toHaveBeenCalled();
    // A sun step queued for this frame must not be lost with it.
    expect(task).not.toHaveBeenCalled();
    // Otherwise the release's own request would be taken for a repeat, and
    // the view would never draw again.
    expect(view.frame).toBeUndefined();
    held = false;
    requestFrame();
    callbacks.shift()?.(32);
    expect(task).toHaveBeenCalledTimes(1);
    expect(drawFrame).toHaveBeenCalledExactlyOnceWith(32);
  });

  // Why: a new size clears the canvas. Set while the frames are held it
  // left the pane blank until the hold ended, a second or more; the old
  // picture, stretched by the style sheet, has to stay up until then.
  it("keeps the picture through a resize until the next frame is drawn", () => {
    let held = true;
    const { view, callbacks, drawFrame, requestFrame } = minimalView(
      () => held,
    );
    const setSize = vi.fn();
    const camera = { aspect: 1, updateProjectionMatrix: vi.fn() };
    Object.assign(view, {
      container: { clientWidth: 300, clientHeight: 200 },
      renderer: { setSize },
      camera,
    });
    BuildingView.prototype.resize.call(view);
    callbacks.shift()?.(16);
    expect(setSize).not.toHaveBeenCalled();
    held = false;
    drawFrame.mockImplementation(() => {
      expect(setSize).toHaveBeenCalledExactlyOnceWith(300, 200, false);
      expect(camera.aspect).toBe(1.5);
    });
    requestFrame();
    callbacks.shift()?.(32);
    expect(drawFrame).toHaveBeenCalledTimes(1);
    // Only once: a frame without a resize must not clear the canvas.
    requestFrame();
    callbacks.shift()?.(48);
    expect(setSize).toHaveBeenCalledTimes(1);
  });

  // Why: a measurement leaves the canvas without the heat grid and asks for
  // a frame to put it back. A hold still running would keep the grid away.
  // It also reads the canvas, so a size still due has to be set first.
  it("ends the hold before the light is measured on the canvas", () => {
    const order: string[] = [];
    const grid = { visible: true, traverse: vi.fn() };
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cellMesh: grid,
        sizeDue: true,
        skyDue: true,
        atmosphere: { redraw: () => order.push("sky drawn") },
        container: { clientWidth: 300, clientHeight: 200 },
        camera: { updateProjectionMatrix: vi.fn() },
        firstDraw: { drawnOutside: () => order.push("hold ended") },
        prepareFrame: vi.fn(),
        ao: { render: vi.fn(), reapply: vi.fn() },
        renderer: {
          setSize: () => order.push("size set"),
          render: () => order.push("drawn"),
          getContext: () => ({
            drawingBufferWidth: 1,
            drawingBufferHeight: 1,
            readPixels: vi.fn(),
          }),
        },
        requestFrame: () => order.push("frame asked for"),
      },
    );
    BuildingView.prototype.measureLight.call(view, { withMargin: false });
    expect(order).toEqual([
      "hold ended",
      "size set",
      "sky drawn",
      "drawn",
      "frame asked for",
    ]);
  });

  // Why: a clear that draws by itself waits for the links the hold is there
  // to avoid. A frame repaints the emptied view as well.
  it("repaints a cleared scene with a frame, not past the hold", () => {
    const requestFrame = vi.fn();
    const render = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cityLook: { draw: vi.fn() },
        clearUnderground: vi.fn(),
        prepareFrame: vi.fn(),
        renderer: { render },
        requestFrame,
      },
    );
    BuildingView.prototype.clearScene.call(view);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
  });

  // Why: the lamps, the haze and the far town belong to the city that was
  // drawn. Kept after it is gone they glow over empty ground and veil a place
  // from the edge of another.
  it("takes the lamps and the surroundings away with a cleared city", () => {
    const group = {};
    const nightStreets = { setCity: vi.fn() };
    const surroundings = { clear: vi.fn() };
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cityLook: { draw: vi.fn() },
        clearUnderground: vi.fn(),
        requestFrame: vi.fn(),
        group,
        nightStreets,
        surroundings,
      },
    );
    BuildingView.prototype.clearScene.call(view);
    expect(nightStreets.setCity.mock.calls).toEqual([[{ parts: [] }, group]]);
    expect(surroundings.clear).toHaveBeenCalledTimes(1);
  });

  // Why: the lamps stand along the roads. With the roads switched off they
  // would mark streets nobody can see, and they must come back with them.
  it("draws the lamps only while the roads are drawn", () => {
    const setCity = vi.fn();
    const group = {};
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cityLook: { draw: () => ({ volumes: 0 }) },
        landUse: { setTint: vi.fn() },
        firstDraw: { arrived: vi.fn() },
        loadMarks: {},
        reapplyArShadowCasting: vi.fn(),
        requestFrame: vi.fn(),
        group,
        nightStreets: { setCity },
      },
    );
    const city = { parts: [{}] } as never;
    const drawn = (layers?: { roads: boolean }) => {
      setCity.mockClear();
      BuildingView.prototype.render.call(view, city, undefined, layers);
      return setCity.mock.calls;
    };
    expect(drawn({ roads: true })).toEqual([[city, group]]);
    expect(drawn({ roads: false })).toEqual([[{ parts: [] }, group]]);
    expect(drawn()).toEqual([[city, group]]);
  });

  // Why: the forests' meshes are made when they are given the eye. Without
  // it the compile finds none, and the frame waits for their links.
  it("gives the forests the eye in the draw that is compiled", () => {
    const hold = /createFirstDrawCompile\(\{[\s\S]*?\n {4}\}\);/.exec(
      readFileSync(new URL("./building-view.ts", import.meta.url), "utf8"),
    );
    expect(hold?.[0]).toMatch(
      /this\.forests\?\.setEye\(this\.camera\);[\s\S]*this\.renderer\.render\(/,
    );
  });

  // Why: the last layer switched off and a new place clear the scene too, and
  // the city comes back after both. A clear that frees the kept materials
  // links every program of the city again then, which blocks the page.
  it("clears the scene by drawing no city, which keeps the programs", () => {
    const cityLook = { draw: vi.fn(), clear: vi.fn() };
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      { cityLook, clearUnderground: vi.fn(), requestFrame: vi.fn() },
    );
    BuildingView.prototype.clearScene.call(view);
    expect(cityLook.draw).toHaveBeenCalledExactlyOnceWith(
      { parts: [] },
      undefined,
      undefined,
    );
    expect(cityLook.clear).not.toHaveBeenCalled();
  });

  // Why: an empty city (a place without data yet) must not use up the one
  // hold that the first real city needs.
  it("announces a city only when it has parts", () => {
    const arrived = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        landUse: { setTint: vi.fn() },
        cityLook: { draw: vi.fn(() => ({ volumes: 0 })) },
        firstDraw: { arrived },
        reapplyArShadowCasting: vi.fn(),
        requestFrame: vi.fn(),
      },
    );
    const draw = (parts: Parts) =>
      BuildingView.prototype.render.call(view, { parts }, undefined);
    draw([]);
    expect(arrived).not.toHaveBeenCalled();
    draw([{} as Parts[number]]);
    expect(arrived).toHaveBeenCalledExactlyOnceWith("city");
  });
});
