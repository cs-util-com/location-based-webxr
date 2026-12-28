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
    ...more,
  });

describe("buildCityDetails", () => {
  // Why this test matters: each kind of thing has to reach the one mesh the
  // page draws; one that is built and never added is seen by nobody.
  it("puts every kind of detail into one build", () => {
    const triangles = build().mesh.indices.length / 3;
    for (const [i, feature] of features.entries()) {
      const without = features.filter((one) => one !== feature);
      const { mesh, graves } = build({ laneLines: true }, without);
      const all = build({ laneLines: true });
      if (i === 1) expect(graves).toBeUndefined();
      else expect(mesh.indices.length).toBeLessThan(all.mesh.indices.length);
    }
    expect(build({ laneLines: true }).mesh.indices.length / 3).toBeGreaterThan(
      triangles,
    );
    expect(build().graves?.blocks.length).toBeGreaterThan(0);
    expect(build({ graves: false }).graves).toBeUndefined();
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
