import { describe, expect, it } from "vitest";

import { rgbToLab } from "./cielab.js";
import { DEFAULT_ROAD_COLOURS, roadColour } from "./feature-colours.js";
import { LANE_RED } from "./road-habits.js";
import {
  mappedSurfaceColour,
  streetTone,
  withRoadTones,
} from "./road-tones.js";

const REAL = {
  ...DEFAULT_ROAD_COLOURS,
  ...withRoadTones(DEFAULT_ROAD_COLOURS),
};
const lightness = (tags: Record<string, string>) =>
  rgbToLab(roadColour(tags, REAL)).l;

describe("withRoadTones", () => {
  // Why this test matters: a colour scheme with a class or a surface missing
  // is refused, and a page that is refused its scheme shows no city.
  it("keeps every class and surface", () => {
    expect([...REAL.roads.keys()]).toEqual([
      ...DEFAULT_ROAD_COLOURS.roads.keys(),
    ]);
    expect([...REAL.roadSurfaces.keys()]).toEqual([
      ...DEFAULT_ROAD_COLOURS.roadSurfaces.keys(),
    ]);
  });

  // Why this test matters: what a road is made of is seen from far: asphalt
  // dark, concrete pale, and a path keeps the tone people know it by.
  it("tells asphalt, concrete and gravel apart", () => {
    const street = { highway: "residential" };
    const asphalt = lightness({ ...street, surface: "asphalt" });
    expect(lightness({ ...street, surface: "concrete" })).toBeGreaterThan(
      asphalt + 12,
    );
    expect(lightness({ ...street, surface: "gravel" })).toBeGreaterThan(
      asphalt + 12,
    );
    expect(roadColour({ highway: "footway" }, REAL)).toBe(
      roadColour({ highway: "footway" }),
    );
  });

  // Why this test matters: half of all asphalt roads say so and half do not.
  // A seam where the tag begins would be one the map made, not the street.
  it("paints a road of asphalt as one whose surface is not mapped", () => {
    for (const highway of ["primary", "residential", "service"]) {
      expect(roadColour({ highway, surface: "asphalt" }, REAL)).toBe(
        roadColour({ highway }, REAL),
      );
    }
  });

  // Why this test matters: `concrete:plates` and `unhewn_cobblestone` are
  // concrete and cobbles; read as unknown they came out as asphalt.
  it("reads a surface by its kind", () => {
    const of = (surface: string) =>
      roadColour({ highway: "residential", surface }, REAL);
    expect(of("concrete:plates")).toBe(of("concrete"));
    expect(of("unhewn_cobblestone")).toBe(of("cobblestone"));
  });

  // Why this test matters: a red cycleway is red on the map and in the street.
  it("shows a mapped colour of the surface", () => {
    const cycleway = { highway: "cycleway", surface: "asphalt" };
    expect(roadColour({ ...cycleway, "surface:colour": "red" }, REAL)).toBe(
      LANE_RED,
    );
    expect(roadColour({ ...cycleway, "surface:colour": "grey" }, REAL)).toBe(
      roadColour(cycleway, REAL),
    );
    // The other looks do not read it.
    expect(roadColour({ ...cycleway, "surface:colour": "red" })).toBe(
      roadColour(cycleway),
    );
  });
});

describe("streetTone", () => {
  // Why this test matters: streets differ, yet the pieces of one street must
  // not, or the map's cuts show as seams.
  it("differs from street to street and never within one", () => {
    const named = (name: string) => streetTone(0x595a5e, { name });
    const tones = [
      "A Street",
      "B Street",
      "C Street",
      "D Street",
      "E Street",
    ].map(named);
    expect(new Set(tones).size).toBeGreaterThan(2);
    expect(named("A Street")).toBe(tones[0]);
    for (const tone of tones) {
      expect(Math.abs(rgbToLab(tone).l - rgbToLab(0x595a5e).l)).toBeLessThan(3);
    }
    expect(streetTone(0x595a5e, {})).toBe(0x595a5e);
  });

  // Why this test matters: fresh asphalt is near black, a worn road pale grey.
  it("is darker when new and paler when worn", () => {
    const l = (smoothness: string) =>
      rgbToLab(streetTone(0x595a5e, { smoothness })).l;
    expect(l("excellent")).toBeLessThan(l("good"));
    expect(l("good")).toBeLessThan(l("bad"));
  });
});

describe("mappedSurfaceColour", () => {
  // Why this test matters: free text comes in; only colours that roads really
  // are painted in may reach the screen.
  it("knows the colours roads are laid in", () => {
    expect(mappedSurfaceColour(undefined)).toBeUndefined();
    expect(mappedSurfaceColour("none")).toBe("plain");
    expect(mappedSurfaceColour("constructor")).toBe("plain");
    expect(mappedSurfaceColour("dark_red")).toBe(LANE_RED);
  });
});
