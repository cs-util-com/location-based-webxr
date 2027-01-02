import { describe, expect, it } from "vitest";

import {
  AT_REST,
  BIRD_AT_REST,
  BIRD_IN_AIR,
  BIRD_LOOKS,
} from "./bird-models.js";
import {
  LIFE_TINT,
  lifeGeometry,
  MOST_SHAPES,
  type LifeKit,
} from "./life-model.js";

const box =
  (size: number) =>
  (kit: LifeKit): void => {
    kit.quad([0, 0, 0], [size, 0, 0], [size, size, 0], [0, size, 0], {
      rgb: 0xffffff,
    });
  };

describe("lifeGeometry", () => {
  // Why this test matters: a missing shape attribute reads as zeros on the
  // card, and a copy of that shape would shrink to a point.
  it("repeats the last shape where a model has fewer than the most", () => {
    const geometry = lifeGeometry({ name: "box", shapes: [box(1), box(2)] });
    for (let i = 2; i < MOST_SHAPES; i += 1) {
      expect(geometry.getAttribute(`lifeShape${String(i)}`).array).toEqual(
        geometry.getAttribute("lifeShape1").array,
      );
    }
    expect(geometry.instanceCount).toBe(0);
  });

  // Why this test matters: a copy between two shapes blends corner with
  // corner, so shapes with other faces would be torn apart without a word.
  it("refuses shapes with other faces, no shape and too many", () => {
    const tri = (kit: LifeKit): void => {
      kit.tri([0, 0, 0], [1, 0, 0], [0, 1, 0], { rgb: 0 });
    };
    expect(() => lifeGeometry({ name: "odd", shapes: [box(1), tri] })).toThrow(
      "the shapes of odd do not have the same faces",
    );
    expect(() => lifeGeometry({ name: "none", shapes: [] })).toThrow(
      "0 shapes",
    );
    expect(() =>
      lifeGeometry({
        name: "many",
        shapes: Array.from({ length: MOST_SHAPES + 1 }, () => box(1)),
      }),
    ).toThrow("5 shapes");
  });
});

describe("the birds' models", () => {
  const models = [BIRD_IN_AIR, BIRD_AT_REST];

  // Why this test matters: hundreds are drawn at once, and a body whose
  // faces point inwards is drawn as a hole.
  it("are small, finite and face outwards", () => {
    for (const model of models) {
      for (const shape of model.shapes) {
        const geometry = lifeGeometry({ name: model.name, shapes: [shape] });
        const { array, count } = geometry.getAttribute("position");
        expect(count / 3).toBeLessThan(220);
        expect([...array].every(Number.isFinite)).toBe(true);
        // The volume by the signed tetrahedra over all faces. Two-sided
        // sheets add nothing, so it is the bodies' own.
        let volume = 0;
        for (let i = 0; i < array.length; i += 9) {
          const [ax, ay, az, bx, by, bz, cx, cy, cz] = [
            ...array.slice(i, i + 9),
          ] as [
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
            number,
          ];
          volume +=
            (ax * (by * cz - bz * cy) +
              ay * (bz * cx - bx * cz) +
              az * (bx * cy - by * cx)) /
            6;
        }
        expect(volume).toBeGreaterThan(0);
      }
    }
  });

  // Why this test matters: a bird that stands must not sink in, and the wings
  // are bent by how far out they are, so the two sides have to be the same.
  it("stand on the ground or float in it, the same left and right", () => {
    for (const { name, shapes } of models) {
      shapes.forEach((shape, i) => {
        const { array } = lifeGeometry({
          name,
          shapes: [shape],
        }).getAttribute("position");
        const xs = [...array].filter((_, k) => k % 3 === 0);
        const ys = [...array].filter((_, k) => k % 3 === 1);
        expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs), 5);
        // In the air the legs are drawn in; a swimmer has its belly under.
        const lowest = name === BIRD_AT_REST.name ? Math.min(...ys) : 0;
        const isSwimming =
          name === BIRD_AT_REST.name &&
          (i === AT_REST.duck || i === AT_REST.swan);
        expect(isSwimming ? lowest < 0 : Math.abs(lowest) < 1e-5).toBe(true);
      });
    }
  });

  // Why this test matters: a colour that is missing falls back to the first,
  // which gives a white gull a white bill and nobody an error.
  it("have four colours in every look and a shape that exists", () => {
    for (const look of Object.values(BIRD_LOOKS)) {
      for (const colours of [...look.air, ...look.rest]) {
        expect(colours).toHaveLength(LIFE_TINT.fourth);
      }
      expect(BIRD_IN_AIR.shapes[look.inAir]).toBeDefined();
      expect(BIRD_AT_REST.shapes[look.atRest]).toBeDefined();
    }
  });
});
