// Test of the slate page: its real flow in a page without a picture.
import { afterEach, expect, it, vi } from "vitest";

import * as pages from "../theater-flow-shared/page.test-helper.js";

vi.mock("../theater-flow-shared/fake-room.js", (actual) => pages.roomWithoutPicture(actual));
vi.mock("../theater-flow-shared/cast.js", () => pages.castWithoutPicture());

const { pass } = pages;
afterEach(pages.closePage);

it("ends a take with a finger that rests, not with one that slides", async () => {
  // Why this test matters: a finger that looks around starts in the same area,
  // and a take that ends without being meant to is lost acting.
  const page = await pages.openPage(new URL("index.html", import.meta.url), () => import("./slate.js"));
  await page.press("Put the stage here", "King", "Record");
  await pass(3);
  const again = async () => {
    await page.press("Retake", "Record");
    await pass(3);
  };
  for (const { slid, rested, holdS } of await pages.checkHold(page, [0.2, 0.6, 1.5], again)) {
    expect([slid, rested], `hold ${holdS} s`).toEqual(["recording", "reviewing"]);
  }
});
