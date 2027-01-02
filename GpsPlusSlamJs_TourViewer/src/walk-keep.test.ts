/**
 * A walk kept on the phone across a reload: what is written, what is read
 * back, and when it is forgotten. Driven through the page's real store, with
 * a storage in memory: a second store over the same storage is the page after
 * a reload.
 */
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { calcGpsCoords } from "gps-plus-slam-app-framework/core";
import {
  createEmptyTourManifest,
  type TourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-stations";
import { describe, expect, it } from "vitest";

import { wireStationGuide } from "./station-guide";
import { walkFinishWaitId, walkRoute, walkStatus } from "./station-run";
import {
  playableStory,
  stationContent,
} from "./test-support/station-content.js";
import { tourDocumentActions } from "./tour-document";
import { createTourViewerStore } from "./tour-viewer-session";
import { WALK_KEEP_KEY, WALK_KEEP_MS, wireWalkKeep } from "./walk-keep";
import { guideTourChanged } from "./visitor-guide-slice";
import {
  blockShown,
  selectShownBlocks,
  selectWalkKept,
  selectWelcomePending,
  skipTaken,
  targetChosen,
  walkRestarted,
  walkStarted,
  walkStepped,
} from "./visitor-walk-slice";
import type { WalkStep } from "./station-run";

// The core's geodesy needs an activated store (the framework's factory).
createSlamAppStore({ storageBackend: new NullStorageBackend() });

const HOUR = 3_600_000;
const zero = { lat: 47.5, lon: 8.7 };

function station(id: string, north: number): TourStation {
  const geo = calcGpsCoords(zero, [north, 0, 0]);
  return {
    id,
    title: id,
    geo: { lat: geo.lat, lon: geo.lon, alt: 400, headingDeg: 0 },
    ...stationContent([playableStory(`${id}-story`)]),
    activateRadiusM: 20,
    foundRadiusM: 5,
    hint: "arrow",
  };
}

function tour(over: Partial<TourManifest> = {}): TourManifest {
  return {
    ...createEmptyTourManifest(),
    tourId: "tour-1",
    saves: ["save-1"],
    order: "any",
    stations: [station("a", 0), station("b", 100), station("c", 200)],
    ...over,
  };
}

function memoryStorage() {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
  };
}

const clock = { now: 1_800_000_000_000 };

/** A page's life: its store with the keeping wired. */
function page(storage: ReturnType<typeof memoryStorage> | null) {
  const store = createTourViewerStore();
  wireWalkKeep({ store, storage, now: () => clock.now });
  const walk = () => store.getState().visitorWalk;
  return {
    store,
    walk,
    open: (manifest: TourManifest) =>
      store.dispatch(tourDocumentActions.opened({ manifest })),
    /** What the guide does at its first tick in AR. */
    start: (manifest: TourManifest) =>
      store.dispatch(
        walkStarted({
          order: manifest.order,
          route: walkRoute(manifest.stations, new Set()),
        }),
      ),
    steps: (...steps: WalkStep[]) => {
      for (const step of steps) store.dispatch(walkStepped(step));
    },
    states: () =>
      walk().progress?.stations.map((s) => (s.skipped ? "skipped" : s.state)) ??
      null,
  };
}

const visited = (id: string): WalkStep[] => [
  { kind: "found", id },
  { kind: "finish", id },
];

