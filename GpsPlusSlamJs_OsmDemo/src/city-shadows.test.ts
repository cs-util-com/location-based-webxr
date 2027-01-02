/**
 * Tests for OsmDemo's city shadow wiring, with real three.js objects and no
 * renderer.
 *
 * Why this file matters: the rules themselves are the framework's and are
 * tested there; what can break here is the DATA (a layer that casts or
 * receives where it must not, or the AR prototype's flags changing) and the
 * EVENTS (a build that does not reach the controller as a caster change, a
 * suspend that keeps 64 MiB of maps, a
 * late AR dispose that wipes the city's casters).
 */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { applyShadowCasting } from "gps-plus-slam-app-framework/visualization/shadow-casting";
import {
  castingMode,
  type ShadowCastingMode,
  type ShadowTier,
} from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";

import {
  createShadowPlane,
  createShadowPole,
  markArShadowCaster,
} from "./ar-sun-shadow.js";
import type { HeightfieldData } from "osm-h3";
import { instancesAsShadows, setShadowSource } from "osm-h3/three";

import {
  CITY_LAYER_KEY,
  CITY_SHADOW_LAYERS,
  cityBoxOf,
  createCityShadows,
  FORESTS_SHADOW_LAYER,
  groundReliefOf,
  followCityShadows,
  parseCityShadows,
} from "./city-shadows.js";
import { cityShadowsChanged, createDemoStore, sunMoved } from "./osm-store.js";

const DEG = Math.PI / 180;
const sunAt = (azDeg: number, elDeg: number): [number, number, number] => [
  Math.cos(elDeg * DEG) * Math.cos(azDeg * DEG),
  Math.sin(elDeg * DEG),
  Math.cos(elDeg * DEG) * Math.sin(azDeg * DEG),
];

function tagged(layer: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 30, 10));
  mesh.position.y = 15;
  mesh.userData[CITY_LAYER_KEY] = layer;
  return mesh;
}

/** A small city: one of each layer, a tagged pin, the AR props. */
function city(smallShadows?: boolean) {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  scene.add(sun, sun.target);
  const content = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10));
  scene.add(content, ground);
  const meshes = {
    buildings: tagged("buildings"),
    nearModels: tagged("nearModels"),
    roads: tagged("roads"),
    trees: tagged("trees"),
    forests: tagged(FORESTS_SHADOW_LAYER),
    furniture: tagged("furniture"),
    plates: tagged("plates"),
    areas: tagged("areas"),
    cells: new THREE.Mesh(),
  };
  // A ground pin inside the poi layer's group: the AR tag wins.
  const poi = new THREE.Group();
  poi.userData[CITY_LAYER_KEY] = "poi";
  const pin = new THREE.Mesh();
  markArShadowCaster(pin);
  poi.add(pin);
  const plane = createShadowPlane(25, 0.4);
  const pole = createShadowPole();
  content.add(...Object.values(meshes), poi, plane, pole);
  const renderer = {
    shadowMap: { enabled: false, type: THREE.BasicShadowMap },
  } as unknown as THREE.WebGLRenderer;
  const shadows = createCityShadows({
    renderer,
    sun,
    scene,
    content,
    ground,
    groundHalfExtentM: 2400,
    ...(smallShadows === undefined ? {} : { smallShadows }),
  });
  shadows.sunChanged(sunAt(200, 30));
  const view = {
    target: [0, 0, 0] as [number, number, number],
    cameraDistanceM: 200,
  };
  return {
    scene,
    sun,
    content,
    ground,
    meshes,
    pin,
    plane,
    pole,
    renderer,
    shadows,
    view,
  };
}

type City = ReturnType<typeof city>;

