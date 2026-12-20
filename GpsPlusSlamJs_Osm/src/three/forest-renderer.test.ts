import * as THREE from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CITY_COLOUR_SCHEME } from "../mesh/colour-scheme.js";
import { enuFrameAt, type EnuFrame } from "../mesh/enu.js";
import {
  FOREST_TREE_BYTES,
  FOREST_TREE_WORDS,
} from "../mesh/forest-tile-pack.js";
import {
  buildForestTile,
  forestTileBounds,
  forestTileCentre,
  forestTileKey,
  forestTileTransform,
  forestTilesAround,
  forestTreeLatLng,
  type ForestTile,
} from "../mesh/forest-tiles.js";
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import {
  forestCrownGeometry,
  forestHandOffM,
  forestPlacementUniform,
  forestStandInQuad,
  forestTileExtent,
  forestTreeInFrame,
} from "./forest-geometry.js";
import {
  FOREST_DETAIL_M,
  FOREST_DETAIL_STEP_M,
  FOREST_DRAW_M,
  FOREST_FAR_M,
  FOREST_NEAR_DROP,
  FOREST_NEAR_M,
  FOREST_NEAR_PICK,
  FOREST_NEAR_PROGRAM,
  FOREST_SORT_TREES,
  FOREST_STAND_IN_PROGRAM,
  FOREST_STAND_IN_SHADOW_PROGRAM,
  batchOf,
  createForestRenderer,
  type ForestRenderer,
  type ForestRendererOptions,
  type ForestRung,
} from "./forest-renderer.js";

/**
 * WHY THESE TESTS MATTER. The forest renderer draws tens of thousands of
 * trees from packed records with no matrix per tree, in two rings that must
 * hand each tree over without drawing it twice or dropping it, re-anchor
 * without a re-upload, cull per tile, and free only what it owns. WebGL does
 * not run here: the objects, uniforms, shader strings and the CPU mirror of
 * the ring decision are what is checked (as in `city-objects.test.ts`).
 */

const GROUND_M = 200;
const tiles = new Map<string, ForestTile>();

/** A tile fully covered by one untyped wood (a quarter conifers). */
function tileFor(key: string, densityPerHa = 12): ForestTile {
  const cached = tiles.get(`${key}@${densityPerHa}`);
  if (cached !== undefined) return cached;
  const b = forestTileBounds(key);
  const g = 0.002;
  const ring: LatLng[] = [
    { lat: b.south - g, lng: b.west - g },
    { lat: b.south - g, lng: b.east + g },
    { lat: b.north + g, lng: b.east + g },
    { lat: b.north + g, lng: b.west - g },
    { lat: b.south - g, lng: b.west - g },
  ];
  const wood: OsmFeature = {
    type: "way",
    id: 1,
    tags: { landuse: "forest" },
    geometry: ring,
  };
  const result = buildForestTile(
    key,
    {
      features: [wood],
      heightAt: () => GROUND_M,
      loadedCells: { has: () => true },
    },
    { woodDensityPerHa: densityPerHa },
  );
  if (result.status !== "ok") throw new Error(`${key}: ${result.status}`);
  tiles.set(`${key}@${densityPerHa}`, result.tile);
  return result.tile;
}

const treeCount = (t: ForestTile) => t.words.length / FOREST_TREE_WORDS;

/**
 * The rings of every forest below that names none. Small against the
 * defaults, so a test needs tiles for some hundred metres only, and a change
 * of the defaults leaves what the tests say as it is.
 */
const NEAR_M = 400;
const DETAIL_M = 300;

function setup(
  centre: LatLng,
  radiusM: number,
  frame: EnuFrame = enuFrameAt(centre),
  extra: Pick<
    ForestRendererOptions,
    "standInShadows" | "crowns" | "detailM" | "nearM" | "farM"
  > = {},
) {
  const parent = new THREE.Scene();
  const forest = createForestRenderer({
    parent,
    frame,
    nearM: NEAR_M,
    detailM: DETAIL_M,
    ...extra,
  });
  const keys = forestTilesAround(centre, radiusM);
  for (const key of keys) forest.addTile(tileFor(key));
  return { parent, forest, frame, keys };
}

type ForestMesh = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;

/** The objects of one kind, after the changed batches are rebuilt. */
function meshes(
  forest: ForestRenderer,
  kind: "near" | "stand-in",
): ForestMesh[] {
  forest.stats();
  return unflushed(forest, kind);
}

/** The objects of one kind as they stand, nothing rebuilt. */
function unflushed(
  forest: ForestRenderer,
  kind: "near" | "stand-in",
): ForestMesh[] {
  return forest.object.children.filter(
    (o): o is ForestMesh =>
      (o.userData["forest"] as { kind?: string } | undefined)?.kind === kind,
  );
}

const treeWords = (m: ForestMesh) =>
  m.geometry.getAttribute("forestTree").array as Uint32Array;

/** The eye 1.7 m above the ground at `at`, in `frame`. */
function eyeAt(frame: EnuFrame, at: LatLng): THREE.Vector3 {
  const p = frame.toEnu(at);
  return new THREE.Vector3(p.x, GROUND_M + 1.7, -p.y);
}

/** A point `m` metres north and east of `at`. */
function offset(at: LatLng, northM: number, eastM: number): LatLng {
  const f = enuFrameAt(at);
  return f.toLatLng({ x: eastM, y: northM });
}

function cameraAt(eye: THREE.Vector3, look: THREE.Vector3): THREE.Camera {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 10000);
  camera.position.copy(eye);
  camera.lookAt(look);
  camera.updateMatrixWorld();
  return camera;
}

const BASE: LatLng = { lat: 50.0003, lng: 8.0004 };

/** The horizontal distance from `eye` to the box of tile `key`'s trees. */
function boxDistanceOf(
  key: string,
  frame: EnuFrame,
  eye: THREE.Vector3,
): number {
  const e = forestTileExtent(tileFor(key))!;
  const u = forestPlacementUniform(forestTileTransform(key, frame));
  const dx = Math.max(
    0,
    e.minX * u.w + u.x - eye.x,
    eye.x - (e.maxX * u.w + u.x),
  );
  const dz = Math.max(
    0,
    -e.maxNorth + u.z - eye.z,
    eye.z - (-e.minNorth + u.z),
  );
  return Math.hypot(dx, dz);
}

const nearTileKeys = (forest: ForestRenderer) =>
  new Set(
    meshes(forest, "near").map(
      (m) => (m.userData["forest"] as { tile: string }).tile,
    ),
  );

describe("createForestRenderer", () => {
  // WHY: a ring radius of 0 or a far edge inside the near ring would hide
  // every tree or draw every tree twice.
  it.each([
    ["nearM 0", { nearM: 0 }],
    ["nearM NaN", { nearM: Number.NaN }],
    ["detailM 0", { detailM: 0 }],
    ["detailM Infinity", { detailM: Number.POSITIVE_INFINITY }],
    ["farM below nearM", { nearM: 500, farM: 400 }],
    ["no looks", { looks: [] }],
    ["five looks", { looks: Array(5).fill(DEFAULT_CITY_COLOUR_SCHEME) }],
  ])("refuses %s", (_name, over) => {
    expect(() =>
      createForestRenderer({
        parent: new THREE.Group(),
        frame: enuFrameAt(BASE),
        ...over,
      }),
    ).toThrow(RangeError);
  });

  // WHY: the default near ring (1440 m) is wider than a short far edge a
  // caller may ask for. A caller who named only `farM` did not ask for that
  // ring, so it has to shrink to fit, not throw about a value they never gave.
  it("shrinks the default near ring to a nearer far edge", () => {
    const forest = createForestRenderer({
      parent: new THREE.Scene(),
      frame: enuFrameAt(BASE),
      farM: 1000,
    });
    forest.addTile(tileFor(forestTileKey(BASE.lat, BASE.lng), 60));
    const mesh = meshes(forest, "stand-in")[0];
    const ring = (mesh?.material as THREE.ShaderMaterial).uniforms["forestRing"]
      ?.value as THREE.Vector4;
    expect([ring.x, ring.y]).toEqual([1000, 1000]);
  });
});

