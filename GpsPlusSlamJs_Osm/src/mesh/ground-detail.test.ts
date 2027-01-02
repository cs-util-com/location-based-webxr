import { describe, expect, it } from "vitest";

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { landBox, landTexel, landWay, paintLand } from "../test-utils/land.js";
import {
  buildGroundDetail,
  GARDEN_PAVED,
  groundDetailMeaning,
} from "./ground-detail.js";
import type { GroundTint } from "./ground-tint.js";

const at = (tint: GroundTint, x: number, y: number): number =>
  tint.detail![landTexel(tint, x, y)]!;

const meadow = landBox(1, { landuse: "meadow" }, [-90, -90, 90, 90]);
const homes = landBox(2, { landuse: "residential" }, [-90, -90, 90, 90]);

describe("the wear beside a path", () => {
  const path = landWay(3, { highway: "path" }, [
    [-80, 0],
    [80, 0],
  ]);

  // Why this test matters: trodden grass is what makes a path look used, and
  // it must fade out, or the path gets a second, brown path around it.
  it("is strong at the path, weaker beside it and gone some metres away", () => {
    const tint = paintLand([meadow, path]);
    expect(at(tint, 0, 0)).toBeGreaterThan(150);
    expect(at(tint, 0, 12)).toBe(0);
    const across = [0, 2, 4, 6, 8].map((y) => at(tint, 1, y));
    expect([...across].sort((a, b) => b - a)).toEqual(across);
  });

  // Why this test matters: paths run round a large building on all sides, and
  // wear up to its walls was a brown ring that reads as a drawing fault.
  it("leaves the foot of a building alone", () => {
    const hall = landBox(4, { building: "yes" }, [-20, 3, 20, 40]);
    const tint = paintLand([meadow, path, hall]);
    expect(at(tint, 0, 1)).toBe(0);
    expect(at(tint, 60, 1)).toBeGreaterThan(0);
  });

  // Why this test matters: a tunnel and a bridge wear no ground.
  it.each<OsmTags>([
    { tunnel: "yes", layer: "-1" },
    { bridge: "yes", layer: "1" },
  ])("is not there with %o", (over) => {
    const away: OsmFeature = { ...path, tags: { ...path.tags, ...over } };
    expect(Math.max(...paintLand([meadow, away]).detail!)).toBe(0);
  });
});

describe("the gardens", () => {
  const house = landBox(5, { building: "house" }, [-5, -5, 5, 5]);

  // Why this test matters: a house stands on its own ground with a paved foot;
  // without the two, a district is one brown or green carpet.
  it("gives a house paving at its walls and a garden around", () => {
    const tint = paintLand([homes, house]);
    expect(at(tint, 6, 0)).toBe(GARDEN_PAVED);
    const garden = at(tint, 13, 0);
    expect(garden).toBeGreaterThan(0);
    expect(garden).toBeLessThan(GARDEN_PAVED);
    expect(at(tint, 60, 60)).toBe(0);
  });

  // Why this test matters: the same garden at every visit, in any cell order.
  it("does not depend on the order of the data", () => {
    const next = landBox(6, { building: "house" }, [12, -5, 22, 5]);
    const tint = paintLand([homes, house, next]);
    expect(paintLand([next, house, homes]).detail).toEqual(tint.detail);
  });

  // Why this test matters: a hall has no front garden.
  it("leaves a large building without one", () => {
    const hall = landBox(7, { building: "yes" }, [-30, -30, 30, 30]);
    expect(Math.max(...paintLand([homes, hall]).detail!)).toBe(0);
  });
});

describe("the rows of a field", () => {
  // Why this test matters: rows follow the long side of a field, as they are
  // driven; the byte is an angle over 180 degrees, so both ways are one.
  it("run along its longest edge, whichever way it was drawn", () => {
    const along = (ring: readonly (readonly [number, number])[]) =>
      at(paintLand([landWay(8, { landuse: "farmland" }, ring)]), 0, 0);
    const wide = [
      [-80, -20],
      [80, -20],
      [80, 20],
      [-80, 20],
      [-80, -20],
    ] as const;
    expect([1, 255]).toContain(along(wide));
    expect([1, 255]).toContain(along([...wide].reverse()));
    const tall = along(wide.map(([x, y]) => [y, x] as const));
    expect(Math.abs(tall - 128)).toBeLessThanOrEqual(1);
  });
});

describe("the byte's meaning", () => {
  // Why this test matters: the shader reads one byte in three ways by the
  // class beside it; a class in the wrong group would draw gardens as wear.
  it("follows the class", () => {
    expect(groundDetailMeaning(0)).toBe("worn");
    expect(groundDetailMeaning(28)).toBe("rows");
    expect(groundDetailMeaning(37)).toBe("rows");
    expect(groundDetailMeaning(38)).toBe("worn");
  });

  // Why this test matters: the painted ground must stay byte for byte as it
  // is while nobody asks for the natural one.
  it("is absent without the option, and the classes are untouched by it", () => {
    const { detail: _none, ...plain } = paintLand([meadow], {
      detail: undefined as never,
    });
    expect(_none).toBeUndefined();
    const detailed = paintLand([meadow], { detail: buildGroundDetail });
    expect(detailed.classes).toEqual(plain.classes);
  });
});
