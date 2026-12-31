/**
 * The geo-event cycle's four hazards: the busy state, a rejection, a stale
 * answer, and the republish.
 *
 * WHY THESE TESTS MATTER. All four were unreachable before this module existed.
 * The geo-event lived as a closure in `main.ts`, which cannot be unit-tested, so
 * the only covered part of a 5–10 s operation was the pure label arithmetic in
 * `event-label.ts`. The two that had already gone wrong in production are here:
 * a failure routed through `fetchFailed`, which blanks the whole map for an
 * outcome that says nothing about the data (DEC-W2a); and the missing republish,
 * which is why the probed cells and the fetched tiles never reached the map at
 * all (W1, G6/G7).
 */

import { describe, expect, it, vi } from "vitest";
import type { GeoEvent } from "osm-h3";

import { createGeoEventCycle } from "./geo-event-cycle.js";
import type { GeoEventAnswer, GeoEventStats } from "./geo-event-stats.js";
import { createDemoStore, selectOsmView } from "./osm-store.js";

const COLOGNE = { lat: 50.9413, lng: 6.9583 };

/** Stand-in counters; what they contain is `geo-event-stats.test.ts`'s job. */
const STATS: GeoEventStats = {
  reachCells: 8918,
  tilesFetched: 0,
  climbsStarted: 70,
  heatLookups: 2450,
  chunksPinnedPeak: 1330,
  pinnedOverCap: 842,
  ensureMs: 4820,
  climbMs: 391,
};

/** An event with one pick, far enough away that the label names a direction. */
const eventWith = (picks: number): GeoEvent => ({
  eventTime: Date.UTC(2026, 7, 7, 16, 15),
  tilesSearched: 7,
  picks: Array.from({ length: picks }, () => ({
    candidate: { lat: 50.945, lng: 6.96 },
    cell: "8d1f",
    position: { lat: 50.945, lng: 6.96 },
    heat: 12,
    evaluated: [],
  })),
});

/** A worker whose one call the test holds open and answers by hand. */
function setup() {
  const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
  const calls: {
    payload: {
      position: { lat: number; lng: number };
      category: string;
      now: number;
      overlapMinutes?: number;
    };
    answer: (value: GeoEvent, missingTile?: string) => void;
    fail: (error: unknown) => void;
  }[] = [];
  const setBusy = vi.fn();
  const republish = vi.fn(() => Promise.resolve());

  const find = createGeoEventCycle({
    store: demo.store,
    actions: demo.actions,
    worker: {
      call: (_kind, payload) =>
        new Promise<GeoEventAnswer>((resolve, reject) => {
          calls.push({
            payload,
            answer: (event, missingTile) => {
              resolve({ event, stats: STATS, missingTile });
            },
            fail: reject,
          });
        }),
    },
    setBusy,
    republish,
    now: () => 1_700_000_000_000,
  });

  /** What the store currently holds — the only thing any view draws from. */
  const heldEvent = () => selectOsmView(demo.store.getState()).geoEvent;

  return { ...demo, find, calls, setBusy, republish, heldEvent };
}

