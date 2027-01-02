import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import {
  buildForestTile,
  enuFrameAt,
  forestTileCentre,
  forestTileKey,
  type ForestTile,
  type LatLng,
  type OsmFeature,
} from "osm-h3";
import { createForestRenderer, FOREST_RUNGS } from "osm-h3/three";
import { AtmosphereHaze } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";

import type { ForestLayerState, ForestLayerStats } from "osm-h3/three";
import { ViewForests } from "./view-forests.js";
import { CITY_LAYER_KEY, FORESTS_SHADOW_LAYER } from "./city-shadows.js";

const ORIGIN = { lat: 47.9, lng: 8.1 };
const KEY = forestTileKey(ORIGIN.lat, ORIGIN.lng);

const frame = enuFrameAt(forestTileCentre(KEY));
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });

/** One zoom-16 tile under a wide square wood, on flat ground. */
function woodTile(): ForestTile {
  const wood: OsmFeature = {
    type: "way",
    id: 1,
    tags: { landuse: "forest" },
    geometry: [
      at(-3000, -3000),
      at(3000, -3000),
      at(3000, 3000),
      at(-3000, 3000),
      at(-3000, -3000),
    ],
  };
  const built = buildForestTile(KEY, {
    features: [wood],
    heightAt: () => 0,
    loadedCells: { has: () => true },
  });
  if (built.status !== "ok") throw new Error(built.status);
  return built.tile;
}

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 1, 10_000);
  cam.position.set(0, 150, 250);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

const STATS: ForestLayerStats = {
  requests: 1,
  pending: 0,
  generationMs: [12],
  firstNearMs: 900,
  cacheBytes: 2048,
};

function fakeLayer(): {
  paused: boolean[];
  layer: {
    readonly state: ForestLayerState;
    setPaused(on: boolean): void;
    stats(): ForestLayerStats;
  };
} {
  const paused: boolean[] = [];
  return {
    paused,
    layer: {
      state: "ready",
      setPaused: (on) => paused.push(on),
      stats: () => STATS,
    },
  };
}

function forests(
  parent = new THREE.Group(),
  requestFrame = () => undefined,
  treesArrived = () => undefined,
  treesChanged = () => undefined,
): ViewForests {
  return new ViewForests({
    parent,
    frame,
    nearM: 400,
    farM: 2500,
    setting: { ...FOREST_RUNGS[0]!, nearM: 400 },
    densityPerHa: 60,
    crowns: "detail",
    detailM: 60,
    requestFrame,
    treesArrived,
    treesChanged,
  });
}

