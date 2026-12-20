import { describe, expect, it, vi } from "vitest";
import type { Segment } from "./ar-script";
import {
  runArScript,
  type ArRunDeps,
  type ArScene,
  type XrFrameLike,
} from "./ar-session";

const segment = (id: string, characters: number): Segment => ({
  id,
  kind: "still",
  seconds: 1,
  characters,
  title: id,
});
const SCRIPT = [segment("a", 0), segment("b", 3)];

const tracked = (x: number, emulatedPosition = false): XrFrameLike => ({
  getViewerPose: () => ({
    emulatedPosition,
    transform: {
      position: { x: x / 10, y: 1.5, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  }),
});
const LOST: XrFrameLike = { getViewerPose: () => null };

/** A session and a scene that a test drives frame by frame. */
function setUp(overrides: { end?: () => Promise<void> } = {}) {
  let onEnd = (): void => {};
  const session = {
    addEventListener: (_type: "end", listener: () => void) => {
      onEnd = listener;
    },
    end:
      overrides.end ??
      vi.fn(() => {
        onEnd();
        return Promise.resolve();
      }),
  };
  let frame = (_t: number, _frame: XrFrameLike): void => {};
  const scene = {
    start: vi.fn<ArScene["start"]>((_session, onFrame) => {
      frame = (t, f) => onFrame(t, f, "space");
      return Promise.resolve();
    }),
    place: vi.fn(),
    showCharacters: vi.fn(),
    moveListener: vi.fn(),
    stop: vi.fn(),
  };
  const abort = new AbortController();
  const requestSession = vi.fn(() => Promise.resolve(session));
  const deps = {
    xr: { isSessionSupported: () => Promise.resolve(true), requestSession },
    overlayRoot: "root",
    scene,
    script: SCRIPT,
    signal: abort.signal,
    onSegment: vi.fn<ArRunDeps["onSegment"]>(),
    onTick: vi.fn<ArRunDeps["onTick"]>(),
  };
  return {
    deps,
    scene,
    session,
    abort,
    endByPhone: () => onEnd(),
    async start() {
      const run = runArScript(deps);
      await vi.waitFor(() => expect(scene.start).toHaveBeenCalled());
      return { run, frame: (t: number, f: XrFrameLike) => frame(t, f) };
    },
  };
}

describe("runArScript", () => {
  // Why this test matters: finding the floor takes a different time on every
  // start. A script that ran from the first frame would spend its first
  // segment on it and measure nothing there.
  it("starts the script at the first tracked pose and ends by itself", async () => {
    const { deps, scene, session, start } = setUp();
    const { run, frame } = await start();
    frame(0, LOST);
    expect(deps.onTick).toHaveBeenLastCalledWith(null);
    frame(5000, tracked(1));
    frame(5500, LOST);
    frame(6000, tracked(2));
    frame(6900, tracked(3));
    frame(7000, tracked(4));
    const result = await run;
    expect(result.complete).toBe(true);
    expect(result.samples.map((s) => s.t)).toEqual([5000, 5500, 6000, 6900]);
    expect(result.samples[1]!.pose).toBeNull();
    expect(
      result.segments.map((s) => [s.segment.id, s.fromMs, s.toMs]),
    ).toEqual([
      ["a", 5000, 5500],
      ["b", 6000, 6900],
    ]);
    expect(scene.place).toHaveBeenCalledOnce();
    expect(scene.showCharacters.mock.calls).toEqual([[0], [3]]);
    expect(deps.onSegment.mock.calls.map(([s]) => s?.id ?? null)).toEqual([
      "a",
      "b",
      null,
    ]);
    expect(session.end).toHaveBeenCalledOnce();
    expect(scene.stop).toHaveBeenCalledOnce();
  });

  // Why this test matters: a call or a locked screen stops the frames while
  // the clock runs on. The script then jumps ahead, and a run with a hole in
  // it would count as a whole one.
  it.each([
    ["a pause over the end", [0, 500, 9000]],
    ["a pause with every segment entered", [0, 100, 1200, 2000]],
  ])("does not call a run complete after %s", async (_name, times) => {
    const { start } = setUp();
    const { run, frame } = await start();
    for (const t of times) frame(t, tracked(1));
    const result = await run;
    expect(result.complete).toBe(false);
    expect(result.longestGapMs).toBeGreaterThan(1000);
  });

  // Why this test matters: a person who walked past the characters would
  // measure the rest of the run with nothing to draw.
  // The same holds for a phone that points at the floor all the time.
  it.each(["x", "y"] as const)(
    "puts the characters in front again once they are out of view: %s",
    async (axis) => {
      const { deps, scene, abort, start } = setUp();
      deps.script = [segment("a", 3)];
      const { run, frame } = await start();
      const turned = (degrees: number): XrFrameLike => ({
        getViewerPose: () => ({
          emulatedPosition: false,
          transform: {
            position: { x: 0, y: 1.5, z: 0 },
            orientation: {
              x: 0,
              y: 0,
              z: 0,
              [axis]: Math.sin((degrees * Math.PI) / 360),
              w: Math.cos((degrees * Math.PI) / 360),
            },
          },
        }),
      });
      frame(0, turned(0));
      frame(16, turned(-15));
      expect(scene.place).toHaveBeenCalledTimes(1);
      // Not far, but past the edge of an upright phone's picture.
      frame(32, turned(-25));
      expect(scene.place).toHaveBeenCalledTimes(2);
      frame(48, turned(-25));
      expect(scene.place).toHaveBeenCalledTimes(2);
      abort.abort();
      await run;
    },
  );

  // Why this test matters: a guessed position is not a measured one; taken
  // as a pose it would count as a good frame.
  it("treats a guessed position as lost", async () => {
    const { abort, start } = setUp();
    const { run, frame } = await start();
    frame(0, tracked(1));
    frame(16, tracked(2, true));
    abort.abort();
    expect((await run).samples.map((s) => s.pose === null)).toEqual([
      false,
      true,
    ]);
  });

  // Why this test matters: Stop and the phone's own back gesture both end
  // the run; what was measured until then must come back, marked as short.
  it.each(["stop", "back gesture"])("keeps what it has on %s", async (how) => {
    const { abort, endByPhone, start } = setUp();
    const { run, frame } = await start();
    frame(0, tracked(1));
    if (how === "stop") abort.abort();
    else endByPhone();
    const result = await run;
    expect(result.complete).toBe(false);
    expect(result.samples).toHaveLength(1);
  });

  // Why this test matters: an error thrown into three's frame loop stops it
  // for good, and the person would stand before a frozen screen.
  it("counts errors in a frame and goes on", async () => {
    const { deps, abort, start } = setUp();
    deps.onTick.mockImplementationOnce(() => {
      throw new Error("first");
    });
    const { run, frame } = await start();
    frame(0, tracked(1));
    frame(16, tracked(2));
    abort.abort();
    expect(await run).toMatchObject({ frameErrors: 1, firstError: "first" });
  });

  // Why this test matters: an end() that rejects fires no "end", and the
  // page would stay busy for ever.
  it("comes back when the session cannot be ended", async () => {
    const { abort, start } = setUp({
      end: () => Promise.reject(new Error("no")),
    });
    const { run } = await start();
    abort.abort();
    expect((await run).complete).toBe(false);
  });

  // Why this test matters: a step may be pressed many times; a renderer left
  // behind by each failed start would use up what the browser allows.
  it("frees the scene when AR is refused", async () => {
    const { deps, scene } = setUp();
    deps.xr.requestSession.mockRejectedValueOnce(new Error("refused"));
    await expect(runArScript(deps)).rejects.toThrow("refused");
    expect(scene.stop).toHaveBeenCalledOnce();
  });

  // Why this test matters: in the dark, or with a covered camera, AR never
  // finds its place. The microphone would stay open until somebody presses
  // Stop.
  it("gives up the search for the floor after a minute", async () => {
    vi.useFakeTimers();
    try {
      const { deps, scene, session } = setUp();
      const outcome = runArScript(deps).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(session.end).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(String(await outcome)).toContain("floor");
      expect(session.end).toHaveBeenCalledOnce();
      expect(scene.stop).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  // Why this test matters: the phone may take seconds to end AR. A person who
  // pressed Stop would be told to find a brighter place.
  it("does not blame the floor when Stop came just before the minute", async () => {
    vi.useFakeTimers();
    try {
      const { deps, abort, endByPhone } = setUp({
        end: () => Promise.resolve(),
      });
      const run = runArScript(deps);
      await vi.advanceTimersByTimeAsync(59_900);
      abort.abort();
      await vi.advanceTimersByTimeAsync(1_000);
      endByPhone();
      expect((await run).complete).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not stop a run that has found its place", async () => {
    // Why this test matters: the voice step alone takes longer than a minute.
    vi.useFakeTimers();
    try {
      const { deps, session, abort } = setUp();
      let frame = (_t: number, _f: XrFrameLike): void => {};
      deps.scene.start.mockImplementationOnce((_session, onFrame) => {
        frame = (t, f) => onFrame(t, f, "space");
        return Promise.resolve();
      });
      const run = runArScript(deps);
      await vi.advanceTimersByTimeAsync(0);
      frame(0, tracked(1));
      await vi.advanceTimersByTimeAsync(90_000);
      expect(session.end).not.toHaveBeenCalled();
      abort.abort();
      expect((await run).complete).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  // Why this test matters: a session left open keeps the camera on.
  it("ends the session when the scene cannot start", async () => {
    const { deps, scene, session } = setUp();
    scene.start.mockRejectedValueOnce(new Error("no WebGL"));
    await expect(runArScript(deps)).rejects.toThrow("no WebGL");
    expect(session.end).toHaveBeenCalledOnce();
    expect(scene.stop).toHaveBeenCalledOnce();
  });
});
