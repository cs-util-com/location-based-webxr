/**
 * The demo's store — the one thing every view reads.
 *
 * Why these tests matter:
 * The framework slice is already tested; what is untested until here is the
 * BINDING — that the demo mounts it under a key its selectors agree on, that
 * `DemoSnapshot` survives RTK's serialisability check, and that a subscriber
 * fires exactly when the thing it draws has changed. The last one is the whole
 * reason the store exists: a subscriber that fires on every dispatch redraws
 * ~931 Leaflet polygons when the user ticks a checkbox, and one that never
 * fires is the stale map this round is fixing.
 *
 * @see osm-store.ts.md
 */

import { ZERO_STAGE_TIMINGS } from "./snapshot-timings-fixture.js";
import { describe, it, expect, vi } from "vitest";

import {
  housesDueChanged,
  selectHousesDue,
  ambientOcclusionChanged,
  cityShadowsChanged,
  selectCityShadows,
  selectEffectiveShadowTier,
  colourSchemeChanged,
  createDemoStore,
  forestsChanged,
  inventedRoofsChanged,
  markingsChanged,
  selectAmbientOcclusion,
  noonLookChanged,
  selectNoonLook,
  selectColourScheme,
  selectForests,
  selectInventedRoofs,
  selectMarkings,
  selectLookWeights,
  selectPaintedWeight,
  selectOsmView,
  selectSun,
  selectSunDriver,
  summariseSnapshot,
  sunDriverChanged,
  sunMoved,
  sunPlaceMoved,
} from "./osm-store.js";
import { timeAtElevation } from "gps-plus-slam-app-framework/geo/solar-position";
import { lookWeightsAt } from "./look-driver.js";
import { paintedWeightAt } from "./painted-evening.js";
import type { DemoSnapshot } from "./demo-pipeline.js";
import { DEFAULT_LAYERS, toggleLayer } from "./layers.js";
import { DEFAULT_GROUND_MODE } from "./ground-mode.js";

import { SCORE_DISK_MAX_RADIUS } from "osm-h3";

const COLOGNE = { lat: 50.9413, lng: 6.9583 };

const snapshot = (cells: number): DemoSnapshot => ({
  position: COLOGNE,
  category: "walkable",
  threshold: 1,
  cells: Array.from({ length: cells }, (_, i) => ({
    cell: `cell-${i}`,
    scores: { walkable: 2 },
    contributors: { walkable: { "way/1": 2 } },
  })),
  regions: [],
  missingTiles: [],
  loadedTiles: ["871fa199affffff"],
  cellCount: cells,
  observedMax: 2,
  // EVERY generated cell scores 2 against a threshold of 1, so the count is
  // `cells`. It was hard-coded to 1 when the field was added, which made the
  // fixture disagree with its own cells and would have hidden a legend or
  // status-count regression (r513 review).
  aboveThresholdCount: cells,
  undergroundCount: 0,
  undergroundOutlines: [],
  stats: { chunksScored: 1, chunksReused: 0, geometryBuilt: 1 },
  timings: ZERO_STAGE_TIMINGS,
  // The last ring: these tests are about the store, and a half-widened fixture
  // would say something this file is not trying to say.
  radius: SCORE_DISK_MAX_RADIUS,
});

describe("createDemoStore", () => {
  it("mounts the slice where the selectors look for it", () => {
    const { store } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const view = selectOsmView(store.getState());
    expect(view.position).toEqual(COLOGNE);
    expect(view.category).toBe("walkable");
    expect(view.snapshot).toBeUndefined();
  });

  it("stores the snapshot without RTK complaining about anything ELSE in the state", () => {
    // NOT a serialisability guard on the snapshot — that channel is closed on
    // purpose. `ignoredActions` skips the whole action scan and `ignoredPaths`
    // skips the state subtree, so a `Map` inside the snapshot now produces zero
    // `console.error` calls and this assertion would pass regardless. It still
    // earns its place for the REST of the state — `position`, `category`,
    // `loading` and friends are all scanned — and for proving the dispatch
    // path stores what it was given.
    //
    // The snapshot's own guarantee moved to `demo-pipeline.test.ts`, against a
    // real pipeline snapshot rather than a fixture written next to the
    // assertion. See `osm-store.ts.md`.
    const { store, actions } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      errors.push(args);
    });
    store.dispatch(actions.snapshotReady(snapshot(3)));
    spy.mockRestore();

    expect(errors).toEqual([]);
    expect(selectOsmView(store.getState()).snapshot?.cells).toHaveLength(3);
  });
});

