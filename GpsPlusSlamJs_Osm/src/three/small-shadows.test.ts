import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  packForestTrees,
  type ForestTreeFields,
} from "../mesh/forest-tile-pack.js";
import { forestTileCentre } from "../mesh/forest-tiles.js";
import { enuFrameAt } from "../mesh/enu.js";
import type { FurniturePlacement } from "../mesh/street-furniture.js";
import type { TreePlacement } from "../mesh/trees.js";
import { createForestRenderer } from "./forest-renderer.js";
import {
  createSmallShadows,
  instancesAsShadows,
  setShadowSource,
  type ShadowSquare,
} from "./small-shadows.js";
import { streetFurnitureObjects } from "./street-furniture.js";
import { trunkTreeObjects } from "./trunk-trees.js";
import { treeObjects } from "./city-objects.js";

/**
 * WHY THESE TESTS MATTER. The casters are not the meshes one sees, so nothing
 * on screen says when the two part: a shadow beside its tree, a shadow of a
 * tree that is gone, or the casters themselves standing in the picture a
 * second time. And the whole gain is that a view at rest pays nothing.
 */

/** A sun in the south-east, its map `halfWidthM` to each side of the origin. */
function sunOver(halfWidthM: number, texels = 2048): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight();
  light.position.set(300, 400, 300);
  light.shadow.mapSize.set(texels, texels);
  light.shadow.camera.right = halfWidthM;
  return light;
}

const shape = new THREE.BoxGeometry();

/** One instance at each place, each a caster in every map. */
function crowd(places: readonly (readonly [number, number])[]) {
  const mesh = new THREE.InstancedMesh(
    shape,
    new THREE.MeshBasicMaterial(),
    places.length,
  );
  places.forEach(([x, z], i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 1, z));
  });
  setShadowSource(mesh, instancesAsShadows(mesh, Infinity));
  return mesh;
}

function rootOf(...objects: THREE.Object3D[]): THREE.Group {
  const root = new THREE.Group().add(...objects);
  root.updateMatrixWorld(true);
  return root;
}

type Small = ReturnType<typeof createSmallShadows>;
const casters = ({ object }: Small) => object.children as THREE.InstancedMesh[];

/** Draws a caster as three draws a shadow map, and says how many copies. */
function copiesFor(mesh: THREE.InstancedMesh, camera: THREE.Camera): number {
  const args = [
    null,
    mesh,
    null,
    camera,
    mesh.geometry,
    mesh.material,
    null,
  ] as unknown as Parameters<typeof mesh.onBeforeShadow>;
  mesh.onBeforeShadow(...args);
  const copies = mesh.count;
  mesh.onAfterShadow(...args);
  return copies;
}

function placesOf(mesh: THREE.InstancedMesh, count: number): THREE.Vector3[] {
  const at = new THREE.Matrix4();
  return Array.from({ length: count }, (_, i) => {
    mesh.getMatrixAt(i, at);
    return new THREE.Vector3().setFromMatrixPosition(at);
  });
}

