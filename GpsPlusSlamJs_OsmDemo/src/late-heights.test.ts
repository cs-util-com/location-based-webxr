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
  fromWorldPixel,
  heightfieldFrom,
  MemoryBlobStore,
  type DecodedImage,
  type HeightfieldData,
  type LatLng,
} from "osm-h3";

import { createDemProvider, createOuterDemProvider } from "./dem-provider.js";
import { createTerrainCycle, type TerrainState } from "./terrain-cycle.js";
import { createHeldTerrain } from "./worker/held-terrain.js";
import { createTerrainLoads } from "./worker/terrain-loads.js";
import { createTerrainUpgradeSink } from "./worker/terrain-upgrade-sink.js";

const PLACE: LatLng = { lat: 49.4118, lng: 8.7106 };
/** In another map cell: inside one the ground stays where it is. */
const NEXT_PLACE: LatLng = { lat: 49.4418, lng: 8.7106 };
const NEAR_M = 96;
const FAR_M = 192;
/** What every tile of the fake network says: 32768 is the encoding's zero. */
const HEIGHT_M = 522;

/** A tile of one height, given as metres above 512 in the answer's one byte. */
const decodePng = (bytes: ArrayBuffer): Promise<DecodedImage> => {
  const side = 256;
  const metres = new Uint8Array(bytes)[0] ?? 0;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < data.length; i += 4) data.set([130, metres, 0, 255], i);
  return Promise.resolve({ width: side, height: side, data });
};

/**
 * How long the answer to `url`, asked at `atMs`, takes. `Infinity`: none ever
 * comes. `"gone"`: the server has no such tile and says so after `GONE_MS`.
 */
type Delay = (url: string, atMs: number) => number | "gone";

/** A missing tile is told sooner than any tile of these tests is there. */
const GONE_MS = 200;

/** The height a tile says, metres. */
type HeightOf = (url: string) => number;
const sameHeight: HeightOf = () => HEIGHT_M;

