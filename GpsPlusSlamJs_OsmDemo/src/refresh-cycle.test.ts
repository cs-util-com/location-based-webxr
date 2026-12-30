/**
 * The refresh cycle — the only thing in the demo that can fail two ways.
 *
 * Why these tests matter:
 * The reported defect was a map still drawing the previous category's cells
 * under a status line saying the refresh had failed. Fixing it is not just
 * "clear on error": the old `try` wrapped the data step AND both view renders,
 * so a three.js exception and an Overpass 429 arrived at the same `catch` and
 * would get the same treatment. Blanking a correct map because the 3D pane threw
 * is the same class of lie in the other direction. These tests pin the split at
 * the seam where it can actually be known — the data step reports `fetchFailed`,
 * a view reports `nonFatalError`, and only the first clears the picture.
 *
 * @see refresh-cycle.ts.md
 */

import {
  cityDetailAtBoot,
  NO_CITY_DETAIL,
  type CityDetail,
} from "./city-detail.js";
import {
  ZERO_STAGE_TIMINGS,
  ZERO_WORKER_TIMINGS,
} from "./snapshot-timings-fixture.js";
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  LogLevel,
  clearLogBuffer,
  getLogBuffer,
} from "gps-plus-slam-app-framework/utils/logger";

import {
  PROGRESSIVE_RADII,
  SCORE_DISK_MAX_RADIUS,
  SCORE_DISK_RADIUS,
} from "osm-h3";

import {
  createDemoStore,
  selectHousesDue,
  selectLayers,
  selectOsmView,
} from "./osm-store.js";
import {
  createRefreshCycle,
  isFinalRing,
  renderSafely,
  type BuiltCity,
} from "./refresh-cycle.js";
import { builtCity, cityPart } from "./city-part-fixture.js";
import { createCityLoop, type CityLoop } from "./city-loop.js";
import { createAnchorHolder } from "./scene-anchor.js";
import type { DemoSnapshot } from "./demo-pipeline.js";
import type { ClickSummary, ClickTimings } from "./click-timings.js";
import { createRpcClient } from "./worker/rpc-client.js";
import {
  MeshBuildError,
  type DrawnCityKeys,
  type UpdateResult,
  type UpdateScene,
  type UpdateStep,
} from "./worker/protocol.js";

const COLOGNE = { lat: 50.9413, lng: 6.9583 };

/** `radius` cells, so a wider pass is observably a bigger working set. */
const snapshotAt = (category: string, radius: number): DemoSnapshot => ({
  ...snapshot(category),
  // The pass's own ring, which is what the fake worker is being asked for and
  // what the real pipeline now reports back (F42).
  radius,
  cells: Array.from({ length: radius }, (_, i) => ({
    cell: `cell-${i}`,
    scores: { [category]: 3 },
    contributors: { [category]: {} },
  })),
  // DERIVED FROM THE CELLS THIS FIXTURE ACTUALLY GENERATES. Both were inherited
  // from `snapshot(category)` and described one cell while `radius` were built,
  // so the fixture contradicted itself (r513 review). Every generated cell
  // scores 3 against a threshold of 1.
  cellCount: radius,
  aboveThresholdCount: radius,
});

const snapshot = (category: string): DemoSnapshot => ({
  position: COLOGNE,
  category,
  threshold: 1,
  cells: [
    {
      cell: "cell-0",
      scores: { [category]: 3 },
      contributors: { [category]: {} },
    },
  ],
  regions: [],
  missingTiles: [],
  loadedTiles: ["871fa199affffff"],
  cellCount: 1,
  observedMax: 3,
  aboveThresholdCount: 1,
  undergroundCount: 0,
  undergroundOutlines: [],
  stats: { chunksScored: 1, chunksReused: 0, geometryBuilt: 0 },
  timings: ZERO_STAGE_TIMINGS,
  // A FINAL snapshot by default: these tests are about failure handling and
  // ordering, not about widening, so the base should not look half-delivered.
  radius: SCORE_DISK_MAX_RADIUS,
});

/** An area without a tile. */
const NO_TILES = {
  positions: new Float32Array(0),
  edges: new Float32Array(0),
  indices: new Uint32Array(0),
  triangleCount: 0,
};

/**
 * Never resolves; rejects when the run is superseded.
 *
 * Raced against the producer so the fake worker behaves like the real one, whose
 * `RpcAbortError` is what makes W2's distinction — superseded is not failed —
 * something the cycle has to make at all.
 */
function superseded(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = () => {
      reject(new Error("The request was superseded"));
    };
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener("abort", fail, { once: true });
  });
}

/** The producer shape these tests write against: position + category in, snapshot out. */
type Update = (
  position: { lat: number; lng: number },
  category: string,
  radius: number,
) => Promise<DemoSnapshot>;

function setup(
  update: Update,
  onReply?: (signal: AbortSignal) => void,
  ring?: NonNullable<UpdateResult["ring"]>,
) {
  /** Every ring state the page was told, in order. */
  const rings: unknown[] = [];
  const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
  /** Reply counter, so the fake sends one part and then slabs alone. */
  let calls = 0;
  /** Records the order of mesh handoffs and dispatches — see the ordering test. */
  const events: string[] = [];
  const refresh = createRefreshCycle({
    store: demo.store,
    actions: demo.actions,
    anchors: createAnchorHolder(COLOGNE),
    // The pipeline moved into the worker, so the cycle now calls over RPC. The
    // narrow `RefreshWorker` shape is what keeps this test worker-free.
    worker: {
      call: async (_kind, payload, options) => {
        // REJECTS ON ABORT, exactly as the real client does (`rpc-client.ts`
        // posts an `abort` and rejects with `RpcAbortError`). The fake used to
        // ignore the signal, which made every test here blind to the whole
        // abort path — including the defect W2 fixes, where that rejection
        // reached the generic `catch` and was reported as a data failure.
        const snapshot = await Promise.race([
          update(payload.position, payload.category, payload.radius),
          superseded(options.signal),
        ]);
        // The signal is FORWARDED to the test, so a test can supersede the run
        // after the reply has landed — the exact race the guard exists for.
        onReply?.(options.signal);
        // The worker builds the city on the first pass of a click and sends the
        // slabs alone afterwards; the fake does the same.
        calls += 1;
        return {
          snapshot,
          ...builtCity(calls === 1 ? cityPart() : undefined),
          workerTimings: ZERO_WORKER_TIMINGS,
          ...(ring === undefined ? {} : { ring }),
        };
      },
    },
    onCity: () => {
      events.push("mesh");
    },
    onLoadReport: (report) => rings.push(report.ring),
  });
  demo.store.subscribe(() => {
    if (selectOsmView(demo.store.getState()).snapshot !== undefined) {
      events.push("snapshot");
    }
  });
  return { ...demo, refresh, events, rings };
}

