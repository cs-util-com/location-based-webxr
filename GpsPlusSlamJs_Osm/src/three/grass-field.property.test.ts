import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GRASS_PERIOD_M, GrassField, GRASS_RINGS } from "./grass-field.js";

const metres = fc.double({ min: -2e7, max: 2e7, noNaN: true });

describe("GrassField.setOffset, for any place on the Earth", () => {
  // Why this test matters: the shader counts the cards from this offset in
  // floats. A negative or a large one moves the tufts or makes them tremble.
  it("stays within one period and names the same tuft", () => {
    const field = new GrassField(new THREE.Group());
    fc.assert(
      fc.property(metres, metres, fc.nat(50), (east, north, k) => {
        field.setOffset(east, north);
        const first = field.uniforms.grassOffset.value.clone();
        for (const v of first.toArray()) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(GRASS_PERIOD_M + 1e-6);
        }
        // Moved by whole periods nothing changes, for every ring.
        field.setOffset(east + k * GRASS_PERIOD_M, north);
        const off = Math.abs(field.uniforms.grassOffset.value.x - first.x);
        expect(Math.min(off, GRASS_PERIOD_M - off)).toBeLessThan(
          GRASS_RINGS[0]!.stepM / 100,
        );
      }),
    );
    field.dispose();
  });
});
