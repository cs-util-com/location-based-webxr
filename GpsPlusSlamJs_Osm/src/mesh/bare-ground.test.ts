import { describe, expect, it } from "vitest";

import { landBox, landTexel, paintLand } from "../test-utils/land.js";
import { BARE_GROUND, bareGroundOf } from "./bare-ground.js";
import { GROUND_CLASS_NAMES, type GroundTint } from "./ground-tint.js";

describe("bareGroundOf", () => {
  // Why this test matters: each of these is ground without grass on the map,
  // which the land-use classes cannot say; a building on rock is a building.
  it.each([
    [{ natural: "bare_rock" }, BARE_GROUND.rock],
    [{ natural: "scree" }, BARE_GROUND.rock],
    [{ natural: "shingle" }, BARE_GROUND.shingle],
    [{ natural: "mud" }, BARE_GROUND.earth],
    [{ landuse: "flowerbed" }, BARE_GROUND.earth],
    [{ natural: "bare_rock", building: "yes" }, undefined],
    [{ natural: "constructor" }, undefined],
    [{}, undefined],
  ])("%o is %s", (tags, byte) => {
    expect(bareGroundOf(tags)).toBe(byte);
  });
});

describe("paintBareGround", () => {
  const at = (tint: GroundTint, x: number, y: number) =>
    tint.classes[landTexel(tint, x, y)];
  const meadow = landBox(1, { landuse: "meadow" }, [-60, -60, 60, 60]);
  const rock = landBox(2, { natural: "bare_rock" }, [-30, -30, 30, 30]);
  const mud = landBox(3, { natural: "mud" }, [-8, -8, 8, 8]);
  // Why this test matters: a small mapped mud hole in a rock must stay seen
  // whatever order the data brings them in, or two visits differ.
  it("lays the smaller area on top, in any order of the data", () => {
    const tint = paintLand([meadow, rock, mud]);
    expect(at(tint, 0, 0)).toBe(BARE_GROUND.earth);
    expect(at(tint, 20, 20)).toBe(BARE_GROUND.rock);
    expect(at(tint, 50, 50)).toBe(GROUND_CLASS_NAMES.indexOf("meadow") + 1);
    expect(paintLand([mud, rock, meadow]).classes).toEqual(tint.classes);
  });

  // Why this test matters: a lake in a rock area is mapped water, and the
  // map is never contradicted.
  it("leaves water and paved ground as mapped", () => {
    const lake = landBox(4, { natural: "water" }, [-10, -10, 10, 10]);
    const yard = landBox(5, { amenity: "parking" }, [15, 15, 28, 28]);
    const tint = paintLand([meadow, lake, yard, rock]);
    expect(at(tint, 0, 0)).toBe(GROUND_CLASS_NAMES.indexOf("water") + 1);
    expect(at(tint, 20, 20)).toBe(GROUND_CLASS_NAMES.indexOf("parking") + 1);
    expect(at(tint, -20, -20)).toBe(BARE_GROUND.rock);
  });
});
