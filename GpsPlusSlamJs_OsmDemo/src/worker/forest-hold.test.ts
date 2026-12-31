import { describe, expect, it, vi } from "vitest";

import { createForestHold, holdsForestTiles } from "./forest-hold.js";

describe("holdsForestTiles", () => {
  // WHY THIS TEST MATTERS. A mesh build or a terrain load awaits tile loads
  // and the terrain gate; a forest tile run in those gaps would stretch the
  // build the user waits for, so those two kinds hold the forest queue. So
  // does the build of a neighbour cell, which rests for waiting messages: with
  // the forests in its rests the last cell came a quarter later. The
  // terrain upgrade must not: it idles up to the DEM race's 45 s deadline
  // (and keeps waiting after an abort), and holding the queue that long
  // would leave the forests loading and time the DEM race as the forests'.
  it("holds the tiles for the city builds and a terrain load only", () => {
    expect(holdsForestTiles("update")).toBe(true);
    expect(holdsForestTiles("cityPart")).toBe(true);
    expect(holdsForestTiles("terrain")).toBe(true);
    expect(holdsForestTiles("terrainUpgrade")).toBe(false);
    expect(holdsForestTiles("forestTile")).toBe(false);
    expect(holdsForestTiles("init")).toBe(false);
  });
});

describe("createForestHold", () => {
  // WHY THIS TEST MATTERS. The provider starts no tile while held and is
  // told to go on only by `resume`. A resume missed when the last job ends
  // would stop the forests for good; one called while a job still runs
  // would let tiles into a build's gaps.
  it("resumes the forests once, when the last holding job ends", () => {
    const resume = vi.fn();
    const hold = createForestHold(resume);
    const mesh = hold.begin("update");
    const load = hold.begin("terrain");
    expect(hold.busy()).toBe(true);
    mesh();
    expect(hold.busy()).toBe(true);
    expect(resume).not.toHaveBeenCalled();
    load();
    expect(hold.busy()).toBe(false);
    expect(resume).toHaveBeenCalledOnce();
    load();
    expect(resume).toHaveBeenCalledOnce();
    expect(hold.busy()).toBe(false);
  });

  // WHY: a kind that does not hold must neither hold nor resume: a resume
  // there is harmless, but a count would be the terrain upgrade's stall.
  it("ignores a kind that does not hold the tiles", () => {
    const resume = vi.fn();
    const hold = createForestHold(resume);
    const upgrade = hold.begin("terrainUpgrade");
    expect(hold.busy()).toBe(false);
    upgrade();
    expect(resume).not.toHaveBeenCalled();
  });
});