describe("summariseSnapshot", () => {
  it("replaces the snapshot with a count, so devtools does not serialise ~931 cells", () => {
    const state = {
      osmView: { snapshot: snapshot(931), category: "walkable" },
    };
    const sanitised = summariseSnapshot(state) as unknown as {
      osmView: { snapshot: string; category: string };
    };
    expect(sanitised.osmView.snapshot).toBe("«931 cells, 0 regions»");
    expect(sanitised.osmView.category).toBe("walkable");
  });

  it("reports the count even when the cell array was not sent", () => {
    // THE SHIPPED DEFAULT since round 10 stage B: the `cells` layer is off, so
    // the snapshot carries `cellCount` and an EMPTY array. A summariser reading
    // `cells.length` says "0 cells" for every real snapshot while the status
    // line reports thousands -- and the test above cannot catch it, because its
    // fixture populates `cells` directly. Raised in review on #254.
    const withheld: DemoSnapshot = { ...snapshot(931), cells: [] };
    const sanitised = summariseSnapshot({
      osmView: { snapshot: withheld, category: "walkable" },
    }) as unknown as { osmView: { snapshot: string } };

    expect(sanitised.osmView.snapshot).toBe("«931 cells, 0 regions»");
  });

  it("survives an empty state, because devtools sanitises before the first dispatch", () => {
    // A sanitiser that throws takes the whole app down through a devtools
    // extension the developer may not even know is installed.
    expect(() => summariseSnapshot({})).not.toThrow();
    expect(() =>
      summariseSnapshot({ osmView: { snapshot: undefined } }),
    ).not.toThrow();
  });
});

