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

describe("fullShare", () => {
  /** The share after `frames` frames of 20 ms from `fromMs`. */
  const after = (
    relief: ReturnType<typeof reliefAt>,
    fromMs: number,
    frames: number,
  ) => {
    let share = Number.NaN;
    for (let i = 0; i < frames; i++) share = relief.fullShare(fromMs + i * 20);
    return share;
  };

  // WHY THIS TEST MATTERS. The haze around the city waits for this. A coarse
  // relief leaves far mountains out, and haze over what lies there instead was a
  // flat grey wall up to the horizon. The coarse tiles are at rest too, also in
  // the first frame after the fine ones were asked for.
  it("comes in only with the full detail at rest, and softly", () => {
    const state = { height: 1, settled: true };
    const relief = reliefAt(state);
    relief.setCoarse(true);
    expect(after(relief, 0, 200)).toBe(0);
    relief.setCoarse(false);
    expect(relief.fullShare(4000)).toBe(0);
    state.settled = false;
    expect(after(relief, 4020, 200)).toBe(0);
    state.settled = true;
    const soon = after(relief, 9000, 40);
    expect(soon).toBeGreaterThan(0);
    expect(soon).toBeLessThan(1);
    expect(after(relief, 10_000, 100)).toBe(1);
  });

  // WHY: every turn of the camera asks for tiles. Haze that left each time
  // would flicker; at another place the wait begins again.
  it("stays while tiles come in later, and starts anew at a new place", () => {
    const state = { height: 1, settled: true };
    const relief = reliefAt(state);
    expect(after(relief, 0, 200)).toBe(1);
    state.settled = false;
    expect(relief.fullShare(5000)).toBe(1);
    relief.moveTo({ lat: 10, lng: 10 });
    expect(relief.fullShare(5020)).toBe(0);
  });
});