describe("createSmallShadows", () => {
  it("draws copies into its own light's map only, never into the picture", () => {
    const sun = sunOver(120);
    const small = createSmallShadows(sun);
    small.pack(rootOf(crowd([[0, 0], [5, 5]]))); // prettier-ignore
    const [mesh] = casters(small);
    expect(mesh!.count).toBe(0);
    expect(mesh!.castShadow).toBe(true);
    expect(copiesFor(mesh!, sun.shadow.camera)).toBe(2);
    expect(mesh!.count).toBe(0);
    expect(copiesFor(mesh!, sunOver(120).shadow.camera)).toBe(0);
    expect(small.packed).toEqual({ casters: 2, triangles: 24, draws: 1 });
  });

  it("is out of the scene until it is shown", () => {
    const small = createSmallShadows(sunOver(120));
    expect(small.object.visible).toBe(false);
    small.show(true);
    expect(small.object.visible).toBe(true);
    small.show(false);
    expect(small.object.visible).toBe(false);
  });

  // A city stands turned and shifted under its content root: a caster taken
  // in the city's own frame would throw its shadow in another street.
  it("takes each caster to where the city stands in the world", () => {
    const small = createSmallShadows(sunOver(120));
    const city = new THREE.Group().add(crowd([[10, 0], [400, 0]])); // prettier-ignore
    city.position.set(30, 7, 40);
    city.rotation.y = Math.PI / 2;
    small.pack(rootOf(city));
    expect(small.packed.casters).toBe(1);
    const [at] = placesOf(casters(small)[0]!, 1);
    expect(at!.x).toBeCloseTo(30);
    expect(at!.y).toBeCloseTo(8);
    expect(at!.z).toBeCloseTo(30);
  });

  it("leaves out what is hidden, itself or with its parent", () => {
    const small = createSmallShadows(sunOver(120));
    const mesh = crowd([[0, 0]]);
    const layer = new THREE.Group().add(mesh);
    const root = rootOf(layer);
    layer.visible = false;
    small.pack(root);
    expect(small.packed.casters).toBe(0);
    layer.visible = true;
    mesh.visible = false;
    small.pack(root);
    expect(small.packed.casters).toBe(0);
  });

  // Larger parks than any before: the buffer grows, and the copies written
  // before it grew must be in the new one.
  it("holds any number of casters", () => {
    const small = createSmallShadows(sunOver(120));
    const places = Array.from({ length: 300 }, (_, i) => [i / 10, 0] as const);
    small.pack(rootOf(crowd(places)));
    expect(casters(small)).toHaveLength(1);
    const got = placesOf(casters(small)[0]!, 300);
    got.forEach(({ x }, i) => expect(x).toBeCloseTo(i / 10));
  });

  it("frees the buffers of shapes that are gone, never the shapes", () => {
    const small = createSmallShadows(sunOver(120));
    const freed = vi.fn();
    const shapeFreed = vi.fn();
    shape.addEventListener("dispose", shapeFreed);
    small.pack(rootOf(crowd([[0, 0]])));
    casters(small)[0]!.addEventListener("dispose", freed);
    small.pack(rootOf());
    expect(freed).toHaveBeenCalledTimes(1);
    expect(casters(small)).toHaveLength(0);
    small.pack(rootOf(crowd([[0, 0]])));
    small.dispose();
    expect(casters(small)).toHaveLength(0);
    expect(shapeFreed).not.toHaveBeenCalled();
  });

  it("puts a kind into no map wider than it says", () => {
    const mesh = crowd([[0, 0]]);
    setShadowSource(mesh, instancesAsShadows(mesh, 170));
    const castersAt = (halfWidthM: number): number => {
      const small = createSmallShadows(sunOver(halfWidthM));
      small.pack(rootOf(mesh));
      return small.packed.casters;
    };
    expect([castersAt(170), castersAt(240)]).toEqual([1, 0]);
  });
});

