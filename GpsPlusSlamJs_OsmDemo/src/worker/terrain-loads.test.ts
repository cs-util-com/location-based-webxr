/**
 * When the ground beyond the near square joins it, on a clock of the test's
 * own: the sources are fakes that answer after a set time.
 *
 * Why these tests matter: the ground under the user must never wait for the
 * far hills, and every change of the held heights costs a rebuild of the whole
 * city. So the far heights come with the first reply or with one upgrade, and
 * an answer that brings nothing must cost nothing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createHeightfieldCache,
  enuFrameAt,
  gridOffsets,
  type ElevationProvider,
  type HeightfieldData,
} from "osm-h3";

import { groundCentre } from "./build-window.js";
import { createHeldTerrain } from "./held-terrain.js";
import {
  createTerrainLoads,
  OUTER_WAIT_MS,
  type TerrainRequest,
} from "./terrain-loads.js";

const ORIGIN = { lat: 49.4118, lng: 8.7106 };
const FRAME = enuFrameAt(ORIGIN);
const EXTENT_M = 96;
const SPACING_M = 12;
const RING = { extentM: 192, spacingM: 48 };

const at = (x: number, y: number) => FRAME.toLatLng({ x, y });

/** Metres east of the origin, in another map cell. */
const NEXT_CELL_M = 3000;

/** The lattice point the ground of a place is centred on. */
const centreAt = (x: number, y: number) => {
  const cell = FRAME.toEnu(groundCentre(at(x, y)));
  const onLattice = (metres: number) =>
    Math.round(metres / RING.spacingM) * RING.spacingM;
  return { x: onLattice(cell.x), y: onLattice(cell.y) };
};

const requestAt = (x: number, y: number): TerrainRequest => ({
  centre: at(x, y),
  frameOrigin: ORIGIN,
  extentM: EXTENT_M,
  spacingM: SPACING_M,
  outer: RING,
});

/** A request from the middle of the ground, on its near square. */
const middle = centreAt(0, 0);
const atMiddle = requestAt(middle.x, middle.y);

const after = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

interface Course {
  /** When the near heights are there. */
  readonly nearMs?: number;
  /** No near height arrives at all. */
  readonly nearMissing?: boolean;
  /** Near posts the store holds nothing for. */
  readonly nearUnheld?: number;
  /** Near posts that hold the mean of the others. */
  readonly nearMeanFilled?: number;
  /** When the near source's better answer arrives; absent: none is due. */
  readonly upgradeMs?: number;
  /** Whether the store refuses that better answer. */
  readonly upgradeRefused?: boolean;
  /** When the outer heights are there. */
  readonly outerMs?: number;
  /** The outer heights; `undefined` is a failed tile. */
  readonly outerHeight?: number | undefined;
  /**
   * The globe's heights at the rim, as the page beside the globe asks for
   * them; absent: no globe. `undefined` is a failed tile.
   */
  readonly rimHeight?: number | undefined;
  /** When the globe's heights at the rim are there. */
  readonly rimMs?: number;
  /** How much the near ground rises per metre to the east. */
  readonly slope?: number;
}

