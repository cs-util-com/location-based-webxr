/**
 * `BuildingView` disposes the route agent through the framework's shared
 * `disposeObject3D`, not a private copy, and holds the materials of what it
 * redraws until it is disposed itself.
 *
 * WHY THIS TEST EXISTS. The private `disposeMesh` this replaces duplicated a
 * shared helper in a package `GpsPlusSlamJs_OsmDemo` already depends on, so
 * nothing structural prevented reuse — only not knowing it was there.
 *
 * WHY IT IS NOT A PURE WIRING TEST. The two functions are NOT equivalent, and
 * the swap is only safe because of a precondition nobody had written down:
 * `disposeObject3D` walks every DESCENDANT and disposes each material's `.map`
 * TEXTURE, neither of which the private copy did. On a mesh with children, or
 * one sharing a texture with something that outlives it, the swap would
 * over-dispose — and three.js does not report drawing a freed resource, so the
 * symptom is silent absence, exactly the failure mode `building-view.ts`'s own
 * teardown comments are about. So this file pins the PRECONDITION first and the
 * wiring second.
 *
 * Runtime coverage is possible here and only here: `BuildingView` constructs a
 * `THREE.WebGLRenderer` and cannot be instantiated in the unit suite, but the
 * agent it disposes is built from ingredients that CAN be: a cone plus a
 * `MeshStandardMaterial`. The redraw methods run on a bare prototype. The
 * source-text half then checks that the production file actually
 * routes through the shared helper, which no runtime test could see.
 *
 * @see building-view.ts.md
 * @see ../../GpsPlusSlamJs_AppFramework/src/visualization/three-dispose.ts.md
 */

import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { disposeObject3D } from "gps-plus-slam-app-framework/visualization/three-dispose";
import { BuildingView } from "./building-view.js";
import { cellFaceMaterial, cellOutlineMaterial } from "./cell-materials.js";
import type { CellMesh } from "./cell-mesh.js";
import { cellPreset, DEFAULT_CELL_PRESET } from "./cell-presets.js";
import { undergroundMaterial } from "./underground-lines.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(HERE, "building-view.ts"), "utf-8");

/**
 * The route agent, with `makeAgent`'s real geometry and material settings.
 *
 * The numbers are copied from `building-view.ts` (`AGENT_RADIUS_M`,
 * `AGENT_HEIGHT_M`, `ROUTE_COLOUR`) rather than invented, because a replica
 * that quietly differs from production is a test that proves something about
 * itself. They are duplicated rather than imported because those constants are
 * module-private in a file that cannot be imported here — it constructs a
 * `WebGLRenderer` at module scope.
 */
function agentLikeMesh(): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.ConeGeometry(1.2, 4, 10),
    new THREE.MeshStandardMaterial({
      color: 0xff7a1a,
      emissive: 0xff7a1a,
      emissiveIntensity: 0.6,
      roughness: 0.4,
      metalness: 0,
    }),
  );
}

describe("BuildingView disposal preconditions", () => {
  it("disposes no descendants, because production never parents anything to the agent", () => {
    // THE FIRST HALF OF THE PRECONDITION. `disposeObject3D` traverses; the copy
    // it replaces did not. Equivalent only while the agent stays a leaf node.
    //
    // ASSERTED AGAINST THE PRODUCTION SOURCE, not against a mesh built here.
    // The first version of this test constructed a fresh `THREE.Mesh` and
    // checked `children.length === 0` — which is a property of three.js's
    // constructor and cannot fail for ANY state of `building-view.ts`. It read
    // as a guard and guarded nothing; a review caught it. The claim that
    // actually needs guarding is that no code path adds a child to it,
    // and only the source can say that.
    expect(SOURCE).not.toContain("this.agent.add(");
    expect(SOURCE).not.toContain("this.agent?.add(");
    expect(SOURCE).not.toContain("this.agent!.add(");
  });

  it("carries no texture, so texture disposal is a no-op", () => {
    // THE SECOND HALF. `disposeObject3D` frees `material.map`. A shared texture
    // freed here would blacken whatever else sampled it, and three reports
    // nothing.
    //
    // `makeAgent` is private, so the assertion is weak by construction: it says
    // a `MeshStandardMaterial` built with these settings has no map, and is
    // backed by the source-text check below that nothing assigns to
    // `this.agent.material` afterwards.
    expect(agentLikeMesh().material).toMatchObject({ map: null });
  });

  it("frees geometry and material of a leaf mesh", () => {
    // The behaviour the private helper provided, asserted of the shared one so
    // the swap is not taken on faith.
    const mesh = agentLikeMesh();
    const geometry = vi.spyOn(mesh.geometry, "dispose");
    const material = vi.spyOn(mesh.material as THREE.Material, "dispose");

    disposeObject3D(mesh);

    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
  });

  it("frees every material of an array-material mesh", () => {
    // The one case the private helper's docstring called out — "materials may
    // be an array; three does not do this" — kept as a regression because it is
    // the reason that helper was written in the first place.
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]);
    const spies = (mesh.material as THREE.Material[]).map((one) =>
      vi.spyOn(one, "dispose"),
    );

    disposeObject3D(mesh);

    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});

