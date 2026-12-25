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
  Fog,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderLib,
  Vector3,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";

import type { WorldGlobe, WorldParts } from "./world-globe.js";
import {
  globeReady,
  WORLD_HAND_OVER,
  type WorldLevel,
  type WorldMode,
} from "./world-hand-over.js";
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
    info: {
      autoReset: true,
      reset: vi.fn(),
      programs: [] as FakeProgram[],
      memory: { geometries: 12, textures: 34 },
    },
    clear: vi.fn(),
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
        // The plain first picture is waited for: one quad's small program,
        // and nothing is on the page before it.
        if (!p.isReady() && m.name !== "world-start") stalls += 1;
        p.polls = Number.POSITIVE_INFINITY;
      }
    }),
  };
  /** From here on every program is ready at its next poll. */
  const linkAll = () => {
    opts.readyAfter = 0;
  };
  /** And from here on none that is not ready yet ever is. */
  const linkNoMore = () => {
    opts.readyAfter = Number.POSITIVE_INFINITY;
  };
  return { renderer, made, fades, linkAll, linkNoMore, stalls: () => stalls };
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
    /** The page opens without houses, as it does on a real line. */
    bare?: boolean;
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
  /** `ready`: the ground sky's tables are there again. */
  const world = {
    ready: false,
    base: true,
    land: true,
    landDrawn: true,
    throws: false,
    /** The city's own heights are there. */
    ground: true,
    /** The heights themselves; another place has others. */
    field: {},
  };
  const drawn = globeScene();
  const near = new Scene();
  const city = new Group();
  near.add(city);
  const addHouses = () => {
    const material = new MeshBasicMaterial();
    material.name = "houses";
    city.add(new Mesh(undefined, material));
  };
  if (options.bare !== true) addHouses();
  const loaded = () => ({
    baseIn: world.base,
    landIn: world.land,
    landDrawn: world.landDrawn,
  });
  const globe = {
    frame: vi.fn((_distanceM: number, _shown: boolean, level: WorldLevel) => {
      if (world.throws) throw new Error("context lost");
      renderer.render(drawn, camera);
      if (level === 2) renderer.render(near, camera);
    }),
    redrawTables: vi.fn(),
    setCoarse: vi.fn<(coarse: boolean) => void>(),
    ready: (level) =>
      globeReady(level, { ...loaded(), skyPending: !world.ready }),
    loaded,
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
      groundWater: () => 0x204060,
      terrain: () => (world.ground ? world.field : undefined),
      atmosphere: { setCloudShadowShare, skyLight: () => undefined },
      fog: new Fog(0x88aacc),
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
    // three's own text: the ground's patch fails on a shader without its
    // chunks, so an empty one would stop every test here.
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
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
    addHouses,
    /** What the frames so far showed: a level each, without repeats. */
    levelsShown: () =>
      globe.frame.mock.calls
        .filter(([, shown]) => shown)
        .map(([, , level]) => level)
        .filter((level, i, all) => level !== all[i - 1]),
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

/** A link from far out with the data saver on, so that the globe comes after
 *  the city; loaded, and its first frame drawn. */
async function openedFromFar(
  meanwhile?: (t: ReturnType<typeof setup>) => void,
) {
  const t = setup("zoom", { standAtM: 30_000, savesData: true });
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

describe("the globe's part in a frame", () => {
  // Why this matters: the forests are thinned by the frame time. A frame that
  // the globe drew, loaded in or failed in must not be taken for the city's,
  // and one of the city alone must, however near the globe stands by.
  it("is told while the globe loads under the city and while it is drawn", async () => {
    const t = setup("zoom");
    t.trial.start();
    expect(t.trial.globeTookPart()).toBe(false);
    t.standAt(3000);
    t.frame(0);
    // Only its code is on the way.
    expect(t.trial.globeTookPart()).toBe(false);
    await flush();
    t.frame(100);
    t.frame(200);
    expect(t.container.dataset["world"]).toBe("loading");
    expect(t.trial.globeTookPart()).toBe(true);
    t.world.ready = true;
    expect(t.frame(100 + WORLD_TRIAL.minLoadMs)).toBe(true);
    expect(t.trial.globeTookPart()).toBe(true);
    // Back over the city, the globe at rest in memory.
    t.standAt(1000);
    t.frame(5000);
    t.frame(5016);
    expect(t.container.dataset["world"]).toBe("city");
    expect(t.trial.globeTookPart()).toBe(false);
  });

  it("is told of the frame it fails in, and no longer after it", async () => {
    const t = await outAtTheGlobe();
    t.world.throws = true;
    expect(t.frame(1e6)).toBe(false);
    expect(t.trial.globeTookPart()).toBe(true);
    t.frame(1e6 + 16);
    expect(t.trial.globeTookPart()).toBe(false);
  });
});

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
    expect(t.globe.frame).toHaveBeenLastCalledWith(
      expect.closeTo(4800),
      true,
      2,
    );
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
    expect(t.globe.frame).toHaveBeenLastCalledWith(
      expect.closeTo(4800),
      true,
      2,
    );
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

  // WHY: `on` never shows the city alone. A page that saved data by waiting
  // would show nothing for the whole first load, and then load the globe too.
  it("with `on` asks for it before the first frame, with the data saver on too", () => {
    for (const savesData of [false, true]) {
      const t = setup("on", { savesData });
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
      expect(t.container.dataset["world"]).toBe("loading");
      expect(t.container.textContent).toContain("Loading the globe");
    }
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
 * Why these tests matter: these links show the Earth for certain, and the
 * city's data takes longest of all. A page that waits for it shows nothing at
 * all for as long as half a minute.
 */
describe("a link that will need the globe", () => {
  // WHY: waiting for the city's data the run began minutes after the opening
  // on a slow line, over a globe that had long been there.
  it("asks for it at once, shows it beside the first load and starts the run with it", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1800 });
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.shownAt).toBeDefined();
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.distanceM()).toBeCloseTo(1800, 6);
    t.frame(t.shownAt! + 16);
    expect(t.container.dataset["zoomrun"]).toBe("running");
  });

  it("does so with `on` from any distance", async () => {
    const t = await opened("on", { fromM: 300 });
    expect(t.container.dataset["world"]).toBe("globe");
  });

  // WHY: at sea, or with the map data out, no houses come at all.
  it("does not wait for houses that are not there after the first load", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1800, bare: true });
    t.world.ready = true;
    await flush();
    t.trial.start();
    expect(framesUntilShown(t, 0)).toBeDefined();
  });

  // WHY: near the ground the city draws alone, but the run goes out from
  // there and would hold at 2.5 km for the whole load.
  it("loads it under a city near the ground and shows it as the run goes out, with no second load", async () => {
    const t = await opened("zoom", { runSeconds: 20, fromM: 1000 });
    expect(t.container.dataset["zoomrun"]).toBe("running");
    expect(t.shownAt).toBeDefined();
    expect(t.globe.frame.mock.lastCall?.[0]).toBeGreaterThan(1500);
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
    const t = await opened("on", { fromM: 1800 });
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

  // WHY: only the pause between frames nobody asked for kept the pace, so a
  // camera the user moved drew the hidden globe with every frame, and the
  // globe came twice as late.
  it("keeps the pace under the city while the camera moves", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1000 });
    t.frame(0);
    await flush();
    t.globe.frame.mockClear();
    const forMs = 2000;
    for (let atMs = 16; atMs < forMs; atMs += 16) {
      t.standAt(1000 + atMs / 10);
      t.frame(atMs);
    }
    const drawn = t.globe.frame.mock.calls.length;
    expect(drawn).toBeGreaterThan(3);
    expect(drawn).toBeLessThanOrEqual(forMs / WORLD_TRIAL.besideLoadFrameMs);
  });

  // WHY: the shown Earth is the whole picture; a paced one would move in steps
  // under the user's hand, and a frame without it would be empty.
  it("draws the shown Earth in every frame a moved camera asks for", async () => {
    const t = await opened("on", { fromM: 1800 });
    if (t.shownAt === undefined) throw new Error("the globe was never shown");
    t.trial.tookCamera();
    t.globe.frame.mockClear();
    for (let i = 1; i <= 50; i += 1) {
      t.standAt(1800 + i);
      expect(t.frame(t.shownAt + 1000 + 16 * i)).toBe(true);
    }
    const shown = t.globe.frame.mock.calls.filter(([, visible]) => visible);
    expect(shown).toHaveLength(50);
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
  it("with `zoom` still waits for the houses, coarse, when AR came and went before the first load's end", async () => {
    const t = setup("zoom", { runSeconds: 20, fromM: 3000 });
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
    expect(t.globe.setCoarse.mock.calls.every(([coarse]) => coarse)).toBe(true);
    expect(t.globe.setCoarse).toHaveBeenCalled();
    t.trial.start();
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
  });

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
    const t = setup("zoom", { runSeconds: 20, fromM: 3000 });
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
  it("goes on over the Earth it shows, in full detail and at full speed", async () => {
    const t = await opened("on", { bare: true, fromM: 1800 });
    for (let atMs = 16; atMs < 1000; atMs += 16) t.frame(atMs);
    expect(t.levelsShown()).toEqual([1]);
    expect(t.trial.wantsFrame()).toBe(false);
    t.requestFrame.mockClear();
    t.trial.bootEnded();
    expect(t.requestFrame).toHaveBeenCalled();
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
    for (let atMs = 3100; atMs < 3400; atMs += 16) t.frame(atMs);
    // The city's own ground comes in, for a city that may still come.
    expect(t.levelsShown()).toEqual([1, 2]);
    expect(t.trial.wantsFrame()).toBe(true);
  });

  // WHY: near the ground the Earth is wanted only until the city stands; with
  // none the ground is what there is, and the label must not stay for ever.
  it("near the ground with `zoom` gives the page back to the city's frame", () => {
    const t = setup("zoom", { bare: true, runSeconds: 600, fromM: 1800 });
    expect(t.frame(0)).toBe(true);
    t.trial.tookCamera();
    t.standAt(1000);
    t.trial.bootEnded();
    expect(t.frame(16)).toBe(false);
    expect(t.container.textContent).toBe("");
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
    framesFor(t, 5000, 1000);
    expect(t.trial.wantsFrame()).toBe(false);
  });
});

