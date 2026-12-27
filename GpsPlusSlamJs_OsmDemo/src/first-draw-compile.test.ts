import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import {
  compileOnly,
  compileUntilReady,
  createFirstDrawCompile,
} from "./first-draw-compile.js";
import type { CompileAheadRenderer } from "./world-compile-ahead.js";

/**
 * WHY THESE TESTS MATTER. three waits for a program's link the first time a
 * frame uses it, on the main thread: at the map's start that was over a
 * second in one frame, twice. The view therefore compiles before those two
 * frames and draws nothing until the programs are ready. What can go wrong
 * is a hold that never ends (the pane stays blank), so most cases here are
 * about the hold's end.
 */
function setup(options: { timeoutMs?: number } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const materials = [
    new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial(),
  ];
  const ready = new Map<unknown, boolean>(materials.map((m) => [m, false]));
  const gone = new Set<unknown>();
  const compile = vi.fn(
    (_scene: THREE.Object3D) => new Set<THREE.Material>(materials),
  );
  const render = vi.fn();
  const renderer: CompileAheadRenderer = {
    compile,
    render,
    getRenderTarget: () => null,
    debug: { checkShaderErrors: false, onShaderError: null },
    properties: {
      get: (m) =>
        gone.has(m)
          ? {}
          : { currentProgram: { isReady: () => ready.get(m) === true } },
    },
  };
  const released = vi.fn();
  const draw = vi.fn(() => renderer.render(scene, camera));
  const first = createFirstDrawCompile({
    renderer,
    draw,
    released,
    ...options,
  });
  return {
    renderer,
    first,
    compile,
    render,
    draw,
    released,
    materials,
    ready,
    gone,
    scene,
    camera,
  };
}

/**
 * A renderer whose one material has its program ready before anything asks,
 * and a pass that draws with it into a target of its own.
 */
function readyPass() {
  const material = new THREE.ShaderMaterial();
  const program = { isReady: () => true };
  let target: string | null = null;
  const pass = new THREE.Scene();
  pass.add(new THREE.Mesh(new THREE.PlaneGeometry(), material));
  const render = vi.fn();
  const compile = vi.fn(() => new Set<THREE.Material>([material]));
  const renderer: CompileAheadRenderer = {
    compile,
    render,
    getRenderTarget: () => target,
    debug: { checkShaderErrors: false, onShaderError: null },
    properties: { get: () => ({ currentProgram: program }) },
  };
  const draw = () => {
    target = "the pass's target";
    renderer.render(pass, new THREE.PerspectiveCamera());
    target = null;
  };
  return { renderer, render, compile, draw };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("compileOnly", () => {
  // Why: the sky's tables are drawn many times before the first frame, and
  // each real draw would wait for its shader's link. A renderer left turned
  // into a compiler would never draw again, not even after a throw.
  it("compiles instead of drawing, waits for nothing and puts the renderer back", () => {
    const { renderer, compile, render, scene, camera } = setup();
    const result = compileOnly(renderer, () => {
      renderer.render(scene, camera);
      return 7;
    });
    expect(result).toBe(7);
    expect(compile).toHaveBeenCalledExactlyOnceWith(scene, camera);
    expect(render).not.toHaveBeenCalled();
    expect(() =>
      compileOnly(renderer, () => {
        throw new Error("no context");
      }),
    ).toThrow("no context");
    renderer.render(scene, camera);
    expect(render).toHaveBeenCalledTimes(1);
  });
});

/**
 * WHY THESE TESTS MATTER. Every pass of these frames draws again in the next
 * real frame. Drawing one here because its programs happen to be ready costs
 * the whole pass for nothing, and the hold exists to keep the page free.
 */
describe("a pass whose programs are ready", () => {
  it("is not drawn by compileOnly", () => {
    const { renderer, render, compile, draw } = readyPass();
    compileOnly(renderer, draw);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
  });

  it("is not drawn by the hold's compile", () => {
    const { renderer, render, compile, draw } = readyPass();
    createFirstDrawCompile({ renderer, draw, released: vi.fn() }).holds();
    expect(compile).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
  });
});

describe("compileUntilReady", () => {
  // Why: the shadow switch holds every frame until this settles. A driver
  // that never reports a program ready must end in a failure the switch can
  // go back from, not in a picture that stands still for good.
  it("rejects when the programs are not ready within 15 s", async () => {
    const { renderer, scene, camera } = setup();
    const settled = vi.fn();
    const done = compileUntilReady(renderer, scene, camera).then(
      () => {
        settled("ready");
      },
      (error: unknown) => {
        settled(String(error));
      },
    );
    await vi.advanceTimersByTimeAsync(14_900);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("not ready in time"),
    );
    await done;
  });

  it("rejects when the compile throws", async () => {
    const { renderer, compile, scene, camera } = setup();
    compile.mockImplementation(() => {
      throw new Error("no context");
    });
    await expect(compileUntilReady(renderer, scene, camera)).rejects.toThrow(
      "no context",
    );
  });

  // Why: a light added meanwhile gives a material already waited for another
  // program. Not waited for, it links in the next frame, the stall the
  // switch holds its frames to avoid.
  it("waits for another program of a material it already waited for", async () => {
    const { renderer, compile, materials, scene, camera } = setup();
    const material = materials[0]!;
    const program = () => ({
      ready: false,
      isReady() {
        return this.ready;
      },
    });
    const first = program();
    const second = program();
    let current = first;
    compile.mockImplementation(() => new Set([material]));
    renderer.properties.get = () => ({ currentProgram: current });
    const settled = vi.fn();
    const done = compileUntilReady(renderer, scene, camera).then(settled);
    compile.mockImplementation(() => {
      current = second;
      return new Set([material]);
    });
    first.ready = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).not.toHaveBeenCalled();
    second.ready = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toHaveBeenCalledTimes(1);
    // It ends with the first compile that finds everything ready.
    expect(compile).toHaveBeenCalledTimes(3);
    await done;
  });
});

