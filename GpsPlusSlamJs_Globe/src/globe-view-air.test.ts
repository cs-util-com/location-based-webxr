/**
 * The air for an app's globe view, over recording fakes of its drawers.
 *
 * Why this file matters: the view core draws only the sun's disc, the stars
 * and navy space, so an app that mounts the view without the air sees a
 * black sky at noon. This mount is how an
 * app gets the lab's blue sky with one call; these tests pin what it tells
 * the drawers and when: the ground sky over the space sky, the hand-over
 * at the lab's edges in the view's local frame, the globe's sun at the
 * eased exposure, the space pass with no veil of its own below the
 * hand-over (no scene depth here), the haze over the tiles the app names,
 * and every drawer freed once.
 */
import { Ellipsoid } from "3d-tiles-renderer";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GLOBE_ATMOSPHERE } from "./globe-atmosphere-frame.js";
import type { GlobeAtmosphere } from "./globe-atmosphere.js";
import type { GlobeGroundSky } from "./globe-ground-sky.js";
import type { GlobeHaze } from "./globe-haze.js";
import { GLOBE_SKY_HAND_OVER } from "./globe-sky-hand-over.js";
import { GLOBE_SURFACE_TUNING } from "./globe-surface-material.js";
import { mountGlobeViewAir } from "./globe-view-air.js";
import type { GlobeSceneDepth } from "./globe-scene-depth.js";
import {
  GLOBE_VIEW_CLOUDS,
  type GlobeViewClouds,
} from "./globe-view-clouds.js";

/** The frames the air hands its drawers (the drawers' own types). */
type SpaceFrame = Parameters<GlobeAtmosphere["render"]>[1];
type HazeGround = Parameters<GlobeHaze["setGround"]>[0];
type SkyFrame = Parameters<GlobeGroundSky["update"]>[0];
type Drawers = ReturnType<
  NonNullable<NonNullable<Parameters<typeof mountGlobeViewAir>[1]>["drawers"]>
>;

const RADII = new THREE.Vector3(6378137, 6378137, 6356752.314245);

/** A view whose camera stands `altitudeM` over the equator at 0 deg. */
const fakeView = (altitudeM: number, framed = true) => {
  const camera = new THREE.PerspectiveCamera();
  const sun = {
    position: new THREE.Vector3(1, 0, 0),
    intensity: 5,
    color: new THREE.Color(1, 1, 1),
  };
  return {
    renderer: {} as THREE.WebGLRenderer,
    scene: new THREE.Scene(),
    camera,
    globe: {
      sun,
      sunExposure: { value: 5 },
      group: { matrixWorld: new THREE.Matrix4() },
      tiles: {
        group: { matrixWorld: new THREE.Matrix4().makeTranslation(1, 2, 3) },
        ellipsoid: new Ellipsoid(RADII.x, RADII.y, RADII.z),
      },
      surfaceUniforms: {
        uSunEcef: { value: new THREE.Vector3(1, 0, 0) },
        uNightGain: { value: 0 },
        uSunAir: { value: 0 },
      },
      cloudShell: {
        heights: [] as number[],
        setHeightM(heightM: number) {
          this.heights.push(heightM);
        },
      },
    },
    ecefCamera: () => ({
      position: new THREE.Vector3(RADII.x + altitudeM, 0, 0),
    }),
    frameTarget: () => (framed ? { lat: 0, lng: 0 } : null),
  };
};

