import { describe, expect, it } from "vitest";

import { enuFrameAt } from "../mesh/enu.js";
import type { LatLng } from "../model/osm-feature.js";
import { flatFrameAt } from "./flat-frame.js";

/** The metres between two points a few kilometres apart, on the real earth. */
function onTheEarth(a: LatLng, b: LatLng): number {
  const [semiMajorM, e2] = [6_378_137, 0.006_694_379_990_14];
  const rad = Math.PI / 180;
  const middle = ((a.lat + b.lat) / 2) * rad;
  const flat = 1 - e2 * Math.sin(middle) ** 2;
  const north = ((semiMajorM * (1 - e2)) / flat ** 1.5) * (b.lat - a.lat) * rad;
  const east =
    (semiMajorM / Math.sqrt(flat)) * Math.cos(middle) * (b.lng - a.lng) * rad;
  return Math.hypot(north, east);
}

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

  // Why this test matters: distances are measured in this plane, up to 3,000 m.
  // The sidecar says how wrong they can be there. The first number is what two
  // fields can disagree by, the second is how far off both are.
  it.each([
    [0, 0.001, 0.001],
    [50, 0.65, 0.33],
    [70, 1.49, 0.75],
  ])("is off by little at 3,000 m and %d degrees", (lat, planes, earth) => {
    const here = { lat, lng: 8 };
    const plane = flatFrameAt(here);
    const off = Array.from({ length: 72 }, (_, i) => {
      const turn = (i * Math.PI) / 36;
      const there = plane.toLatLng({
        x: 3000 * Math.cos(turn),
        y: 3000 * Math.sin(turn),
      });
      const back = flatFrameAt(there).toEnu(here);
      return {
        planes: Math.abs(Math.hypot(back.x, back.y) - 3000),
        earth: Math.abs(onTheEarth(here, there) - 3000),
      };
    });
    const worstPlanes = Math.max(...off.map((one) => one.planes));
    const worstEarth = Math.max(...off.map((one) => one.earth));
    expect(worstPlanes).toBeLessThan(planes);
    expect(worstEarth).toBeLessThan(earth);
    // The numbers of the sidecar are the real ones, not only large enough.
    expect(worstPlanes).toBeGreaterThanOrEqual(planes - 0.01);
    expect(worstEarth).toBeGreaterThan(earth - 0.1);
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
