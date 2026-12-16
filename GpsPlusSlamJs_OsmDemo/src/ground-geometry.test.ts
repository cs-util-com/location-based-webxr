/**
 * WHY THESE TESTS MATTER. The ground's mesh is written straight from the height
 * grid, with its own index, normals and bounding sphere instead of three's.
 * Each of those can be wrong without an error: a swapped row order mirrors the
 * terrain north to south, a wrong normal lights a slope from the wrong side,
 * and a stale bounding sphere makes a slope far out neither drawn nor
 * clickable. three's own functions are the reference wherever it has one.
 */

import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  gridOffsets,
  heightfieldFrom,
  outerPoints,
  TERRAIN_EXTENT_M,
  TERRAIN_SPACING_M,
  withOuterHeights,
  type Heightfield,
  type HeightfieldData,
} from "osm-h3";

import { groundGeometryFor } from "./ground-geometry.js";

/** Rolling ground with a different value at every post, on a moved window. */
function nearField(side = 11, extentM = 60): HeightfieldData {
  const heights = Float32Array.from({ length: side * side }, (_, i) => {
    const col = i % side;
    const row = Math.floor(i / side);
    return 200 + Math.sin(col * 0.9) * 8 + Math.cos(row * 0.7 + col) * 6 + row;
  });
  return {
    heights,
    side,
    extentM,
    centreEnu: { x: 137, y: -412 },
    datum: 205,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 30,
    nearReliefM: 30,
  };
}

/** The same ground with a coarse ring that climbs steeply to the east. */
function ringedField(): Heightfield {
  const near = nearField();
  const ring = { extentM: 156, spacingM: 24 };
  return heightfieldFrom(
    withOuterHeights(
      near,
      ring,
      outerPoints(near, ring).map(({ x }, i) => 200 + x * 0.9 + (i % 7)),
    ),
  );
}

const positionsOf = (geometry: THREE.BufferGeometry): THREE.BufferAttribute =>
  geometry.getAttribute("position") as THREE.BufferAttribute;