describe("createRefreshCycle — the happy path", () => {
  it("announces fetching, then publishes the snapshot and returns to idle", async () => {
    const phases: string[] = [];
    const { store, refresh, subscribe } = setup(() => {
      phases.push(selectOsmView(store.getState()).loading.phase);
      return Promise.resolve(snapshot("walkable"));
    });
    subscribe(
      (view) => view.loading.phase,
      (phase) => phases.push(`→${phase}`),
    );

    await refresh();

    // The in-progress state must be observable WHILE the fetch runs, not just
    // inferred afterwards — that is the whole of CLAUDE.md's async-feedback
    // rule. Two independent witnesses: subscribers see `fetching` before `idle`
    // (they run synchronously inside `dispatch`, hence before the await), and
    // the pipeline itself, which runs strictly between them, reads `fetching`.
    expect(phases.filter((p) => p.startsWith("→"))).toEqual([
      "→fetching",
      "→idle",
    ]);
    expect(phases).toContain("fetching");
    expect(selectOsmView(store.getState()).loading.phase).toBe("idle");
    expect(selectOsmView(store.getState()).snapshot?.category).toBe("walkable");
  });

  it("hands over the mesh BEFORE dispatching the snapshot", async () => {
    // WHY THIS TEST MATTERS. The mesh cannot live in the store (it is
    // Float32Array vertex data, which RTK's serialisability scan rejects), so it
    // is handed to the caller through a callback while the 3D view draws from a
    // snapshot SUBSCRIPTION. If the dispatch came first, that subscriber would
    // run with the previous position's mesh still in place and draw one frame of
    // buildings belonging somewhere else — the exact class of cross-view
    // disagreement the store was introduced to make impossible.
    //
    // Ordering is invisible to every other test here: both orders end with the
    // same final state, and only the intermediate frame differs.
    const { refresh, events } = setup(() =>
      Promise.resolve(snapshot("walkable")),
    );

    await refresh();

    // ONE PAIR PER RING now (W16), and the ORDER within each pair is the
    // invariant — not the count. A dispatch before its mesh would draw the new
    // ring's cells over the previous ring's geometry.
    //
    // COUNTED FROM THE RING LIST, because the literal 6 said "three rings" and
    // nothing said so out loud.
    expect(events).toHaveLength(PROGRESSIVE_RADII.length * 2);
    for (let i = 0; i < events.length; i += 2) {
      expect(events[i]).toBe("mesh");
      expect(events[i + 1]).toBe("snapshot");
    }
  });

  it("reads the position and category from the store at call time", async () => {
    // Not from arguments captured earlier: a category change and a map click
    // land as two dispatches, and the refresh must use whatever is current when
    // it actually runs, or a coalesced run fetches for a superseded intent.
    const seen: string[] = [];
    const { store, actions, refresh } = setup((_position, category) => {
      seen.push(category);
      return Promise.resolve(snapshot(category));
    });

    store.dispatch(actions.categoryChanged("battleArea"));
    await refresh();

    // Once per ring, and every ring reads the SAME current intent — a widening
    // pass must not drift onto a category the store has moved off.
    // One read per ring: the category is re-read for every ring, so a switch
    // mid-widening takes effect rather than finishing with a stale one.
    expect(seen).toEqual(PROGRESSIVE_RADII.map(() => "battleArea"));
  });

  it("coalesces overlapping refreshes to the most recent intent", async () => {
    // `latestOnly`'s contract, exercised through the cycle: the map stays
    // clickable across an 18 s fetch, and the LAST click is the one that counts.
    let resolveFirst: (() => void) | undefined;
    const categories: string[] = [];
    const { store, actions, refresh } = setup(async (_position, category) => {
      categories.push(category);
      if (categories.length === 1) {
        await new Promise<void>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return snapshot(category);
    });

    const first = refresh();
    store.dispatch(actions.categoryChanged("battleArea"));
    void refresh();
    store.dispatch(actions.categoryChanged("restingArea"));
    void refresh();
    resolveFirst?.();
    await first;

    // The middle intent was superseded before it started, so it never runs. The
    // first run contributes only its opening ring — it is aborted after that —
    // and the survivor runs the whole list.
    //
    // DERIVED: the tail used to be three literal `restingArea` entries, which
    // encoded the ring count in a place nobody would think to update.
    expect(categories).toEqual([
      "walkable",
      ...PROGRESSIVE_RADII.map(() => "restingArea"),
    ]);
  });
});

describe("createRefreshCycle — a SUPERSEDED run (W2, finding R3-5)", () => {
  it("reports nothing, and keeps the snapshot AND the selection", async () => {
    // WHY THIS TEST MATTERS. This is the reported bug: "the 3D scene sometimes
    // resets — switching category empties it completely before it reloads", and
    // "clicking the map sometimes resets the areas". Neither is a reset. A newer
    // click aborts the run in flight, the RPC rejects with `RpcAbortError`, and
    // the cycle's `catch` treated that identically to an Overpass 429 — so
    // `fetchFailed` fired, which CLEARS the snapshot and the selection by
    // design. Both views are snapshot subscribers, so both blanked, and the
    // details panel closed itself while it was being read.
    //
    // The two guards that already existed cannot see it: they check
    // `signal.aborted` after an await RESOLVES, and an aborted call rejects.
    //
    // The assertion is "no error was ever observed", not "the final state is
    // fine" — the newer run's own snapshot arrives moments later and would
    // repair the final state whether or not the bug is present.
    let releaseFirst: (() => void) | undefined;
    let calls = 0;
    const { store, actions, refresh, subscribe } = setup(
      async (_position, category) => {
        calls += 1;
        if (calls === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return snapshot(category);
      },
    );
    store.dispatch(actions.snapshotReady(snapshot("walkable")));
    store.dispatch(actions.cellSelected("cell-0"));

    const phases: string[] = [];
    subscribe(
      (view) => view.loading.phase,
      (phase) => phases.push(phase),
    );

    const first = refresh();
    // Supersedes the run in flight — the abort that used to be reported as a
    // data failure.
    void refresh();
    releaseFirst?.();
    await first;

    expect(phases).not.toContain("error");
    const view = selectOsmView(store.getState());
    expect(view.snapshot).toBeDefined();
    // The details panel follows this. Clearing it is why the panel dismissed
    // itself on every second click.
    expect(view.selectedCell).toBe("cell-0");
  });
});

describe("createRefreshCycle — a data failure", () => {
  it("clears the snapshot so no view keeps drawing the old place", async () => {
    const { store, actions, refresh } = setup(() =>
      Promise.reject(new Error("Overpass returned 429")),
    );
    store.dispatch(actions.snapshotReady(snapshot("walkable")));

    await refresh();

    const view = selectOsmView(store.getState());
    expect(view.snapshot).toBeUndefined();
    expect(view.loading).toEqual({
      phase: "error",
      message: "Overpass returned 429",
    });
  });

  it("survives a thrown non-Error, because a rejected fetch can throw anything", async () => {
    // A rejected fetch can carry anything; this asserts the demo survives it.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- deliberate
    const { store, refresh } = setup(() => Promise.reject("just a string"));
    await refresh();
    expect(selectOsmView(store.getState()).loading.message).toContain(
      "just a string",
    );
  });

  it("recovers on the next successful refresh", async () => {
    let fail = true;
    const { store, refresh } = setup(() =>
      fail
        ? Promise.reject(new Error("boom"))
        : Promise.resolve(snapshot("walkable")),
    );

    await refresh();
    fail = false;
    await refresh();

    expect(selectOsmView(store.getState()).loading.phase).toBe("idle");
    expect(selectOsmView(store.getState()).snapshot).toBeDefined();
  });
});

describe("renderSafely — a view failure", () => {
  it("reports the error WITHOUT discarding the snapshot the other view drew", () => {
    // The half of the split that a single `catch` gets wrong: if the 3D scene
    // throws, the 2D map is showing exactly the right thing.
    const { store, actions } = setup(() =>
      Promise.resolve(snapshot("walkable")),
    );
    store.dispatch(actions.snapshotReady(snapshot("walkable")));

    renderSafely({ store, actions }, "3D view", () => {
      throw new Error("WebGL context lost");
    });

    const view = selectOsmView(store.getState());
    expect(view.snapshot).toBeDefined();
    expect(view.loading.phase).toBe("error");
    expect(view.loading.message).toContain("3D view");
    expect(view.loading.message).toContain("WebGL context lost");
  });

  // Why this test matters: the views are drawn once per pass of a widening
  // run. Without the filter a broken one raises the same toast at each.
  it("reports only what the caller's filter calls new", () => {
    const { store, actions } = setup(() =>
      Promise.resolve(snapshot("walkable")),
    );
    const heard: string[] = [];
    const seen = new Set<string>();
    const isNew = (message: string) => {
      heard.push(message);
      return !seen.has(message) && seen.add(message).size > 0;
    };
    const draw = () => {
      throw new Error("WebGL context lost");
    };

    renderSafely({ store, actions }, "3D view", draw, isNew);
    expect(selectOsmView(store.getState()).loading).toMatchObject({
      phase: "error",
      message: "3D view: WebGL context lost",
    });
    store.dispatch(actions.snapshotReady(snapshot("walkable")));
    const before = store.getState();
    renderSafely({ store, actions }, "3D view", draw, isNew);

    expect(store.getState()).toBe(before);
    expect(heard).toEqual([
      "3D view: WebGL context lost",
      "3D view: WebGL context lost",
    ]);
  });

  it("does not touch the store when the render succeeds", () => {
    const { store, actions } = setup(() =>
      Promise.resolve(snapshot("walkable")),
    );
    store.dispatch(actions.snapshotReady(snapshot("walkable")));
    const before = store.getState();

    renderSafely({ store, actions }, "map", () => undefined);

    expect(store.getState()).toBe(before);
  });

  it("lets one failing view fail without stopping the next one", () => {
    // Views are independent subscribers; a thrown exception inside one must not
    // prevent the others from drawing the same snapshot.
    const { store, actions } = setup(() =>
      Promise.resolve(snapshot("walkable")),
    );
    const second = vi.fn();

    renderSafely({ store, actions }, "first", () => {
      throw new Error("nope");
    });
    renderSafely({ store, actions }, "second", second);

    expect(second).toHaveBeenCalledOnce();
  });
});

describe("createRefreshCycle — a superseded run applies nothing", () => {
  it("drops a reply that landed just before the supersession", async () => {
    // WHY THIS TEST MATTERS, and it was missing until a PR review pointed it out.
    // Normally the abort rejects the worker call before it resolves. But there is a
    // real race: if the reply has ALREADY landed when a newer input arrives, the
    // cancellation has nothing left to cancel and the continuation runs anyway. The
    // superseded snapshot would then be dispatched — a visible flash of the previous
    // position before the current one replaces it.
    //
    // The guard is `if (signal.aborted) return;` after the await. Deleting it left
    // all ten other tests in this file green, because the fake worker ignored its
    // third argument and no test ever superseded a run after its reply landed.
    //
    // Driven through a REAL supersession rather than a hand-aborted controller:
    // `latestOnly` owns the signal, so the only honest way to abort it is to give
    // the wrapper a newer input — which is exactly what a second map click does.
    let superseded = false;
    // A function DECLARATION, so it is hoisted and can be named by the callback
    // that runs before `refresh` is bound. A `let` holder is the same thing with an
    // extra reassignment that `prefer-const` correctly objects to.
    function supersede(): void {
      void refresh();
    }
    const { store, refresh, events } = setup(
      () => Promise.resolve(snapshot("walkable")),
      () => {
        // Once only, or this recurses for as long as the wrapper keeps draining.
        if (superseded) return;
        superseded = true;
        supersede();
      },
    );

    await refresh();

    // THREE handovers, one per ring, and all three belong to the SURVIVING run:
    // the superseded run applied nothing. Without the guard its rings would
    // interleave with the survivor's, and the last one to land would win.
    expect(events.filter((e) => e === "mesh")).toHaveLength(
      PROGRESSIVE_RADII.length,
    );
    // The surviving run still published, so the guard did not simply break the cycle.
    expect(selectOsmView(store.getState()).snapshot).toBeDefined();
    // And a supersession is not a failure.
    expect(selectOsmView(store.getState()).loading.phase).not.toBe("error");
  });
});

describe("createRefreshCycle — progressive scoring (W16, DEC-R2-30)", () => {
  it("widens ring by ring, and the FIRST pass is the full original working set", () => {
    // THE REQUIREMENT THAT SHAPES THE REST. The user waits for the first answer
    // and for nothing else, so progressive scoring must not make it later.
    // Starting at ring 0 to make the steps uniform would trade the thing people
    // notice for the thing they do not.
    const radii: number[] = [];
    const { refresh } = setup((_position, category, radius) => {
      radii.push(radius);
      return Promise.resolve(snapshotAt(category, radius));
    });

    return refresh().then(() => {
      expect(radii[0]).toBe(SCORE_DISK_RADIUS);
      expect(radii[radii.length - 1]).toBe(SCORE_DISK_MAX_RADIUS);
      // Strictly increasing: a repeated radius is wasted work, and a decreasing
      // one would narrow the map after widening it.
      for (let i = 1; i < radii.length; i += 1) {
        expect(radii[i]).toBeGreaterThan(radii[i - 1] as number);
      }
    });
  });

  it("publishes a MONOTONICALLY growing working set", async () => {
    // What the user sees: the map fills outward. A pass that published fewer
    // cells than the one before would make it visibly contract, which reads as
    // data being lost rather than as more arriving.
    const counts: number[] = [];
    const { store, refresh, subscribe } = setup((_p, category, radius) =>
      Promise.resolve(snapshotAt(category, radius)),
    );
    subscribe(
      (view) => view.snapshot,
      (snap) => {
        if (snap !== undefined) counts.push(snap.cells.length);
      },
    );

    await refresh();

    expect(counts.length).toBeGreaterThan(1);
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]).toBeGreaterThan(counts[i - 1] as number);
    }
    expect(selectOsmView(store.getState()).snapshot?.cells.length).toBe(
      SCORE_DISK_MAX_RADIUS,
    );
  });

  it("STOPS the remaining rings when the user moves", async () => {
    // The other half of the guarantee. The rings still to come belong to a place
    // the user has left; scoring them spends the worker on ground nobody is
    // looking at, and publishing them would put the old position back on screen
    // after the new one had arrived.
    let superseded = false;
    function supersede(): void {
      void refresh();
    }
    const radii: number[] = [];
    const { refresh, events } = setup(
      (_p, category, radius) => {
        radii.push(radius);
        return Promise.resolve(snapshotAt(category, radius));
      },
      () => {
        if (superseded) return;
        superseded = true;
        supersede();
      },
    );

    await refresh();

    // The first run got exactly one ring in before it was superseded; the run
    // that replaced it did the whole list. DERIVED, not counted by hand: this
    // block used to spell the rings out and say "Four calls, not six", which
    // stopped being true the moment the radius moved.
    expect(radii).toEqual([SCORE_DISK_RADIUS, ...PROGRESSIVE_RADII]);
    // And only the survivor's rings reached the store.
    expect(events.filter((e) => e === "snapshot")).toHaveLength(
      PROGRESSIVE_RADII.length,
    );
  });
});

