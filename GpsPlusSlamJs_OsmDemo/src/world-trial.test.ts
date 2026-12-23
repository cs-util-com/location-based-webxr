// @vitest-environment jsdom
/**
 * `world-trial.ts`: when the globe around the city is loaded, drawn and
 * freed.
 *
 * Why these tests matter: the globe costs megabytes and a second renderer's
 * worth of textures. Fetched before the zoom-out it would slow every start
 * with the switch; shown before its terrain is there it would put a hole
 * under the city; kept while AR runs it would take the memory AR needs; and
 * an error in it must leave the city on screen, not a dead page.
 *
 * @see world-trial.ts.md
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";

import type { WorldGlobe, WorldParts } from "./world-globe.js";
import type { WorldMode } from "./world-hand-over.js";
import { createWorldTrial, WORLD_TRIAL } from "./world-trial.js";
import { WORLD_FADE } from "./world-fade.js";

const FARTHEST_M = 20_000_000;

const flush = () => new Promise((done) => setTimeout(done, 0));

interface FakeProgram {
  readonly name: string;
  polls: number;
  readonly failure: string | undefined;
  diagnostics?: { runnable: boolean; programLog: string };
  isReady(): boolean;
  getUniforms(): unknown;
}

/**
 * A renderer whose programs behave as three's with parallel compiles: a
 * compile starts one and returns, it is ready after `readyAfter` polls,
 * and a draw that needs a program not ready (or not there) waits on its
 * link: a stall, the freeze this switch had.
 */
function fakeRenderer(opts: { readyAfter: number; failing?: string }) {
  const programs = new Map<Material, FakeProgram>();
  const made: FakeProgram[] = [];
  /** The fade's opacity at each of its draws. */
  const fades: number[] = [];
  let stalls = 0;
  const make = (m: Material): FakeProgram => {
    const p: FakeProgram = {
      name: m.name,
      polls: 0,
      failure: m.name === opts.failing ? "too many varyings" : undefined,
      isReady: () => p.polls++ >= opts.readyAfter,
      getUniforms() {
        if (renderer.debug.checkShaderErrors && p.diagnostics === undefined) {
          p.diagnostics = {
            runnable: p.failure === undefined,
            programLog: p.failure ?? "",
          };
        }
        return {};
      },
    };
    programs.set(m, p);
    made.push(p);
    renderer.info.programs.push(p);
    return p;
  };
  const materialsOf = (scene: Scene) => {
    const found = new Set<Material>();
    scene.traverse((o) => {
      const m = (o as Mesh).material as Material | undefined;
      if (m !== undefined) found.add(m);
    });
    return found;
  };
  const renderer = {
    info: { autoReset: true, reset: vi.fn(), programs: [] as FakeProgram[] },
    debug: { checkShaderErrors: false, onShaderError: null },
    properties: { get: (m: Material) => ({ currentProgram: programs.get(m) }) },
    autoClear: true,
    setRenderTarget: vi.fn(),
    getRenderTarget: () => null,
    getDrawingBufferSize: (size: { set(x: number, y: number): unknown }) =>
      size.set(640, 400),
    copyFramebufferToTexture: vi.fn(),
    compile: vi.fn((scene: Scene) => {
      const found = materialsOf(scene);
      for (const m of found) if (!programs.has(m)) make(m);
      return found;
    }),
    render: vi.fn((scene: Scene, _camera?: unknown) => {
      for (const m of materialsOf(scene)) {
        if (m.name === "world-fade") {
          const { uniforms } = m as Material & {
            uniforms: Record<string, { value: number }>;
          };
          fades.push(uniforms["uOpacity"]!.value);
        }
        const p = programs.get(m) ?? make(m);
        if (!p.isReady()) stalls += 1;
        p.polls = Number.POSITIVE_INFINITY;
      }
    }),
  };
  return { renderer, made, fades, stalls: () => stalls };
}

/** The globe's own scene: what its frames draw. */
function globeScene() {
  const scene = new Scene();
  for (const name of ["globe sky", "globe ground", "space air"]) {
    const material = new MeshBasicMaterial();
    material.name = name;
    scene.add(new Mesh(undefined, material));
  }
  return scene;
}

