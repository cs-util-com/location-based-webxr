/**
 * `world-compile-ahead.ts`: the globe's frames compiled, not drawn, until
 * their programs are ready.
 *
 * Why these tests matter: the globe's first frames used to link about
 * thirty programs where they were drawn, and the page stood still for
 * seconds on the way out. A frame run through this must build every
 * program its draws would use and draw nothing, give the renderer back
 * exactly as it was even when the frame throws, say "done" only once
 * every program it saw is ready, and name a program that did not link.
 */
import { describe, expect, it, vi } from "vitest";
import { Material, Mesh, PerspectiveCamera, Scene } from "three";
import { compileAndCheckPrograms } from "gps-plus-slam-app-framework/visualization/program-compile-check";

import {
  createCompileAhead,
  type CompileAheadRenderer,
} from "./world-compile-ahead.js";

interface FakeProgram {
  name: string;
  polls: number;
  readyAfter: number;
  failure?: string;
  isReady(): boolean;
  getUniforms(): unknown;
  diagnostics?: { runnable: boolean; programLog: string };
}

/** A renderer that, as three's, gives each compiled material a program. */
function fakeRenderer(options: { readyAfter?: number; failing?: string } = {}) {
  const programs = new Map<unknown, FakeProgram>();
  const draws: Scene[] = [];
  const made = (material: Material): FakeProgram => {
    const p: FakeProgram = {
      name: material.name,
      polls: 0,
      readyAfter: options.readyAfter ?? 0,
      ...(material.name === options.failing ? { failure: "too many" } : {}),
      isReady() {
        return p.polls++ >= p.readyAfter;
      },
      getUniforms() {
        if (r.debug.checkShaderErrors && p.diagnostics === undefined) {
          p.diagnostics = {
            runnable: p.failure === undefined,
            programLog: p.failure ?? "",
          };
        }
        return {};
      },
    };
    return p;
  };
  const compile = (scene: Scene): Set<Material> => {
    const seen = new Set<Material>();
    scene.traverse((o) => {
      const m = (o as Mesh).material as Material | undefined;
      if (m === undefined) return;
      if (!programs.has(m)) programs.set(m, made(m));
      seen.add(m);
    });
    return seen;
  };
  const r = {
    /** The bound target; null for the canvas. */
    target: null as unknown,
    getRenderTarget: () => r.target,
    debug: { checkShaderErrors: false, onShaderError: null },
    properties: { get: (m: unknown) => ({ currentProgram: programs.get(m) }) },
    render: vi.fn((scene: Scene) => {
      draws.push(scene);
    }),
    compile: vi.fn(compile),
  };
  return { r, draws, programs };
}

const sceneOf = (...names: string[]) => {
  const scene = new Scene();
  for (const name of names) {
    const material = new Material();
    material.name = name;
    scene.add(new Mesh(undefined, material));
  }
  return scene;
};

const camera = new PerspectiveCamera();

