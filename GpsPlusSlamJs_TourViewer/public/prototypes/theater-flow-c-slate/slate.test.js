// Tests of the slate page: its real flow in a page without a picture.
import { afterEach, expect, it, vi } from "vitest";

import * as pages from "../theater-flow-shared/page.test-helper.js";

vi.mock("../theater-flow-shared/fake-room.js", (actual) => pages.roomWithoutPicture(actual));
vi.mock("../theater-flow-shared/cast.js", () => pages.castWithoutPicture());

const { pass } = pages;
const open = () => pages.openPage(new URL("index.html", import.meta.url), () => import("./slate.js"));
afterEach(pages.closePage);

it("ends a take with a finger that rests, not with one that slides", async () => {
  // Why this test matters: a finger that looks around starts in the same area,
  // a take that ends without being meant to is lost acting, and a slide
  // that turns nothing leaves the other figures out of sight.
  const page = await open();
  await page.press("Put the stage here", "King", "Record");
  await pass(3);
  const again = async () => {
    await page.press("Retake", "Record");
    await pass(3);
  };
  for (const { slid, turned, rested, holdS } of await pages.checkHold(page, [0.2, 0.6, 1.5], again)) {
    expect([slid, rested], `hold ${holdS} s`).toEqual(["recording", "reviewing"]);
    // 100 px, less the 40 that tell it from a hold, at the 0.005 radians each
    // of the room's own drag.
    expect(turned, `hold ${holdS} s`).toBeCloseTo(0.3);
  }
});

it("ends a take with Enter held on the cut button, like Space anywhere", async () => {
  // Why this test matters: the button says "Hold to cut" and can have the
  // focus; without Enter a person on a keyboard is stuck in the take. A short
  // press must not end it, as a short tap does not.
  const page = await open();
  await page.press("Put the stage here", "King", "Record");
  await pass(3);
  const again = async () => {
    await page.press("Retake", "Record");
    await pass(3);
  };
  for (const [key, on] of [["Enter", ".cut"], [" ", ".cut"], [" ", "body"]]) {
    for (const { brief, held, holdS } of await pages.checkKey(page, key, on, [0.2, 0.6, 1.5], again)) {
      expect([brief, held], `"${key}" on ${on}, hold ${holdS} s`).toEqual(["recording", "reviewing"]);
    }
  }
  page.key("down", "Enter", "body");
  await pass(2);
  expect(page.state()).toBe("recording");
});

it("stays with the placing when the phone points at no floor any more", async () => {
  // Why this test matters: the view can turn between the last picture and the
  // tap; a play without a stage has no spot that its takes share.
  const page = await open();
  page.pointAt(null);
  page.tap("Put the stage here");
  expect(page.state()).toBe("placing");
  await pass(0.5);
  page.pointAt({ x: 1, y: 0, z: 0 });
  await pass(0.5);
  page.tap("Put the stage here");
  expect(page.state()).toBe("choosing");
});
