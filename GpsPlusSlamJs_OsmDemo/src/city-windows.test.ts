import { describe, expect, it, vi } from "vitest";
import { createWallWindows, WINDOW_FADE_M } from "osm-h3/three";

import { lightWindows, windowsAtBoot } from "./city-windows.js";

describe("windowsAtBoot", () => {
  // WHY: the windows are a trial. A link without the key must draw the page
  // everyone knows.
  it("is off without the key and with off", () => {
    expect(windowsAtBoot("")).toBeUndefined();
    expect(windowsAtBoot("?windows=off")).toBeUndefined();
  });

  it("reads each look and the fade", () => {
    for (const look of ["engraved", "glass", "framed"]) {
      expect(windowsAtBoot(`?windows=${look}`)?.look).toBe(look);
    }
    expect(windowsAtBoot("?windows=glass")?.fade.value.x).toBe(WINDOW_FADE_M);
    expect(windowsAtBoot("?windows=glass&windowfade=120")?.fade.value.x).toBe(
      120,
    );
  });

  // WHY: a mistyped link must say so instead of drawing something else.
  it("warns once and keeps the default for what it does not know", () => {
    for (const [search, look] of [
      ["?windows=brick", undefined],
      ["?windows=glass&windowfade=1", "glass"],
      ["?windows=glass&windowfade=", "glass"],
      ["?windows=glass&windowfade=far", "glass"],
    ] as const) {
      const warn = vi.fn();
      const windows = windowsAtBoot(search, warn);
      expect(windows?.look).toBe(look);
      expect(windows?.fade.value.x ?? WINDOW_FADE_M).toBe(WINDOW_FADE_M);
      expect(warn).toHaveBeenCalledTimes(1);
    }
  });
});

describe("lightWindows", () => {
  // WHY: the same instant is day in one city and evening in another; the
  // lights follow the place, not the visitor's clock.
  it("lights the place where it is evening", () => {
    const instantMs = Date.UTC(2026, 2, 20, 11, 0);
    const lit = (lng: number): number => {
      const windows = createWallWindows("glass");
      lightWindows(windows, { instantMs, place: { lat: 40, lng } });
      return windows.lit.value.x;
    };
    expect(lit(10)).toBe(0);
    expect(lit(140)).toBeGreaterThan(0.2);
  });
});