describe("createRefreshCycle - a notice of another flow does not stop the load", () => {
  // Why these tests matter: a refused location, a failed quest search or a
  // failed details panel can arrive while the city is still loading. It used
  // to throw away the pass in flight and every wider one, so the user was left
  // with a half-loaded place although nothing about the place had failed.
  it.each([
    ["the first pass, with nothing on the map yet", 0],
    ["the second pass", 1],
  ])("goes on after a notice during %s", async (_when, during) => {
    const seen: number[] = [];
    const { store, actions, refresh } = setup((_p, category, radius) => {
      seen.push(radius);
      if (radius === PROGRESSIVE_RADII[during]) {
        queueMicrotask(() =>
          store.dispatch(actions.nonFatalError("location denied")),
        );
      }
      return Promise.resolve(snapshotAt(category, radius));
    });

    await refresh();

    expect(seen).toEqual([...PROGRESSIVE_RADII]);
    const view = selectOsmView(store.getState());
    expect(view.snapshot?.radius).toBe(PROGRESSIVE_RADII.at(-1));
    expect(view.loading.phase).toBe("idle");
  });
});

describe("createRefreshCycle - a data failure stops the widening", () => {
  it("does not publish over a data failure reported from outside the run", async () => {
    // Why this test matters: when the worker dies, the page reports a data
    // failure and the store drops the snapshot. A reply already in flight must
    // not put a snapshot back and return the phase to idle, or the demo would
    // look like nothing had gone wrong.
    const seen: number[] = [];
    const { store, actions, refresh } = setup((_p, category, radius) => {
      seen.push(radius);
      // Something fails while the first ring is in flight.
      if (radius === SCORE_DISK_RADIUS) {
        queueMicrotask(() => store.dispatch(actions.fetchFailed("denied")));
      }
      return Promise.resolve(snapshotAt(category, radius));
    });

    await refresh();

    // The opening ring was REQUESTED but never published, and no wider ring was
    // even asked for.
    expect(seen).toEqual([SCORE_DISK_RADIUS]);
    expect(selectOsmView(store.getState()).snapshot).toBeUndefined();
    const view = selectOsmView(store.getState());
    expect(view.loading.phase).toBe("error");
    expect(view.loading.message).toContain("denied");
  });
});