/** Frames every 16 ms, over `forMs`. */
function framesFor(
  t: ReturnType<typeof setup>,
  fromMs: number,
  forMs: number,
): void {
  for (let atMs = fromMs; atMs < fromMs + forMs; atMs += 16) t.frame(atMs);
}

/**
 * Why these tests matter: with `zoom` the city is the whole view near the
 * ground. The globe's programs and code, asked for first, keep the graphics driver and the
 * processor from the city, whose first houses then come later than without a
 * globe, behind a black page.
 */
describe("a page that opens near the ground with `zoom`", () => {
  it.each([700, WORLD_HAND_OVER.backM])(
    "from %i m draws the city's own frames and builds nothing of the globe before the first houses",
    async (fromM) => {
      const t = setup("zoom", { fromM, runSeconds: 600, bare: true });
      t.world.ready = true;
      await flush();
      for (let atMs = 0; atMs < 60_000; atMs += 500) {
        // Its shaders are waited for, and its frame is drawn: no black page.
        expect(t.trial.drawsAlone()).toBe(false);
        expect(t.frame(atMs)).toBe(false);
      }
      await flush();
      expect(t.loadGlobe).not.toHaveBeenCalled();
      expect(t.renderer.compile).not.toHaveBeenCalled();
      expect(t.renderer.clear).not.toHaveBeenCalled();
      expect(t.trial.showsCity()).toBe(true);
      expect(t.container.textContent).toBe("");

      // The frame with the houses is the city's too; the globe starts after it.
      t.addHouses();
      expect(t.trial.drawsAlone()).toBe(false);
      expect(t.frame(60_000)).toBe(false);
      await flush();
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    },
  );

  // WHY: the houses once on screen must not go away again for a bare Earth.
  it("brings the globe whole under the houses, coarse and paced, with no stall", async () => {
    const t = setup("zoom", {
      fromM: 700,
      runSeconds: 600,
      bare: true,
      readyAfter: 3,
    });
    t.trial.tookCamera();
    t.world.ready = true;
    t.frame(0);
    t.addHouses();
    t.frame(100);
    await flush();
    t.standAt(1800);
    for (let atMs = 116; atMs < 5000; atMs += 16) {
      t.frame(atMs);
      expect(t.trial.showsCity()).toBe(true);
    }
    expect(t.levelsShown()).toEqual([2]);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    expect(t.gpu.stalls()).toBe(0);
  });

  // WHY: from farther out the city is a dot or nothing, so the Earth is what
  // there is to look at: the order there must not turn with this one.
  it.each([WORLD_HAND_OVER.backM + 1, 4800])(
    "still puts the Earth first from %i m",
    async (fromM) => {
      const t = setup("on", { bare: true, fromM });
      t.world.ready = true;
      await flush();
      framesFor(t, 0, 500);
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
      expect(t.trial.showsCity()).toBe(false);
      expect(t.container.dataset["world"]).toBe("globe");
    },
  );

  it("turns to the Earth when the camera goes out before the houses are there", async () => {
    const t = setup("zoom", { bare: true, runSeconds: 600, fromM: 700 });
    t.trial.tookCamera();
    t.world.ready = true;
    t.frame(0);
    t.standAt(1800);
    expect(t.frame(100)).toBe(true);
    await flush();
    framesFor(t, 116, 500);
    expect(t.levelsShown()).toEqual([1]);
  });

  // WHY: at sea no houses come at all, and the globe must not wait for them.
  it("asks for the globe when the start brings no city", async () => {
    const t = setup("zoom", { bare: true, runSeconds: 600, fromM: 700 });
    t.world.ready = true;
    t.frame(0);
    t.trial.bootEnded();
    expect(t.frame(100)).toBe(false);
    await flush();
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    // The run goes out for it.
    expect(framesUntilShown(t, 200, 60_000)).toBeDefined();
  });
});