describe("BuildingView disposal wiring", () => {
  it("defines no private mesh-disposal helper", () => {
    // Source text, because the helper was private and unreachable from a test.
    // Its absence is the whole deliverable of this milestone.
    expect(SOURCE).not.toMatch(/function\s+disposeMesh\s*\(/);
  });

  it("never reassigns the material of the agent or the grid", () => {
    // The other half of the texture precondition. `disposeObject3D` frees
    // `material.map`; the replicas above show the ORIGINAL materials carry
    // none, and this says nothing swaps a different material in later — which
    // is not hypothetical in this file, where the ground's material is swapped
    // by the height ramp and that swap already caused a double-dispose bug.
    // For the grid it would leave the held material behind.
    expect(SOURCE).not.toMatch(/this\.agent[!?]?\.material\s*=/);
    expect(SOURCE).not.toMatch(/this\.cellMesh[!?]?\.material\s*=/);
  });

  it("imports the shared helper and uses it at every disposal site", () => {
    expect(SOURCE).toContain(
      'from "gps-plus-slam-app-framework/visualization/three-dispose"',
    );
    // One site: the agent in teardown. A count rather than a boolean, so
    // deleting it fails loudly instead of leaving a leak the gate calls green.
    const uses = SOURCE.match(/\bdisposeObject3D\(/g) ?? [];
    expect(uses).toHaveLength(1);
  });
});

/** The materials the view holds, by the field that holds each. */
const HELD = ["cellFaces", "cellLines", "undergroundInk", "routeInk"] as const;

/** A grid of one filled and one outlined cell. */
const GRID = {
  positions: new Float32Array(9),
  colors: new Float32Array(12),
  normals: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  linePositions: new Float32Array(6),
  lineColors: new Float32Array(6),
  cellForTriangle: ["cell"],
} as unknown as CellMesh;
const NO_GRID = {
  ...GRID,
  indices: new Uint32Array(),
  linePositions: new Float32Array(),
} as CellMesh;

describe("what BuildingView redraws on a held material", () => {
  // WHY: three deletes a shader program with its last material. A redraw that
  // frees the old material before the next frame compiles the new one links
  // the same program again, which blocks the page, at every publish.
  it("keeps the material alive over redraws and states with nothing drawn, and frees each geometry", () => {
    const freed: string[] = [];
    const root = new THREE.Group();
    const held = {
      cellFaces: cellFaceMaterial(cellPreset(DEFAULT_CELL_PRESET)),
      cellLines: cellOutlineMaterial(),
      undergroundInk: undergroundMaterial(),
      routeInk: new THREE.LineBasicMaterial(),
    };
    for (const name of HELD) {
      held[name].addEventListener("dispose", () => freed.push(name));
    }
    const agent = new THREE.Mesh();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        ...held,
        cellLook: cellPreset(DEFAULT_CELL_PRESET),
        content: root,
        scene: root,
        container: { dataset: {} },
        agent,
        requestFrame: vi.fn(),
      },
    ) as unknown as BuildingView;
    const lines = [new Float32Array([0, 0, 1, 1])];
    const path = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
    ];
    const materials = () =>
      new Set(
        root.children
          .filter((o) => o !== agent)
          .map((o) => (o as THREE.Mesh).material),
      );
    const geometries: ReturnType<typeof vi.spyOn>[] = [];
    for (let i = 0; i < 3; i++) {
      view.renderCells(GRID);
      view.renderUnderground(lines);
      view.followRoute(path);
      expect(materials()).toEqual(new Set(Object.values(held)));
      for (const object of root.children) {
        if (object === agent) continue;
        geometries.push(vi.spyOn((object as THREE.Mesh).geometry, "dispose"));
      }
      if (i === 1) continue;
      view.renderCells(NO_GRID);
      view.renderUnderground([]);
      view.clearRoute();
      expect(root.children).toHaveLength(0);
    }
    expect(freed).toEqual([]);
    expect(geometries).toHaveLength(12);
    for (const dispose of geometries) expect(dispose).toHaveBeenCalledOnce();
  });

  // WHY: a preset chosen while the grid is off must reach the grid that comes
  // back, now that the material is not made from the preset any more.
  it("takes a grid look chosen while no grid is drawn", () => {
    const cellFaces = cellFaceMaterial(cellPreset(DEFAULT_CELL_PRESET));
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      { cellFaces, requestFrame: vi.fn() },
    ) as unknown as BuildingView;
    view.setCellPreset(cellPreset("prototype"));
    const { opacity, transparent, depthWrite, fog } = cellFaceMaterial(
      cellPreset("prototype"),
    );
    expect(cellFaces).toMatchObject({ opacity, transparent, depthWrite, fog });
  });

  // WHY: held past every redraw, so only the teardown can free them, and it
  // needs a renderer to run: the source is what a test can read.
  it("frees every held material with the view", () => {
    const teardown = SOURCE.slice(SOURCE.indexOf("  dispose(): void {"));
    for (const name of HELD) {
      expect(teardown).toContain(`this.${name}.dispose();`);
    }
  });
});

describe("BuildingView.dispose and the lights around the city", () => {
  // WHY THIS TEST MATTERS. The lamps' buffers and the city edge's map belong
  // to nobody else, so a thrown away view would keep them on the GPU. The
  // globe's land reads that map: freed before the globe is gone, a last frame
  // of it would upload the map again.
  it("frees the lamps and the edge's map, after the last frame and the globe", () => {
    const log: string[] = [];
    // Whatever else the teardown touches takes every call.
    const anything: unknown = new Proxy(() => undefined, {
      get: () => anything,
      apply: () => anything,
    });
    const known: Record<string | symbol, unknown> = {
      cancelFrame: () => log.push("frame"),
      world: { release: () => log.push("globe") },
      nightStreets: { dispose: () => log.push("lamps") },
      surroundings: { dispose: () => log.push("edge") },
    };
    const view = new Proxy(known, {
      get: (target, name) => (name in target ? target[name] : anything),
    });
    BuildingView.prototype.dispose.call(view);
    expect(log).toEqual(["frame", "globe", "lamps", "edge"]);
  });
});
