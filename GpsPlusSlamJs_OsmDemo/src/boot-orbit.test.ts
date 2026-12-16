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

import { describe, expect, it, vi } from "vitest";

import { afterFirstLoad, startOrbitAfterBoot } from "./boot-orbit.js";
import type { OrbitCue } from "./building-view.js";
import {
  createForestSettledQueue,
  type ForestProgress,
} from "./forest-settled.js";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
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
describe("afterFirstLoad", () => {
  it("runs once, after the boot, the city and the forests", async () => {
    const boot = deferred();
    const forests = createForestSettledQueue();
    const run = vi.fn();
    const load = afterFirstLoad(
      { boot: boot.promise, forests, progress: () => LOADING },
      run,
    );
    load.cityDrawn();
    boot.resolve();
    await flush();
    expect(run).not.toHaveBeenCalled();
    forests.notify(DRAWN);
    expect(run).toHaveBeenCalledTimes(1);
    load.cityDrawn();
    forests.notify(DRAWN);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
