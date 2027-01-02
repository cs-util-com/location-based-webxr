/**
 * What the page is told while the city's first parts are drawn.
 *
 * WHY THESE TESTS MATTER. The neighbour ring takes up to a minute more than
 * the user's own cell. What must not wait for it (the land around the city:
 * until it comes, the houses stand on a plate) and what must (the orbit,
 * which times the whole city) hang on the same drawn parts, and a mix-up
 * shows only as a wait.
 */
import { describe, expect, it } from "vitest";

import { createCityArrival } from "./city-arrival.js";

function cityArrival(waitsForRing: boolean) {
  const told: string[] = [];
  const load = createCityArrival({
    waitsForRing,
    firstPart: () => told.push("first part"),
    cityDrawn: () => told.push("whole city"),
  });
  return { ...load, told };
}

describe("createCityArrival", () => {
  // WHY: the land around the city is asked for at the first part.
  it("tells the first part once, before the ring has settled", () => {
    const { partDrawn, told } = cityArrival(true);
    partDrawn();
    partDrawn();
    expect(told).toEqual(["first part"]);
  });

  // WHY: the orbit's frames must time the seven cells, not their load.
  it("tells the whole city once the ring has settled, then at every part", () => {
    const { partDrawn, ringSettled, told } = cityArrival(true);
    partDrawn();
    expect(ringSettled()).toBe(true);
    expect(told).toEqual(["first part", "whole city"]);
    expect(ringSettled()).toBe(false);
    partDrawn();
    expect(told).toEqual(["first part", "whole city", "whole city"]);
  });

  // WHY: every neighbour can have failed or come before the user's own cell;
  // the land still waits for a city to stand in it.
  it("keeps the first part for the first drawn cell when the ring settles before it", () => {
    const { partDrawn, ringSettled, told } = cityArrival(true);
    ringSettled();
    expect(told).toEqual(["whole city"]);
    partDrawn();
    expect(told).toEqual(["whole city", "whole city", "first part"]);
  });

  // WHY: the houses come before their streets. The land may come then, but
  // an orbit that starts there times half a city.
  it("does not take houses alone for the whole city", () => {
    const { housesDrawn, partDrawn, told } = cityArrival(false);
    housesDrawn();
    expect(told).toEqual(["first part"]);
    partDrawn();
    expect(told).toEqual(["first part", "whole city"]);
  });

  // WHY: without a ring nothing else ever says that the city is whole.
  it("takes the first part for the whole city without a ring", () => {
    const { partDrawn, told } = cityArrival(false);
    partDrawn();
    expect(told).toEqual(["whole city", "first part"]);
  });
});
