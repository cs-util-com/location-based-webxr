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
import { createTerrainCycle, type TerrainState } from "./terrain-cycle.js";
import { createHeldTerrain } from "./worker/held-terrain.js";
import { createTerrainLoads } from "./worker/terrain-loads.js";
import { createTerrainUpgradeSink } from "./worker/terrain-upgrade-sink.js";

const PLACE: LatLng = { lat: 49.4118, lng: 8.7106 };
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
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const atMs = Date.now() - start;
    const delayMs = delayOf(url, atMs);
    return new Promise<Response>((resolve, reject) => {
      if (delayMs !== Infinity) {
        setTimeout(() => resolve(new Response(new Uint8Array([1]))), delayMs);
      }
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
  }) as typeof fetch;
  return { fetchImpl };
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
  });
  return {
    go: (centre: LatLng) => load({ centre, frameOrigin: PLACE }),
    held,
    applied,
    failures,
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
    });
  }
});
