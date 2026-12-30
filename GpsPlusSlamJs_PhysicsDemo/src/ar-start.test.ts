/**
 * Tests for the Start AR button's feedback.
 *
 * Why this test matters:
 * The physics engine loads after the tap and can fail (no network, no WASM).
 * Without an error path the page says "Starting AR…" forever with a dead
 * button, and only a reload helps.
 */

import { describe, it, expect, vi } from "vitest";
import {
  LogLevel,
  subscribeToLogs,
  type LogEntry,
} from "gps-plus-slam-app-framework/utils/logger";
import { startArWithFeedback } from "./ar-start";

function elements() {
  return {
    startArButton: { disabled: false },
    capabilityMessage: { hidden: true, textContent: "" },
  };
}

describe("startArWithFeedback", () => {
  // Why: a second tap while the first start runs would start AR twice.
  it("says that AR starts and takes no second tap meanwhile", async () => {
    const el = elements();
    let finish!: () => void;
    const started = startArWithFeedback(
      el,
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const starting = {
      startArButton: { disabled: true },
      capabilityMessage: { hidden: false, textContent: "Starting AR…" },
    };
    expect(el).toEqual(starting);

    finish();
    await started;
    expect(el).toEqual(starting);
  });

  // Why: the defect itself, and the retry the visitor is offered must work.
  it("shows why the start failed and lets the visitor try again", async () => {
    const el = elements();
    const errors: LogEntry[] = [];
    const stop = subscribeToLogs((entry) => {
      if (entry.level === LogLevel.ERROR) errors.push(entry);
    });
    await startArWithFeedback(el, () => Promise.reject(new Error("offline")));
    stop();
    // Why: the page catches the error, so only this log line reports it.
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain("offline");
    expect(el).toEqual({
      startArButton: { disabled: false },
      capabilityMessage: {
        hidden: false,
        textContent: "⚠ AR could not start: offline",
      },
    });

    const retry = vi.fn(() => Promise.resolve());
    await startArWithFeedback(el, retry);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(el.capabilityMessage.textContent).toBe("Starting AR…");
  });

  // Why: the AR mode reports a declined permission through its own callback
  // and resolves; that must look the same to the visitor.
  it("shows a failure the start reports without rejecting", async () => {
    const el = elements();
    await startArWithFeedback(el, (showError) => {
      showError("permission denied");
      return Promise.resolve();
    });
    expect(el.startArButton.disabled).toBe(false);
    expect(el.capabilityMessage.textContent).toBe("⚠ permission denied");
  });
});