describe("createGeoEventCycle", () => {
  it("asks for the CURRENT position and category, and PUBLISHES the answer", async () => {
    const { find, calls, heldEvent } = setup();

    const pending = find();
    expect(calls[0]?.payload).toMatchObject({
      position: COLOGNE,
      category: "walkable",
    });

    const found = eventWith(1);
    calls[0]?.answer(found);
    await pending;

    // INTO THE STORE, not into a Leaflet layer. That was the defect: the
    // markers were the one overlay in the view that no action could reach, so
    // nothing could clear them and no other view could react to them.
    expect(heldEvent()).toBe(found);
  });

  it("shows the in-progress state for the duration and restores it after", async () => {
    // The root CLAUDE.md requires an async control to show one, and this
    // operation is 5–10 s. Asserted for BOTH edges: a busy state that is never
    // left is worse than none.
    const { find, calls, setBusy } = setup();

    const pending = find();
    expect(setBusy).toHaveBeenLastCalledWith(true);

    calls[0]?.answer(eventWith(1));
    await pending;

    expect(setBusy).toHaveBeenLastCalledWith(false);
  });

  it("publishes an EMPTY event rather than nothing when none was found", async () => {
    // A tile that is all water genuinely has no event, and that is a RESULT —
    // not an error, and not "nothing happened". Publishing it is what takes the
    // previous search's markers down, and what lets the label say "No event
    // nearby · searched 7 tiles" instead of silently reverting.
    const { find, calls, heldEvent } = setup();

    const pending = find();
    calls[0]?.answer(eventWith(0));
    await pending;

    expect(heldEvent()).toMatchObject({ picks: [], tilesSearched: 7 });
  });

  it("reports a rejection WITHOUT blanking the map, and never rejects itself", async () => {
    // WHY THIS TEST MATTERS — this is DEC-W2a as a regression guard. The
    // original handler dispatched `fetchFailed`, which clears the snapshot and
    // all three selections (osm-view-slice.ts:359). A transient Overpass error
    // during a Find therefore destroyed a map the user was reading, to report a
    // fault that says nothing about whether that map's data is still good.
    //
    // It must also not become an unhandled rejection: the caller is a DOM
    // listener, and `void`-ing a rejecting promise is an unhandled rejection.
    const { store, actions, find, calls, heldEvent } = setup();
    store.dispatch(actions.snapshotReady({ cells: [] } as never));
    store.dispatch(actions.geoEventFound(eventWith(1)));

    const pending = find();
    calls[0]?.fail(new Error("worker went away"));
    await expect(pending).resolves.toBeUndefined();

    const view = selectOsmView(store.getState());
    expect(view.loading).toEqual({
      phase: "error",
      message: "geo-event failed: worker went away",
    });
    // The snapshot SURVIVES — that is the whole distinction.
    expect(view.snapshot).not.toBeUndefined();
    // And so does the PREVIOUS event: a search that failed says nothing about
    // the one already on the map, and taking it down would make a transient
    // Overpass error look like the event had expired.
    expect(heldEvent()).not.toBeUndefined();
  });

  it("keeps the quest on the map when a map tile did not load and nothing was found", async () => {
    // WHY THIS TEST MATTERS. The search ends without a rejection when a tile of
    // the player's own ground does not load. Published like any empty answer, it
    // took a good quest off the map and claimed there was none nearby, for what
    // was only a failed download.
    const { store, actions, find, calls, heldEvent, republish } = setup();
    const before = eventWith(1);
    store.dispatch(actions.geoEventFound(before));

    const pending = find();
    calls[0]?.answer(eventWith(0), "8928308280fffff");
    await pending;

    expect(heldEvent()).toBe(before);
    expect(republish).not.toHaveBeenCalled();
    expect(selectOsmView(store.getState()).loading).toEqual({
      phase: "error",
      message: "geo-event incomplete: a map tile did not load, try again",
    });
  });

  it("shows a neighbour's quest and still says that a map tile did not load", async () => {
    // The refresh behind the search writes the same state, and a message before
    // it would replace the toast of the quest.
    const { store, actions, find, calls, heldEvent, republish } = setup();
    republish.mockImplementation(() => {
      store.dispatch(actions.snapshotReady({ cells: [] } as never));
      return Promise.resolve();
    });

    const pending = find();
    const found = eventWith(1);
    calls[0]?.answer(found, "8928308280fffff");
    await pending;

    expect(heldEvent()).toBe(found);
    expect(republish).toHaveBeenCalledTimes(1);
    expect(selectOsmView(store.getState()).loading.message).toBe(
      "geo-event incomplete: a map tile did not load, try again",
    );
  });

  it("says nothing about a missing tile when the category changes in the refresh", async () => {
    // The new category's search is on its way, and this message is not its own.
    const { store, actions, find, calls, republish } = setup();
    republish.mockImplementation(() => {
      store.dispatch(actions.categoryChanged("battleArea"));
      return Promise.resolve();
    });
    const pending = find();
    calls[0]?.answer(eventWith(1), "8928308280fffff");
    await pending;
    expect(republish).toHaveBeenCalledTimes(1);
    expect(selectOsmView(store.getState()).loading.phase).not.toBe("error");
  });

  it("says nothing about a missing tile of a category that was left", async () => {
    // The message would describe a search that the user has given up.
    const { store, actions, find, calls } = setup();
    const pending = find();
    store.dispatch(actions.categoryChanged("battleArea"));
    calls[0]?.answer(eventWith(0), "8928308280fffff");
    await pending;
    expect(selectOsmView(store.getState()).loading.phase).not.toBe("error");
  });

  it("survives a thrown non-Error", async () => {
    const { store, find, calls } = setup();
    const pending = find();
    calls[0]?.fail("a string, because anything can be thrown");
    await pending;

    expect(selectOsmView(store.getState()).loading.message).toContain(
      "a string",
    );
  });

  it("DROPS an answer whose category has changed while it was in flight", async () => {
    // The search takes 5–10 s, which is ample time to change the picker. The
    // event was computed against the old category's scores and threshold, so
    // drawing it over the new category's map is the cross-view disagreement the
    // store exists to prevent — and once W2 clears the markers on a category
    // change, a late arrival would silently put them back.
    const { store, actions, find, calls, heldEvent } = setup();

    const pending = find();
    store.dispatch(actions.categoryChanged("battleArea"));
    calls[0]?.answer(eventWith(1));
    await pending;

    // `categoryChanged` cleared the field; the late answer must not refill it.
    expect(heldEvent()).toBeUndefined();
  });

  it("REPUBLISHES after a successful search, so the work it did becomes visible", async () => {
    // WHY THIS TEST MATTERS — this is W1, and it is the whole of G6 and G7.
    // `DemoPipeline.geoEvent` scores the cells around every candidate and adds
    // the tiles it fetched to `loaded`, both of which the NEXT snapshot would
    // carry. Nothing asked for a next snapshot, so the probed cells never
    // appeared and the red fetch rectangles never grew — leaving a winner
    // legitimately outside them.
    const held = setup();
    const { find, calls, republish, setBusy } = held;

    const pending = find();
    expect(republish).not.toHaveBeenCalled();

    calls[0]?.answer(eventWith(1));
    await pending;

    expect(republish).toHaveBeenCalledTimes(1);
    // AND THE BUSY STATE ENDED FIRST. The label is derived, so "busy" reads
    // "Finding…" — holding it across the ~1.9 s refresh would show that over
    // markers already on the map, which is exactly the "did anything happen?"
    // confusion F56's label exists to remove.
    expect(setBusy.mock.invocationCallOrder[1]).toBeLessThan(
      republish.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it("does NOT republish after a failure or a dropped answer", async () => {
    // A failed search produced nothing to publish, and a superseded one belongs
    // to a category the store has left. Refreshing anyway would spend ~1.9 s
    // restating what is already on screen.
    const { store, actions, find, calls, republish } = setup();

    const failed = find();
    calls[0]?.fail(new Error("nope"));
    await failed;
    expect(republish).not.toHaveBeenCalled();

    const stale = find();
    store.dispatch(actions.categoryChanged("battleArea"));
    calls[1]?.answer(eventWith(1));
    await stale;
    expect(republish).not.toHaveBeenCalled();
  });

  it("keeps a failed republish distinct from a failed search", async () => {
    // WHY THIS TEST MATTERS. The republish is a second async step AFTER the
    // answer arrived, so folding it into the search's handler would report
    // "geo-event failed" for a search whose result is visibly on the map, and
    // reset the label over it. Unreachable with the real wiring — `refresh` is
    // `latestOnly`, which never rejects — which is exactly why it needs a test:
    // nothing else would notice if the two were merged.
    //
    // Also asserts the busy state is left. A button disabled forever because a
    // follow-up step threw is the worst outcome of the three.
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const setBusy = vi.fn();
    let answer: (value: GeoEvent) => void = () => {};
    const find = createGeoEventCycle({
      store: demo.store,
      actions: demo.actions,
      worker: {
        call: () =>
          new Promise<{ event: GeoEvent; stats: GeoEventStats }>((resolve) => {
            answer = (event) => {
              resolve({ event, stats: STATS });
            };
          }),
      },
      setBusy,
      republish: () => Promise.reject(new Error("refresh blew up")),
      now: () => 1_700_000_000_000,
    });

    const pending = find();
    answer(eventWith(1));
    await expect(pending).resolves.toBeUndefined();

    expect(setBusy).toHaveBeenLastCalledWith(false);
    expect(selectOsmView(demo.store.getState()).loading.message).toBe(
      "geo-event republish failed: refresh blew up",
    );
    // The result stays published: the search succeeded and its markers are up.
    expect(selectOsmView(demo.store.getState()).geoEvent).not.toBeUndefined();
  });
});

describe("createGeoEventCycle — a requested time (W6) and the benchmark (W7)", () => {
  it("sends the REQUESTED instant, and turns the overlap window off for it", () => {
    // WHY BOTH HALVES MATTER. `nextEventTime` shifts the instant forward by the
    // overlap BEFORE rounding, so the production default of five minutes turns
    // a request for 18:00 into the 18:15 slot. That is right for "find me one
    // now" — do not send me to a spawn about to move — and wrong for an
    // explicit pick, where the user named the slot they want. Sending the
    // instant without the zero would answer every dialog question with the
    // quarter after the one asked, which reads as an off-by-one nobody can
    // locate.
    const { find, calls } = setup();
    const requested = Date.UTC(2026, 7, 9, 18, 0);

    void find(requested);

    expect(calls[0]?.payload).toMatchObject({
      now: requested,
      overlapMinutes: 0,
    });
  });

  it("leaves the overlap alone for a search with no requested time", () => {
    // The counterweight: a plain press must keep the C#'s handover behaviour,
    // so the field is ABSENT rather than sent as five — one default, in
    // `nextEventTime`, where the docstring explaining it lives.
    const { find, calls } = setup();

    void find();

    expect(calls[0]?.payload.now).toBe(1_700_000_000_000);
    expect(calls[0]?.payload).not.toHaveProperty("overlapMinutes");
  });

  it("reports what the search cost, once, on success", async () => {
    const onStats = vi.fn();
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    let answer: (value: {
      event: GeoEvent;
      stats: GeoEventStats;
    }) => void = () => {};
    const find = createGeoEventCycle({
      store: demo.store,
      actions: demo.actions,
      worker: {
        call: () =>
          new Promise<{ event: GeoEvent; stats: GeoEventStats }>((resolve) => {
            answer = resolve;
          }),
      },
      setBusy: vi.fn(),
      republish: () => Promise.resolve(),
      onStats,
    });

    const pending = find();
    answer({ event: eventWith(1), stats: STATS });
    await pending;

    expect(onStats).toHaveBeenCalledTimes(1);
    expect(onStats).toHaveBeenCalledWith(STATS);
  });

  it("reports the cost of a search that was superseded, because it still ran", async () => {
    // The event is dropped, the WORK is not: those chunks were scored and those
    // climbs happened. A benchmark that silently omitted superseded runs would
    // under-report exactly the case where the demo feels slowest.
    const onStats = vi.fn();
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    let answer: (value: {
      event: GeoEvent;
      stats: GeoEventStats;
    }) => void = () => {};
    const find = createGeoEventCycle({
      store: demo.store,
      actions: demo.actions,
      worker: {
        call: () =>
          new Promise<{ event: GeoEvent; stats: GeoEventStats }>((resolve) => {
            answer = resolve;
          }),
      },
      setBusy: vi.fn(),
      republish: () => Promise.resolve(),
      onStats,
    });

    const pending = find();
    demo.store.dispatch(demo.actions.categoryChanged("battleArea"));
    answer({ event: eventWith(1), stats: STATS });
    await pending;

    expect(selectOsmView(demo.store.getState()).geoEvent).toBeUndefined();
    expect(onStats).toHaveBeenCalledWith(STATS);
  });
});
