/**
 * The grid walk against three's own raycast, which tests every triangle.
 *
 * Why these tests matter: a click on the ground picks where the agent goes. A
 * walk that skips a square, or stops at a hill behind the first one, sends it
 * to a wrong place without any error, and only for some angles of the camera.
 */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  heightfieldFrom,
  outerPoints,
  withOuterHeights,
  type Heightfield,
} from "osm-h3";

import { groundGeometryFor } from "./ground-geometry.js";
import { raycastGround } from "./ground-raycast.js";

/** The same numbers on every run, so a failure can be looked at again. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

const FINE_M = 60;
const REACH_M = 156;

/** Rough random ground: a fine middle and a coarse ring around it. */
function roughField(random: () => number): Heightfield {
  const side = 11;
  const near = {
    heights: Float32Array.from({ length: side * side }, () => random() * 40),
    side,
    extentM: FINE_M,
    centreEnu: { x: 137, y: -412 },
    datum: 20,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 40,
    nearReliefM: 40,
  };
  const ring = { extentM: REACH_M, spacingM: 24 };
  return heightfieldFrom(
    withOuterHeights(
      near,
      ring,
      outerPoints(near, ring).map(() => random() * 80),
    ),
  );
}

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

function firstHit(
  mesh: THREE.Mesh,
  ray: THREE.Raycaster,
): THREE.Intersection | undefined {
  const hits: THREE.Intersection[] = [];
  raycastGround(mesh, ray, hits);
  expect(hits.length).toBeLessThanOrEqual(1);
  return hits[0];
}

describe("raycastGround", () => {
  it("finds the first hit three finds, from any side and at any angle", () => {
    const random = randomFrom(7);
    const between = (low: number, high: number): number =>
      low + random() * (high - low);
    let hits = 0;
    let misses = 0;
    let inRing = 0;
    for (let terrain = 0; terrain < 12; terrain += 1) {
      const mesh = placed(roughField(random));
      const { x, z } = mesh.position;
      for (let i = 0; i < 250; i += 1) {
        // From among the hills to high above, also from outside the ground.
        const eye = new THREE.Vector3(
          x + between(-300, 300),
          between(-30, 200),
          z + between(-300, 300),
        );
        const aim = new THREE.Vector3(
          x + between(-200, 200),
          between(-20, 60),
          z + between(-200, 200),
        );
        const ray = new THREE.Raycaster(eye, aim.sub(eye).normalize());
        const wanted = ray.intersectObject(mesh)[0];
        const found = firstHit(mesh, ray);
        expect(found === undefined).toBe(wanted === undefined);
        if (found === undefined || wanted === undefined) {
          misses += 1;
          continue;
        }
        hits += 1;
        const { point } = wanted;
        if (Math.max(Math.abs(point.x - x), Math.abs(point.z - z)) > FINE_M) {
          inRing += 1;
        }
        expect(found.point.distanceTo(point)).toBeLessThan(1e-6);
        expect(found.distance).toBeCloseTo(wanted.distance, 6);
        expect(found.faceIndex).toBe(wanted.faceIndex);
        expect(found.object).toBe(mesh);
      }
    }
    // Both answers and both spacings were really compared.
    expect(hits).toBeGreaterThan(500);
    expect(misses).toBeGreaterThan(300);
    expect(inRing).toBeGreaterThan(200);
  });

  it("hits the ground straight below, on a post and along a grid line", () => {
    // Why: a ray that never crosses a line of one direction divides by 0.
    const field = roughField(randomFrom(3));
    const mesh = placed(field);
    const { x, z } = mesh.position;
    const down = new THREE.Vector3(0, -1, 0);
    for (const [dx, dz] of [
      [0, 0],
      [5, 7],
      [-REACH_M, -REACH_M],
      [REACH_M, REACH_M],
    ] as const) {
      const eye = new THREE.Vector3(x + dx, 300, z + dz);
      const hit = firstHit(mesh, new THREE.Raycaster(eye, down));
      const height = field.heightAt({ x: eye.x, y: -eye.z });
      expect(hit?.point.y).toBeCloseTo(height, 3);
    }
    const along = new THREE.Vector3(1, -0.4, 0).normalize();
    const ray = new THREE.Raycaster(new THREE.Vector3(x - 150, 120, z), along);
    const wanted = ray.intersectObject(mesh)[0]!;
    expect(firstHit(mesh, ray)?.point.distanceTo(wanted.point)).toBeLessThan(
      1e-6,
    );
  });

  it("keeps to the ray's own range", () => {
    // Why: three filters by `near` and `far`; a hit outside them would let the
    // ground answer for something the caller cut off.
    const mesh = placed(roughField(randomFrom(5)));
    const { x, z } = mesh.position;
    const eye = new THREE.Vector3(x + 5, 300, z + 7);
    const down = new THREE.Vector3(0, -1, 0);
    expect(firstHit(mesh, new THREE.Raycaster(eye, down, 0, 100))).toBe(
      undefined,
    );
    expect(firstHit(mesh, new THREE.Raycaster(eye, down, 400))).toBe(undefined);
  });
});
