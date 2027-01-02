import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  NearModelBuilder,
  type NearModelKindOptions,
  type NearModels,
} from "../mesh/near-models.js";
import { createNearModelLayer, NEAR_MODEL_STEP_M } from "./near-model-layer.js";

const at = (x: number, z = 0) => new THREE.Vector3(x, 0, z);

/** A fan of `triangles` triangles at each place, east of the middle. */
function city(
  kinds: readonly {
    readonly triangles: number;
    readonly east: readonly number[];
    readonly options?: Partial<NearModelKindOptions>;
  }[],
): NearModels {
  const all = new NearModelBuilder();
  kinds.forEach(({ triangles, east, options }, i) => {
    const model = all.kind(`kind${String(i)}`, {
      reachM: 100,
      most: 1000,
      ...options,
    })((b) => {
      for (let k = 0; k < triangles; k += 1) {
        b.face(
          [
            { x: 0, y: 0, h: 0 },
            { x: 1, y: 0, h: 0 },
            { x: 0, y: 0, h: k + 1 },
          ],
          0x808080,
        );
      }
    });
    for (const x of east) all.put(model, { x, y: 0, h: 0 }, { tint: i + 1 });
  });
  return all.build()!;
}

const shown = (models: NearModels) => {
  const layer = createNearModelLayer();
  layer.show(models);
  return layer;
};

const meshes = (layer: ReturnType<typeof shown>) =>
  layer.object.children as THREE.Mesh<THREE.InstancedBufferGeometry>[];

/** What the visible draws hold: each copy's place, run and tint. */
const copiesOf = (layer: ReturnType<typeof shown>) =>
  meshes(layer)
    .filter(({ visible }) => visible)
    .flatMap(({ geometry }) =>
      Array.from({ length: geometry.instanceCount }, (_, i) => ({
        x: geometry.getAttribute("copyPlace").getX(i),
        first: geometry.getAttribute("copyRun").getX(i),
        count: geometry.getAttribute("copyRun").getY(i),
        reachM: geometry.getAttribute("copyRun").getZ(i),
        kind: Math.round(geometry.getAttribute("copyTint").getZ(i) * 255) - 1,
        casts: geometry.getAttribute("copyTint").getW(i) === 1,
      })),
    );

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

  // Why this test matters: a market square may hold ten times what a phone can
  // draw. Cutting the list would take things away in the middle of the view;
  // drawing the reach in takes the far ones, already shrunk to nothing.
  it("sees a crowd less far, and nothing of it beyond its limit", () => {
    const kind = fc.record({
      triangles: fc.integer({ min: 1, max: 80 }),
      east: fc.array(fc.double({ min: -200, max: 200, noNaN: true }), {
        minLength: 1,
        maxLength: 60,
      }),
      options: fc.record({
        most: fc.integer({ min: 1, max: 40 }),
        reachM: fc.integer({ min: 10, max: 150 }),
      }),
    });
    fc.assert(
      fc.property(fc.array(kind, { minLength: 1, maxLength: 3 }), (kinds) => {
        const layer = shown(city(kinds));
        layer.follow(at(0));
        const copies = copiesOf(layer);
        expect(copies).toHaveLength(layer.drawn.copies);
        kinds.forEach(({ east, options }, i) => {
          const mine = copies.filter((copy) => copy.kind === i);
          const wanted = east
            .map((x) => Math.abs(x))
            .filter((away) => away - NEAR_MODEL_STEP_M <= options.reachM)
            .sort((p, q) => p - q);
          expect(mine).toHaveLength(Math.min(options.most, wanted.length));
          // THE FIRST ONE LEFT OUT must not be seen before the next choice,
          // or it would stand there at once. A crowd within a few steps is
          // the exception: cut, it is still better than gone.
          const reachM = mine[0]?.reachM ?? 0;
          expect(reachM).toBeLessThanOrEqual(options.reachM);
          const out = wanted[options.most];
          if (out === undefined || out < 2 * NEAR_MODEL_STEP_M) return;
          expect(reachM).toBeCloseTo(out - NEAR_MODEL_STEP_M, 2);
        });
      }),
    );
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
});