/**
 * Why these tests matter: `on` is what everybody gets without a key. The city
 * alone ends a few kilometres out, and any frame of it before the globe is
 * the limited view this mode is there to replace.
 */
describe("a page with `on` never shows the city alone", () => {
  /** Frames over `forMs`: each is the globe's, or empty under the label. */
  const watch = (
    t: ReturnType<typeof setup>,
    fromMs: number,
    forMs: number,
  ) => {
    const cityAlone: number[] = [];
    for (let atMs = fromMs; atMs < fromMs + forMs; atMs += 16) {
      const drawn = t.trial.drawsAlone() && t.frame(atMs);
      const stage = t.container.dataset["world"];
      const empty =
        stage === "loading" &&
        !t.trial.showsCity() &&
        t.container.textContent.includes("Loading the globe");
      if (!drawn || !(empty || stage === "globe")) cityAlone.push(atMs);
    }
    expect(cityAlone).toEqual([]);
  };

  it.each([
    ["near the ground, no houses yet", { fromM: 300, bare: true }],
    ["with its houses already there", { fromM: 700 }],
    ["with the data saver on", { fromM: 700, savesData: true }],
    ["at the city's own zoom limit", { fromM: WORLD_TRIAL.waitAtM }],
  ])("%s", async (_name, options) => {
    const t = setup("on", { ...options, readyAfter: 3 });
    watch(t, 0, 1000);
    await flush();
    watch(t, 1000, 1000);
    expect(t.container.dataset["world"]).toBe("loading");
    t.world.ready = true;
    watch(t, 2000, 500);
    expect(t.container.dataset["world"]).toBe("globe");
    if (t.city.children.length === 0) t.addHouses();
    watch(t, 2500, 500);
    t.trial.start();
    watch(t, 3000, 500);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.trial.showsCity()).toBe(true);
    expect(t.gpu.stalls()).toBe(0);
  });

  it("while the camera goes from the street to the whole Earth and back", async () => {
    const t = await opened("on", { fromM: 300 });
    t.trial.start();
    framesFor(t, 2000, 1000);
    t.trial.tookCamera();
    let atMs = 3000;
    for (const m of [300, 1400, 1600, 5000, 7000, FARTHEST_M, 1600, 1400, 50]) {
      t.standAt(m);
      watch(t, atMs, 100);
      atMs += 100;
    }
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
  });

  // WHY: AR frees the globe's memory. The page behind it had only the city.
  it("after AR, where it comes back whole", async () => {
    const t = await opened("on", { fromM: 700 });
    t.trial.start();
    framesFor(t, 2000, 1000);
    t.globe.frame.mockClear();
    t.trial.release();
    expect(t.container.dataset["world"]).toBe("loading");
    expect(t.trial.wantsFrame()).toBe(false);
    watch(t, 5000, 100);
    await flush();
    expect(t.loadGlobe).toHaveBeenCalledTimes(2);
    watch(t, 5100, 1000);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.levelsShown()).toEqual([2]);
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
  });

  it("after AR that came during the first load", async () => {
    const t = setup("on", { fromM: 700, bare: true });
    t.world.ready = true;
    watch(t, 0, 50);
    t.trial.release();
    await flush();
    watch(t, 100, 50);
    await flush();
    watch(t, 200, 500);
    expect(t.loadGlobe).toHaveBeenCalledTimes(2);
    expect(t.levelsShown()).toEqual([1]);
  });

  // WHY: with the height servers down the page must not stay empty either.
  it("nor an empty page for long when the land never comes", async () => {
    const t = setup("on", { fromM: 700 });
    t.world.ready = true;
    t.world.land = t.world.landDrawn = false;
    t.trial.start();
    await flush();
    watch(t, 0, WORLD_TRIAL.maxLandWaitMs + 200);
    expect(t.container.dataset["world"]).toBe("globe");
    watch(t, WORLD_TRIAL.maxLandWaitMs + 200, WORLD_TRIAL.maxCityWaitMs + 200);
    expect(t.levelsShown()).toEqual([0, 2]);
  });

  // The one way left to the city alone, and the label says so.
  it("unless the globe fails, which the page says", async () => {
    const t = setup("on", { fromM: 700, loadFails: true });
    t.frame(0);
    await flush();
    expect(t.frame(100)).toBe(false);
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.container.textContent).toContain("did not load");
    t.trial.release();
    expect(t.frame(200)).toBe(false);
    expect(t.container.textContent).toContain("did not load");
  });
});