/** A network that answers late, and stops with the request's signal. */
function lateNetwork(delayOf: Delay, heightOf: HeightOf) {
  const askedAtS: number[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const atMs = Date.now();
    askedAtS.push(Math.round(atMs / 1000));
    const delay = delayOf(url, atMs);
    const answer = (): Response =>
      delay === "gone"
        ? new Response(null, { status: 404 })
        : new Response(new Uint8Array([heightOf(url) - 512]));
    return new Promise<Response>((resolve, reject) => {
      if (delay !== Infinity) {
        setTimeout(() => resolve(answer()), delay === "gone" ? GONE_MS : delay);
      }
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
  }) as typeof fetch;
  return { fetchImpl, askedAtS: () => [...new Set(askedAtS)] };
}

/** The page's cycle over the worker's load. */
function openPage(
  delayOf: Delay,
  heightOf: HeightOf = sameHeight,
  { upgradeThrows }: { upgradeThrows?: "once" | "always" } = {},
) {
  const network = lateNetwork(delayOf, heightOf);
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
  /** Where the city stands: the place asked for last. */
  let place = PLACE;
  let upgradeThrown = false;
  const load = createTerrainCycle({
    worker: {
      call: (kind, payload, { signal }) => {
        if (kind === "terrain") return loads.load(payload, signal);
        if (
          upgradeThrows === "always" ||
          (upgradeThrows === "once" && !upgradeThrown)
        ) {
          upgradeThrown = true;
          return Promise.reject(new Error("the worker threw"));
        }
        return loads.upgrade(payload, signal);
      },
    },
    extentM: NEAR_M,
    spacingM: 12,
    outer: { extentM: FAR_M, spacingM: 48 },
    apply: (state) => {
      const atS = Math.round(Date.now() / 1000);
      applied.push({ atS, state });
      // The city stands on whatever ground there is.
      held.meshBuilt(place);
    },
    onFailed: (error) => failures.push(error),
    onUpgradeFailed: (error) => failures.push(error),
    onHeightsMissing: () => missing.push(Math.round(Date.now() / 1000)),
  });
  return {
    go: (centre: LatLng, frameOrigin: LatLng = PLACE) => {
      place = centre;
      return load({ centre, frameOrigin });
    },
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

/** The land beyond the near square is read at zoom 11, the near at 12 and 13. */
const isFar = (url: string): boolean => url.includes("/11/");

beforeEach(() => {
  // The page opens at 0, so the fake clock's time is the page's age.
  vi.useFakeTimers({ now: 0 });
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

  // Why this test matters: an upgrade can fail for a reason other than being
  // overtaken (the worker throws). Without a further try after a flat first
  // reply, the city would stay on flat ground for the whole visit with only a
  // message about finer ground. The try waits its pause like any other.
  it("asks again when the upgrade after a flat first reply fails", async () => {
    const page = openPage(
      (_url, atMs) => (atMs < 60_000 ? Infinity : 1000),
      sameHeight,
      { upgradeThrows: "once" },
    );
    void page.go(PLACE);
    await seconds(600);
    expect(page.failures).toHaveLength(1);
    expect(page.grounds()).toHaveLength(1);
    expect(page.grounds()[0]?.reachM).toBe(FAR_M);
    expect(page.held.grid?.datum).toBe(HEIGHT_M);
    // The first reply at the 12 s deadline, a try 30 s after it that waits out
    // the 45 s limit, and the next one 60 s after that.
    expect(page.askedAtS()).toEqual([0, 42, 147]);
  });

  // Why this test matters: after a failed upgrade the tries must still end,
  // and the user must still learn once that the flat ground is not the real one.
  it("says once that the heights are missing when they never come after a failed upgrade", async () => {
    const page = openPage(() => Infinity, sameHeight, {
      upgradeThrows: "once",
    });
    void page.go(PLACE);
    await seconds(3600);
    expect(page.failures).toHaveLength(1);
    // As above, then 147 + 45 + 120 = 312, and the last try ends 45 s later.
    expect(page.askedAtS()).toEqual([0, 42, 147, 312]);
    expect(page.missing).toEqual([357]);
    expect(page.grounds()).toEqual([]);
  });

  // Why this test matters: the same failure after a first reply WITH ground
  // still leaves something due (here the land around the city). Without a
  // further try that land would stay away until the user moves; and since the
  // city stands on real heights, a notice of missing heights would be false.
  it("asks again when the upgrade fails over real ground, and gives no notice", async () => {
    const page = openPage((url) => (isFar(url) ? Infinity : 1000), sameHeight, {
      upgradeThrows: "once",
    });
    void page.go(PLACE);
    await seconds(3600);
    expect(page.failures).toHaveLength(1);
    expect(page.missing).toEqual([]);
    // The first upgrade fails at 1 s, so the first try is at 31 s; each later
    // one starts after the 45 s its predecessor waits for the land, plus 60 or
    // 120 s. The try at 31 s cancels the first load's request for the land,
    // which is still out, and asks for it anew.
    expect(page.askedAtS()).toEqual([0, 31, 136, 301]);
    expect(page.grounds().at(-1)?.reachM).toBe(NEAR_M);
  });

  // Why this test matters: when every upgrade fails, every try ends on the
  // failure, the last one too. The city stands on real heights, so the notice
  // that they are missing must not come at the end either, while each failure
  // is still told.
  it("gives no notice over real ground when every upgrade fails", async () => {
    const page = openPage((url) => (isFar(url) ? Infinity : 1000), sameHeight, {
      upgradeThrows: "always",
    });
    void page.go(PLACE);
    await seconds(3600);
    expect(page.failures).toHaveLength(4);
    expect(page.missing).toEqual([]);
    expect(page.grounds().at(-1)?.reachM).toBe(NEAR_M);
  });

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

/**
 * Tiles of one window that answer after different times, or not at all.
 *
 * Why these tests matter: the four near tiles meet under the user, so one of
 * them is a quarter of the ground in sight. The heights of a tile that did
 * not come are made up from the others, and nothing on the page shows that:
 * the houses there float or sink.
 */
describe("near tiles that do not come together", () => {
  /**
   * The corner where four near tiles meet, inside one far tile: these are its
   * numbers at AWS's zoom 13, and at Mapterhorn's 12 it is a corner as well. It
   * is also the middle of its map cell, to 2 m: the ground lies around that
   * point, and this small square of it would not reach a user elsewhere.
   */
  const CORNER = { x: 858, y: 3114 };
  const CROSSING = fromWorldPixel({ x: CORNER.x * 256, y: CORNER.y * 256 }, 13);
  /** Which near tile at the crossing `url` is: NW 0, NE 1, SW 2, SE 3. */
  const quarterOf = (url: string): number | undefined => {
    const [zoom = 0, x = 0, y = 0] = (
      /\/(1[23])\/(\d+)\/(\d+)\./.exec(url) ?? []
    )
      .slice(1)
      .map(Number);
    const scale = 2 ** (13 - zoom);
    const east = x - CORNER.x / scale + 1;
    const south = y - CORNER.y / scale + 1;
    const near = [east, south].every((side) => side === 0 || side === 1);
    return near ? south * 2 + east : undefined;
  };
  /** The tile north-west of the crossing, the only one of another height. */
  const inA = (url: string): boolean => quarterOf(url) === 0;

  const A_M = 540;
  /** The heights in the middle of the north-west, NE, SW and SE quarter. */
  const TRUE_GROUND = [A_M, HEIGHT_M, HEIGHT_M, HEIGHT_M];

  const quartersOf = (grid: HeightfieldData | undefined): number[] => {
    if (grid === undefined) return [];
    const ground = heightfieldFrom(grid);
    return [
      { x: -48, y: 48 },
      { x: 48, y: 48 },
      { x: -48, y: -48 },
      { x: 48, y: -48 },
    ].map((at) => Math.round(ground.heightAt(at) + grid.datum));
  };

  function openAtCrossing(delayOf: Delay) {
    const page = openPage(delayOf, (url) => (inA(url) ? A_M : HEIGHT_M));
    void page.go(CROSSING, CROSSING);
    return {
      ...page,
      /** The ground every new part of the city is built on. */
      heldGround: () => quartersOf(page.held.grid),
      /** The ground on the screen: the last one the page was told of. */
      drawnGround: () => quartersOf(page.applied.at(-1)?.state.field),
    };
  }

  // Why this test matters: at a coast the far tiles do not exist and are
  // asked for again. A try can bring a near tile meanwhile; the worker then
  // builds on the new ground, and a page that is not told keeps the old one
  // under the standing houses. The next try
  // starts 30 s after the first load.
  it("shows a near tile that a further try brings while the far land stays missing", async () => {
    const page = openAtCrossing((url, atMs) =>
      isFar(url) || (inA(url) && atMs < 20_000) ? "gone" : 1000,
    );
    await seconds(20);
    expect(page.drawnGround()).toEqual([522, 522, 522, 522]);
    await seconds(580);
    expect(page.heldGround()).toEqual(TRUE_GROUND);
    expect(page.drawnGround()).toEqual(TRUE_GROUND);
    expect(page.rebuilds()).toBe(1);
    expect(page.missing).toEqual([]);
  });

  const isAws = (url: string): boolean => url.includes("amazonaws");
  /** The tile south-east of the crossing. */
  const inB = (url: string): boolean => quarterOf(url) === 3;

  // Why this test matters: with no answer after 12 s the city stands on flat
  // ground. The near tiles then come together when the slowest one is cut off
  // at 45 s, that one missing. Its quarter takes the mean of the others, and
  // with ground there and the far land in, nothing else asks for it again.
  // The next try starts 30 s after the 45.
  it("asks again for one near tile that was cut off when the others came late", async () => {
    const page = openAtCrossing((url, atMs) => {
      if (isAws(url)) return Infinity;
      if (inA(url)) return atMs < 60_000 ? Infinity : 1000;
      return isFar(url) ? 1000 : 20_000;
    });
    await seconds(60);
    expect(page.drawnGround()).toEqual([522, 522, 522, 522]);
    await seconds(540);
    expect(page.askedAtS()).toEqual([0, 75]);
    expect(page.grounds().map(({ atS }) => atS)).toEqual([45, 76]);
    expect(page.heldGround()).toEqual(TRUE_GROUND);
    expect(page.drawnGround()).toEqual(TRUE_GROUND);
    expect(page.missing).toEqual([]);
  });

  // Why this test matters: the two sources can each lack another tile. AWS
  // answers first without the north-west one, whose quarter then takes the
  // mean of the rest; Mapterhorn brings it later, without the south-east one.
  // Refused as a whole, the measured heights are lost for made-up ones.
  // 20 s is past the 12 s limit of the first reply, 5 s is not.
  for (const lateS of [5, 20]) {
    it(`takes a late near tile from one source and the rest from the other, ${lateS} s late`, async () => {
      const page = openAtCrossing((url) => {
        if (isAws(url)) return inA(url) ? "gone" : 1000;
        if (inB(url)) return "gone";
        return isFar(url) ? 1000 : lateS * 1000;
      });
      await seconds(600);
      expect(page.grounds().map(({ atS }) => atS)).toEqual([1, lateS]);
      expect(page.heldGround()).toEqual(TRUE_GROUND);
      expect(page.drawnGround()).toEqual(TRUE_GROUND);
      expect(page.rebuilds()).toBe(1);
      // Whole now, so nothing is asked for again.
      expect(page.askedAtS()).toEqual([0]);
    });
  }

  // Why this test matters: with the other tiles there in a second the first
  // reply has ground everywhere, and the quarter that no source brought looks
  // like the rest. Each delay is past every limit of one request (8 s for
  // AWS, 45 s for Mapterhorn), so only a further try can bring the tile.
  for (const delayS of [46, 60, Infinity]) {
    it(`asks again for one near tile that takes ${delayS} s at both sources`, async () => {
      const page = openAtCrossing((url, atMs) =>
        inA(url) && atMs < 60_000 ? delayS * 1000 : 1000,
      );
      await seconds(60);
      expect(page.drawnGround()).toEqual([522, 522, 522, 522]);
      await seconds(540);
      expect(page.askedAtS()).toEqual([0, 75]);
      expect(page.drawnGround()).toEqual(TRUE_GROUND);
      expect(page.rebuilds()).toBe(1);
    });
  }

  // Why this test matters: the servers must not be asked for ever, and the
  // notice says that the ground is flat, which it is not here.
  it("stops after three more tries for one near tile and gives no notice", async () => {
    const page = openAtCrossing((url) => (inA(url) ? Infinity : 1000));
    await seconds(3600);
    expect(page.askedAtS()).toEqual([0, 75, 180, 345]);
    expect(page.missing).toEqual([]);
    expect(page.rebuilds()).toBe(0);
  });

  // Why this test matters: a gap is asked for at the place where it is. At
  // the next place, whole and in another map cell, more tries would only redraw.
  it("asks for nothing at a whole place after one with a gap was left", async () => {
    const page = openAtCrossing((url) => (inA(url) ? "gone" : 1000));
    await seconds(10);
    void page.go({ lat: CROSSING.lat - 0.02, lng: CROSSING.lng }, CROSSING);
    await seconds(600);
    expect(page.askedAtS()).toEqual([0]);
    expect(page.applied).toHaveLength(2);
  });

  /** The four near tiles' delays, north-west, NE, SW and SE, in seconds. */
  const COURSES: readonly (readonly [number, number, number, number])[] = [
    ...[5, 7, 9, 11, 13, 29, 44].flatMap(
      (s) =>
        [
          [s, 1, 1, 1],
          [1, s, s, s],
        ] as const,
    ),
    [2, 9, 13, 44],
    [44, 13, 9, 2],
    [11, 13, 11, 13],
  ];
  /** The delay of a near tile in a course; A is its first. */
  const delayIn = (course: readonly number[], url: string): number =>
    course[quarterOf(url) ?? NaN] ?? NaN;
  for (const course of COURSES) {
    for (const aws of ["as late", "away"] as const) {
      // Why this test matters: tiles of one window seldom take the same time.
      // Whatever the order, each quarter ends on its own height without a
      // further try, as every delay is inside Mapterhorn's 45 s. AWS is cut
      // off at 8 s, the first reply at 12 s: the delays lie on both sides.
      it(`ends on the true ground with near tiles after ${course.join(", ")} s and AWS ${aws}`, async () => {
        const page = openAtCrossing((url) => {
          if (isFar(url)) return 1000;
          if (isAws(url) && aws === "away") return Infinity;
          return delayIn(course, url) * 1000;
        });
        await seconds(600);
        expect(page.heldGround()).toEqual(TRUE_GROUND);
        expect(page.drawnGround()).toEqual(TRUE_GROUND);
        expect(page.askedAtS()).toEqual([0]);
        // The first ground and at most one better one.
        expect(page.grounds().length).toBeLessThanOrEqual(2);
        expect(page.rebuilds()).toBeLessThanOrEqual(1);
        expect(page.missing).toEqual([]);
        expect(page.failures).toEqual([]);
      });
    }
  }
});
