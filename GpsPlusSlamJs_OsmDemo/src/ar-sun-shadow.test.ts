/**
 * Tests for OsmDemo's AR sun shadow pieces.
 *
 * Why this file matters: the prototype must be invisible unless asked for
 * (the switch), must never let the X-ray shells or trees cast (their real
 * counterparts already do), and must report the frame that renders a map,
 * which a window-mean fps hides.
 */
import * as receiver from "gps-plus-slam-app-framework/visualization/shadow-receiver";
import { describe, expect, it, vi } from "vitest";

import {
  AR_SHADOW_CASTER,
  AR_SHADOW_PLANE_LAYER,
  SHADOW_POLE,
  createShadowPlane,
  createShadowPole,
  shadowCheckEnabled,
  sunShadowEnabled,
} from "./ar-sun-shadow";

describe("sunShadowEnabled", () => {
  // Default OFF, unlike ?autoElevation.
  it("is on only for 1, on or true", () => {
    for (const on of [
      "?sunShadow=1",
      "?sunShadow=on",
      "?sunShadow=TRUE",
      "?x=2&sunShadow= true ",
    ]) {
      expect(sunShadowEnabled(on)).toBe(true);
    }
    for (const off of [
      "",
      "?sunShadow",
      "?sunShadow=0",
      "?sunShadow=off",
      "?sunShadow=yes",
    ]) {
      expect(sunShadowEnabled(off)).toBe(false);
    }
  });
});

describe("createShadowPole", () => {
  it("is a tagged 1.5 m pole standing on its base", () => {
    const pole = createShadowPole();
    expect(pole.userData[AR_SHADOW_CASTER]).toBe(true);
    pole.geometry.computeBoundingBox();
    const box = pole.geometry.boundingBox!;
    expect(box.min.y).toBeCloseTo(0, 9);
    expect(box.max.y).toBeCloseTo(SHADOW_POLE.heightM, 9);
  });
});

describe("createShadowPlane", () => {
  // The city layer table needs the tag on the actual framework receiver.
  it("tags the plane returned by the framework", () => {
    using factory = vi.spyOn(receiver, "createShadowPlane");
    const plane = createShadowPlane(25, 0.42);
    expect(factory).toHaveReturnedWith(plane);
    expect(plane.userData["cityLayer"]).toBe(AR_SHADOW_PLANE_LAYER);
  });
});

describe("shadowCheckEnabled", () => {
  // WHY: the compile check is a diagnostic; it must stay off unless asked
  // for, and it must not be switched on by the AR prototype's own switch.
  it("is on only for its own switch, with the same values", () => {
    expect(shadowCheckEnabled("?shadowCheck=1")).toBe(true);
    expect(shadowCheckEnabled("?shadowCheck=on")).toBe(true);
    expect(shadowCheckEnabled("?shadowCheck=0")).toBe(false);
    expect(shadowCheckEnabled("")).toBe(false);
    expect(shadowCheckEnabled("?sunShadow=1")).toBe(false);
    expect(sunShadowEnabled("?shadowCheck=1")).toBe(false);
  });
});