describe("createRefreshCycle - the city is built once per click", () => {
  it("hands every pass over, with a part only where the worker built one", async () => {
    // WHY THIS TEST MATTERS. Progressive scoring runs several passes and only
    // the scored areas change between them. Every pass must reach the page
    // with its own slabs, and one without a part must say so: read as "the
    // city is empty" it would blank the buildings as the search widens.
    const held: BuiltCity[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    let calls = 0;
    const part = cityPart();
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          calls += 1;
          return Promise.resolve({
            snapshot: snapshotAt(payload.category, payload.radius),
            ...builtCity(calls === 1 ? part : undefined, [
              { medianScore: calls, id: `r${calls}`, tiles: NO_TILES },
            ]),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: (built) => held.push(built),
    });

    await refresh();

    const passes = 1 + SCORE_DISK_MAX_RADIUS - SCORE_DISK_RADIUS;
    expect(held.map((built) => built.city.part)).toEqual([
      part,
      ...Array.from({ length: passes - 1 }, () => undefined),
    ]);
    expect(held.map((built) => built.slabs?.regions[0]?.medianScore)).toEqual(
      Array.from({ length: passes }, (_, i) => i + 1),
    );
  });
});

describe("createRefreshCycle - the areas come before the houses", () => {
  /**
   * WHY THESE TESTS MATTER. The worker has the areas in a fraction of a second
   * and the houses seconds later, so a pass answers in steps. A step the page
   * kept back until the reply would look right in the end and be the wait all
   * over again; one it took too readily would paint a place the user has left.
   */
  function steppedCycle(
    during: (demo: ReturnType<typeof createDemoStore>) => void = () => {},
    steps?: readonly UpdateStep[],
  ) {
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const events: string[] = [];
    const shown = snapshotAt("walkable", SCORE_DISK_MAX_RADIUS);
    const scene: UpdateScene = {
      city: { cells: ["own"], owed: 1 },
      slabs: { regions: [], frameOrigin: COLOGNE },
      underground: [],
    };
    const refresh: ReturnType<typeof createRefreshCycle> = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: async (_kind, _payload, { onStep }) => {
          // On a later turn, as every message comes.
          await Promise.resolve();
          during(demo);
          for (const step of steps ?? [{ snapshot: shown }, { scene }]) {
            // A copy, as every message brings one.
            onStep({
              ...step,
              ...(step.snapshot && { snapshot: { ...shown } }),
            });
          }
          events.push("houses built");
          return {
            snapshot: { ...shown },
            city: { cells: ["own"], owed: 0 },
            workerTimings: ZERO_WORKER_TIMINGS,
          };
        },
      },
      onCity: ({ slabs }) => {
        const more = selectHousesDue(demo.store.getState());
        events.push(
          `city${slabs ? " with areas" : ""}${more ? ", more to come" : ""}`,
        );
      },
      redraw: () => events.push("redraw"),
    });
    demo.subscribe(
      (view) => view.snapshot,
      (now) => events.push(now === undefined ? "cleared" : "snapshot"),
    );
    return { demo, events, refresh, shown, scene };
  }
  const firstPass = (events: readonly string[]) =>
    events.slice(0, events.indexOf("houses built") + 3);

  it("draws each step when it comes, and the flat map once a pass", async () => {
    const { events, refresh } = steppedCycle();
    await refresh();
    expect(firstPass(events)).toEqual([
      "snapshot",
      "city with areas, more to come",
      "redraw",
      "houses built",
      "city",
      "redraw",
    ]);
    expect(events.filter((one) => one === "snapshot")).toHaveLength(
      PROGRESSIVE_RADII.length,
    );
  });

  it("hands the areas over before the snapshot that draws them", async () => {
    // WHY: the 3D view draws when the snapshot changes, from what it holds.
    const { shown, scene } = steppedCycle();
    const { events, refresh } = steppedCycle(undefined, [
      { snapshot: shown, scene },
    ]);
    await refresh();
    expect(firstPass(events)).toEqual([
      "city with areas, more to come",
      "snapshot",
      "houses built",
      "city",
      "redraw",
    ]);
  });

  it("takes no step of a run that a newer tap has ended", async () => {
    let runs = 0;
    const cycle = steppedCycle(() => {
      runs += 1;
      if (runs === 1) void cycle.refresh();
    });
    await cycle.refresh();
    // Not one event of the first run's pass but its worker's own.
    expect(cycle.events[0]).toBe("houses built");
    expect(cycle.events[1]).toBe("snapshot");
  });

  it("takes no step over a data failure from outside the run", async () => {
    // WHY: the store has dropped the snapshot, and a step must not bring one
    // back over the error.
    const { demo, events, refresh } = steppedCycle(({ store, actions }) => {
      store.dispatch(actions.fetchFailed("the worker died"));
    });
    await refresh();
    expect(events).toEqual(["houses built"]);
    expect(selectOsmView(demo.store.getState()).snapshot).toBeUndefined();
  });

  it("reports a step that could not be drawn like any other failure", async () => {
    // WHY: the step comes through the listener of the worker's messages, not
    // through the awaited call. Lost there, the visitor got houses without
    // their areas, or none at all, and no message.
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    let reply: (data: unknown) => void = () => {};
    let updates = 0;
    const worker = createRpcClient({
      post: ({ id, kind }) => {
        if (kind !== "update") return;
        updates += 1;
        queueMicrotask(() =>
          reply({ id, step: { scene: { city: { cells: [], owed: 1 } } } }),
        );
      },
      listen: (handler) => {
        reply = handler;
      },
      terminate: () => {},
    });
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker,
      onCity: () => {
        throw new Error("no room for the areas");
      },
    });
    await refresh();
    expect(updates).toBe(1);
    expect(selectOsmView(demo.store.getState()).loading).toEqual({
      phase: "error",
      message: "no room for the areas",
    });
    expect(selectHousesDue(demo.store.getState())).toBe(false);
  });
});

/**
 * The end of the widening has to be a FACT the app states, not one inferred.
 *
 * Why this test matters (F42): scoring publishes once per ring and each publish
 * sets `loading: idle`, so "the status line stopped changing" was the only
 * available signal that widening had finished — and it is a bad one. Under
 * worker contention the gap between rings exceeds the window that was watching
 * for it, so one e2e run read 845 cells where another read 1692 from the same
 * fixture, and the UI meanwhile told the user a final-looking answer three
 * times.
 *
 * `isFinalRing` lives next to `PROGRESSIVE_RADII` precisely so that changing the
 * ring list cannot leave a stale definition of "last" behind somewhere else.
 */
describe("isFinalRing", () => {
  it("is true for the last radius the cycle scores and false for the others", () => {
    expect(isFinalRing(SCORE_DISK_MAX_RADIUS)).toBe(true);
    expect(isFinalRing(SCORE_DISK_RADIUS)).toBe(false);
  });

  it("stays true above the last radius, so an unexpected value never hides the end", () => {
    // Defensive: a caller passing a radius the cycle never scores must not leave
    // the UI stuck in "still widening" forever. Erring towards "finished" keeps
    // a wrong radius a cosmetic bug rather than a permanent spinner.
    expect(isFinalRing(SCORE_DISK_MAX_RADIUS + 1)).toBe(true);
  });
});

/**
 * WHY THIS TEST MATTERS (round 10, stage B).
 *
 * The cell array structured-clones across the worker boundary in a measured
 * 27–35 ms at the 488-chunk cap, three times per move — and in the DEFAULT
 * configuration the page draws none of it, because the `cells` layer is off
 * (DEC-R7b-5/R7b-6). The regions are computed in the worker and the ramp's `max`
 * now arrives as a number, so nothing on the page needs the array.
 *
 * The saving is entirely in ASKING for it correctly. `demo-pipeline` honouring
 * `includeCells` is unit-tested there; what nothing else covers is that the
 * cycle actually sets the flag from the live layer state — and a cycle that
 * always asked for cells would be invisible except as the cost this stage
 * exists to remove.
 */
