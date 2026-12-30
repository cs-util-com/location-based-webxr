// @vitest-environment jsdom
/**
 * `world-trial.ts`: when the globe around the city is loaded, drawn and
 * freed.
 *
 * Why these tests matter: the city alone ends a few kilometres out, and nobody
 * may see that limited view. A globe shown before its terrain is there would
 * put a hole under the city; kept while AR runs it would take the memory AR needs; and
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
import { globeReady, type WorldLevel } from "./world-hand-over.js";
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
    field: {} as { extentM?: number },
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
    drawnWith: () => camera,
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
  const ground = new Mesh(undefined, lit);
  const trial = createWorldTrial({
    runSeconds: options.runSeconds,
    standAtM: options.standAtM,
    parts: {
      camera,
      controls,
      container,
      renderer,
      scene: new Scene(),
      city,
      ground,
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
    ground,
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
 * The globe loaded and drawn, the city in it, 3 km out. Its frames after the
 * load: the one its making filled, one that compiles its programs (ready at
 * once here), then those that draw it unseen until it is shown.
 */
async function outAtTheGlobe(maxDistance?: number) {
  const t = setup(maxDistance === undefined ? {} : { maxDistance });
  t.trial.start();
  t.standAt(3000);
  t.frame(0);
  await flush();
  t.frame(100);
  t.frame(200);
  t.world.ready = true;
  t.frame(600);
  expect(t.container.dataset["world"]).toBe("globe");
  return t;
}

/**
 * WHY: only a globe that draws casts a shadow of its own. A city that faded
 * its shadows while the globe still loads, or kept them faded after it
 * failed, would be sunlit under a clouded sky.
 */