/** Recording fakes of the three drawers; the ground sky returns `hand`. */
const fakeDrawers = (hand = { weight: 1, exposure: 3.5 }) => {
  const log: string[] = [];
  const updates: SkyFrame[] = [];
  const renders: SpaceFrame[] = [];
  const looks: unknown[] = [];
  const patched: unknown[] = [];
  const grounds: HazeGround[] = [];
  const groundRefs: HazeGround[] = [];
  let stage = "idle";
  const drawers = {
    spacePass: {
      setLook(look: unknown) {
        looks.push(look);
      },
      render(_camera: THREE.Camera, frame: SpaceFrame) {
        log.push("space");
        renders.push(frame);
      },
      redrawTables() {
        log.push("redraw space");
      },
      dispose() {
        log.push("dispose space");
      },
    },
    groundSky: {
      // Only what the air reads of the ground sky's atmosphere.
      atmosphere: {
        sharedUniforms: {},
        visibilityKm: 60,
        redrawTables() {
          log.push("redraw ground");
        },
      } as unknown as GlobeGroundSky["atmosphere"],
      update(frame: SkyFrame) {
        updates.push(frame);
        return hand;
      },
      sunOnGround: () => ({ scale: 1, colour: [1, 1, 1] }),
      state: () => ({ lastStage: stage }),
      render(camera: THREE.Camera) {
        log.push(`ground ${camera.type}`);
      },
      dispose() {
        log.push("dispose ground");
      },
    },
    haze: {
      patch(tiles: unknown) {
        log.push("haze patch");
        patched.push(tiles);
      },
      sync() {
        log.push("haze sync");
      },
      setWeight(weight: number, scale: number) {
        log.push(`haze ${weight} x ${scale}`);
      },
      setGround(ground: HazeGround) {
        groundRefs.push(ground);
        grounds.push({ ...ground, up: { ...ground.up } });
      },
      dispose() {
        log.push("dispose haze");
      },
    },
    // A fake: only what the air calls (a partial state, a bare atmosphere).
  } as unknown as Drawers;
  return {
    drawers,
    log,
    updates,
    renders,
    looks,
    patched,
    grounds,
    groundRefs,
    setStage(next: string) {
      stage = next;
    },
  };
};