describe("createFirstDrawCompile", () => {
  // Why: this is the gain itself, and a second release or compile would
  // cost what the hold saves.
  it("holds the first frame until every program is ready, then releases once", () => {
    const { first, compile, released, materials, ready, scene, camera } =
      setup();
    expect(first.holds()).toBe(true);
    expect(compile).toHaveBeenCalledExactlyOnceWith(scene, camera);
    ready.set(materials[0], true);
    vi.advanceTimersByTime(100);
    expect(first.holds()).toBe(true);
    expect(released).not.toHaveBeenCalled();
    ready.set(materials[1], true);
    vi.advanceTimersByTime(100);
    expect(released).toHaveBeenCalledTimes(1);
    expect(first.holds()).toBe(false);
    // Asking while held must not compile the scene again each frame.
    expect(compile).toHaveBeenCalledTimes(1);
  });

  // Why: the haze patch, the city and the ambient occlusion all come from
  // the frame itself. Run with its draws turned into compiles, it gives the
  // programs a frame uses; run for real, it would wait for each of them.
  it("runs the frame's own draw once per compile, and draws nothing", () => {
    const { first, compile, render, draw, materials, ready } = setup();
    for (const m of materials) ready.set(m, true);
    first.holds();
    first.arrived("city");
    first.holds();
    first.holds();
    expect(draw).toHaveBeenCalledTimes(2);
    expect(compile).toHaveBeenCalledTimes(2);
    expect(render).not.toHaveBeenCalled();
  });

  // Why: the frame draws more than the scene. The ambient occlusion's passes
  // took over a second of links in the first frame with a city, after a hold
  // that had waited for the scene alone.
  it("waits for what the frame draws besides the scene too", () => {
    const { renderer, first, compile, draw, released, materials, ready } =
      setup();
    const pass = new THREE.Scene();
    const extra = new THREE.ShaderMaterial();
    draw.mockImplementation(() => {
      renderer.render(new THREE.Scene(), new THREE.PerspectiveCamera());
      renderer.render(pass, new THREE.PerspectiveCamera());
    });
    compile.mockImplementation(
      (scene) => new Set<THREE.Material>(scene === pass ? [extra] : materials),
    );
    ready.set(extra, false);
    for (const m of materials) ready.set(m, true);
    expect(first.holds()).toBe(true);
    vi.advanceTimersByTime(100);
    expect(released).not.toHaveBeenCalled();
    ready.set(extra, true);
    vi.advanceTimersByTime(100);
    expect(released).toHaveBeenCalledTimes(1);
  });

  // Why: with a warm shader cache the programs are ready at once, and a
  // hold would only cost a frame.
  it("does not hold when everything is ready at once", () => {
    const { first, released, materials, ready } = setup();
    for (const m of materials) ready.set(m, true);
    expect(first.holds()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(released).not.toHaveBeenCalled();
  });

  // Why: a hold per city would stop the picture at every ring update.
  it("holds again for the first city, and for no later one", () => {
    const { first, compile, materials, ready } = setup();
    for (const m of materials) ready.set(m, true);
    first.holds();
    first.arrived("city");
    expect(first.holds()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(2);
    first.arrived("city");
    first.holds();
    expect(compile).toHaveBeenCalledTimes(2);
  });

  // Why: a stored city can arrive while the first compile still runs. Its
  // materials are not in that compile, so its own must follow.
  it("compiles for a city that arrives during the first hold", () => {
    const { first, compile, released, materials, ready } = setup();
    first.holds();
    first.arrived("city");
    for (const m of materials) ready.set(m, true);
    vi.advanceTimersByTime(100);
    expect(released).toHaveBeenCalledTimes(1);
    expect(first.holds()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  // Why: the first forest tiles land while the city still compiles. Their
  // two programs were linked in the first frame with the city, 0.2 to 0.5 s
  // in which the page stood still. Later tiles bring no new program.
  it("compiles once more for the first forest, and for no later one", () => {
    const { first, compile, released, materials, ready } = setup();
    first.arrived("city");
    first.holds();
    first.arrived("forests");
    first.arrived("forests");
    for (const m of materials) ready.set(m, true);
    vi.advanceTimersByTime(100);
    expect(released).toHaveBeenCalledTimes(1);
    expect(first.holds()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(2);
    first.arrived("forests");
    first.holds();
    expect(compile).toHaveBeenCalledTimes(2);
  });

  // Why: three's own `compileAsync` reads a disposed material's program as
  // undefined, throws in its timer and never resolves. The ring replaces
  // city parts while the first ones still compile.
  it("does not wait for a material disposed while it compiled", () => {
    const { first, released, materials, ready, gone } = setup();
    first.holds();
    gone.add(materials[0]);
    ready.set(materials[1], true);
    vi.advanceTimersByTime(100);
    expect(released).toHaveBeenCalledTimes(1);
  });

  // Why: the compile call itself can block. Its time belongs to the limit,
  // or a slow phone waits longer than the limit says.
  it("counts the compile call against the time limit", () => {
    const { first, compile, released, materials } = setup({ timeoutMs: 500 });
    compile.mockImplementation(() => {
      vi.advanceTimersByTime(400);
      return new Set<THREE.Material>(materials);
    });
    expect(first.holds()).toBe(true);
    vi.advanceTimersByTime(150);
    expect(released).toHaveBeenCalledTimes(1);
  });

  // Why: past the limit a hold has nothing left to give; even one poll more
  // would cost a frame on the device that is slowest already.
  it("does not hold when the compile call alone passed the time limit", () => {
    const { first, compile, released, materials } = setup({ timeoutMs: 500 });
    compile.mockImplementation(() => {
      vi.advanceTimersByTime(600);
      return new Set<THREE.Material>(materials);
    });
    expect(first.holds()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(released).not.toHaveBeenCalled();
  });

  // Why: the light dialog draws the canvas without the heat grid to read it.
  // The frame that puts the grid back must not wait for the hold.
  it("ends the hold at once, with its one release, on a draw outside a frame", () => {
    const { first, released } = setup();
    first.holds();
    first.drawnOutside();
    expect(released).toHaveBeenCalledTimes(1);
    expect(first.holds()).toBe(false);
    first.drawnOutside();
    vi.advanceTimersByTime(60_000);
    expect(released).toHaveBeenCalledTimes(1);
  });

  // Why: a city can arrive in the hold that the dialog's draw ends. A compile
  // for it in the next frame would hold the very frame that puts the grid back.
  it("does not hold the frame after a draw outside a frame for a city that arrived before it", () => {
    const { first, compile, released } = setup();
    first.holds();
    first.arrived("city");
    first.drawnOutside();
    expect(first.holds()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(released).toHaveBeenCalledTimes(1);
  });

  // Why: the dialog can also read between a city's arrival and its first
  // frame, with no hold to end and so nothing to release.
  it("uses up a due compile without a release when no hold runs", () => {
    const { first, compile, released } = setup();
    first.drawnOutside();
    expect(released).not.toHaveBeenCalled();
    expect(first.holds()).toBe(false);
    expect(compile).not.toHaveBeenCalled();
    first.arrived("city");
    expect(first.holds()).toBe(true);
  });

  // Why: a driver that never reports a program ready must not leave the pane
  // blank.
  it("gives the frames back after the time limit", () => {
    const { first, released } = setup({ timeoutMs: 500 });
    first.holds();
    vi.advanceTimersByTime(400);
    expect(released).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(released).toHaveBeenCalledTimes(1);
    expect(first.holds()).toBe(false);
  });

  // Why: compiling ahead only saves time. When it throws, the frame must
  // still draw (three then compiles as it draws), and the reason must be
  // readable.
  it("draws without a hold when the compile throws, and says so", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { first, compile, released } = setup();
    compile.mockImplementation(() => {
      throw new Error("no context");
    });
    expect(first.holds()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(released).not.toHaveBeenCalled();
  });

  // Why: a frame requested after disposal draws into a freed context.
  it("releases nothing after dispose", () => {
    const { first, released, materials, ready } = setup();
    first.holds();
    first.dispose();
    for (const m of materials) ready.set(m, true);
    vi.advanceTimersByTime(60_000);
    expect(released).not.toHaveBeenCalled();
  });
});