function setup(
  mode: WorldMode,
  options: {
    runSeconds?: number;
    maxDistance?: number;
    loadFails?: boolean;
    loadHangs?: boolean;
    standAtM?: number;
    /** The polls a program needs before it is ready. */
    readyAfter?: number;
    /** The name of a globe program that does not link. */
    failing?: string;
    savesData?: boolean;
    /** The camera's distance when the page opens. */
    fromM?: number;
  } = {},
) {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 600, 800).setLength(options.fromM ?? 1000);
  const controls = {
    target: new Vector3(),
    maxDistance: options.maxDistance ?? 4800,
    maxPolarAngle: 1.5,
    zoomSpeed: 1,
    mouseButtons: { LEFT: 2 },
    touches: { ONE: 1 },
  };
  const container = document.createElement("div");
  const gpu = fakeRenderer({
    readyAfter: options.readyAfter ?? 0,
    ...(options.failing === undefined ? {} : { failing: options.failing }),
  });
  const { renderer } = gpu;
  const world = { ready: false, land: true, throws: false };
  const drawn = globeScene();
  const city = new Group();
  city.add(new Mesh(undefined, new MeshBasicMaterial()));
  drawn.add(city);
  const globe = {
    frame: vi.fn((_distanceM: number, _shown: boolean) => {
      if (world.throws) throw new Error("context lost");
      renderer.render(drawn, camera);
    }),
    redrawTables: vi.fn(),
    setCoarse: vi.fn<(coarse: boolean) => void>(),
    ready: () => world.ready,
    landIn: () => world.land,
    farthestM: () => FARTHEST_M,
    credits: [{ full: "A map maker", href: "https://example.org/" }],
    note: "A note",
    dispose: vi.fn(),
  } satisfies WorldGlobe;
  const loadGlobe = vi.fn(() => {
    if (options.loadHangs === true) {
      return new Promise<() => WorldGlobe>(() => undefined);
    }
    return options.loadFails === true
      ? Promise.reject(new Error("offline"))
      : Promise.resolve(() => globe);
  });
  const lit = new MeshStandardMaterial();
  const setCloudShadowShare = vi.fn<(share: number) => void>();
  const requestFrame = vi.fn();
  const trial = createWorldTrial({
    mode,
    runSeconds: options.runSeconds,
    standAtM: options.standAtM,
    parts: {
      camera,
      controls,
      container,
      renderer,
      scene: new Scene(),
      city,
      ground: new Mesh(undefined, lit),
      groundMaterials: { lit, ramp: new MeshBasicMaterial() },
      groundNeutral: () => 0x808080,
      terrain: () => ({}),
      atmosphere: { setCloudShadowShare },
    } as unknown as WorldParts,
    loadGlobe,
    globe: {
      anchor: () => ({ lat: 1, lng: 2 }),
      sunMs: () => 0,
      coarsePointer: false,
      savesData: options.savesData === true,
    },
    requestFrame,
  });
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: "",
    fragmentShader: "",
  };
  lit.onBeforeCompile(
    shader as unknown as WebGLProgramParametersWithUniforms,
    {} as WebGLRenderer,
  );
  /** Whether the ground is drawn in the far view's colours. */
  const farGround = () => shader.uniforms["baseOn"]?.value === 1;
  const standAt = (m: number) => {
    camera.position.sub(controls.target).setLength(m).add(controls.target);
  };
  /** One of the view's frames, as `BuildingView` runs it; true when the
   *  globe drew it. */
  const frame = (atMs: number) => {
    trial.driveCamera(atMs);
    const globeDrew = trial.draw(atMs);
    trial.afterFrame(atMs);
    return globeDrew;
  };
  return {
    trial,
    camera,
    controls,
    container,
    renderer,
    gpu,
    globe,
    globeScene: drawn,
    city,
    loadGlobe,
    requestFrame,
    world,
    standAt,
    frame,
    farGround,
    setCloudShadowShare,
    cloudShadowShare: () => setCloudShadowShare.mock.lastCall?.[0],
    distanceM: () => camera.position.distanceTo(controls.target),
  };
}

/**
 * Out to 3 km with the globe loaded and drawn. Its frames after the load:
 * the one its making filled, one that compiles its programs (ready at
 * once here), then those that draw it unseen until it is shown.
 */
async function outAtTheGlobe(mode: WorldMode = "zoom", maxDistance?: number) {
  const t = setup(mode, maxDistance === undefined ? {} : { maxDistance });
  t.trial.start();
  t.standAt(3000);
  t.frame(0);
  await flush();
  t.frame(100);
  t.frame(200);
  t.world.ready = true;
  expect(t.frame(100 + WORLD_TRIAL.minLoadMs)).toBe(true);
  return t;
}

/**
 * WHY: only a globe that draws casts a shadow of its own. A city that faded
 * its shadows while the globe still loads, or kept them faded after it
 * failed, would be sunlit under a clouded sky.
 */
describe("the city's cloud shadows", () => {
  it("are whole at every height until the globe draws", () => {
    const t = setup("zoom");
    t.trial.start();
    t.frame(0);
    expect(t.cloudShadowShare()).toBe(1);
    t.camera.position.set(0, 3000, 2000);
    t.frame(100);
    expect(t.container.dataset["world"]).toBe("loading");
    expect(t.cloudShadowShare()).toBe(1);
  });

  it("are left to the globe while it draws, and whole again after it", async () => {
    const t = await outAtTheGlobe();
    t.globe.frame.mockImplementation(() => t.setCloudShadowShare(0.25));
    t.frame(1e6);
    expect(t.cloudShadowShare()).toBe(0.25);
    t.trial.release();
    expect(t.cloudShadowShare()).toBe(1);
  });

  it("are whole again in the city's frame after the globe throws", async () => {
    const t = await outAtTheGlobe();
    t.globe.frame.mockImplementation(() => {
      t.setCloudShadowShare(0.25);
      throw new Error("context lost");
    });
    expect(t.frame(1e6)).toBe(false);
    expect(t.cloudShadowShare()).toBe(1);
  });

  it("are whole at every height once the globe has failed", async () => {
    const t = setup("zoom", { loadFails: true });
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.camera.position.set(0, 5000, 100);
    t.frame(100);
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.cloudShadowShare()).toBe(1);
  });
});

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

/** A link from far out, its globe loaded and its first frame drawn. */
async function openedFromFar(
  meanwhile?: (t: ReturnType<typeof setup>) => void,
) {
  const t = setup("zoom", { standAtM: 30_000 });
  t.standAt(4800);
  t.trial.start();
  t.frame(0);
  await flush();
  t.frame(100);
  t.frame(200);
  expect(t.distanceM()).toBeCloseTo(4800, 3);
  meanwhile?.(t);
  t.world.ready = true;
  t.frame(100 + WORLD_TRIAL.minLoadMs);
  return t;
}

