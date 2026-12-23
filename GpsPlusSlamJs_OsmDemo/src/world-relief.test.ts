/**
 * The globe's relief around the place: when it has loaded, and how fine.
 *
 * WHY THESE TESTS MATTER. `world-globe.ts` needs a GPU, and both rules fail
 * without a word: land that counts as loaded too early shows a globe with a
 * hole under the city, and a relief that stays coarse (or loads whole beside
 * the city's own first download) looks like a slow network.
 */
import { describe, expect, it, vi } from "vitest";

import { COARSE_ERROR_PX, createWorldRelief } from "./world-relief.js";

function reliefAt(state: { height: number | null; settled: boolean }) {
  const sample = vi.fn((_lat: number, _lng: number) => state.height);
  const tiles = { errorTarget: 3 };
  let place = { lat: 45, lng: 90 };
  const relief = createWorldRelief({
    terrain: { tiles, plugin: { sampleCartographicElevation: sample } },
    relief: { reliefSettled: () => state.settled },
    anchor: () => place,
  });
  return {
    ...relief,
    tiles,
    sample,
    moveTo: (next: typeof place) => (place = next),
  };
}

describe("landIn", () => {
  // WHY: a coarse tile answers with a height long before the land is at
  // rest, and relief at rest elsewhere says nothing about this place. Sea
  // level (0) is a height too.
  it.each([
    { height: 0, settled: true, isIn: true },
    { height: 12, settled: false, isIn: false },
    { height: null, settled: true, isIn: false },
  ])("is $isIn at height $height, settled $settled", ({ isIn, ...state }) => {
    expect(reliefAt(state).landIn()).toBe(isIn);
  });

  // WHY: the terrain takes radians, and the scene can stand at a new place.
  it("asks at the place of now, in radians", () => {
    const relief = reliefAt({ height: 1, settled: true });
    relief.landIn();
    expect(relief.sample).toHaveBeenLastCalledWith(Math.PI / 4, Math.PI / 2);
    relief.moveTo({ lat: 0, lng: -180 });
    relief.landIn();
    expect(relief.sample).toHaveBeenLastCalledWith(0, -Math.PI);
  });
});

describe("setCoarse", () => {
  // WHY: the full detail differs by device, so going back must restore what
  // the terrain was made with, also after two coarse calls in a row.
  it("asks for coarse tiles, and gives back the detail it was made with", () => {
    const { tiles, setCoarse } = reliefAt({ height: 1, settled: true });
    setCoarse(true);
    setCoarse(true);
    expect(tiles.errorTarget).toBe(COARSE_ERROR_PX);
    setCoarse(false);
    expect(tiles.errorTarget).toBe(3);
  });
});