function flags(c: City): Record<string, [boolean, boolean]> {
  const out: Record<string, [boolean, boolean]> = {};
  for (const [name, mesh] of Object.entries(c.meshes)) {
    out[name] = [mesh.castShadow, mesh.receiveShadow];
  }
  out["pin"] = [c.pin.castShadow, c.pin.receiveShadow];
  out["pole"] = [c.pole.castShadow, c.pole.receiveShadow];
  out["plane"] = [c.plane.castShadow, c.plane.receiveShadow];
  out["ground"] = [c.ground.castShadow, c.ground.receiveShadow];
  return out;
}

/** Which maps were asked to render since the last call (three clears it). */
function consume(c: City): [boolean, boolean] {
  const far = c.scene.children.find(
    (o): o is THREE.DirectionalLight =>
      o instanceof THREE.DirectionalLight && o !== c.sun,
  );
  const out: [boolean, boolean] = [
    c.sun.shadow.needsUpdate,
    far?.shadow.needsUpdate ?? false,
  ];
  c.sun.shadow.needsUpdate = false;
  if (far) far.shadow.needsUpdate = false;
  return out;
}

describe("CITY_SHADOW_LAYERS", () => {
  // The city mode's casters and receivers: buildings cast; the ground,
  // roads, trees, forests, furniture and ground pins receive, or a bench in a
  // tree's shadow would glow; cells, plates and areas neither (the heat ramp
  // must stay the loudest thing).
  it("flags the city's casters and receivers in the city mode", () => {
    const c = city();
    c.shadows.setTier("high");
    expect(c.shadows.mode).toBe("city");
    expect(flags(c)).toEqual({
      buildings: [true, true],
      nearModels: [true, true],
      roads: [false, true],
      trees: [false, true],
      forests: [false, true],
      furniture: [false, true],
      plates: [false, false],
      areas: [false, false],
      cells: [false, false],
      pin: [false, true],
      pole: [false, true],
      plane: [false, true],
      ground: [false, true],
    });
  });

  // The AR prototype's flags before the city shadows existed: only tagged
  // objects cast, only in AR, and only the plane receives.
  it("reproduces the AR prototype's flags in the ar and off modes", () => {
    const c = city();
    c.shadows.setArCasting(true);
    expect(c.shadows.mode).toBe("ar");
    const ar = flags(c);
    expect(ar["pin"]).toEqual([true, false]);
    expect(ar["pole"]).toEqual([true, false]);
    expect(ar["plane"]).toEqual([false, true]);
    for (const name of [
      "buildings",
      "roads",
      "trees",
      "forests",
      "cells",
      "ground",
    ]) {
      expect(ar[name]).toEqual([false, false]);
    }
    expect(c.shadows.casterCount).toBe(2);
    c.shadows.setArCasting(false);
    expect(c.shadows.mode).toBe("off");
    const off = flags(c);
    for (const [name, value] of Object.entries(off)) {
      expect(value).toEqual(name === "plane" ? [false, true] : [false, false]);
    }
  });
});