describe("ViewForests", () => {
  // WHY: the view compiles once for the first trees. A tile without any has
  // no program to compile, and would use that one compile up.
  it("says when a tile with trees arrived, not one without", () => {
    const arrived = vi.fn();
    const view = forests(undefined, undefined, arrived);
    const tile = woodTile();
    view.drawer.addTile({
      ...tile,
      broadleafCount: 0,
      needleCount: 0,
      words: new Uint32Array(0),
    });
    expect(arrived).not.toHaveBeenCalled();
    view.drawer.addTile(tile);
    expect(arrived).toHaveBeenCalledTimes(1);
  });

  // WHY THIS TEST MATTERS. The shadow map is drawn again only when told: a
  // wood that left, was hidden or was thinned would leave its shadows behind.
  it("says when the trees are others than those in the shadow map", () => {
    const changed = vi.fn();
    const view = forests(undefined, undefined, undefined, changed);
    const calls = (act: () => void): number => {
      changed.mockClear();
      act();
      return changed.mock.calls.length;
    };
    const tile = woodTile();
    expect(calls(() => view.drawer.addTile(tile))).toBe(1);
    expect(calls(() => view.drawer.setVisible(false))).toBe(1);
    expect(calls(() => view.setRung(FOREST_RUNGS[1]!))).toBe(1);
    expect(calls(() => view.drawer.setFrame(frame))).toBe(1);
    expect(calls(() => view.drawer.removeTile(tile.key))).toBe(1);
    expect(calls(() => view.setEye(new THREE.PerspectiveCamera()))).toBe(0);
  });

  // WHY THIS TEST MATTERS. The city shadows write every mesh's shadow flags
  // under the content root by its layer tag; an untagged forest would lose
  // the near crowns' receive flag at the first shadow change, and the
  // forests would stay bright under a building's shadow.
  it("tags the forests with their shadow layer", () => {
    const view = forests();
    expect(FORESTS_SHADOW_LAYER).toBe("forests");
    expect(view.renderer.object.userData[CITY_LAYER_KEY]).toBe("forests");
  });

  // WHY THIS TEST MATTERS. The e2e switch check reads the readout's tree
  // count: it must drop to 0 the moment the layer frees its tiles, not
  // half a second later when a cached count would next refresh, or the
  // check reads the old forest and passes on a switch that drew nothing.
  it("counts the trees drawn at once after a tile arrives or leaves", () => {
    const view = forests();
    const cam = camera();
    expect(view.treesDrawn(cam, 0)).toBe(0);
    view.drawer.addTile(woodTile());
    const drawn = view.treesDrawn(cam, 1);
    expect(drawn).toBeGreaterThan(0);
    view.drawer.removeTile(KEY);
    expect(view.treesDrawn(cam, 2)).toBe(0);
  });

  // WHY THIS TEST MATTERS. AR hides the forests and keeps their tiles; a
  // readout that still counted them would claim trees nobody sees.
  it("counts no trees while the forests are hidden", () => {
    const view = forests();
    view.drawer.addTile(woodTile());
    view.drawer.setVisible(false);
    expect(view.treesDrawn(camera(), 0)).toBe(0);
    view.drawer.setVisible(true);
    expect(view.treesDrawn(camera(), 1)).toBeGreaterThan(0);
  });

  // WHY THIS TEST MATTERS. AR is entered through the shell material hold,
  // re-applied after every rebuild; the layer must be paused on entry and
  // resumed on exit, and the hold's repeats must not toggle it.
  it("pauses the layer in AR and resumes it after", () => {
    const view = forests();
    const { paused, layer } = fakeLayer();
    view.bindLayer(layer, () => true);
    view.setAr(true);
    view.setAr(true);
    view.setAr(false);
    expect(paused).toEqual([true, false]);
  });

  // WHY THIS TEST MATTERS. The renderer picks near tiles by the eye in its
  // own frame; the content root is moved in AR, so a world-space eye would
  // pick the wrong tiles as soon as the root is not at the origin.
  it("hands the renderer the eye in the content's own space", () => {
    const parent = new THREE.Group();
    parent.position.set(1000, 0, 0);
    parent.updateMatrixWorld();
    const view = forests(parent);
    view.drawer.addTile(woodTile());
    const cam = camera();
    view.setEye(cam);
    const local = view.treesDrawn(cam, 0);
    // The eye 1 km east of the forest: no near crowns.
    expect(view.renderer.stats().nearTreesDrawn).toBe(0);
    expect(local).toBeGreaterThan(0);
    parent.position.set(0, 0, 0);
    parent.updateMatrixWorld();
    view.setEye(cam);
    expect(view.renderer.stats().nearTreesDrawn).toBeGreaterThan(0);
  });

  // WHY THIS TEST MATTERS. The renderer spreads a large sort over frames and
  // the view draws on demand: with no further frame after the camera stopped,
  // trees would keep the crowns of an eye that has moved on. And a frame asked
  // for after the sort is done would be a loop that never goes quiet.
  it("asks for a frame while trees wait to be sorted, and for none after", () => {
    const requestFrame = vi.fn();
    const view = forests(undefined, requestFrame);
    vi.spyOn(view.renderer, "setEye")
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValue(false);
    const cam = camera();
    view.setEye(cam);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    view.setEye(cam);
    expect(requestFrame).toHaveBeenCalledTimes(2);
    view.setEye(cam);
    expect(requestFrame).toHaveBeenCalledTimes(2);
  });

  // WHY THIS TEST MATTERS. The perf file's `forests` block must carry the
  // layer's numbers and the switch, so the forests-off stretch reads as
  // the baseline it is, and the crown set and detail radius it was drawn
  // with, so a detail-crowns file names what it measured. The far edge is
  // there too: it decides how many far trees the frames drew.
  it("builds the perf block from the renderer, the layer and the switch", () => {
    const view = forests();
    const { layer } = fakeLayer();
    let on = true;
    view.bindLayer(layer, () => on);
    view.drawer.addTile(woodTile());
    const json = view.perfSection(camera(), 0, FOREST_RUNGS[0]!, undefined)
      .json as Record<string, unknown>;
    expect(json).toMatchObject({
      on: true,
      state: "ready",
      requests: 1,
      firstNearMs: 900,
      densityPerHa: 60,
      nearM: 400,
      farM: 2500,
      crowns: "detail",
      detailM: 60,
    });
    on = false;
    expect(
      (
        view.perfSection(camera(), 0, FOREST_RUNGS[0]!, undefined).json as {
          on: boolean;
        }
      ).on,
    ).toBe(false);
  });

  // WHY THIS TEST MATTERS. The perf log reads the close ring in force from
  // the renderer's stats; moving the view through the rungs must surface
  // each rung's capped radius in both the line and the JSON.
  it("reports the renderer's capped close ring across rungs in the perf block", () => {
    const view = new ViewForests({
      parent: new THREE.Group(),
      frame,
      nearM: 1440,
      farM: 4800,
      setting: FOREST_RUNGS[0]!,
      densityPerHa: 60,
      crowns: "detail",
      detailM: 1200,
      requestFrame: () => undefined,
      treesArrived: () => undefined,
      treesChanged: () => undefined,
    });
    const cam = camera();
    for (const [rung, expected] of [
      [0, 1200],
      [1, 300],
      [2, 250],
    ] as const) {
      const setting = FOREST_RUNGS[rung]!;
      view.setRung(setting);
      const section = view.perfSection(cam, rung, setting, undefined);
      expect(section.lines[0]).toContain(`· crowns detail ${expected} m`);
      expect(section.json).toMatchObject({
        detailM: 1200,
        detailInForceM: expected,
      });
    }
  });
});

