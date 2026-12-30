/**
 * The shader programs of the drawn city, through the real layer table and a
 * model of three's own bookkeeping: a frame gives every drawn material its
 * program, a disposed material gives its share back, and a program without
 * a user is deleted, so that the next one of the same text links again.
 *
 * WHY THESE TESTS MATTER: a link blocks the page, for many seconds on a
 * loaded machine, and shows in nothing the other tests read: the city is
 * drawn correctly either way.
 */

import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLookMix } from "osm-h3/three";

import { cityPart, FIXTURE_ORIGIN } from "./city-part-fixture.js";
import { CityParts } from "./city-parts.js";
import { applyCityUpdate, EMPTY_CITY, placedCity } from "./held-city.js";
import type * as MeshLayersModule from "./mesh-layers.js";
import { drawMeshLayers, type MeshLayers } from "./mesh-layers.js";
import type { CityPart, RegionSlabs } from "./worker/protocol.js";

// The real layer table, except where a test replaces one draw of it.
vi.mock("./mesh-layers.js", async (importActual) => {
  const actual = await importActual<typeof MeshLayersModule>();
  return { ...actual, drawMeshLayers: vi.fn(actual.drawMeshLayers) };
});

const MESH = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
  indices: new Uint32Array([0, 1, 2]),
  triangleCount: 1,
  forcedEars: 0,
};
const slabs = (count: number): RegionSlabs["regions"] =>
  Array.from({ length: count }, (_, i) => ({
    id: `region-${i}`,
    medianScore: i,
    tiles: { ...MESH, edges: new Float32Array(6) },
  }));
const chunk = (): CityPart["buildings"] => [
  { key: "0,0", colors: new Float32Array(9).fill(0.5), mesh: MESH },
];

/** three's program bookkeeping, for the materials under one root. */
class Programs {
  /** How often each program was linked. */
  readonly links = new Map<string, number>();
  private readonly users = new Map<string, Set<THREE.Material>>();
  /** The programs each material holds: three keeps those of earlier states. */
  private readonly known = new Map<THREE.Material, Set<string>>();

  constructor(private readonly root: THREE.Object3D) {}

  /**
   * A frame that draws the objects `sees` lets through (all by default).
   * `state` stands for the lights, environment and tone mapping, which are
   * part of every program's key.
   */
  frame(
    sees: (object: THREE.Object3D, index: number) => boolean = () => true,
    state = "",
  ) {
    this.root.children.filter(sees).forEach((object) => {
      const material = (object as THREE.Mesh)
        .material as THREE.MeshStandardMaterial;
      const key = [
        material.transparent ? "translucent" : "opaque",
        material.vertexColors,
        material.customProgramCacheKey(),
        state,
      ].join("|");
      const own = this.known.get(material) ?? new Set();
      if (own.has(key)) return;
      if (own.size === 0) this.releaseWithItsMaterial(material, own);
      own.add(key);
      const { uniforms, vertexShader, fragmentShader } =
        THREE.ShaderLib.standard;
      material.onBeforeCompile(
        {
          uniforms: { ...uniforms },
          vertexShader,
          fragmentShader,
        } as unknown as THREE.WebGLProgramParametersWithUniforms,
        {} as THREE.WebGLRenderer,
      );
      const users = this.users.get(key) ?? new Set();
      this.users.set(key, users);
      if (users.size === 0) this.links.set(key, (this.links.get(key) ?? 0) + 1);
      users.add(material);
    });
  }

  private releaseWithItsMaterial(material: THREE.Material, own: Set<string>) {
    this.known.set(material, own);
    material.addEventListener("dispose", () => {
      for (const key of own) this.users.get(key)?.delete(material);
      this.known.delete(material);
    });
  }

  /** Materials that hold a program now, drawn or kept. */
  get held(): number {
    return this.known.size;
  }

  /** The most often any one program was linked. */
  get mostLinks(): number {
    return Math.max(0, ...this.links.values());
  }
}

