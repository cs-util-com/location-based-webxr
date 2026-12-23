/**
 * Tests for the start order of a desktop replay.
 *
 * Why this test matters:
 * The replay store keeps only its newest depth sample. A sample replayed
 * before the occupancy view listens is gone, and the room has a hole there
 * until the walk passes again. The order is tested with the real replay
 * engine, store and occupancy view, and a physics engine promise the test
 * settles by hand, because the loss exists only in how they are combined.
 */

import { describe, it, expect, vi } from "vitest";
import * as THREE from "three";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state/create-slam-app-store";
import { recordDepthSample } from "gps-plus-slam-app-framework/state/recording-slice";
import { ReplayEngine } from "gps-plus-slam-app-framework/state/replay-engine";
import type { ReplaySessionController } from "gps-plus-slam-app-framework/state/replay-session";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage/null-storage-backend";
import type { DepthSample } from "gps-plus-slam-app-framework/types/ar-types";
import { createOccupancyView, type OccupancyView } from "./occupancy-view";
import {
  createReplayPlayback,
  type ReplayPlaybackPhase,
} from "./replay-playback";

const SAMPLE_COUNT = 5;

/**
 * The engine reads no timestamp from a depth sample, so nothing paces these:
 * `play()` dispatches all of them synchronously.
 */
const samples: DepthSample[] = Array.from({ length: SAMPLE_COUNT }, (_, i) => ({
  timestamp: 1_000 + i,
  cameraPos: [i, 1.5, 0],
  cameraRot: [0, 0, 0, 1],
  points: [],
}));

/** A replay session without its WebGL scene: the real engine and store. */
function replaySession() {
  const store = createSlamAppStore({
    storageBackend: new NullStorageBackend(),
    enableDevChecks: false,
  });
  const engine = new ReplayEngine();
  const actions = samples.map((sample) => recordDepthSample(sample));
  const controller = {
    play: vi.fn((speed?: number) => engine.play(actions, store, speed ?? 1)),
    pause: vi.fn(() => engine.pause()),
    resume: vi.fn(() => engine.resume()),
    setSpeed: vi.fn((factor: number) => engine.setSpeed(factor)),
    getState: () => engine.getState(),
    getStore: () => store,
    dispose: vi.fn(() => engine.dispose()),
  };
  return controller as typeof controller & ReplaySessionController;
}

interface Load {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: (err: Error) => void;
}

/** A promise the test settles by hand. */
function pendingLoad(): Load {
  let resolve!: () => void;
  let reject!: (err: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A playback whose physics engine loads settle when the test says so. */
function harness() {
  const loads: Load[] = [];
  const phases: ReplayPlaybackPhase[] = [];
  const views: OccupancyView[] = [];
  const disposePhysics = vi.fn();
  const wirePhysics = vi.fn((controller: ReplaySessionController) => {
    views.push(createOccupancyView(new THREE.Group(), controller.getStore()));
    return disposePhysics;
  });
  const onStartFailed = vi.fn<(message: string) => void>();
  const speed = vi.fn(() => 2);
  const playback = createReplayPlayback({
    loadEngine: () => {
      const load = pendingLoad();
      loads.push(load);
      return load.promise;
    },
    wirePhysics,
    speed,
    onPhase: (phase) => phases.push(phase),
    onStartFailed,
  });
  return {
    playback,
    loads,
    phases,
    views,
    wirePhysics,
    disposePhysics,
    onStartFailed,
    speed,
  };
}

/** Long enough for a replay that wrongly started to dispatch every sample. */
const replayWouldBeOver = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 50));

