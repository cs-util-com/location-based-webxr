import { describe, expect, it } from "vitest";
import type { LatLng } from "osm-h3";

import { createForestGround } from "./forest-ground.js";

/** A held terrain stand-in: its sampler returns `height` everywhere. */
interface Grid {
  readonly height: number;
}

function setup() {
  const held: { terrain: Grid | undefined; origin: LatLng | undefined } = {
    terrain: undefined,
    origin: undefined,
  };
  const ground = createForestGround<Grid>({
    held: () => held,
    fieldOf: (terrain) =>
      terrain === undefined ? undefined : { heightAt: () => terrain.height },
  });
  return { held, ground };
}

const ORIGIN: LatLng = { lat: 50, lng: 8 };

describe("createForestGround", () => {
  // WHY THIS TEST MATTERS. The forest cache keeps each tile with the stamp
  // of the heights it stands on and re-heights it when the stamp moves. The
  // stamp must move exactly when the sampled grid the trees read is
  // replaced: a stamp bumped earlier (when the DEM cache changes, before
  // the grid is sampled again) would cache a tile built on the old heights
  // under the new stamp, and it would never be re-heighted.
  it("moves the stamp when the held grid is replaced, and only then", () => {
    const t = setup();
    t.held.terrain = { height: 3 };
    t.held.origin = ORIGIN;
    const first = t.ground();
    expect(first.heightAt(50.001, 8.001)).toBe(3);
    expect(t.ground().stamp).toBe(first.stamp);

    t.held.terrain = { height: 9 };
    const second = t.ground();
    expect(second.stamp).not.toBe(first.stamp);
    expect(second.heightAt(50.001, 8.001)).toBe(9);
    expect(t.ground().stamp).toBe(second.stamp);

    t.held.origin = { ...ORIGIN };
    expect(t.ground().stamp).not.toBe(second.stamp);
  });

  // WHY: the heights a reply carries must be those of its stamp; a sampler
  // read later would mix a new grid into a tile cached under the old stamp.
  it("samples the grid of its own stamp, and flat zero with none", () => {
    const t = setup();
    expect(t.ground().heightAt(50, 8)).toBe(0);
    t.held.terrain = { height: 4 };
    t.held.origin = ORIGIN;
    const held = t.ground();
    t.held.terrain = { height: 11 };
    expect(held.heightAt(50, 8)).toBe(4);
  });
});
