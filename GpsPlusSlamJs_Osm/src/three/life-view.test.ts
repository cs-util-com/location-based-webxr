import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { CityLife } from "../mesh/city-life.js";
import { BIRDS, type Bird } from "../mesh/bird-kinds.js";
import { DUCK_ROW } from "../mesh/life-birds.js";
import { LifeView } from "./life-view.js";

const number = (bird: Bird): number => BIRDS.indexOf(bird);
const none = new Float32Array();

function lifeOf(
  birds: Partial<CityLife["birds"]>,
  paths: CityLife["paths"] = [],
): CityLife {
  return {
    paths,
    birds: { flocks: none, perches: none, groups: none, ...birds },
  };
}
/** Eight gulls in a circle of 20 m, 60 m to the north, at a height of 10 m. */
const GULLS = lifeOf({
  flocks: Float32Array.from([0, 0, -60, 20, 10, number("gull"), 8, 5, 0, 0]),
});
/** Six pigeons on a square too narrow to fly in. */
const SITTING = lifeOf({
  flocks: Float32Array.from([0, 0, -20, 0, 15, number("pigeon"), 6, 5, 0, 6]),
  perches: Float32Array.from(
    Array.from({ length: 6 }, (_, i) => [i - 3, 0, -20]).flat(),
  ),
});
const HERON = lifeOf({
  groups: Float32Array.from([0, 0, -20, 0, number("heron"), 1, 5]),
});

/** A view with a camera at the eye height of a walker that looks north. */
function setUp(life: CityLife | undefined = GULLS) {
  const scene = new THREE.Scene();
  const view = new LifeView(scene);
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 5000);
  camera.position.set(0, 1.7, 0);
  view.setSun(0.3, 0.8, 0.2);
  view.show(life);
  return { scene, view, camera };
}

/** Where every copy of the birds stands, as x, y, z per copy. */
function placesOf(view: LifeView): number[][] {
  return view.object.children.flatMap((mesh) => {
    if (!mesh.visible || mesh.name === "life-shadows") return [];
    const { geometry } = mesh as THREE.Mesh<THREE.InstancedBufferGeometry>;
    const { array } = geometry.getAttribute("iPlace");
    return Array.from({ length: geometry.instanceCount }, (_, i) => [
      ...array.slice(i * 4, i * 4 + 3),
    ]);
  });
}

