import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { TreePlacement } from "../mesh/trees.js";
import { setTreeLookWeights, treeObjects } from "./city-objects.js";
import {
  INSTANCE_SIGHT_REPACK_M,
  liftInstanceSight,
  limitInstanceSight,
} from "./instance-sight.js";
import { repackTreeLod } from "./trunk-trees.js";

/**
 * WHY THESE TESTS MATTER. An instanced mesh is one draw for the whole city,
 * so three's frustum test keeps all of it as soon as one instance is near,
 * and a phone in AR is given every tree and marker of seven cells, most of
 * them past a far plane where nothing can be seen. The limit must leave
 * those out, let them back in as the user walks, and be undone without a
 * trace, because the same objects are the map outside AR.
 */

/** Instances along +x at the given metres, each in a colour of its own. */
function row(xs: readonly number[], coloured = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
    xs.length,
  );
  xs.forEach((x, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 5, 0));
    if (coloured) mesh.setColorAt(i, new THREE.Color(x / 4096, 0, 0));
  });
  return mesh;
}

/** The x of each instance the mesh submits, from its matrices. */
function drawnX(mesh: THREE.InstancedMesh): number[] {
  return Array.from(
    { length: mesh.count },
    (_, i) => mesh.instanceMatrix.array[i * 16 + 12] ?? NaN,
  );
}

/** The x each submitted instance's colour stands for. */
function colourX(mesh: THREE.InstancedMesh): number[] {
  return Array.from({ length: mesh.count }, (_, i) =>
    Math.round((mesh.instanceColor?.array[i * 3] ?? NaN) * 4096),
  );
}

const AT_ORIGIN = { x: 0, z: 0 };

describe("limitInstanceSight", () => {
  it("submits only the instances within sight, each with its own colour", () => {
    const mesh = row([1500, 50, 1101, 900, -1099]);
    expect(limitInstanceSight(mesh, AT_ORIGIN, 1100)).toBe(true);
    expect(drawnX(mesh)).toEqual([50, 900, -1099]);
    expect(colourX(mesh)).toEqual([50, 900, -1099]);
  });

  // A neighbour cell's trees must be standing there before the user arrives.
  it("brings an instance in as the user walks towards it, and leaves one behind", () => {
    const mesh = row([-900, 1500]);
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    expect(drawnX(mesh)).toEqual([-900]);
    expect(limitInstanceSight(mesh, { x: 450, z: 0 }, 1100)).toBe(true);
    expect(drawnX(mesh)).toEqual([1500]);
  });

  // Called every frame: standing still must cost no pass over the instances.
  it("repacks only after the repack distance", () => {
    const mesh = row([50, 1500]);
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    const version = mesh.instanceMatrix.version;
    const near = { x: 0, z: INSTANCE_SIGHT_REPACK_M - 0.1 };
    expect(limitInstanceSight(mesh, near, 1100)).toBe(false);
    expect(mesh.instanceMatrix.version).toBe(version);
    const far = { x: 0, z: INSTANCE_SIGHT_REPACK_M };
    expect(limitInstanceSight(mesh, far, 1100)).toBe(true);
    // Another sight applies at once, wherever the user stands.
    expect(limitInstanceSight(mesh, far, 1600)).toBe(true);
    expect(drawnX(mesh)).toEqual([50, 1500]);
  });

  // three tests the bounding sphere against the view. A sphere kept from the
  // whole city would keep the draw when every instance left is behind the
  // user; one that does not cover the instances left would drop them.
  it("gives three a bounding sphere of the instances left", () => {
    const mesh = row([100, 4000]);
    mesh.computeBoundingSphere();
    expect(mesh.boundingSphere?.center.x).toBeCloseTo(2050);
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    // The test three runs before a draw: it works out missing bounds only.
    new THREE.Frustum().intersectsObject(mesh);
    expect(mesh.boundingSphere?.center.x).toBeCloseTo(100);
    expect(mesh.boundingSphere?.radius).toBeLessThan(1);
  });

  // A pose that is not a number yet must not empty the city.
  it("keeps what it draws for an eye that is not finite", () => {
    const mesh = row([50, 1500]);
    expect(limitInstanceSight(mesh, { x: NaN, z: 0 }, 1100)).toBe(false);
    expect(mesh.count).toBe(2);
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    expect(limitInstanceSight(mesh, { x: NaN, z: 0 }, 1100)).toBe(false);
    expect(drawnX(mesh)).toEqual([50]);
  });

  // The trunk form keeps its sight elsewhere; the promise is the same there.
  it("keeps a trunk form's sight for an eye that is not finite", () => {
    const meshes = treeObjects([tree(1500), tree(900)], { form: "trunk" });
    repackTreeLod(meshes[0]!, { x: 0, y: 2, z: 0 });
    expect(limitInstanceSight(meshes[0]!, { x: NaN, z: 0 }, 1100)).toBe(false);
    repackTreeLod(meshes[0]!, { x: 50, y: 2, z: 0 });
    expect(drawnX(meshes[1]!)).toEqual([1500, 900]);
  });

  it("refuses a sight that is not positive", () => {
    const mesh = row([50]);
    for (const sight of [0, -1, NaN]) {
      expect(() => limitInstanceSight(mesh, AT_ORIGIN, sight)).toThrow(
        RangeError,
      );
    }
  });
});