function drawnCity(...layers: (keyof MeshLayers)[]) {
  const root = new THREE.Group();
  const city = new CityParts(root);
  const programs = new Programs(root);
  const mix = createLookMix();
  const only = (on: readonly string[]): MeshLayers =>
    Object.fromEntries(
      [
        "buildings",
        "trees",
        "furniture",
        "plates",
        "poi",
        "roads",
        "areas",
      ].map((layer) => [layer, on.includes(layer)]),
    );
  const draw = (
    of: { regions?: RegionSlabs["regions"]; parts?: CityPart[] },
    on: readonly string[] = layers,
  ) => {
    const parts = of.parts ?? [];
    const cells = parts.map((part) => part.cell);
    const held = parts.reduce(
      (city, part) => applyCityUpdate(city, { part, cells, owed: 0 }),
      EMPTY_CITY,
    );
    const placed = placedCity(held, { frameOrigin: FIXTURE_ORIGIN });
    return city.draw(
      of.regions === undefined
        ? placed
        : {
            ...placed,
            slabs: {
              of: { regions: of.regions, frameOrigin: FIXTURE_ORIGIN },
              shift: { x: 0, y: 0, up: 0 },
            },
          },
      {
        layers: only(on),
        context: { colourForScore: (score) => score },
        looksOf: (part) => (part.colourScheme === "blend" ? mix : undefined),
      },
    );
  };
  return { root, city, programs, draw };
}

describe("the program of the area slabs", () => {
  // WHY: this is every arriving cell and every layer switch.
  it("is linked once over many redraws", () => {
    const { programs, draw } = drawnCity("areas");
    for (const count of [3, 3, 1, 4, 2]) {
      draw({ regions: slabs(count) });
      programs.frame();
    }
    expect([...programs.links.values()]).toEqual([1]);
  });

  // WHY: cells arrive faster than frames while the page loads. The slabs of
  // the middle redraw never got a program, so keeping one of THOSE in place
  // of a drawn one would keep nothing.
  it("survives redraws with no frame between them", () => {
    const { programs, draw } = drawnCity("areas");
    draw({ regions: slabs(2) });
    programs.frame();
    for (let i = 0; i < 3; i++) draw({ regions: slabs(2) });
    programs.frame();
    expect([...programs.links.values()]).toEqual([1]);
  });

  // WHY: three gives no program to an object out of view, so the slab kept
  // must be one that was in view, whichever that is.
  it.each([0, 1, 2])("survives when only slab %i was in view", (seen) => {
    const { programs, draw } = drawnCity("areas");
    draw({ regions: slabs(3) });
    programs.frame((_, index) => index === seen);
    draw({ regions: slabs(3) });
    programs.frame();
    expect([...programs.links.values()]).toEqual([1]);
  });

  // WHY: a place change scores nothing for a pass, and the switch takes the
  // layer away for as long as the user likes; both come back.
  it.each([
    ["no region is left", { regions: slabs(0) }, ["areas"]],
    ["there is no pass", {}, ["areas"]],
    ["the layer is off", { regions: slabs(3) }, []],
  ] as const)("survives redraws while %s", (_, of, on) => {
    const { root, programs, draw } = drawnCity("areas");
    draw({ regions: slabs(3) });
    programs.frame();
    for (let i = 0; i < 3; i++) {
      draw(of, on);
      programs.frame();
      expect(root.children).toHaveLength(0);
      expect(programs.held).toBe(1);
    }
    draw({ regions: slabs(3) });
    programs.frame();
    expect([...programs.links.values()]).toEqual([1]);
  });

  // WHY: a spare per redraw would grow without end on a long walk.
  it("costs one spare material, and none after a clear", () => {
    const { city, programs, draw } = drawnCity("areas");
    for (let i = 0; i < 5; i++) {
      draw({ regions: slabs(3) });
      programs.frame();
      expect(programs.held).toBeLessThanOrEqual(4);
    }
    city.clear();
    expect(programs.held).toBe(0);
    city.clear();
    draw({ regions: slabs(3) });
    programs.frame();
    expect(programs.held).toBe(3);
  });
});

