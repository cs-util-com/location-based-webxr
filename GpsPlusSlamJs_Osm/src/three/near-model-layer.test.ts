import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  at,
  city,
  copiesOf,
  meshes,
  shown,
} from "../test-utils/near-model-layers.js";

describe("createNearModelLayer", () => {
  // Why this test matters: thirty details each bring a few models. One draw
  // for each would cost a phone more than all of their triangles.
  it("draws models of like size in one call, each copy with its own", () => {
    const layer = shown(
      city([
        { triangles: 5, east: [0, 10] },
        { triangles: 32, east: [20] },
        { triangles: 33, east: [30] },
      ]),
    );
    layer.follow(at(0));
    expect(layer.drawn).toEqual({ copies: 4, triangles: 75, draws: 2 });
    const runs = copiesOf(layer).map(({ x, first, count }) => [
      x,
      first,
      count,
    ]);
    expect(runs).toEqual([
      [0, 0, 15],
      [10, 0, 15],
      [20, 15, 96],
      [30, 111, 99],
    ]);
    // A draw has room for the corners of its largest model.
    for (const { geometry } of meshes(layer)) {
      const run = geometry.getAttribute("copyRun");
      for (let i = 0; i < geometry.instanceCount; i += 1) {
        expect(run.getY(i)).toBeLessThanOrEqual(
          geometry.getAttribute("position").count,
        );
      }
    }
  });

  // Why this test matters: the copies are chosen every few metres, not every
  // frame. One just out of reach must be there already, or it pops up grown.
  it("has what comes into reach before the next choice", () => {
    const layer = shown(city([{ triangles: 1, east: [104, 300] }]));
    layer.follow(at(0));
    expect(layer.drawn.copies).toBe(1);
    const buffer = meshes(layer)[0]!.geometry.getAttribute(
      "copyPlace",
    ) as THREE.BufferAttribute;
    const { version } = buffer;
    layer.follow(at(3));
    expect(buffer.version).toBe(version);
    layer.follow(at(250));
    expect(copiesOf(layer).map(({ x }) => x)).toEqual([300]);
    layer.follow(at(900));
    expect(layer.drawn).toEqual({ copies: 0, triangles: 0, draws: 0 });
  });

  // Why this test matters: who stands in the middle of more chairs than the
  // limit must see chairs, not an empty square.
  it("still shows a crowd that is all within a few steps", () => {
    const chairs = Array.from({ length: 40 }, (_, i) => i / 10);
    const layer = shown(
      city([{ triangles: 1, east: chairs, options: { most: 20 } }]),
    );
    layer.follow(at(0));
    expect(layer.drawn.copies).toBe(20);
    expect(copiesOf(layer)[0]!.reachM).toBeCloseTo(1);
  });

  // Why this test matters: a crowd of one kind must not take another's reach:
  // ten thousand tufts of grass would blind the traffic lights.
  it("leaves the other kinds their reach in a crowd", () => {
    const crowd = Array.from({ length: 90 }, (_, i) => i + 1);
    const layer = shown(
      city([
        { triangles: 1, east: crowd, options: { most: 20 } },
        { triangles: 1, east: [90] },
      ]),
    );
    layer.follow(at(0));
    const copies = copiesOf(layer);
    expect(copies.filter(({ kind }) => kind === 0)).toHaveLength(20);
    expect(copies.find(({ kind }) => kind === 0)!.reachM).toBeCloseTo(15);
    expect(copies.find(({ kind }) => kind === 1)!.reachM).toBe(100);
  });

  // Why this test matters: cars without their street hung over the grass. The
  // one who switches the roads off stands still, and must see it at once.
  it("takes what stands on roads away with them", () => {
    const layer = shown(
      city([
        { triangles: 1, east: [0], options: { isOnRoad: true } },
        { triangles: 1, east: [5] },
      ]),
    );
    const copies = [true, false, true].map((withRoads) => {
      layer.follow(at(0), withRoads);
      return layer.drawn.copies;
    });
    expect(copies).toEqual([2, 1, 2]);
  });

  // Why this test matters: shadow maps are kept between frames, and drawing
  // them costs as much as a city. Asked for at each step a walk would stutter;
  // never asked for, shadows would stay where a car was.
  it("asks for new shadows now and then, and only for what casts", () => {
    const plain = shown(city([{ triangles: 1, east: [0] }]));
    expect(plain.follow(at(0))).toBe(false);
    const layer = shown(
      city([
        { triangles: 1, east: [0], options: { castsShadow: true } },
        { triangles: 1, east: [0, 50] },
      ]),
    );
    const walk = [0, 1, 10, 20, 30, 200, 210];
    expect(walk.map((x) => layer.follow(at(x)))).toEqual([
      true, // the first ones
      false,
      false,
      false,
      true, // 24 m on
      true, // the caster is out of reach: its shadow goes
      false,
    ]);
    layer.follow(at(0));
    expect(copiesOf(layer).filter(({ casts }) => casts)).toHaveLength(1);
    layer.show(undefined);
    expect(layer.follow(at(0))).toBe(true);
    expect(layer.follow(at(50))).toBe(false);
  });

  // Why this test matters: every build of the city brings new buffers. Those of
  // the one before stay on the card for good unless they are given back.
  it("gives back what the city before had, and draws none of it", () => {
    const layer = shown(city([{ triangles: 1, east: [0] }]));
    layer.follow(at(0));
    const material = meshes(layer)[0]!.material as THREE.Material;
    const more = Array.from({ length: 300 }, (_, i) => i / 10);
    let freed = 0;
    meshes(layer)[0]!.geometry.addEventListener("dispose", () => (freed += 1));
    layer.show(city([{ triangles: 1, east: more }]));
    expect(meshes(layer)[0]!.visible).toBe(false);
    layer.follow(at(0));
    expect(freed).toBe(1);
    expect(layer.drawn.copies).toBe(300);
    // THE SAME MATERIAL: another one is a shader linked again.
    expect(meshes(layer)).toHaveLength(1);
    expect(meshes(layer)[0]!.material).toBe(material);
    layer.show(undefined);
    layer.follow(at(0));
    expect(layer.drawn.copies).toBe(0);
    layer.dispose();
    expect(layer.object.children).toHaveLength(0);
  });

  // Why this test matters: a page fits its shadows round what casts them. A
  // box that is not finite makes that throw in the middle of a frame.
  it("has finite bounds and cannot be picked", () => {
    const layer = shown(city([{ triangles: 1, east: [3, 7] }]));
    layer.follow(at(0));
    const [mesh] = meshes(layer);
    const box = new THREE.Box3().expandByObject(mesh!);
    expect([box.min.x, box.max.x]).toEqual([3, 7]);
    const ray = new THREE.Raycaster(at(3, 5), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(layer.object, true)).toEqual([]);
    expect(layer.object.userData["aoNormals"]).toBe(false);
  });

  // Why this test matters: a part of three's shader that changed its name
  // would leave every copy at the middle of the city. It must fail aloud.
  it("finds its places in both of three's shaders", () => {
    const layer = shown(city([{ triangles: 1, east: [0] }]));
    const [mesh] = meshes(layer);
    const compiled = (
      material: THREE.Material,
      {
        vertexShader,
        fragmentShader,
      }: { vertexShader: string; fragmentShader: string },
    ) => {
      const shader = { vertexShader, fragmentShader, uniforms: {} };
      material.onBeforeCompile(shader as never, undefined as never);
      return shader;
    };
    const look = compiled(
      mesh!.material as THREE.Material,
      THREE.ShaderLib.standard,
    );
    const shadow = compiled(mesh!.customDepthMaterial!, THREE.ShaderLib.depth);
    for (const { vertexShader, uniforms } of [look, shadow]) {
      expect(vertexShader).toContain("texelFetch(copyCorners");
      expect(Object.keys(uniforms)).toEqual(["copyCorners", "copyEye"]);
    }
    expect(look.fragmentShader).toContain("diffuseColor.rgb *= vCopyColour");
  });

  // Why this test matters: the corners bring no normals, so the faces get their
  // light only from flat shading. Asked for by name, it does not hang on what
  // three.js does with a geometry that has none.
  it("shades its faces flat, for it has no normals", () => {
    const layer = shown(city([{ triangles: 1, east: [0] }]));
    const [mesh] = meshes(layer);
    expect(mesh!.geometry.hasAttribute("normal")).toBe(false);
    expect((mesh!.material as THREE.MeshStandardMaterial).flatShading).toBe(
      true,
    );
  });
});
