import type { BuildingVolume, EnuPoint, PoiMarker } from "osm-h3";
import { describe, expect, it } from "vitest";

import { houseWalls } from "./house-walls.js";
import { isPlace, placeSigns, SIGN_REACH_M } from "./signs.js";

/** A house of 20 by 10 m whose south wall lies on y = 0. */
const RING = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 10 },
  { x: 0, y: 10 },
];
const HOUSE = "way/1";
const walls = houseWalls([
  {
    feature: HOUSE,
    heights: { minHeightM: 0, eaveHeightM: 9 },
    outerRings: [RING],
  } as unknown as BuildingVolume,
]);

function shop(
  position: EnuPoint,
  kind = "shop=books",
  feature = "node/7",
): PoiMarker {
  const host = { layer: "buildings", feature: HOUSE };
  return {
    feature,
    position,
    groundHeightM: 0,
    kind,
    label: "",
    rotationY: 0,
    scale: 1,
    hosts: [host],
  } as unknown as PoiMarker;
}

/** A street along y = -8, south of the house. */
const street = (p: EnuPoint) => ({ x: 0, y: -8 - p.y });
const town = { walls, doors: [] as EnuPoint[], street, groundAt: () => 0 };

/** Where the sign of the one marker hangs. */
function hangsAt(marker: PoiMarker, look = 1, doors: EnuPoint[] = []) {
  const [drawn] = placeSigns(look, [marker], { ...town, doors });
  const piece = drawn!.pieces![0]!;
  return { x: marker.position.x + piece.x, y: marker.position.y + piece.y };
}

describe("the signs of shops", () => {
  // WHY THIS TEST MATTERS: a point near the back wall would hang its sign in
  // a yard where nobody passes; the street decides, not the distance alone.
  it("hang on the wall that faces the street", () => {
    const at = hangsAt(shop({ x: 6, y: 8 }));
    expect(at.x).toBeCloseTo(6);
    expect(at.y).toBeCloseTo(0);
  });

  // WHY THIS TEST MATTERS: a mapped door is the one place that is known.
  it("hang at the door when one is mapped near", () => {
    expect(hangsAt(shop({ x: 6, y: 4 }), 1, [{ x: 12, y: 0 }]).x).toBeCloseTo(
      12,
    );
  });

  // WHY THIS TEST MATTERS: a shopping street has several shops per door, and
  // two signs in one place flicker through each other.
  it("never share a place", () => {
    const many = [1, 2, 3, 4].map((i) =>
      shop({ x: 6, y: 4 }, "shop=books", `node/${i}`),
    );
    const at = placeSigns(1, many, town).map((one) => one.pieces![0]!.x);
    at.sort((a, b) => a - b);
    for (let i = 1; i < at.length; i++) {
      expect(at[i]! - at[i - 1]!).toBeGreaterThan(1.7);
    }
  });

  // WHY THIS TEST MATTERS: the owner's own distinction: a house that is the
  // restaurant looks like one, a house with one in it does not.
  it("give a front only to a house that is the place itself", () => {
    const inside = placeSigns(2, [shop({ x: 6, y: 4 }, "amenity=cafe")], town);
    const whole = placeSigns(
      2,
      [shop({ x: 10, y: 5 }, "amenity=cafe", HOUSE)],
      town,
    );
    const models = (of: typeof whole) => of[0]!.pieces!.map((p) => p.model);
    expect(models(inside)).not.toContain("awning");
    expect(models(whole)).toContain("awning");
    expect(models(whole)).toContain("symbol:amenity=cafe");
  });

  // WHY THIS TEST MATTERS: look 4 is the map without signs, look 3 the one
  // that shows them near the user only; benches stay in both.
  it("vanish in look 4 and show nearby in look 3", () => {
    const bench = shop({ x: 6, y: 4 }, "amenity=bench");
    expect(isPlace(bench)).toBe(false);
    const [sign, seat] = placeSigns(4, [shop({ x: 6, y: 4 }), bench], town);
    expect(sign!.pieces).toEqual([]);
    expect(seat).toBe(bench);
    expect(placeSigns(3, [shop({ x: 6, y: 4 })], town)[0]!.cutM).toBe(80);
    expect(placeSigns(2, [shop({ x: 6, y: 4 })], town)[0]!.cutM).toBe(
      SIGN_REACH_M,
    );
  });
});