describe("the refresh cycle asks for cells only when they are drawn", () => {
  const requestFor = async (cellsLayerOn: boolean) => {
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    // `cells` is OFF in DEFAULT_LAYERS, so the ON case is the one that needs a
    // dispatch. Getting this backwards made the first version of these tests
    // assert the same state twice.
    if (cellsLayerOn) {
      demo.store.dispatch(
        demo.actions.layersChanged({
          ...selectLayers(demo.store.getState()),
          cells: true,
        }),
      );
    }
    const asked: boolean[] = [];

    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        // Not `async`: there is nothing to await, and the rule is right that an
        // async function without one is a promise wrapper pretending to be work.
        call: (_kind, payload) => {
          asked.push(payload.includeCells);
          return Promise.resolve({
            snapshot: snapshot("walkable"),
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
    });

    await refresh();
    return asked;
  };

  it("does not ask for cells while the layer is off", async () => {
    // The default configuration, and the whole point of the stage.
    const asked = await requestFor(false);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain(true);
  });

  it("asks for cells once the layer is on", async () => {
    // THE OTHER DIRECTION, and it is what stops this being a deletion. Turning
    // the layer on must bring the array back, or the map draws nothing.
    const asked = await requestFor(true);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain(false);
  });

  it("re-reads the layer for each ring, so a mid-widening switch-off takes effect", async () => {
    // THE INVARIANT THE SIDECAR PROMISES, which nothing verified. Both tests
    // above set the layer before `refresh()` starts, so hoisting the
    // `isLayerEnabled` call out of the ring loop passes them unchanged -- the
    // claim had nothing behind it. Raised in review on #254.
    //
    // Switching OFF is the reachable direction to test: switching ON also
    // triggers a refetch, which would abort the run being observed.
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    demo.store.dispatch(
      demo.actions.layersChanged({
        ...selectLayers(demo.store.getState()),
        cells: true,
      }),
    );

    const asked: boolean[] = [];
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          asked.push(payload.includeCells);
          // Off after the first ring has been asked for.
          demo.store.dispatch(
            demo.actions.layersChanged({
              ...selectLayers(demo.store.getState()),
              cells: false,
            }),
          );
          return Promise.resolve({
            snapshot: snapshot("walkable"),
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
    });

    await refresh();

    // A CAPTURED-ONCE implementation gives [true, true, true]; naming it is what
    // makes this test bite rather than merely pass.
    // TRUE FOR THE FIRST RING ONLY, then false for every remaining one —
    // derived, so the shape survives a change to the ring count.
    expect(asked).toEqual(PROGRESSIVE_RADII.map((_, i) => i === 0));
  });
});

describe("the scene anchor", () => {
  /**
   * Runs the cycle at each position in turn, recording the frameOrigin sent.
   *
   * ADVANCES THE HOLDER BEFORE EACH REFRESH, which is what `main.ts`'s position
   * subscriber does — the anchor moves once, at the top, so the camera and the
   * terrain load read the same value this refresh will send. The cycle used to
   * own that decision and therefore ran it LAST, leaving the other two consumers
   * on the outgoing frame whenever it moved.
   */
  async function originsFor(
    positions: readonly { lat: number; lng: number }[],
  ): Promise<({ lat: number; lng: number } | undefined)[]> {
    const demo = createDemoStore({
      start: positions[0]!,
      category: "walkable",
    });
    const anchors = createAnchorHolder(positions[0]!);
    const sent: ({ lat: number; lng: number } | undefined)[] = [];
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors,
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.frameOrigin);
          return Promise.resolve({
            snapshot: snapshot("walkable"),
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
    });

    for (const position of positions) {
      demo.store.dispatch(demo.actions.positionChanged(position));
      anchors.advance(position);
      await refresh();
    }
    return sent;
  }

  it("keeps ONE frame origin across a walk", async () => {
    // THE REGRESSION THAT WOULD HAVE CAUGHT THE ORIGINAL DEFECT. The frame used
    // to be derived from the position on every publish, so every vertex in the
    // scene moved whenever the user did — which no AR content can live with,
    // the framework's own origin being fixed for the session.
    //
    // Three steps of roughly 20 m, which is a walk, not travel.
    const walk = [
      COLOGNE,
      { lat: COLOGNE.lat + 0.0002, lng: COLOGNE.lng },
      { lat: COLOGNE.lat + 0.0004, lng: COLOGNE.lng },
    ];

    const origins = await originsFor(walk);

    expect(origins.length).toBeGreaterThanOrEqual(3);
    for (const origin of origins) expect(origin).toEqual(COLOGNE);
  });

  it("re-anchors for a DECLARED place change, however small the move", async () => {
    // THE SITE PICKER'S RULE (DEC-R11-7). Choosing a place is a discontinuity,
    // not travel, so it does not consult the distance at all — two picker
    // entries a few hundred metres apart are still two different scenes.
    //
    // Without this the anchor is kept for any move under 5 km, so hopping
    // between nearby places would leave the second one drawn in the first
    // one's frame.
    const near = { lat: COLOGNE.lat + 0.0005, lng: COLOGNE.lng };
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const anchors = createAnchorHolder(COLOGNE);
    const sent: ({ lat: number; lng: number } | undefined)[] = [];
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors,
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.frameOrigin);
          return Promise.resolve({
            snapshot: snapshot("walkable"),
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
    });

    await refresh();
    demo.store.dispatch(demo.actions.positionChanged(near));
    anchors.advance(near, { declared: true });
    await refresh();

    expect(sent.at(-1)).toEqual(near);
  });

  it("sends the anchor the holder ALREADY HOLDS, never one of its own", async () => {
    // WHY THIS TEST MATTERS. This is the structural half of the ordering fix.
    // While the cycle computed the anchor itself, "the camera, the terrain and
    // the geometry agree about the frame" was a rule about statement order in
    // `main.ts`; now it is a consequence of there being one value. The
    // assertion is that a refresh with NO position change re-sends the held
    // origin rather than re-deriving one from wherever the user happens to be —
    // which is what a category switch or a layer toggle does all day.
    const walked = { lat: COLOGNE.lat + 0.0004, lng: COLOGNE.lng };
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const anchors = createAnchorHolder(COLOGNE);
    const sent: ({ lat: number; lng: number } | undefined)[] = [];
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors,
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.frameOrigin);
          return Promise.resolve({
            snapshot: snapshot("walkable"),
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
    });

    // The user has moved and the holder was advanced for it — a step, so the
    // anchor stayed put. A later refresh that nobody told about the move must
    // still send the anchor, not the position.
    demo.store.dispatch(demo.actions.positionChanged(walked));
    anchors.advance(walked);
    await refresh();

    expect(sent.at(-1)).toEqual(COLOGNE);
    expect(sent.at(-1)).not.toEqual(walked);
  });

  it("re-anchors once the user travels past the threshold", async () => {
    // The counterweight. Without it "the origin never moves" would also pass
    // for a scene that ignored position entirely — and the frame's fixed
    // longitude scale really does need re-taking eventually.
    const origins = await originsFor([
      COLOGNE,
      { lat: COLOGNE.lat + 0.1, lng: COLOGNE.lng },
    ]);

    expect(origins.at(-1)).not.toEqual(COLOGNE);
  });
});

