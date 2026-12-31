/**
 * Property tests for the numbers the ground fog is drawn from.
 *
 * Why this file matters: they go into a texture and into the shader unchecked.
 * One value that is not a number spreads through the texture's filter, and a
 * negative light or cover draws black holes. The unit tests pin a few lands and
 * hours; these hold for any.
 */
import fc from 'fast-check';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createFogLand, valleyFloor } from './ground-fog-land.js';
import { groundFogCoverAt, groundFogLight } from './ground-fog-looks.js';
import { evenlySpread, FOG_LAND_CELLS } from './ground-fog-maps.js';

const height = fc.integer({ min: -400, max: 8800 });

describe('ground fog properties', () => {
  it('a valley floor stays within the heights and moves with them', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 9 }).chain((n) =>
          fc.record({
            n: fc.constant(n),
            land: fc.array(height, { minLength: n * n, maxLength: n * n }),
          })
        ),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: -300, max: 300 }),
        ({ n, land }, reach, up) => {
          const floor = valleyFloor(Float32Array.from(land), n, reach);
          const raised = valleyFloor(
            Float32Array.from(land, (h) => h + up),
            n,
            reach
          );
          const low = Math.min(...land) - 0.01;
          const high = Math.max(...land) + 0.01;
          floor.forEach((h, i) => {
            expect(h).toBeGreaterThanOrEqual(low);
            expect(h).toBeLessThanOrEqual(high);
            expect(Math.abs(raised[i]! - h - up)).toBeLessThan(0.02);
          });
        }
      )
    );
  });

  it('a land with gaps gives a map without any', () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(height, { nil: undefined }), {
          minLength: 1,
          maxLength: 60,
        }),
        fc.integer({ min: 0, max: 59 }),
        height,
        (pattern, at, known) => {
          const seen = pattern.slice();
          seen[at % seen.length] = known;
          let written: Float32Array | undefined;
          const land = createFogLand((map) => {
            written = map.slice();
          });
          let next = 0;
          for (let frame = 1; written === undefined && frame < 40; frame++) {
            land.follow(
              { x: 0, z: 0 },
              () => seen[next++ % seen.length],
              frame * 16
            );
          }
          expect(written).toHaveLength(FOG_LAND_CELLS ** 2 * 3);
          expect(written!.every(Number.isFinite)).toBe(true);
        }
      ),
      { numRuns: 15 }
    );
  });

  it('an even spread keeps the order of the values', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 300 }), (values) => {
        const spread = evenlySpread(values);
        const order = [...values.keys()].sort(
          (a, b) => values[a]! - values[b]!
        );
        order.slice(1).forEach((i, k) => {
          expect(spread[i]).toBeGreaterThanOrEqual(spread[order[k]!]!);
        });
      })
    );
  });

  it('light and cover are finite and never negative, wherever the sun is', () => {
    const part = fc.double({ min: 0, max: 20, noNaN: true });
    const colour = fc
      .tuple(part, part, part)
      .map(([r, g, b]) => new THREE.Vector3(r, g, b));
    const direction = fc.double({ min: -1, max: 1, noNaN: true });
    fc.assert(
      fc.property(
        colour,
        colour,
        direction,
        direction,
        (level, sun, sunUp, sunEast) => {
          const light = groundFogLight(
            { level, sun, sunUp },
            new THREE.Vector3()
          );
          const cover = groundFogCoverAt(0.5, { sunUp, sunEast });
          for (const value of [...light.toArray(), cover]) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(0);
          }
        }
      )
    );
  });
});
