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
  enuFrameAt,
  type ElevationProvider,
  type HeightfieldData,
} from "osm-h3";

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

const requestAt = (x: number, y: number): TerrainRequest => ({
  centre: at(x, y),
  frameOrigin: ORIGIN,
  extentM: EXTENT_M,
  spacingM: SPACING_M,
  outer: RING,
});

const after = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

interface Course {
  /** When the near heights are there. */
  readonly nearMs?: number;
  /** When the near source's better answer arrives; absent: none is due. */
  readonly upgradeMs?: number;
  /** Whether the store refuses that better answer. */
  readonly upgradeRefused?: boolean;
  /** When the outer heights are there. */
  readonly outerMs?: number;
  /** The outer heights; `undefined` is a failed tile. */
  readonly outerHeight?: number | undefined;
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
    meanFilledCount: 0,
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
      return {
        heights: new Float32Array(side * side).fill(nearHeight),
        side,
        extentM,
        centreEnu: centre,
        datum: nearHeight,
        hasData: true,
        missing: 0,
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
    const first = await timed(loads.load(requestAt(0, 0), live));
    expect(first.ms).toBe(500);
    expect(first.value.field?.extentM).toBe(RING.extentM);
    expect(first.value.field?.datum).toBe(100);
    expect(first.value.upgradePending).toBe(true);
    held.meshBuilt(requestAt(0, 0).centre);

    const second = await timed(loads.upgrade(requestAt(0, 0), live));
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
    await timed(loads.load(requestAt(0, 0), live));
    held.meshBuilt(requestAt(0, 0).centre);
    const { value } = await timed(loads.upgrade(requestAt(0, 0), live));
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
    for (const [i, x] of [0, 480].entries()) {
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

  // Why this test matters: one far tile can stall for up to 30 s. The better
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

  // Why this test matters: the old place's hills around the new place would
  // look like land.
  it("drops the outer answer of a place that was left", async () => {
    const { loads, held, live, outerSignals } = start({ outerMs: 5000 });
    await timed(loads.load(requestAt(0, 0), live));
    const late = loads.upgrade(requestAt(0, 0), live);
    late.catch(() => undefined);
    const moved = await timed(loads.load(requestAt(480, 0), live));
    expect(outerSignals.map((signal) => signal?.aborted)).toEqual([
      true,
      false,
    ]);
    await expect(late).rejects.toMatchObject({ name: "AbortError" });
    expect(moved.value.centreEnu.x).toBeCloseTo(480, 6);
    expect(held.grid?.centreEnu.x).toBeCloseTo(480, 6);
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

  // Why this test matters: read at other points after each small step, the far
  // hills would shift a little at every load. The place the user asked for
  // stays the name of the load, or the city would wait for a ground that never
  // comes.
  it("centres the ground on a fixed lattice and keeps the user's own place", async () => {
    const { loads, live, sampledAt } = start({});
    const request = requestAt(30, -70);
    const { value } = await timed(loads.load(request, live));
    expect(sampledAt[0]?.x).toBeCloseTo(48, 6);
    expect(sampledAt[0]?.y).toBeCloseTo(-48, 6);
    expect(value.field?.centreEnu).toEqual(value.centreEnu);
    expect(loads.centre).toMatchObject(request.centre);
    expect(loads.frameOrigin).toEqual(ORIGIN);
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
});
