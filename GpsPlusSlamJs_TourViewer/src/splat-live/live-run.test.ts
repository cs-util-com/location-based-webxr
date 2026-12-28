import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";

import { readSplatInputs } from "../splat-trainer/recording-reader.js";
import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { windowPlanner } from "../splat-trainer/window-plan.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { createLiveRun, type LiveRunDeps } from "./live-run.js";
import { liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";
import type { ToLive } from "./live-trainer.js";

function bed(over: Partial<LiveRunDeps> = {}) {
  const store = configureStore({ reducer: liveReducer });
  const lines: string[] = [];
  const sent: ToLive["type"][] = [];
  const terminate = vi.fn();
  const spawn = vi.fn(() => ({
    postMessage: (m: ToLive) => void sent.push(m.type),
    ...{ terminate, onmessage: null, onerror: null },
  }));
  const run = createLiveRun({
    ...{ store, settings: TRAINER_DEFAULTS, switches: liveSwitches("") },
    ...{ spawn, now: () => 0, plan: windowPlanner() },
    probe: () => Promise.resolve({ kind: "ready" }),
    read: (file) => readSplatInputs(file),
    readPhotos: (_, entries) =>
      Promise.resolve(entries.map(() => new Blob(["jpg"]))),
    line: () => [],
    decode: () => Promise.resolve({ close() {} } as ImageBitmap),
    makeView: () => ({
      ...{ begin() {}, home() {}, repaint() {}, dispose() {} },
      show: () => Promise.resolve(),
    }),
    log: { begin() {}, line: (t) => lines.push(t), text: () => "" },
    ...over,
  });
  return { store, lines, sent, terminate, spawn, run };
}

describe("createLiveRun", () => {
  // Why this test matters: the programs are built before there is a recording,
  // and the same worker has to get it.
  it("hands the recording to the worker it warmed up", async () => {
    const b = bed();
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    expect(b.sent).toEqual(["warm", "open"]);
    expect(b.spawn).toHaveBeenCalledOnce();
    expect(b.store.getState().shows).toBe("photo");
  });

  // Why this test matters: a device takes the picture's memory back when it
  // runs short. A trainer that went on would hold most of it, unseen.
  it("ends the training when the picture is lost, and logs why", async () => {
    const b = bed();
    // The worker is started once the device is known to be able to.
    await Promise.resolve();
    await Promise.resolve();
    b.run.pictureLost();
    expect(b.terminate).toHaveBeenCalledOnce();
    expect(b.store.getState().phase).toBe("failed");
    expect(b.lines.join()).toContain("memory back");
  });

  // Why this test matters: reading goes on after the picture is lost, and
  // would start a second worker that nothing ends.
  it("starts no new worker when the picture was lost while reading", async () => {
    let reads = 0;
    const b = bed({
      readPhotos: (_, entries) => {
        if (++reads === 2) b.run.pictureLost();
        return Promise.resolve(entries.map(() => new Blob(["jpg"])));
      },
    });
    const { file } = await buildSyntheticRecording({ frames: 6 });
    await b.run.open(file);
    expect(reads).toBe(2);
    expect(b.sent).toEqual(["warm"]);
    expect(b.spawn).toHaveBeenCalledOnce();
  });
});
