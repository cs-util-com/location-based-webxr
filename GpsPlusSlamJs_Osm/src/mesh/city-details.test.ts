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
    expect(build().traffic).toBeUndefined();
    const { traffic } = build({ extras: ["cars"] });
    expect(traffic?.network.lanes.length).toBeGreaterThan(0);
  });

  // Why this test matters: a page that leaves the birds out must not pay for
  // them, and one that wants them gets them from this one call.
  it("has what moves by itself when birds are asked for", () => {
    expect(build().life).toBeUndefined();
    const lake = rectOf(9, { natural: "water" }, [900, 900]);
    const { life } = build({ extras: ["birds"] }, [lake]);
    expect(life?.birds.flocks.length).toBeGreaterThan(0);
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
