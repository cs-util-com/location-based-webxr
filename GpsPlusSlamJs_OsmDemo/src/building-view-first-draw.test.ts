import { afterEach, describe, expect, it, vi } from "vitest";

import { BuildingView } from "./building-view.js";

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
    firstDraw: { holds, cityArrived: vi.fn(), dispose: vi.fn() },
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

  // Why: a measurement leaves the canvas without the heat grid and asks for
  // a frame to put it back. A hold still running would keep the grid away.
  it("ends the hold before the light is measured on the canvas", () => {
    const order: string[] = [];
    const grid = { visible: true, traverse: vi.fn() };
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        cellMesh: grid,
        firstDraw: { drawnOutside: () => order.push("hold ended") },
        prepareFrame: vi.fn(),
        ao: { render: vi.fn(), reapply: vi.fn() },
        renderer: {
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
    expect(order).toEqual(["hold ended", "drawn", "frame asked for"]);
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
    const cityArrived = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        landUse: { setTint: vi.fn() },
        cityLook: { draw: vi.fn(() => ({ volumes: 0 })) },
        firstDraw: { cityArrived },
        reapplyArShadowCasting: vi.fn(),
        requestFrame: vi.fn(),
      },
    );
    const draw = (parts: Parts) =>
      BuildingView.prototype.render.call(view, { parts }, undefined);
    draw([]);
    expect(cityArrived).not.toHaveBeenCalled();
    draw([{} as Parts[number]]);
    expect(cityArrived).toHaveBeenCalledTimes(1);
  });
});
