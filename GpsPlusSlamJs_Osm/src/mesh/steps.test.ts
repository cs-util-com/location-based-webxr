import { describe, expect, it } from "vitest";

import { parseOverpassJson } from "../model/overpass-parser.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { buildCity, buildCitySteps, type CityOptions } from "./city.js";
import { enuFrameAt } from "./enu.js";
import { runSteps, type Steps } from "./steps.js";

/**
 * WHY THESE TESTS MATTER. A worker answers a tap only between two steps of a
 * build. A stretch without one is a wait nobody sees in the built city, and a
 * build that came out differently in steps would be a second city.
 */
describe("runSteps", () => {
  it("runs every step and gives the result", () => {
    const done: number[] = [];
    function* work(): Steps<string> {
      done.push(1);
      yield;
      done.push(2);
      yield;
      return "built";
    }
    expect(runSteps(work())).toBe("built");
    expect(done).toEqual([1, 2]);
  });

  it("lets an error out", () => {
    // WHY: a cell that cannot be built is reported, never half a city.
    // eslint-disable-next-line require-yield -- it fails before its first rest
    function* broken(): Steps<string> {
      throw new Error("no roof");
    }
    expect(() => runSteps(broken())).toThrow("no roof");
  });
});

describe("a city in steps", () => {
  const site = loadSite("cologne-cathedral");
  const { features } = parseOverpassJson(site.payload);
  const { lat, lng } = site.centre;
  const frame = enuFrameAt(site.centre);
  const box = {
    south: lat - 0.01,
    west: lng - 0.01,
    north: lat + 0.01,
    east: lng + 0.01,
  };
  const options: CityOptions = { window: box, roads: true };

  it("is the city built at once, and rests at every building", () => {
    const steps = buildCitySteps(features, { frame }, options);
    let rests = 0;
    let step = steps.next();
    for (; step.done !== true; step = steps.next()) rests += 1;
    expect(step.value).toEqual(buildCity(features, { frame }, options));
    // More than the buildings: their invented roofs and the roads rest too.
    expect(rests).toBeGreaterThan(step.value.volumes.length);
  });
});