/** The loads on fake sources: near ground at 100 m, at 110 once upgraded. */
function start(course: Course) {
  const held = createHeldTerrain();
  let nearHeight = 100;
  let pending = 0;
  let upgrade = Promise.resolve();
  const sampledAt: { x: number; y: number }[] = [];
  const outerSignals: (AbortSignal | undefined)[] = [];

  const terrainField = {
    meanFilledCount: course.nearMeanFilled ?? 0,
    async ensureAround() {
      await after(course.nearMs ?? 0);
      if (course.upgradeMs === undefined) return;
      pending = 1;
      upgrade = after(course.upgradeMs).then(() => {
        pending = 0;
        if (course.upgradeRefused === true) return;
        nearHeight = 110;
        held.heightsChanged();
      });
    },
    sampleGrid({
      centreEnu,
      extentM,
      spacingM,
    }: {
      centreEnu?: { x: number; y: number };
      extentM: number;
      spacingM: number;
    }): HeightfieldData {
      const side = (extentM * 2) / spacingM + 1;
      const centre = centreEnu ?? { x: 0, y: 0 };
      sampledAt.push(centre);
      const { slope = 0 } = course;
      return {
        heights: Float32Array.from(
          { length: side * side },
          (_, i) =>
            nearHeight + slope * (centre.x - extentM + (i % side) * spacingM),
        ),
        side,
        extentM,
        centreEnu: centre,
        datum: nearHeight,
        hasData: course.nearMissing !== true,
        missing: course.nearUnheld ?? 0,
        total: side * side,
        reliefM: 0,
        nearReliefM: 0,
      };
    },
  };
  const outerProvider: ElevationProvider = {
    attribution: "test",
    sourceId: "outer",
    async elevationAt(positions, signal) {
      outerSignals.push(signal);
      // Like the tile provider, it rejects at once when it is stopped.
      await new Promise<void>((resolve, reject) => {
        signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
        void after(course.outerMs ?? 0).then(resolve);
      });
      const height = "outerHeight" in course ? course.outerHeight : 105;
      return positions.map(() => height);
    },
  };
  const rimProvider: ElevationProvider = {
    attribution: "test",
    sourceId: "rim",
    async elevationAt(positions) {
      await after(course.rimMs ?? 0);
      return positions.map(() => course.rimHeight);
    },
  };
  const loads = createTerrainLoads({
    terrainField,
    demProvider: {
      sourceId: "near",
      stats: {
        servedBy: "near",
        upgrades: 0,
        preferredWins: 0,
        fastWins: 0,
        emptyBatches: 0,
      },
      get upgradesPending() {
        return pending;
      },
      awaitUpgrades: () => upgrade,
    },
    outerProvider,
    ...("rimHeight" in course ? { rimProvider } : {}),
    held,
    updatesInFlight: () => 0,
    loaded: () => undefined,
  });
  const live = new AbortController().signal;
  return { loads, held, live, sampledAt, outerSignals };
}

