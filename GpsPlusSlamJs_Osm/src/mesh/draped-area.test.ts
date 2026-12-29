import { describe, expect, it } from "vitest";

import { drapeArea } from "./draped-area.js";
import type { EnuPoint } from "./enu.js";
import { triangulate, triangulatedArea } from "./triangulate.js";

/**
 * WHY THESE TESTS MATTER. The top of a wall is only right between its corners
 * when every bend of its sides is a corner of the triangles, and when these
 * join the two sides across the wall and not along it.
 */

type Ring = readonly (readonly [number, number])[];
/** Turned, so that points on one line are so only up to rounding. */
const turned = ([x, y]: readonly [number, number]): EnuPoint => ({
  x: x * Math.cos(0.3) - y * Math.sin(0.3),
  y: x * Math.sin(0.3) + y * Math.cos(0.3),
});
/** Each side with a bend every `step` metres. */
const sidesOf = (ring: Ring, step: number): EnuPoint[][] =>
  ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const pieces = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    return Array.from({ length: pieces + 1 }, (_, k) =>
      turned([
        a[0] + ((b[0] - a[0]) * k) / pieces,
        a[1] + ((b[1] - a[1]) * k) / pieces,
      ]),
    );
  });
const pointsOf = (rings: EnuPoint[][][]) =>
  rings.flatMap((sides) => sides.flatMap((side) => side.slice(0, -1)));
const longestEdge = ({ vertices, indices }: ReturnType<typeof drapeArea>) =>
  Math.max(
    ...indices.map((a, i) => {
      const b = indices[i % 3 === 2 ? i - 2 : i + 1]!;
      const [p, q] = [vertices[a]!, vertices[b]!];
      return Math.hypot(p.x - q.x, p.y - q.y);
    }),
  );
const STRIP: Ring = [
  [0, 0],
  [90, 0],
  [90, 2],
  [0, 2],
];

describe("the triangles of an area with bends in its sides", () => {
  it.each<[string, Ring[], number]>([
    ["a strip", [STRIP], 180],
    // A corner of the map on a straight side: rounding makes it an ear without
    // an area, and with it went every bend beside it.
    [
      "a corner on a straight side",
      [[[0, 0], [40, 0], ...STRIP.slice(1)]],
      180,
    ],
    [
      "a hole",
      [
        [
          [0, 0],
          [30, 0],
          [30, 30],
          [0, 30],
        ],
        [
          [3, 3],
          [3, 27],
          [27, 27],
          [27, 3],
        ],
      ],
      900 - 576,
    ],
  ])("join near points and use every bend: %s", (_, rings, area) => {
    const sides = rings.map((ring) => sidesOf(ring, 3));
    const draped = drapeArea(sides);
    const used = new Set(draped.indices.map((i) => draped.vertices[i]!));
    for (const point of pointsOf(sides)) expect(used.has(point)).toBe(true);
    expect(used.size).toBe(pointsOf(sides).length);
    expect(triangulatedArea(draped)).toBeCloseTo(area, 6);
    expect(longestEdge(draped)).toBeLessThan(6);
  });

  it("are those of `triangulate` where the outline crosses itself", () => {
    // WHY: the triangles then lie over each other and have no one neighbour
    // to turn an edge with. A crossed outline is still drawn.
    const crossed: Ring = [
      [0, 0],
      [20, 0],
      [20, 10],
      [5, -10],
      [5, 10],
      [0, 10],
      [15, -5],
    ];
    const sides = [sidesOf(crossed, 3)];
    expect(drapeArea(sides)).toEqual(triangulate([pointsOf(sides)]));
  });

  it("are none for an outline without an area", () => {
    const line: Ring = [
      [0, 0],
      [20, 0],
    ];
    expect(drapeArea([sidesOf(line, 3)]).indices).toEqual([]);
    expect(drapeArea([]).indices).toEqual([]);
  });
});
