import { LAYOUT_REACH_M, metresPerDegreeAt, type OsmFeature } from "osm-h3";
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { tileBounds } from "../fetch-extent.js";
import { buildCityPart } from "./city-part.js";
import { ringFlower } from "./cell-order.js";
import {
  cityWorld,
  featureMaker,
  fileOf,
  FRAME,
  HOME,
} from "./city-world-fixture.js";
import { knowsBetter } from "./edge-markers.js";

const box = tileBounds(ringFlower(HOME)[0]!);
const per = metresPerDegreeAt(box.north);
/** A place so many metres inside the box's north edge, in its middle. */
const inside = (metres: number) => ({
  lat: box.north - metres / per.north,
  lng: (box.west + box.east) / 2,
});
/** The box with its north edge moved outwards by so many metres. */
const wider = (metres: number) => ({
  ...box,
  north: box.north + metres / per.north,
});

describe("knowsBetter", () => {
  // WHY: it decides alone whether a second cell speaks for a marker at all.
  it("prefers the box that reaches further beyond the place", () => {
    expect(knowsBetter(wider(5), [box], inside(3))).toBe(true);
    expect(knowsBetter(box, [wider(5)], inside(3))).toBe(false);
    expect(knowsBetter(wider(5), [box, wider(9)], inside(3))).toBe(false);
  });

  // WHY: without the cap every cell would send most of its neighbour's markers.
  it("lets a box with all that matters around the place stand", () => {
    const place = inside(LAYOUT_REACH_M + 1);
    expect(knowsBetter(wider(500), [box], place)).toBe(false);
  });
});

/**
 * Benches and bins along the north edge of the first cell's box, each with a
 * fountain, a path or a bench on the other side of it.
 */
function edgeCity(gapM: number): OsmFeature[] {
  const make = featureMaker();
  const edge = FRAME.toEnu(inside(0)).y;
  return [-600, -300, 0, 300, 600].flatMap((x) => [
    make.node({ amenity: "bench" }, x, edge - gapM),
    make.node({ amenity: "fountain" }, x, edge - gapM + 8),
    make.way({ highway: "footway" }, [
      [x - 20, edge - gapM - 5],
      [x + 20, edge - gapM - 5],
    ]),
    make.node({ amenity: "bench", direction: "0" }, x + 60, edge + 1),
    make.node({ amenity: "waste_basket" }, x + 60.3, edge - 0.5),
  ]);
}

/** The markers as the page draws them: the last word on each. */
function markersOf(world: ReturnType<typeof cityWorld>) {
  const { parts } = world.held();
  const settled = new Map(
    parts.flatMap((p) => (p.settledPoi ?? []).map((m) => [m.feature, m])),
  );
  return parts
    .flatMap((part) => part.poi)
    .map((marker) => settled.get(marker.feature) ?? marker)
    .map(({ feature, position, rotationY }) => ({
      feature,
      x: position.x.toFixed(6),
      y: position.y.toFixed(6),
      rotationY: rotationY.toFixed(6),
    }))
    .sort((a, b) => (a.feature < b.feature ? -1 : 1));
}

describe("markers at the edge of a cell", () => {
  // WHY: two devices that walked in from different sides, or whose downloads came
  // in another order, must show the same bench. And it must be the bench of the
  // whole map, not merely the same mistake on both.
  it("stand the same whichever cell comes first, and as in one build", () => {
    const cells = ringFlower(HOME);
    fc.assert(
      fc.property(
        fc.double({ min: 0.2, max: 7, noNaN: true }),
        fc.shuffledSubarray(cells.slice(1), { minLength: 6 }),
        (gapM, arrivals) => {
          const city = edgeCity(gapM);
          const world = cityWorld();
          world.startUpdate(HOME);
          world.finishUpdate(fileOf(cells[0]!, city));
          for (const cell of arrivals) {
            world.arrive(fileOf(cell, city));
            world.next();
          }
          world.settle();
          const { clip, window } = world.extent();
          const { geometry } = buildCityPart({
            features: city,
            ground: world.sources.ground(HOME),
            clip,
            choices: {
              window,
              scheme: "today",
              inventedRoofs: true,
              markings: true,
              groundTint: false,
            },
          });
          const whole = cityWorld();
          const one = { ...whole, held: () => ({ parts: [geometry] }) };
          expect(markersOf(world)).toEqual(
            markersOf(one as unknown as typeof whole),
          );
        },
      ),
      { numRuns: 15 },
    );
  }, 60_000);
});