describe("the ground's colours", () => {
  // Why this matters: the base colour belongs to the globe beside it. Near
  // the ground, in AR and when the globe failed, the city is alone and its
  // ground has to be its own.
  it("are the far view's only while the globe is wanted from far out", async () => {
    const t = await outAtTheGlobe();
    expect(t.farGround()).toBe(true);
    t.standAt(1000);
    t.frame(5000);
    expect(t.farGround()).toBe(false);
    t.standAt(3000);
    t.frame(5100);
    expect(t.farGround()).toBe(true);
    t.trial.release();
    expect(t.farGround()).toBe(false);
  });

  // Why this matters: the city draws alone between 1.5 and 2 km and while the
  // globe loads. Colours that waited for the globe would jump as it appears.
  it("are the far view's already while the city waits for the globe", async () => {
    const t = setup("zoom");
    t.trial.start();
    t.standAt(1800);
    expect(t.frame(0)).toBe(false);
    expect(t.farGround()).toBe(true);
    t.standAt(3000);
    expect(t.frame(100)).toBe(false);
    expect(t.farGround()).toBe(true);
    await flush();
  });

  it("are the city's own after the globe failed", async () => {
    const t = await outAtTheGlobe();
    t.world.throws = true;
    t.frame(5000);
    expect(t.farGround()).toBe(false);
    t.frame(5100);
    expect(t.farGround()).toBe(false);
  });
});

describe("a link that names a camera far out", () => {
  // Why this matters: the camera is held near the city until the globe
  // stands, so without this a link from 30 km opens at 5 km.
  it("stands there after the globe's first frame, once", async () => {
    const t = await openedFromFar();
    expect(t.globe.frame).toHaveBeenLastCalledWith(expect.closeTo(4800), true);
    expect(t.distanceM()).toBeCloseTo(30_000, 3);
    // The direction is the link's too.
    const { x, y, z } = t.camera.position;
    expect([x, y / 30_000, z / 30_000]).toEqual([
      0,
      expect.closeTo(0.6),
      expect.closeTo(0.8),
    ]);
    t.standAt(3000);
    t.frame(5000);
    expect(t.distanceM()).toBeCloseTo(3000, 3);
  });

  // Why this matters: an `orbit` starts from such a callback and circles at
  // the distance it finds there.
  it("stands there before those waiting for the globe are told", async () => {
    const seen: number[] = [];
    const t = await openedFromFar(({ trial, distanceM }) => {
      trial.whenDrawn(() => seen.push(distanceM()));
    });
    expect(seen).toEqual([expect.closeTo(30_000, 3)]);
    expect(t.globe.frame).toHaveBeenLastCalledWith(expect.closeTo(4800), true);
  });

  // Why this matters: a jump to 30 km under a person's finger takes away the
  // view they have just chosen.
  it("leaves the camera where the user put it meanwhile", async () => {
    const t = await openedFromFar(({ trial, standAt }) => {
      standAt(4000);
      trial.tookCamera();
    });
    expect(t.distanceM()).toBeCloseTo(4000, 3);
  });

  // Why this matters: the address keeps the link's distance as long as the
  // camera is still to go there, and must not name it once the user has moved.
  it("says which distance is still to come", async () => {
    const pending: (number | undefined)[] = [];
    const t = await openedFromFar(({ trial }) => {
      pending.push(trial.linkDistanceM());
    });
    pending.push(t.trial.linkDistanceM());
    expect(pending).toEqual([30_000, undefined]);
    await openedFromFar(({ trial }) => {
      trial.tookCamera();
      expect(trial.linkDistanceM()).toBeUndefined();
    });
  });

  // Why this matters: without a globe the camera never goes there, so the
  // address must name the distance the page stands at.
  it("gives the distance up when the globe fails", async () => {
    const t = await openedFromFar(({ world }) => {
      world.throws = true;
    });
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.trial.linkDistanceM()).toBeUndefined();
  });

  // Why this matters: a globe closed before it drew (an AR session) must not
  // throw the camera out when the page comes back to it later.
  it("forgets the distance when the globe is let go", async () => {
    const t = await openedFromFar(({ trial }) => {
      trial.release();
    });
    expect(t.distanceM()).toBeCloseTo(4800, 3);
  });
});

