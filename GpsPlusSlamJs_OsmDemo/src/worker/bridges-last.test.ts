/**
 * The bridge corrections come although a neighbour cell never does.
 *
 * WHY THESE TESTS MATTER. A drawn cell keeps its bridges uncorrected until no
 * neighbour is due any more. If a server that refuses, or one that takes the
 * request and never answers, did not end that wait, a deck would hang in the
 * air at the cell's edge for the whole visit. So nothing here is played but
 * the network and the clock: the tile source with its time limits, the ring,
 * its queue, the builder and the page's loop are the real ones.
 *
 * @see city-builder.ts.md
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryBlobStore, type OsmFeature } from "osm-h3";

import { createCityLoop } from "../city-loop.js";
import { tileBounds } from "../fetch-extent.js";
import { createOsmTileSource } from "../osm-tile-cache.js";
import { RETRY_PAUSES_MS } from "../retry-pauses.js";
import { createRingFollowUp } from "../ring-follow-up.js";
import { cellUnder, nearestFirst } from "./cell-order.js";
import {
  cityWorld,
  featureMaker,
  fileOf,
  FRAME,
  HOME,
  type CityWorld,
} from "./city-world-fixture.js";
import { noNeighbourDue } from "./ring-cells.js";
import { createRingPrefetch } from "./ring-prefetch.js";

const own = cellUnder(HOME);
const edge = FRAME.toEnu({ lat: HOME.lat, lng: tileBounds(own).east }).x;

/** A road over a bridge; the user's own file lacks its far half. */
function bridgeCity(): OsmFeature[] {
  const make = featureMaker();
  const deck = { highway: "residential", bridge: "yes" };
  const road = { highway: "residential" };
  const piece = (tags: Record<string, string>, from: number, to: number) =>
    make.way(tags, [
      [edge + from, 0],
      [edge + to, 0],
    ]);
  return [
    piece(road, -200, -120),
    piece(deck, -120, -10),
    piece(deck, -10, 80),
    piece(road, 80, 200),
  ];
}

/** A cell's file as the tile host sends it. */
const answerFor = (cell: string, city: readonly OsmFeature[]) =>
  new Response(
    JSON.stringify({
      elements: fileOf(cell, city).features.map((feature) => {
        if (feature.type !== "way") throw new Error("only ways here");
        const { type, id, tags, geometry } = feature;
        return {
          type,
          id,
          tags,
          geometry: geometry.map(({ lat, lng }) => ({ lat, lon: lng })),
        };
      }),
    }),
  );

/** Answers nothing, and fails only when the caller stops waiting. */
const silence = (signal: AbortSignal | null | undefined): Promise<Response> =>
  new Promise((_resolve, reject) => {
    const stop = () => {
      reject(signal?.reason as Error);
    };
    if (signal?.aborted === true) stop();
    signal?.addEventListener("abort", stop);
  });

type Bad = (signal: AbortSignal | null | undefined) => Promise<Response>;