describe("a material that several slabs share", () => {
  const drawLayers = vi.mocked(drawMeshLayers);
  const drawAsUsual = drawLayers.getMockImplementation()!;
  afterEach(() => {
    drawLayers.mockImplementation(drawAsUsual);
  });

  /** From here on, one material for every object the layer table makes. */
  function shareOneMaterial(): THREE.Material {
    const shared = new THREE.MeshStandardMaterial();
    drawLayers.mockImplementation((...args) => {
      const drawn = drawAsUsual(...args);
      for (const object of drawn.objects) {
        (object as THREE.Mesh).material = shared;
      }
      return drawn;
    });
    return shared;
  }

  // WHY: the first slab removed makes the material the spare. If the second
  // then disposed it, the spare would hold no program, and the next slabs
  // would link theirs again although a spare is kept.
  it("keeps its program when they are all removed", () => {
    const { programs, draw } = drawnCity("areas");
    const disposed = vi.fn();
    shareOneMaterial().addEventListener("dispose", disposed);
    draw({ regions: slabs(2) });
    programs.frame();
    draw({ regions: [] });
    expect(disposed).not.toHaveBeenCalled();
    expect(programs.held).toBe(1);
  });

  // WHY: a compile note per slab would lengthen the material's program key
  // each time, so its program would never be the one its kind already has.
  it("has the same program key however many slabs wear it", () => {
    const keyWith = (count: number) => {
      const shared = shareOneMaterial();
      drawnCity("areas").draw({ regions: slabs(count) });
      return shared.customProgramCacheKey();
    };
    expect(keyWith(3)).toBe(keyWith(1));
  });
});

describe("the programs of the parts", () => {
  const part = (build: number, over: Partial<CityPart> = {}) =>
    cityPart({
      buildKey: String(build),
      buildings: chunk(),
      roads: chunk(),
      plates: chunk(),
      ...over,
    });

  // WHY: with one cell drawn, a new look or better heights replace every
  // building, road and plate there is in one redraw.
  it.each(["buildings", "roads", "plates"] as const)(
    "links the %s once when the only part is replaced",
    (layer) => {
      const { programs, draw } = drawnCity(layer);
      for (let build = 0; build < 4; build++) {
        draw({ parts: [part(build)] });
        programs.frame();
      }
      draw({ parts: [part(9)] }, []);
      programs.frame();
      draw({ parts: [part(9)] });
      programs.frame();
      expect([...programs.links.values()]).toEqual([1]);
    },
  );

  // WHY: a change of lights gives only what is in view the new program. The
  // buildings behind the camera keep the old one, and each redraw that takes
  // one of them away with the last building in view would keep the wrong
  // spare: one more link per such redraw, for one change of lights.
  it("links once per state however many outdated buildings go later", () => {
    const { programs, draw } = drawnCity("buildings");
    const cell = (name: string, build = 0) => part(build, { cell: name });
    const behind = ["b", "c", "d"].map((name) => cell(name));
    const inView = (_: THREE.Object3D, index: number) => index === 0;
    draw({ parts: [cell("a"), ...behind] });
    programs.frame(undefined, "day");
    programs.frame(inView, "night");
    const front = new Set<THREE.Object3D>();
    for (let build = 1; behind.length > 0; build++) {
      behind.pop();
      front.clear();
      const { added } = draw({ parts: [cell("a", build), ...behind] });
      for (const object of added) front.add(object);
      programs.frame((object) => front.has(object), "night");
    }
    expect([...programs.links.values()]).toEqual([1, 1]);
  });

  // WHY: a build for the time of day has a program of its own. One spare for
  // both kinds would drop the older just when a switch back needs it.
  it("links each kind once when the look goes back and forth", () => {
    const { programs, draw } = drawnCity("buildings", "roads");
    const lookColours = Array.from({ length: 4 }, () => new Uint8Array(9));
    const blended = [{ ...chunk()[0]!, lookColours }];
    for (let build = 0; build < 6; build++) {
      draw({
        parts: [
          build % 2 === 0
            ? part(build)
            : part(build, {
                colourScheme: "blend",
                buildings: blended,
                roads: blended,
              }),
        ],
      });
      programs.frame();
    }
    expect(programs.links.size).toBeGreaterThan(1);
    expect(programs.mostLinks).toBe(1);
  });
});
