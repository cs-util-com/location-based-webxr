/**
 * Height tiles that come late, through the page's terrain cycle and the
 * worker's real load, on a clock of the test's own. Only the network, the
 * image decoder and the thread boundary are fakes.
 *
 * Why these tests matter: each part has tests of its own, and all of them
 * passed while a slow answer left the city on flat ground for good. The page
 * says nothing then, and in a hilly place the city stands far too low
 * against the globe's land.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTerrainField,
  MemoryBlobStore,
  type DecodedImage,
  type LatLng,
} from "osm-h3";

import { createDemProvider, createOuterDemProvider } from "./dem-provider.js";
import { HEIGHTS_MISSING_NOTICE } from "./terrain-note.js";
import { createTerrainCycle, type TerrainState } from "./terrain-cycle.js";
import { createHeldTerrain } from "./worker/held-terrain.js";
import { createTerrainLoads } from "./worker/terrain-loads.js";
import { createTerrainUpgradeSink } from "./worker/terrain-upgrade-sink.js";

const PLACE: LatLng = { lat: 49.4118, lng: 8.7106 };
const NEXT_PLACE: LatLng = { lat: 49.4168, lng: 8.7106 };
const NEAR_M = 96;
const FAR_M = 192;
/** What every tile of the fake network says: 32768 is the encoding's zero. */
const HEIGHT_M = 522;

const decodePng = (): Promise<DecodedImage> =>
  Promise.resolve({
    width: 1,
    height: 1,
    data: new Uint8ClampedArray([130, 10, 0, 255]),
  });

/** How long the answer to `url`, asked at `atMs`, takes; `Infinity`: none. */
type Delay = (url: string, atMs: number) => number;

/** A network that answers late, and stops with the request's signal. */
function lateNetwork(delayOf: Delay) {
  const start = Date.now();
  const askedAtS: number[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const atMs = Date.now() - start;
    askedAtS.push(Math.round(atMs / 1000));
    const delayMs = delayOf(url, atMs);
    return new Promise<Response>((resolve, reject) => {
      if (delayMs !== Infinity) {
        setTimeout(() => resolve(new Response(new Uint8Array([1]))), delayMs);
      }
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
  }) as typeof fetch;
  return { fetchImpl, askedAtS: () => [...new Set(askedAtS)] };
}

/** The page's cycle over the worker's load. */
function openPage(delayOf: Delay) {
  const start = Date.now();
  const network = lateNetwork(delayOf);
  const store = new MemoryBlobStore();
  const shared = { store, decodePng, fetchImpl: network.fetchImpl };
  const held = createHeldTerrain();
  const sink: { apply?: ReturnType<typeof createTerrainUpgradeSink> } = {};
  const demProvider = createDemProvider({
    ...shared,
    onUpgrade: (positions, heights) => sink.apply?.(positions, heights),
  });
  const terrainField = createTerrainField({ provider: demProvider });
  sink.apply = createTerrainUpgradeSink(terrainField, () =>
    held.heightsChanged(),
  );
  const loads = createTerrainLoads({
    terrainField,
    demProvider,
    outerProvider: createOuterDemProvider(shared),
    held,
    updatesInFlight: () => 0,
    loaded: () => undefined,
  });

  const applied: { atS: number; state: TerrainState }[] = [];
  const failures: unknown[] = [];
  const missing: number[] = [];
  const load = createTerrainCycle({
    worker: {
      call: (kind, payload, { signal }) =>
        kind === "terrain"
          ? loads.load(payload, signal)
          : loads.upgrade(payload, signal),
    },
    extentM: NEAR_M,
    spacingM: 12,
    outer: { extentM: FAR_M, spacingM: 48 },
    apply: (state) => {
      const atS = Math.round((Date.now() - start) / 1000);
      applied.push({ atS, state });
      // The city stands on whatever ground there is.
      held.meshBuilt(PLACE);
    },
    onFailed: (error) => failures.push(error),
    onUpgradeFailed: (error) => failures.push(error),
    onHeightsMissing: () =>
      missing.push(Math.round((Date.now() - start) / 1000)),
  });
  return {
    go: (centre: LatLng) => load({ centre, frameOrigin: PLACE }),
    load,
    held,
    applied,
    failures,
    missing,
    askedAtS: network.askedAtS,
    /** When ground with heights was put under the city, and how far it goes. */
    grounds: () =>
      applied.flatMap(({ atS, state: { field } }) =>
        field === undefined ? [] : [{ atS, reachM: field.extentM }],
      ),
    /** How often the standing city had to be built again. */
    rebuilds: () =>
      applied.filter(({ state }) => state.meshOutdated === true).length,
  };
}

const seconds = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);

