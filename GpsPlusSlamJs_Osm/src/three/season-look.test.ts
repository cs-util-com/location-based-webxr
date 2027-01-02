/**
 * Why this suite matters: the look lives in shader text that is put into
 * three's own shaders and the woods'. An anchor that moved with a new three.js
 * would stop the page at the first frame, and a crown marked wrongly would
 * turn the pines yellow; no picture is taken in a unit test, so the text and
 * the uniforms are what can be held.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../mesh/enu.js";
import { buildForestTile, forestTilesAround } from "../mesh/forest-tiles.js";
import { createForestRenderer } from "./forest-renderer.js";
import { seasonAt } from "../season/season-rules.js";
import { SEASON_LEAF_ATTRIBUTE, SEASON_PERIOD_M } from "./season-glsl.js";
import {
  createSeasonLook,
  seasonNoiseOffset,
  type SeasonPatcher,
} from "./season-look.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;
type Patch = { patch: (shader: Shader) => void; key: string };

/** Stands in for the app's chaining: it keeps what was asked. */
function recorder() {
  const patches = new Map<THREE.Material, Patch[]>();
  const patchWith: SeasonPatcher = (material, patch, key) => {
    patches.set(material, [...(patches.get(material) ?? []), { patch, key }]);
  };
  return { patches, patchWith };
}

const shaderOf = (kind: "standard" | "lambert"): Shader =>
  ({ ...THREE.ShaderLib[kind], uniforms: {} }) as unknown as Shader;

function mesh(
  material: THREE.Material,
  userData: Record<string, unknown> = {},
): THREE.Mesh {
  const made = new THREE.Mesh(new THREE.BoxGeometry(), material);
  made.userData = userData;
  return made;
}

const DAY = {
  state: seasonAt({
    instantMs: Date.parse("2026-10-25T12:00:00Z"),
    lat: 50,
    lng: 10,
    heightM: 400,
  }),
  townSnow: 0.5,
  frost: 0.25,
  melted: 0.75,
};

