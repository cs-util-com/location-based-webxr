// Tests of the timeline page: its real flow in a page without a picture.
import { afterEach, expect, it, vi } from "vitest";

import * as pages from "../theater-flow-shared/page.test-helper.js";

vi.mock("../theater-flow-shared/fake-room.js", (actual) => pages.roomWithoutPicture(actual));
vi.mock("../theater-flow-shared/cast.js", () => pages.castWithoutPicture());

const { pass } = pages;
const open = () => pages.openPage(new URL("index.html", import.meta.url), () => import("./main.js"));
afterEach(pages.closePage);

/** A page with the King set, and the phone on his mark. */
async function openAsKing() {
  const page = await open();
  await page.press("Put the stage here", "King");
  return page;
}
const words = (page) => page.document.querySelector(".dock p").textContent;

it("ignores the second tap of a double tap", async () => {
  // Why this test matters: the area that cancels the countdown appears under
  // the thumb that just tapped Record.
  const page = await openAsKing();
  page.tap("Record");
  page.document.querySelector(".zone").click();
  await pass(0.3);
  page.document.querySelector(".zone").click();
  expect(page.state()).toBe("countdown");
  await pass(0.1);
  page.document.querySelector(".zone").click();
  expect(page.state()).toBe("ready");
});

it("shows a cut-off take from a distance", async () => {
  // Why this test matters: the phone was the figure's head, so without a step
  // back the recovered figure stands in the camera.
  const page = await openAsKing();
  const mark = page.phone();
  await page.press("Record");
  await pass(5);
  page.interrupt();
  expect(page.state()).toBe("recovering");
  const { x, z } = page.phone();
  expect(Math.hypot(x - mark.x, z - mark.z)).toBeGreaterThan(1.5);
});

it("keeps a dropped take through a retake that is cut off", async () => {
  // Why this test matters: a call in the middle of a retake must not cost the
  // take before it, nor what the retake had so far.
  const page = await openAsKing();
  await page.press("Record");
  await pass(4);
  page.finger("down");
  await pass(0.8);
  page.finger("up");
  await pass(0.5);
  const first = words(page);
  await page.press("Retake", "Record");
  await pass(8);
  page.interrupt();
  await pass(0.5);
  await page.press("Bring back");
  expect([page.state(), words(page)]).toEqual(["reviewing", first]);
  await page.press("Bring back");
  expect(words(page)).not.toBe(first);
  await page.press("Retake", "Bring back", "Bring back", "Keep");
  await pass(1.5);
  expect(page.state()).toBe("kept");
  await page.press("Next character", "King");
  expect(page.has("Bring back")).toBe(false);
});

it("ends a take with a finger that rests, not with one that slides", async () => {
  // Why this test matters: a finger that looks around starts in the same area,
  // a take that ends without being meant to is lost acting, and a slide
  // that turns nothing leaves the other figures out of sight.
  const page = await openAsKing();
  await page.press("Record");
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

it.each([1, 3])("names who is played now in a countdown of %i s", async (countdownS) => {
  // Why this test matters: the countdown is the last word on who acts next; at
  // one second its number is the same as in the countdown before.
  const page = await openAsKing();
  const says = () => page.document.querySelector(".count").textContent;
  page.set("countdownS", countdownS);
  page.tap("Record");
  await pass(0.1);
  expect(says()).toBe(`${countdownS}You are the King`);
  await pass(countdownS + 2);
  page.finger("down");
  await pass(0.8);
  page.finger("up");
  await pass(0.5);
  await page.press("Keep");
  await pass(1.5);
  await page.press("Next character", "Jester");
  page.tap("Record");
  await pass(0.1);
  expect(page.state()).toBe("countdown");
  expect(says()).toBe(`${countdownS}You are the Jester`);
});

it("says what plays along from the scene's end when it has played there", async () => {
  // Why this test matters: a take starts at the play head; words left over from
  // the moment before promise a partner who has already finished.
  const page = await openAsKing();
  const act = async () => {
    await page.press("Record");
    await pass(6);
    page.finger("down");
    await pass(0.8);
    page.finger("up");
    await pass(0.5);
  };
  await act();
  await page.press("Keep");
  await pass(1.5);
  await page.press("Next character", "Jester");
  for (const state of ["ready", "retake"]) {
    expect([page.state(), words(page)]).toEqual([state, "From 0:00, while the King plays."]);
    await page.press("Play the scene");
    await pass(6);
    expect(words(page), state).toMatch(/^From 0:0[1-9]\.$/);
    if (state === "retake") break;
    // A take of the Jester from near the scene's start, dropped again.
    await page.press("Play the scene", "Pause");
    await act();
    await page.press("Retake");
  }
});