describe("a walk kept on the phone", () => {
  // Why this test matters: this is the fault itself - a visitor whose page
  // reloads in the middle of a walk had to start from nothing.
  it("goes on after a reload: found, skipped and the chosen target, before and after AR starts", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    before.store.dispatch(targetChosen("c"));
    before.store.dispatch(blockShown({ stationId: "a", blockId: "sign" }));

    const after = page(storage);
    after.open(tour());
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
    expect(after.walk().chosenId).toBe("c");
    expect(selectShownBlocks(after.store.getState(), "a")).toEqual(["sign"]);
    expect(selectWelcomePending(after.store.getState())).toBe(true);
    // The guide's start of the walk in AR keeps it.
    after.start(tour());
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
    after.steps({ kind: "skip", id: "b" });
    const third = page(storage);
    third.open(tour());
    expect(third.states()).toEqual(["done", "skipped", "waiting"]);
  });

  // Why: the skip clocks run on the page's time of their own visit; a kept
  // one would offer the skip at once after a pause.
  it("starts the skip clocks anew and offers no undo of a skip from before", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"), {
      kind: "focus",
      id: "b",
      atMs: 1,
      distanceM: 50,
    });
    before.store.dispatch(skipTaken({ id: "b", atMs: clock.now }));
    const after = page(storage);
    after.open(tour());
    expect(walkStatus(after.walk().progress!, "b")).toMatchObject({
      focusedAtMs: null,
      focusDistanceM: null,
    });
    expect(after.walk().lastSkip).toBeNull();
    expect(after.walk().note).toBeNull();
  });

  // Why: a complete tour waits on its last station to finish; without that
  // the completion card could never come after a reload. A finished one
  // must not open its list a second time.
  it("keeps what a complete tour waits on, and that it finished", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"), ...visited("c"), ...visited("b"));
    const waiting = page(storage);
    waiting.open(tour());
    expect(walkFinishWaitId(waiting.walk().progress!)).toBe("b");
    waiting.start(tour());
    waiting.steps({ kind: "finish-tour" });
    const finished = page(storage);
    finished.open(tour());
    expect(finished.walk().progress?.finished).toBe(true);
    expect(finished.walk().completionSeen).toBe(true);
    expect(finished.walk().sheet).toBe("peek");
  });

  // Why: the limit counts from the visitor's last step. Opening the page
  // again must not push it on, or yesterday's walk would come back.
  it.each([1, WALK_KEEP_MS - 1])("is kept for %d ms", (age) => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    const at = clock.now;
    clock.now = at + age;
    const after = page(storage);
    after.open(tour());
    expect(after.states()?.[0]).toBe("done");
    after.start(tour());
    clock.now = at + WALK_KEEP_MS;
    const late = page(storage);
    late.open(tour());
    expect(late.states()).toBeNull();
    clock.now = at;
  });

  // Why: a changed file may have other stations or other stories at them,
  // so old marks would say nothing true. Another tour's walk stays its own.
  it("is for that version of that tour only, and two tours keep their own", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    const saved = tour({ saves: ["save-1", "save-2"] });
    before.open(saved);
    expect(before.states()).toBeNull();
    before.start(saved);
    expect(before.states()).toEqual(["waiting", "waiting", "waiting"]);
    before.steps({ kind: "skip", id: "c" });
    const other = page(storage);
    other.open(tour());
    expect(other.states()).toEqual(["done", "waiting", "waiting"]);
    other.open(saved);
    expect(other.states()).toEqual(["waiting", "waiting", "skipped"]);
  });

  it("starts over: everything waits again, here and after a reload", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    before.store.dispatch(blockShown({ stationId: "a", blockId: "sign" }));
    before.store.dispatch(walkRestarted());
    // Still a walk: the guide starts none again for the same tour.
    expect(before.states()).toEqual(["waiting", "waiting", "waiting"]);
    expect(before.walk().shownBlocks).toEqual({});
    const after = page(storage);
    after.open(tour());
    expect(after.states()).toBeNull();
    // What is walked from then on is kept as before.
    before.steps(...visited("b"));
    after.open(tour());
    expect(after.states()).toEqual(["waiting", "done", "waiting"]);
    // Right after a reload, before AR.
    after.store.dispatch(walkRestarted());
    after.start(tour());
    expect(after.states()).toEqual(["waiting", "waiting", "waiting"]);
  });

  // Why: the start page says how long the progress is kept; where the
  // browser refuses to store it, the page must not promise it.
  it("says whether the phone keeps it, and goes on without a storage", () => {
    const kept = page(memoryStorage());
    kept.open(tour());
    kept.start(tour());
    kept.steps(...visited("a"));
    expect(selectWalkKept(kept.store.getState())).toBe(true);
    const full = memoryStorage();
    full.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    for (const storage of [null, full]) {
      const none = page(storage);
      none.open(tour());
      none.start(tour());
      none.steps(...visited("a"));
      expect(none.states()).toEqual(["done", "waiting", "waiting"]);
      expect(selectWalkKept(none.store.getState())).toBe(false);
    }
  });

  // Why: the storage is shared with other versions of the app; nothing in
  // it may stop a tour from opening.
  it.each([
    "no json",
    "null",
    "[]",
    '{"x":1}',
    "@entry null",
    '@entry {"atMs":"now","stations":{"a":"done"}}',
    '@entry {"atMs":@now,"stations":[1]}',
    '@entry {"atMs":@now,"stations":{"a":"flying","zzz":"done"},"shownBlocks":{"a":3},"chosenId":7}',
  ])("reads %s as no walk", (raw) => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    const key = Object.keys(
      JSON.parse(storage.held.get(WALK_KEEP_KEY)!) as object,
    )[0]!;
    storage.held.set(
      WALK_KEEP_KEY,
      raw.startsWith("@entry ")
        ? `{${JSON.stringify(key)}:${raw.slice(7).replace("@now", String(clock.now))}}`
        : raw,
    );
    const after = page(storage);
    after.open(tour());
    after.start(tour());
    expect(after.states()).toEqual(["waiting", "waiting", "waiting"]);
    after.steps(...visited("b"));
    const third = page(storage);
    third.open(tour());
    expect(third.states()).toEqual(["waiting", "done", "waiting"]);
  });

  // Why: one broken part must not take the readable marks with it, nor reach
  // the store in another shape than its readers expect.
  it("keeps the readable marks beside broken parts", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    const all = JSON.parse(storage.held.get(WALK_KEEP_KEY)!) as Record<
      string,
      object
    >;
    for (const [key, walk] of Object.entries(all)) {
      all[key] = {
        ...walk,
        chosenId: 7,
        shownBlocks: { a: ["sign", 3], b: 3 },
      };
    }
    storage.held.set(WALK_KEEP_KEY, JSON.stringify(all));
    const after = page(storage);
    after.open(tour());
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
    expect(after.walk().chosenId).toBeNull();
    expect(after.walk().shownBlocks).toEqual({ a: ["sign"] });
  });

  it("drops walks past the limit from the storage at the next write", () => {
    const storage = memoryStorage();
    const first = page(storage);
    first.open(tour());
    first.start(tour());
    first.steps(...visited("a"));
    clock.now += 13 * HOUR;
    const next = tour({ tourId: "tour-2" });
    first.open(next);
    first.start(next);
    first.steps(...visited("b"));
    const held = JSON.parse(storage.held.get(WALK_KEEP_KEY)!) as object;
    expect(Object.keys(held)).toHaveLength(1);
    clock.now -= 13 * HOUR;
  });
});

