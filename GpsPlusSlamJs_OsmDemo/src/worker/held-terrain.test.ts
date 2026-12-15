import { describe, expect, it } from "vitest";
import type { HeightfieldData } from "osm-h3";

import { createHeldTerrain } from "./held-terrain.js";
import { meshBuildKey, needsFullBuild } from "./mesh-planner.js";

const HERE = { lat: 1, lng: 2 };

/** A flat grid at one height; only its identity and height matter here. */
const gridAt = (height: number): HeightfieldData => ({
  heights: new Float32Array(4).fill(height),
  side: 2,
  extentM: 10,
  centreEnu: { x: 0, y: 0 },
  datum: 0,
  hasData: true,
  missing: 0,
  total: 4,
  reliefM: 0,
  nearReliefM: 0,
});

/** The worker's side of one `update`: key, build when asked, record. */
function drive() {
  const held = createHeldTerrain();
  let drawnKey: string | undefined;
  let drawnOn: HeightfieldData | undefined;
  const inputs = () => ({
    position: HERE,
    loadedTileCount: 1,
    terrainStamp: held.gridStamp,
    choices: {},
  });
  return {
    held,
    drawnOn: () => drawnOn,
    update() {
      const full = needsFullBuild(inputs(), drawnKey);
      if (full) {
        drawnKey = meshBuildKey(inputs());
        drawnOn = held.grid;
      }
      held.meshBuilt(HERE);
      return full;
    },
    load(grid: HeightfieldData) {
      held.heightsChanged();
      held.hold(grid);
    },
  };
}

describe("createHeldTerrain", () => {
  // Why this test matters: better heights reach the store seconds before the
  // grid the builders sample is replaced. An update handled in between builds
  // on the old grid; if it passes for a build on the new heights, nothing
  // rebuilds it and the buildings keep standing on the old relief.
  it("rebuilds a mesh that was built between the new heights and their grid", () => {
    const worker = drive();
    const coarse = gridAt(1);
    const fine = gridAt(9);
    worker.load(coarse);
    worker.held.heightsChanged();
    worker.update();
    expect(worker.drawnOn()).toBe(coarse);

    worker.held.hold(fine);
    expect(worker.held.meshOutdated({ centre: HERE, updatesInFlight: 0 })).toBe(
      true,
    );
    // The refresh the page starts on that answer must be a full build.
    expect(worker.update()).toBe(true);
    expect(worker.drawnOn()).toBe(fine);
    expect(worker.held.meshOutdated({ centre: HERE, updatesInFlight: 0 })).toBe(
      false,
    );
  });

  // Why this test matters: a rebuild of a whole city costs seconds on a phone.
  // New heights without a new grid change nothing a build could read.
  it("keeps the drawn mesh while only the store has new heights", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    worker.held.heightsChanged();
    expect(worker.update()).toBe(false);
  });

  // Why this test matters: an upgrade can be refused (the store keeps its
  // heights) and the grid is sampled again all the same, with equal heights.
  it("asks for no rebuild when the grid is sampled again from equal heights", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    worker.held.hold(gridAt(1));
    expect(worker.held.meshOutdated({ centre: HERE, updatesInFlight: 0 })).toBe(
      false,
    );
    expect(worker.update()).toBe(false);
  });

  // Why this test matters: a failed height download resolves the question with
  // no grid, and the city must then be rebuilt on flat ground, not left on the
  // relief of the grid before.
  it("takes an empty grid as a replacement too", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    worker.held.heightsChanged();
    worker.held.hold(undefined);
    expect(worker.held.grid).toBeUndefined();
    expect(worker.held.meshOutdated({ centre: HERE, updatesInFlight: 0 })).toBe(
      true,
    );
  });
});
