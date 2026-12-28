import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { poiModelFor } from "../mesh/poi-models.js";
import { box, composed } from "../mesh/poi-primitives.js";
import { modelGeometry, modelMaterial } from "./model-geometry.js";

/**
 * WHY THESE TESTS MATTER. The model's colour used to sit on the material AND on
 * the vertices, and three multiplies the two: a statue in mid grey was drawn at
 * a quarter of its brightness, nearly black. Nothing fails when that happens,
 * so the drawn colour (vertex times material) is pinned here.
 */
describe("modelGeometry", () => {
  const drawnColours = (geometry: THREE.BufferGeometry): Set<number> => {
    const attribute = geometry.getAttribute("color");
    const factor = modelMaterial().color;
    const out = new Set<number>();
    for (let i = 0; i < attribute.count; i++) {
      out.add(
        new THREE.Color()
          .fromBufferAttribute(attribute as THREE.BufferAttribute, i)
          .multiply(factor)
          .getHex(),
      );
    }
    return out;
  };

  it("draws a painted face in its paint and the rest in the model's colour", () => {
    const mesh = composed((b) => box(b, 1, 1, 1, 0, 0, 0, { top: 0x336699 }));
    expect(drawnColours(modelGeometry(mesh, 0x8894a0))).toEqual(
      new Set([0x336699, 0x8894a0]),
    );
  });

  it("draws an unpainted mesh in the model's colour", () => {
    const mesh = composed((b) => box(b, 1, 1, 1));
    expect(mesh.colours).toBeUndefined();
    expect(drawnColours(modelGeometry(mesh, 0x8894a0))).toEqual(
      new Set([0x8894a0]),
    );
  });

  it("does not darken a memorial below its darkest paint", () => {
    const model = poiModelFor("historic=memorial")!;
    const paints = new Set<number>();
    const colours = model.mesh.colours!;
    for (let i = 0; i < colours.length; i += 3) {
      paints.add(
        (Math.round(colours[i]! * 255) << 16) |
          (Math.round(colours[i + 1]! * 255) << 8) |
          Math.round(colours[i + 2]! * 255),
      );
    }
    paints.delete(0xffffff);
    paints.add(model.colour);
    for (const drawn of drawnColours(modelGeometry(model.mesh, model.colour))) {
      expect(paints.has(drawn)).toBe(true);
    }
  });

  it("is a target of the noon brightening, as houses and roads are", () => {
    expect(modelMaterial().userData["neutralSurface"]).toBe(true);
  });
});
