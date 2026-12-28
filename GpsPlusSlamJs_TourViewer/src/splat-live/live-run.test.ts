import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";

import { TRAINER_DEFAULTS } from "../splat-trainer/trainer-defaults.js";
import { createLiveRun, type LiveRunDeps } from "./live-run.js";
import { liveReducer } from "./live-slice.js";
import { liveSwitches } from "./live-switches.js";

describe("createLiveRun", () => {
  // Why this test matters: a device takes the picture's memory back when it
  // runs short. A trainer that went on would hold most of it, unseen.
  it("ends the training when the picture is lost, and logs why", async () => {
    const store = configureStore({ reducer: liveReducer });
    const lines: string[] = [];
    const terminate = vi.fn();
    const never = (): never => {
      throw new Error("not used here");
    };
    const run = createLiveRun({
      ...{ store, settings: TRAINER_DEFAULTS, switches: liveSwitches("") },
      spawn: () => ({
        ...{ terminate, postMessage: () => {}, onmessage: null, onerror: null },
      }),
      probe: () => Promise.resolve({ kind: "ready" }),
      ...{ read: never, readPhotos: never, plan: never, line: never },
      ...{ decode: never, makeView: never, now: () => 0 },
      log: { begin() {}, line: (t) => lines.push(t), text: () => "" },
    } as LiveRunDeps);
    // The worker is started once the device is known to be able to.
    await Promise.resolve();
    await Promise.resolve();
    run.pictureLost();
    expect(terminate).toHaveBeenCalledOnce();
    expect(store.getState().phase).toBe("failed");
    expect(lines.join()).toContain("memory back");
  });
});
