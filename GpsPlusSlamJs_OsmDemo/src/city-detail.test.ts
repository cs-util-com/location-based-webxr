import { describe, expect, it } from "vitest";

import { cityDetailAtBoot, DEFAULT_CITY_GROUND } from "./city-detail.js";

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
    expect(usual).toMatchObject({ near: true, graves: true });
    expect(usual).toMatchObject({ laneLines: false, parkTrees: false });
    const asked = cityDetailAtBoot("?lanelines=1&parktrees=1");
    expect(asked).toMatchObject({ laneLines: true, parkTrees: true });
  });

  // Why this test matters: blades of grass are a trial beside others, so each
  // way of drawing them has a value of its own and an unknown one draws none.
  it("grows grass only for a value it knows, and never with details=off", () => {
    expect(cityDetailAtBoot("").grass).toBe("off");
    expect(cityDetailAtBoot("?grass=b").grass).toBe("b");
    expect(cityDetailAtBoot("?grass=z").grass).toBe("off");
    expect(cityDetailAtBoot("?grass=b&details=off").grass).toBe("off");
  });

  // Why this test matters: a slow device needs a way to leave the stones out,
  // the one detail with a draw of its own and tens of thousands of triangles.
  it("leaves the gravestones out only when asked", () => {
    expect(cityDetailAtBoot("?graves=on").graves).toBe(true);
    expect(cityDetailAtBoot("?graves=off").graves).toBe(false);
  });

  // Why this test matters: `details=off` is the "before" of every comparison,
  // so nothing near the camera may be left, whatever else the link says.
  it("draws nothing near the camera with details=off", () => {
    const search = "?details=off&graves=on&lanelines=1";
    expect(cityDetailAtBoot(search)).toMatchObject({
      near: false,
      graves: false,
      laneLines: false,
    });
  });
});