describe("subscribeToOsmView", () => {
  it("fires only when the selected value changes, not on every dispatch", () => {
    // ~931 polygons per redraw is the cost of getting this wrong.
    const { store, actions, subscribe } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const seen = vi.fn();
    subscribe((view) => view.snapshot, seen);

    store.dispatch(actions.showBelowThresholdChanged(true));
    store.dispatch(actions.cellSelected("cell-1"));
    expect(seen).not.toHaveBeenCalled();

    const first = snapshot(2);
    store.dispatch(actions.snapshotReady(first));
    expect(seen).toHaveBeenCalledTimes(1);
    // Asserted on the first argument only: the callback also receives the
    // PREVIOUS value, which several subscribers need (the 3D view rebuilds its
    // meshes only when the features behind them changed).
    expect(seen.mock.lastCall?.[0]).toBe(first);
    expect(seen.mock.lastCall?.[1]).toBeUndefined();
  });

  it("fires with `undefined` when a failed fetch clears the snapshot", () => {
    // The W1 path end to end: the map's subscriber must be TOLD the snapshot
    // is gone, or it has no reason to clear the cells it drew.
    const { store, actions, subscribe } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const seen = vi.fn();
    store.dispatch(actions.snapshotReady(snapshot(1)));
    subscribe((view) => view.snapshot, seen);

    store.dispatch(actions.fetchFailed("Overpass said no"));
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.lastCall?.[0]).toBeUndefined();
  });

  it("tells a data failure apart from a notice", () => {
    // Why this test matters: `main.ts` ends every waiting build switch when
    // the data failed, because no new city will come. A notice of another flow
    // (a refused location, a failed quest search) shares the error phase but
    // leaves the rebuild running, so the switch must go on waiting for it.
    const { store, actions, onDataFailed } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const failed = vi.fn();
    const off = onDataFailed(failed);

    store.dispatch(actions.nonFatalError("location denied"));
    store.dispatch(actions.fetchStarted("fetching"));
    expect(failed).not.toHaveBeenCalled();

    // The same message twice is two failures.
    store.dispatch(actions.fetchFailed("the worker failed"));
    store.dispatch(actions.fetchFailed("the worker failed"));
    expect(failed).toHaveBeenCalledTimes(2);

    off();
    store.dispatch(actions.fetchFailed("the worker failed"));
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it("stops firing once unsubscribed", () => {
    const { store, actions, subscribe } = createDemoStore({
      start: COLOGNE,
      category: "walkable",
    });
    const seen = vi.fn();
    const off = subscribe((view) => view.category, seen);
    store.dispatch(actions.categoryChanged("battleArea"));
    off();
    store.dispatch(actions.categoryChanged("restingArea"));
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

/**
 * The store migration to `createSlamAppStore` (AR milestone 1).
 *
 * Why these tests matter: the migration was described in this file's own source
 * as "a one-line change" for a year, and it was not. The framework's factory
 * hardcoded its dev-check exemptions, so adopting it naively would have
 * reintroduced a **measured 71 ms per dispatch** — the deep serialisability
 * walk over ~931 scored cells — in exactly the builds someone uses to judge
 * whether the app feels fast. That regression is invisible: nothing fails, the
 * app just gets slower in development.
 *
 * So the exemption is pinned, and so is the framework state AR needs, because
 * "the store still works" is not the property the migration was for.
 */
describe("the demo store after the framework migration", () => {
  it("exempts the snapshot from BOTH dev walks, asserted on the config", () => {
    // REWRITTEN. The first version dispatched a snapshot and asserted no
    // `console.error` containing "serializable" — and the fixture snapshot is
    // entirely plain, so RTK emits nothing with or WITHOUT the exemption. It
    // passed either way while its comment called it "the 71 ms regression, as
    // an observable". The adjacent test at the top of this file already says
    // that channel is closed on purpose.
    //
    // The 71 ms symptom is a TIMING warning ("SerializableStateInvariantMiddleware
    // took 71ms…") on `console.warn`, not a serialisability complaint — and it
    // only appears under a load no unit test should manufacture. So the honest
    // assertion is on the thing that was actually at risk: that a non-plain
    // value in the snapshot passes through both dev walks silently. A `Map` is
    // the exact value RTK objects to, and the one `osm-store.ts.md` names.
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });

    demo.store.dispatch(
      demo.actions.snapshotReady({
        ...snapshot(3),
        // Deliberately non-serialisable. Without the exemption RTK logs for
        // both the ACTION and the resulting STATE path.
        stats: new Map([["chunksScored", 1]]),
      } as unknown as DemoSnapshot),
    );

    const complaints = error.mock.calls
      .flat()
      .filter((arg) => typeof arg === "string" && /serializ/i.test(arg));
    expect(complaints).toEqual([]);
    error.mockRestore();
  });

  it("keeps scanning the REST of the state, so the exemption is narrow", () => {
    // The counterweight, and the reason the exemption is two named paths rather
    // than `enableDevChecks: false`. A non-plain value OUTSIDE the snapshot must
    // still be reported — otherwise the migration bought the 71 ms back by
    // turning every check off, which is the option this design rejected.
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });

    demo.store.dispatch({
      type: "osmView/nonFatalError",
      payload: new Map([["not", "plain"]]),
    });

    const complaints = error.mock.calls
      .flat()
      .filter((arg) => typeof arg === "string" && /serializ/i.test(arg));
    expect(complaints.length).toBeGreaterThan(0);
    error.mockRestore();
  });

  it("carries the framework GPS state that AR mode reads", () => {
    // THE REASON THE MIGRATION HAPPENED. Without these slices the AR origin
    // (`selectZeroReference`) and the alignment subscription have nothing to
    // read, and the failure would appear only once someone entered AR.
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    const state: unknown = demo.store.getState();

    for (const slice of ["gpsData", "arElements", "tracking"]) {
      expect(state, `${slice} must exist for the AR wiring`).toHaveProperty(
        slice,
      );
    }
  });

  it("still exposes the demo's own slice unchanged", () => {
    // The counterweight: the migration must not have moved the demo's state.
    const demo = createDemoStore({ start: COLOGNE, category: "walkable" });
    expect(selectOsmView(demo.store.getState()).category).toBe("walkable");
  });
});

describe("the colour scheme", () => {
  it("starts at the link's scheme or the default, and takes only the table's names", () => {
    // Why this test matters: the scheme is the worker's build key; a name
    // outside the table must never reach it, and a link's scheme must be
    // the boot state, not a change after boot (which would rebuild twice).
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectColourScheme(plain.store.getState())).toBe("painted");
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      colourScheme: "today",
    });
    expect(selectColourScheme(linked.store.getState())).toBe("today");
    plain.store.dispatch({ type: "colourScheme/changed", payload: "neon" });
    plain.store.dispatch({ type: "colourScheme/changed", payload: "toString" });
    expect(selectColourScheme(plain.store.getState())).toBe("painted");
    plain.store.dispatch(colourSchemeChanged("today"));
    expect(selectColourScheme(plain.store.getState())).toBe("today");
    // The framework's slice is untouched by it.
    expect(selectOsmView(plain.store.getState()).category).toBe("x");
  });
});

