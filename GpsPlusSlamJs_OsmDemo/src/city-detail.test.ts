import { describe, expect, it } from "vitest";

import { cityDetailAtBoot, DEFAULT_CITY_GROUND } from "./city-detail.js";

const desk = { coarsePointer: false };
const phone = { coarsePointer: true };

describe("cityDetailAtBoot", () => {
  // Why this test matters: the looks are compared by link, so a link has to
  // show the one it names, and a mistyped one must open the usual page and
  // say so rather than show an unlabelled variant.
  it("reads the ground of towns from the link", () => {
    const warnings: string[] = [];
    const ground = (search: string) =>
      cityDetailAtBoot(search, desk, (m) => warnings.push(m)).cityGround;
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
    const usual = cityDetailAtBoot("", desk);
    expect(usual).toMatchObject({ near: true, graves: true });
    expect(usual).toMatchObject({ laneLines: false, parkTrees: false });
    const asked = cityDetailAtBoot("?lanelines=1&parktrees=1", desk);
    expect(asked).toMatchObject({ laneLines: true, parkTrees: true });
  });

  // Why this test matters: gravestones are the one detail that costs a draw of
  // its own and tens of thousands of triangles; a phone draws them on request.
  it("leaves the gravestones out on a phone unless asked", () => {
    expect(cityDetailAtBoot("", phone)).toMatchObject({
      near: true,
      graves: false,
    });
    expect(cityDetailAtBoot("?graves=on", phone).graves).toBe(true);
    expect(cityDetailAtBoot("?graves=off", desk).graves).toBe(false);
  });

  // Why this test matters: `details=off` is the "before" of every comparison,
  // so nothing near the camera may be left, whatever else the link says.
  it("draws nothing near the camera with details=off", () => {
    const search = "?details=off&graves=on&lanelines=1";
    expect(cityDetailAtBoot(search, desk)).toMatchObject({
      near: false,
      graves: false,
      laneLines: false,
    });
  });
});