describe("the click-path breakdown is reported exactly once per PUBLISHED ring", () => {
  /**
   * Why these tests matter: `onTimings` sits behind three guards that each
   * exist because of a real, reported bug — the superseded-run guard (a flash
   * of the previous position), the error guard (W16's erased error message) and
   * the abort `catch` (finding R3-5, "the scene resets"). The callback was
   * added behind all three and pinned by none of them, so a future reorder that
   * hoisted it above the superseded check would print a ranked breakdown for a
   * position the user had already left, and every test would stay green.
   *
   * A breakdown of a discarded pass is worse than no breakdown: it is a
   * confident, decimal-pointed answer about work nobody is waiting for.
   */
  function timingSetup(
    update: Update,
    onReply?: (signal: AbortSignal) => void,
  ) {
    const seen: number[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: async (_kind, payload, options) => {
          onReply?.(options.signal);
          const snapshot = await update(
            payload.position,
            payload.category,
            payload.radius,
          );
          return {
            snapshot,
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          };
        },
      },
      onCity: () => {},
      onTimings: (t) => seen.push(t.radius),
    });
    return { ...demo, refresh, seen };
  }

  it("emits one breakdown per ring, tagged with the ring it belongs to", async () => {
    // Per pass rather than per click, because stages 6 and 7 are near-zero on
    // rings 3 and 4 by design and a per-click sum would hide exactly that.
    const { refresh, seen } = timingSetup((_position, category, radius) =>
      Promise.resolve({ ...snapshot(category), radius }),
    );

    await refresh();

    // DERIVED. This was `[SCORE_DISK_RADIUS, 3, SCORE_DISK_MAX_RADIUS]` — with
    // a bare literal in the middle, so it described a three-ring world and
    // nothing else.
    expect(seen).toEqual([...PROGRESSIVE_RADII]);
  });

  it("counts the draw of a step once, inside the round trip it happened in", async () => {
    // WHY: the page draws a step while the call is still out. Added to the
    // draw after the reply as well, that time counts twice, and a pass reads
    // longer than the user waited for it, most of all on a slow phone.
    let clock = 0;
    const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    try {
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      const seen: ClickTimings[] = [];
      let draws = 0;
      const city = { cells: ["own"], owed: 0 };
      const areas = {
        slabs: { regions: [], frameOrigin: COLOGNE },
        underground: [],
      };
      const refresh = createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: {
          call: async (_kind, payload, { onStep }) => {
            await Promise.resolve();
            const shown = {
              ...snapshot(payload.category),
              radius: payload.radius,
            };
            clock += 100;
            onStep({ snapshot: shown, scene: { ...areas, city } });
            clock += 1000;
            return {
              snapshot: shown,
              city,
              workerTimings: ZERO_WORKER_TIMINGS,
            };
          },
        },
        // The step's draw takes 40, the one after the reply 7.
        onCity: () => {
          draws += 1;
          clock += draws % 2 === 1 ? 40 : 7;
        },
        onTimings: (t) => seen.push(t),
      });
      await refresh();
      const stage = (name: string) =>
        seen[0]?.stages.find((one) => one.name === name)?.ms;
      expect(seen[0]?.wallMs).toBe(100 + 40 + 1000 + 7);
      expect(stage("draw")).toBe(7);
      expect(stage("step-draw")).toBe(40);
    } finally {
      now.mockRestore();
    }
  });

  it("reports only AFTER the snapshot is published, which is what the guards protect", async () => {
    // The structural property that makes all three guards protective. Every
    // early `return` in the loop — superseded run, error phase on screen, and
    // the `catch` — sits BEFORE the publish, so anything ordered after the
    // publish cannot fire for a pass that did not publish.
    //
    // Asserted as ordering rather than by simulating each guard, because that
    // is the invariant a future reorder would break: hoisting `onTimings`
    // above the publish would print a ranked breakdown for a position the user
    // had already left, and nothing else in this file would notice.
    const order: string[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) =>
          Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          }),
      },
      onCity: () => order.push("mesh"),
      onTimings: () => order.push("timings"),
    });
    demo.store.subscribe(() => {
      if (selectOsmView(demo.store.getState()).snapshot !== undefined) {
        order.push("published");
      }
    });

    await refresh();

    // First ring: mesh, then publish, then the breakdown. Never before.
    expect(order.slice(0, 3)).toEqual(["mesh", "published", "timings"]);
    expect(order.indexOf("timings")).toBeGreaterThan(
      order.indexOf("published"),
    );
  });

  it("opens the click clock BEFORE the fetchStarted dispatch", async () => {
    // r504 REVIEW. The clock used to open twenty-two lines after the dispatch,
    // while three separate documents said `pageResidualMs` covers "the
    // `fetchStarted` dispatch and its subscriber renders". A synchronous store
    // dispatch with subscriber renders behind it is exactly the page-side stage
    // this summary exists to make visible — and it was the only page-side stage
    // the docs named by hand while measuring none of it.
    //
    // It matters beyond bookkeeping: `pageResidualMs` is the ONLY clock in the
    // instrument that can see page time at all (the per-ring algebra cancels
    // it), so an unmeasured page stage here is unmeasurable everywhere.
    //
    // Driven by burning REAL time inside the subscriber rather than by mocking
    // the clock, because the property under test is WHERE the clock opens
    // relative to a synchronous dispatch — against a mocked clock the test
    // would pass with the call in either position.
    const BURN_MS = 20;
    let burned = false;
    let summary: ClickSummary | undefined;

    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) =>
          Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          }),
      },
      onCity: () => {},
      onClickSummary: (s) => {
        summary = s;
      },
    });

    // The first notification after this point is `fetchStarted` — the cycle
    // dispatches it before anything else it does.
    demo.store.subscribe(() => {
      if (burned) return;
      burned = true;
      const until = performance.now() + BURN_MS;
      while (performance.now() < until) {
        /* spin — standing in for an expensive subscriber render */
      }
    });

    await refresh();

    expect(burned).toBe(true);
    // The rings resolve immediately here, so essentially the whole click IS
    // the burn. With the clock opened after the dispatch this was ~0.
    expect(summary?.pageResidualMs ?? 0).toBeGreaterThanOrEqual(BURN_MS - 5);
  });

  it("says nothing when the pass fails", async () => {
    // A thrown pass never reaches the publish, so it never reaches the report.
    // A breakdown printed from the `catch` would be a ranking of a click that
    // produced no answer at all.
    const { refresh, seen } = timingSetup(() =>
      Promise.reject(new Error("overpass exploded")),
    );

    await refresh();

    expect(seen).toEqual([]);
  });
});