describe("the ambient occlusion switch", () => {
  it("starts on, or off from the link, and takes only booleans", () => {
    // Why this test matters: the light dialog toggles the AO through this
    // field and the 3D view follows it, so a non-boolean must never reach the
    // view, and the link's `ao=off` must be the boot state, so a view that
    // starts without AO never builds the pass.
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectAmbientOcclusion(plain.store.getState())).toBe(true);
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      ambientOcclusion: false,
    });
    expect(selectAmbientOcclusion(linked.store.getState())).toBe(false);
    plain.store.dispatch({ type: "ambientOcclusion/changed", payload: "off" });
    expect(selectAmbientOcclusion(plain.store.getState())).toBe(true);
    plain.store.dispatch(ambientOcclusionChanged(false));
    expect(selectAmbientOcclusion(plain.store.getState())).toBe(false);
    expect(selectInventedRoofs(plain.store.getState())).toBe(true);
  });
});

describe("the noon look switch", () => {
  it("starts on, or bright from the link, and takes only booleans", () => {
    // Why this test matters: the dialog's box and the link are the two ways to
    // the bright noon, and the view follows this field alone. It is a field of
    // its own: switching it must not switch the AO.
    const start = { lat: 50, lng: 7 };
    const linked = createDemoStore({ start, category: "x", noonLook: false });
    expect(selectNoonLook(linked.store.getState())).toBe(false);
    const { store } = createDemoStore({ start, category: "x" });
    expect(selectNoonLook(store.getState())).toBe(true);
    store.dispatch({ type: "noonLook/changed", payload: "bright" });
    expect(selectNoonLook(store.getState())).toBe(true);
    store.dispatch(noonLookChanged(false));
    expect(selectNoonLook(store.getState())).toBe(false);
    expect(selectAmbientOcclusion(store.getState())).toBe(true);
  });
});

describe("the building shadows choice", () => {
  // The store holds the CHOICE; the tier in effect is derived per device
  // class, so `auto` on a device whose tier is off never turns shadows on.
  it("starts off, or from the link, takes only choices and derives the tier", () => {
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectCityShadows(plain.store.getState())).toBe("off");
    expect(selectEffectiveShadowTier(plain.store.getState(), "desktop")).toBe(
      "off",
    );
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      cityShadows: "auto",
    });
    expect(selectEffectiveShadowTier(linked.store.getState(), "desktop")).toBe(
      "high",
    );
    expect(selectEffectiveShadowTier(linked.store.getState(), "phone")).toBe(
      "phone",
    );
    linked.store.dispatch({ type: "cityShadows/changed", payload: "ultra" });
    expect(selectCityShadows(linked.store.getState())).toBe("auto");
    linked.store.dispatch(cityShadowsChanged("low"));
    expect(selectEffectiveShadowTier(linked.store.getState(), "phone")).toBe(
      "low",
    );
  });
});

