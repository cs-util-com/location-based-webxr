import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { BARE_GROUND } from "../../mesh/bare-ground.js";
import { GROUND_CLASS_NAMES } from "../../mesh/ground-tint.js";
import { byteOf, GROUND_BYTES } from "./kind.js";
import { GROUND_KINDS } from "./kinds/index.js";
import { groundKindOf, naturalGroundPalette } from "./tones.js";

const MILD = { dryness: 0, treeLineM: 2000 };
const scheme = Array.from({ length: 44 }, (_, i) => 0x010101 * i);

describe("the kinds", () => {
  // Why this test matters: a class that no kind draws would be a flat spot in
  // natural ground, and one that two draw depends on their order.
  it("draw every class once, water aside", () => {
    for (const cls of GROUND_CLASS_NAMES) {
      const owners = GROUND_KINDS.filter((k) => k.tones.has(byteOf(cls)));
      expect(owners, cls).toHaveLength(cls === "water" ? 0 : 1);
    }
    for (let byte = 28; byte < GROUND_BYTES; byte++) {
      const owners = GROUND_KINDS.filter((k) => k.tones.has(byte));
      expect(owners, String(byte)).toHaveLength(1);
    }
    expect(groundKindOf(byteOf("water"))).toBe(-1);
  });

  // Why this test matters: the shader calls each kind by its name, and a
  // missing function fails only where a browser compiles it.
  it("bring the function that the shader calls, and sample no texture", () => {
    for (const { name, glsl } of GROUND_KINDS) {
      expect(glsl).toContain(`vec3 ground_${name}( GroundPlace g )`);
      expect(glsl).not.toMatch(/texture(2D|Grad|Lod)?\s*\(/);
    }
    expect(new Set(GROUND_KINDS.map((k) => k.name)).size).toBe(
      GROUND_KINDS.length,
    );
  });
});

describe("naturalGroundPalette", () => {
  it("keeps the scheme's colour for water and laid ground", () => {
    const palette = naturalGroundPalette(scheme, MILD);
    for (const cls of ["water", "parking", "town"] as const) {
      expect(palette[byteOf(cls)], cls).toBe(scheme[byteOf(cls)]);
    }
  });

  // Why this test matters: a tone outside 0xrrggbb comes out of a wrong mix
  // as a loud colour, and grass must never get greener in a drier land.
  it("gives a valid colour at any dryness, less green the drier", () => {
    const greenness = (rgb: number) => ((rgb >> 8) & 255) - (rgb >> 16);
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (a, b) => {
          const [wet, dry] = [Math.min(a, b), Math.max(a, b)].map((dryness) =>
            naturalGroundPalette(scheme, { ...MILD, dryness }),
          ) as [number[], number[]];
          for (const rgb of [...wet, ...dry]) {
            expect(Number.isInteger(rgb) && rgb >= 0 && rgb <= 0xffffff).toBe(
              true,
            );
          }
          // One step of rounding per channel.
          const grass = byteOf("grass");
          expect(greenness(dry[grass]!)).toBeLessThanOrEqual(
            greenness(wet[grass]!) + 2,
          );
        },
      ),
    );
  });

  it("leaves stone as it is in a desert", () => {
    const desert = naturalGroundPalette(scheme, { ...MILD, dryness: 1 });
    expect(desert[BARE_GROUND.rock]).toBe(
      naturalGroundPalette(scheme, MILD)[BARE_GROUND.rock],
    );
  });
});