describe("createWorldTrial", () => {
  it("with `zoom` asks for no globe before the camera is 2 km out", async () => {
    const t = setup("zoom");
    t.trial.start();
    for (const m of [100, 1000, 1990]) {
      t.standAt(m);
      expect(t.frame(m)).toBe(false);
    }
    await flush();
    expect(t.loadGlobe).not.toHaveBeenCalled();
    expect(t.trial.wantsFrame()).toBe(false);
    t.standAt(2100);
    expect(t.frame(3000)).toBe(false);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  it("with `on` and data saver asks for it after the first load, not before", () => {
    const t = setup("on", { savesData: true });
    t.frame(0);
    expect(t.loadGlobe).not.toHaveBeenCalled();
    t.trial.start();
    t.frame(16);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  it("draws the city until the terrain under it is there", async () => {
    const t = setup("zoom");
    t.standAt(3000);
    t.frame(0);
    await flush();
    for (const atMs of [100, 1000, 5000]) expect(t.frame(atMs)).toBe(false);
    expect(t.container.dataset["world"]).toBe("loading");
    expect(t.container.textContent).toContain("Loading the globe");
    expect(t.trial.wantsFrame()).toBe(true);
    t.world.ready = true;
    expect(t.frame(5016)).toBe(true);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.container.textContent).toContain("A map maker");
  });

  // WHY: unseen frames may draw both of the globe's orders, which builds
  // their shaders there and not in a frame that stands still on the way out.
  it("tells the globe which frames nobody sees", async () => {
    const t = setup("zoom");
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.frame(100);
    t.frame(200);
    t.frame(300);
    expect(t.globe.frame.mock.calls.map((c) => c[1])).toEqual([false, false]);
    t.world.ready = true;
    t.frame(100 + WORLD_TRIAL.minLoadMs);
    expect(t.globe.frame.mock.calls.at(-1)?.[1]).toBe(true);
  });

  it("shows an incomplete globe in the end, so a missing tile cannot hold it back", async () => {
    const t = setup("zoom");
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.frame(0);
    expect(t.frame(WORLD_TRIAL.maxLoadMs - 1)).toBe(false);
    expect(t.frame(WORLD_TRIAL.maxLoadMs)).toBe(true);
  });

  it("lets the controls out to the whole Earth only while the globe draws, and gives them back", async () => {
    const t = await outAtTheGlobe();
    const own = { left: 2, one: 1 };
    t.standAt(1_000_000);
    t.frame(1000);
    expect(t.controls.maxDistance).toBe(FARTHEST_M);
    expect(t.controls.mouseButtons.LEFT).not.toBe(own.left);
    t.standAt(1400);
    expect(t.frame(2000)).toBe(false);
    t.frame(2016);
    expect(t.controls).toMatchObject({
      maxDistance: 4800,
      maxPolarAngle: 1.5,
      zoomSpeed: 1,
      mouseButtons: { LEFT: own.left },
      touches: { ONE: own.one },
    });
  });

  it("on the way back keeps the globe in memory, draws nothing of it and comes back without a new load", async () => {
    const t = await outAtTheGlobe();
    t.standAt(1400);
    t.frame(1000);
    const drawn = t.globe.frame.mock.calls.length;
    t.frame(1016);
    expect(t.globe.frame).toHaveBeenCalledTimes(drawn);
    expect(t.globe.dispose).not.toHaveBeenCalled();
    expect(t.trial.wantsFrame()).toBe(false);
    expect(t.container.textContent).toBe("");
    t.standAt(2500);
    t.frame(3000);
    expect(t.frame(3000 + WORLD_TRIAL.minLoadMs)).toBe(true);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  it("frees the globe for AR, and a load under way is dropped", async () => {
    const t = await outAtTheGlobe();
    t.trial.release();
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    expect(t.container.dataset["world"]).toBe("city");

    const late = setup("zoom");
    late.standAt(3000);
    late.frame(0);
    late.trial.release();
    await flush();
    late.standAt(1000);
    late.frame(1000);
    expect(late.globe.frame).not.toHaveBeenCalled();
    expect(late.container.dataset["world"]).toBe("city");
  });

  it("keeps the city when the globe does not load", async () => {
    const t = setup("zoom", { loadFails: true });
    const drawn = vi.fn();
    t.trial.whenDrawn(drawn);
    t.standAt(3000);
    t.frame(0);
    await flush();
    expect(t.frame(100)).toBe(false);
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.container.textContent).toContain("did not load");
    // What waits for the globe goes on without it.
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(t.controls.maxDistance).toBe(4800);
  });

  // WHY: a request that hangs never rejects. The orbit and the run wait for
  // the globe, so their logs would never end.
  it("keeps the city when the globe's code hangs", async () => {
    vi.useFakeTimers();
    try {
      const t = setup("zoom", { loadHangs: true });
      const drawn = vi.fn();
      t.trial.whenDrawn(drawn);
      t.standAt(3000);
      t.frame(0);
      await vi.advanceTimersByTimeAsync(WORLD_TRIAL.maxFetchMs - 1);
      expect(t.container.dataset["world"]).toBe("loading");
      await vi.advanceTimersByTimeAsync(1);
      expect(t.container.dataset["world"]).toBe("failed");
      expect(drawn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // WHY: the demo's own controls have no far limit, so a globe that fails
  // when the camera is out in space would leave it there, the city a dot.
  it("brings a far camera back over the city when the globe throws", async () => {
    const t = await outAtTheGlobe("zoom", Number.POSITIVE_INFINITY);
    t.standAt(1_000_000);
    const towards = t.camera.position.clone().normalize();
    t.world.throws = true;
    t.frame(1000);
    expect(t.distanceM()).toBeCloseTo(WORLD_TRIAL.waitAtM, 3);
    expect(t.camera.position.clone().normalize().dot(towards)).toBeCloseTo(1);
  });

  it("falls back to the city's own frame when the globe throws", async () => {
    const t = await outAtTheGlobe();
    t.world.throws = true;
    expect(t.frame(1000)).toBe(false);
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    // The throw may have left one of the globe's own textures as the target;
    // the city would then draw where nobody sees it.
    expect(t.renderer.setRenderTarget).toHaveBeenLastCalledWith(null);
    expect(t.frame(1016)).toBe(false);
    expect(t.container.dataset["world"]).toBe("failed");
  });
});

/** Frames before `start()`, the load's answer after the first. */
async function opened(
  mode: WorldMode,
  options: Parameters<typeof setup>[1],
  untilMs = 2000,
) {
  const t = setup(mode, options);
  t.world.ready = true;
  await flush();
  const shownAt = framesUntilShown(t, 0, untilMs);
  return { ...t, shownAt };
}

/**
 * Why these tests matter: the run and `world=on` always show the land around
 * the city. Asked for only after the first load, it came half a minute after
 * the first houses, which stood on a small plate until then.
 */
describe("a link that will need the globe", () => {
  it("asks for it at once and shows it beside the first load, the run still waiting", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1800 });
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.shownAt).toBeDefined();
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.container.dataset["zoomrun"]).toBe("waiting");
    expect(t.distanceM()).toBeCloseTo(1800, 6);
  });

  it("does so with `on` from any distance", async () => {
    const t = await opened("on", { fromM: 300 });
    expect(t.container.dataset["world"]).toBe("globe");
  });

  // WHY: the city is what the page is for. The globe's programs, frames and
  // tiles beside its load made the first houses come half as late again.
  it("fetches its code at once, but starts it only with the first houses", async () => {
    const t = setup("zoom", { runSeconds: 20, fromM: 1800 });
    const [houses] = t.city.children.splice(0);
    t.world.ready = true;
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    await flush();
    expect(framesUntilShown(t, 0, 1000)).toBeUndefined();
    expect(t.globe.frame).not.toHaveBeenCalled();
    expect(t.trial.wantsFrame()).toBe(false);
    if (houses !== undefined) t.city.add(houses);
    expect(framesUntilShown(t, 1000)).toBeDefined();
    expect(t.gpu.stalls()).toBe(0);
  });

  // WHY: at sea, or with the map data out, no houses come at all.
  it("does not wait for houses that are not there after the first load", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1800 });
    t.city.clear();
    t.world.ready = true;
    await flush();
    t.trial.start();
    expect(framesUntilShown(t, 0)).toBeDefined();
  });

  // WHY: near the ground the city draws alone, but the run goes out from
  // there and would hold at 2.5 km for the whole load.
  it("loads it under the city near the ground and shows it on the way out, with no second load", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1000 });
    expect(t.shownAt).toBeUndefined();
    expect(t.container.dataset["world"]).toBe("city");
    expect(t.trial.wantsFrame()).toBe(false);
    t.standAt(2100);
    expect(framesUntilShown(t, 5000)).toBeDefined();
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.gpu.stalls()).toBe(0);
  });

  // WHY: near the ground nobody waits for the globe; its label covered the
  // city for the whole first load.
  it("loads in silence near the ground, and says so once the camera is out", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1000 });
    const stages = new Set<string | undefined>();
    t.frame(0);
    await flush();
    for (let atMs = 100; atMs < 1000; atMs += 100) {
      t.frame(atMs);
      stages.add(t.container.dataset["world"]);
    }
    expect([...stages]).toEqual(["city"]);
    expect(t.container.querySelector(".world-label")).toBeNull();
    expect(t.globe.frame).toHaveBeenCalled();
    t.standAt(1800);
    t.frame(1100);
    expect(t.container.dataset["world"]).toBe("loading");
  });

  // WHY: the nearer distance and the coarse land hold until the globe is
  // shown; the hidden load's end took both back, so a camera at 1.8 km saw the
  // globe or not depending on when it had come out.
  it("still shows at the nearer distance, coarse land first, after its hidden load has ended", async () => {
    const t = await opened("zoom", { runSeconds: 600, fromM: 1000 });
    t.trial.tookCamera();
    t.trial.start();
    t.frame(5000);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.standAt(1800);
    expect(framesUntilShown(t, 5100)).toBeDefined();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true], [false]]);
  });

  // WHY: beside the first load the code shares a slow line; counted from the
  // opening, its limit took the globe away for good before the city was there.
  it("gives the globe's code its full time from the end of the first load", async () => {
    vi.useFakeTimers();
    try {
      const t = setup("zoom", {
        runSeconds: 600,
        fromM: 1800,
        loadHangs: true,
      });
      t.frame(0);
      await vi.advanceTimersByTimeAsync(3 * WORLD_TRIAL.maxFetchMs);
      expect(t.container.dataset["world"]).toBe("loading");
      t.trial.start();
      await vi.advanceTimersByTimeAsync(WORLD_TRIAL.maxFetchMs - 1);
      expect(t.container.dataset["world"]).toBe("loading");
      await vi.advanceTimersByTimeAsync(1);
      expect(t.container.dataset["world"]).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for nothing early with data saver on", async () => {
    const t = await opened("zoom", {
      runSeconds: 20,
      fromM: 1800,
      savesData: true,
    });
    expect(t.loadGlobe).not.toHaveBeenCalled();
    expect(t.container.dataset["world"]).toBe("city");
  });

  // WHY: on a slow line the first load itself takes longer than the longest
  // wait; the globe would come up with a hole under the city.
  it("counts its longest wait from the end of the first load", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1800 });
    await flush();
    const late = 2 * WORLD_TRIAL.maxLoadMs;
    expect(framesUntilShown(t, 0, late)).toBeUndefined();
    t.trial.start();
    const shownAt = framesUntilShown(t, late, 2 * late);
    expect(shownAt).toBeGreaterThanOrEqual(late + WORLD_TRIAL.maxLoadMs);
  });

  // WHY: drawn at full speed and in full detail, the globe took the processor
  // from the first load, and the first houses came three times later.
  it("draws a few frames a second and coarse land until the first load is over", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1800 });
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    if (t.shownAt === undefined) throw new Error("the globe was never shown");
    vi.useFakeTimers();
    try {
      t.frame(t.shownAt + 16);
      // The switch's fade is short and needs every frame.
      expect(t.trial.wantsFrame()).toBe(true);
      t.frame(t.shownAt + 1000);
      t.frame(t.shownAt + 1016);
      expect(t.trial.wantsFrame()).toBe(false);
      t.requestFrame.mockClear();
      vi.advanceTimersByTime(WORLD_TRIAL.besideLoadFrameMs);
      expect(t.requestFrame).toHaveBeenCalledTimes(1);
      t.trial.release();
      vi.advanceTimersByTime(1000);
      expect(t.requestFrame).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes on at full speed and in full detail once the first load is over", async () => {
    const t = await opened("on", { fromM: 1800 });
    t.trial.start();
    t.frame(5000);
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
    expect(t.trial.wantsFrame()).toBe(true);
  });

  // WHY: with a short first load the end of it asked for the full detail while
  // the globe still loaded, and the coarse land waited for the fine one.
  it("stays coarse until it is shown, also when the first load ends before", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1800 });
    await flush();
    t.trial.start();
    expect(framesUntilShown(t, 0, 2000)).toBeUndefined();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.world.ready = true;
    expect(framesUntilShown(t, 2100)).toBeDefined();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true], [false]]);
  });

  it("asks for nothing again once AR has let it go", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1800 });
    t.trial.release();
    expect(framesUntilShown(t, 5000)).toBeUndefined();
    await flush();
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.container.dataset["world"]).toBe("city");
  });

  // WHY: AR can be entered and left while the city still loads. The globe
  // asked for after it is as much beside that load as the one before it: at
  // once and in full detail it would hold the first houses back.
  it.each([
    ["on", {}],
    ["zoom", { runSeconds: 20 }],
  ] as const)(
    "with `%s` still waits for the houses, coarse, when AR came and went before the first load's end",
    async (mode, options) => {
      const t = setup(mode, { ...options, fromM: 3000 });
      const [houses] = t.city.children.splice(0);
      t.world.ready = true;
      await flush();
      t.frame(0);
      t.trial.release();
      expect(framesUntilShown(t, 100, 1000)).toBeUndefined();
      await flush();
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
      expect(t.globe.frame).not.toHaveBeenCalled();
      if (houses !== undefined) t.city.add(houses);
      t.frame(1000);
      await flush();
      expect(t.loadGlobe).toHaveBeenCalledTimes(2);
      expect(framesUntilShown(t, 1100)).toBeDefined();
      expect(t.globe.setCoarse.mock.calls.every(([coarse]) => coarse)).toBe(
        true,
      );
      expect(t.globe.setCoarse).toHaveBeenCalled();
      t.trial.start();
      expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
    },
  );

  // WHY: a walk can empty the city for a moment while the globe is on screen;
  // the wait for the first houses must not take the globe away again.
  it("keeps a globe it shows when the city is empty for a moment", async () => {
    const t = await opened("on", { fromM: 3000 });
    t.city.clear();
    expect(t.frame(5000)).toBe(true);
  });

  // WHY: AR leaves the globe's second load beside the first one of the page;
  // counted from there, its longest wait showed a hole under the city.
  it("counts its longest wait from the first load's end after AR too", async () => {
    const t = setup("on", { fromM: 3000 });
    await flush();
    t.trial.release();
    t.frame(0);
    await flush();
    const late = 2 * WORLD_TRIAL.maxLoadMs;
    expect(framesUntilShown(t, 100, late)).toBeUndefined();
    t.trial.start();
    expect(framesUntilShown(t, late, 2 * late)).toBeGreaterThanOrEqual(
      late + WORLD_TRIAL.maxLoadMs,
    );
  });
});

