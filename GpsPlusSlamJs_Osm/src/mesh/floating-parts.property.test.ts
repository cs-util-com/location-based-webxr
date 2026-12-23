import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  bases,
  OUTLINE,
  part,
  splitTowerObjects,
} from "../test-utils/box-buildings.js";
import {
  basesOfFloating,
  touchingBoxes,
  type StandingVolume,
} from "./floating-parts.js";

/** Tenths of a metre, so that a base survives the trip through the tags. */
const tenths = (min: number, max: number) =>
  fc.integer({ min: min * 10, max: max * 10 }).map((n) => n / 10);

describe("a building whose parts reach the ground", () => {
  // Why this property matters: the rule may only ever touch what floats. Each
  // part here touches the one before it, over a gap of up to a storey and
  // anywhere from centred to edge against edge, and the first one stands on
  // the ground. So each keeps its mapped base, in any order, and also without
  // the outline, which holds up whatever it touches while it is drawn.
  const block = fc.record({
    height: tenths(3, 40),
    gap: tenths(0, 2.9),
    width: tenths(4, 40),
    aside: fc.double({ min: -1, max: 1, noNaN: true }),
    along: fc.double({ min: -1, max: 1, noNaN: true }),
  });

  type Block = typeof block extends fc.Arbitrary<infer T> ? T : never;

  const buildingOf = (blocks: readonly Block[]) => {
    let top = 0;
    let [x, y, half] = [20, 20, 0];
    return blocks.map(({ height, gap, width, aside, along }, i) => {
      const base = i === 0 ? 0 : Math.round((top + gap) * 10) / 10;
      const reach = i === 0 ? 0 : half + width / 2;
      half = width / 2;
      x += aside * reach;
      y += along * reach;
      top = Math.round((base + height) * 10) / 10;
      return part(i + 2, base, top, [x - half, y - half, x + half, y + half]);
    });
  };

  it("keeps every part's own base, in any input order", () => {
    const cases = fc
      .tuple(
        fc.array(block, { minLength: 1, maxLength: 6 }).map(buildingOf),
        fc.boolean(),
      )
      .chain(([parts, withOutline]) => {
        const features = withOutline ? [OUTLINE, ...parts] : parts;
        return fc.record({
          parts: fc.constant(parts),
          features: shuffled(features),
        });
      });
    fc.assert(
      fc.property(cases, ({ parts, features }) => {
        const expected = Object.fromEntries(
          parts.map((p) => [`way/${p.id}`, Number(p.tags["min_height"] ?? 0)]),
        );
        const { "way/1": _outline, ...drawn } = bases(features);
        expect(drawn).toEqual(expected);
      }),
    );
  });
});

describe("any heap of volumes", () => {
  // Quarters of a metre keep every sum exact, so a shifted city meets the same
  // contacts to the bit.
  const quarters = (min: number, max: number) =>
    fc.integer({ min: min * 4, max: max * 4 }).map((n) => n / 4);
  const volume: fc.Arbitrary<StandingVolume> = fc
    .record({
      x: quarters(0, 150),
      y: quarters(0, 150),
      width: quarters(1, 60),
      depth: quarters(1, 60),
      baseM: fc.oneof(fc.constant(0), quarters(0, 120)),
      height: quarters(1, 60),
      topIsGuess: fc.boolean(),
      floorM: fc.oneof(fc.constant(0), quarters(0, 40)),
      anchored: fc.boolean(),
      gapMeant: fc.boolean(),
    })
    .map(({ x, y, width, depth, baseM, height, ...rest }) => ({
      outers: [
        [
          { x, y },
          { x: x + width, y },
          { x: x + width, y: y + depth },
          { x, y: y + depth },
        ],
      ],
      baseM,
      topM: baseM + height,
      ...rest,
    }));
  const heap = fc.array(volume, { minLength: 1, maxLength: 14 });

  it("lowers only what does not stand, onto a roof, the floor or the ground", () => {
    // Why this test matters: a base above the mapped one cuts a block, one
    // below the floor seals the passage under a raised building.
    fc.assert(
      fc.property(heap, (volumes) => {
        const landings = new Set([0, ...volumes.map((v) => v.topM)]);
        for (const [i, base] of basesOfFloating(volumes)) {
          const v = volumes[i] as StandingVolume;
          expect(v.anchored || v.gapMeant).toBe(false);
          expect(base).toBeLessThan(v.baseM);
          expect(base).toBeGreaterThanOrEqual(v.floorM);
          expect(base === v.floorM || landings.has(base)).toBe(true);
        }
      }),
    );
  });

  it("depends neither on the order nor on where the city lies", () => {
    // Why this test matters: neighbours are looked up in bands of the plan. A
    // pair lost or taken twice at a band's edge would change with the place.
    const cases = heap.chain((volumes) =>
      fc.record({
        volumes: fc.constant(volumes),
        order: shuffled(volumes.map((_, i) => i)),
        dx: quarters(-500, 500),
        dy: quarters(-500, 500),
      }),
    );
    fc.assert(
      fc.property(cases, ({ volumes, order, dx, dy }) => {
        const moved = order.map((i) => {
          const v = volumes[i] as StandingVolume;
          return {
            ...v,
            outers: v.outers.map((ring) =>
              ring.map((p) => ({ x: p.x + dx, y: p.y + dy })),
            ),
          };
        });
        const back = new Map(
          [...basesOfFloating(moved)].map(([at, base]) => [order[at], base]),
        );
        expect(back).toEqual(basesOfFloating(volumes));
      }),
      { numRuns: 300 },
    );
  });
});

