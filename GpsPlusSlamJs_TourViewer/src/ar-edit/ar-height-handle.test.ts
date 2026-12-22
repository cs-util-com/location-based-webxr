/**
 * Why these tests matter: the arrow is the only sign that an item can be
 * lifted, and the line the only one that tells how high it hangs. An arrow
 * left behind after the item was let go would offer what does nothing.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createHeightHandle } from "./ar-height-handle.js";

const FRAME = {
  at: { x: 1, y: 1.2, z: -3 },
  ground: { x: 0, y: 0.5, z: -3 },
  baseY: 1.7,
  metresPerPx: 0.004,
  spritePerPx: 0.001,
  held: false,
};

describe("createHeightHandle", () => {
  it("draws the arrow at its size on the screen, larger while held", () => {
    const handle = createHeightHandle(new THREE.Scene(), new THREE.Texture());
    handle.update(FRAME);
    const { arrow } = handle.parts;
    expect(arrow.visible).toBe(true);
    expect(arrow.position.toArray()).toEqual([1, 1.2, -3]);
    expect(arrow.scale.y).toBeCloseTo(0.064);
    expect(arrow.material.sizeAttenuation).toBe(false);
    handle.update({ ...FRAME, held: true });
    expect(arrow.scale.y).toBeGreaterThan(0.07);
  });

  it("draws the line from the ground to the item in the air, and none on the ground", () => {
    const handle = createHeightHandle(new THREE.Scene(), new THREE.Texture());
    const { line } = handle.parts;
    handle.update(FRAME);
    expect(line.visible).toBe(true);
    expect(line.position.y).toBe(0.5);
    expect(line.scale.y).toBeCloseTo(1.2);
    // Three CSS pixels wide on any screen.
    expect(line.scale.x).toBeCloseTo(0.012);
    handle.update({ ...FRAME, baseY: 0.5 });
    expect(line.visible).toBe(false);
  });

  it("hides with no item, hides the arrow behind the viewer, and leaves the scene", () => {
    const scene = new THREE.Scene();
    const handle = createHeightHandle(scene, new THREE.Texture());
    handle.update(FRAME);
    handle.update({ ...FRAME, at: null });
    expect(handle.parts.arrow.visible).toBe(false);
    expect(handle.parts.line.visible).toBe(true);
    handle.update(null);
    expect(handle.parts.line.visible).toBe(false);
    handle.dispose();
    expect(scene.children).toEqual([]);
  });
});
