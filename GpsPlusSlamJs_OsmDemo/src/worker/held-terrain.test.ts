import { describe, expect, it } from "vitest";
import type { HeightfieldData } from "osm-h3";

import { createHeldTerrain } from "./held-terrain.js";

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

/** The worker's side of one `update`: build under another stamp, record. */
function drive() {
  const held = createHeldTerrain();
  let drawnStamp: number | undefined;
  let drawnOn: HeightfieldData | undefined;
  return {
    held,
    drawnOn: () => drawnOn,
    update() {
      const full = held.gridStamp !== drawnStamp;
      if (full) {
        drawnStamp = held.gridStamp;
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

  // Why this test matters: a load runs again for a place whose heights are
  // held already (a repeated or a very small step, a file read again), and each
  // cell of the city it rebuilds costs over a second on a desktop.
  it("asks for no rebuild when a load brings the heights that are held", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    const again = gridAt(1);
    worker.load(again);
    expect(worker.held.grid).toBe(again);
    expect(worker.held.meshOutdated({ centre: HERE, updatesInFlight: 0 })).toBe(
      false,
    );
    expect(worker.update()).toBe(false);
    // The next different grid must still be seen as one.
    worker.load(gridAt(2));
    expect(worker.update()).toBe(true);
  });

  // Why this test matters: flat ground is a height like any other. Two failed
  // downloads in a row leave the city on the same flat ground.
  it("asks for no rebuild when a second load is empty too", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.held.heightsChanged();
    worker.held.hold(undefined);
    worker.update();
    worker.held.heightsChanged();
    worker.held.hold(undefined);
    expect(worker.update()).toBe(false);
  });

  // Why this test matters: a difference that is missed leaves houses floating
  // over the ground or sunk in it. Each field here changes what a builder
  // reads at some place, also where every post has the same height.
  it.each<[string, Partial<HeightfieldData>]>([
    // The smallest step a post's 32-bit number can take at 1 m.
    ["one post", { heights: Float32Array.of(1, 1, 1, 1 + 2 ** -23) }],
    ["the place of the grid", { centreEnu: { x: 0, y: 48 } }],
    ["its reach", { extentM: 20 }],
    ["its fine middle", { fine: { side: 2, extentM: 5 } }],
  ])("asks for a rebuild when %s differs", (_what, change) => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    worker.load({ ...gridAt(1), ...change });
    expect(worker.update()).toBe(true);
  });

  // Why this test matters: the zero follows the user, so that the camera's pivot
  // lies on the ground under them. Every part names the zero it was built above
  // and the page moves it by the difference: building the city again for a zero
  // would cost half a minute for each tap. The ground itself is drawn anew, or
  // the page would go on measuring from the old one.
  it("asks for no rebuild but names another ground when only the zero differs", () => {
    const worker = drive();
    worker.load(gridAt(1));
    worker.update();
    const { version } = worker.held;
    const moved = { ...gridAt(1), datum: -48 };
    worker.load(moved);
    expect(worker.update()).toBe(false);
    expect(worker.held.version).not.toBe(version);
    expect(worker.held.grid).toBe(moved);
  });

  // Why this test matters: a gap is filled with a height, and a builder reads
  // that height. How many posts were gaps shows in no building.
  it("compares a filled gap by its height, not by its being a gap", () => {
    const worker = drive();
    worker.load({ ...gridAt(1), missing: 2 });
    worker.update();
    worker.load(gridAt(1));
    expect(worker.update()).toBe(false);
    worker.load({
      ...gridAt(1),
      missing: 2,
      heights: Float32Array.of(1, 1, 3, 3),
    });
    expect(worker.update()).toBe(true);
  });
});