describe("objects", () => {
  // WHY: the forest is decoration (the picking and the tour logic skip
  // cosmetic objects), takes the scene's shadows and casts none (its shadow
  // would cost a second pass over every crown).
  it("flags every object cosmetic, receiving and casting no shadow", () => {
    const { forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const all = [...meshes(forest, "near"), ...meshes(forest, "stand-in")];
    expect(meshes(forest, "near").length).toBeGreaterThan(0);
    expect(forest.object.userData["cosmetic"]).toBe(true);
    for (const m of all) {
      expect(m.userData["cosmetic"]).toBe(true);
      expect(m.castShadow).toBe(false);
      expect(m.receiveShadow).toBe(true);
    }
  });

  // WHY: an override material (the ambient occlusion's normal pass) does
  // not decode the packed trees, so each mesh would draw its base crown
  // stacked at its origin. Every forest object asks to be left out of such
  // a pass with `userData.aoNormals === false`.
  it("asks to be left out of a normal pass", () => {
    const { forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const all = [...meshes(forest, "near"), ...meshes(forest, "stand-in")];
    expect(all.length).toBeGreaterThan(0);
    expect(forest.object.userData["aoNormals"]).toBe(false);
    for (const m of all) expect(m.userData["aoNormals"]).toBe(false);
  });

  // WHY: the near ring's cost per tree is its crown; the broadleaf and
  // conifer draws must use the 64- and 14-triangle crowns.
  it("draws each near run with its crown", () => {
    const { forest, frame } = setup(BASE, 100);
    forest.setEye(eyeAt(frame, BASE));
    const near = meshes(forest, "near");
    for (const m of near) {
      const needle = (m.userData["forest"] as { needle: boolean }).needle;
      for (const name of ["position", "normal", "color"]) {
        expect(m.geometry.getAttribute(name)).toBe(
          forestCrownGeometry(needle).getAttribute(name),
        );
      }
      expect(m.geometry.getAttribute("position").count / 3).toBe(
        needle ? 14 : 64,
      );
    }
    expect(near.length).toBeGreaterThanOrEqual(2);
  });
});

describe("GPU bytes", () => {
  // WHY: the forest budget is set in bytes per tree; the stat must be the
  // real buffers, 16 B per resident tree plus 16 B per near-resident tree.
  it("are 16 B x (resident + near-resident) and the buffers' own size", () => {
    const { forest, frame, keys } = setup(BASE, 700);
    const resident = keys.reduce((n, k) => n + treeCount(tileFor(k)), 0);
    forest.setEye(new THREE.Vector3(1e6, 0, 1e6));
    expect(forest.stats().nearTiles).toBe(0);
    expect(forest.stats().gpuBytes).toBe(FOREST_TREE_BYTES * resident);

    forest.setEye(eyeAt(frame, BASE));
    const near = meshes(forest, "near");
    const nearResident = near.reduce((n, m) => n + treeWords(m).length / 4, 0);
    const buffers = [...near, ...meshes(forest, "stand-in")].reduce(
      (n, m) => n + treeWords(m).byteLength,
      0,
    );
    expect(nearResident).toBeGreaterThan(0);
    expect(forest.stats().gpuBytes).toBe(
      FOREST_TREE_BYTES * (resident + nearResident),
    );
    expect(forest.stats().gpuBytes).toBe(buffers);
  });

  // WHY: a batch is rebuilt whole on each change; after a removal it must
  // hold exactly the remaining tiles, each with its slot written in.
  it("rebuilds a batch to exactly the remaining tiles", () => {
    const { forest, keys } = setup(BASE, 700);
    const batch = batchOf(keys[0]!).batch;
    const members = keys.filter((k) => batchOf(k).batch === batch).sort();
    expect(members.length).toBeGreaterThan(1);
    forest.removeTile(members[0]!);
    const left = members.slice(1);
    const mesh = meshes(forest, "stand-in").find(
      (m) => (m.userData["forest"] as { batch: string }).batch === batch,
    )!;
    const words = treeWords(mesh);
    const expected = left.flatMap((k) => {
      const w = Array.from(tileFor(k).words);
      for (let i = 3; i < w.length; i += 4) {
        w[i] = ((w[i]! & 0xffffff) | (batchOf(k).slot << 24)) >>> 0;
      }
      return w;
    });
    expect(Array.from(words)).toEqual(expected);
    expect(mesh.geometry.instanceCount).toBe(expected.length / 4);
    expect(forest.removeTile(members[0]!)).toBe(false);
  });
});

describe("decode in the frame", () => {
  /** Max error over a tile's trees, stand-in and near, in metres. */
  function worstError(
    forest: ForestRenderer,
    frame: EnuFrame,
    key: string,
  ): number {
    const tile = tileFor(key);
    const { batch, slot } = batchOf(key);
    const standIn = meshes(forest, "stand-in").find(
      (m) => (m.userData["forest"] as { batch: string }).batch === batch,
    )!;
    const slots = (standIn.material as THREE.ShaderMaterial).uniforms[
      "forestSlots"
    ]!.value as THREE.Vector4[];
    const near = meshes(forest, "near").filter(
      (m) => (m.userData["forest"] as { tile: string }).tile === key,
    );
    expect(near.length).toBeGreaterThan(0);
    const broad = near.find(
      (m) => !(m.userData["forest"] as { needle: boolean }).needle,
    )!;
    broad.updateMatrix();
    let worst = 0;
    for (let i = 0; i < treeCount(tile); i++) {
      const p = frame.toEnu(forestTreeLatLng(tile, i));
      const truth = new THREE.Vector3(p.x, GROUND_M, -p.y);
      worst = Math.max(
        worst,
        forestTreeInFrame(tile.words, i, slots[slot]!).distanceTo(truth),
      );
      if (i < tile.broadleafCount) {
        // The near object places its local foot (x, ground, -y) by its matrix.
        const local = forestTreeInFrame(
          tile.words,
          i,
          new THREE.Vector4(0, 0, 0, 1),
        );
        worst = Math.max(
          worst,
          local.applyMatrix4(broad.matrix).distanceTo(truth),
        );
      }
    }
    return worst;
  }

  // WHY: a 5 km re-anchor must not move a tree; the placement is a float32
  // uniform and the record a centimetre offset, so 1 cm is the budget.
  it.each([0, 50, 65])(
    "is within 1 cm 5 km from the frame at %d deg N, also after a re-anchor",
    (lat) => {
      const at = { lat: lat + 0.0003, lng: 8.0004 };
      const key = forestTileKey(at.lat, at.lng);
      const frame = enuFrameAt(offset(forestTileCentre(key), 3000, 4000));
      const parent = new THREE.Scene();
      const forest = createForestRenderer({ parent, frame });
      forest.addTile(tileFor(key));
      forest.setEye(eyeAt(frame, at));
      expect(worstError(forest, frame, key)).toBeLessThan(0.01);

      const attributes = [
        ...meshes(forest, "near"),
        ...meshes(forest, "stand-in"),
      ].map(
        (m) => m.geometry.getAttribute("forestTree") as THREE.BufferAttribute,
      );
      const versions = attributes.map((a) => a.version);
      const moved = enuFrameAt(offset(forestTileCentre(key), -4000, -3000));
      forest.setFrame(moved);
      forest.setEye(eyeAt(moved, at));
      expect(worstError(forest, moved, key)).toBeLessThan(0.01);
      const after = [
        ...meshes(forest, "near"),
        ...meshes(forest, "stand-in"),
      ].map(
        (m) => m.geometry.getAttribute("forestTree") as THREE.BufferAttribute,
      );
      expect(after).toEqual(attributes);
      after.forEach((a, k) => expect(a.version).toBe(versions[k]));
    },
  );
});

describe("the rings", () => {
  /** Every tree the far rank cap keeps and the far edge reaches, per ring. */
  function census(
    forest: ForestRenderer,
    frame: EnuFrame,
    eye: THREE.Vector3,
    limit: number,
  ) {
    let near = 0;
    let far = 0;
    for (const [key, rings] of forest.rings()) {
      const tile = tileFor(key);
      const u = forestPlacementUniform(forestTileTransform(key, frame));
      rings.forEach((ring, i) => {
        const rank = (tile.words[i * 4 + 3]! >>> 8) & 0xff;
        const d = forestTreeInFrame(tile.words, i, u).distanceTo(eye);
        if (rank < limit && d <= 2500)
          expect(ring, `${key} tree ${i} at ${d} m`).not.toBe("none");
        if (ring === "near") near++;
        if (ring === "far") far++;
      });
    }
    return { near, far };
  }

  // WHY: the hand-off is decided per tree in two shaders; each kept tree
  // must be drawn by exactly one of them at any eye, and a re-anchor must
  // not change which.
  it("draws each kept tree in exactly one ring, also after a re-anchor", () => {
    const { forest, frame } = setup(BASE, 700);
    const eye = eyeAt(frame, offset(BASE, 120, -80));
    forest.setEye(eye);
    const before = census(forest, frame, eye, 256);
    expect(before.near).toBeGreaterThan(100);
    expect(before.far).toBeGreaterThan(100);
    const rings = forest.rings();

    const moved = enuFrameAt(offset(BASE, 2000, 2000));
    forest.setFrame(moved);
    const movedEye = eyeAt(moved, offset(BASE, 120, -80));
    forest.setEye(movedEye);
    expect(census(forest, moved, movedEye, 256)).toEqual(before);
    expect(forest.rings()).toEqual(rings);
  });

  // WHY: a thinner rung must thin both rings consistently: the stand-ins
  // keep a rank-capped subset, and every tree they keep is also in the near
  // prefix, so nothing vanishes as the eye approaches it.
  it("keeps the far subset inside the near prefix on a thinner rung", () => {
    const { forest, frame } = setup(BASE, 700);
    forest.setRung({ nearM: 300, farDensity: 0.5, share: 0.6 });
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const limit = Math.ceil(256 * 0.6 * 0.5);
    const { near, far } = census(forest, frame, eye, limit);
    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(0);
  });

  // WHY: the prefix counts are the near ring's thinning: ceil(n x share) of
  // each run, grown to hold every tree the stand-ins keep.
  it("draws each near run's prefix", () => {
    const { forest, frame } = setup(BASE, 200);
    forest.setEye(eyeAt(frame, BASE));
    forest.setRung({ nearM: 400, farDensity: 0.5, share: 0.5 });
    const limit = Math.ceil(256 * 0.5 * 0.5);
    for (const m of meshes(forest, "near")) {
      const words = treeWords(m);
      const n = words.length / 4;
      let below = 0;
      while (below < n && ((words[below * 4 + 3]! >>> 8) & 0xff) < limit)
        below++;
      expect(m.geometry.instanceCount).toBe(
        Math.max(Math.ceil(n * 0.5), below),
      );
    }
    forest.setRung({ nearM: 400, farDensity: 1, share: 1 });
    for (const m of meshes(forest, "near")) {
      expect(m.geometry.instanceCount).toBe(treeWords(m).length / 4);
    }
    expect(() =>
      forest.setRung({ nearM: 400, farDensity: 1.5, share: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      forest.setRung({ nearM: FOREST_DRAW_M + 1, farDensity: 1, share: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      forest.setRung({ nearM: 400, detailM: 0, farDensity: 1, share: 1 }),
    ).toThrow(RangeError);
  });
});

describe("culling", () => {
  // WHY: only tiles that can hold a tree inside the widest hand-off (1.2
  // nearM) are drawn near; a tile any further is pure cost.
  it("keeps near exactly the tiles within 1.25 nearM", () => {
    const { forest, frame, keys } = setup(BASE, 900);
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const nearKeys = nearTileKeys(forest);
    for (const key of keys) {
      expect(nearKeys.has(key)).toBe(
        boxDistanceOf(key, frame, eye) <= 400 * FOREST_NEAR_PICK,
      );
    }
    expect(nearKeys.size).toBeLessThan(keys.length);
  });

  // WHY: the eye is an AR pose that jitters; a tile on one hard edge would
  // build and free its buffers on alternating frames. A near tile is kept
  // out to the wider drop radius, a far one picked only inside the pick one.
  it("keeps a near tile out to FOREST_NEAR_DROP nearM, picks one at FOREST_NEAR_PICK", () => {
    const { forest, frame, keys } = setup(BASE, 900);
    const start = eyeAt(frame, BASE);
    forest.setEye(start);
    const before = nearTileKeys(forest);
    const pick = 400 * FOREST_NEAR_PICK;
    const drop = 400 * FOREST_NEAR_DROP;
    const inBand = (eye: THREE.Vector3) =>
      [...before].some((k) => {
        const d = boxDistanceOf(k, frame, eye);
        return d > pick && d <= drop;
      });
    let eye = start;
    for (let m = 10; !inBand(eye) && m <= 400; m += 10) {
      eye = start.clone().add(new THREE.Vector3(m, 0, 0));
    }
    expect(inBand(eye)).toBe(true);
    forest.setEye(eye);
    const after = nearTileKeys(forest);
    for (const key of keys) {
      const d = boxDistanceOf(key, frame, eye);
      expect(after.has(key)).toBe(before.has(key) ? d <= drop : d <= pick);
    }
  });

  // WHY: each tile and batch is its own draw with its own bounds, so three
  // skips what the camera cannot see.
  it("culls near tiles behind the camera and batches it looks away from", () => {
    const { forest, frame } = setup(BASE, 600);
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const all = forest.stats().draws;
    const north = cameraAt(
      eye,
      eye.clone().add(new THREE.Vector3(0, -0.3, -1)),
    );
    expect(forest.stats(north).draws).toBeLessThan(all);

    const east = setup(offset(BASE, 0, 3000), 400, frame);
    east.forest.setEye(eye);
    const away = cameraAt(eye, eye.clone().add(new THREE.Vector3(-1, 0, 0)));
    const toward = cameraAt(eye, eye.clone().add(new THREE.Vector3(1, 0, 0)));
    expect(east.forest.stats(away).draws).toBe(0);
    expect(east.forest.stats(toward).draws).toBeGreaterThan(0);
  });

  // WHY: recorded so a change to the tile size, the pick radius or the
  // bounds shows as a change in draw calls (eye 1.7 m up, looking north and
  // a little down, 60 deg by 16:9).
  it.each([
    [50, 24, 14],
    [60, 38, 18],
  ])(
    "at %d deg N draws %d near meshes, %d after culling",
    (lat, total, culled) => {
      const at = { lat: lat + 0.0003, lng: 8.0004 };
      const { forest, frame } = setup(at, 650);
      const eye = eyeAt(frame, at);
      forest.setEye(eye);
      const camera = cameraAt(
        eye,
        eye.clone().add(new THREE.Vector3(0, -0.2, -1)),
      );
      const near = meshes(forest, "near");
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
      forest.object.updateWorldMatrix(true, true);
      expect([
        near.length,
        near.filter((m) => frustum.intersectsObject(m)).length,
      ]).toEqual([total, culled]);
    },
  );
});

describe("state", () => {
  // WHY: the switch hides the forest without rebuilding it.
  it("hides every object with setVisible(false)", () => {
    const { parent, forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const visible = () => {
      let n = 0;
      parent.traverseVisible((o) => {
        if (o instanceof THREE.Mesh) n++;
      });
      return n;
    };
    expect(visible()).toBeGreaterThan(0);
    forest.setVisible(false);
    expect(visible()).toBe(0);
    expect(forest.stats().draws).toBe(0);
    forest.setVisible(true);
    expect(visible()).toBeGreaterThan(0);
  });

  // WHY: the tones of every material come from one shared palette uniform,
  // so a look change is one CPU mix and no rebuild.
  it("mixes the looks into the one shared palette", () => {
    const red = {
      forestBroadleafTones: [0xff0000],
      forestNeedleTones: [0xff0000],
    };
    const blue = {
      forestBroadleafTones: [0x0000ff],
      forestNeedleTones: [0x0000ff],
    };
    const parent = new THREE.Scene();
    const frame = enuFrameAt(BASE);
    const forest = createForestRenderer({ parent, frame, looks: [red, blue] });
    forest.addTile(tileFor(forestTileKey(BASE.lat, BASE.lng)));
    const standIn = meshes(forest, "stand-in")[0]!;
    const tones = (standIn.material as THREE.ShaderMaterial).uniforms[
      "forestTones"
    ]!.value as Float32Array;
    expect([tones[0], tones[2]]).toEqual([1, 0]);
    forest.setLookWeights([0, 1]);
    expect([tones[0], tones[2]]).toEqual([0, 1]);
    expect(() => forest.setLookWeights([1])).toThrow(RangeError);
  });

  // WHY: the crowns and the stand-in quad are shared by every tile and every
  // forest; disposing one tile or one forest must free its own buffers and
  // never those.
  it("frees its own buffers only, never the shared crowns", () => {
    const { parent, forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const own = [...meshes(forest, "near"), ...meshes(forest, "stand-in")];
    const spies = own.map((m) =>
      vi.spyOn(m.geometry, "dispose").mockImplementation(function (
        this: THREE.BufferGeometry,
      ) {
        // three frees every attribute still on a geometry it disposes.
        expect(this.getAttribute("position")).toBeUndefined();
        expect(this.getAttribute("color")).toBeUndefined();
        expect(this.getAttribute("normal")).toBeUndefined();
      }),
    );
    const materials = own.map((m) => vi.spyOn(m.material, "dispose"));
    const crown = vi.spyOn(forestCrownGeometry(false), "dispose");
    forest.dispose();
    for (const s of [...spies, ...materials]) expect(s).toHaveBeenCalled();
    expect(crown).not.toHaveBeenCalled();
    expect(forestCrownGeometry(false).getAttribute("position").count).toBe(192);
    expect(parent.children).not.toContain(forest.object);
    expect(forest.object.children).toHaveLength(0);
  });
});

describe("programs", () => {
  const lambert = () => ({
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    uniforms: {} as Record<string, THREE.IUniform>,
  });

  // WHY: every near tile must share one program (a program per tile would
  // compile hundreds) while reading its own placement and the one eye.
  it("patches the near Lambert to one program with per-tile placement", () => {
    const { forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const mats = [
      ...new Set(meshes(forest, "near").map((m) => m.material)),
    ] as THREE.MeshLambertMaterial[];
    expect(mats.length).toBeGreaterThan(1);
    const shaders = mats.map((m) => {
      const s = lambert();
      m.onBeforeCompile(s as never, undefined as never);
      return s;
    });
    for (const [k, s] of shaders.entries()) {
      expect(mats[k]!.customProgramCacheKey()).toBe(FOREST_NEAR_PROGRAM);
      expect(s.vertexShader).toContain(
        "ForestTree forestT = forestDecode(forestTree, forestTile);",
      );
      expect(s.vertexShader).toContain("vColor.rgb *= forestToneOf(forestT);");
      expect(s.vertexShader).toMatch(
        /#include <project_vertex>\nif \(!forestNearDraws\(forestT\)\) gl_Position/,
      );
      expect(s.vertexShader).toContain("transformed.x /= forestTile.w;");
      expect(s.uniforms["forestEye"]).toBe(shaders[0]!.uniforms["forestEye"]);
    }
    expect(shaders[0]!.uniforms["forestTile"]).not.toBe(
      shaders[1]!.uniforms["forestTile"],
    );
    const broken = { ...lambert(), vertexShader: "void main() {}" };
    expect(() =>
      mats[0]!.onBeforeCompile(broken as never, undefined as never),
    ).toThrow(/project_vertex|common/);
  });

  // WHY: the stand-ins beyond the near shadow map take their shade from the
  // far map; a renderer without the two-map shadow needs a program that
  // does not reference it, under a different cache key.
  it("reads the far shadow map in the stand-ins, with a shadowless twin", () => {
    const shadowed = setup(BASE, 100).forest;
    const plain = setup(BASE, 100, undefined, { standInShadows: false }).forest;
    const a = meshes(shadowed, "stand-in")[0]!.material as THREE.ShaderMaterial;
    const b = meshes(plain, "stand-in")[0]!.material as THREE.ShaderMaterial;
    expect(a.fragmentShader).toContain("getShadow( directionalShadowMap[ 1 ]");
    // The far map is read with the sun's intensity, as the near crowns'
    // two-map chunk does, so a low sun weakens both rings alike.
    expect(a.fragmentShader).toContain(
      "directionalLightShadows[ 0 ].shadowIntensity",
    );
    expect(a.fragmentShader).not.toContain("forestFar.shadowIntensity");
    // Older three reads `transformedNormal` in `shadowmap_vertex` with no
    // guard; the quad declares its own facing normal before the include.
    expect(a.vertexShader).toMatch(
      /vec3 transformedNormal = vForestF;\s*#include <shadowmap_vertex>/,
    );
    expect(a.fragmentShader).toContain(
      "#if defined( FOREST_FAR_SHADOW ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS >= 2",
    );
    expect(a.defines).toHaveProperty("FOREST_FAR_SHADOW");
    expect(b.defines).not.toHaveProperty("FOREST_FAR_SHADOW");
    expect(a.customProgramCacheKey()).toBe(FOREST_STAND_IN_SHADOW_PROGRAM);
    expect(b.customProgramCacheKey()).toBe(FOREST_STAND_IN_PROGRAM);
    expect(a.lights && a.fog).toBe(true);
    // Both ask an app's distance haze to patch them; unasked it passes a
    // ShaderMaterial over, and the far trees stay dark on pale ground.
    expect(a.userData["atmosphereHaze"]).toBe(true);
    expect(b.userData["atmosphereHaze"]).toBe(true);
    // And its cloud shadows, for which they take each directional light
    // through three's own function and give the position when asked to.
    expect(a.userData["cloudShadow"]).toBe(true);
    expect(b.userData["cloudShadow"]).toBe(true);
    expect(a.fragmentShader).toContain(
      "getDirectionalLightInfo( directionalLights[ i ], light );",
    );
    for (const stage of [a.vertexShader, a.fragmentShader]) {
      expect(stage).toMatch(
        /#ifdef ATM_CLOUD_SHADOW\s*varying vec3 vViewPosition;\s*#endif/,
      );
    }
    expect(a.vertexShader).toContain("vViewPosition = -mvPosition.xyz;");
    expect(a.vertexShader).toContain("if (!forestFarDraws(t)) gl_Position");
    // The slot index the CPU writes into byte 3 of word 3 (`batchOf`).
    expect(a.vertexShader).toContain(
      "forestDecode(forestTree, forestSlots[(forestTree.w >> 24u) & 15u]);",
    );
  });

  // WHY: the low shadow tier has one map, the sun's; without a branch for
  // it the stand-ins would stand unshadowed next to shadowed near crowns.
  it("shades the stand-ins by the sun's one map when there is no far map", () => {
    const a = meshes(setup(BASE, 100).forest, "stand-in")[0]!
      .material as THREE.ShaderMaterial;
    expect(a.fragmentShader).toContain(
      "#elif defined( FOREST_FAR_SHADOW ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 1",
    );
    expect(a.fragmentShader).toContain(
      "getShadow( directionalShadowMap[ 0 ], forestSun.shadowMapSize, forestSun.shadowIntensity, forestSun.shadowBias, forestSun.shadowRadius, vDirectionalShadowCoord[ 0 ] )",
    );
  });
});

describe("lifecycle", () => {
  const keyAt = (at: LatLng) => forestTileKey(at.lat, at.lng);

  // WHY: a refetched tile replaces its old self; disposing its near
  // material can release the shared near program, and recompiling it costs
  // a phone a visible stall. The replace keeps the material and the batch
  // and swaps only the trees.
  it("replaces a tile in place, keeping its near material and batch", () => {
    const { forest, frame } = setup(BASE, 100);
    forest.setEye(eyeAt(frame, BASE));
    const key = keyAt(BASE);
    const ofTile = () =>
      meshes(forest, "near").filter(
        (m) => (m.userData["forest"] as { tile: string }).tile === key,
      );
    const material = ofTile()[0]!.material;
    const standIn = meshes(forest, "stand-in").find(
      (m) =>
        (m.userData["forest"] as { batch: string }).batch ===
        batchOf(key).batch,
    )!;
    const standInMaterial = standIn.material;
    const disposed = [
      ...meshes(forest, "near"),
      ...meshes(forest, "stand-in"),
    ].map((m) => vi.spyOn(m.material, "dispose"));
    const tiles = forest.stats().tiles;
    const next = tileFor(key, 6);
    forest.addTile(next);
    const after = ofTile();
    expect(after.length).toBeGreaterThan(0);
    for (const m of after) expect(m.material).toBe(material);
    expect(after.reduce((n, m) => n + treeWords(m).length, 0)).toBe(
      next.words.length,
    );
    expect(meshes(forest, "stand-in")).toContain(standIn);
    expect(standIn.material).toBe(standInMaterial);
    for (const s of disposed) expect(s).not.toHaveBeenCalled();
    expect(forest.stats().tiles).toBe(tiles);
  });

  // WHY: the hand-off is a 3D distance; an eye high above the woods (a
  // drone view) has every tree past its hand-off, so a near tile there
  // would only hold collapsed crowns.
  it("picks no near tile for an eye 600 m above the woods", () => {
    const { forest, frame } = setup(BASE, 300);
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    expect(forest.stats().nearTiles).toBeGreaterThan(0);
    forest.setEye(eye.clone().add(new THREE.Vector3(0, 600, 0)));
    expect(forest.stats().nearTiles).toBe(0);
  });

  // WHY: each rebuild uploads a new batch buffer; the old one must be freed
  // (but not the shared quad it borrows).
  it("frees a batch's old buffer when it rebuilds it", () => {
    const { forest, keys } = setup(BASE, 700);
    const batch = batchOf(keys[0]!).batch;
    const members = keys.filter((k) => batchOf(k).batch === batch).sort();
    expect(members.length).toBeGreaterThan(1);
    const mesh = meshes(forest, "stand-in").find(
      (m) => (m.userData["forest"] as { batch: string }).batch === batch,
    )!;
    const old = mesh.geometry;
    const freed = vi.spyOn(old, "dispose").mockImplementation(function (
      this: THREE.BufferGeometry,
    ) {
      expect(this.getAttribute("position")).toBeUndefined();
    });
    forest.removeTile(members[0]!);
    forest.stats();
    expect(freed).toHaveBeenCalledOnce();
    expect(mesh.geometry).not.toBe(old);
    expect(forestStandInQuad().count).toBe(6);
  });

  // WHY: tiles stream in one by one, often 16 of one zoom-14 parent in a
  // row; rebuilding and re-uploading that parent's batch on every add would
  // upload it 16 times. The changed batches are rebuilt once, at the next
  // setEye (the app calls it before each render), stats, rings or setFrame.
  it("rebuilds a batch once for a run of adds, at the next setEye", () => {
    const parent = new THREE.Scene();
    const forest = createForestRenderer({ parent, frame: enuFrameAt(BASE) });
    const batch = batchOf(keyAt(BASE)).batch;
    const members = forestTilesAround(BASE, 2000)
      .filter((k) => batchOf(k).batch === batch)
      .sort();
    expect(members.length).toBe(16);
    const away = new THREE.Vector3(1e6, 0, 1e6);
    forest.setEye(away);
    const disposed = vi.spyOn(THREE.BufferGeometry.prototype, "dispose");
    for (const key of members) forest.addTile(tileFor(key));
    expect(unflushed(forest, "stand-in")).toHaveLength(0);
    forest.setEye(away);
    expect(disposed).not.toHaveBeenCalled();
    disposed.mockRestore();
    const [mesh] = meshes(forest, "stand-in");
    expect(mesh?.geometry.instanceCount).toBe(
      members.reduce((n, k) => n + treeCount(tileFor(k)), 0),
    );
  });

  // WHY: a re-anchor moves every batch in the frame; a batch keeping its
  // old bounds would be culled where it no longer is.
  it("culls the batches by their new bounds after a 5 km re-anchor", () => {
    const woods = offset(BASE, 0, 3000);
    const moved = enuFrameAt(offset(BASE, 5000, 0));
    const anchored = setup(woods, 400, enuFrameAt(BASE)).forest;
    anchored.setFrame(moved);
    const fresh = setup(woods, 400, moved).forest;
    const eye = eyeAt(moved, BASE);
    anchored.setEye(eye);
    fresh.setEye(eye);
    const east = cameraAt(eye, eye.clone().add(new THREE.Vector3(1, 0, 0)));
    const draws = fresh.stats(east).draws;
    expect(draws).toBeGreaterThan(0);
    expect(anchored.stats(east).draws).toBe(draws);
  });

  // WHY: the renderer slices each run by the counts; counts that do not
  // match the records would draw another tile's trees or read past the end.
  it("refuses a tile whose counts do not match its records", () => {
    const parent = new THREE.Scene();
    const forest = createForestRenderer({ parent, frame: enuFrameAt(BASE) });
    const tile = tileFor(keyAt(BASE));
    expect(() =>
      forest.addTile({ ...tile, broadleafCount: tile.broadleafCount + 1 }),
    ).toThrow(RangeError);
    expect(() =>
      forest.addTile({ ...tile, words: tile.words.subarray(0, 6) }),
    ).toThrow(RangeError);
    expect(forest.stats().tiles).toBe(0);
  });

  // WHY: a disposed renderer has left its parent; a tile added to it would
  // allocate buffers nobody frees.
  it("refuses tiles and re-anchors once disposed", () => {
    const { forest } = setup(BASE, 100);
    forest.dispose();
    expect(() => forest.addTile(tileFor(keyAt(BASE)))).toThrow(/disposed/);
    expect(() => forest.setFrame(enuFrameAt(BASE))).toThrow(/disposed/);
  });
});

describe("crown sets", () => {
  interface NearInfo {
    tile: string;
    needle: boolean;
    shape: "plain" | "mid" | "close";
  }
  const info = (m: ForestMesh) => m.userData["forest"] as NearInfo;
  /** The trees a near mesh draws: its first `instanceCount` records. */
  const drawnTrees = (m: ForestMesh): number[][] => {
    const words = treeWords(m);
    return Array.from({ length: m.geometry.instanceCount }, (_, i) =>
      Array.from(words.subarray(i * 4, i * 4 + 4)),
    );
  };
  const vertices = (m: ForestMesh) => m.geometry.getAttribute("position").count;
  /** Each run's drawn prefix as the plain crowns draw it, by tile and form. */
  function prefixes(forest: ForestRenderer): Map<string, number[][]> {
    const plain = new Map<string, number[][]>();
    for (const m of meshes(forest, "near")) {
      const { tile, needle } = info(m);
      const key = `${tile} ${needle}`;
      plain.set(key, [...(plain.get(key) ?? []), ...drawnTrees(m)]);
    }
    return plain;
  }
  const sorted = (trees: number[][]) => trees.map((t) => t.join(",")).sort();

  // WHY: nearer than 1200 m the swap from close-up to mid crowns is plain to
  // see when zooming out. The radius must still sit inside the
  // default near ring: every tile the close ring may split (held out to
  // 1.35 detailM) is a near tile (picked within 1.25 nearM), and since both
  // hand-offs scale the same dither byte of a tree, detailM below nearM puts
  // each tree's close hand-off inside its near hand-off, so no close crown
  // is submitted only to be collapsed at the default ring.
  it("puts the default close ring at 1200 m, inside the near ring", () => {
    expect(FOREST_DETAIL_M).toBe(1200);
    expect(FOREST_NEAR_M).toBe(1440);
    expect(FOREST_DETAIL_M * FOREST_NEAR_DROP).toBeLessThan(
      FOREST_NEAR_M * FOREST_NEAR_PICK,
    );
    for (const dither of [0, 128, 255]) {
      expect(forestHandOffM(FOREST_DETAIL_M, dither)).toBeLessThan(
        forestHandOffM(FOREST_NEAR_M, dither),
      );
    }
  });

  /** Every close and mid tree of a detail forest, with its eye distance. */
  function census(
    forest: ForestRenderer,
    frame: EnuFrame,
    eye: THREE.Vector3,
    detailM = DETAIL_M,
  ) {
    const close: { d: number; handOff: number }[] = [];
    const mid: { d: number; handOff: number }[] = [];
    for (const m of meshes(forest, "near")) {
      const { tile, shape } = info(m);
      const u = forestPlacementUniform(forestTileTransform(tile, frame));
      const words = Uint32Array.from(drawnTrees(m).flat());
      for (let i = 0; i < words.length / 4; i++) {
        const d = forestTreeInFrame(words, i, u).distanceTo(eye);
        const dither = (words[i * 4 + 3]! >>> 16) & 0xff;
        const tree = { d, handOff: forestHandOffM(detailM, dither) };
        (shape === "close" ? close : mid).push(tree);
      }
    }
    return { close, mid };
  }

  // WHY: a governor rung exists to save work. On a rung whose near ring
  // lies inside the close ring, a close crown beyond a tree's near hand-off
  // is built and then collapsed to a stand-in. So the close ring is capped
  // at the rung's near ring, a `treedetail` radius too, and rung 0 gets
  // its full radius back.
  it("caps the close ring at a lower rung's near ring, and restores it", () => {
    for (const detailM of [DETAIL_M, 350]) {
      const { forest, frame } = setup(BASE, 600, undefined, {
        crowns: "detail",
        detailM,
      });
      const eye = eyeAt(frame, BASE);
      forest.setEye(eye);
      const full = census(forest, frame, eye, detailM);
      expect(full.close.some((t) => t.d > forestHandOffM(250, 255))).toBe(true);

      forest.setRung({ nearM: 250, farDensity: 1, share: 1 });
      const capped = census(forest, frame, eye, 250);
      expect(capped.close.length).toBeGreaterThan(20);
      for (const t of capped.close) {
        expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
      }
      for (const t of capped.mid) {
        expect(t.d).toBeGreaterThan(t.handOff - 1e-3);
      }

      forest.setRung({ nearM: NEAR_M, farDensity: 1, share: 1 });
      const back = census(forest, frame, eye, detailM);
      expect(back.close.length).toBe(full.close.length);
      for (const t of back.close) {
        expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
      }
    }
  });

  // WHY: the rung below the full forests is for a device that cannot hold the
  // wide ring of close-up crowns, and it promises the picture of a forest
  // asked for with the small rings. So a rung may name its own close ring;
  // without it the close crowns would go on to the edge of its near ring.
  it("draws a rung that names its close ring as a forest asked for with those rings", () => {
    const eye = eyeAt(enuFrameAt(BASE), BASE);
    const picture = (rings: {
      nearM: number;
      detailM: number;
      rung?: ForestRung;
    }) => {
      const { forest, frame } = setup(BASE, 900, undefined, {
        crowns: "detail",
        nearM: rings.nearM,
        detailM: rings.detailM,
      });
      forest.setEye(eye);
      if (rings.rung) forest.setRung(rings.rung);
      const { close } = census(forest, frame, eye);
      return {
        rings: [...forest.rings()].map(([key, r]) => `${key} ${r.join(",")}`),
        close: close.map((t) => t.d).sort((a, b) => a - b),
      };
    };
    const asked = picture({ nearM: NEAR_M, detailM: DETAIL_M });
    expect(asked.close.length).toBeGreaterThan(100);
    const rung = { nearM: NEAR_M, detailM: DETAIL_M, farDensity: 1, share: 1 };
    expect(picture({ nearM: 840, detailM: 700, rung })).toEqual(asked);
    // It caps: a forest asked for with a smaller close ring keeps that one.
    const small = picture({ nearM: 840, detailM: 120, rung });
    expect(small.close).toEqual(picture({ nearM: NEAR_M, detailM: 120 }).close);
    expect(small.rings).toEqual(asked.rings);
  });

  // WHY: the close lists are sorted from a close eye that lags the eye by
  // up to FOREST_DETAIL_STEP_M, while the near ring follows the eye. So at
  // a 250 m rung a tile the eye has just brought into the near ring can be
  // built whole, from a close eye still beyond the split radius. Going back
  // to rung 0 widens the close ring past that tile: `setRung` must split
  // it there, not only sort it, or it draws mid crowns where close-up ones
  // belong until the eye has walked a step.
  it("splits at setRung a near tile built whole from the lagging close eye", () => {
    const { forest, frame, keys } = setup(BASE, 600, undefined, {
      crowns: "detail",
    });
    const lowNearM = 250;
    const pick = lowNearM * FOREST_NEAR_PICK;
    /** The renderer's eye-to-box distance (3D) of tile `key`. */
    const distanceOf = (key: string, eye: THREE.Vector3): number => {
      const e = forestTileExtent(tileFor(key))!;
      const u = forestPlacementUniform(forestTileTransform(key, frame));
      const gap = (lo: number, hi: number, v: number) =>
        Math.max(0, lo - v, v - hi);
      return Math.hypot(
        gap(e.minX * u.w + u.x, e.maxX * u.w + u.x, eye.x),
        gap(e.minGround + u.y, e.maxTop + u.y, eye.y),
        gap(-e.maxNorth + u.z, -e.minNorth + u.z, eye.z),
      );
    };
    const step = new THREE.Vector3(FOREST_DETAIL_STEP_M - 1, 0, 0);
    const base = eyeAt(frame, BASE);
    let found: { start: THREE.Vector3; key: string } | undefined;
    for (let t = -300; t <= 300 && found === undefined; t += 0.25) {
      const start = base.clone().add(new THREE.Vector3(t, 0, 0));
      const moved = start.clone().add(step);
      const key = keys.find(
        (k) =>
          forestTileExtent(tileFor(k)) !== undefined &&
          distanceOf(k, start) > pick + 0.01 &&
          distanceOf(k, moved) < pick - 0.01,
      );
      if (key !== undefined) found = { start, key };
    }
    if (found === undefined) throw new Error("no tile at the near edge");
    const closeMeshes = () =>
      meshes(forest, "near").filter(
        (m) => info(m).tile === found.key && info(m).shape === "close",
      );

    forest.setRung({ nearM: lowNearM, farDensity: 1, share: 1 });
    // Far from every tile first: no tile stays near (or split) from the
    // eye the forest began with.
    forest.setEye(base.clone().add(new THREE.Vector3(0, 0, 5000)));
    expect(meshes(forest, "near")).toEqual([]);
    forest.setEye(found.start);
    forest.setEye(found.start.clone().add(step));
    const near = meshes(forest, "near").filter(
      (m) => info(m).tile === found.key,
    );
    expect(near.length).toBeGreaterThan(0);
    expect(closeMeshes()).toEqual([]);

    forest.setRung({ nearM: NEAR_M, farDensity: 1, share: 1 });
    expect(closeMeshes().length).toBeGreaterThan(0);
  });

  // WHY: the plain crowns are today's look and today's cost, and the
  // detail set must not change them by the way: two draws a near tile, the
  // 64- and 14-triangle crowns (192 and 42 vertices), each run's prefix over
  // the tile's own words with no copy. The vertex work is pinned too, since
  // that is the figure the detail set is compared against.
  it("keeps today's crowns at today's cost", () => {
    const { forest, frame } = setup(BASE, 300);
    forest.setEye(eyeAt(frame, BASE));
    const explicit = setup(BASE, 300, frame, { crowns: "plain" }).forest;
    explicit.setEye(eyeAt(frame, BASE));
    const near = meshes(forest, "near");
    let work = 0;
    for (const m of near) {
      const { tile, needle, shape } = info(m);
      expect(shape).toBe("plain");
      expect(vertices(m)).toBe(needle ? 42 : 192);
      expect(treeWords(m).buffer).toBe(tileFor(tile).words.buffer);
      work += m.geometry.instanceCount * (needle ? 42 : 192);
    }
    const tiles = new Set(near.map((m) => info(m).tile));
    expect(near.length).toBe(
      [...tiles].reduce((n, k) => {
        const t = tileFor(k);
        return n + (t.broadleafCount > 0 ? 1 : 0) + (t.needleCount > 0 ? 1 : 0);
      }, 0),
    );
    const stats = forest.stats();
    expect(work).toBeGreaterThan(0);
    expect(stats.nearVertices).toBe(work);
    expect(stats.nearCloseTrees).toBe(0);
    expect(explicit.stats()).toEqual(stats);
  });

  // WHY: per-ring instancing is the point of the detail set: each near
  // tree must be drawn by exactly one shape, the close one within its
  // dithered close hand-off of the eye and the mid one beyond, so a tree
  // costs the vertices of the shape it shows and nothing more.
  it("draws each near tree in exactly one shape, close within its dithered hand-off", () => {
    const today = setup(BASE, 300).forest;
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    const eye = eyeAt(frame, offset(BASE, 40, 30));
    today.setEye(eye);
    forest.setEye(eye);
    const byRun = (f: ForestRenderer) =>
      [...prefixes(f)]
        .map(([k, t]) => [k, sorted(t)] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1));
    expect(byRun(forest)).toEqual(byRun(today));
    const { close, mid } = census(forest, frame, eye);
    expect(close.length).toBeGreaterThan(20);
    expect(mid.length).toBeGreaterThan(close.length);
    for (const t of close) expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
    for (const t of mid) expect(t.d).toBeGreaterThan(t.handOff - 1e-3);

    let work = 0;
    let closeTrees = 0;
    for (const m of meshes(forest, "near")) {
      const { needle, shape } = info(m);
      expect(shape).not.toBe("plain");
      for (const name of ["position", "normal", "color"]) {
        expect(m.geometry.getAttribute(name)).toBe(
          forestCrownGeometry(needle, shape).getAttribute(name),
        );
      }
      work += m.geometry.instanceCount * vertices(m);
      if (shape === "close") closeTrees += m.geometry.instanceCount;
    }
    expect(forest.stats().nearVertices).toBe(work);
    expect(forest.stats().nearCloseTrees).toBe(closeTrees);
    expect(closeTrees).toBe(close.length);
  });

  // WHY: a hard edge at detailM would show as a ring line sweeping through
  // the wood as the eye walks; the dithered hand-off spreads the switch
  // over 0.8 to 1.2 detailM, so close and mid crowns mix in that band.
  it("spreads the switch over 0.8 to 1.2 detailM", () => {
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const { close, mid } = census(forest, frame, eye);
    const band = (t: { d: number }) =>
      t.d > 0.8 * DETAIL_M && t.d <= 1.2 * DETAIL_M;
    expect(close.some((t) => band(t) && t.d > DETAIL_M)).toBe(true);
    expect(mid.some((t) => band(t) && t.d < DETAIL_M)).toBe(true);
    for (const t of close)
      expect(t.d).toBeLessThanOrEqual(1.2 * DETAIL_M + 1e-3);
    for (const t of mid) expect(t.d).toBeGreaterThan(0.8 * DETAIL_M - 1e-3);
  });

  // WHY: the eye is an AR pose that jitters every frame; sorting the
  // lists each frame would re-upload them and could flip a tree on its
  // hand-off back and forth. They stand until the eye has moved a step.
  it("sorts again only once the eye has moved FOREST_DETAIL_STEP_M", () => {
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    const start = eyeAt(frame, BASE);
    forest.setEye(start);
    const lists = () =>
      meshes(forest, "near")
        .filter((m) => info(m).shape === "close")
        .map(
          (m) => m.geometry.getAttribute("forestTree") as THREE.BufferAttribute,
        );
    const before = lists();
    const versions = before.map((a) => a.version);
    expect(before.length).toBeGreaterThan(0);

    const small = start
      .clone()
      .add(new THREE.Vector3(FOREST_DETAIL_STEP_M - 0.5, 0, 0));
    forest.setEye(small);
    expect(lists()).toEqual(before);
    expect(lists().map((a) => a.version)).toEqual(versions);

    const far = start
      .clone()
      .add(new THREE.Vector3(FOREST_DETAIL_STEP_M + 0.5, 0, 0));
    forest.setEye(far);
    expect(lists().some((a, k) => a.version !== versions[k])).toBe(true);
    const { close, mid } = census(forest, frame, far);
    for (const t of close) expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
    for (const t of mid) expect(t.d).toBeGreaterThan(t.handOff - 1e-3);
  });

  // WHY: copying a tile's trees costs 16 B a tree twice over; only the
  // tiles that can hold a close tree (box within 1.25 detailM) are split,
  // every other near tile draws its runs as mid crowns over its own words.
  it("splits only the tiles within reach of the close ring", () => {
    const { forest, frame, keys } = setup(BASE, 600, undefined, {
      crowns: "detail",
    });
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const near = meshes(forest, "near");
    const tiles = keys
      .map((key) => ({ key, own: near.filter((m) => info(m).tile === key) }))
      .filter(({ own }) => own.length > 0);
    const seen = tiles.map(({ key, own }) => ({
      key,
      shapes: [...new Set(own.map((m) => info(m).shape))].sort(),
      sharesTileWords: own.map(
        (m) => treeWords(m).buffer === tileFor(key).words.buffer,
      ),
    }));
    const expected = tiles.map(({ key, own }) => {
      const reach = boxDistanceOf(key, frame, eye) <= DETAIL_M * 1.25;
      return {
        key,
        shapes: reach ? ["close", "mid"] : ["mid"],
        sharesTileWords: own.map(() => !reach),
      };
    });
    expect(seen).toEqual(expected);
    const split = expected.filter((t) => t.shapes.length === 2).length;
    expect(split).toBeGreaterThan(0);
    expect(expected.length - split).toBeGreaterThan(0);
  });

  // WHY: a re-anchor moves the eye's numbers, not the eye; the same spot
  // must show the same trees close after it, sorted from the new frame.
  it("shows the same trees close after a re-anchor", () => {
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    const at = offset(BASE, 25, -60);
    forest.setEye(eyeAt(frame, at));
    const closeTrees = () =>
      sorted(
        meshes(forest, "near")
          .filter((m) => info(m).shape === "close")
          .flatMap((m) => drawnTrees(m)),
      );
    const before = closeTrees();
    expect(before.length).toBeGreaterThan(0);
    const moved = enuFrameAt(offset(BASE, 2000, 2000));
    forest.setFrame(moved);
    forest.setEye(eyeAt(moved, at));
    expect(closeTrees()).toEqual(before);
  });

  /** Tile `key`'s box in `frame`: its west edge and its middle north. */
  function westEdgeOf(key: string, frame: EnuFrame) {
    const e = forestTileExtent(tileFor(key))!;
    const u = forestPlacementUniform(forestTileTransform(key, frame));
    return {
      x: e.minX * u.w + u.x,
      north: (e.minNorth + e.maxNorth) / 2 - u.z,
    };
  }
  const shapedMeshes = (forest: ForestRenderer, tile: string, shape: string) =>
    meshes(forest, "near").filter(
      (m) => info(m).tile === tile && info(m).shape === shape,
    );

  // WHY: a tile is split or joined only when the close eye moves; as the
  // eye walks up to a tile it must split in time for its trees' close
  // hand-off and stay split out to the drop radius (no flicker on the
  // edge), and after a re-anchor the next eye must sort again even when its
  // numbers in the new frame match the old close eye's.
  it("splits a tile as the eye walks up to it and joins it past the drop radius", () => {
    // A small ring: the walk crosses the same edges in fewer steps.
    const detailM = 120;
    const { forest, frame } = setup(BASE, 300, undefined, {
      crowns: "detail",
      nearM: 160,
      detailM,
    });
    const tile = forestTileKey(BASE.lat, BASE.lng);
    const edge = westEdgeOf(tile, frame);
    /** The place `d` metres west of the tile's box. */
    const at = (d: number) => frame.toLatLng({ x: edge.x - d, y: edge.north });
    const step = FOREST_DETAIL_STEP_M + 0.5;
    const pick = detailM * FOREST_NEAR_PICK;
    const drop = detailM * FOREST_NEAR_DROP;
    let current = frame;
    let split = false;
    let heldPastPick = 0;
    const visit = (d: number) => {
      const eye = eyeAt(current, at(d));
      forest.setEye(eye);
      const reach = boxDistanceOf(tile, current, eye);
      split = reach <= pick || (split && reach <= drop);
      if (split && reach > pick) heldPastPick++;
      const isSplit = shapedMeshes(forest, tile, "close").length > 0;
      expect(isSplit, `box ${reach.toFixed(1)} m away`).toBe(split);
      const { close, mid } = census(forest, current, eye, detailM);
      for (const t of close) expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
      for (const t of mid) expect(t.d).toBeGreaterThan(t.handOff - 1e-3);
    };
    let d = 1.5 * detailM;
    for (; d - step > 0.5 * detailM; d -= step) visit(d);
    visit(d);
    // Re-anchor 30 m east and step 30 m east: the eye's numbers stay put,
    // so only the re-anchor can make this step sort again.
    const numbers = eyeAt(current, at(d));
    current = enuFrameAt(frame.toLatLng({ x: 30, y: 0 }));
    forest.setFrame(current);
    d -= 30;
    expect(eyeAt(current, at(d)).distanceTo(numbers)).toBeLessThan(0.01);
    visit(d);
    const closeTrees = shapedMeshes(forest, tile, "close").reduce(
      (n, m) => n + m.geometry.instanceCount,
      0,
    );
    expect(closeTrees).toBeGreaterThan(0);
    for (; d < 1.5 * detailM; d += step) visit(d);
    expect(split).toBe(false);
    expect(heldPastPick).toBeGreaterThan(0);
  });

  // WHY: a split tile beyond 1.2 detailM holds no close tree; three's WebGL2
  // renderer reads an update range of length 0 as "to the end", so asking
  // for one would upload the whole list again at every step of the eye.
  it("uploads nothing when a list sorts to empty", () => {
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    const tile = forestTileKey(BASE.lat, BASE.lng);
    const edge = westEdgeOf(tile, frame);
    const d = 1.22 * DETAIL_M;
    forest.setEye(
      eyeAt(frame, frame.toLatLng({ x: edge.x - d, y: edge.north })),
    );
    const lists = () =>
      shapedMeshes(forest, tile, "close").map((m) => ({
        count: m.geometry.instanceCount,
        trees: m.geometry.getAttribute("forestTree"),
      }));
    const before = lists().map(({ count, trees }) => ({
      count,
      trees,
      version: (trees as THREE.BufferAttribute).version,
    }));
    expect(before.length).toBeGreaterThan(0);
    const north = edge.north + FOREST_DETAIL_STEP_M + 0.5;
    forest.setEye(eyeAt(frame, frame.toLatLng({ x: edge.x - d, y: north })));
    expect(
      lists().map(({ count, trees }) => ({
        count,
        trees,
        version: (trees as THREE.BufferAttribute).version,
      })),
    ).toEqual(before.map((b) => ({ ...b, count: 0 })));
  });

  // WHY: with a close ring of over a kilometre a step of the eye reaches
  // tens of thousands of trees, and most of them keep their crown: those of
  // a tile wholly inside the ring's band or wholly outside it, and of a run
  // whose hand-offs the step did not cross. Sorting and uploading them all
  // was a frame of its own at every few metres of walking. A step must leave
  // the lists that hold the same trees alone.
  it("uploads only the lists a step of the eye changed", () => {
    const { forest, frame } = setup(BASE, 700, undefined, {
      crowns: "detail",
      nearM: 720,
      detailM: 600,
    });
    const start = eyeAt(frame, BASE);
    forest.setEye(start);
    const owned = () =>
      meshes(forest, "near").map((m) => ({
        name: m.name,
        trees: drawnTrees(m).join(";"),
        version: (
          m.geometry.getAttribute("forestTree") as THREE.BufferAttribute
        ).version,
      }));
    const before = owned();
    forest.setEye(
      start.clone().add(new THREE.Vector3(FOREST_DETAIL_STEP_M + 0.5, 0, 0)),
    );
    const after = new Map(owned().map((l) => [l.name, l]));
    const stood = before.filter((l) => after.get(l.name)?.trees === l.trees);
    expect(stood.length).toBeGreaterThan(4);
    expect(stood.length).toBeLessThan(before.length);
    for (const l of stood) {
      expect(after.get(l.name)?.version, l.name).toBe(l.version);
    }
  });

  // WHY: in a solid wood a close ring of 1200 m has some 30 000 trees in
  // the tiles its edge crosses. Sorting them all in the frame the eye takes
  // its step in made that one frame long on a phone, every few metres of a
  // walk. A frame may sort so many trees and no more; the tiles left over
  // come first in the next frames, and no tree is ever missing meanwhile.
  it("spreads a large sort over frames, and ends at the exact lists", () => {
    const frame = enuFrameAt(BASE);
    const keys = forestTilesAround(BASE, 1000);
    const forest = createForestRenderer({
      parent: new THREE.Scene(),
      frame,
      crowns: "detail",
      detailM: 600,
      nearM: 720,
    });
    for (const key of keys) forest.addTile(tileFor(key, 60));
    const start = eyeAt(frame, BASE);
    forest.setEye(start);
    const total = trees(forest);
    const tileTrees = Math.max(...keys.map((k) => treeCount(tileFor(k, 60))));
    const eye = start.clone().add(new THREE.Vector3(12, 0, 0));
    let sortedFrames = 0;
    for (let frames = 0; frames < 12; frames++) {
      const sorted = treesSortedBy(forest, () => forest.setEye(eye));
      expect(sorted).toBeLessThan(FOREST_SORT_TREES + tileTrees);
      expect(trees(forest)).toBe(total);
      if (sorted > 0) sortedFrames++;
    }
    expect(sortedFrames).toBeGreaterThan(1);
    const { close, mid } = census(forest, frame, eye, 600);
    expect(close.length).toBeGreaterThan(FOREST_SORT_TREES / 2);
    expectExact({ close, mid });

    // A jump past the hand-off's own spread is sorted whole: the frames
    // after it may never come, and whole tiles would wear the wrong crown.
    const far = start.clone().add(new THREE.Vector3(0, 0, 400));
    forest.setEye(far);
    expectExact(census(forest, frame, far, 600));
  });

  // WHY: a page that draws on demand draws no frame after the camera stopped
  // unless something asks for one. The tiles a large sort left over would
  // then keep the crowns of the old eye on screen until the next drag, so
  // the renderer has to say that it is not done, and to stop saying so.
  it("says while tiles still wait to be sorted, and stops once the lists are exact", () => {
    const frame = enuFrameAt(BASE);
    const forest = createForestRenderer({
      parent: new THREE.Scene(),
      frame,
      crowns: "detail",
      detailM: 600,
      nearM: 720,
    });
    for (const key of forestTilesAround(BASE, 1000)) {
      forest.addTile(tileFor(key, 60));
    }
    const start = eyeAt(frame, BASE);
    expect(forest.setEye(start), "the first eye is sorted whole").toBe(false);
    const eye = start.clone().add(new THREE.Vector3(12, 0, 0));
    expect(forest.setEye(eye)).toBe(true);
    let frames = 1;
    while (forest.setEye(eye)) {
      frames++;
      expect(frames).toBeLessThan(12);
    }
    expectExact(census(forest, frame, eye, 600));
    expect(forest.setEye(eye)).toBe(false);
  });

  // WHY: while the camera moves, every step lists all tiles again and the
  // budget covers only some of them. If each step began with the same tiles,
  // the last ones would keep the crowns of where the drag began, and a long
  // drag would show plain crowns right beside the eye.
  it("lets no tile wait for ever while the eye keeps moving", () => {
    const frame = enuFrameAt(BASE);
    const forest = createForestRenderer({
      parent: new THREE.Scene(),
      frame,
      crowns: "detail",
      detailM: 600,
      nearM: 720,
    });
    for (const key of forestTilesAround(BASE, 1200)) {
      forest.addTile(tileFor(key, 60));
    }
    const eye = eyeAt(frame, BASE);
    forest.setEye(eye);
    const stepM = FOREST_DETAIL_STEP_M + 0.1;
    const steps = 60;
    let left = 0;
    for (let i = 0; i < steps; i++) {
      eye.x += stepM;
      if (forest.setEye(eye)) left++;
    }
    expect(left, "the budget is too small for a step").toBe(steps);
    const { close, mid } = census(forest, frame, eye, 600);
    const lagM = Math.max(
      ...close.map((t) => t.d - t.handOff),
      ...mid.map((t) => t.handOff - t.d),
    );
    // Within ten steps of the eye, after sixty.
    expect(lagM).toBeLessThan(10 * stepM);
  });

  // WHY: a tile that wears one crown throughout keeps its lists while the
  // eye moves. A rung that draws fewer trees in the same rings changes how
  // many of them belong in the lists; kept, they would go on drawing every
  // tree, and the step down would buy nothing in the tiles near the eye.
  it("sorts a tile of one crown again when a rung draws fewer of its trees", () => {
    const rung = { nearM: 720, farDensity: 1, share: 0.5 };
    const counts = (thinFirst: boolean) => {
      const frame = enuFrameAt(BASE);
      const forest = createForestRenderer({
        parent: new THREE.Scene(),
        frame,
        crowns: "detail",
        detailM: 600,
        nearM: 720,
      });
      if (thinFirst) forest.setRung(rung);
      for (const key of forestTilesAround(BASE, 700)) {
        forest.addTile(tileFor(key));
      }
      forest.setEye(eyeAt(frame, BASE));
      if (!thinFirst) forest.setRung(rung);
      return meshes(forest, "near")
        .map((m) => `${m.name}: ${m.geometry.instanceCount}`)
        .sort();
    };
    expect(counts(false)).toEqual(counts(true));
  });

  // WHY: three sends a new buffer whole and leaves the waiting range on it,
  // which the next step would join to its own: the first step of a drag
  // would send every list again, whole. Run through three's own upload code,
  // since its handling of the ranges is what the renderer relies on.
  it("sends only the changed records after a buffer's first, whole upload", () => {
    const { forest, frame } = setup(BASE, 700, undefined, {
      crowns: "detail",
      nearM: 720,
      detailM: 600,
    });
    const start = eyeAt(frame, BASE);
    forest.setEye(start);
    let sentWords = 0;
    const gl = {
      UNSIGNED_INT: 1,
      createBuffer: () => ({}),
      bindBuffer: () => undefined,
      bufferData: (_target: number, array: Uint32Array) => {
        sentWords += array.length;
      },
      bufferSubData: (...args: [number, number, Uint32Array, number, number]) =>
        (sentWords += args[4]),
    };
    const gpu = new WebGLAttributes(gl as unknown as WebGL2RenderingContext);
    const send = (): number => {
      sentWords = 0;
      for (const mesh of meshes(forest, "near")) {
        gpu.update(mesh.geometry.getAttribute("forestTree"), 0);
      }
      return sentWords;
    };
    const whole = send();
    expect(whole).toBeGreaterThan(0);
    forest.setEye(
      start.clone().add(new THREE.Vector3(FOREST_DETAIL_STEP_M + 0.5, 0, 0)),
    );
    const changed = meshes(forest, "near").reduce((sum, mesh) => {
      const { updateRanges: ranges } = mesh.geometry.getAttribute(
        "forestTree",
      ) as THREE.BufferAttribute;
      return sum + ranges.reduce((n, r) => n + r.count, 0);
    }, 0);
    expect(changed).toBeLessThan(whole / 4);
    expect(send()).toBe(changed);
  });

  /** Every close tree is within its hand-off and every mid tree beyond it. */
  function expectExact({ close, mid }: ReturnType<typeof census>): void {
    for (const t of close) expect(t.d).toBeLessThanOrEqual(t.handOff + 1e-3);
    for (const t of mid) expect(t.d).toBeGreaterThan(t.handOff - 1e-3);
  }

  /** The trees of the tiles whose near lists `step` wrote again. */
  function treesSortedBy(forest: ForestRenderer, step: () => void): number {
    const lists = () =>
      meshes(forest, "near").map((m) => ({
        name: m.name,
        tile: info(m).tile,
        version: (
          m.geometry.getAttribute("forestTree") as THREE.BufferAttribute
        ).version,
      }));
    const before = new Map(lists().map((l) => [l.name, l.version]));
    step();
    const touched = new Set(
      lists()
        .filter((l) => before.get(l.name) !== l.version)
        .map((l) => l.tile),
    );
    return [...touched].reduce((n, k) => n + treeCount(tileFor(k, 60)), 0);
  }

  /** The trees the near draws hold. */
  function trees(forest: ForestRenderer): number {
    return meshes(forest, "near").reduce(
      (n, m) => n + m.geometry.instanceCount,
      0,
    );
  }

  // WHY: the detail crowns are shared by every split tile like today's;
  // disposing the forest must free the owned lists and never the crowns.
  it("frees its own lists, never the shared detail crowns", () => {
    const { forest, frame } = setup(BASE, 300, undefined, { crowns: "detail" });
    forest.setEye(eyeAt(frame, BASE));
    const own = meshes(forest, "near");
    const spies = own.map((m) =>
      vi.spyOn(m.geometry, "dispose").mockImplementation(function (
        this: THREE.BufferGeometry,
      ) {
        expect(this.getAttribute("position")).toBeUndefined();
        expect(this.getAttribute("normal")).toBeUndefined();
      }),
    );
    const crowns = (["mid", "close"] as const).flatMap((shape) =>
      [false, true].map((needle) =>
        vi.spyOn(forestCrownGeometry(needle, shape), "dispose"),
      ),
    );
    forest.dispose();
    for (const s of spies) expect(s).toHaveBeenCalled();
    for (const c of crowns) expect(c).not.toHaveBeenCalled();
  });
});

describe("the stand-ins' far edge", () => {
  // WHY THIS TEST MATTERS. The tiles are asked for around the camera's
  // target, the stand-ins end at a distance from its eye. With one radius for
  // both, zooming out past it emptied every held tile: a wood ended in a hard
  // line across the ground and then went altogether.
  it("draws the held woods for an eye 2.8 km from the target", () => {
    // 40 degrees down onto the target, the app's usual tilt.
    const back = 2800 * Math.cos((40 * Math.PI) / 180);
    const up = 2800 * Math.sin((40 * Math.PI) / 180);
    const { forest, frame, keys } = setup(BASE, 600);
    const eye = eyeAt(frame, offset(BASE, -back, 0));
    eye.y = GROUND_M + up;
    forest.setEye(eye);
    const held = keys.reduce((sum, key) => sum + treeCount(tileFor(key)), 0);
    expect(held).toBeGreaterThan(0);
    expect(forest.stats().standInsDrawn).toBe(held);
    forest.dispose();
  });

  // WHY: a smaller edge must still cut, at the same distance in the counts
  // and in the uniform the shader reads, or a comparison of two edges on a
  // phone would count trees it does not see.
  it("cuts the stand-ins at the edge it was given", () => {
    const { forest, frame, keys } = setup(BASE, 600, undefined, {
      farM: FOREST_FAR_M,
    });
    const eye = eyeAt(frame, offset(BASE, -FOREST_FAR_M, 0));
    forest.setEye(eye);
    let within = 0;
    for (const key of keys) {
      const { words } = tileFor(key);
      const placement = forestPlacementUniform(forestTileTransform(key, frame));
      for (let i = 0; i < words.length / FOREST_TREE_WORDS; i++) {
        const foot = forestTreeInFrame(words, i, placement);
        if (foot.distanceTo(eye) <= FOREST_FAR_M) within++;
      }
    }
    const drawn = forest.stats().standInsDrawn;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBe(within);
    forest.dispose();
  });

  it("reaches past the tile radius by default", () => {
    expect(FOREST_DRAW_M).toBeGreaterThan(FOREST_FAR_M);
  });
});