describe("createCityShadows: events", () => {
  // A full build is a caster change: both maps; a re-anchor moves the
  // ground and with it the city box: the far map only.
  it("renders both maps for a build and the far map for a re-anchor", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    consume(c);
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, false]);
    c.shadows.castersChanged();
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([true, true]);
    c.ground.position.x = 600;
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, true]);
  });

  // The maps are freed while AR owns the GPU and rendered once on return.
  it("releases on suspend and renders both maps once after resume", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    consume(c);
    c.shadows.suspend();
    expect(c.sun.shadow.intensity).toBe(0);
    expect(c.sun.shadow.map).toBeNull();
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, false]);
    c.shadows.resume();
    expect(c.shadows.mode).toBe("city");
    expect(c.sun.shadow.intensity).toBe(1);
    expect(consume(c)).toEqual([true, true]);
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, false]);
  });

  // The caster-wipe order: AR starts, the view suspends, AR casting ends
  // only after the view resumed. The city must keep casting.
  it("keeps the city casting after resume, then an AR dispose", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.setArCasting(true);
    c.shadows.suspend();
    expect(c.shadows.mode).toBe("ar");
    expect(c.meshes.buildings.castShadow).toBe(false);
    expect(c.pin.castShadow).toBe(true);
    c.shadows.resume();
    c.shadows.setArCasting(false);
    expect(c.shadows.mode).toBe("city");
    expect(c.meshes.buildings.castShadow).toBe(true);
    expect(c.pin.castShadow).toBe(false);
  });

  // Every order of the held inputs gives the flags of the derived mode.
  it("writes the derived mode's flags after any order of events", () => {
    type Step = (c: City) => void;
    const steps: Record<string, Step> = {
      arOn: (c) => c.shadows.setArCasting(true),
      arOff: (c) => c.shadows.setArCasting(false),
      suspend: (c) => c.shadows.suspend(),
      resume: (c) => c.shadows.resume(),
      rebuild: (c) => c.shadows.castersChanged(),
      cityOn: (c) => c.shadows.setTier("phone"),
      cityOff: (c) => c.shadows.setTier("off"),
    };
    const names = Object.keys(steps);
    let seed = 7;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let run = 0; run < 40; run += 1) {
      const c = city();
      const held = {
        arCasting: false,
        suspended: false,
        cityTier: "off" as ShadowTier,
      };
      for (let i = 0; i < 8; i += 1) {
        const name = names[next() % names.length]!;
        steps[name]!(c);
        if (name === "arOn") held.arCasting = true;
        if (name === "arOff") held.arCasting = false;
        if (name === "suspend") held.suspended = true;
        if (name === "resume") held.suspended = false;
        if (name === "cityOn") held.cityTier = "phone";
        if (name === "cityOff") held.cityTier = "off";
        const mode: ShadowCastingMode = castingMode(held);
        expect(c.shadows.mode).toBe(mode);
        const expected = c.content.clone(true);
        applyShadowCasting(expected, mode, CITY_SHADOW_LAYERS);
        const want: boolean[] = [];
        const got: boolean[] = [];
        expected.traverse((o) => {
          if ((o as THREE.Mesh).isMesh)
            want.push(o.castShadow, o.receiveShadow);
        });
        c.content.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) got.push(o.castShadow, o.receiveShadow);
        });
        expect(got).toEqual(want);
      }
    }
  });
});

/** A height field of these absolute posts (2 x 2) around datum 50 m. */
function field(heights: number[], hasData = true): HeightfieldData {
  return {
    heights: Float32Array.from(heights),
    side: 2,
    extentM: 2400,
    centreEnu: { x: 0, y: 0 },
    datum: 50,
    hasData,
    missing: 0,
    total: heights.length,
    reliefM: 0,
    nearReliefM: 0,
  };
}

/** One tree beside the camera's target, as a small caster of the content. */
function plantTree(c: City): void {
  const tree = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2, 8),
    new THREE.MeshBasicMaterial(),
    1,
  );
  tree.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 4, 5));
  setShadowSource(tree, instancesAsShadows(tree, Infinity));
  c.content.add(tree);
}
const smallOf = (c: City) => c.scene.getObjectByName("small-shadows")!;