/** Runs the fake clock until `call` settled; its value and the time it took. */
async function timed<T>(call: Promise<T>): Promise<{ value: T; ms: number }> {
  const from = Date.now();
  let end: number | undefined;
  const done = call.finally(() => {
    end = Date.now();
  });
  done.catch(() => undefined);
  while (end === undefined) await vi.advanceTimersByTimeAsync(10);
  return { value: await done, ms: end - from };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createTerrainLoads", () => {
  // Why this test matters: a slightly later far ground must not cost the
  // rebuild of the whole city that an upgrade costs.
  it("replies once with both when the outer heights come 0.2 s later", async () => {
    const { loads, live } = start({ nearMs: 500, outerMs: 700 });
    const { value, ms } = await timed(loads.load(requestAt(0, 0), live));
    expect(value.field?.extentM).toBe(RING.extentM);
    expect(value.field?.fine).toEqual({ side: 17, extentM: EXTENT_M });
    expect(value.upgradePending).toBe(false);
    expect(ms).toBe(700);
  });

  // Why this test matters: the ground under the user waits 0.3 s at most, and
  // the far ground then costs one rebuild, not more.
  it("replies with the near heights and brings later outer ones as one upgrade", async () => {
    const { loads, held, live } = start({ nearMs: 500, outerMs: 2500 });
    const first = await timed(loads.load(requestAt(0, 0), live));
    expect(first.ms).toBe(500 + OUTER_WAIT_MS);
    expect(first.value.field?.extentM).toBe(EXTENT_M);
    expect(first.value.field?.fine).toBeUndefined();
    expect(first.value.upgradePending).toBe(true);
    held.meshBuilt(requestAt(0, 0).centre);

    const second = await timed(loads.upgrade(requestAt(0, 0), live));
    expect(second.value.field?.extentM).toBe(RING.extentM);
    expect(second.value.meshOutdated).toBe(true);
    expect(second.value.upgradePending).toBe(false);
    expect(first.ms + second.ms).toBe(2500);
  });

  // Why this test matters: on a walk the near source's better answer is due at
  // every step for seconds. Held back for it, the far ground would drop to the
  // near square and come back each time.
  it("joins outer heights that are there while a near upgrade is still due", async () => {
    const { loads, held, live } = start({
      nearMs: 500,
      upgradeMs: 3000,
      outerMs: 100,
    });
    const first = await timed(loads.load(atMiddle, live));
    expect(first.ms).toBe(500);
    expect(first.value.field?.extentM).toBe(RING.extentM);
    expect(first.value.field?.datum).toBe(100);
    expect(first.value.upgradePending).toBe(true);
    held.meshBuilt(atMiddle.centre);

    const second = await timed(loads.upgrade(atMiddle, live));
    expect(second.value.field?.extentM).toBe(RING.extentM);
    expect(second.value.field?.datum).toBe(110);
    expect(second.value.meshOutdated).toBe(true);
    expect(second.value.upgradePending).toBe(false);
  });

  // Why this test matters: the far ground does not depend on the near source's
  // race. A refused near answer must not cost it, nor rebuild the city for the
  // ground that is already drawn.
  it("keeps the outer heights without a rebuild when the near upgrade is refused", async () => {
    const { loads, held, live } = start({
      upgradeMs: 3000,
      upgradeRefused: true,
    });
    await timed(loads.load(atMiddle, live));
    held.meshBuilt(atMiddle.centre);
    const { value } = await timed(loads.upgrade(atMiddle, live));
    expect(value.field?.extentM).toBe(RING.extentM);
    expect(value.field?.datum).toBe(100);
    expect(value.meshOutdated).toBe(false);
  });

  // Why this test matters: each change of the reach is seen as hills that go
  // and come back, and each move of the stamp rebuilds the whole city.
  it("keeps the far ground on a walk and rebuilds once per place", async () => {
    const { loads, held, live } = start({
      nearMs: 200,
      upgradeMs: 2000,
      upgradeRefused: true,
      outerMs: 100,
    });
    const before = held.gridStamp;
    for (const [i, x] of [0, NEXT_CELL_M].entries()) {
      const request = requestAt(x, 0);
      const loaded = await timed(loads.load(request, live));
      expect(loaded.value.field?.extentM).toBe(RING.extentM);
      expect(loaded.value.upgradePending).toBe(true);
      held.meshBuilt(request.centre);
      const upgraded = await timed(loads.upgrade(request, live));
      expect(upgraded.value.field?.extentM).toBe(RING.extentM);
      expect(upgraded.value.meshOutdated).toBe(false);
      expect(held.gridStamp).toBe(before + i + 1);
    }
  });

  // Why this test matters: other heights build every cell of the city again,
  // half a minute of work. A walk or a tap inside the user's map cell must read
  // the very same ones, and only another cell brings another ground.
  it("rebuilds nothing when a load brings the heights that are held", async () => {
    const { loads, held, live } = start({ nearMs: 200, outerMs: 100 });
    await timed(loads.load(requestAt(0, 0), live));
    const stamp = held.gridStamp;
    for (const x of [0, 20, 300, -90]) {
      expect(groundCentre(at(x, 0))).toEqual(groundCentre(ORIGIN));
      held.meshBuilt(requestAt(x, 0).centre);
      const { value } = await timed(loads.load(requestAt(x, 0), live));
      expect(value.meshOutdated).toBe(false);
      expect(held.gridStamp).toBe(stamp);
    }
    await timed(loads.load(requestAt(NEXT_CELL_M, 0), live));
    expect(held.gridStamp).not.toBe(stamp);
  });

  // Why this test matters: one far tile can stall for up to 45 s. The better
  // ground under the user must not wait for it, nor the far ground be lost.
  it("replies with better near heights while a far tile stalls", async () => {
    const { loads, held, live } = start({
      nearMs: 500,
      upgradeMs: 3000,
      outerMs: 20_000,
    });
    const request = requestAt(0, 0);
    const first = await timed(loads.load(request, live));
    held.meshBuilt(request.centre);
    const second = await timed(loads.upgrade(request, live));
    expect(first.ms + second.ms).toBe(500 + 3000 + OUTER_WAIT_MS);
    expect(second.value.field?.datum).toBe(110);
    expect(second.value.field?.extentM).toBe(EXTENT_M);
    expect(second.value.upgradePending).toBe(true);
    held.meshBuilt(request.centre);

    const third = await timed(loads.upgrade(request, live));
    expect(first.ms + second.ms + third.ms).toBe(20_000);
    expect(third.value.field?.extentM).toBe(RING.extentM);
    expect(third.value.meshOutdated).toBe(true);
    expect(third.value.upgradePending).toBe(false);
  });

  // Why this test matters: a failed tile changes nothing on the screen, so
  // rebuilding the city for it would be work for an identical picture.
  it("raises no rebuild for outer heights that failed or do not fit", async () => {
    for (const outerHeight of [undefined, 200]) {
      const { loads, held, live } = start({ outerMs: 2000, outerHeight });
      await timed(loads.load(requestAt(0, 0), live));
      held.meshBuilt(requestAt(0, 0).centre);
      const stamp = held.gridStamp;
      const { value } = await timed(loads.upgrade(requestAt(0, 0), live));
      expect(value.field?.extentM).toBe(EXTENT_M);
      expect(value.meshOutdated).toBe(false);
      expect(held.gridStamp).toBe(stamp);
    }
  });

  // Why this test matters: the page asks again for heights that are missing,
  // and only the worker can tell a failed tile from one that does not fit. An
  // answer that does not fit is the same on every try.
  it("says which heights are missing, and not of ones that do not fit", async () => {
    const missingWith = async (course: Course) => {
      const { loads, live } = start(course);
      const { value } = await timed(loads.load(requestAt(0, 0), live));
      return value.heightsMissing;
    };
    expect(await missingWith({})).toBeUndefined();
    expect(await missingWith({ outerHeight: 200 })).toBeUndefined();
    expect(await missingWith({ outerHeight: undefined })).toBe("far");
    expect(await missingWith({ nearMissing: true })).toBe("near");
    // A gap in the near ground, whether its posts hold nothing or a mean; it
    // is told before the far one, as it is under the user.
    expect(await missingWith({ nearUnheld: 1 })).toBe("part");
    expect(await missingWith({ nearMeanFilled: 1 })).toBe("part");
    expect(
      await missingWith({ nearMeanFilled: 1, outerHeight: undefined }),
    ).toBe("part");
    // Still on its way is not missing.
    expect(await missingWith({ outerMs: 5000 })).toBeUndefined();
  });

  // Why this test matters: the old place's hills around the new place would
  // look like land.
  it("drops the outer answer of a place that was left", async () => {
    const { loads, held, live, outerSignals } = start({ outerMs: 5000 });
    await timed(loads.load(requestAt(0, 0), live));
    const late = loads.upgrade(requestAt(0, 0), live);
    late.catch(() => undefined);
    const moved = await timed(loads.load(requestAt(NEXT_CELL_M, 0), live));
    expect(outerSignals.map((signal) => signal?.aborted)).toEqual([
      true,
      false,
    ]);
    await expect(late).rejects.toMatchObject({ name: "AbortError" });
    const { x } = centreAt(NEXT_CELL_M, 0);
    expect(x).not.toBe(centreAt(0, 0).x);
    expect(moved.value.centreEnu.x).toBeCloseTo(x, 6);
    expect(held.grid?.centreEnu.x).toBeCloseTo(x, 6);
  });

  // Why this test matters: a load the page gave up must not write the held
  // grid, and must stop its own downloads.
  it("stops with the load that asked", async () => {
    const { loads, held, outerSignals } = start({ outerMs: 5000 });
    const stop = new AbortController();
    const load = loads.load(requestAt(0, 0), stop.signal);
    load.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(100);
    stop.abort();
    await vi.advanceTimersByTimeAsync(OUTER_WAIT_MS);
    await expect(load).rejects.toMatchObject({ name: "AbortError" });
    expect(outerSignals[0]?.aborted).toBe(true);
    expect(held.grid).toBeUndefined();
    expect(loads.centre).toBeUndefined();
  });

  // Why this test matters: the ground and the box of a build lie around the same
  // point, the middle of the user's map cell, or the houses at one side would
  // stand beyond the ground. On the lattice the far hills are read at the same
  // points from every cell. The place the user asked for
  // stays the name of the load, or the city would wait for a ground that never
  // comes.
  it("centres the ground on the user's map cell and keeps the user's own place", async () => {
    const { loads, live, sampledAt } = start({});
    const request = requestAt(30, -70);
    const { value } = await timed(loads.load(request, live));
    const { x, y } = centreAt(30, -70);
    expect(sampledAt[0]?.x).toBeCloseTo(x, 6);
    expect(sampledAt[0]?.y).toBeCloseTo(y, 6);
    expect(value.field?.centreEnu).toEqual(value.centreEnu);
    expect(loads.centre).toMatchObject(request.centre);
    expect(loads.frameOrigin).toEqual(ORIGIN);
  });

  // Why this test matters: the camera turns round a point at height zero over
  // the user. On a slope the middle of the cell lies far above or below them,
  // and measured from there the camera would look into the hill or at the sky.
  // The zero must still not pass for other heights, or each tap on a slope would
  // build the whole city again.
  it("measures the heights from the ground under the user, wherever in the cell", async () => {
    const wide = { extentM: 2400, outer: { extentM: 3600, spacingM: 48 } };
    const { loads, held, live } = start({ slope: 0.01, outerHeight: 110 });
    const stamps: number[] = [];
    for (const x of [0, 300]) {
      const request = { ...requestAt(x, 0), ...wide };
      const { value } = await timed(loads.load(request, live));
      const ground = createHeightfieldCache()(value.field);
      expect(ground?.heightAt({ x, y: 0 })).toBeCloseTo(0, 3);
      expect(ground?.heightAt({ x: x + 100, y: 0 })).toBeCloseTo(1, 3);
      stamps.push(held.gridStamp);
    }
    expect(new Set(stamps).size).toBe(1);
  });

  // Why this test matters: in AR the heights are measured from the ellipsoid. A
  // zero under the user there would put the whole city a hundred metres off.
  it("leaves the zero of heights above the ellipsoid alone", async () => {
    const { loads, live } = start({ slope: 0.01 });
    const request = { ...requestAt(300, 0), geoidUndulationM: 47 };
    const { value } = await timed(loads.load(request, live));
    expect(value.field?.datum).toBe(100);
  });

  // Why this test matters: a page that does not ask for the far ground must not
  // pay for it: no download, no wait, and the square centred on the user.
  it("gives a request without an outer part the near square alone", async () => {
    const { loads, live, sampledAt, outerSignals } = start({});
    const request = { ...requestAt(30, -70), outer: undefined };
    const { value, ms } = await timed(loads.load(request, live));
    expect(value.field?.extentM).toBe(EXTENT_M);
    expect(value.upgradePending).toBe(false);
    expect(ms).toBeLessThanOrEqual(10);
    expect(sampledAt[0]?.x).toBeCloseTo(30, 6);
    expect(outerSignals).toHaveLength(0);
  });

  describe("beside the globe", () => {
    /** The held grid's border posts, and those of the near square in it. */
    function partsOf(field: HeightfieldData) {
      const lines = gridOffsets(field);
      const last = field.side - 1;
      const rim: number[] = [];
      const inner: number[] = [];
      for (let row = 0; row <= last; row++) {
        for (let col = 0; col <= last; col++) {
          const height = field.heights[row * field.side + col] ?? NaN;
          const fromMiddleM = Math.max(
            Math.abs(lines[col] ?? NaN),
            Math.abs(lines[row] ?? NaN),
          );
          if (fromMiddleM === field.extentM) rim.push(height);
          else if (fromMiddleM <= (field.fine?.extentM ?? NaN)) {
            inner.push(height);
          }
        }
      }
      return { rim, inner };
    }

    /** A near square that ends more than a band inside the rim. */
    const WIDE: TerrainRequest = {
      ...requestAt(0, 0),
      extentM: 720,
      outer: { extentM: 1104, spacingM: 48 },
    };

    // Why this test matters: the city square sits in a hole of the globe's
    // terrain. Its rim must stand at the globe's heights on all four sides, or
    // a step shows from above.
    it("brings the held grid's rim to the globe's heights", async () => {
      const { loads, live } = start({ rimHeight: 130, outerMs: 100 });
      const { value } = await timed(loads.load(WIDE, live));
      const field = value.field;
      expect(field?.extentM).toBe(1104);
      const { rim, inner } = partsOf(field as HeightfieldData);
      expect(rim.filter((height) => Math.abs(height - 130) > 0.5)).toEqual([]);
      expect(new Set(inner)).toEqual(new Set([100]));
    });

    // Why this test matters: the ground is drawn from the reply's grid, and the
    // buildings, roads and trees stand on the held one. Only if both are the
    // same blended heights does nothing float or sink in the band.
    it("holds the blended grid that it replies with", async () => {
      const { loads, held, live } = start({ rimHeight: 130 });
      const { value } = await timed(loads.load(WIDE, live));
      expect(held.grid).toBe(value.field);
      const ground = createHeightfieldCache()(held.grid);
      const edge = (value.field?.extentM ?? NaN) - 6;
      const standing = [
        [edge, 0],
        [0, -edge],
        [-edge, edge],
      ].map(
        // `heightAt` reads above the grid's datum; the globe's are raw.
        ([x = 0, y = 0]) =>
          (ground?.heightAt({
            x: x + value.centreEnu.x,
            y: y + value.centreEnu.y,
          }) ?? NaN) + (held.grid?.datum ?? NaN),
      );
      for (const height of standing) {
        expect(height).toBeGreaterThan(125);
        expect(height).toBeLessThanOrEqual(130);
      }
    });

    // Why this test matters: the globe's tiles at the rim are a download of
    // their own. When one fails the far ground stays, without a blend; the
    // wall under the edge then hides the step as before.
    it("keeps the outer part unblended when the globe's heights fail", async () => {
      const { loads, live } = start({ rimHeight: undefined });
      const { value } = await timed(loads.load(WIDE, live));
      expect(value.field?.extentM).toBe(1104);
      const { rim } = partsOf(value.field as HeightfieldData);
      expect(new Set(rim)).toEqual(new Set([105]));
    });

    // Why this test matters: the outer part and its rim come as one, or the
    // city would be rebuilt once for each.
    it("brings the rim with the outer part in one upgrade", async () => {
      const { loads, held, live } = start({
        rimHeight: 130,
        outerMs: 100,
        rimMs: 2000,
      });
      const first = await timed(loads.load(WIDE, live));
      expect(first.value.field?.extentM).toBe(720);
      held.meshBuilt(WIDE.centre);
      const second = await timed(loads.upgrade(WIDE, live));
      expect(second.value.field?.extentM).toBe(1104);
      expect(second.value.meshOutdated).toBe(true);
      const { rim } = partsOf(second.value.field as HeightfieldData);
      expect(new Set(rim.map(Math.round))).toEqual(new Set([130]));
    });

    // Why this test matters: without a rim provider (the worker gives none
    // away from the globe, see dem-provider.test.ts) the heights must stay
    // exactly today's.
    it("blends nothing without a rim provider", async () => {
      const { loads, live } = start({});
      const { value } = await timed(loads.load(WIDE, live));
      const { rim, inner } = partsOf(value.field as HeightfieldData);
      expect(new Set(rim)).toEqual(new Set([105]));
      expect(new Set(inner)).toEqual(new Set([100]));
    });
  });
});