/** The guide on the page's store, the visitor 50 m north of the first
 *  station; `held` holds the stations back. */
function guideOn(
  store: ReturnType<typeof page>["store"],
  manifest: TourManifest,
  held: () => boolean = () => false,
) {
  const found: string[] = [];
  const now = clock.now;
  const guide = wireStationGuide({
    dom: {
      line: { textContent: "", hidden: true },
      skip: { textContent: "", hidden: true, dataset: {} },
    },
    tour: () =>
      held()
        ? null
        : {
            assets: new Set(),
            stations: manifest.stations,
            order: manifest.order,
          },
    placementAllowed: () => true,
    zero: () => zero,
    visitor: () => ({
      nue: [50, 401.5, 0],
      gpsPoints: [{ latLongAccuracy: 4 }],
      fixNue: [50, 400, 0],
      aligned: true,
      fixAtMs: now,
      fixAccuracyM: 4,
    }),
    codeLinedUp: () => false,
    alignmentReady: () => true,
    trackingReady: () => true,
    startHud: () => ({ dispose: () => undefined }),
    now: () => now,
    guideStore: store,
    walkStore: store,
    onFound: (s) => found.push(s.id),
  });
  return { guide, found };
}

describe("the guide on a walk read back", () => {
  // Why this test matters: a reload in the middle of a story leaves its
  // station found and not done. In a fixed order nothing else is offered
  // then, so unless the story plays again the walk stands still for good.
  it("plays the cut-short story again and then offers the next station", () => {
    const fixed = tour({ order: "fixed" });
    const storage = memoryStorage();
    const before = page(storage);
    before.open(fixed);
    before.start(fixed);
    before.steps({ kind: "found", id: "a" });

    const after = page(storage);
    after.open(fixed);
    const { guide, found } = guideOn(after.store, fixed);
    guide.tick();
    guide.tick();
    expect(found).toEqual(["a"]);
    guide.storyEnded("a");
    guide.tick();
    expect(guide.view()?.focusId).toBe("b");
  });

  // Why: the stations may come later than the first frame in AR (they wait
  // for a first fix), and a guide without stations clears its walk. The one
  // read back is not its own yet.
  it("keeps the walk while the stations are held back", () => {
    const storage = memoryStorage();
    const before = page(storage);
    before.open(tour());
    before.start(tour());
    before.steps(...visited("a"));
    const after = page(storage);
    after.open(tour());
    let held = true;
    const { guide } = guideOn(after.store, tour(), () => held);
    guide.tick();
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
    held = false;
    guide.tick();
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
  });

  // Why: the guide tells the store of a changed tour before it starts that
  // tour's walk, and the walk kept for the new tour is there by then.
  it("keeps the walk of a second tour opened in the same page", () => {
    const second = tour({ tourId: "tour-2" });
    const storage = memoryStorage();
    const before = page(storage);
    before.open(second);
    before.start(second);
    before.steps(...visited("a"));
    const after = page(storage);
    after.open(tour());
    after.start(tour());
    after.open(second);
    after.store.dispatch(guideTourChanged());
    after.start(second);
    expect(after.states()).toEqual(["done", "waiting", "waiting"]);
  });
});