describe("createCityShadows: small casters", () => {
  // They are in the scene for a drawing of the near map only: a view at rest
  // must not pay for them, and must not draw the map again for nothing.
  it("packs them for each near map and takes them out again", () => {
    const c = city();
    plantTree(c);
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    expect(c.shadows.smallShadows.casters).toBe(1);
    expect(smallOf(c).visible).toBe(true);
    expect(consume(c)[0]).toBe(true);
    c.shadows.frame(c.view);
    expect(smallOf(c).visible).toBe(false);
    expect(consume(c)).toEqual([false, false]);
  });

  // A frame can end before the city is drawn: the map still waits then.
  it("leaves them in the scene until the map was drawn", () => {
    const c = city();
    plantTree(c);
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    c.shadows.frame(c.view);
    expect(smallOf(c).visible).toBe(true);
  });

  // A forest tile arrives every few frames while a city loads: the far map,
  // which holds none of them, must not be drawn for each.
  it("draws the near map alone when small casters changed", () => {
    const c = city();
    c.shadows.setTier("phone");
    c.shadows.frame(c.view);
    consume(c);
    plantTree(c);
    c.shadows.smallCastersChanged();
    c.shadows.frame(c.view);
    expect(c.shadows.smallShadows.casters).toBe(1);
    expect(consume(c)).toEqual([true, false]);
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, false]);
  });

  // In AR the sun's map shows the tagged props on the camera picture: a
  // tree's shadow with no tree would fall on the real street.
  it("has none in AR, even when the map still waited", () => {
    const c = city();
    plantTree(c);
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    expect(smallOf(c).visible).toBe(true);
    c.shadows.setArCasting(true);
    c.shadows.suspend();
    c.shadows.frame(c.view);
    expect(smallOf(c).visible).toBe(false);
  });

  // One map over the whole city has texels wider than a bench; and a link can
  // switch them off.
  it("has none with one map, without shadows, or switched off", () => {
    for (const [tier, on] of [
      ["low", true],
      ["off", true],
      ["high", false],
    ] as const) {
      const c = city(on);
      plantTree(c);
      c.shadows.setTier(tier);
      c.shadows.smallCastersChanged();
      c.shadows.frame(c.view);
      expect(c.shadows.smallShadows.casters).toBe(0);
      expect(smallOf(c).visible).toBe(false);
    }
  });

  // At night the sun draws no map; a tile that arrives must not force one.
  it("draws no map for them while the sun is down", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.sunChanged(sunAt(200, -20));
    c.shadows.frame(c.view);
    // A light without any map is given an empty one first.
    for (const light of c.scene.children) {
      if (light instanceof THREE.DirectionalLight) {
        light.shadow.map = new THREE.WebGLRenderTarget(1, 1);
      }
    }
    consume(c);
    plantTree(c);
    c.shadows.smallCastersChanged();
    c.shadows.frame(c.view);
    expect(c.sun.shadow.intensity).toBe(0);
    expect(consume(c)).toEqual([false, false]);
  });
});