describe("the colour scheme", () => {
  it("sends what the getter answers at POST time, and nothing without a getter", async () => {
    // Why this test matters: AR's default (D9) is decided per request; a
    // value captured once would keep sending the choice after AR entry, and
    // a caller without a getter must send no scheme (the worker's default).
    const sent: (string | undefined)[] = [];
    const make = (colourScheme?: () => string) => {
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      return createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: {
          call: (_kind, payload) => {
            sent.push(payload.colourScheme);
            return Promise.resolve({
              snapshot: {
                ...snapshot(payload.category),
                radius: payload.radius,
              },
              ...builtCity(),
              workerTimings: ZERO_WORKER_TIMINGS,
            });
          },
        },
        onCity: () => {},
        ...(colourScheme === undefined ? {} : { colourScheme }),
      });
    };
    let answer = "today";
    const refresh = make(() => answer);
    await refresh();
    const firstRun = sent.splice(0);
    answer = "night";
    await refresh();
    const secondRun = sent.splice(0);
    await make()();
    expect(firstRun.length).toBeGreaterThan(0);
    expect(new Set(firstRun)).toEqual(new Set(["today"]));
    expect(new Set(secondRun)).toEqual(new Set(["night"]));
    expect(new Set(sent)).toEqual(new Set([undefined]));
  });

  it("sends the keys of what the page draws, read at POST time", async () => {
    // Why this test matters: the worker builds whatever the page does not
    // draw; keys captured once would hide a dropped reply.
    const sent: (DrawnCityKeys | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page: { drawn: DrawnCityKeys } = { drawn: { parts: {} } };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.drawn);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      drawn: () => page.drawn,
    });
    await refresh();
    page.drawn = { parts: { a: "k1" } };
    const before = sent.length;
    await refresh();
    expect(
      sent.slice(0, before).every((d) => d?.parts["a"] === undefined),
    ).toBe(true);
    expect(sent.length).toBeGreaterThan(before);
    expect(sent.slice(before).every((d) => d?.parts["a"] === "k1")).toBe(true);
  });

  it("sends whether the ground tint is wanted, read at POST time", async () => {
    // Why this test matters: AR draws no ground plane, so its passes skip the
    // land-use tint (a 4 MB class raster and a 16 MB texture at the demo's
    // window); a value captured once would keep skipping it after AR ends.
    const sent: (boolean | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page = { inAr: true };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.groundTint);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      groundTint: () => !page.inAr,
    });
    await refresh();
    page.inAr = false;
    const before = sent.length;
    await refresh();
    expect(new Set(sent.slice(0, before))).toEqual(new Set([false]));
    expect(new Set(sent.slice(before))).toEqual(new Set([true]));
  });

  it("sends whether invented roofs are wanted, read at POST time", async () => {
    // Why this test matters: the switch flips between passes, and a value
    // captured when the cycle was made would keep building the old choice.
    const sent: (boolean | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page = { roofs: false };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.inventedRoofs);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      inventedRoofs: () => page.roofs,
    });
    await refresh();
    page.roofs = true;
    const before = sent.length;
    await refresh();
    expect(new Set(sent.slice(0, before))).toEqual(new Set([false]));
    expect(new Set(sent.slice(before))).toEqual(new Set([true]));
  });

  it("sends the link's softening of mapped colours, and none without it", async () => {
    // Why this test matters: an absent key must stay absent, or the worker
    // could not tell "the look's own strength" from a strength of nothing.
    const sent: object[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page: { strength?: number } = { strength: 0 };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      tagSoftening: () => page.strength,
    });
    await refresh();
    expect(sent.at(-1)).toHaveProperty("tagSoftening", 0);
    delete page.strength;
    await refresh();
    expect(sent.at(-1)).not.toHaveProperty("tagSoftening");
  });

  it("sends whether zebras and pedestrian areas are wanted, read at POST time", async () => {
    // Why this test matters: as for the roofs, a value captured when the
    // cycle was made would keep building the old choice after a switch.
    const sent: (boolean | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page = { markings: false };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.markings);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      markings: () => page.markings,
    });
    await refresh();
    page.markings = true;
    const before = sent.length;
    await refresh();
    expect(new Set(sent.slice(0, before))).toEqual(new Set([false]));
    expect(new Set(sent.slice(before))).toEqual(new Set([true]));
  });

  it("sends whether the exact water is wanted", async () => {
    // Why this test matters: AR starts in the middle of a session and has no
    // ground for it to lie on; a value read once would go on building it.
    const sent: (boolean | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const page = { water: true };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.water);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      water: () => page.water,
    });
    await refresh();
    page.water = false;
    const before = sent.length;
    await refresh();
    expect(new Set(sent.slice(0, before))).toEqual(new Set([true]));
    expect(new Set(sent.slice(before))).toEqual(new Set([false]));
  });

  it("sends whether the night's lights are wanted, and nothing without a getter", async () => {
    // Why this test matters: the worker builds lamps and glow only when asked.
    // Not sent, the centre's cell stays dark in a city of lit ones; sent
    // unasked, every visitor pays for a look nobody has chosen.
    const sentWith = async (nightStreets?: () => boolean) => {
      const sent: (boolean | undefined)[] = [];
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      const refresh = createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: {
          call: (_kind, payload) => {
            sent.push(payload.nightStreets);
            return Promise.resolve({
              snapshot: {
                ...snapshot(payload.category),
                radius: payload.radius,
              },
              ...builtCity(),
              workerTimings: ZERO_WORKER_TIMINGS,
            });
          },
        },
        onCity: () => {},
        ...(nightStreets === undefined ? {} : { nightStreets }),
      });
      await refresh();
      return new Set(sent);
    };
    expect(await sentWith(() => true)).toEqual(new Set([true]));
    expect(await sentWith(() => false)).toEqual(new Set([false]));
    expect(await sentWith()).toEqual(new Set([undefined]));
  });

  it("sends the details of the city that are wanted now", async () => {
    // Why this test matters: AR starts in the middle of a session and has no
    // ground for them; a value read once would lay pavements over the real one.
    const sent: (CityDetail | undefined)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const all = cityDetailAtBoot("");
    const page = { detail: all };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          sent.push(payload.detail);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      detail: () => page.detail,
    });
    await refresh();
    page.detail = NO_CITY_DETAIL;
    const before = sent.length;
    await refresh();
    expect(new Set(sent.slice(0, before))).toEqual(new Set([all]));
    expect(new Set(sent.slice(before))).toEqual(new Set([NO_CITY_DETAIL]));
  });

  it("reports a failed city build's choices BEFORE the error is dispatched", async () => {
    // Why this test matters: the dropdown reverts only for its own scheme's
    // failed build, and every failure also ends its wait through the store's
    // error; the structured report must arrive first or the wait is gone.
    const order: string[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    demo.store.subscribe(() => {
      if (selectOsmView(demo.store.getState()).loading.phase === "error") {
        if (!order.includes("error")) order.push("error");
      }
    });
    const failing = (error: Error) =>
      createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: { call: () => Promise.reject(error) },
        onCity: () => {},
        onBuildFailed: (failed) => order.push(`build:${failed.colourScheme}`),
      });
    await failing(
      new MeshBuildError("building the city failed: boom", {
        colourScheme: "night",
        inventedRoofs: true,
        markings: true,
      }),
    )();
    expect(order).toEqual(["build:night", "error"]);
    order.length = 0;
    await failing(new Error("Overpass answered 429"))();
    expect(order).toEqual(["error"]);
  });

  describe("a failed city build", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      clearLogBuffer();
    });

    const CHOICES = {
      colourScheme: "night",
      inventedRoofs: true,
      markings: false,
    };

    /** A cycle whose worker answers with a failed build and the snapshot. */
    function failingMesh(onBuildFailed?: (failed: unknown) => void) {
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      const drawn: BuiltCity[] = [];
      const refresh = createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: {
          call: (_kind, payload) =>
            Promise.resolve({
              snapshot: snapshotAt(payload.category, payload.radius),
              ...builtCity(),
              city: {
                cells: [],
                owed: 0,
                failed: {
                  cell: "city",
                  message:
                    "building the city failed: the stitched roof is not closed",
                  stack:
                    "SkeletonFailure: the stitched roof is not closed\n    at assertClosed (skeleton-mesh.ts:1:1)",
                  failedBuild: CHOICES,
                },
              },
              workerTimings: ZERO_WORKER_TIMINGS,
            }),
        },
        onCity: (built) => drawn.push(built),
        ...(onBuildFailed === undefined ? {} : { onBuildFailed }),
      });
      return { demo, drawn, refresh };
    }

    // Why this test matters: a failed build used to reject the whole update,
    // and the store's `fetchFailed` cleared the snapshot with it, so the map
    // lost its cells and the cell rectangle because the 3D city could not be
    // built. The snapshot does not depend on the mesh: it must survive.
    it("keeps the snapshot and reports the failure as non-fatal", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const failed: unknown[] = [];
      const { demo, drawn, refresh } = failingMesh((f) => failed.push(f));
      await refresh();
      const view = selectOsmView(demo.store.getState());
      expect(view.snapshot).toBeDefined();
      expect(view.loading).toEqual({
        phase: "error",
        message: "building the city failed: the stitched roof is not closed",
      });
      // The city still goes to the page: it names the cells that can be built.
      expect(drawn).toHaveLength(1);
      expect(failed).toEqual([CHOICES]);
    });

    // Why this test matters: the error used to reach only the toast, as a
    // message without a stack. It is logged with the worker's stack, tagged
    // with the build's choices and nothing that says where the user is.
    it("logs the failure with the worker's stack and the build's choices", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      clearLogBuffer();
      const { refresh } = failingMesh();
      await refresh();
      const entry = getLogBuffer().at(-1);
      expect(entry?.level).toBe(LogLevel.ERROR);
      expect(entry?.tag).toBe("OsmRefresh");
      expect(entry?.message).toContain("night");
      expect(entry?.message).toContain("at assertClosed");
      expect(entry?.message).not.toContain(String(COLOGNE.lat));
      // The message is on screen already; the log keeps the choices and the
      // frames, nothing the build said (it may one day name a place).
      expect(entry?.message).not.toContain("not closed");
    });

    it("logs any other refresh failure by its stack, without its message", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      clearLogBuffer();
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      await createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: {
          call: () =>
            Promise.reject(
              new Error("Cell 8a0000000000fff has no usable boundary"),
            ),
        },
        onCity: () => {},
      })();
      const entry = getLogBuffer().at(-1);
      expect(entry?.level).toBe(LogLevel.ERROR);
      expect(entry?.message).toContain("The refresh failed");
      expect(entry?.message).not.toContain("8a0000000000fff");
    });

    // Why this test matters: Firefox and Safari write a stack as bare
    // `fn@url:line:col` frames, without the message and without V8's
    // "    at " prefix. Keeping only V8 frames dropped every one of theirs.
    it("keeps the frames of a stack in the Firefox and Safari format", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      clearLogBuffer();
      const error = new Error("Cell 8a0000000000fff has no usable boundary");
      error.stack =
        "scoreRing@https://example.test/worker.js:10:5\nrefresh@https://example.test/main.js:20:7\n";
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      await createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: { call: () => Promise.reject(error) },
        onCity: () => {},
      })();
      const entry = getLogBuffer().at(-1);
      expect(entry?.message).toContain(
        "scoreRing@https://example.test/worker.js:10:5",
      );
      expect(entry?.message).toContain(
        "refresh@https://example.test/main.js:20:7",
      );
      expect(entry?.message).not.toContain("8a0000000000fff");
    });

    // Why this test matters: a V8 stack can carry no "    at " frames at all
    // (an error built far from any frame, or a stack cut to its first
    // line), and V8 always opens it with "Name: message". Keeping every
    // line then put the message, which may name a place, into the log.
    it("drops the message from a V8 stack that has no frames", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      clearLogBuffer();
      const error = new RangeError(
        "No tiles near Heidelberg Altstadt\nnor around Neckarwiese",
      );
      error.stack =
        "RangeError: No tiles near Heidelberg Altstadt\nnor around Neckarwiese\n";
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      await createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker: { call: () => Promise.reject(error) },
        onCity: () => {},
      })();
      const entry = getLogBuffer().at(-1);
      expect(entry?.message).toContain("RangeError");
      expect(entry?.message).not.toContain("Heidelberg");
      expect(entry?.message).not.toContain("Neckarwiese");
    });

    // Why this test matters: a failed build's error carries the worker's
    // stack, and the worker's error may have another name than the one the
    // page throws. Its first line then reads "OtherName: message", which a
    // check for this error's own name let through, message and all. A
    // name need not be one word either: a custom error may carry spaces or
    // brackets in it. The frame after the header must survive: a check
    // that dropped every line would pass the message checks too.
    for (const name of ["TypeError", "Mesh build [worker] Error"]) {
      it(`drops the message from a stack header written under another error's name, keeping its frame (${name})`, async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        clearLogBuffer();
        const error = new Error("No tiles near Heidelberg Altstadt");
        // The header as V8 writes it, then a bare frame: the message
        // differs from this error's own, so only the header check drops it.
        error.stack = `${name}: No tiles near Heidelberg Altstadt, nor the Neckarwiese\nscoreRing@https://example.test/worker.js:10:5\n`;
        const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
        await createRefreshCycle({
          store: demo.store,
          actions: demo.actions,
          anchors: createAnchorHolder(COLOGNE),
          worker: { call: () => Promise.reject(error) },
          onCity: () => {},
        })();
        const entry = getLogBuffer().at(-1);
        expect(entry?.message).toContain(
          "scoreRing@https://example.test/worker.js:10:5",
        );
        expect(entry?.message).not.toContain("Heidelberg");
        expect(entry?.message).not.toContain("Neckarwiese");
      });
    }
  });
});

