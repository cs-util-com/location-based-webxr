/**
 * Why these tests matter: a failed load must be seen on the page and found in
 * the log, and the log can leave the device, so it must not hold the message:
 * a data error can name the user's cell.
 *
 * @see failure-log.ts.md
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearLogBuffer,
  getLogBuffer,
} from "gps-plus-slam-app-framework/utils/logger";

import { reportFailure } from "./failure-log.js";

describe("reportFailure", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearLogBuffer();
  });

  it("names what failed and why on the page, and keeps the reason out of the log", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    clearLogBuffer();
    const shown: string[] = [];

    reportFailure("terrain", new Error("no field for cell 8f1fa19"), (text) =>
      shown.push(text),
    );

    expect(shown).toEqual(["terrain failed: no field for cell 8f1fa19"]);
    const logged = JSON.stringify(getLogBuffer());
    expect(logged).toContain("terrain failed");
    expect(logged).not.toContain("8f1fa19");
  });

  it("shows a thrown value that is no Error as text", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const shown: string[] = [];
    reportFailure("grid", "overloaded", (text) => shown.push(text));
    expect(shown).toEqual(["grid failed: overloaded"]);
  });
});