describe("the city box and the terrain's relief", () => {
  // Why: the fit's contract puts the box's floor at the LOWEST receiver
  // ground anywhere in the square and its top at the HIGHEST caster top,
  // terrain included. The ground plane sits at y 0 but its relief lives in
  // the height field (both signs about the datum): a valley below the
  // floor fell past the far map's far plane, a hill above the tallest
  // building in front of its near plane.
  it("reads the field's lowest and highest ground, datum-relative", () => {
    expect(groundReliefOf(field([38, 50, 90, 61]))).toEqual({
      lowM: -12,
      highM: 40,
    });
  });

  // Why: a post the DEM had no answer for is drawn at the datum (the
  // texture's rule), so it counts as 0 m, never as NaN; no data is flat.
  it("counts a missing post at the datum, and no data as flat", () => {
    expect(groundReliefOf(field([53, Number.NaN, 58, 60]))).toEqual({
      lowM: 0,
      highM: 10,
    });
    expect(groundReliefOf(field([], false))).toEqual({ lowM: 0, highM: 0 });
    expect(groundReliefOf(undefined)).toEqual({ lowM: 0, highM: 0 });
  });

  // Why: the field crosses a worker boundary, so its datum is external
  // data too. A datum that is not finite turned every post into NaN, the
  // relief into an infinite one, and the city box's fit threw inside the
  // render loop; it reads as flat instead.
  it("reads a field whose datum is not finite as flat", () => {
    for (const datum of [Number.NaN, Infinity, -Infinity]) {
      expect(
        groundReliefOf({ ...field([38, 50, 90, 61]), datum }),
        `datum ${datum}`,
      ).toEqual({ lowM: 0, highM: 0 });
    }
  });

  it("holds the lowest ground and the highest top, buildings or hills", () => {
    const casters = new THREE.Box3(
      new THREE.Vector3(-5, 0, -5),
      new THREE.Vector3(5, 30, 5),
    );
    const at = new THREE.Vector3(600, 0, -100);
    expect(cityBoxOf(casters, at, { lowM: -12, highM: 40 }, 2400)).toEqual({
      centre: [600, -12, -100],
      halfExtentM: 2400,
      maxHeightM: 52,
    });
    expect(cityBoxOf(casters, at, { lowM: -12, highM: 10 }, 2400)).toEqual({
      centre: [600, -12, -100],
      halfExtentM: 2400,
      maxHeightM: 42,
    });
    // No casters yet: the terrain alone.
    expect(
      cityBoxOf(new THREE.Box3(), at, { lowM: -3, highM: 7 }, 2400),
    ).toEqual({ centre: [600, -3, -100], halfExtentM: 2400, maxHeightM: 10 });
  });

  // Why: a new field changes the box, so the far map must fit and render
  // again; the city box is otherwise cached until the casters change.
  it("renders the far map again for a new terrain", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    consume(c);
    c.shadows.groundChanged({ lowM: -40, highM: 120 }, 2400);
    c.shadows.frame(c.view);
    expect(consume(c)[1]).toBe(true);
  });

  // Why: the far map spans the ground. Kept at the near square, a hill
  // beyond it would throw its shadow from outside the map: none at all.
  it("fits the far map to the ground's reach", () => {
    const c = city();
    const relief = { lowM: -40, highM: 120 };
    c.shadows.setTier("high");
    c.shadows.groundChanged(relief, 2400);
    c.shadows.frame(c.view);
    consume(c);
    c.shadows.groundChanged(relief, 5568);
    c.shadows.frame(c.view);
    expect(consume(c)[1]).toBe(true);
    const farHalfWidths = c.scene.children.flatMap((child) =>
      child instanceof THREE.DirectionalLight
        ? [child.shadow.camera.right]
        : [],
    );
    expect(farHalfWidths).toContain(5568);
    expect(() => c.shadows.groundChanged(relief, 0)).toThrow(RangeError);
  });

  // Why: an upgrade can hand over a field with the same relief; that must neither measure the city again (a
  // walk of every mesh) nor render a map.
  it("measures and renders nothing for the same relief handed over again", () => {
    const c = city();
    c.shadows.groundChanged({ lowM: -40, highM: 120 }, 2400);
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    consume(c);
    const walks = vi.spyOn(c.content, "traverse");
    c.shadows.groundChanged({ lowM: -40, highM: 120 }, 2400);
    c.shadows.frame(c.view);
    expect(walks).not.toHaveBeenCalled();
    expect(consume(c)).toEqual([false, false]);
  });
});

