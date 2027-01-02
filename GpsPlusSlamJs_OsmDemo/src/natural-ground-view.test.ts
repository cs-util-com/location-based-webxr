import type { Heightfield } from "osm-h3";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { groundGeometryFor } from "./ground-geometry.js";
import { naturalGroundOf, writeHollows } from "./natural-ground-view.js";

const sun = { value: new THREE.Vector3(0, 1, 0) };

/** A slope with one dip in its north-east, posts from south to north. */
function field(datum = 0): Heightfield {
  const side = 21;
  const heights = new Float32Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const far = Math.hypot(row - 14, col - 14);
      heights[row * side + col] = 500 + Math.min(0, far * far - 16) / 10;
    }
  }
  return {
    side,
    extentM: 160,
    heights,
    datum,
    hasData: true,
    centreEnu: { x: 0, y: 0 },
  } as unknown as Heightfield;
}

describe("writeHollows", () => {
  // Why this test matters: the mesh has its rows from the north and the field
  // from the south. Mixed up, the lush grass lies on the far side of a hill.
  it("marks the dip where the mesh has it", () => {
    const mesh = groundGeometryFor(field());
    writeHollows(field(), mesh);
    const hollow = mesh.getAttribute("groundHollow");
    const position = mesh.getAttribute("position");
    let deepest = 0;
    for (let i = 1; i < hollow.count; i++) {
      if (hollow.getX(i) > hollow.getX(deepest)) deepest = i;
    }
    expect(hollow.getX(deepest)).toBeGreaterThan(0.2);
    // Metres east and north of the middle, 16 m a post.
    expect(Math.abs(position.getX(deepest) - 64)).toBeLessThanOrEqual(16);
    expect(Math.abs(position.getY(deepest) - 64)).toBeLessThanOrEqual(16);
  });

  // Why this test matters: flat ground after an outage of the heights must not
  // keep the hollows of the hills that were there before.
  it("takes them away with the heights", () => {
    const mesh = groundGeometryFor(field());
    writeHollows(field(), mesh);
    writeHollows(undefined, mesh);
    expect(mesh.hasAttribute("groundHollow")).toBe(false);
  });
});

describe("naturalGroundOf", () => {
  // Why this test matters: the other grounds must cost nothing, and a ground
  // picked later must stand on the heights and at the place the page has.
  it("is made when first drawn, with what it was told before", () => {
    const view = naturalGroundOf(sun);
    const mesh = groundGeometryFor(field(450));
    view.setOrigin({ lat: 25, lng: 5 });
    view.setGround(field(450), mesh);
    expect(mesh.hasAttribute("groundHollow")).toBe(false);
    const ground = view.drawn();
    expect(mesh.hasAttribute("groundHollow")).toBe(true);
    const climate = ground.uniforms["groundClimate"]!.value as THREE.Vector3;
    expect(climate.x).toBeGreaterThan(0.9);
    expect(climate.z).toBe(450);
    expect(view.drawn()).toBe(ground);
    view.setGround(undefined, mesh);
    expect(climate.z).toBe(0);
    view.dispose();
  });
});