/**
 * Why these tests matter: a page whose first load brings no city never says
 * that this load is over. The globe waited for that word, so "Loading the
 * globe" stayed for ever, or nothing came at all.
 */
describe("a start that brings no city", () => {
  it("shows the globe without houses, in full detail and at full speed", async () => {
    const t = setup("zoom", { runSeconds: 20, fromM: 1800 });
    t.city.clear();
    t.world.ready = true;
    await flush();
    expect(framesUntilShown(t, 0, 1000)).toBeUndefined();
    t.requestFrame.mockClear();
    t.trial.bootEnded();
    expect(t.requestFrame).toHaveBeenCalled();
    expect(framesUntilShown(t, 1000)).toBeDefined();
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
    expect(t.trial.wantsFrame()).toBe(true);
    // The run waits for a city, as the orbit does: one may still come.
    expect(t.container.dataset["zoomrun"]).toBe("waiting");
    expect(t.distanceM()).toBeCloseTo(1800, 6);
  });

  it("with `on` and data saver on asks for the globe then", () => {
    const t = setup("on", { savesData: true });
    t.city.clear();
    t.trial.bootEnded();
    t.frame(0);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  it("gives up on the globe's code after its time limit", async () => {
    vi.useFakeTimers();
    try {
      const t = setup("zoom", {
        runSeconds: 20,
        fromM: 1800,
        loadHangs: true,
      });
      t.city.clear();
      t.trial.bootEnded();
      t.frame(0);
      expect(t.container.dataset["world"]).toBe("loading");
      await vi.advanceTimersByTimeAsync(WORLD_TRIAL.maxFetchMs);
      expect(t.container.dataset["world"]).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an incomplete globe after the longest wait", async () => {
    const t = setup("zoom", { runSeconds: 20, fromM: 1800 });
    t.city.clear();
    await flush();
    t.trial.bootEnded();
    expect(framesUntilShown(t, 0, WORLD_TRIAL.maxLoadMs + 1000)).toBeDefined();
  });

  // WHY: with houses the load goes on after the boot (the cells around, the
  // forests), and the globe must go on taking little.
  it("is not one when the first houses stand", async () => {
    const t = await opened("on", { fromM: 1800 });
    t.trial.bootEnded();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.frame(5000);
    t.frame(5300);
    t.frame(5316);
    expect(t.trial.wantsFrame()).toBe(false);
  });
});

describe("the hands-off run", () => {
  // WHY: a phone's log of the run must hold the whole way out and back with
  // nobody touching the page, and end where it began.
  it("waits for the globe, reaches the whole Earth and ends at the view it began with", async () => {
    const t = setup("zoom", { runSeconds: 20 });
    const from = t.camera.position.clone();
    expect(t.container.dataset["zoomrun"]).toBe("waiting");
    t.frame(0);
    expect(t.distanceM()).toBeCloseTo(1000, 6);
    t.trial.start();
    let atMs = 0;
    for (; atMs < 6000; atMs += 100) {
      t.frame(atMs);
      await flush();
    }
    // The globe is not there yet: the way out holds.
    expect(t.distanceM()).toBeLessThan(WORLD_TRIAL.runHoldM + 1);
    expect(t.distanceM()).toBeGreaterThan(2000);
    t.world.ready = true;
    let farthest = 0;
    for (; atMs < 40_000; atMs += 100) {
      t.frame(atMs);
      farthest = Math.max(farthest, t.distanceM());
    }
    expect(farthest).toBeCloseTo(FARTHEST_M, 0);
    expect(t.container.dataset["zoomrun"]).toBe("done");
    expect(t.camera.position.distanceTo(from)).toBeLessThan(0.01);
    expect(t.trial.wantsFrame()).toBe(false);
    const { json, lines } = t.trial.perfSection();
    expect(JSON.stringify(json)).toContain("out over 100 km");
    expect(lines.join("\n")).toContain("back under 100 km");
    expect(lines.join("\n")).toContain("run done");
  });

  // WHY: in a slow renderer one frame's step led over the hold at once, and
  // the run stood still under the distance that loads the globe.
  it("reaches the globe's distance however slow the frames are", async () => {
    const t = setup("zoom", { runSeconds: 20 });
    t.trial.start();
    for (let atMs = 0; atMs < 8000; atMs += 2000) {
      t.frame(atMs);
      await flush();
    }
    expect(t.distanceM()).toBeCloseTo(WORLD_TRIAL.runHoldM, 3);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  // WHY: the frames stop while AR runs, so the next one would count the whole
  // stay as one step, and the log would show a way nobody saw.
  it("ends when the globe is released, as AR does", () => {
    const t = setup("zoom", { runSeconds: 20 });
    t.trial.start();
    t.frame(0);
    t.frame(1000);
    expect(t.container.dataset["zoomrun"]).toBe("running");
    t.trial.release();
    expect(t.container.dataset["zoomrun"]).toBe("stopped");
    const m = t.distanceM();
    t.frame(60_000);
    expect(t.distanceM()).toBeCloseTo(m, 6);
  });

  // WHY: AR can begin before the first load is done. A run still waiting then
  // started by itself after AR and took the camera from the user.
  it("ends when the globe is released while it still waits", () => {
    const t = setup("zoom", { runSeconds: 20 });
    expect(t.container.dataset["zoomrun"]).toBe("waiting");
    t.trial.release();
    t.trial.start();
    t.frame(0);
    t.frame(1000);
    expect(t.distanceM()).toBeCloseTo(1000, 6);
    expect(t.container.dataset["zoomrun"]).toBe("stopped");
    expect(t.trial.wantsFrame()).toBe(false);
  });

  it("ends at the user's first gesture, also while it waits", () => {
    const t = setup("zoom", { runSeconds: 20 });
    t.trial.tookCamera();
    t.trial.start();
    t.frame(0);
    t.frame(1000);
    expect(t.distanceM()).toBeCloseTo(1000, 6);
    expect(t.container.dataset["zoomrun"]).toBe("stopped");
  });
});

/** Frames every 16 ms from `fromMs` until the globe draws one (or `untilMs`). */
function framesUntilShown(
  t: ReturnType<typeof setup>,
  fromMs: number,
  untilMs = fromMs + 5000,
): number | undefined {
  for (let atMs = fromMs; atMs < untilMs; atMs += 16) {
    if (t.frame(atMs)) return atMs;
  }
  return undefined;
}

/** The fade's opacities drawn over the frames, in order. */
const fadeOpacities = (t: ReturnType<typeof setup>) => [...t.gpu.fades];

describe("the globe's land that comes after its own programs", () => {
  // WHY: the land's tiles bring materials of their own. They come over the
  // line seconds after the globe's sky and clouds, and the first frame that
  // drew them stood still for three to four seconds while they linked.
  it("has its programs built ahead too, so no draw waits on them", async () => {
    const t = setup("zoom", { readyAfter: 3 });
    t.world.land = false;
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    for (let ms = 100; ms < 1000; ms += 100) t.frame(ms);
    expect(t.globe.redrawTables).not.toHaveBeenCalled();
    const land = new MeshBasicMaterial();
    land.name = "land";
    t.globeScene.add(new Mesh(undefined, land));
    t.world.land = t.world.ready = true;
    let shown = false;
    for (let ms = 1000; ms < 3000 && !shown; ms += 100) shown = t.frame(ms);
    expect(shown).toBe(true);
    expect(t.globe.redrawTables).toHaveBeenCalledTimes(1);
    expect(t.gpu.stalls()).toBe(0);
  });

  it("holds the globe back no longer than its longest wait", async () => {
    const t = setup("zoom");
    t.world.land = false;
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.frame(100);
    t.frame(200);
    expect(t.frame(WORLD_TRIAL.maxLoadMs - 200)).toBe(false);
    t.frame(200 + WORLD_TRIAL.maxLoadMs);
    expect(t.frame(300 + WORLD_TRIAL.maxLoadMs)).toBe(true);
  });
});

describe("the switch to the globe and back", () => {
  // Why this test matters: the globe's first frames linked its programs
  // where they were drawn, and the way out stood still for seconds. Its
  // programs must be built while the city still shows, no draw may wait
  // on a link, and the first frame that shows the globe must add no
  // program at all (renderer.info.programs before and after).
  it("builds the globe's programs ahead: no draw waits, the first shown frame adds none", async () => {
    const t = setup("zoom", { readyAfter: 3 });
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.world.ready = true;
    let atMs = 16;
    let addedByFirstShown: number | undefined;
    for (; atMs < 1000 && addedByFirstShown === undefined; atMs += 16) {
      const before = t.renderer.info.programs.length;
      if (t.frame(atMs)) {
        addedByFirstShown = t.renderer.info.programs.length - before;
      }
    }
    expect(addedByFirstShown).toBe(0);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.gpu.stalls()).toBe(0);
    for (let more = 0; more < 10; more++) t.frame((atMs += 16));
    expect(t.gpu.stalls()).toBe(0);
    expect(t.globe.redrawTables).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: the city and the globe draw sky, haze and rim
  // each their own way, so a cut between them jumped. The last picture
  // of the old view covers the first new frame whole and thins out over
  // the fade's time, on the way out and on the way back.
  it("fades the old view's last picture out over the new one, both ways", async () => {
    const t = setup("zoom");
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.world.ready = true;
    const shownAt = framesUntilShown(t, 16);
    if (shownAt === undefined) throw new Error("the globe was never shown");
    expect(t.renderer.copyFramebufferToTexture).toHaveBeenCalled();
    const d = WORLD_FADE.durationMs;
    t.frame(shownAt + d / 2);
    expect(t.trial.wantsFrame()).toBe(true);
    t.frame(shownAt + d);
    t.frame(shownAt + d + 100);
    expect(fadeOpacities(t)).toEqual([1, 0.5]);
    t.standAt(1400);
    t.frame(5000);
    t.frame(5000 + d / 4);
    t.frame(5000 + d);
    t.frame(5000 + d + 100);
    expect(fadeOpacities(t)).toEqual([1, 0.5, 1, 0.75]);
    // Back over the city with the fade done, nothing more is asked.
    expect(t.trial.wantsFrame()).toBe(false);
  });

  // Why this test matters: a globe program that does not link must not
  // reach the screen: the city stays as it was, drawn by the renderer's
  // own draw, its ground in its own colours, its controls its own.
  it("leaves the city unchanged when a globe program does not link", async () => {
    const t = setup("zoom", { failing: "space air" });
    const own = t.renderer.render;
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.world.ready = true;
    expect(framesUntilShown(t, 16, 2000)).toBeUndefined();
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.container.textContent).toContain("did not load");
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    expect(t.globe.frame.mock.calls.some((c) => c[1])).toBe(false);
    expect(t.renderer.render).toBe(own);
    expect(t.farGround()).toBe(false);
    expect(t.controls.maxDistance).toBe(4800);
    expect(fadeOpacities(t)).toEqual([]);
  });

  // Why this test matters: AR frees the globe for its memory. When AR
  // ends, the way out must load, build and show the globe again, with no
  // frame waiting on a link either time.
  it("gives the globe up for AR and brings it back afterwards", async () => {
    const t = await outAtTheGlobe();
    t.trial.release();
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    expect(t.container.dataset["world"]).toBe("city");
    t.standAt(1000);
    t.frame(2000);
    t.standAt(3000);
    t.frame(3000);
    await flush();
    expect(framesUntilShown(t, 3016)).toBeDefined();
    expect(t.loadGlobe).toHaveBeenCalledTimes(2);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.gpu.stalls()).toBe(0);
  });

  // Why this test matters: the far land waits under data saver, but the
  // globe is what a person zooming out asked to see; it must still load.
  it("loads the globe on the way out with data saver on", async () => {
    const connection = Object.getOwnPropertyDescriptor(navigator, "connection");
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
    try {
      const t = await outAtTheGlobe();
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
      expect(t.container.dataset["world"]).toBe("globe");
    } finally {
      if (connection === undefined) {
        delete (navigator as { connection?: unknown }).connection;
      } else {
        Object.defineProperty(navigator, "connection", connection);
      }
    }
  });
});