/** The page and the worker over a network where one neighbour is `bad`. */
function visit(bad: Bad) {
  const city = bridgeCity();
  const world: CityWorld = cityWorld({
    complete: () => noNeighbourDue(world.ring, false),
  });
  const ring = world.ring!;
  const built: string[] = [];
  let network = bad;
  let badCell = "";

  const source = createOsmTileSource(new MemoryBlobStore(), {
    staticTiles: true,
    fetchImpl: (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const cell = /osm\/v\d+\/(\w+)\.json/.exec(url)?.[1];
      // The public servers are asked for the bad cell only.
      return cell === undefined || cell === badCell
        ? network(init?.signal)
        : Promise.resolve(answerFor(cell, city));
    },
  });
  const status = () => ring.status();
  const loop = createCityLoop({
    mayAsk: () => true,
    ask: () => {
      const reply = world.next()!;
      if (reply.part !== undefined) built.push(reply.part.cell);
      const answer = { kind: "built", city: reply, buildMs: 0 } as const;
      return Promise.resolve({ ...answer, ring: status() });
    },
    onBuilt: (reply) => {
      followUp.drawn(reply.ring!, reply.city.owed);
    },
    onFailed: (error) => {
      throw error;
    },
  });
  const followUp = createRingFollowUp({
    busy: () => false,
    ask: loop.wanted,
    show: () => undefined,
  });
  const prefetch = createRingPrefetch({
    fetchTile: (cell, signal) =>
      source.fetchTile(cell, { signal, speculative: true }),
    ring,
    hasTile: (cell) => cell === own,
    changed: () => {
      followUp.changed(status());
    },
    updating: () => false,
    schedule: (run, ms) => {
      setTimeout(run, ms);
    },
  });

  world.startUpdate();
  const first = world.finishUpdate({
    ...fileOf(own, city),
    features: city.slice(0, 2),
  });
  const wanted = world.wanted();
  const [far] = nearestFirst(wanted, FRAME.toLatLng({ x: edge + 100, y: 0 }));
  // THE LAST ONE, so that all others are drawn while it is waited for.
  badCell = wanted.filter((cell) => cell !== far).at(-1)!;
  followUp.drawn(status(), first.owed);
  prefetch.queue.replace(wanted);

  return {
    world,
    built,
    badCell,
    others: wanted.filter((cell) => cell !== badCell),
    comesBack() {
      network = () => Promise.resolve(answerFor(badCell, city));
    },
    /** What every cell must look like in the end. */
    finished() {
      const all = cityWorld();
      all.startUpdate();
      all.finishUpdate({ ...fileOf(own, city), features: city.slice(0, 2) });
      for (const cell of world.held().cells.slice(1)) {
        all.arrive(fileOf(cell, city));
        all.settle();
      }
      return all.held().parts.map(({ roads }) => roads);
    },
  };
}

const roadsOf = (world: CityWorld) =>
  world.held().parts.map(({ roads }) => roads);

describe("the correction of the user's bridges", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The platform's own timer knows nothing of the test's clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const stop = new AbortController();
      setTimeout(() => {
        stop.abort(new DOMException("time is up", "TimeoutError"));
      }, ms);
      return stop.signal;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("comes once when the last neighbour is refused, and nothing after it", async () => {
    const refused = () => Promise.resolve(new Response("", { status: 404 }));
    const { world, built, others, finished } = visit(refused);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(built).toEqual([...others, own]);
    expect(world.ring!.status()).toMatchObject({ held: 5, failed: 1 });
    expect(roadsOf(world)).toEqual(finished());
    // Its further tries fail too, and build nothing.
    await vi.advanceTimersByTimeAsync(
      RETRY_PAUSES_MS.reduce((sum, pause) => sum + pause + 3 * 60_000, 0),
    );
    expect(built).toEqual([...others, own]);
  });

  it("comes once when the last neighbour never answers", async () => {
    const { world, built, others, finished } = visit(silence);
    await vi.advanceTimersByTimeAsync(60_000);
    // Still waited for: the others are drawn, the bridges are not corrected.
    expect(built).toEqual(others);
    expect(roadsOf(world)).not.toEqual(finished());
    // THE LONGEST WAIT for one cell: twice 20 s at our own host, five public
    // servers at 45 s with at most 30 s of pause before two of them, and 20 s
    // for the last ask.
    await vi.advanceTimersByTimeAsync((40 + 5 * 45 + 2 * 30 + 20) * 1000);
    expect(built).toEqual([...others, own]);
    expect(roadsOf(world)).toEqual(finished());
  });

  it("does not keep a late neighbour from being drawn", async () => {
    const refused = () => Promise.resolve(new Response("", { status: 404 }));
    const { world, built, badCell, comesBack, finished } = visit(refused);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    comesBack();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(built).toContain(badCell);
    expect(world.held().cells).toHaveLength(7);
    expect(roadsOf(world)).toEqual(finished());
  });
});
