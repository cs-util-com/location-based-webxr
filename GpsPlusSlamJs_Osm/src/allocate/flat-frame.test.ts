import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../mesh/enu.js";
import { flatFrameAt } from "./flat-frame.js";

describe("flatFrameAt", () => {
  // Why this test matters: Fiji lies on both sides of 180 degrees. A field
  // there would be 40,000 km wide and hold a place anywhere.
  it("reads across 180 degrees in both ways", () => {
    const east = flatFrameAt({ lat: -16.8, lng: 179.9999 });
    const point = { lat: -16.8, lng: -179.9999 };
    expect(east.toEnu(point).x).toBeCloseTo(21.3, 1);
    expect(east.toLatLng(east.toEnu(point)).lng).toBeCloseTo(-179.9999, 9);
    const west = flatFrameAt(point);
    expect(west.toEnu({ lat: -16.8, lng: 179.9999 }).x).toBeCloseTo(-21.3, 1);
  });

  // Why this test matters: places are compared with what other parts of the
  // package draw, so the two frames may not differ anywhere else.
  it("is the frame of the package everywhere else", () => {
    const origin = { lat: 50.1, lng: 8.6 };
    const point = { lat: 50.11, lng: 8.61 };
    const enu = enuFrameAt(origin).toEnu(point);
    expect(flatFrameAt(origin).toEnu(point)).toEqual(enu);
    expect(flatFrameAt(origin).toLatLng(enu)).toEqual(
      enuFrameAt(origin).toLatLng(enu),
    );
  });
});
