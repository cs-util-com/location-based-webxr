import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { LifeModel } from "./life-model.js";
import {
  LifeShadows,
  LifeSwarm,
  pickOne,
  type LifeCopy,
} from "./life-swarm.js";

const model: LifeModel = {
  name: "test",
  shapes: [
    (kit) =>
      void kit.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], { rgb: 0 }),
  ],
  reachM: 10,
  movesM: 10,
  most: 2,
};
const copy: LifeCopy = {
  ...{ x: 1, y: 2, z: 3, heading: 0.5 },
  colours: [0xff8000, 0x0000ff],
};
const numbers = (mesh: THREE.Mesh, name: string): number[] => [
  ...mesh.geometry.getAttribute(name).array,
];

describe("LifeSwarm", () => {
  // Why this test matters: the buffers have a fixed length, and writing over
  // the end is silent in a typed array while the count goes on.
  it("takes as many as it has room for and says so", () => {
    const swarm = new LifeSwarm(model, new THREE.MeshBasicMaterial());
    expect([1, 2, 3].map(() => swarm.add(copy))).toEqual([true, true, false]);
    expect(swarm.count).toBe(2);
    expect(swarm.triangles).toBe(2);
    swarm.flush();
    expect(swarm.mesh.visible).toBe(true);
    swarm.clear();
    swarm.flush();
    // AN EMPTY SWARM IS NO DRAW CALL.
    expect(swarm.mesh.visible).toBe(false);
  });

  // Why this test matters: the shader reads these places by number only.
  it("writes place, colours and what rides in their fourth byte", () => {
    const swarm = new LifeSwarm(model, new THREE.MeshBasicMaterial());
    swarm.add({ ...copy, seen: 0.5, beat: 0, shape: 1, phase: 1e6 });
    expect(numbers(swarm.mesh, "iPlace").slice(0, 4)).toEqual([1, 2, 3, 0.5]);
    expect(numbers(swarm.mesh, "iFirst").slice(0, 4)).toEqual([
      255, 128, 0, 128,
    ]);
    expect(numbers(swarm.mesh, "iSecond").slice(0, 4)).toEqual([0, 0, 255, 0]);
    // Missing colours are the first one, and the shape is a third of 255.
    expect(numbers(swarm.mesh, "iThird").slice(0, 4)).toEqual([
      255, 128, 0, 85,
    ]);
    const phase = numbers(swarm.mesh, "iPose")[2]!;
    expect(phase).toBeLessThan(100 * 2 * Math.PI);
    expect(Math.sin(phase)).toBeCloseTo(Math.sin(1e6), 3);
  });
});

describe("LifeShadows", () => {
  // Why this test matters: a copy half its size with a full shadow floats.
  it("scales the shadow with the copy and fades with it", () => {
    const shadows = new LifeShadows(new THREE.MeshBasicMaterial());
    shadows.add(
      { ...copy, scale: 2, seen: 0.25 },
      { halfWidthM: 1, halfLengthM: 2, heightM: 3 },
    );
    expect(numbers(shadows.mesh, "iSize").slice(0, 4)).toEqual([2, 4, 6, 0.25]);
    expect(shadows.count).toBe(1);
    shadows.clear();
    shadows.flush();
    expect(shadows.mesh.visible).toBe(false);
  });
});

describe("pickOne", () => {
  // Why this test matters: a pigeon must not change its colour between visits.
  it("is the same for the same seed and reaches all", () => {
    const list = ["a", "b", "c"];
    const picks = Array.from({ length: 60 }, (_, seed) => pickOne(list, seed));
    expect(new Set(picks).size).toBe(3);
    expect(picks).toEqual(
      Array.from({ length: 60 }, (_, seed) => pickOne(list, seed)),
    );
  });
});