describe("mountGlobeViewAir", () => {
  // Why: the blue sky is the ground sky's, drawn over the space sky with
  // the view's own camera; without this the sky at noon stays black.
  it("draws the ground sky with the view's camera after the sky pass", () => {
    const view = fakeView(2);
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step();
    air.afterSky();
    expect(fakes.log).toContain("ground PerspectiveCamera");
  });

  // Why: the hand-over is the lab's (the same edge, width and step), fed
  // from the view's camera height, and only in a local frame; the globe's
  // sun takes the eased exposure, from the view's own sun intensity above
  // the edge.
  it("steps the hand-over at the lab's edges and eases the globe's sun", () => {
    const view = fakeView(2);
    const fakes = fakeDrawers({ weight: 1, exposure: 3.5 });
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step();
    const frame = fakes.updates[0];
    expect(frame?.framed).toBe(true);
    expect(frame?.edgeKm).toBe(GLOBE_SKY_HAND_OVER.edgeKm);
    expect(frame?.widthKm).toBe(GLOBE_SKY_HAND_OVER.widthKm);
    expect(frame?.stepPct).toBe(GLOBE_SKY_HAND_OVER.altitudeStepPct);
    expect(frame?.spaceExposure).toBe(5);
    expect(frame?.altitudeKm as number).toBeLessThan(1);
    expect(view.globe.sun.intensity).toBe(3.5);
    expect(air.state().weight).toBe(1);
    // A second frame still starts from the view's intensity, not the eased.
    air.step();
    expect(fakes.updates[1]?.spaceExposure).toBe(5);
    expect(fakes.updates.length).toBe(2);
  });

  // Why: with the world in ECEF "up" means nothing to a flat sky; the
  // ground sky is told so and stays out.
  // Why: the sea reflects the production sky, and it is this module that
  // holds it; without this hand-over the sea stays off in every app.
  it("hands the ground sky's tables to the view's sea", () => {
    const fakes = fakeDrawers();
    const skies: unknown[] = [];
    const atmosphere = { sharedUniforms: { atmSkyViewLut: {} } };
    (fakes.drawers.groundSky as { atmosphere: unknown }).atmosphere =
      atmosphere;
    const air = mountGlobeViewAir(
      Object.assign(fakeView(2), {
        sea: { setSky: (sky: unknown) => skies.push(sky) },
      }),
      { coarsePointer: false, drawers: () => fakes.drawers },
    );
    air.step();
    expect(skies).toEqual([atmosphere.sharedUniforms]);
    // Another scene in the same frame hazes with the same live air.
    expect(air.hazeSource()).toBe(atmosphere);
  });

  // Why this test matters: an app's scene in the globe's frame hazes with
  // the weather's visibility. An air that never hears of it keeps its 60 km,
  // and the land behind a hazy city stands clear.
  it("gives its ground sky the frame's visibility before the sky's step", () => {
    const fakes = fakeDrawers();
    const calls: unknown[] = [];
    const { groundSky } = fakes.drawers;
    const update = groundSky.update.bind(groundSky);
    Object.assign(groundSky, {
      atmosphere: {
        sharedUniforms: {},
        visibilityKm: 60,
        configure: (change: unknown) => calls.push(change),
      },
      update(frame: Parameters<typeof update>[0]) {
        calls.push("update");
        return update(frame);
      },
    });
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step({ visibilityKm: 9 });
    // A page that names none keeps the air it has.
    air.step();
    expect(calls).toEqual([{ visibilityKm: 9 }, "update", "update"]);
  });

  // Why this test matters: an app thins the haze on the way up and gives its
  // own scene the same share. A share that sticks after a frame without one
  // would leave the land clear beside a hazed scene.
  it("hazes the ground by the frame's share, whole without one", () => {
    const fakes = fakeDrawers({ weight: 0.5, exposure: 3.5 });
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step({ hazeShare: 0.25 });
    expect(fakes.log).toContain("haze 0.5 x 0.25");
    fakes.log.length = 0;
    air.step();
    expect(fakes.log).toContain("haze 0.5 x 1");
  });

  // Why this test matters: above the hand-over the space pass draws the veil.
  // Whole again there, it would turn the land blue between 40 and 80 km.
  it("draws the space pass's veil over the ground by the same share", () => {
    const fakes = fakeDrawers({ weight: 0.5, exposure: 3.5 });
    const air = mountGlobeViewAir(fakeView(60), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step({ hazeShare: 0.2 });
    air.afterScene();
    expect(fakes.renders[0]).toMatchObject({ skyShare: 0.5, groundShare: 0.1 });
  });

  // Why this test matters: without any light left the sky is black, and an
  // app's town at night lights it. The glow is added to the sky's own colour
  // (strength 0), so a twilight keeps its own; an app that names none must
  // not touch a veil that is there.
  it("adds the frame's glow to its ground sky, and takes it off", () => {
    const fakes = fakeDrawers();
    const veils: unknown[][] = [];
    (fakes.drawers.groundSky as { atmosphere: unknown }).atmosphere = {
      sharedUniforms: {},
      setHorizonVeil: (...veil: unknown[]) => veils.push(veil),
    };
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step({});
    expect(veils).toEqual([]);
    air.step({ skyGlow: { colour: [0.01, 0.02, 0.03], riseDeg: 40 } });
    expect(veils).toEqual([[[0.01, 0.02, 0.03], 40, 0]]);
  });

  it("has no haze source where the device draws no ground sky", () => {
    const fakes = fakeDrawers();
    (fakes.drawers.groundSky as { atmosphere: unknown }).atmosphere = null;
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step({ visibilityKm: 9 });
    expect(air.hazeSource()).toBeNull();
  });

  // Why this test matters: a bad visibility must not pass on the devices
  // that draw no ground sky and throw on all others.
  it("refuses a bad visibility without a ground sky too", () => {
    const fakes = fakeDrawers();
    (fakes.drawers.groundSky as { atmosphere: unknown }).atmosphere = null;
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    for (const visibilityKm of [0, -9, Number.NaN, Infinity]) {
      expect(() => air.step({ visibilityKm })).toThrow(RangeError);
    }
  });

  it("tells the ground sky when the view has no local frame", () => {
    const fakes = fakeDrawers({ weight: 0, exposure: 5 });
    const air = mountGlobeViewAir(fakeView(2, false), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step();
    expect(fakes.updates[0]?.framed).toBe(false);
  });

  // Why: without the clouds there is no scene depth, so the veil over the
  // ground would end at the ellipsoid, under the relief: its ground share
  // fades with its sky share, and at full weight it draws nothing; above
  // the edge it draws the halo in full.
  it("fades the space pass's sky and ground under the ground sky without a depth", () => {
    const low = fakeDrawers({ weight: 1, exposure: 3.5 });
    const view = fakeView(2);
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => low.drawers,
    });
    air.step();
    air.afterScene();
    expect(low.renders[0]).toMatchObject({
      skyShare: 0,
      groundShare: 0,
      sceneDepth: null,
      sunEcef: view.globe.surfaceUniforms.uSunEcef.value,
      worldFromEcef: view.globe.tiles.group.matrixWorld,
    });
    const high = fakeDrawers({ weight: 0, exposure: 5 });
    const far = mountGlobeViewAir(fakeView(500_000), {
      coarsePointer: false,
      drawers: () => high.drawers,
    });
    far.step();
    far.afterScene();
    expect(high.renders[0]).toMatchObject({ skyShare: 1, groundShare: 1 });
  });

  // Why: the veil over the ground is what the globe's blue is made of. With
  // the depth of the clouds its rays end at the relief, so it can stay; faded
  // out over the hand-over, the ground turns from blue to olive and loses
  // nearly half its light between 80 and 40 km (luma 60 to 35).
  it("fades the veil with its sky under the clouds without a scene depth", () => {
    const fakes = fakeDrawers({ weight: 1, exposure: 3.5 });
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
      clouds: () =>
        ({
          step: () => undefined,
          render: () => undefined,
          sceneDepth: () => null,
        }) as unknown as GlobeViewClouds,
    });
    air.step();
    air.afterScene();
    expect(fakes.renders[0]).toMatchObject({ groundShare: 0 });
  });

  // Why: the space pass's march is the expensive part; a touch screen gets
  // the lab's fewer samples.
  it("sets the space pass's look for the pointer, the lab's strength", () => {
    for (const [coarse, steps] of [
      [true, GLOBE_ATMOSPHERE.coarseSteps],
      [false, GLOBE_ATMOSPHERE.steps],
    ] as const) {
      const fakes = fakeDrawers();
      mountGlobeViewAir(fakeView(2), {
        coarsePointer: coarse,
        drawers: () => fakes.drawers,
      });
      expect(fakes.looks).toContainEqual({
        steps,
        strength: GLOBE_ATMOSPHERE.strength,
      });
    }
  });

  // Why: the haze covers only the tiles the app names, and follows the
  // ground sky's reads.
  it("hazes the named tiles and syncs after the ground sky's read", () => {
    const fakes = fakeDrawers({ weight: 1, exposure: 3.5 });
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    const tiles = {
      group: new THREE.Group(),
      addEventListener: () => undefined,
    };
    air.haze(tiles);
    expect(fakes.patched).toEqual([tiles]);
    air.step();
    expect(fakes.log).not.toContain("haze sync");
    fakes.setStage("read");
    air.step();
    expect(fakes.log).toContain("haze sync");
    expect(fakes.log).toContain("haze 1 x 1");
  });

  // Why this test matters: the relief takes its pixels only once its whole
  // view is loaded, and a failed tile of it never does. Until then the
  // globe's own tiles are the ground, and without this haze a hazed scene
  // drawn on the globe stands in them as a dark square. They are not the
  // relief: the clouds' shadow and depth must not take them for it.
  it("hazes the globe's own tiles alone, without the clouds' patch", () => {
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
      clouds: () =>
        ({
          patch: () => fakes.log.push("clouds patch"),
          dispose: () => undefined,
        }) as unknown as GlobeViewClouds,
    });
    const own = { group: new THREE.Group(), addEventListener: () => undefined };
    air.hazeFill(own);
    expect(fakes.patched).toEqual([own]);
    expect(fakes.log).not.toContain("clouds patch");
    air.dispose();
    air.hazeFill(own);
    expect(fakes.patched).toEqual([own]);
  });

  // Why this test matters: a city's water has no tile that loads. Unhazed it
  // mirrors one flat light instead of the sky and is dark to the horizon.
  it("hazes an object that is there already, and none after its end", () => {
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(fakeView(100), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    const water = new THREE.Group();
    air.hazeObject(water);
    const heard: THREE.Object3D[] = [];
    const [set] = fakes.patched as unknown as {
      addEventListener(
        type: "load-model",
        hear: (event: { scene: THREE.Object3D }) => void,
      ): void;
    }[];
    set!.addEventListener("load-model", ({ scene }) => heard.push(scene));
    expect(heard).toEqual([water]);
    air.dispose();
    air.hazeObject(water);
    expect(fakes.patched).toHaveLength(1);
  });

  // Why this test matters: a globe's first tiles lie tens of km under the
  // ground they stand for. Hazed by their own distance they are a bright blue
  // ring around a hazed scene, so each frame says where the ground is, in the
  // world's axes (the view may stand in a local frame).
  it("tells the haze each frame where the ground under the camera is", () => {
    const view = fakeView(13_000);
    view.globe.tiles.group.matrixWorld.makeRotationZ(Math.PI / 2);
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.step();
    air.step();
    expect(fakes.grounds.length).toBe(2);
    // Reused across frames to avoid per-frame object allocations.
    expect(fakes.groundRefs[1]).toBe(fakes.groundRefs[0]);
    const { up, heightM, radiusM } = fakes.grounds[1]!;
    expect([up.x, up.y, up.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
      0, 1, 0,
    ]);
    expect(heightM).toBeCloseTo(13_000, 3);
    expect(Math.abs(radiusM - 6_371_000)).toBeLessThan(20_000);
  });

  // Why: the editor mounts and unmounts the view; every drawer is freed
  // once, and a frame after the dispose draws nothing.
  it("frees each drawer once and draws nothing afterwards", () => {
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.dispose();
    air.dispose();
    const freed = fakes.log.filter((l) => l.startsWith("dispose"));
    expect(freed.sort()).toEqual([
      "dispose ground",
      "dispose haze",
      "dispose space",
    ]);
    const before = fakes.log.length;
    air.step();
    air.afterSky();
    air.afterScene();
    expect(fakes.log.length).toBe(before);
  });

  // Why: the heavy clouds are stepped as the lab steps them: after the
  // hand-over (they read the observer's height), before the sun's eased
  // exposure (the volumes update with the frame's previous sun), the
  // cloud shell's share from the page; drawn after the Earth and before
  // the space pass; their shadow patched before the haze.
  it("steps, draws and patches the clouds in the lab's order", () => {
    const view = fakeView(2);
    const fakes = fakeDrawers({ weight: 1, exposure: 3.5 });
    const seen: { intensity: number; skyUpdates: number; share: number }[] = [];
    let madeWith: unknown = null;
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => fakes.drawers,
      clouds: (drawers) => {
        madeWith = drawers;
        return {
          patch: () => fakes.log.push("clouds patch"),
          step: ({ shareClouds }) => {
            seen.push({
              intensity: view.globe.sun.intensity,
              skyUpdates: fakes.updates.length,
              share: shareClouds(0.25),
            });
          },
          render: ({ weight }) => fakes.log.push("clouds " + String(weight)),
          sceneDepth: () => ({ fresh: false }) as unknown as GlobeSceneDepth,
          setOn: (on) => fakes.log.push(on ? "clouds on" : "clouds off"),
          state: () => ({
            on: true,
            flat: 0.25,
            shellOn: true,
            shellShadow: 0.3,
            surfaceShadow: 0,
          }),
          shell: () => ({ drawn: 1, share: 1, weight: 0, slabWeight: 1 }),
          redrawTables: () => fakes.log.push("redraw clouds"),
          dispose: () => fakes.log.push("dispose clouds"),
        };
      },
    });
    expect(madeWith).toBe(fakes.drawers);
    const flats: number[] = [];
    air.step({
      shareClouds: (flat) => {
        flats.push(flat);
        return 0.5;
      },
    });
    expect(seen).toEqual([{ intensity: 5, skyUpdates: 1, share: 0.5 }]);
    expect(flats).toEqual([0.25]);
    expect(view.globe.sun.intensity).toBe(3.5);
    air.afterScene();
    expect(fakes.log.slice(-2)).toEqual(["clouds 1", "space"]);
    air.haze({ group: new THREE.Group(), addEventListener: () => undefined });
    expect(fakes.log.slice(-2)).toEqual(["clouds patch", "haze patch"]);
    expect(fakes.patched.length).toBe(1);
    air.setClouds(false);
    expect(fakes.log.at(-1)).toBe("clouds off");
    // The plan and the shell's counters are the clouds' own, handed on.
    expect(air.state().clouds).toEqual({
      on: true,
      flat: 0.25,
      shellOn: true,
      shellShadow: 0.3,
      surfaceShadow: 0,
    });
    expect(air.cloudShell()).toEqual({
      drawn: 1,
      share: 1,
      weight: 0,
      slabWeight: 1,
    });
    air.redrawTables();
    air.dispose();
    expect(fakes.log).toContain("dispose clouds");
    // The clouds' ice is drawn once, in frames an app may only compile.
    expect(fakes.log).toContain("redraw clouds");
  });

  // Why: without the clouds the flat layer is whole, so the page's cloud
  // shell share is asked for a flat share of 1.
  // The heavy clouds set the shell's height each frame; without them (a
  // device whose ground sky is unsupported) the shell would stay at height 0,
  // under the terrain, so the air sets the clouds' height itself.
  it("gives the cloud shell its share and height at a whole flat layer without clouds", () => {
    const fakes = fakeDrawers();
    const view = fakeView(2);
    const air = mountGlobeViewAir(view, {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    const flats: number[] = [];
    air.step({ shareClouds: (flat) => flats.push(flat) });
    expect(flats).toEqual([1]);
    expect(view.globe.cloudShell.heights).toEqual([
      GLOBE_VIEW_CLOUDS.cloudShellKm * 1000,
    ]);
    expect(air.state().clouds).toBeNull();
    air.setClouds(false);
    air.step();
  });

  // Why: the space pass needs a step's hand-over; a scene drawn before the
  // first step draws no air rather than throwing inside the frame.
  it("draws no air before the first step", () => {
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.afterSky();
    air.afterScene();
    expect(fakes.log).toEqual([]);
  });

  // Why this test matters: frames that only compile (the demo's globe
  // switch) leave the air's one-shot tables empty. The redraw must reach
  // both of the globe's own skies, and only them: a request on the shared
  // canvas also rebuilds the city's sky, synchronously, in the switch frame.
  it("asks its own two skies to redraw their tables", () => {
    const fakes = fakeDrawers();
    const air = mountGlobeViewAir(fakeView(2), {
      coarsePointer: false,
      drawers: () => fakes.drawers,
    });
    air.redrawTables();
    expect(fakes.log).toEqual(["redraw space", "redraw ground"]);
  });

  // Why this test matters: the frame carries the height, so the fade of the
  // night map has to reach the surface's uniform each step, the way up too.
  it("fades the night map's lights by the camera's height", () => {
    const low = fakeView(2);
    const air = mountGlobeViewAir(low, {
      coarsePointer: false,
      drawers: () => fakeDrawers().drawers,
    });
    air.step();
    const gain = low.globe.surfaceUniforms.uNightGain.value;
    expect(gain).toBe(0);

    const high = fakeView(400_000);
    mountGlobeViewAir(high, {
      coarsePointer: false,
      drawers: () => fakeDrawers().drawers,
    }).step();
    expect(high.globe.surfaceUniforms.uNightGain.value).toBe(
      GLOBE_SURFACE_TUNING.nightGain,
    );
  });

  // Why this test matters: the haze's option is fixed when its drawer is
  // made, so the air hands the app's choice to the drawers; left out, the
  // globe's haze stays as every other page has it.
  it("hands the haze's along-the-view option to the drawers", () => {
    const asked: unknown[] = [];
    for (const hazeAlongView of [true, undefined]) {
      const fakes = fakeDrawers();
      const air = mountGlobeViewAir(fakeView(5000), {
        coarsePointer: false,
        ...(hazeAlongView === undefined ? {} : { hazeAlongView }),
        drawers: (_view, options) => {
          asked.push(options.hazeAlongView);
          return fakes.drawers;
        },
      });
      air.dispose();
    }
    expect(asked).toEqual([true, false]);
  });

  // Why this test matters: with the option the far land takes the light of
  // the low air, so the sky must meet it at the true horizon; without it the
  // other pages' sky keeps its clamp at level. One without the other shows
  // as a step along the whole horizon.
  it("clamps the real ground sky at the true horizon with the option only", () => {
    const skyText = (hazeAlongView: boolean) => {
      const view = fakeView(5000);
      view.renderer = {
        extensions: { has: () => true },
        domElement: {
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        },
        getRenderTarget: () => null,
        setRenderTarget: () => undefined,
      } as unknown as THREE.WebGLRenderer;
      const air = mountGlobeViewAir(view, {
        coarsePointer: false,
        hazeAlongView,
      });
      const sky = air.hazeSource() as unknown as { sky: THREE.Mesh };
      const text = (sky.sky.material as THREE.ShaderMaterial).fragmentShader;
      air.dispose();
      return text;
    };
    expect(skyText(true)).toContain("atmHorizonMu(r) + ATM_HORIZON_CLAMP");
    expect(skyText(false)).not.toContain("atmHorizonMu(r) + ATM_HORIZON_CLAMP");
  });
});