describe("the forests in the distance haze", () => {
  /** The materials under `root` of one forest ring, each once. */
  function ringMaterials(
    root: THREE.Object3D,
    kind: "near" | "stand-in",
  ): THREE.Material[] {
    const found = new Set<THREE.Material>();
    root.traverse((object) => {
      const forest = object.userData["forest"] as { kind?: string } | undefined;
      if (forest?.kind !== kind) return;
      found.add((object as THREE.Mesh).material as THREE.Material);
    });
    return [...found];
  }

  // WHY THIS TEST MATTERS. Every ring of the forest has to fade with the
  // ground it stands on. The near crowns are three's own Lambert and always
  // did; the stand-ins bring their own shader, and while the haze passed
  // them over, the far woods were dark speckles on pale ground and the two
  // rings met in a step of colour.
  it("hazes the near crowns and the stand-ins alike", () => {
    const view = forests();
    view.drawer.addTile(woodTile());
    view.setEye(camera());
    new AtmosphereHaze({ visibilityKm: 45 }).applyToObject(
      view.renderer.object,
    );
    for (const kind of ["near", "stand-in"] as const) {
      const materials = ringMaterials(view.renderer.object, kind);
      expect(materials.length, kind).toBeGreaterThan(0);
      for (const material of materials) {
        expect(material.customProgramCacheKey(), kind).toMatch(
          /\|atmosphere-haze$/,
        );
      }
    }
  });

  // WHY THIS TEST MATTERS. three shares one compiled program between
  // materials of one cache key. The stand-ins come with and without the far
  // shadow map, and the haze must extend each one's own key, or the variant
  // compiled second would draw with the first one's shadows. And AR switches
  // the haze to the plain fog through the uniform every material holds: a
  // stand-in with a copy of its own would keep the desktop sky's haze.
  it("patches the stand-ins' own shader under each variant's key, and AR's fog reaches it", () => {
    const keys = [true, false].map((standInShadows) => {
      const renderer = createForestRenderer({
        parent: new THREE.Group(),
        frame,
        standInShadows,
      });
      renderer.addTile(woodTile());
      renderer.setEye(camera().position);
      const [material] = ringMaterials(renderer.object, "stand-in");
      if (!(material instanceof THREE.ShaderMaterial)) throw new Error("none");
      const ownKey = material.customProgramCacheKey();
      const haze = new AtmosphereHaze({ visibilityKm: 45 });
      haze.applyToObject(renderer.object);
      const key = material.customProgramCacheKey();
      expect(key).toBe(`${ownKey}|atmosphere-haze`);
      // What three hands the hook for a ShaderMaterial: its own source and
      // its own uniforms object.
      const shader = {
        vertexShader: material.vertexShader,
        fragmentShader: material.fragmentShader,
        uniforms: material.uniforms,
      } as unknown as THREE.WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      expect(shader.vertexShader).toContain("vAtmViewPosition = mvPosition");
      expect(shader.fragmentShader).toContain("atmHazeKeep");
      // The plain fog is still there for AR, behind the same switch.
      expect(shader.fragmentShader).toMatch(
        /if \(atmHazeMode < 0\.5\) \{\s*#include <fog_fragment>/,
      );
      expect(material.uniforms["atmHazeMode"]).toBe(haze.uniforms.atmHazeMode);
      // The forest's own uniforms stay.
      expect(material.uniforms).toHaveProperty("forestRing");
      return key;
    });
    expect(new Set(keys).size).toBe(2);
  });
});