describe("the invented roofs switch", () => {
  it("starts on, or off from the link, and takes only booleans", () => {
    // Why this test matters: the flag is part of the worker's build key, so
    // a non-boolean must never reach it, and the link's choice must be the
    // boot state rather than a change after boot (which would build twice).
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectInventedRoofs(plain.store.getState())).toBe(true);
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      inventedRoofs: false,
    });
    expect(selectInventedRoofs(linked.store.getState())).toBe(false);
    plain.store.dispatch({ type: "inventedRoofs/changed", payload: "off" });
    expect(selectInventedRoofs(plain.store.getState())).toBe(true);
    plain.store.dispatch(inventedRoofsChanged(false));
    expect(selectInventedRoofs(plain.store.getState())).toBe(false);
    expect(selectColourScheme(plain.store.getState())).toBe("painted");
  });
});

describe("the zebras and pedestrian areas switch", () => {
  it("starts on, or off from the link, and takes only booleans", () => {
    // Why this test matters: like the roofs, the flag is part of the
    // worker's build key, and the link's choice is the boot state.
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectMarkings(plain.store.getState())).toBe(true);
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      markings: false,
    });
    expect(selectMarkings(linked.store.getState())).toBe(false);
    plain.store.dispatch({ type: "markings/changed", payload: "off" });
    expect(selectMarkings(plain.store.getState())).toBe(true);
    plain.store.dispatch(markingsChanged(false));
    expect(selectMarkings(plain.store.getState())).toBe(false);
    expect(selectInventedRoofs(plain.store.getState())).toBe(true);
  });
});

describe("the forests switch", () => {
  it("starts on, or off from the link, and takes only booleans", () => {
    // Why this test matters: the forests are on by default and a link can
    // boot them off (?forests=off) for a comparison; a non-boolean payload
    // must not flip the switch, and the switch is its own field, so
    // toggling it leaves the build choices alone (no city rebuild).
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectForests(plain.store.getState())).toBe(true);
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      forests: false,
    });
    expect(selectForests(linked.store.getState())).toBe(false);
    plain.store.dispatch({ type: "forests/changed", payload: "off" });
    expect(selectForests(plain.store.getState())).toBe(true);
    plain.store.dispatch(forestsChanged(false));
    expect(selectForests(plain.store.getState())).toBe(false);
    expect(selectInventedRoofs(plain.store.getState())).toBe(true);
    expect(selectMarkings(plain.store.getState())).toBe(true);
  });
});

describe("whether the houses are due", () => {
  // WHY: the status line says "building the houses" from this. Left standing
  // after a failure or a jump to another place, it promises houses that nobody
  // builds, over a map that is empty.
  it("holds from the areas until the houses, a data failure or another place", () => {
    const { store, actions } = createDemoStore({
      start: { lat: 0, lng: 0 },
      category: "walkable",
    });
    const due = () => selectHousesDue(store.getState());
    expect(due()).toBe(false);
    store.dispatch(housesDueChanged(true));
    // A step on the map and a notice take nothing drawn away.
    store.dispatch(actions.positionChanged({ lat: 0, lng: 0.001 }));
    store.dispatch(actions.nonFatalError("no location"));
    expect(due()).toBe(true);
    store.dispatch(housesDueChanged(false));
    expect(due()).toBe(false);
    for (const ends of [
      actions.fetchFailed("the worker died"),
      actions.placeChanged({ lat: 1, lng: 1 }),
    ]) {
      store.dispatch(housesDueChanged(true));
      store.dispatch(ends);
      expect(due(), ends.type).toBe(false);
    }
  });
});

