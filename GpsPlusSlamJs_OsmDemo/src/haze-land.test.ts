import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createHazeLand, valleyFloor } from "./haze-land.js";

const decode = (data: Uint16Array, i: number) =>
  THREE.DataUtils.fromHalfFloat(data[i]!);

describe("valleyFloor", () => {
  // WHY THIS TEST MATTERS. The fog lies on this floor. One that rose with a
  // hill would lift the fog over its top, where it has to stand out.
  it("stays in the valley under a hill and on the land where it is level", () => {
    const n = 41;
    const hill = Float32Array.from({ length: n * n }, (_, i) => {
      const x = (i % n) - 20;
      const y = Math.floor(i / n) - 20;
      return 100 + Math.max(0, 200 - 50 * Math.hypot(x, y));
    });
    const floor = valleyFloor(hill, n, 5);
    expect(floor[20 * n + 20]).toBeLessThan(140);
    expect(floor[2 * n + 2]).toBeCloseTo(100, 3);
    const flat = new Float32Array(n * n).fill(7);
    for (const v of valleyFloor(flat, n, 5)) expect(v).toBeCloseTo(7, 4);
  });
});

describe("createHazeLand", () => {
  const read = (land: ReturnType<typeof createHazeLand>, frames = 200) => {
    for (let i = 0; i < frames; i++) land.follow({ x: 0, z: 0 }, height);
  };
  let height: (x: number, z: number) => number | undefined;

  // WHY THIS TEST MATTERS. The heights arrive tile by tile. Before any is
  // there the haze must not lie on made-up land, and a hole must take the land
  // beside it, not 0 m, which is a pit in the mountains.
  it("is off until heights are there and fills what is missing", () => {
    const land = createHazeLand();
    height = () => undefined;
    read(land);
    expect(land.uniforms.hazeLandSquare.value.w).toBe(0);
    height = (x) => (x > 0 ? undefined : 500);
    land.changed();
    read(land);
    expect(land.uniforms.hazeLandSquare.value.w).toBe(1);
    const { data } = land.uniforms.hazeLand.value.image as {
      data: Uint16Array;
    };
    for (let i = 0; i < data.length; i += 4) {
      expect(decode(data, i)).toBeCloseTo(500, 0);
    }
    land.dispose();
  });

  // WHY: reading the land costs time in every frame it runs; a view at rest
  // must not go on with it.
  it("reads the land once until it changes", () => {
    const land = createHazeLand();
    let asked = 0;
    height = () => {
      asked += 1;
      return 0;
    };
    read(land);
    const once = asked;
    expect(once).toBeGreaterThan(0);
    read(land);
    expect(asked).toBe(once);
    land.changed();
    read(land);
    expect(asked).toBe(2 * once);
    land.dispose();
  });
});