describe("the neighbour search", () => {
  // Quarters of a metre around the first bands' edges, both signs: gaps of
  // exactly the reach of 0.5 m, and pairs that only meet across an edge, come
  // up often.
  const quarters = (min: number, max: number) =>
    fc.integer({ min: min * 4, max: max * 4 }).map((n) => n / 4);
  const south = fc.oneof(
    quarters(-150, 150),
    fc
      .tuple(fc.constantFrom(-64, 0, 64), quarters(-2, 2))
      .map(([edge, off]) => edge + off),
  );
  const box = fc
    .record({
      minX: quarters(0, 60),
      minY: south,
      width: quarters(0, 40),
      depth: fc.oneof(quarters(0, 4), quarters(0, 150)),
    })
    .map(({ minX, minY, width, depth }) => ({
      minX,
      maxX: minX + width,
      minY,
      maxY: minY + depth,
    }));
  type SpecBox = typeof box extends fc.Arbitrary<infer T> ? T : never;

  /** Every pair in reach, each way, by looking at all of them. */
  const allPairs = (
    items: readonly { readonly box: SpecBox; readonly raised: boolean }[],
  ): string[] =>
    items.flatMap((a, i) =>
      items.flatMap((b, j) =>
        i !== j &&
        (a.raised || b.raised) &&
        a.box.minX <= b.box.maxX + 0.5 &&
        b.box.minX <= a.box.maxX + 0.5 &&
        a.box.minY <= b.box.maxY + 0.5 &&
        b.box.minY <= a.box.maxY + 0.5
          ? [`${i}-${j}`]
          : [],
      ),
    );

  it("finds the pairs a loop over all of them finds, each once", () => {
    // Why this test matters: the search is the one part of the rule that is
    // fast rather than plain. A pair lost at a band's edge drops a block that
    // is held, one found twice makes one house both ends of a skyway, and a
    // comparison of the search with itself at another place shows neither when
    // it is wrong at both.
    fc.assert(
      fc.property(
        fc.array(fc.record({ box, raised: fc.boolean() }), { maxLength: 14 }),
        (items) => {
          const near = touchingBoxes(
            items.map((item) => item.box),
            items.map((item) => item.raised),
          );
          const found = [...near].flatMap(([i, list]) =>
            list.map((j) => `${i}-${j}`),
          );
          expect(found.sort()).toEqual(allPairs(items).sort());
        },
      ),
      { numRuns: 500 },
    );
  });
});

/** `items` in any order. */
function shuffled<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.shuffledSubarray([...items], {
    minLength: items.length,
    maxLength: items.length,
  });
}

describe("a tower split over two chunks", () => {
  // Why this test matters: if one of its two objects could be culled while its
  // part of the tower is in view, the top would float. It cannot: the sphere
  // of each object holds all of its own vertices.
  const objects = splitTowerObjects();

  it("culls no object with a vertex in view, from any side or distance", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: 60, max: 9000, noNaN: true }),
        fc.double({ min: 2, max: 1500, noNaN: true }),
        fc.double({ min: -300, max: 300, noNaN: true }),
        (yaw, distance, up, aside) => {
          const camera = new THREE.PerspectiveCamera(50, 0.5, 1, 20_000);
          camera.position.set(
            920 + distance * Math.sin(yaw),
            up,
            distance * Math.cos(yaw),
          );
          camera.lookAt(920 + aside, 100, aside);
          camera.updateMatrixWorld();
          const frustum = new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(
              camera.projectionMatrix,
              camera.matrixWorldInverse,
            ),
          );
          for (const object of objects) {
            const at = object.geometry.getAttribute("position");
            const p = new THREE.Vector3();
            let inView = false;
            for (let i = 0; i < at.count && !inView; i += 1) {
              inView = frustum.containsPoint(p.fromBufferAttribute(at, i));
            }
            expect(!inView || frustum.intersectsObject(object)).toBe(true);
          }
        },
      ),
    );
  });
});
