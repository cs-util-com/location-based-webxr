/**
 * `boot-orbit.ts`: when the link's hands-off orbit (`orbit=<seconds>`)
 * starts.
 *
 * Why these tests matter: the orbit's frames are a phone measurement of
 * drawing. Started before the first city build has landed (with the
 * forests off nothing else holds it), they time the boot's load instead;
 * started before forest tiles are drawn, they time the tiles arriving. And
 * an orbit that waits must say so (`data-orbit="waiting"`), so a probe or
 * a phone user can tell a wait from a link that asked for none.
 *
 * @see boot-orbit.ts.md
 */

import { describe, expect, it, vi } from "vitest";

import { startOrbitAfterBoot } from "./boot-orbit.js";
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

function setup(progress: ForestProgress) {
  const boot = deferred();
  const forests = createForestSettledQueue();
  const view = { markOrbitWaiting: vi.fn(), startOrbit: vi.fn() };
  let now = progress;
  startOrbitAfterBoot({
    boot: boot.promise,
    forests,
    progress: () => now,
    view,
    seconds: 60,
  });
  return {
    boot,
    forests,
    view,
    setProgress: (next: ForestProgress) => (now = next),
  };
}

const OFF: ForestProgress = { state: "off", tiles: 0, pending: 0 };
const LOADING: ForestProgress = { state: "loading", tiles: 0, pending: 0 };
const DRAWN: ForestProgress = { state: "ready", tiles: 16, pending: 9 };

/** Lets the boot promise's reactions run. */
const flush = () => new Promise((done) => setTimeout(done, 0));

describe("startOrbitAfterBoot", () => {
  it("shows the orbit waiting at once and starts nothing before the boot lands, even with the forests off", async () => {
    const t = setup(OFF);
    expect(t.view.markOrbitWaiting).toHaveBeenCalledTimes(1);
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).toHaveBeenCalledExactlyOnceWith(60);
  });

  it("after the boot, waits for the forests to be drawn", async () => {
    const t = setup(LOADING);
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
    t.setProgress(DRAWN);
    t.forests.notify(DRAWN);
    expect(t.view.startOrbit).toHaveBeenCalledExactlyOnceWith(60);
  });

  it("reads the forests when the boot lands, not when it was asked", async () => {
    const t = setup(LOADING);
    t.setProgress(DRAWN);
    t.boot.resolve();
    await flush();
    expect(t.view.startOrbit).toHaveBeenCalledTimes(1);
  });

  it("never starts after a failed boot, and leaves the failure to the boot's own handler", async () => {
    const t = setup(OFF);
    t.boot.reject(new Error("no data"));
    await flush();
    expect(t.view.startOrbit).not.toHaveBeenCalled();
  });
});