describe("LifeView", () => {
  // Why this test matters: a view at rest must not draw for ever. It asks for
  // a frame only while something that moves is in the picture.
  it("wants frames while birds are in the picture, and none otherwise", () => {
    const { view, camera } = setUp();
    view.follow(camera, 0, true);
    expect(view.drawn.copies).toBeGreaterThan(3);
    expect(view.wantsFrame()).toBe(true);
    camera.rotation.y = Math.PI;
    view.follow(camera, 33, true);
    expect(view.drawn).toEqual({ draws: 0, copies: 0, triangles: 0 });
    expect(view.wantsFrame()).toBe(false);
  });

  // Why this test matters: with the camera far away the birds are a pixel, and
  // its battery is not worth them.
  it("draws nothing from far away, and asks for nothing between", () => {
    const { view, camera } = setUp();
    camera.position.set(0, 1.7, 400);
    view.follow(camera, 0, true);
    expect(view.drawn.copies).toBeGreaterThan(0);
    expect(view.wantsFrame()).toBe(false);
    camera.position.set(0, 1.7, 700);
    view.follow(camera, 33, true);
    expect(view.drawn.copies).toBe(0);
  });

  // Why this test matters: in AR the real street is there, and the city's
  // ground is not. An invented bird on it would be wrong.
  it("shows nothing and wants nothing where it is not wanted", () => {
    const { view, camera } = setUp();
    view.follow(camera, 0, false);
    expect(view.object.visible).toBe(false);
    expect(view.wantsFrame()).toBe(false);
    expect(view.drawn.draws).toBe(0);
    view.show(undefined);
    view.follow(camera, 33, true);
    expect(view.object.visible).toBe(false);
  });

  // Why this test matters: a hidden page draws no frames. When it is back an
  // hour later the birds go on from where they were.
  it("does not jump after a pause", () => {
    const { view, camera } = setUp();
    view.follow(camera, 0, true);
    const before = placesOf(view);
    view.follow(camera, 3_600_000, true);
    const after = placesOf(view);
    expect(after).toHaveLength(before.length);
    before.forEach((at, i) =>
      expect(Math.hypot(...at.map((v, k) => v - after[i]![k]!))).toBeLessThan(
        2,
      ),
    );
    expect(view.seconds).toBeCloseTo(0.1);
  });

  // Why this test matters: the heights of a flock are the worker's promise
  // that no roof is in the way.
  it("keeps a flock in its circle and over its height", () => {
    const { view, camera } = setUp();
    for (let ms = 0; ms < 60_000; ms += 100) {
      view.follow(camera, ms, true);
      for (const [x, y, z] of placesOf(view)) {
        expect(y).toBeGreaterThanOrEqual(10);
        expect(Math.hypot(x!, z! + 60)).toBeLessThanOrEqual(20);
      }
    }
  });

  // Why this test matters: where the houses stand too close the pigeons stay
  // down, and each needs a shadow or it floats.
  it("leaves pigeons on a narrow square on the ground, with shadows", () => {
    const { view, camera } = setUp(SITTING);
    for (let ms = 0; ms < 120_000; ms += 500) {
      view.follow(camera, ms, true);
      const places = placesOf(view);
      expect(places).toHaveLength(6);
      for (const [, y] of places) expect(y).toBe(0);
    }
    expect(view.drawn.draws).toBe(2);
  });

  // Why this test matters: pigeons sleep at night, and asleep they cost no
  // frame.
  it("has no pigeons at night", () => {
    const { view, camera } = setUp(SITTING);
    view.setSun(0.3, -0.5, 0.2);
    view.follow(camera, 0, true);
    expect(view.drawn.copies).toBe(0);
    expect(view.wantsFrame()).toBe(false);
  });

  // Why this test matters: a heron on its bank hardly moves. It is drawn, and
  // it is no reason to go on drawing.
  it("draws one that stands still without asking for frames", () => {
    const { view, camera } = setUp(HERON);
    view.follow(camera, 0, true);
    expect(view.drawn.copies).toBe(1);
    expect(view.wantsFrame()).toBe(false);
  });

  // Why this test matters: a row of ducks that follows a canal must stay
  // between its ends: past them is land.
  it("keeps a row of ducks on its way", () => {
    const { view, camera } = setUp(
      lifeOf({}, [
        {
          kind: DUCK_ROW,
          points: Float32Array.from([-20, 0, -30, 0, 1, 20, 0, -30, 0, 1]),
          ...{ bothWays: true, perKm: 50, speed: 0.45, stops: [], seed: 3 },
        },
      ]),
    );
    for (let ms = 0; ms < 200_000; ms += 100) {
      view.follow(camera, ms, true);
      if (ms % 5000 !== 0) continue;
      const places = placesOf(view);
      expect(places.length).toBeGreaterThan(1);
      for (const [x, , z] of places) {
        expect(Math.abs(x!)).toBeLessThanOrEqual(20.01);
        expect(Math.abs(z! + 30)).toBeLessThan(0.5);
      }
    }
  });

  // Why this test matters: the page rebases its frame as the user walks. The
  // same life moved by the shift must be at the same place on the map.
  it("moves with the shift, and keeps its clock", () => {
    const { view, camera } = setUp();
    view.follow(camera, 0, true);
    view.show(GULLS, { x: 5, y: 7, up: 2 });
    expect(view.object.position.toArray()).toEqual([5, 2, -7]);
    camera.position.set(5, 3.7, -7);
    view.follow(camera, 0, true);
    for (const [, y] of placesOf(view)) expect(y).toBeGreaterThanOrEqual(10);
  });

  // Why this test matters: a click goes through the birds to the house behind
  // them, and the pass for the corners' shade does not know their shader.
  it("is no target for a click, and leaves nothing behind", () => {
    const { scene, view, camera } = setUp();
    view.follow(camera, 0, true);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0, 1.7, 0),
      new THREE.Vector3(0, 0.15, -1).normalize(),
    );
    expect(ray.intersectObject(view.object, true)).toEqual([]);
    view.object.children.forEach(({ userData }) =>
      expect(userData).toMatchObject({ cosmetic: true, aoNormals: false }),
    );
    view.dispose();
    expect(scene.children).toEqual([]);
  });
});
