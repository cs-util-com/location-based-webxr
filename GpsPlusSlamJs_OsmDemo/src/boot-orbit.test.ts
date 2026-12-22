/**
 * `boot-orbit.ts`: when the link's hands-off orbit (`orbit=<seconds>`)
 * starts.
 *
 * Why these tests matter: the orbit's frames are a phone measurement of
 * drawing. Started before the boot has landed (with the forests off nothing
 * else holds it), they time the boot's load instead; started with no city
 * drawn, they time an empty scene, and the boot resolves without a city
 * whenever its build failed, its fetch failed or its run was superseded;
 * started before forest tiles are drawn, they time the tiles arriving. And
 * an orbit that waits must say so (`data-orbit="waiting"`), so a probe or a
 * phone user can tell a wait from a link that asked for none.
 *
 * @see boot-orbit.ts.md
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import {
  orbitBesideGlobe,
  startOrbitAfterBoot,
  startWoodsOverAfterLoad,
  startWorldAfterLoad,
} from "./boot-orbit.js";
import type { OrbitCue } from "./building-view.js";
import {
  createForestSettledQueue,
  type ForestProgress,
} from "./forest-settled.js";

function deferred() {
  let resolve!: (value?: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(progress: ForestProgress, cue?: OrbitCue) {
  const boot = deferred();
  const forests = createForestSettledQueue();
  const view = { markOrbitWaiting: vi.fn(), startOrbit: vi.fn() };
  let now = progress;
  const orbit = startOrbitAfterBoot({
    boot: boot.promise,
    forests,
    progress: () => now,
    view,
    seconds: 60,
    ...(cue === undefined ? {} : { cue }),
  });
  return {
    boot,
    forests,
    view,
    orbit,
    setProgress: (next: ForestProgress) => (now = next),
  };
}

const OFF: ForestProgress = { state: "off", tiles: 0, pending: 0 };
const LOADING: ForestProgress = { state: "loading", tiles: 0, pending: 0 };
const DRAWN: ForestProgress = { state: "ready", tiles: 16, pending: 9 };

/** Lets the boot promise's reactions run. */
const flush = () => new Promise((done) => setTimeout(done, 0));

describe("startWorldAfterLoad", () => {
  // WHY: the globe's tiles would take the network from the city's own data.
  it("starts the world once, after the boot, the city and the forests", async () => {
    const boot = deferred();
    const forests = createForestSettledQueue();
    const world = { start: vi.fn(), bootEnded: vi.fn() };
    const waiting = startWorldAfterLoad({
      boot: boot.promise,
      forests,
      progress: () => LOADING,
      world,
    });
    boot.resolve();
    waiting.cityDrawn();
    await flush();
    expect(world.start).not.toHaveBeenCalled();
    forests.notify(DRAWN);
    waiting.cityDrawn();
    expect(world.start).toHaveBeenCalledTimes(1);
  });

  // WHY: the boot resolves after a failed fetch too, and no city follows it.
  // The world's own wait for the first load would then never end.
  it.each(["resolve", "reject"] as const)(
    "tells the world of the boot's end without a city (%s), and starts nothing",
    async (how) => {
      const boot = deferred();
      const world = { start: vi.fn(), bootEnded: vi.fn() };
      startWorldAfterLoad({
        boot: boot.promise,
        forests: createForestSettledQueue(),
        progress: () => OFF,
        world,
      });
      await flush();
      expect(world.bootEnded).not.toHaveBeenCalled();
      boot[how](new Error("offline"));
      await flush();
      expect(world.bootEnded).toHaveBeenCalledTimes(1);
      expect(world.start).not.toHaveBeenCalled();
    },
  );
});

describe("startOrbitAfterBoot", () => {
  // The boot's refresh returns normally after a failed city build, a caught
  // fetch error and a superseded run, so a resolved boot says nothing about
  // a city on screen: the orbit waits for a drawn one, however late.
  it("stays waiting after a boot that resolves without a city, and starts once one is drawn", async () => {
    const t = setup(OFF);
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
    t.orbit.cityDrawn();
    expect(t.view.startOrbit).toHaveBeenCalledExactlyOnceWith(60);
    // A later city (a click, a scheme switch) starts nothing more.
    t.orbit.cityDrawn();
    expect(t.view.startOrbit).toHaveBeenCalledTimes(1);
  });

  it("shows the orbit waiting at once and starts nothing before the boot lands, even with a city drawn and the forests off", async () => {
    const t = setup(OFF);
    expect(t.view.markOrbitWaiting).toHaveBeenCalledTimes(1);
    t.orbit.cityDrawn();
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).toHaveBeenCalledExactlyOnceWith(60);
  });

  it("after the boot and the city, waits for the forests to be drawn", async () => {
    const t = setup(LOADING);
    t.orbit.cityDrawn();
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
    t.setProgress(DRAWN);
    t.forests.notify(DRAWN);
    expect(t.view.startOrbit).toHaveBeenCalledExactlyOnceWith(60);
  });

  it("reads the forests when the boot lands, not when it was asked", async () => {
    const t = setup(LOADING);
    t.orbit.cityDrawn();
    t.setProgress(DRAWN);
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).toHaveBeenCalledTimes(1);
  });

  // WHY: when the boot lands before the city is drawn, the start moves to
  // the city's arrival; the forests must be read at that moment, not when
  // the boot landed, or a stale "still loading" would hold the orbit back.
  it("reads the forests when a late city lands, after the boot", async () => {
    const t = setup(LOADING);
    t.boot.resolve();
    await flush();
    t.setProgress(DRAWN);
    t.orbit.cityDrawn();
    expect(t.view.startOrbit).toHaveBeenCalledTimes(1);
  });

  it("never starts after a rejected boot, and leaves the failure to the boot's own handler", async () => {
    const t = setup(OFF);
    t.orbit.cityDrawn();
    t.boot.reject(new Error("no terrain"));
    await flush();
    t.orbit.cityDrawn();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
  });
  // WHY: `groundswitch` reaches the view only through the orbit's start, so
  // the switch is timed by the turn's own clock; a cue dropped here would
  // leave a phone check with no switch frame to read.
  it("hands the link's cue to the orbit's start", async () => {
    const cue: OrbitCue = { atS: 20, run: () => undefined };
    const t = setup(OFF, cue);
    t.orbit.cityDrawn();
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).toHaveBeenCalledWith(60, cue);
  });
});

