/**
 * Tests for the package's one clock for durations.
 *
 * Why these tests matter: a duration read from the wall clock is negative or
 * huge whenever a device corrects its time, which phones do in the middle of a
 * walk.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { monotonicNow } from "./monotonic-now.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("monotonicNow", () => {
  it("does not follow a correction of the wall clock", () => {
    vi.spyOn(performance, "now").mockReturnValue(1234.5);
    vi.spyOn(Date, "now").mockReturnValue(-1);
    expect(monotonicNow()).toBe(1234.5);
  });

  it("falls back to the wall clock in a runtime without `performance`", () => {
    // It runs inside every download, so a missing global must not throw there.
    vi.stubGlobal("performance", undefined);
    vi.spyOn(Date, "now").mockReturnValue(42);
    expect(monotonicNow()).toBe(42);
  });

  it("is the only place in the package that reads that clock", () => {
    // A second copy is how one gets a fix and the other keeps the bug.
    const src = join(import.meta.dirname, "..");
    const readers = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.ts$/.test(file) && !/\.(test|bench)\.ts$/.test(file))
      .filter((file) =>
        readFileSync(join(src, file), "utf8").includes("performance.now"),
      )
      .map((file) => file.split(sep).join("/"));
    expect(readers).toEqual(["utils/monotonic-now.ts"]);
  });
});