describe("createCompileAhead", () => {
  // Why this test matters: this is the whole trick of the switch. The
  // globe's programs are built in frames the user does not see, and the
  // renderer must come back unchanged, or every later frame stays a compile.
  it("compiles what the frame draws, draws nothing, and gives the renderer back", () => {
    const { r, draws } = fakeRenderer();
    const { render, compile } = r;
    const ahead = createCompileAhead(r);
    const sky = sceneOf("sky");
    const clouds = sceneOf("clouds");
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(sky, camera);
      (r as unknown as CompileAheadRenderer).compile(clouds, camera);
    });
    expect(draws).toEqual([]);
    expect(compile).toHaveBeenCalledTimes(2);
    expect(r.render).toBe(render);
    expect(r.compile).toBe(compile);
    expect(ahead.done()).toBe(true);
  });

  // Why this test matters: a frame that throws must not leave the swapped
  // render in place; the page would then draw nothing at all.
  it("gives the renderer back when the frame throws", () => {
    const { r } = fakeRenderer();
    const { render, compile } = r;
    const ahead = createCompileAhead(r);
    expect(() =>
      ahead.frame(() => {
        throw new Error("context lost");
      }),
    ).toThrow("context lost");
    expect(r.render).toBe(render);
    expect(r.compile).toBe(compile);
  });

  // Why: a pass binds its target or its override material, draws, and puts
  // the old one back, often without a `finally`. A compile that throws out
  // of such a pass leaves the wrong one bound for every later frame.
  it("lets every pass put its state back when a compile throws, then says so", () => {
    const { r } = fakeRenderer();
    const { render, compile } = r;
    const renderer = r as unknown as CompileAheadRenderer;
    let failures = 0;
    r.compile.mockImplementation(() => {
      failures += 1;
      throw new Error(`compile ${failures}`);
    });
    const scene = sceneOf("wall");
    const ahead = createCompileAhead(renderer, { drawsReadyPasses: false });
    expect(() =>
      ahead.frame(() => {
        r.target = "the pass's target";
        renderer.render(scene, camera);
        r.target = null;
        scene.overrideMaterial = new Material();
        renderer.render(scene, camera);
        scene.overrideMaterial = null;
      }),
    ).toThrow("compile 1");
    expect(failures).toBe(2);
    expect(r.target).toBeNull();
    expect(scene.overrideMaterial).toBeNull();
    expect(r.render).toBe(render);
    expect(r.compile).toBe(compile);
  });

  // Why: the frame's own error is then only what the failed compile led to.
  // The first one is the reason to read in the log.
  it("names the compile's error when the frame then throws as well", () => {
    const { r } = fakeRenderer();
    const { render } = r;
    r.compile.mockImplementation(() => {
      throw new Error("no program");
    });
    const ahead = createCompileAhead(r);
    expect(() =>
      ahead.frame(() => {
        (r as unknown as CompileAheadRenderer).render(sceneOf("a"), camera);
        throw new Error("nothing was drawn");
      }),
    ).toThrow("no program");
    expect(r.render).toBe(render);
  });

  // Why this test matters: with parallel compile a program links in the
  // background; showing the globe before it is ready moves the stall into
  // the first shown frame, the freeze this module exists to remove.
  it("is done only once every program it saw is ready", () => {
    const { r } = fakeRenderer({ readyAfter: 2 });
    const ahead = createCompileAhead(r);
    const scene = sceneOf("a", "b");
    const frame = () =>
      ahead.frame(() => {
        (r as unknown as CompileAheadRenderer).render(scene, camera);
      });
    frame();
    expect(ahead.done()).toBe(false);
    frame();
    expect(ahead.done()).toBe(false);
    expect(ahead.done()).toBe(true);
  });

  // Why: a material whose program three replaced (a new define) is
  // followed to its new program; polling the old one would wait on a
  // program nothing draws, or call the switch done too early.
  it("follows a material to the program it uses now", () => {
    const { r, programs } = fakeRenderer({ readyAfter: 1_000 });
    const ahead = createCompileAhead(r);
    const scene = sceneOf("a");
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(scene, camera);
    });
    expect(ahead.done()).toBe(false);
    const material = (scene.children[0] as Mesh).material as Material;
    const old = programs.get(material);
    programs.set(material, { ...old!, readyAfter: 0, isReady: () => true });
    expect(ahead.done()).toBe(true);
  });

  // Why this test matters: a shader that failed to link would otherwise
  // pass as ready and leave a hole in the globe with no word in the log.
  it("names a program that did not link, and nothing when all linked", () => {
    const { r } = fakeRenderer({ failing: "space air" });
    const ahead = createCompileAhead(r);
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(sceneOf("ok"), camera);
    });
    expect(ahead.failure()).toBeNull();
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(
        sceneOf("space air"),
        camera,
      );
    });
    expect(ahead.failure()).toContain("space air");
    expect(r.debug.checkShaderErrors).toBe(false);
  });

  // Why this matters: a pass that draws once (the live clouds' compose
  // into its own target) can run inside a compiled frame. Turned into a
  // compile, its one draw is lost and the globe keeps an empty cloud map.
  // Such a pass compiles its own programs ahead; drawing it stalls
  // nothing. The globe's own passes, whose programs these frames built,
  // stay compiles (drawn, they would change what the first shown frame
  // links), and so does a canvas draw: it is drawn again every frame.
  it("draws a pass into a target whose programs its own compile built", () => {
    const { r, draws } = fakeRenderer();
    const renderer = r as unknown as CompileAheadRenderer;
    const compose = sceneOf("compose");
    const live = sceneOf("live compose");
    // Compiled ahead by its own pass, outside the compiled frames.
    r.compile(compose);
    const ahead = createCompileAhead(renderer);
    const table = sceneOf("table");
    ahead.frame(() => {
      // And one compiled ahead by its own pass inside a compiled frame.
      renderer.compile(live, camera);
      r.target = "compose target";
      renderer.render(compose, camera);
      renderer.render(table, camera);
      r.target = null;
      renderer.render(compose, camera);
    });
    expect(draws).toEqual([compose]);
    ahead.frame(() => {
      r.target = "a target";
      renderer.render(live, camera);
      // The table's program was built by these frames: compiled only,
      // even once ready.
      renderer.render(table, camera);
      renderer.render(new Scene(), camera);
      r.target = null;
    });
    expect(draws).toEqual([compose, live]);
  });

  // Why: the ambient occlusion draws the scene in one material of its own.
  // three's `compile` ignores that override: it would build the scene's own
  // programs a second time for the pass's target (which no frame uses) and
  // leave the pass's own to link in the frame. Only what the pass draws
  // counts, or programs are built for nothing.
  it("compiles a pass's override material for the objects the pass draws", () => {
    const { r, programs } = fakeRenderer();
    const ahead = createCompileAhead(r);
    const scene = sceneOf("wall", "hidden", "keeps its own");
    const [wall, hidden, keeps] = scene.children as Mesh[];
    hidden!.visible = false;
    (keeps!.material as Material).allowOverride = false;
    const own = scene.children.map((o) => (o as Mesh).material);
    const seen: unknown[] = [];
    r.compile.mockImplementation((s) => {
      seen.push(...s.children.map((o) => (o as Mesh).material));
      programs.set(override, { isReady: () => true } as FakeProgram);
      return new Set([override]);
    });
    const override = new Material();
    scene.overrideMaterial = override;
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(scene, camera);
    });
    expect(wall).toBeDefined();
    expect(seen).toEqual([override, null, own[2]]);
    expect(scene.children.map((o) => (o as Mesh).material)).toEqual(own);
  });

  it("gives the scene its materials back when compiling an override throws", () => {
    const { r } = fakeRenderer();
    const ahead = createCompileAhead(r);
    const scene = sceneOf("wall");
    const own = (scene.children[0] as Mesh).material;
    scene.overrideMaterial = new Material();
    r.compile.mockImplementation(() => {
      throw new Error("context lost");
    });
    expect(() =>
      ahead.frame(() => {
        (r as unknown as CompileAheadRenderer).render(scene, camera);
      }),
    ).toThrow("context lost");
    expect((scene.children[0] as Mesh).material).toBe(own);
  });

  // Why: one override material gets a program per kind of object (a plain
  // mesh, an instanced one). three names only the last as the material's
  // current one; the others would still link in the shown frame.
  it("waits for every program an override material was given", () => {
    const { r } = fakeRenderer();
    const slow = { ready: false, isReady: () => slow.ready };
    const quick = { isReady: () => true };
    const override = new Material();
    r.properties.get = (m) =>
      (m === override
        ? {
            currentProgram: quick,
            programs: new Map([
              ["a", slow],
              ["b", quick],
            ]),
          }
        : {}) as never;
    r.compile.mockImplementation(() => new Set([override]));
    const ahead = createCompileAhead(r);
    const scene = sceneOf("wall");
    scene.overrideMaterial = override;
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(scene, camera);
    });
    expect(ahead.done()).toBe(false);
    slow.ready = true;
    expect(ahead.done()).toBe(true);
  });

  // Why: the city's first frames are compiled a second time when the city
  // arrives, with the ambient occlusion's programs long ready. Its passes
  // draw every frame, so a draw here would be the whole pass for nothing.
  it("draws no pass at all when it is told not to", () => {
    const { r, draws } = fakeRenderer();
    const pass = sceneOf("pass");
    r.compile(pass);
    const ahead = createCompileAhead(r, { drawsReadyPasses: false });
    ahead.frame(() => {
      r.target = "a target";
      (r as unknown as CompileAheadRenderer).render(pass, camera);
      r.target = null;
    });
    expect(draws).toEqual([]);
  });

  // Why this test matters: a program three still links in the background
  // stalls the page where it is drawn. A pass that compiled its own program
  // ahead must wait for it, and then get its one draw, not lose it.
  it("draws such a pass only once its program is ready", () => {
    const { r, draws } = fakeRenderer({ readyAfter: 2 });
    const renderer = r as unknown as CompileAheadRenderer;
    const compose = sceneOf("compose");
    r.compile(compose);
    const ahead = createCompileAhead(renderer);
    const pass = () => {
      ahead.frame(() => {
        r.target = "compose target";
        renderer.render(compose, camera);
        r.target = null;
      });
    };
    pass();
    pass();
    expect(draws).toEqual([]);
    pass();
    expect(draws).toEqual([compose]);
  });

  // Why this test matters: the live clouds check their own shader and fall
  // back to the fixed cloud map when it does not link. Counted here too,
  // that one failure took the whole globe down.
  it("leaves a program to the pass that checks it itself", async () => {
    const { r } = fakeRenderer({ failing: "live clouds" });
    const renderer = r as unknown as CompileAheadRenderer;
    const live = sceneOf("live clouds");
    const ahead = createCompileAhead(renderer);
    const checks: Promise<string | null>[] = [];
    ahead.frame(() => {
      renderer.render(sceneOf("sky"), camera);
      checks.push(
        compileAndCheckPrograms(
          {
            debug: r.debug,
            properties: r.properties,
            // As the live clouds and three's own `compileAsync` do.
            compileAsync: (scene, from) =>
              Promise.resolve(renderer.compile(scene, from)),
          },
          live,
          camera,
          { ownsFailure: true },
        ),
      );
    });
    expect(await checks[0]).toContain("live clouds");
    expect(ahead.done()).toBe(true);
    expect(ahead.failure()).toBeNull();
    expect(ahead.seen()).toBe(1);
  });

  // Why this test matters: the city's shadow switch checks every material of
  // the city. Left out here from then on, the globe would no longer wait for
  // the city's programs in its own light and would freeze where it draws them.
  it("still waits for a program that the shadow switch checked", async () => {
    const { r } = fakeRenderer({ readyAfter: 2 });
    const renderer = r as unknown as CompileAheadRenderer;
    const city = sceneOf("city");
    await compileAndCheckPrograms(
      {
        debug: r.debug,
        properties: r.properties,
        compileAsync: (scene, from) =>
          Promise.resolve(renderer.compile(scene, from)),
      },
      city,
      camera,
    );
    const ahead = createCompileAhead(renderer);
    ahead.frame(() => {
      renderer.render(city, camera);
    });
    expect(ahead.seen()).toBe(1);
    expect(ahead.done()).toBe(false);
  });

  // Why this test matters: the count is the measure the switch reports
  // (programs built ahead); a wrong count hides a regression.
  it("counts the programs it saw", () => {
    const { r } = fakeRenderer();
    const ahead = createCompileAhead(r);
    const scene = sceneOf("a", "b");
    ahead.frame(() => {
      (r as unknown as CompileAheadRenderer).render(scene, camera);
      (r as unknown as CompileAheadRenderer).render(scene, camera);
    });
    expect(ahead.seen()).toBe(2);
    ahead.dispose();
    expect(ahead.seen()).toBe(0);
    expect(ahead.done()).toBe(true);
  });
});