/**
 * Why this test matters: on a phone the page thins the forests while it
 * loads and takes it back once, when the load is over. Run too early, the
 * rest of the load thins them again and that verdict stays for minutes; run
 * again at every later city, a slow phone would show the full forests, and
 * draw them slowly, after every click.
 */
describe("startWoodsOverAfterLoad", () => {
  // The fresh start takes effect at the next frame and the page may be at
  // rest, so thinned forests need a frame asked for, after the start.
  it("starts the governor over and asks thinned forests for a frame, once, after the boot, the city and the forests", async () => {
    const boot = deferred();
    const forests = createForestSettledQueue();
    const calls: string[] = [];
    const load = startWoodsOverAfterLoad({
      boot: boot.promise,
      forests,
      progress: () => LOADING,
      view: {
        startWoodsOver: () => {
          calls.push("start over");
          return true;
        },
        repaint: () => calls.push("frame"),
      },
    });
    load.cityDrawn();
    boot.resolve();
    await flush();
    expect(calls).toEqual([]);
    forests.notify(DRAWN);
    expect(calls).toEqual(["start over", "frame"]);
    load.cityDrawn();
    forests.notify(DRAWN);
    expect(calls).toHaveLength(2);
  });

  // WHY: with the full forests on screen the frame would show nothing new.
  // It costs a slow renderer over a second, just when the page has loaded.
  it("asks for no frame when the forests are not thinned", async () => {
    const boot = deferred();
    const view = { startWoodsOver: vi.fn(() => false), repaint: vi.fn() };
    const load = startWoodsOverAfterLoad({
      boot: boot.promise,
      forests: createForestSettledQueue(),
      progress: () => DRAWN,
      view,
    });
    load.cityDrawn();
    boot.resolve();
    await flush();
    expect(view.startWoodsOver).toHaveBeenCalledTimes(1);
    expect(view.repaint).not.toHaveBeenCalled();
  });

  // A boot that failed shows no whole city, so there is no moment after
  // which the frames are the phone's own.
  it("never starts it over after a rejected boot", async () => {
    const boot = deferred();
    const view = { startWoodsOver: vi.fn(() => true), repaint: vi.fn() };
    const load = startWoodsOverAfterLoad({
      boot: boot.promise,
      forests: createForestSettledQueue(),
      progress: () => DRAWN,
      view,
    });
    load.cityDrawn();
    boot.reject(new Error("no terrain"));
    await flush();
    expect(view.startWoodsOver).not.toHaveBeenCalled();
    expect(view.repaint).not.toHaveBeenCalled();
  });

  // `main.ts` cannot be loaded in a unit test, and without this line there
  // the page works as before but for a fast phone's thinned forests.
  it("is connected in main.ts, among the waits told of the drawn city", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const code = readFileSync(path.join(here, "main.ts"), "utf-8").replace(
      /\/\/[^\n]*/g,
      "",
    );
    expect(code).toMatch(
      /afterLoad\.push\(\s*startWoodsOverAfterLoad\(\{\s*\.\.\.firstLoad,\s*view: buildingView,?\s*\}\),?\s*\);/,
    );
    expect(code).toMatch(
      /for \(const waiting of afterLoad\) waiting\.cityDrawn\(\);/,
    );
  });
});

describe("orbitBesideGlobe", () => {
  // Why this matters: the turn keeps the distance it starts with. Started
  // while a far link's camera still waits over the city, it would pull the
  // camera back from where the globe's first frame puts it.
  it("starts the turn with the globe while a distance waits for it, else at once", () => {
    const view = { markOrbitWaiting: vi.fn(), startOrbit: vi.fn() };
    const told: (() => void)[] = [];
    const world = { whenDrawn: (run: () => void) => void told.push(run) };
    let waits = false;
    const orbit = orbitBesideGlobe(view, world, () => waits);
    orbit.markOrbitWaiting();
    expect(view.markOrbitWaiting).toHaveBeenCalledOnce();
    orbit.startOrbit(20);
    expect(view.startOrbit).toHaveBeenCalledExactlyOnceWith(20, undefined);
    waits = true;
    orbit.startOrbit(30);
    expect(view.startOrbit).toHaveBeenCalledOnce();
    for (const run of told) run();
    expect(view.startOrbit).toHaveBeenLastCalledWith(30, undefined);
  });
});