/** The mesh as the view places it: lying down, at the window's centre. */
function placed(field: Heightfield): THREE.Mesh {
  const mesh = new THREE.Mesh(
    groundGeometryFor(field),
    new THREE.MeshBasicMaterial(),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(field.centreEnu.x, 0, -field.centreEnu.y);
  mesh.updateMatrixWorld(true);
  return mesh;
}

describe("groundGeometryFor", () => {
  it.each([
    ["one spacing", heightfieldFrom(nearField())],
    ["a coarse ring", ringedField()],
  ])("puts one vertex on every post of a grid with %s", (_name, field) => {
    // Why: buildings, roads and plates stand on `heightAt`. They touch the
    // drawn ground only if each vertex has exactly the height read there.
    const position = positionsOf(groundGeometryFor(field));
    const lines = gridOffsets(field);

    expect(position.count).toBe(field.side ** 2);
    for (let i = 0; i < position.count; i++) {
      const x = lines[i % field.side]!;
      const y = lines[field.side - 1 - Math.floor(i / field.side)]!;
      expect(position.getX(i)).toBeCloseTo(x, 4);
      expect(position.getY(i)).toBeCloseTo(y, 4);
      expect(position.getZ(i)).toBeCloseTo(
        field.heightAt({ x: x + field.centreEnu.x, y: y + field.centreEnu.y }),
        3,
      );
    }
  });

  it("numbers its triangles as three's plane does", () => {
    // Why: the height field splits every square along that plane's diagonal. A
    // different split puts roads under the ground wherever it twists.
    const field = heightfieldFrom(nearField());
    const plane = new THREE.PlaneGeometry(120, 120, 10, 10);

    expect([...groundGeometryFor(field).getIndex()!.array]).toEqual([
      ...plane.getIndex()!.array,
    ]);
  });

  it.each([
    ["one spacing", heightfieldFrom(nearField())],
    ["a coarse ring", ringedField()],
  ])("lights a grid with %s as three's own normals do", (_name, field) => {
    // Why: the normals are read from the neighbouring heights because three's
    // walk over every triangle costs a visible hitch on the large grid. The
    // faster way must not change how the ground looks, at the edge included.
    const geometry = groundGeometryFor(field);
    const own = geometry.getAttribute("normal").clone();
    geometry.computeVertexNormals();
    const reference = geometry.getAttribute("normal");

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    let worstDeg = 0;
    for (let i = 0; i < own.count; i++) {
      a.fromBufferAttribute(own, i);
      b.fromBufferAttribute(reference, i);
      worstDeg = Math.max(worstDeg, (a.angleTo(b) * 180) / Math.PI);
    }
    expect(worstDeg).toBeLessThan(0.1);
  });

  it("is hit by a click on a slope of the coarse ring", () => {
    // Why: a click on the ground picks a destination, and three skips a mesh
    // whose bounding sphere the ray misses. The sphere must hold the climb.
    const field = ringedField();
    const mesh = placed(field);
    const at = { x: field.centreEnu.x + 140, y: field.centreEnu.y + 31 };
    const target = new THREE.Vector3(at.x, field.heightAt(at), -at.y);
    const eye = target.clone().add(new THREE.Vector3(-80, 120, 40));
    const ray = new THREE.Raycaster(eye, target.clone().sub(eye).normalize());

    expect(ray.intersectObject(mesh)[0]?.point.distanceTo(target)).toBeLessThan(
      0.01,
    );
  });

  it("holds every vertex in its sphere after a hill replaces flat ground", () => {
    // Why: three computes the sphere once and keeps it. Left from the flat
    // ground it would cut off a hill at the edge of the view.
    const geometry = groundGeometryFor(heightfieldFrom(nearField()));
    const steep = nearField();
    const raised = heightfieldFrom({
      ...steep,
      heights: steep.heights.map((h, i) => (i < 11 ? h + 900 : h)),
    });
    expect(groundGeometryFor(raised, geometry)).toBe(geometry);

    const sphere = geometry.boundingSphere!;
    const p = new THREE.Vector3();
    for (let i = 0; i < positionsOf(geometry).count; i++) {
      p.fromBufferAttribute(positionsOf(geometry), i);
      expect(p.distanceTo(sphere.center)).toBeLessThanOrEqual(
        sphere.radius + 1e-3,
      );
    }
  });

  it("writes into the buffers it has while the number of posts stays", () => {
    // Why: three keys its GPU buffers off the attribute object. A replaced
    // attribute of a kept geometry is never freed, on every position change.
    const geometry = groundGeometryFor(heightfieldFrom(nearField()));
    const position = positionsOf(geometry);
    const before = position.version;
    const moved = nearField();
    const next = groundGeometryFor(
      heightfieldFrom({ ...moved, heights: moved.heights.map((h) => h * 2) }),
      geometry,
    );

    expect(next).toBe(geometry);
    expect(positionsOf(next)).toBe(position);
    expect(position.version).toBeGreaterThan(before);
  });

  it("frees the old geometry when the grid gets another number of posts", () => {
    // Why: the ring arrives and goes with the place. Each change that kept the
    // old buffers would leave several megabytes on the graphics card.
    const geometry = groundGeometryFor(heightfieldFrom(nearField()));
    const freed = vi.fn();
    geometry.addEventListener("dispose", freed);

    const next = groundGeometryFor(ringedField(), geometry);

    expect(next).not.toBe(geometry);
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no field", undefined],
    [
      "a field without data",
      heightfieldFrom({
        ...nearField(),
        heights: new Float32Array(0),
        side: 0,
        hasData: false,
      }),
    ],
  ])("draws flat ground over the near reach for %s", (_name, field) => {
    // Why: after a failed height load the user must still stand on something,
    // as large as the ground of a load that worked.
    const geometry = groundGeometryFor(field);
    const position = positionsOf(geometry);
    const side = (TERRAIN_EXTENT_M * 2) / TERRAIN_SPACING_M + 1;

    expect(position.count).toBe(side * side);
    expect(position.getX(0)).toBe(-TERRAIN_EXTENT_M);
    expect(position.getX(position.count - 1)).toBe(TERRAIN_EXTENT_M);
    const { array } = position;
    expect(array.every((v, i) => i % 3 !== 2 || v === 0)).toBe(true);
    const normal = geometry.getAttribute("normal");
    expect([normal.getX(7), normal.getY(7), normal.getZ(7)]).toEqual([0, 0, 1]);
  });
});
