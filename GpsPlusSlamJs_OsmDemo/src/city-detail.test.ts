import { describe, expect, it } from "vitest";

import { chooseCityExtras } from "osm-h3";

import {
  cityDetailAtBoot,
  cityDetailInAr,
  DEFAULT_CITY_GROUND,
  NO_CITY_DETAIL,
} from "./city-detail.js";

describe("cityDetailAtBoot", () => {
  // Why this test matters: the looks are compared by link, so a link has to
  // show the one it names, and a mistyped one must open the usual page and
  // say so rather than show an unlabelled variant.
  it("reads the ground of towns from the link", () => {
    const warnings: string[] = [];
    const ground = (search: string) =>
      cityDetailAtBoot(search, (m) => warnings.push(m)).cityGround;
    expect(DEFAULT_CITY_GROUND).toBe("both");
    expect(ground("")).toBe(DEFAULT_CITY_GROUND);
    for (const look of ["off", "town", "pavement", "both"]) {
      expect(ground(`?cityground=${look}`)).toBe(look);
    }
    expect(warnings).toEqual([]);
    expect(ground("?cityground=mud")).toBe(DEFAULT_CITY_GROUND);
    expect(warnings).toEqual([
      'cityground "mud" ignored: it is off, town, pavement or both',
    ]);
  });

  // Why this test matters: what is shown to try (lane lines, park trees) must
  // stay off for every visitor until a link asks for it.
  it("shows the finished details, and the trials only when asked", () => {
    const usual = cityDetailAtBoot("");
    expect(usual).toMatchObject({ near: true, extras: chooseCityExtras() });
    expect(usual).toMatchObject({ laneLines: false, parkTrees: false });
    const asked = cityDetailAtBoot("?lanelines=1&parktrees=1");
    expect(asked).toMatchObject({ laneLines: true, parkTrees: true });
  });

  // Why this test matters: several ways to draw grass are compared by their
  // links. Another way's link must not show this one.
  it("plants the low-poly tufts for their own link only", () => {
    expect(cityDetailAtBoot("?grass=c").grassTufts).toBe(true);
    for (const other of ["", "?grass=a", "?grass=", "?grass=c&details=off"]) {
      expect(cityDetailAtBoot(other).grassTufts).toBe(false);
    }
    expect(cityDetailInAr(cityDetailAtBoot("?grass=c")).grassTufts).toBe(false);
  });

  // Why this test matters: a slow device needs a way to leave the stones out,
  // the one detail with a draw of its own and tens of thousands of triangles.
  it("leaves the gravestones out only when asked", () => {
    const extras = (search: string) => cityDetailAtBoot(search).extras;
    expect(extras("?graves=on")).toContain("graves");
    for (const off of [
      "graves=off",
      "without=graves",
      "without=x&graves=off",
    ]) {
      expect(extras(`?${off}&with=graves`)).not.toContain("graves");
    }
  });

  // Why this test matters: a mistyped name would pass for a picture with the
  // extra in it, so the link's reader has to hear of it.
  it("adds extras by name, and says which it does not know", () => {
    const warnings: string[] = [];
    const { extras } = cityDetailAtBoot("?without=all&with=graves,mud", (m) =>
      warnings.push(m),
    );
    expect(extras).toEqual(["graves"]);
    expect(warnings).toEqual(['with: "mud" ignored: no such extra']);
  });

  // Why this test matters: over the camera picture the real street is there.
  // No paved ground and no invented stone may be drawn on it.
  it("leaves AR without ground, near things and the extras not meant for it", () => {
    const detail = cityDetailInAr(cityDetailAtBoot("?lanelines=1"));
    expect(detail).toEqual(NO_CITY_DETAIL);
  });

  // Why this test matters: `details=off` is the "before" of every comparison,
  // so nothing near the camera may be left, whatever else the link says.
  it("draws nothing near the camera with details=off", () => {
    const search = "?details=off&graves=on&with=all&lanelines=1";
    expect(cityDetailAtBoot(search)).toMatchObject({
      near: false,
      extras: [],
      laneLines: false,
    });
  });
});