describe("liftInstanceSight", () => {
  // Outside AR the picture, the picking (an instance's index is a marker's
  // identity) and the uploads must be as if the limit had never been.
  it("gives back the very buffers, count and bounds the mesh had", () => {
    const mesh = row([1500, 50, 900]);
    mesh.computeBoundingSphere();
    const before = {
      matrix: mesh.instanceMatrix,
      version: mesh.instanceMatrix.version,
      colour: mesh.instanceColor,
      sphere: mesh.boundingSphere,
    };
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    limitInstanceSight(mesh, { x: 700, z: 0 }, 300);
    expect(mesh.count).toBe(1);

    expect(liftInstanceSight(mesh)).toBe(true);
    expect(mesh.instanceMatrix).toBe(before.matrix);
    expect(mesh.instanceMatrix.version).toBe(before.version);
    expect(mesh.instanceColor).toBe(before.colour);
    expect(mesh.boundingSphere).toBe(before.sphere);
    expect(drawnX(mesh)).toEqual([1500, 50, 900]);
    expect(colourX(mesh)).toEqual([1500, 50, 900]);
    // Idempotent: every exit from AR may ask for it.
    expect(liftInstanceSight(mesh)).toBe(false);
  });

  it("works for a mesh without instance colours (the markers)", () => {
    const mesh = row([1500, 50], false);
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    expect(drawnX(mesh)).toEqual([50]);
    expect(mesh.instanceColor).toBeNull();
    liftInstanceSight(mesh);
    expect(drawnX(mesh)).toEqual([1500, 50]);
  });
});

/** A tree baked in two looks: look 0 all red, look 1 all blue. */
function tree(x: number): TreePlacement {
  return {
    feature: `node/${x}`,
    position: { x, y: 0 },
    groundHeightM: 0,
    heightM: 10,
    crownDiameterM: 6,
    rotationY: 0,
    variant: "broadleaved",
    colour: 0xff0000,
    lookColours: [0xff0000, 0x0000ff],
  };
}

describe("the trees under a sight limit", () => {
  // The time of day recolours the trees while AR runs. The mix is written in
  // the order the trees were built, so writing it into the packed colours
  // would paint one tree in another's colour and lose the rest.
  it("takes a look mix in the trees submitted, and keeps it once lifted", () => {
    const [mesh] = treeObjects([tree(1500), tree(50)]);
    if (mesh === undefined) throw new Error("no tree mesh");
    limitInstanceSight(mesh, AT_ORIGIN, 1100);
    expect(setTreeLookWeights([mesh], [0, 1])).toBe(2);
    expect(drawnX(mesh)).toEqual([50]);
    expect([...mesh.instanceColor!.array.slice(0, 3)]).toEqual([0, 0, 1]);
    liftInstanceSight(mesh);
    expect([...mesh.instanceColor!.array]).toEqual([0, 0, 1, 0, 0, 1]);
  });

  // The trunk form packs its own levels per eye, so the limit has to reach
  // that sort: packed on top of it, the two would fight over the buffers.
  it("limits the trunk form through its own sort, mix included", () => {
    const meshes = treeObjects([tree(1500), tree(50), tree(900)], {
      form: "trunk",
    });
    const sort = (): number[] => {
      repackTreeLod(meshes[0]!, { x: 0, y: 2, z: 0 });
      return meshes.map((m) => m.count);
    };
    const named = (m: THREE.InstancedMesh): string =>
      `${String(m.userData["treePart"])} ${String(m.userData["treeLevel"])}`;
    expect(meshes.map(named)).toEqual([
      "crown near",
      "crown far",
      "trunk near",
      "trunk far",
    ]);
    expect(sort()).toEqual([1, 2, 1, 2]);

    expect(limitInstanceSight(meshes[0]!, AT_ORIGIN, 1100)).toBe(true);
    for (const mesh of meshes.slice(1)) {
      expect(limitInstanceSight(mesh, AT_ORIGIN, 1100)).toBe(false);
    }
    expect(sort()).toEqual([1, 1, 1, 1]);
    expect(drawnX(meshes[1]!)).toEqual([900]);
    expect(setTreeLookWeights(meshes, [0, 1])).toBe(3);
    expect([...meshes[0]!.instanceColor!.array.slice(0, 3)]).toEqual([0, 0, 1]);
    expect([...meshes[1]!.instanceColor!.array.slice(0, 3)]).toEqual([0, 0, 1]);

    expect(liftInstanceSight(meshes[0]!)).toBe(true);
    expect(sort()).toEqual([1, 2, 1, 2]);
    expect([...meshes[1]!.instanceColor!.array.slice(0, 6)]).toEqual([
      0, 0, 1, 0, 0, 1,
    ]);
  });
});
