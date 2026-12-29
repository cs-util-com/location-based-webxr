import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { fountainJets } from "./fountain-jets.js";

const frame = enuFrameAt({ lat: 41.9, lng: 12.5 });
const at = (x: number, y: number): LatLng => frame.toLatLng({ x, y });
const node = (x: number, y: number, tags: OsmTags = {}): OsmFeature => ({
  type: "node",
  id: 7,
  tags: { amenity: "fountain", ...tags },
  position: at(x, y),
});
const basin = (
  points: readonly (readonly [number, number])[],
  tags: OsmTags = {},
): OsmFeature => {
  const ring = points.map(([x, y]) => at(x, y));
  return {
    type: "way",
    id: 8,
    tags: { amenity: "fountain", ...tags },
    geometry: [...ring, ring[0]!],
  };
};
const square = (half: number, tags: OsmTags = {}) =>
  basin(
    [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ],
    tags,
  );
const jets = (features: readonly OsmFeature[], ground = 20) =>
  fountainJets(features, { frame, groundHeightM: () => ground });

describe("fountainJets", () => {
  // Why this test matters: a jet that starts in the ground or in the air
  // belongs to no fountain.
  it("starts in the middle of a basin, at its water", () => {
    const [jet, ...rest] = jets([square(4)]);
    expect(rest).toEqual([]);
    expect(jet!.x).toBeCloseTo(0, 3);
    expect(jet!.y).toBeCloseTo(0, 3);
    expect(jet!.baseM).toBeCloseTo(20 + 0.6 - 0.15, 5);
  });

  // Why this test matters: one height for all drowns a small basin's square
  // and is lost in a large one.
  it("is higher in a wider basin, within limits", () => {
    const heightOf = (half: number) => jets([square(half)])[0]!.heightM;
    expect(heightOf(1)).toBeLessThan(heightOf(5));
    expect(heightOf(0.5)).toBeGreaterThan(0.5);
    expect(heightOf(200)).toBeLessThanOrEqual(5);
  });

  // Why this test matters: a fountain mapped as a point is drawn as a model
  // with its water at the top, and the jet has to rise from there.
  it("stands on the model of a fountain mapped as a point", () => {
    const [jet] = jets([node(3, -2)]);
    expect(jet!.x).toBeCloseTo(3, 3);
    expect(jet!.baseM).toBeGreaterThan(20.9);
    expect(jet!.baseM).toBeLessThan(21.6);
    expect(jet!.heightM).toBeLessThan(1);
    // A page that hides the models has to know which jets go with them.
    expect(jet!.shown).toBe("with-models");
    expect(jets([square(4)])[0]!.shown).toBe("always");
  });

  // Why this test matters: many fountains are mapped as an area with a point
  // in it; two jets beside each other are one too many.
  // And with the models hidden the basin is still drawn, so it needs its own.
  it("gives a basin with a mapped point in it one jet at a time", () => {
    const both = jets([square(4), node(1, 1)]);
    expect(both.map(({ shown }) => shown)).toEqual([
      "with-models",
      "without-models",
    ]);
    expect(both[1]).toEqual({
      ...jets([square(4)])[0]!,
      shown: "without-models",
    });
  });

  // Why this test matters: a basin round a monument has its middle on the
  // monument, or outside the water.
  it("leaves out a basin whose middle is not in it", () => {
    const horseshoe = basin([
      [0, 0],
      [10, 0],
      [10, 10],
      [9, 10],
      [9, 1],
      [1, 1],
      [1, 10],
      [0, 10],
    ]);
    expect(jets([horseshoe])).toEqual([]);
  });

  // Why this test matters: paving with nozzles has no basin, a fountain in a
  // basement no sky, and other points are no fountains.
  it("leaves out what is no fountain with a basin above ground", () => {
    expect(
      jets([
        square(4, { fountain: "splash_pad" }),
        node(0, 0, { fountain: "splash_pad" }),
        node(0, 0, { level: "-1" }),
        square(4, { level: "-1" }),
        square(4, { layer: "-2" }),
        node(0, 0, { amenity: "bench" }),
      ]),
    ).toEqual([]);
  });
});