describe("the ground mode at boot", () => {
  it("is the default, or the link's mode when one is given", () => {
    // Why this test matters: `?ground=` must be the BOOT state of the
    // picker, not a change dispatched after boot (which would build the
    // default ground once and then switch), and without it the default holds.
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectOsmView(plain.store.getState()).groundMode).toBe(
      DEFAULT_GROUND_MODE,
    );
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      initialGroundMode: "cpu-painted",
    });
    expect(selectOsmView(linked.store.getState()).groundMode).toBe(
      "cpu-painted",
    );
  });
});

describe("the layers at boot", () => {
  it("are the defaults, or the link's set when one is given", () => {
    // Why this test matters: `?furniture=off` must be the BOOT state of the
    // layer switch, not a toggle dispatched after boot (which would draw the
    // lamps once and then remove them), and without it the defaults hold.
    const plain = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
    });
    expect(selectOsmView(plain.store.getState()).layers).toEqual(
      DEFAULT_LAYERS,
    );
    const linked = createDemoStore({
      start: { lat: 50, lng: 7 },
      category: "x",
      initialLayers: toggleLayer(DEFAULT_LAYERS, "furniture", false),
    });
    const layers = selectOsmView(linked.store.getState()).layers;
    expect(layers.furniture).toBe(false);
    expect(layers.buildings).toBe(true);
  });
});

