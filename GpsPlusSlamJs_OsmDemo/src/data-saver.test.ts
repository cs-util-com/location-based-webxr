import { describe, expect, it } from "vitest";

import { savesData } from "./data-saver.js";

// WHY: a browser without the interface must count as not saving, and the
// flag alone decides, or the switch would do nothing on a desktop.
describe("savesData", () => {
  it.each([
    [{}, false],
    [{ connection: {} }, false],
    [{ connection: { saveData: false } }, false],
    [{ connection: { saveData: true } }, true],
  ])("reads %j as %s", (navigator, saves) => {
    expect(savesData(navigator)).toBe(saves);
  });
});