beforeEach(() => {
  vi.useFakeTimers();
  // The platform's own runs on real time, which the fake clock does not move.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const limit = new AbortController();
    setTimeout(
      () => limit.abort(new DOMException("too slow", "TimeoutError")),
      ms,
    );
    return limit.signal;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("height tiles that come late", () => {
  for (const delayS of [5, 9, 11, 13, 15, 22, 29, 30, 31, 44]) {
    // Why this test matters: past the limit on the first reply the city is
    // built on flat ground, and the answer that then comes is the only thing
    // that can lift it. It must do so once: each change rebuilds the city.
    it(`puts the city on its ground once when every tile takes ${delayS} s`, async () => {
      const page = openPage(() => delayS * 1000);
      void page.go(PLACE);
      await seconds(100);
      expect(page.grounds()).toEqual([{ atS: delayS, reachM: FAR_M }]);
      expect(page.held.grid?.datum).toBe(HEIGHT_M);
      // Until 12 s the city still waits for its ground.
      expect(page.rebuilds()).toBe(delayS < 12 ? 0 : 1);
      expect(page.failures).toEqual([]);
      expect(page.missing).toEqual([]);
    });
  }

  // Why this test matters: an outage must not cost the ground for the whole
  // visit, and the city must move to it once, not once per try. 60 s is the
  // case of a server that is slower than a request may be, then recovers.
  for (const outageS of [20, 60, 100, 300]) {
    it(`brings the ground by itself after an outage of ${outageS} s`, async () => {
      const page = openPage((_url, atMs) =>
        atMs < outageS * 1000 ? Infinity : 1000,
      );
      void page.go(PLACE);
      await seconds(600);
      expect(page.grounds()).toHaveLength(1);
      expect(page.grounds()[0]?.reachM).toBe(FAR_M);
      expect(page.rebuilds()).toBe(1);
      expect(page.missing).toEqual([]);
    });
  }

  for (const delayS of [46, 60, Infinity]) {
    // Why this test matters: the height servers are free to use and must not
    // be asked for ever, and the user must learn that the flat ground is not
    // the real one. Said once, and only when no try is left.
    it(`stops after three more tries when a tile takes ${delayS} s, and says so once`, async () => {
      const page = openPage(() => delayS * 1000);
      void page.go(PLACE);
      await seconds(3600);
      // Each try ends after 45 s; the pauses are 30, 60 and 120 s.
      expect(page.askedAtS()).toEqual([0, 75, 180, 345]);
      expect(page.missing).toEqual([390]);
      expect(page.grounds()).toEqual([]);
      expect(page.failures).toEqual([]);
      // The view is not drawn again for a try that brought nothing.
      expect(page.applied.every(({ atS }) => atS <= 45)).toBe(true);
    });
  }

  // Why this test matters: the page stays usable while it waits. A move loads
  // the new place at once, and the old place's tries end with it: one of them
  // would put the old ground under the new city.
  it("loads the next place during a pause and drops the old place's tries", async () => {
    const page = openPage((_url, atMs) => (atMs < 60_000 ? Infinity : 1000));
    void page.go(PLACE);
    await seconds(60);
    expect(page.load.busy).toBe(false);
    void page.go(NEXT_PLACE);
    await seconds(600);
    expect(page.askedAtS()).toEqual([0, 60]);
    expect(page.grounds()).toEqual([{ atS: 61, reachM: FAR_M }]);
    expect(page.held.grid?.centreEnu.y).toBeGreaterThan(400);
  });

  // Why this test matters: "tries again when you move" is what the notice
  // promises after the last try.
  it("tries anew at the next place after the last try", async () => {
    const page = openPage((_url, atMs) => (atMs < 400_000 ? Infinity : 1000));
    void page.go(PLACE);
    await seconds(500);
    expect(page.missing).toEqual([390]);
    void page.go(NEXT_PLACE);
    await seconds(10);
    expect(page.grounds()).toEqual([{ atS: 501, reachM: FAR_M }]);
  });

  // Why this test matters: "terrain failed" told nobody what is wrong with the
  // picture, nor that waiting on this page or moving helps.
  it("names the heights and the next try in its notice", () => {
    expect(HEIGHTS_MISSING_NOTICE).toMatch(/heights are missing/);
    expect(HEIGHTS_MISSING_NOTICE).toMatch(/tries again/);
  });

  /** The land beyond the near square is read at zoom 11, the near at 13. */
  const isFar = (url: string): boolean => url.includes("/11/");

  // Why this test matters: with only the land around the city missing the
  // ground ended at the near square until the user moved.
  it("brings the land around the city when only that was missing", async () => {
    const page = openPage((url, atMs) =>
      isFar(url) && atMs < 60_000 ? Infinity : 1000,
    );
    void page.go(PLACE);
    await seconds(600);
    expect(page.grounds().at(-1)).toEqual({ atS: 76, reachM: FAR_M });
    // The near ground never goes while the page tries again.
    expect(page.applied.every(({ state }) => state.field !== undefined)).toBe(
      true,
    );
    expect(page.rebuilds()).toBe(1);
  });

  // Why this test matters: at a coast a far tile over open sea may not exist.
  // The ground under the city is right there, so an error would be noise.
  it("says nothing when only the land around the city stays missing", async () => {
    const page = openPage((url) => (isFar(url) ? Infinity : 1000));
    void page.go(PLACE);
    await seconds(3600);
    expect(page.missing).toEqual([]);
    expect(page.grounds().at(-1)?.reachM).toBe(NEAR_M);
    expect(page.rebuilds()).toBe(0);
    expect(page.askedAtS()).toHaveLength(4);
  });
});