describe("createCityShadows: the sun and the shadow check", () => {
  // Why: the check's flag is the sun's business only while the city has
  // no controller; toggled with a tier on it must rebuild neither map
  // (a rebuild drops both and renders them again), whatever the order the
  // page calls it in.
  it("rebuilds nothing when the shadow check toggles with a tier on", () => {
    const c = city();
    c.shadows.setTier("high");
    c.shadows.frame(c.view);
    consume(c);
    const map = c.sun.shadow.map;
    c.shadows.setShadowCheck(true);
    c.shadows.setShadowCheck(false);
    c.shadows.frame(c.view);
    expect(consume(c)).toEqual([false, false]);
    expect(c.sun.shadow.map).toBe(map);
  });

  it("leaves the sun as it was with the tier off", () => {
    const c = city();
    c.shadows.frame(c.view);
    expect(c.sun.castShadow).toBe(false);
    expect(c.renderer.shadowMap.enabled).toBe(false);
    expect(
      c.scene.children.filter((o) => o instanceof THREE.DirectionalLight),
    ).toHaveLength(1);
  });

  // `?shadowCheck=1` with `?cityShadows=1`: the controller owns the map's
  // configuration; switching the city off leaves the check's caster on.
  it("keeps the controller's configuration under the shadow check, and the check after", () => {
    const c = city();
    c.shadows.setShadowCheck(true);
    c.shadows.setArCasting(true);
    expect(c.sun.castShadow).toBe(true);
    c.shadows.setTier("high");
    c.shadows.setShadowCheck(true);
    expect(c.sun.shadow.autoUpdate).toBe(false);
    expect(c.sun.shadow.mapSize.x).toBe(2048);
    expect(c.renderer.shadowMap.type).toBe(THREE.PCFShadowMap);
    c.shadows.setTier("off");
    expect(c.sun.castShadow).toBe(true);
    expect(c.shadows.mode).toBe("ar");
  });

  it("refuses a sun outside the scene and a bad ground extent", () => {
    const base = city();
    const config = {
      renderer: base.renderer,
      sun: new THREE.DirectionalLight(),
      scene: base.scene,
      content: base.content,
      ground: base.ground,
      groundHalfExtentM: 2400,
    };
    expect(() => createCityShadows(config)).toThrow(RangeError);
    expect(() =>
      createCityShadows({ ...config, sun: base.sun, groundHalfExtentM: 0 }),
    ).toThrow(RangeError);
  });
});

describe("followCityShadows", () => {
  // Why this test matters: a timelapse dispatches a sun step every frame,
  // and while the switch compiles the store still holds the old choice. A
  // follower that re-applied the store's tier on every dispatch would undo
  // the switch mid-compile and re-create the controller; it must reach the
  // view only when the tier in effect changes.
  it("tells the view only when the tier in effect changes", () => {
    const { store } = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      cityShadows: "off",
    });
    const shown: ShadowTier[] = [];
    const stop = followCityShadows(store, "desktop", {
      setCityShadows: (tier) => shown.push(tier),
    });
    expect(shown).toEqual(["off"]);
    for (let i = 1; i <= 5; i++) {
      store.dispatch(sunMoved(Date.UTC(2026, 5, 21, 6, i)));
    }
    expect(shown).toEqual(["off"]);
    store.dispatch(cityShadowsChanged("auto"));
    store.dispatch(sunMoved(Date.UTC(2026, 5, 21, 7)));
    expect(shown).toEqual(["off", "high"]);
    // `high` is `auto`'s tier on a desktop: the same tier, no call.
    store.dispatch(cityShadowsChanged("high"));
    expect(shown).toEqual(["off", "high"]);
    stop();
    store.dispatch(cityShadowsChanged("off"));
    expect(shown).toEqual(["off", "high"]);
  });
});

describe("parseCityShadows", () => {
  // WHY THIS TEST MATTERS. A page opened without the key shows the houses'
  // shadows, and `auto` is what gives a phone its smaller maps: a fixed tier
  // here would send a computer's maps to every phone.
  it("without the key leaves the tier to the device", () => {
    expect(parseCityShadows("")).toBe("auto");
  });

  // `1` and `on` mean auto; a tier forces it; a typo opens the default and
  // says so once.
  it("reads the link's choice", () => {
    const warnings: string[] = [];
    const read = (search: string) =>
      parseCityShadows(search, (m) => warnings.push(m));
    for (const on of ["1", "on", "TRUE"]) {
      expect(read(`?cityShadows=${on}`)).toBe("auto");
    }
    for (const tier of ["off", "auto", "low", "phone", "high"] as const) {
      expect(read(`?cityShadows=${tier}`)).toBe(tier);
    }
    expect(warnings).toEqual([]);
    expect(read("?cityShadows=ultra")).toBe("auto");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("ultra");
  });
});
