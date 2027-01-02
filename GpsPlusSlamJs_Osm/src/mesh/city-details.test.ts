import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import { buildCityDetails, type CityDetailsOptions } from "./city-details.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";

const features = [
  rectOf(1, { leisure: "pitch", sport: "soccer" }, [100, 60]),
  areaOf(2, { landuse: "cemetery" }, [
    [-40, -200],
    [40, -200],
    [40, -140],
    [-40, -140],
  ]),
  wayOf(3, { highway: "steps" }, [
    [0, 100],
    [0, 110],
  ]),
  wayOf(4, { man_made: "pier" }, [
    [100, 0],
    [130, 0],
  ]),
  wayOf(5, { highway: "motorway", oneway: "yes" }, [
    [-200, 200],
    [200, 200],
  ]),
];

const build = (more: Partial<CityDetailsOptions> = {}, which = features) =>
  buildCityDetails(which, {
    frame: FRAME,
    box: BOX,
    colours: DEFAULT_CITY_COLOUR_SCHEME,
    roadLiftM: 0.08,
    extras: ["graves"],
    ...more,
  });

describe("buildCityDetails", () => {
  // Why this test matters: each kind of thing has to reach the one mesh the
  // page draws; one that is built and never added is seen by nobody.
  it("puts every kind of detail into one build", () => {
    const sizeOf = ({ mesh, graves }: ReturnType<typeof build>) =>
      mesh.indices.length + (graves?.places.length ?? 0);
    const all = sizeOf(build({ laneLines: true }));
    for (const feature of features) {
      const without = features.filter((one) => one !== feature);
      expect(sizeOf(build({ laneLines: true }, without))).toBeLessThan(all);
    }
    // Lane lines are a trial: they come only when asked for.
    expect(sizeOf(build())).toBeLessThan(all);
    expect(build().graves?.blocks.length).toBeGreaterThan(0);
    // No extra is built that nobody asked for.
    expect(build({ extras: [] }).graves).toBeUndefined();
    expect(build().models).toBeUndefined();
  });

  // Why this test matters: a page that shows no grass must not pay for it, and
  // one that does gets it where its user is.
  it("plants tufts round the place it is given, and none without", () => {
    const lawn = [rectOf(70, { landuse: "meadow" }, [900, 900])];
    expect(build({}, lawn).tufts).toBeUndefined();
    const { tufts } = build({ tuftsRound: { x: 300, y: 0 } }, lawn);
    const wests = tufts!.blocks.filter((_, i) => i % 6 === 0);
    expect(wests.length).toBeGreaterThan(20);
    expect(Math.min(...wests)).toBeGreaterThan(-100);
  });

  // Why this test matters: far outside the drawn ground there is no height to
  // stand on, and the buffers of a whole country would not fit a phone.
  it("builds nothing outside the box", () => {
    const far = { minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 };
    const { mesh, graves } = build({ box: far, laneLines: true });
    expect(mesh.indices.length).toBe(0);
    expect(graves).toBeUndefined();
  });
});
