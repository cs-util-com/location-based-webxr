import { buildBuildings, enuFrameAt, type OsmFeature } from "osm-h3";
import { describe, expect, it } from "vitest";

import { ROOF_ITEM, roofDetails, roofHeightAt } from "./roof-details.js";

const frame = enuFrameAt({ lat: 48.2, lng: 16.37 });

/** A house of `width` by `depth` metres, its south-west corner at the origin. */
function house(
  tags: Record<string, string>,
  width = 24,
  depth = 12,
  id = 1,
): OsmFeature {
  const ring = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: depth },
    { x: 0, y: depth },
    { x: 0, y: 0 },
  ];
  return {
    type: "way",
    id,
    tags: { building: "yes", ...tags },
    geometry: ring.map((p) => frame.toLatLng(p)),
  } as unknown as OsmFeature;
}

function detailsOf(look: number, feature: OsmFeature) {
  const volumes = buildBuildings([feature], { frame });
  const items = roofDetails(look, volumes, () => feature.tags);
  const boxes = [];
  for (let i = 0; i < items.length; i += ROOF_ITEM) {
    const [x, y, up, yaw, w, h, d, colour] = items.slice(i, i + ROOF_ITEM);
    boxes.push({ x, y, up, yaw, w, h, d, colour });
  }
  return { boxes, volume: volumes[0]! };
}

const FLAT = { building: "apartments", height: "18", "roof:shape": "flat" };
const GABLED = {
  building: "house",
  height: "11",
  "roof:height": "5",
  "roof:shape": "gabled",
};

describe("small things on roofs", () => {
  // WHY THIS TEST MATTERS: invented things that move between two visits look
  // like a fault of the map.
  it("are the same at every visit and differ between houses", () => {
    const first = detailsOf(2, house(FLAT)).boxes;
    expect(first.length).toBeGreaterThan(3);
    expect(detailsOf(2, house(FLAT)).boxes).toEqual(first);
    expect(detailsOf(2, house(FLAT, 24, 12, 2)).boxes).not.toEqual(first);
  });

  // WHY THIS TEST MATTERS: a roof box half over the edge hangs in the air.
  it("stand inside the walls and on the roof", () => {
    for (const tags of [FLAT, GABLED]) {
      const { boxes, volume } = detailsOf(1, house(tags));
      expect(boxes.length).toBeGreaterThan(0);
      for (const { x, y, up, h } of boxes) {
        expect(x).toBeGreaterThan(0.4);
        expect(x).toBeLessThan(23.6);
        expect(y).toBeGreaterThan(0.4);
        expect(y).toBeLessThan(11.6);
        const roof = roofHeightAt(volume, { x: x!, y: y! })!.heightM;
        expect(up).toBeLessThanOrEqual(roof + 0.01);
        expect(up! + h!).toBeGreaterThan(roof);
      }
    }
  });

  // WHY THIS TEST MATTERS: the kind of house decides what is on its roof; a
  // chimney on a church or a carport is what makes invented detail look wrong.
  it("are left out where they do not belong", () => {
    for (const building of ["church", "garage", "roof", "greenhouse"]) {
      expect(detailsOf(3, house({ ...FLAT, building })).boxes).toEqual([]);
    }
    // Too small for anything.
    expect(detailsOf(3, house(FLAT, 4, 4)).boxes).toEqual([]);
  });

  // WHY THIS TEST MATTERS: each number has to add what its text says.
  it("grow from look to look", () => {
    const counts = [1, 2, 3].map((look) => ({
      flat: detailsOf(look, house(FLAT)).boxes.length,
      // Several houses: not every one has dormers.
      steep: [1, 2, 3, 4, 5, 6]
        .map((id) => detailsOf(look, house(GABLED, 24, 12, id)).boxes.length)
        .reduce((a, b) => a + b),
    }));
    expect(counts[1]!.flat).toBeGreaterThan(counts[0]!.flat);
    expect(counts[2]!.steep).toBeGreaterThan(counts[1]!.steep);
  });
});