describe("the load report (the neighbour ring and the perf log's memory)", () => {
  it("asks for memory only when the page does, and reports the ring after the publish", async () => {
    // Why this test matters: the pane's `data-ring` and the perf log's ring
    // time are set from this report, so it must come after the mesh and the
    // snapshot it describes are published; and the worker must read its
    // memory only when the page asks, so a session without `perf=1` pays
    // nothing for it.
    const asked: (boolean | undefined)[] = [];
    const events: string[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    demo.store.subscribe(() => {
      if (selectOsmView(demo.store.getState()).snapshot !== undefined) {
        if (!events.includes("snapshot")) events.push("snapshot");
      }
    });
    const ring = { wanted: 6, held: 6, failed: 0, settled: true, version: 6 };
    const page = { perf: false };
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          asked.push(payload.reportMemory);
          return Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
            ring,
            ...(payload.reportMemory === true
              ? {
                  memory: { indexFeatures: 3, ringFeatures: 12 },
                  stepTimes: {
                    cells: { built: 1, ms: [5] },
                    cellWrites: { stored: 0, failed: 0, ms: 0 },
                  },
                }
              : {}),
          });
        },
      },
      onCity: () => {
        events.push("mesh");
      },
      reportMemory: () => page.perf,
      onLoadReport: (report) => {
        events.push(
          ["ring", "memory", "stepTimes"].filter((k) => k in report).join("+"),
        );
      },
    });
    await refresh();
    expect(new Set(asked)).toEqual(new Set([false]));
    expect(events.slice(0, 3)).toEqual(["mesh", "snapshot", "ring"]);
    page.perf = true;
    events.length = 0;
    await refresh();
    expect(events).toContain("ring+memory+stepTimes");
    expect(events).not.toContain("ring");
  });

  it("stays silent when the reply carries neither", async () => {
    // Why this test matters: with `ring=off` and without `perf=1`
    // nothing may change; a report with nothing in it would still mark the
    // pane and the log.
    const reports: unknown[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) =>
          Promise.resolve({
            snapshot: { ...snapshot(payload.category), radius: payload.radius },
            ...builtCity(),
            workerTimings: ZERO_WORKER_TIMINGS,
          }),
      },
      onCity: () => {},
      onLoadReport: (report) => reports.push(report),
    });
    await refresh();
    expect(reports).toEqual([]);
  });
});

describe("a refresh while cells of the city are owed", () => {
  const RING = { wanted: 6, held: 3, failed: 0, settled: false, version: 3 };

  // Why this test matters: a tap must wait for at most the one cell under
  // way. The worker answers in order, so a question for the next cell posted
  // before the refresh would put a second build in front of the tap.
  it("is posted before the next cell is asked for", async () => {
    const posted: string[] = [];
    let owed = 3;
    /** The cell builds under way, each ended by the test. */
    const builds: (() => void)[] = [];
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const reply = () => ({ ...builtCity().city, owed });
    const loop: { current?: CityLoop } = {};
    const refresh = createRefreshCycle({
      store: demo.store,
      actions: demo.actions,
      anchors: createAnchorHolder(COLOGNE),
      worker: {
        call: (_kind, payload) => {
          posted.push("update");
          return Promise.resolve({
            snapshot: snapshotAt(payload.category, payload.radius),
            ...builtCity(),
            city: reply(),
            ring: RING,
            workerTimings: ZERO_WORKER_TIMINGS,
          });
        },
      },
      onCity: () => {},
      onBusyChange: (busy) => loop.current?.busyChanged(busy),
    });
    loop.current = createCityLoop({
      mayAsk: () => !refresh.busy,
      ask: () => {
        posted.push("cityPart");
        return new Promise((resolve) => {
          builds.push(() => {
            owed -= 1;
            resolve({ kind: "built", city: reply(), buildMs: 1 });
          });
        });
      },
      onBuilt: () => {},
      onFailed: () => {},
    });
    await refresh();
    const passes = PROGRESSIVE_RADII.map(() => "update");
    expect(posted).toEqual([...passes, "cityPart"]);
    const tap = refresh();
    // The cell under way ends in the worker, its reply overtaken by the tap.
    builds[0]!();
    await tap;
    expect(posted).toEqual([...passes, "cityPart", ...passes, "cityPart"]);
  });
});

describe("a notice of the worker beside a refresh", () => {
  // Why this test matters: the page leaves `ownCellArrived` to the running
  // refresh. That is safe only while a later pass follows, which reads the
  // cell from the cache. The worker posts such a notice right after a pass's
  // reply, so were the refresh still busy a task after its LAST reply (one
  // timer or worker call after the loop), the notice would be lost and the
  // cell stay undrawn for minutes.
  it.each(PROGRESSIVE_RADII.map((_, i) => i + 1))(
    "is answered by a later pass or finds the refresh over, right after pass %i",
    async (noticeAfter) => {
      const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
      const passes = PROGRESSIVE_RADII.length;
      let posted = 0;
      let runs = 0;
      let busyAtNotice: boolean | undefined;
      let deliver: (data: unknown) => void = () => undefined;
      /** Each message is a task of its own, in the order posted. */
      const toPage = (data: unknown): void => {
        setTimeout(() => {
          deliver(data);
        }, 0);
      };
      const worker = createRpcClient(
        {
          listen: (handler) => {
            deliver = handler;
          },
          post: (message) => {
            if (message.kind !== "update") return;
            posted += 1;
            const { category, radius } = message.payload as {
              category: string;
              radius: number;
            };
            toPage({
              id: message.id,
              ok: true,
              value: {
                snapshot: snapshotAt(category, radius),
                ...builtCity(),
                workerTimings: ZERO_WORKER_TIMINGS,
              },
            });
            if (posted === noticeAfter) toPage({ notice: "ownCellArrived" });
          },
          terminate: () => undefined,
        },
        {
          // The page's own handling of the notice.
          onNotice: () => {
            busyAtNotice = refresh.busy;
            if (!refresh.busy) void refresh();
          },
        },
      );
      const refresh = createRefreshCycle({
        store: demo.store,
        actions: demo.actions,
        anchors: createAnchorHolder(COLOGNE),
        worker,
        onCity: () => {},
        onBusyChange: (busy) => {
          if (busy) runs += 1;
        },
      });
      void refresh();
      await vi.waitFor(() => {
        expect(busyAtNotice).toBeDefined();
        expect(refresh.busy).toBe(false);
      });
      const last = noticeAfter === passes;
      expect(busyAtNotice).toBe(!last);
      expect(runs).toBe(last ? 2 : 1);
      expect(posted).toBe(runs * passes);
    },
  );
});