describe("the sun and the look weights it derives", () => {
  const COLOGNE_SUN = { lat: 50.94, lng: 6.96 };
  const DATE = { year: 2026, month: 9, day: 23 };
  /** The instant the sun is at `deg` on the evening or morning limb in Cologne. */
  const at = (deg: number, limb: "setting" | "rising") =>
    timeAtElevation(DATE, COLOGNE_SUN.lat, COLOGNE_SUN.lng, deg, limb)!;
  const store = (instantMs: number, override?: readonly number[]) =>
    createDemoStore({
      start: COLOGNE_SUN,
      category: "x",
      sun: { instantMs, place: COLOGNE_SUN },
      lookWeightsOverride: override ?? null,
    }).store;

  // WHY: which driver moves the sun is workflow state: the sun step
  // reads the driver (a timelapse samples the costly step), so does a
  // re-anchor (the clock goes straight to the clock's instant there), and a
  // hand ends the driver. An
  // unknown kind must not end a running driver by accident.
  it("holds which driver moves the sun, none by default", () => {
    const s = store(at(20, "setting"));
    expect(selectSunDriver(s.getState())).toBe("none");
    s.dispatch(sunDriverChanged("timelapse"));
    expect(selectSunDriver(s.getState())).toBe("timelapse");
    s.dispatch({ type: "sunDriver/changed", payload: "sundial" });
    expect(selectSunDriver(s.getState())).toBe("timelapse");
    s.dispatch(sunDriverChanged("clock"));
    expect(selectSunDriver(s.getState())).toBe("clock");
    s.dispatch(sunDriverChanged("none"));
    expect(selectSunDriver(s.getState())).toBe("none");
  });

  // WHY: the sun is the state the view, the controls and the look weights
  // all read; a NaN instant or an impossible place would reach the sky
  // shader and every selector, so the reducer keeps the last good sun.
  it("moves in time and place, and ignores a sun it cannot show", () => {
    const s = store(at(20, "setting"));
    const later = at(1, "setting");
    s.dispatch(sunMoved(later));
    expect(selectSun(s.getState()).instantMs).toBe(later);
    s.dispatch(sunMoved(Number.NaN));
    s.dispatch({ type: "sun/moved", payload: "noon" });
    expect(selectSun(s.getState()).instantMs).toBe(later);
    const tokyo = { lat: 35.68, lng: 139.69 };
    s.dispatch(sunPlaceMoved(tokyo, 123));
    expect(selectSun(s.getState())).toEqual({ instantMs: 123, place: tokyo });
    s.dispatch(sunPlaceMoved({ lat: 91, lng: 0 }, 5));
    s.dispatch(sunPlaceMoved({ lat: 0, lng: Number.NaN }, 5));
    expect(selectSun(s.getState())).toEqual({ instantMs: 123, place: tokyo });
    expect(() =>
      createDemoStore({
        start: COLOGNE_SUN,
        category: "x",
        sun: { instantMs: Number.NaN, place: COLOGNE_SUN },
      }),
    ).toThrow(RangeError);
  });

  // WHY: the weights are the sun's, through the one rule, on the limb of
  // the day: the same elevation is dusk in the evening and a blue-to-golden
  // blend in the morning.
  it("derives the weights from the sun on its limb", () => {
    const evening = store(at(0, "setting"));
    selectLookWeights(evening.getState()).forEach((w, k) =>
      expect(w).toBeCloseTo(lookWeightsAt(0, false)[k]!, 4),
    );
    expect(selectLookWeights(evening.getState())[2]).toBeCloseTo(1, 3);
    const morning = store(at(0, "rising"));
    selectLookWeights(morning.getState()).forEach((w, k) =>
      expect(w).toBeCloseTo(lookWeightsAt(0, true)[k]!, 4),
    );
    expect(selectLookWeights(morning.getState())[2]).toBe(0);
  });

  // WHY: the painted light leaves over its own range of sun heights, not
  // over the day look's. A pinned look weight still decides both, or a
  // pinned link's picture would change with the time it is opened.
  it("derives the painted light's weight from the sun over its own range", () => {
    const painted = (
      deg: number,
      extra: Partial<Parameters<typeof createDemoStore>[0]> = {},
    ) =>
      selectPaintedWeight(
        createDemoStore({
          start: COLOGNE_SUN,
          category: "x",
          sun: { instantMs: at(deg, "setting"), place: COLOGNE_SUN },
          ...extra,
        }).store.getState(),
      );
    for (const deg of [20, 9, 7.5, 5, -3]) {
      expect(painted(deg)).toBeCloseTo(paintedWeightAt(deg), 2);
    }
    const paintedEvening = { highDeg: 16, lowDeg: 0 };
    expect(painted(8, { paintedEvening })).toBeCloseTo(0.5, 2);
    expect(
      painted(20, { paintedEvening, lookWeightsOverride: [0.25, 0.75, 0, 0] }),
    ).toBe(0.25);
    expect(() =>
      painted(20, { paintedEvening: { highDeg: 3, lowDeg: 12 } }),
    ).toThrow(RangeError);
  });

  // WHY: the link's pin is a test and review hook; it must win over the
  // sun, or a pinned screenshot changes with the time it is taken.
  it("lets the link's pinned weights win over the sun", () => {
    const pinned = [0, 0, 0.25, 0.75];
    const s = store(at(30, "setting"), pinned);
    expect(selectLookWeights(s.getState())).toBe(pinned);
    s.dispatch(sunMoved(at(5, "setting")));
    expect(selectLookWeights(s.getState())).toBe(pinned);
    expect(() =>
      createDemoStore({
        start: COLOGNE_SUN,
        category: "x",
        lookWeightsOverride: [1, 0],
      }),
    ).toThrow(RangeError);
  });

  // WHY: the view and the plates compare the weights by reference to skip
  // a recolour; a fresh list per read, or per step inside a plateau, would
  // recolour the city on every sun step for nothing.
  it("keeps the same list while the sun stays and inside a plateau", () => {
    const s = store(at(5, "setting"));
    const first = selectLookWeights(s.getState());
    expect(selectLookWeights(s.getState())).toBe(first);
    s.dispatch(sunMoved(at(3, "setting")));
    expect(selectLookWeights(s.getState())).toBe(first);
    s.dispatch(sunMoved(at(1, "setting")));
    expect(selectLookWeights(s.getState())).not.toBe(first);
  });
});