describe("createSeasonLook", () => {
  it("finds its places in three's lit shaders, for every kind of surface", () => {
    for (const [kind, Material] of [
      ["standard", THREE.MeshStandardMaterial],
      ["lambert", THREE.MeshLambertMaterial],
    ] as const) {
      const { patches, patchWith } = recorder();
      const look = createSeasonLook(patchWith);
      const ground = new Material();
      look.applyToGround(ground);
      const root = new THREE.Group();
      root.add(
        mesh(new Material(), { cityLayer: "buildings" }),
        mesh(new Material(), { cityLayer: "roads" }),
        mesh(new Material(), { treePart: "crown", treeVariant: "broadleaved" }),
        mesh(new Material()),
      );
      look.applyTo(root);
      const surfaces: string[] = [];
      for (const [patch] of [...patches.values()] as [Patch][]) {
        const shader = shaderOf(kind);
        expect(() => patch.patch(shader)).not.toThrow();
        surfaces.push(
          /#define SEASON_SURFACE (\d)/.exec(shader.fragmentShader)?.[1] ?? "",
        );
        expect(Object.keys(shader.uniforms)).toContain("seasonSnow");
      }
      expect(surfaces.sort()).toEqual(["0", "1", "2", "3", "4"]);
    }
  });

  it("finds its places in the far woods' own shader", () => {
    // Why: that shader is no three.js one; its text is this package's, and a
    // change there has to keep the two lines the look hangs on.
    const { patches, patchWith } = recorder();
    const look = createSeasonLook(patchWith);
    const wood = { lat: 50, lng: 10 };
    const parent = new THREE.Scene();
    const forest = createForestRenderer({ parent, frame: enuFrameAt(wood) });
    const [key = ""] = forestTilesAround(wood, 1);
    const corner = (north: number, east: number) => ({
      lat: wood.lat + north * 0.02,
      lng: wood.lng + east * 0.02,
    });
    const built = buildForestTile(key, {
      features: [
        {
          type: "way",
          id: 1,
          tags: { landuse: "forest" },
          geometry: [
            corner(-1, -1),
            corner(-1, 1),
            corner(1, 1),
            corner(1, -1),
            corner(-1, -1),
          ],
        },
      ],
      heightAt: () => 200,
      loadedCells: { has: () => true },
    });
    if (built.status !== "ok") throw new Error(built.status);
    forest.addTile(built.tile);
    forest.stats();
    look.applyTo(parent);
    const far = [...patches].filter(
      ([material]) => material instanceof THREE.ShaderMaterial,
    );
    expect(far.length).toBeGreaterThan(0);
    for (const [material, [patch]] of far) {
      const { vertexShader, fragmentShader } = material as THREE.ShaderMaterial;
      const shader = {
        vertexShader,
        fragmentShader,
        uniforms: {},
      } as unknown as Shader;
      expect(() => patch?.patch(shader)).not.toThrow();
      expect(shader.vertexShader).toMatch(
        /vForestTone = forestToneOf\(t\);\s+vSeasonTree/,
      );
    }
    forest.dispose();
  });

  it("patches a material once, however often a frame asks", () => {
    // Why: it runs before every frame; a second patch would compile again and
    // declare every uniform twice.
    const { patches, patchWith } = recorder();
    const look = createSeasonLook(patchWith);
    const shared = new THREE.MeshStandardMaterial();
    const root = new THREE.Group();
    root.add(mesh(shared), mesh(shared));
    look.applyToGround(shared);
    look.applyTo(root);
    look.applyTo(root);
    expect(patches.get(shared)).toHaveLength(1);
  });

  it("leaves glass, trunks and unlit surfaces alone", () => {
    const { patches, patchWith } = recorder();
    const look = createSeasonLook(patchWith);
    const root = new THREE.Group();
    root.add(
      mesh(new THREE.MeshStandardMaterial({ transparent: true })),
      mesh(new THREE.MeshStandardMaterial(), { treePart: "trunk" }),
      mesh(new THREE.MeshBasicMaterial()),
    );
    look.applyTo(root);
    expect(patches.size).toBe(0);
  });

  it("marks leaf trees and leaves conifers green", () => {
    const { patchWith } = recorder();
    const look = createSeasonLook(patchWith);
    const material = new THREE.MeshStandardMaterial();
    const leafOf = (treeVariant: string): number | undefined => {
      const crown = mesh(material, { treePart: "crown", treeVariant });
      look.applyTo(crown);
      return crown.geometry.getAttribute(SEASON_LEAF_ATTRIBUTE)?.getX(0);
    };
    expect(leafOf("broadleaved")).toBe(1);
    expect(leafOf("unknown")).toBe(1);
    expect(leafOf("needleleaved")).toBe(0);
    expect(leafOf("palm")).toBe(0);
  });

  it("shows nothing before a day is set and while it is off", () => {
    // Why: AR borrows these materials, and there the real street is in view.
    const { patches, patchWith } = recorder();
    const look = createSeasonLook(patchWith);
    const material = new THREE.MeshStandardMaterial();
    look.applyToGround(material);
    const shader = shaderOf("standard");
    patches.get(material)?.[0]?.patch(shader);
    const snow = (): THREE.Vector4 =>
      shader.uniforms["seasonSnow"]?.value as THREE.Vector4;
    const leaves = (): THREE.Vector4 =>
      shader.uniforms["seasonLeaves"]?.value as THREE.Vector4;
    expect(snow().toArray()).toEqual([0, 0, 0, 0]);
    look.setDay(DAY);
    expect(snow().toArray()).toEqual([1, 0.5, 0.25, 0.75]);
    expect(leaves().x).toBe(1);
    look.setEnabled(false);
    expect(snow().toArray()).toEqual([0, 0, 0, 0]);
    expect(leaves().x).toBe(0);
    look.setEnabled(true);
    expect(snow().x).toBe(1);
    look.setDay(undefined);
    expect(snow().x).toBe(0);
  });
});

describe("seasonNoiseOffset", () => {
  it("stays inside one period, west and south too", () => {
    for (const [lat, lng] of [
      [-54.8, -68.3],
      [47.1, 8.2],
      [0, 180],
      [-90, -180],
    ] as const) {
      for (const metres of seasonNoiseOffset(lat, lng)) {
        expect(metres).toBeGreaterThanOrEqual(0);
        expect(metres).toBeLessThan(SEASON_PERIOD_M);
      }
    }
  });

  it("moves with the place by its metres", () => {
    // Why: a page opened a street farther must find the same snow patch on the
    // same roof.
    const [, a] = seasonNoiseOffset(47.1, 8.2);
    const [, b] = seasonNoiseOffset(47.101, 8.2);
    const moved = (b - a + SEASON_PERIOD_M) % SEASON_PERIOD_M;
    expect(moved).toBeCloseTo(111.32, 1);
  });
});