/**
 * Why these tests matter: shown too early the globe has a hole or the city
 * floats over it; shown too late the page is the empty view it was.
 */
describe("the Earth before the city", () => {
  // Why this test matters: until the globe is there the page was black for up to
  // ten seconds. The plain Earth has to be on the canvas from the first frame,
  // and be the picture the globe then fades in over.
  it("shows a plain sky and land from the first frame until the globe", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    const starts = () =>
      t.renderer.render.mock.calls.filter(([scene]) =>
        (scene.children as Mesh[]).some(
          (o) => (o.material as Material | undefined)?.name === "world-start",
        ),
      ).length;
    t.frame(0);
    expect(starts()).toBe(1);
    t.world.ready = true;
    await flush();
    framesFor(t, 16, 2000);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.gpu.fades[0]).toBe(1);
    const drawn = starts();
    expect(drawn).toBeGreaterThan(1);
    framesFor(t, 3000, 1000);
    expect(starts()).toBe(drawn);
  });

  it("shows nothing but that and its label until the first picture, without a wait on a shader", async () => {
    const t = setup("on", { bare: true, fromM: 1800, readyAfter: 3 });
    // True: the city's own frame, an empty ground, is not drawn.
    expect(t.frame(0)).toBe(true);
    expect(t.renderer.clear).toHaveBeenCalledTimes(1);
    expect(t.container.textContent).toContain("Loading the globe");
    expect(t.trial.drawsAlone()).toBe(true);
    expect(t.trial.showsCity()).toBe(false);
    await flush();
    t.frame(16);
    t.frame(32);
    expect(t.trial.wantsFrame()).toBe(true);
    expect(t.levelsShown()).toEqual([]);
    t.world.ready = true;
    framesFor(t, 48, 500);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.levelsShown()).toEqual([1]);
    expect(t.gpu.stalls()).toBe(0);
  });

  it("builds up from far out: the globe, then the land, then the city in it", async () => {
    const t = setup("zoom", {
      bare: true,
      fromM: 4800,
      standAtM: 30_000,
      readyAfter: 3,
    });
    const told = vi.fn();
    t.trial.whenDrawn(told);
    t.world.ready = true;
    t.world.land = t.world.landDrawn = false;
    await flush();
    // Out there before the first frame, so that it loads what is looked at.
    expect(t.distanceM()).toBeCloseTo(30_000, 3);
    framesFor(t, 0, 500);
    expect(t.levelsShown()).toEqual([0]);
    t.world.land = true;
    framesFor(t, 500, 500);
    expect(t.levelsShown()).toEqual([0, 1]);
    t.addHouses();
    framesFor(t, 1000, 500);
    // The land is in, but still fades in: houses would float over it.
    expect(t.levelsShown()).toEqual([0, 1]);
    expect(t.trial.showsCity()).toBe(false);
    expect(told).not.toHaveBeenCalled();
    expect(t.trial.linkDistanceM()).toBe(30_000);
    t.world.landDrawn = true;
    framesFor(t, 1500, 500);
    expect(t.levelsShown()).toEqual([0, 1, 2]);
    expect(t.trial.showsCity()).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    expect(t.trial.linkDistanceM()).toBeUndefined();
    expect(t.distanceM()).toBeCloseTo(30_000, 3);
    expect(t.gpu.stalls()).toBe(0);
    expect(t.trial.perfSection().lines.join("\n")).toContain("with the city");
  });

  it("shows the city in the end though the land never came", async () => {
    const t = setup("zoom", { bare: true, fromM: 4800, standAtM: 30_000 });
    t.world.ready = true;
    t.world.land = t.world.landDrawn = false;
    await flush();
    framesFor(t, 0, 500);
    t.addHouses();
    framesFor(t, 500, WORLD_TRIAL.maxCityWaitMs - 100);
    expect(t.levelsShown()).toEqual([0]);
    framesFor(t, 500 + WORLD_TRIAL.maxCityWaitMs, 200);
    expect(t.levelsShown()).toEqual([0, 2]);
    // Two compiled frames: the near scene has two orders, each its programs.
    expect(
      t.globe.frame.mock.calls.filter(([, shown, at]) => !shown && at === 2),
    ).toHaveLength(2);
  });

  // WHY: seen with the height servers down: the houses were loaded, and the
  // page showed the bare land until the whole first load was over.
  it("waits for the city's own heights, but not for heights that never come", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    t.world.ready = true;
    t.world.ground = false;
    await flush();
    framesFor(t, 0, 500);
    t.addHouses();
    framesFor(t, 500, WORLD_TRIAL.maxCityWaitMs - 100);
    expect(t.levelsShown()).toEqual([1]);
    framesFor(t, 500 + WORLD_TRIAL.maxCityWaitMs, 200);
    expect(t.levelsShown()).toEqual([1, 2]);
  });

  // WHY: with the houses on screen first, a globe without them would take
  // them away again.
  it("keeps houses already on screen, whose heights are still to come", async () => {
    const t = setup("zoom", { runSeconds: 600, fromM: 1800 });
    t.world.ready = true;
    t.world.ground = false;
    await flush();
    framesFor(t, 0, 1000);
    expect(t.levelsShown()).toEqual([]);
    t.world.ground = true;
    framesFor(t, 1000, 200);
    expect(t.levelsShown()).toEqual([2]);
  });

  // WHY: near the ground the first picture waits for the land. A height
  // server that does not answer must not keep the page black.
  it("comes without the land when that does not answer", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    t.world.ready = true;
    t.world.land = t.world.landDrawn = false;
    await flush();
    framesFor(t, 0, WORLD_TRIAL.maxLandWaitMs - 100);
    expect(t.levelsShown()).toEqual([]);
    framesFor(t, WORLD_TRIAL.maxLandWaitMs, 200);
    expect(t.levelsShown()).toEqual([0]);
  });

  // WHY: on a slow device the land is in long before the globe's programs
  // are. Given up on time alone, it lost to the blurred globe that the wait
  // is there to avoid, and the programs were built a second time.
  it("keeps the land that is in while the programs still link", async () => {
    const t = setup("on", {
      bare: true,
      fromM: 1800,
      readyAfter: Number.POSITIVE_INFINITY,
    });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, WORLD_TRIAL.maxLandWaitMs + 1000);
    expect(t.levelsShown()).toEqual([]);
    t.gpu.linkAll();
    framesFor(t, WORLD_TRIAL.maxLandWaitMs + 1000, 200);
    expect(t.levelsShown()).toEqual([1]);
    expect(t.gpu.stalls()).toBe(0);
  });

  // WHY: a finer tile that arrives takes the land out of its rest for some
  // frames. One of them at the end of the wait must not lose the land.
  it("keeps the land that is moving again at the end of the wait", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    await flush();
    framesFor(t, 0, 1000);
    t.world.land = false;
    framesFor(t, 1000, WORLD_TRIAL.maxLandWaitMs);
    t.world.land = t.world.ready = true;
    framesFor(t, 1000 + WORLD_TRIAL.maxLandWaitMs, 200);
    expect(t.levelsShown()).toEqual([1]);
  });

  // WHY: the first load of a slow line can last minutes. With the land in
  // nothing more comes over it that the picture needs, so a program that is
  // never ready must not keep the page empty for as long.
  it("comes with its land after the longest wait when a program is never ready", async () => {
    const t = setup("on", {
      bare: true,
      fromM: 1800,
      readyAfter: Number.POSITIVE_INFINITY,
    });
    t.world.ready = true;
    t.world.land = false;
    await flush();
    framesFor(t, 0, 3000);
    t.world.land = true;
    framesFor(t, 3000, WORLD_TRIAL.maxLoadMs - 100);
    expect(t.levelsShown()).toEqual([]);
    framesFor(t, 3000 + WORLD_TRIAL.maxLoadMs, 200);
    expect(t.levelsShown()).toEqual([1]);
  });

  // WHY: a picture of the base that failed for good never counts as loaded.
  it("comes after its longest wait when a base picture is missing", async () => {
    const t = setup("zoom", { bare: true, fromM: 4800, standAtM: 30_000 });
    t.world.ready = true;
    t.world.base = t.world.land = t.world.landDrawn = false;
    await flush();
    framesFor(t, 0, WORLD_TRIAL.maxLoadMs - 100);
    expect(t.levelsShown()).toEqual([]);
    framesFor(t, WORLD_TRIAL.maxLoadMs, 200);
    expect(t.levelsShown()).toEqual([0]);
  });

  // WHY: the run leaves the ground before the houses are there. Back at the
  // city's own distance the city draws alone, and only once it is loaded.
  it("holds at the city's own distance too until the first load is over", async () => {
    const t = setup("zoom", { bare: true, fromM: 1800, runSeconds: 600 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    t.trial.tookCamera();
    t.standAt(1000);
    expect(t.frame(600)).toBe(true);
    t.addHouses();
    framesFor(t, 700, 200);
    expect(t.levelsShown()).toEqual([1, 2]);
    t.trial.start();
    // One more frame of the globe: the city's own programs are asked for first.
    expect(t.frame(1000)).toBe(true);
    expect(t.frame(1016)).toBe(false);
    expect(t.container.dataset["world"]).toBe("city");
  });

  // WHY: whether the city's shaders are waited for is asked before a frame,
  // and the globe's frames do not ask. A city drawn for the first time in the
  // very frame that leaves the globe made the page stand still on its links.
  it("lets the page wait for the shaders of a city that was never drawn", async () => {
    const t = setup("zoom", { bare: true, fromM: 1800, runSeconds: 600 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    t.trial.tookCamera();
    // The step to the city is not done when the camera comes back.
    t.addHouses();
    t.trial.start();
    t.standAt(1000);
    expect(t.trial.drawsAlone()).toBe(true);
    expect(t.frame(600)).toBe(true);
    expect(t.trial.wantsFrame()).toBe(true);
    expect(t.trial.drawsAlone()).toBe(false);
    expect(t.frame(616)).toBe(false);
    // Once it was drawn it goes back at once, as its programs are there.
    framesFor(t, 632, 500);
    t.standAt(3000);
    expect(framesUntilShown(t, 1200)).toBeDefined();
    framesFor(t, 6200, 500);
    t.standAt(1000);
    expect(t.frame(7000)).toBe(false);
  });

  it("goes on with the globe when the camera turns back out meanwhile", async () => {
    const t = setup("zoom", { bare: true, fromM: 1800, runSeconds: 600 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    t.trial.tookCamera();
    t.addHouses();
    t.trial.start();
    t.standAt(1000);
    t.frame(600);
    expect(t.trial.drawsAlone()).toBe(false);
    t.standAt(1800);
    // Already before the next frame: while the city's shaders are waited for,
    // only a picture without the city is let through, so a globe that changed
    // its mind in its own frame alone would never be drawn.
    expect(t.trial.drawsAlone()).toBe(true);
    expect(t.frame(616)).toBe(true);
    expect(t.trial.drawsAlone()).toBe(true);
    expect(t.container.dataset["world"]).toBe("globe");
  });

  // WHY: beyond 100 km the city cannot be shown, so it waits for nothing there.
  // A run that went out so far came back with the wait over, and the houses
  // stood over the bare globe.
  it("counts the city's wait for the land only where the city can be shown", async () => {
    const t = setup("zoom", { bare: true, fromM: 4800, standAtM: 30_000 });
    t.world.ready = true;
    t.world.land = t.world.landDrawn = false;
    await flush();
    framesFor(t, 0, 500);
    t.trial.tookCamera();
    t.addHouses();
    framesFor(t, 500, 1000);
    t.standAt(200_000);
    framesFor(t, 1500, WORLD_TRIAL.maxCityWaitMs);
    t.standAt(30_000);
    const backAt = 1500 + WORLD_TRIAL.maxCityWaitMs;
    framesFor(t, backAt, WORLD_TRIAL.maxCityWaitMs - 100);
    expect(t.levelsShown()).toEqual([0]);
    framesFor(t, backAt + WORLD_TRIAL.maxCityWaitMs, 200);
    expect(t.levelsShown()).toEqual([0, 2]);
  });

  // WHY: a program that never reports ready kept the step going for ever:
  // twice the work in each frame, and the city never in the globe.
  it("ends a step whose programs are never ready after the longest wait", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    expect(t.levelsShown()).toEqual([1]);
    t.gpu.linkNoMore();
    t.addHouses();
    framesFor(t, 500, WORLD_TRIAL.maxLoadMs - 100);
    expect(t.levelsShown()).toEqual([1]);
    const failuresAsked = vi.spyOn(t.gpu.made.at(-1)!, "getUniforms");
    framesFor(t, 500 + WORLD_TRIAL.maxLoadMs, 200);
    expect(t.levelsShown()).toEqual([1, 2]);
    // Asked whether it linked, a program still compiling blocks the page.
    expect(failuresAsked).not.toHaveBeenCalled();
    expect(t.container.dataset["world"]).toBe("globe");
  });

  // WHY: the controls hold the camera at exactly this limit until the globe
  // is made. A distance rounded up there took houses off the screen.
  it("keeps the houses at the zoom limit though the distance is rounded up", async () => {
    const t = setup("zoom", {
      runSeconds: 600,
      fromM: WORLD_TRIAL.waitAtM + 1e-6,
    });
    expect(t.trial.drawsAlone()).toBe(false);
    expect(t.frame(0)).toBe(false);
    expect(t.renderer.clear).not.toHaveBeenCalled();
    t.world.ready = true;
    await flush();
    framesFor(t, 16, 1000);
    expect(t.levelsShown()).toEqual([2]);
  });

  it("lets nobody zoom out beyond the link's distance while nothing is drawn", async () => {
    const t = setup("zoom", {
      bare: true,
      fromM: 4800,
      standAtM: 30_000,
      maxDistance: Number.POSITIVE_INFINITY,
    });
    t.frame(0);
    expect(t.controls.maxDistance).toBe(WORLD_TRIAL.waitAtM);
    await flush();
    t.frame(16);
    expect(t.controls.maxDistance).toBeCloseTo(30_000, 3);
  });

  // WHY: a program that does not link must not reach the screen, also when
  // it comes with the city into a globe that already draws.
  it("goes back to the city when a program of a later step does not link", async () => {
    const t = setup("on", { bare: true, fromM: 1800, failing: "houses" });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    t.addHouses();
    framesFor(t, 500, 200);
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.levelsShown()).toEqual([1]);
    expect(t.frame(1000)).toBe(false);
  });

  it("comes back whole after AR took it in the middle", async () => {
    const t = setup("on", { bare: true, fromM: 1800 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    t.addHouses();
    t.frame(500);
    t.trial.release();
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    expect(t.container.dataset["world"]).toBe("loading");
    t.trial.start();
    t.frame(1000);
    await flush();
    framesFor(t, 1016, 2000);
    expect(t.levelsShown()).toEqual([1, 2]);
  });
});

/**
 * WHY: after a jump to London the Alps' ground stood in London until the new
 * heights had come: green hills beside the Tower, for seconds.
 */
describe("a change of place", () => {
  const openedNear = async (fromM: number) => {
    const t = await opened("on", { fromM });
    t.trial.start();
    framesFor(t, 2000, 1000);
    expect(t.trial.showsCity()).toBe(true);
    t.globe.frame.mockClear();
    t.world.land = t.world.landDrawn = false;
    t.trial.placeChanged();
    return t;
  };

  it("shows nothing of the old place: the new land first, then the city in it", async () => {
    const t = await openedNear(700);
    framesFor(t, 4000, 1000);
    expect(t.levelsShown()).toEqual([]);
    expect(t.trial.showsCity()).toBe(false);
    expect(t.container.textContent).toContain("Loading the globe");
    t.world.land = t.world.landDrawn = true;
    framesFor(t, 5000, 1000);
    expect(t.levelsShown()).toEqual([1]);
    // Longer than the wait for a ground of the same place.
    framesFor(t, 6000, WORLD_TRIAL.maxCityWaitMs + 1000);
    expect(t.levelsShown()).toEqual([1]);
    t.world.field = {};
    framesFor(t, 13_000, 500);
    expect(t.levelsShown()).toEqual([1, 2]);
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.gpu.stalls()).toBe(0);
  });

  it("brings the city in the end when no new ground comes", async () => {
    const t = await openedNear(700);
    t.world.land = t.world.landDrawn = true;
    framesFor(t, 4000, WORLD_TRIAL.maxLoadMs + 1000);
    expect(t.levelsShown()).toEqual([1, 2]);
  });

  it("takes a place without any heights as it is", async () => {
    const t = await openedNear(700);
    t.world.land = t.world.landDrawn = true;
    t.world.ground = false;
    framesFor(t, 4000, 1000);
    expect(t.levelsShown().at(-1)).toBe(2);
  });

  it("keeps the globe on screen, and the camera out there, from far out", async () => {
    const t = await openedNear(20_000);
    framesFor(t, 4000, 500);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.levelsShown()).toEqual([0]);
    expect(t.distanceM()).toBeCloseTo(20_000, 3);
  });

  it("keeps a camera near the place where it stands", async () => {
    const t = await openedNear(3900);
    framesFor(t, 4000, 500);
    expect(t.distanceM()).toBeCloseTo(3900, 3);
    expect(t.controls.maxDistance).toBeGreaterThanOrEqual(3900);
  });

  it("changes nothing for a page whose globe failed", async () => {
    const t = await opened("on", { fromM: 700 });
    t.world.throws = true;
    framesFor(t, 2000, 50);
    t.trial.placeChanged();
    expect(t.container.dataset["world"]).toBe("failed");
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

  // WHY: whether the globe can always be there is decided from these numbers
  // on a phone; one that is missing must not read as a zero.
  it("tells when the globe and the first building were seen, and what it cost", async () => {
    const early = setup("zoom").trial.perfSection();
    expect(early.json).toMatchObject({
      firstGlobeAtMs: null,
      firstBuildingAtMs: null,
    });
    expect(early.lines[1]).toBe(
      "first globe picture not yet · first building not yet",
    );
    const t = await outAtTheGlobe();
    const { lines, json } = t.trial.perfSection(4321.9);
    expect(lines[1]).toMatch(
      /^first globe picture at \d+ ms · first building at 4322 ms$/,
    );
    expect(json).toMatchObject({
      firstGlobeAtMs: expect.any(Number) as number,
      gpuMemory: { geometries: 12, textures: 34 },
      downloads: { bytes: 0, files: 0, unread: 0 },
    });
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
    // An empty frame that waits for the globe is not one.
    if (t.frame(atMs) && t.container.dataset["world"] === "globe") return atMs;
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
