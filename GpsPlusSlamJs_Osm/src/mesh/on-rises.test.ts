import { describe, expect, it } from "vitest";

import { enuFrameAt, type EnuPoint } from "./enu.js";
import { MAX_RISE_M, splitOnRises, type Triangle } from "./on-rises.js";

const frame = enuFrameAt({ lat: 40, lng: 10 });

/** A strip of two triangles, 12 m by 4 m, that share their diagonal. */
function strip(): Triangle[] {
  const [a, b, c, d] = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 4 },
    { x: 0, y: 4 },
  ] as const;
  return [
    [a, b, c],
    [a, c, d],
  ];
}

const split = (
  ground: (p: EnuPoint) => number,
  ...most: readonly number[]
): Triangle[] =>
  splitOnRises(strip(), frame, (p) => ground(frame.toEnu(p)), ...most);

const ridge = ({ x }: EnuPoint): number =>
  Math.max(0, 0.5 - 0.1 * Math.abs(x - 6));

describe("splitOnRises", () => {
  // Why this test matters: every point costs triangles in each street of a
  // city, so even ground, a slope and a dip must get none.
  it("leaves even ground, slopes and dips alone", () => {
    expect(split(() => 3)).toEqual(strip());
    expect(split(({ x, y }) => x / 5 - y / 9)).toEqual(strip());
    expect(split((p) => -ridge(p))).toEqual(strip());
    expect(split(() => Number.NaN)).toEqual(strip());
  });

  // Why this test matters: a caller drawn higher over the ground has room to
  // spare, and must be able to pay for fewer points.
  it("splits where the ground rises more than allowed", () => {
    expect(split(ridge).length).toBeGreaterThan(2);
    expect(split(ridge, 0.6)).toEqual(strip());
    expect(split((p) => ridge(p) * 0.05)).toEqual(strip());
    expect(0.5 * 0.05).toBeLessThan(MAX_RISE_M);
  });

  // Why this test matters: a point given to one side of an edge alone opens a
  // crack, and a lost or doubled piece is a hole or a flicker.
  it("keeps the area whole, turned as before, with no crack", () => {
    const pieces = split(ridge);
    const areas = pieces.map(
      ([a, b, c]) =>
        ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2,
    );
    expect(Math.min(...areas)).toBeGreaterThan(0);
    expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(48, 6);
    const isOnRim = (p: EnuPoint, q: EnuPoint) =>
      (p.x === q.x && (p.x === 0 || p.x === 12)) ||
      (p.y === q.y && (p.y === 0 || p.y === 4));
    const edges = pieces.flatMap(([a, b, c]) => [
      [a, b],
      [b, c],
      [c, a],
    ]) as (readonly [EnuPoint, EnuPoint])[];
    const inner = edges.filter(([p, q]) => !isOnRim(p, q));
    for (const [p, q] of inner) {
      expect(inner.filter(([r, s]) => r === q && s === p)).toHaveLength(1);
    }
  });
});