describe("the city's cloud shadows", () => {
  it("are whole at every height until the globe draws", () => {
    const t = setup();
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
    const t = setup({ loadFails: true });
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

/** A link from far out, up to the globe's first frame; `meanwhile` runs before
 *  the globe's code is there. */
async function openedFromFar(
  meanwhile?: (t: ReturnType<typeof setup>) => void,
) {
  const t = setup({ standAtM: 30_000, fromM: 4800 });
  t.trial.start();
  t.frame(0);
  expect(t.distanceM()).toBeCloseTo(4800, 3);
  meanwhile?.(t);
  await flush();
  t.world.ready = true;
  for (let atMs = 100; atMs < 1000; atMs += 100) t.frame(atMs);
  return t;
}

describe("the globe's part in a frame", () => {
  it("is told while the globe loads and while it is drawn", async () => {
    const t = setup();
    t.trial.start();
    expect(t.trial.globeTookPart()).toBe(false);
    t.frame(0);
    // Only its code is on the way.
    expect(t.trial.globeTookPart()).toBe(false);
    await flush();
    t.frame(100);
    t.frame(200);
    expect(t.container.dataset["world"]).toBe("loading");
    expect(t.trial.globeTookPart()).toBe(true);
    t.world.ready = true;
    t.frame(300);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.trial.globeTookPart()).toBe(true);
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

  // Why this matters: colours that waited for the globe would jump as it
  // appears.
  it("are the far view's already while the globe loads", async () => {
    const t = setup();
    t.trial.start();
    t.standAt(1800);
    t.frame(0);
    expect(t.container.dataset["world"]).toBe("loading");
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
  it("stands there before the globe's first frame, so that it loads what is looked at, once", async () => {
    const t = await openedFromFar();
    expect(t.globe.frame.mock.calls[0]?.[0]).toBeCloseTo(30_000, 3);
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

  it("stands there when those waiting for the globe are told", async () => {
    const seen: number[] = [];
    await openedFromFar(({ trial, distanceM }) => {
      trial.whenDrawn(() => seen.push(distanceM()));
    });
    expect(seen).toEqual([expect.closeTo(30_000, 3)]);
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

  it("gives the distance up when the globe fails", async () => {
    const t = await openedFromFar(({ world }) => {
      world.throws = true;
    });
    expect(t.container.dataset["world"]).toBe("failed");
    expect(t.trial.linkDistanceM()).toBeUndefined();
    expect(t.distanceM()).toBeCloseTo(WORLD_TRIAL.waitAtM, 3);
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
  // WHY: the city is never shown alone. A page that saved data by waiting
  // would show nothing for the whole first load, and then load the globe too.
  it("asks for the globe before the first frame, with the data saver on too", () => {
    for (const savesData of [false, true]) {
      const t = setup({ savesData });
      expect(t.loadGlobe).toHaveBeenCalledTimes(1);
      expect(t.container.dataset["world"]).toBe("loading");
      expect(t.container.textContent).toContain("Loading the globe");
    }
  });

  it("shows only the plain picture until the land is there", async () => {
    const t = setup();
    t.trial.start();
    t.frame(0);
    await flush();
    for (const atMs of [100, 1000, 5000]) {
      t.frame(atMs);
      expect(t.container.dataset["world"]).toBe("loading");
      expect(t.trial.showsCity()).toBe(false);
    }
    expect(t.container.textContent).toContain("Loading the globe");
    expect(t.trial.wantsFrame()).toBe(true);
    t.world.ready = true;
    t.frame(5016);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.trial.showsCity()).toBe(true);
    expect(t.container.textContent).toContain("A map maker");
  });

  it("tells the globe which frames nobody sees", async () => {
    const t = setup();
    t.trial.start();
    t.frame(0);
    await flush();
    t.frame(100);
    t.frame(200);
    t.frame(300);
    expect(t.globe.frame.mock.calls.map((c) => c[1])).toEqual([false, false]);
    t.world.ready = true;
    t.frame(400);
    expect(t.globe.frame.mock.calls.at(-1)?.[1]).toBe(true);
  });

  it("shows an incomplete globe in the end, so a missing tile cannot hold it back", async () => {
    const t = setup();
    t.trial.start();
    t.frame(0);
    await flush();
    t.frame(0);
    t.frame(WORLD_TRIAL.maxLoadMs - 1);
    expect(t.container.dataset["world"]).toBe("loading");
    t.frame(WORLD_TRIAL.maxLoadMs);
    expect(t.container.dataset["world"]).toBe("globe");
  });

  it("lets the controls out to the whole Earth only while the globe draws, and gives them back", async () => {
    const t = setup();
    t.frame(0);
    expect(t.controls.maxDistance).toBe(4800);
    const drawn = await outAtTheGlobe();
    const own = {
      maxPolarAngle: 1.5,
      zoomSpeed: 1,
      mouseButtons: { LEFT: 2 },
      touches: { ONE: 1 },
    };
    drawn.standAt(1_000_000);
    drawn.frame(1000);
    expect(drawn.controls.maxDistance).toBe(FARTHEST_M);
    expect(drawn.controls.mouseButtons.LEFT).not.toBe(2);
    // Near the ground a drag moves the map again.
    drawn.standAt(1400);
    drawn.frame(2000);
    expect(drawn.controls).toMatchObject({ ...own, maxDistance: FARTHEST_M });
    drawn.standAt(1_000_000);
    drawn.world.throws = true;
    drawn.frame(3000);
    drawn.frame(3016);
    expect(drawn.controls).toMatchObject({ ...own, maxDistance: 4800 });
  });

  it("frees the globe for AR, and a load under way is dropped", async () => {
    const t = await outAtTheGlobe();
    t.trial.release();
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    expect(t.container.dataset["world"]).toBe("loading");

    const late = setup();
    late.frame(0);
    late.trial.release();
    await flush();
    expect(late.globe.setCoarse).not.toHaveBeenCalled();
    late.frame(1000);
    expect(late.globe.frame).not.toHaveBeenCalled();
    expect(late.loadGlobe).toHaveBeenCalledTimes(2);
  });

  it("keeps the city when the globe does not load", async () => {
    const t = setup({ loadFails: true });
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
      const t = setup({ loadHangs: true });
      const drawn = vi.fn();
      t.trial.whenDrawn(drawn);
      t.trial.start();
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
    const t = await outAtTheGlobe(Number.POSITIVE_INFINITY);
    t.standAt(1_000_000);
    const towards = t.camera.position.clone().normalize();
    t.world.throws = true;
    t.frame(1000);
    expect(t.distanceM()).toBeCloseTo(WORLD_TRIAL.waitAtM, 3);
    expect(t.camera.position.clone().normalize().dot(towards)).toBeCloseTo(1);
  });

  // WHY: a link can look at a place far from its city, and a long pan ends
  // there too. The city ends a few kilometres out, so without the globe that
  // camera saw an empty sky under "The globe did not load".
  describe("brings a camera that looks past the city's ground back to it", () => {
    const lookFrom = (t: ReturnType<typeof setup>, x: number, m: number) => {
      t.controls.target.set(x, 40, 100);
      t.camera.position.set(x, 40 + 0.6 * m, 100 + 0.8 * m);
    };

    it("when the globe does not load", async () => {
      const t = setup({ loadFails: true });
      lookFrom(t, 8000, 2000);
      t.trial.start();
      t.frame(0);
      await flush();
      expect(t.container.dataset["world"]).toBe("failed");
      expect(t.controls.target.toArray()).toEqual([0, 0, 0]);
      // The same view, of the city: turned and as far away as before.
      const [x, y, z] = t.camera.position.toArray();
      expect(x).toBeCloseTo(0);
      expect(y).toBeCloseTo(1200);
      expect(z).toBeCloseTo(1600);
    });

    it("when a running globe throws after a long pan", async () => {
      const t = await outAtTheGlobe(Number.POSITIVE_INFINITY);
      t.world.field.extentM = 5568;
      t.ground.position.set(300, 0, -200);
      lookFrom(t, 100_000, 50_000);
      t.world.throws = true;
      t.frame(1000);
      expect(t.controls.target.toArray()).toEqual([300, 0, -200]);
      expect(t.distanceM()).toBeCloseTo(WORLD_TRIAL.waitAtM, 3);
    });

    // WHY: the heights can come after the globe failed. The ground then reaches
    // as far as the outer one, and the camera had left a place it covers.
    it("but not from where the ground will be once its heights are in", async () => {
      const t = setup({ loadFails: true });
      t.world.ground = false;
      lookFrom(t, 4000, 2000);
      t.trial.start();
      t.frame(0);
      await flush();
      expect(t.container.dataset["world"]).toBe("failed");
      expect(t.controls.target.toArray()).toEqual([4000, 40, 100]);
    });

    it("but leaves one that looks at the city's ground where it is", async () => {
      const t = await outAtTheGlobe();
      t.world.field.extentM = 5568;
      lookFrom(t, 5000, 2000);
      t.world.throws = true;
      t.frame(1000);
      expect(t.controls.target.toArray()).toEqual([5000, 40, 100]);
      expect(t.distanceM()).toBeCloseTo(2000, 3);
    });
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
async function opened(options: Parameters<typeof setup>[0], untilMs = 2000) {
  const t = setup(options);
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
    const t = await opened({ runSeconds: 20, fromM: 1800 });
    expect(t.loadGlobe).toHaveBeenCalledTimes(1);
    expect(t.shownAt).toBeDefined();
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.distanceM()).toBeCloseTo(1800, 6);
    t.frame(t.shownAt! + 16);
    expect(t.container.dataset["zoomrun"]).toBe("running");
  });

  it("does so from any distance", async () => {
    const t = await opened({ fromM: 300 });
    expect(t.container.dataset["world"]).toBe("globe");
  });

  // WHY: at sea, or with the map data out, no houses come at all.
  it("does not wait for houses that are not there after the first load", async () => {
    const t = setup({ runSeconds: 600, fromM: 1800, bare: true });
    t.world.ready = true;
    await flush();
    t.trial.start();
    expect(framesUntilShown(t, 0)).toBeDefined();
  });

  // WHY: beside the first load the code shares a slow line; counted from the
  // opening, its limit took the globe away for good before the city was there.
  it("gives the globe's code its full time from the end of the first load", async () => {
    vi.useFakeTimers();
    try {
      const t = setup({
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

  // WHY: drawn at full speed and in full detail, the globe took the processor
  // from the first load, and the first houses came three times later.
  it("draws a few frames a second and coarse land until the first load is over", async () => {
    const t = await opened({ fromM: 1800 });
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

  // WHY: the shown Earth is the whole picture; a paced one would move in steps
  // under the user's hand, and a frame without it would be empty.
  it("draws the shown Earth in every frame a moved camera asks for", async () => {
    const t = await opened({ fromM: 1800 });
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
    const t = await opened({ fromM: 1800 });
    t.trial.start();
    t.frame(5000);
    expect(t.globe.setCoarse).toHaveBeenLastCalledWith(false);
    expect(t.trial.wantsFrame()).toBe(true);
  });

  // WHY: the first load ends with the last neighbour cell, on a slow line after
  // a minute and more. Until then the land around stood in tiles of 200 m a
  // pixel: blurred mountains and a coast in steps. The city's own data is there
  // with its first houses.
  it("brings the full detail once the city is in it, not only after its neighbours", async () => {
    const t = setup({ bare: true, fromM: 1800 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    expect(t.levelsShown()).toEqual([1]);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.addHouses();
    framesFor(t, 500, 500);
    expect(t.levelsShown()).toEqual([1, 2]);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true], [false]]);
    // The neighbours still have the processor.
    t.frame(5000);
    t.frame(5016);
    expect(t.trial.wantsFrame()).toBe(false);
  });

  it("brings it with the first houses where the city is too small to be drawn", async () => {
    const t = setup({ bare: true, fromM: 4800, standAtM: 60_000 });
    t.world.ready = true;
    await flush();
    framesFor(t, 0, 500);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.addHouses();
    framesFor(t, 500, 500);
    expect(t.levelsShown()).toEqual([0, 1]);
    expect(t.globe.setCoarse.mock.calls).toEqual([[true], [false]]);
  });

  // WHY: with a short first load the end of it asked for the full detail while
  // the globe still loaded, and the coarse land waited for the fine one.
  it("stays coarse until it is shown, also when the first load ends before", async () => {
    const t = setup({ runSeconds: 600, fromM: 1800 });
    await flush();
    t.trial.start();
    expect(framesUntilShown(t, 0, 2000)).toBeUndefined();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true]]);
    t.world.ready = true;
    expect(framesUntilShown(t, 2100)).toBeDefined();
    expect(t.globe.setCoarse.mock.calls).toEqual([[true], [false]]);
  });

  // WHY: a walk can empty the city for a moment while the globe is on screen;
  // the wait for the first houses must not take the globe away again.
  it("keeps a globe it shows when the city is empty for a moment", async () => {
    const t = await opened({ fromM: 3000 });
    t.city.clear();
    expect(t.frame(5000)).toBe(true);
  });
});

/**
 * Why these tests matter: a page whose first load brings no city never says
 * that this load is over. The globe waited for that word, so "Loading the
 * globe" stayed for ever, or nothing came at all.
 */
describe("a start that brings no city", () => {
  it("goes on over the Earth it shows, in full detail and at full speed", async () => {
    const t = await opened({ bare: true, fromM: 1800 });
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

  it("gives up on the globe's code after its time limit", async () => {
    vi.useFakeTimers();
    try {
      const t = setup({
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
    const t = setup({ runSeconds: 20, fromM: 1800 });
    t.city.clear();
    await flush();
    t.trial.bootEnded();
    expect(framesUntilShown(t, 0, WORLD_TRIAL.maxLoadMs + 1000)).toBeDefined();
  });

  // WHY: with houses the load goes on after the boot (the cells around, the
  // forests), and the globe must go on taking little.
  it("is not one when the first houses stand", async () => {
    const t = await opened({ fromM: 1800 });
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
 * Why these tests matter: this is the page everybody opens. The city
 * alone ends a few kilometres out, and any frame of it before the globe is
 * the limited view this mode is there to replace.
 */
describe("a page never shows the city alone", () => {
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
    const t = setup({ ...options, readyAfter: 3 });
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
    const t = await opened({ fromM: 300 });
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
    const t = await opened({ fromM: 700 });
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
    const t = setup({ fromM: 700, bare: true });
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
    const t = setup({ fromM: 700 });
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
    const t = setup({ fromM: 700, loadFails: true });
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
    const t = setup({ bare: true, fromM: 1800 });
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
    const t = setup({ bare: true, fromM: 1800, readyAfter: 3 });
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
    const t = setup({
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
    const t = setup({ bare: true, fromM: 4800, standAtM: 30_000 });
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
    const t = setup({ bare: true, fromM: 1800 });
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

  // WHY: near the ground the first picture waits for the land. A height
  // server that does not answer must not keep the page black.
  it("comes without the land when that does not answer", async () => {
    const t = setup({ bare: true, fromM: 1800 });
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
    const t = setup({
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
    const t = setup({ bare: true, fromM: 1800 });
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
    const t = setup({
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
    const t = setup({ bare: true, fromM: 4800, standAtM: 30_000 });
    t.world.ready = true;
    t.world.base = t.world.land = t.world.landDrawn = false;
    await flush();
    framesFor(t, 0, WORLD_TRIAL.maxLoadMs - 100);
    expect(t.levelsShown()).toEqual([]);
    framesFor(t, WORLD_TRIAL.maxLoadMs, 200);
    expect(t.levelsShown()).toEqual([0]);
  });

  // WHY: beyond 100 km the city cannot be shown, so it waits for nothing there.
  // A run that went out so far came back with the wait over, and the houses
  // stood over the bare globe.
  it("counts the city's wait for the land only where the city can be shown", async () => {
    const t = setup({ bare: true, fromM: 4800, standAtM: 30_000 });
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
    const t = setup({ bare: true, fromM: 1800 });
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

  it("shows the houses at the zoom limit though the distance is rounded up", async () => {
    const t = setup({ fromM: WORLD_TRIAL.waitAtM + 1e-6 });
    t.trial.start();
    t.world.ready = true;
    await flush();
    framesFor(t, 16, 1000);
    expect(t.levelsShown()).toEqual([2]);
  });

  it("lets nobody zoom out beyond the link's distance while nothing is drawn", async () => {
    const t = setup({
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
    const t = setup({ bare: true, fromM: 1800, failing: "houses" });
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
    const t = setup({ bare: true, fromM: 1800 });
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
    const t = await opened({ fromM });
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
    const t = await opened({ fromM: 700 });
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
    const t = setup({ runSeconds: 20 });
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
    // The globe is not there yet: the way out waits.
    expect(t.distanceM()).toBeCloseTo(1000, 6);
    expect(t.container.dataset["zoomrun"]).toBe("waiting");
    t.world.ready = true;
    let farthest = 0;
    for (; atMs < 40_000; atMs += 100) {
      t.frame(atMs);
      farthest = Math.max(farthest, t.distanceM());
    }
    expect(farthest).toBeCloseTo(FARTHEST_M, 0);
    expect(t.container.dataset["zoomrun"]).toBe("done");
    expect(t.camera.position.distanceTo(from)).toBeLessThan(0.01);
    const { json, lines } = t.trial.perfSection();
    expect(JSON.stringify(json)).toContain("out over 100 km");
    expect(lines.join("\n")).toContain("back under 100 km");
    expect(lines.join("\n")).toContain("run done");
  });

  // WHY: whether the globe can always be there is decided from these numbers
  // on a phone; one that is missing must not read as a zero.
  it("tells when the globe and the first building were seen, and what it cost", async () => {
    const early = setup().trial.perfSection();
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

  it("ends when the globe is released, as AR does", async () => {
    const t = await opened({ runSeconds: 20 });
    t.frame(3000);
    t.frame(4000);
    expect(t.container.dataset["zoomrun"]).toBe("running");
    t.trial.release();
    expect(t.container.dataset["zoomrun"]).toBe("stopped");
    const m = t.distanceM();
    t.frame(60_000);
    expect(t.distanceM()).toBeCloseTo(m, 6);
  });

  // WHY: a new place shows its plain start picture until its land is in. A run
  // that went on under it would lose the seconds of the way out.
  it("stands still while the land of a new place is still to come", async () => {
    const t = await opened({ runSeconds: 20 });
    t.frame(3000);
    t.world.land = t.world.landDrawn = false;
    t.trial.placeChanged();
    const m = t.distanceM();
    framesFor(t, 3016, 1000);
    expect(t.distanceM()).toBeCloseTo(m, 6);
    t.world.land = t.world.landDrawn = true;
    framesFor(t, 4016, 2000);
    expect(t.distanceM()).toBeGreaterThan(2 * m);
    expect(t.container.dataset["zoomrun"]).toBe("running");
  });

  // WHY: AR can begin before the first load is done. A run still waiting then
  // started by itself after AR and took the camera from the user.
  it("ends when the globe is released while it still waits", () => {
    const t = setup({ runSeconds: 20 });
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
    const t = setup({ runSeconds: 20 });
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
    const t = setup({ readyAfter: 3 });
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
    for (let ms = 1000; ms < 3000; ms += 100) t.frame(ms);
    expect(t.container.dataset["world"]).toBe("globe");
    expect(t.globe.redrawTables).toHaveBeenCalledTimes(1);
    expect(t.gpu.stalls()).toBe(0);
  });
});

describe("the switch to the globe and back", () => {
  // Why this test matters: the globe's first frames linked its programs
  // where they were drawn, and the way out stood still for seconds. Its
  // programs must be built while the city still shows, no draw may wait
  // on a link, and the first frame that shows the globe must add no
  // program at all (renderer.info.programs before and after).
  it("builds the globe's programs ahead: no draw waits, the first shown frame adds none", async () => {
    const t = setup({ readyAfter: 3 });
    t.trial.start();
    t.standAt(3000);
    t.frame(0);
    await flush();
    t.world.ready = true;
    let atMs = 16;
    let addedByFirstShown: number | undefined;
    for (; atMs < 1000 && addedByFirstShown === undefined; atMs += 16) {
      const before = t.renderer.info.programs.length;
      t.frame(atMs);
      if (t.container.dataset["world"] === "globe") {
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

  it("fades the last picture before it out over the globe's", async () => {
    const t = await opened({});
    if (t.shownAt === undefined) throw new Error("the globe was never shown");
    expect(t.renderer.copyFramebufferToTexture).toHaveBeenCalled();
    const d = WORLD_FADE.durationMs;
    t.renderer.copyFramebufferToTexture.mockClear();
    t.frame(t.shownAt + d / 2);
    expect(t.trial.wantsFrame()).toBe(true);
    t.frame(t.shownAt + d);
    t.frame(t.shownAt + d + 100);
    expect(fadeOpacities(t)).toEqual([1, 0.5]);
    // At rest no picture is kept: that copy would cost every frame.
    t.frame(t.shownAt + d + 200);
    expect(t.renderer.copyFramebufferToTexture).not.toHaveBeenCalled();
  });

  // Why this test matters: a globe program that does not link must not
  // reach the screen: the city stays as it was, drawn by the renderer's
  // own draw, its ground in its own colours, its controls its own.
  it("leaves the city unchanged when a globe program does not link", async () => {
    const t = setup({ failing: "space air" });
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

  it("gives the globe up for AR and brings it back afterwards", async () => {
    const t = await outAtTheGlobe();
    t.trial.release();
    expect(t.globe.dispose).toHaveBeenCalledTimes(1);
    t.frame(3000);
    await flush();
    expect(framesUntilShown(t, 3016)).toBeDefined();
    expect(t.loadGlobe).toHaveBeenCalledTimes(2);
    expect(t.gpu.stalls()).toBe(0);
  });
});