describe("createReplayPlayback", () => {
  // Why: the bug itself. However long the engine takes, the mesh is built
  // from every depth sample of the recording, not from the newest one on.
  it.each([
    ["at once", () => Promise.resolve()],
    ["after the walk would have been over", replayWouldBeOver],
  ])(
    "feeds every depth sample to the grid when the engine loads %s",
    async (_name, wait) => {
      const h = harness();
      const session = replaySession();

      const started = h.playback.start(session);
      await wait();
      h.loads[0]!.resolve();
      await started;
      await vi.waitFor(() => expect(session.getState()).toBe("completed"));

      expect(h.views[0]!.depthStats().samples).toBe(SAMPLE_COUNT);
    },
  );

  // Why: the button must say what happens. "Playing" while nothing moves is
  // a lie, and a press that starts playback early loses samples again.
  it("stays in loading, and ignores the button, until the physics is wired", async () => {
    const h = harness();
    const session = replaySession();

    const started = h.playback.start(session);
    h.playback.toggle();
    h.playback.toggle();
    expect(h.phases).toEqual(["loading"]);
    expect(session.play).not.toHaveBeenCalled();
    expect(session.resume).not.toHaveBeenCalled();

    h.loads[0]!.resolve();
    await started;
    expect(h.phases).toEqual(["loading", "playing"]);
    expect(session.play).toHaveBeenCalledExactlyOnceWith(2);

    h.playback.toggle();
    h.playback.toggle();
    expect(h.phases).toEqual(["loading", "playing", "paused", "playing"]);
    expect(session.pause).toHaveBeenCalledTimes(1);
    expect(session.resume).toHaveBeenCalledTimes(1);
  });

  // Why: the slider works while the engine loads. A speed read at the start
  // of the load would play the walk at the old speed under a new readout.
  it("plays at the speed that is set when the engine is ready", async () => {
    const h = harness();
    const session = replaySession();

    const started = h.playback.start(session);
    h.speed.mockReturnValue(4);
    h.loads[0]!.resolve();
    await started;
    expect(session.play).toHaveBeenCalledExactlyOnceWith(4);
  });

  // Why: wiring a disposed session would leak a physics world and a frame
  // loop, and playing it would dispatch into a scene that is gone.
  it("wires and plays nothing on a replay that was replaced while loading", async () => {
    const h = harness();
    const old = replaySession();
    const current = replaySession();

    const oldStarted = h.playback.start(old);
    const currentStarted = h.playback.start(current);
    expect(old.dispose).toHaveBeenCalledTimes(1);
    h.loads[0]!.resolve();
    await oldStarted;
    expect(h.wirePhysics).not.toHaveBeenCalled();

    h.loads[1]!.resolve();
    await currentStarted;
    expect(h.wirePhysics).toHaveBeenCalledExactlyOnceWith(current);
    expect(old.play).not.toHaveBeenCalled();
    expect(current.play).toHaveBeenCalledTimes(1);
  });

  // Why: the late failure of a replaced replay must not tear down, or put an
  // error message over, the replay the visitor is watching.
  it("ignores the engine failure of a replay that was replaced", async () => {
    const h = harness();
    const current = replaySession();
    const oldStarted = h.playback.start(replaySession());
    const currentStarted = h.playback.start(current);
    h.loads[1]!.resolve();
    await currentStarted;

    h.loads[0]!.reject(new Error("offline"));
    await oldStarted;
    expect(h.onStartFailed).not.toHaveBeenCalled();
    expect(current.dispose).not.toHaveBeenCalled();
  });

  // Why: without an error path the page waits forever. The failed session is
  // released so that the next recording starts on a clean page.
  it("reports an engine that fails to load, and starts the next recording", async () => {
    const h = harness();
    const failed = replaySession();

    const started = h.playback.start(failed);
    h.loads[0]!.reject(new Error("offline"));
    await started;
    expect(h.onStartFailed).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("offline"),
    );
    expect(failed.dispose).toHaveBeenCalledTimes(1);
    expect(failed.play).not.toHaveBeenCalled();
    h.playback.toggle();
    expect(failed.resume).not.toHaveBeenCalled();

    const next = replaySession();
    const nextStarted = h.playback.start(next);
    h.loads[1]!.resolve();
    await nextStarted;
    expect(next.play).toHaveBeenCalledTimes(1);
  });

  // Why: a throw while the physics is wired (no WebGL resources left, say)
  // is the same dead page for the visitor as an engine that did not load.
  it("reports a failure to wire the physics", async () => {
    const h = harness();
    const session = replaySession();
    h.wirePhysics.mockImplementationOnce(() => {
      throw new Error("no context");
    });

    const started = h.playback.start(session);
    h.loads[0]!.resolve();
    await started;
    expect(h.onStartFailed).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("no context"),
    );
    expect(session.dispose).toHaveBeenCalledTimes(1);
    expect(session.play).not.toHaveBeenCalled();
  });

  // Why: a second recording must stop the first one's frame loop and free
  // its physics world, or they stack up.
  it("releases the previous replay's physics and session on the next start", async () => {
    const h = harness();
    const first = replaySession();
    const started = h.playback.start(first);
    h.loads[0]!.resolve();
    await started;

    void h.playback.start(replaySession());
    expect(h.disposePhysics).toHaveBeenCalledTimes(1);
    expect(first.dispose).toHaveBeenCalledTimes(1);
  });
});
