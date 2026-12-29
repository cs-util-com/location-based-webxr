/**
 * Why these tests matter: two settings are compared on a phone by their
 * addresses. A value that was not taken and not said would let a person judge
 * something else than what the address says.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, stringsOf } from "../../theater/lead-settings";
import { settingsIn, settingsLine } from "./puppet-settings";

describe("settingsIn", () => {
  it("has the defaults where the address says nothing", () => {
    expect(settingsIn("")).toEqual({
      settings: DEFAULT_SETTINGS,
      isDesk: false,
      ignored: [],
    });
  });

  it("takes each value", () => {
    const { settings, isDesk, ignored } = settingsIn(
      "?ahead=0.8&duck=0.04&full=0.2&jump=1.4&soft=0&free=1&view=desk",
    );
    expect(settings).toEqual({
      ...{ aheadM: 0.8, duckM: 0.04, fullM: 0.2 },
      ...{ jumpMps: 1.4, softS: 0, isFree: true },
    });
    expect(isDesk).toBe(true);
    expect(ignored).toEqual([]);
  });

  it.each([
    ...["ahead=0", "ahead=-1", "ahead=far", "ahead=", "duck=NaN"],
    ...["full=9", "jump=0", "jump=Infinity", "soft=-0.1", "free=yes", "view=x"],
  ])("falls back at %s and says so", (text) => {
    const { settings, ignored } = settingsIn(`?${text}`);
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(ignored).toEqual([text]);
  });

  // A full duck that comes before the first one would divide by nothing.
  it("takes no full duck above the first one", () => {
    const { settings, ignored } = settingsIn("?duck=0.2&full=0.1&jump=2");
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, jumpMps: 2 });
    expect(ignored).toEqual(["duck=0.2", "full=0.1"]);
  });

  // The line is what a person copies back into an address.
  it("writes a line that reads back as the same", () => {
    const { settings } = settingsIn("?ahead=0.8&duck=0.04&jump=1.4&free=1");
    const again = settingsIn(`?${settingsLine(settings).replaceAll(" ", "&")}`);
    expect(again.settings).toEqual(settings);
  });
});

// A phone held level sees about 32 degrees below its middle.
it("ends the strings where the phone still sees the figure", () => {
  for (const aheadM of [0.3, 0.6, 1.5]) {
    const downDeg =
      (Math.atan(stringsOf({ aheadM, isFree: false }) / aheadM) * 180) /
      Math.PI;
    expect(downDeg).toBeLessThan(30);
  }
  expect(stringsOf({ aheadM: 0.6, isFree: true })).toBe(0);
});