describe("what a city casts", () => {
  const packedOf = (sun: THREE.DirectionalLight, ...of: THREE.Object3D[]) => {
    const small = createSmallShadows(sun);
    small.pack(rootOf(...of));
    return small;
  };
  const tree = (x: number): TreePlacement => ({
    feature: `node/${String(x)}`,
    position: { x, y: 0 },
    groundHeightM: 2,
    heightM: 10,
    crownDiameterM: 6,
    rotationY: 0,
    variant: "broadleaved",
    colour: 0x447744,
  });

  // The drawn levels follow the eye, and no eye was ever set here.
  it("takes crown and trunk of every tree, sorted for an eye or not", () => {
    const near = packedOf(
      sunOver(120),
      ...trunkTreeObjects([tree(0), tree(9)]),
    );
    expect(near.packed).toEqual({ casters: 4, triangles: 104, draws: 2 });
    // From farther off the plain shapes: 26 triangles a tree.
    const wide = packedOf(
      sunOver(480),
      ...trunkTreeObjects([tree(0), tree(9)]),
    );
    expect(wide.packed).toEqual({ casters: 4, triangles: 52, draws: 2 });
  });

  it("takes trees without trunks too", () => {
    const objects = treeObjects([tree(0), tree(9)], { form: "crown" });
    expect(packedOf(sunOver(120), ...objects).packed.casters).toBe(2);
  });

  const lamp: FurniturePlacement = {
    key: "node/1",
    kind: "lamp",
    model: "lamp",
    position: { x: 0, y: 0 },
    groundHeightM: 0,
    yawRad: 0,
    heightM: 5,
    guessed: [],
  };

  // A post of 14 cm between two texels of 23 cm leaves no line on a phone.
  it("widens a lamp to a texel of the map, and only where it is thinner", () => {
    const widthAt = (texels: number): number => {
      const small = packedOf(
        sunOver(120, texels),
        ...streetFurnitureObjects([lamp]),
      );
      const at = new THREE.Matrix4();
      casters(small)[0]!.getMatrixAt(0, at);
      const size = new THREE.Vector3().setFromMatrixScale(at);
      expect(size.y).toBeCloseTo(1);
      expect(size.z).toBeCloseTo(size.x);
      return size.x;
    };
    expect(widthAt(2048)).toBeCloseTo(1);
    expect(widthAt(1024)).toBeCloseTo(240 / 1024 / 0.14);
  });

  it("leaves furniture out of a map whose texels are wider than it", () => {
    const objects = streetFurnitureObjects([lamp]);
    expect(packedOf(sunOver(170), ...objects).packed.casters).toBe(1);
    expect(packedOf(sunOver(240), ...objects).packed.casters).toBe(0);
  });

  const fields = (x: number, leaf: "broad" | "needle"): ForestTreeFields => ({
    x,
    y: 0,
    groundM: 3,
    heightM: 12,
    widthM: 6,
    leaf,
    source: "wood",
    colourSeed: 0,
    yawRad: 0,
    rank: 0,
    dither: 0,
    slot: 0,
  });

  // The woods are placed by a shader: their shadows come from a copy of its
  // rule, and go when the trees do.
  it("takes the trees of a wood, and none once it is hidden", () => {
    const key = "16/34000/22000";
    const centre = forestTileCentre(key);
    const parent = new THREE.Group();
    const forest = createForestRenderer({ parent, frame: enuFrameAt(centre) });
    const { words } = packForestTrees([
      fields(0, "broad"),
      fields(20, "broad"),
      fields(-20, "needle"),
    ]);
    forest.addTile({
      key,
      centre,
      broadleafCount: 2,
      needleCount: 1,
      words,
      counts: { wood: 3, orchard: 0, row: 0, clamped: 0 },
    });
    forest.setEye(new THREE.Vector3());
    parent.updateMatrixWorld(true);
    const sun = sunOver(120);
    const small = createSmallShadows(sun);
    small.pack(parent);
    expect(small.packed.casters).toBe(3);
    const xs = casters(small).flatMap((mesh) =>
      placesOf(mesh, copiesFor(mesh, sun.shadow.camera)).map(({ x }) =>
        Math.round(x),
      ),
    );
    expect(xs.sort((a, b) => a - b)).toEqual([-20, 0, 20]);
    const wide = packedOf(sunOver(340), parent);
    expect(wide.packed.casters).toBe(0);
    forest.setVisible(false);
    small.pack(parent);
    expect(small.packed.casters).toBe(0);
  });
});

describe("the source of an instanced mesh", () => {
  it("gives every instance the square holds", () => {
    const taken: number[] = [];
    const square: ShadowSquare = {
      halfWidthM: 100,
      texelM: 0.1,
      holds: (x, z) => x > 0 && z > 0,
    };
    const mesh = crowd([[1, 1], [-1, 1], [1, -1], [2, 2]]); // prettier-ignore
    instancesAsShadows(mesh, 100)(square, (_shape, _matrices, index) => {
      taken.push(index);
    });
    expect(taken).toEqual([0, 3]);
  });
});
