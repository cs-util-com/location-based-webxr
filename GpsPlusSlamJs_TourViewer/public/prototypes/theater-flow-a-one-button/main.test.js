// Tests of the one-button page: its real flow in a page without a picture.
import { afterEach, describe, expect, it, vi } from "vitest";

import * as pages from "../theater-flow-shared/page.test-helper.js";

vi.mock("../theater-flow-shared/fake-room.js", (actual) => pages.roomWithoutPicture(actual));
vi.mock("../theater-flow-shared/cast.js", () => pages.castWithoutPicture());

const { pass } = pages;
const open = (search) => pages.openPage(new URL("index.html", import.meta.url), () => import("./main.js"), search);
afterEach(pages.closePage);

/** From a character that is set to a take of about two seconds in review. */
async function act(page) {
  await page.press("Record");
  await pass(5);
  page.finger("down");
  await pass(0.7);
  page.finger("up");
  await pass(0.5);
}
async function keepOne(page) {
  await act(page);
  await page.press("Keep");
  await pass(1.5);
}

describe("the takes sheet", () => {
  it("deletes one take for a double tap, and brings every deleted one back", async () => {
    // Why this test matters: the list moves up after a delete, so a second tap
    // lands on the next take's bin; both takes must be there again in the end.
    const page = await open();
    await page.press("Place the stage", "King");
    await keepOne(page);
    await page.press("Next character", "King");
    await keepOne(page);
    await page.press("Takes");
    page.tap("Delete King, take 1");
    page.tap("Delete King, take 2");
    await pass(0.5);
    expect(page.has("Delete King, take 2")).toBe(true);
    await page.press("Delete King, take 2", "Undo", "Undo");
    expect([1, 2].map((n) => page.has(`Delete King, take ${n}`))).toEqual([true, true]);
  });

  it("shows a failed export only until the next step", async () => {
    // Why this test matters: an old failure hid the undo of a delete, and made
    // the review of the next take say that it was not saved.
    const page = await open("?fail=export");
    await page.press("Place the stage", "King");
    await keepOne(page);
    await page.press("Takes", "Export");
    await pass(1.5);
    const says = () => page.document.querySelector("#say b").textContent;
    expect(says()).toBe("Not exported");
    await page.press("Close", "Takes");
    expect(says()).toBe("");
    await page.press("Close");
    await act(page);
    expect(says()).toContain("King");
  });
});

describe("a retake", () => {
  it("begins where the dropped take was acted", async () => {
    // Why this test matters: a review looks at the figure from its front; a
    // retake from there is acted metres away and faces the other way.
    const page = await open();
    await page.press("Place the stage", "King");
    const mark = page.phone();
    await act(page);
    expect(page.phone().z).not.toBeCloseTo(mark.z, 1);
    await page.press("Retake");
    expect(page.phone()).toEqual(mark);
  });

  it("that is cut off leaves both takes to be brought back", async () => {
    // Why this test matters: a call in the middle of a retake must not cost
    // the take before it, nor what the retake had so far.
    const page = await open();
    await page.press("Place the stage", "King");
    await act(page);
    const length = () => page.document.querySelector("#say b").textContent;
    const first = length();
    await page.press("Retake", "Record");
    await pass(8);
    page.interrupt();
    expect(page.state()).toBe("recovering");
    const cutOff = length();
    await pass(0.5);
    await page.press("Undo");
    expect([page.state(), length()]).toEqual(["reviewing", first]);
    await page.press("Undo");
    expect([page.state(), length()]).toEqual(["recovering", cutOff]);
    await page.press("Discard", "Undo", "Undo", "Keep");
    await pass(1.5);
    expect(page.state()).toBe("kept");
  });
});

it("ends a take with a finger that rests, not with one that slides", async () => {
  // Why this test matters: a finger that looks around starts in the same area,
  // a take that ends without being meant to is lost acting, and a slide
  // that turns nothing leaves the other figures out of sight.
  const page = await open();
  await page.press("Place the stage", "King", "Record");
  await pass(3);
  const again = async () => {
    await page.press("Retake", "Record");
    await pass(3);
  };
  for (const { slid, turned, rested, holdS } of await pages.checkHold(page, [0.1, 0.5, 1.5], again)) {
    expect([slid, rested], `hold ${holdS} s`).toEqual(["recording", "reviewing"]);
    // 100 px, less the 40 that tell it from a hold, at the 0.005 radians each
    // of the room's own drag.
    expect(turned, `hold ${holdS} s`).toBeCloseTo(0.3);
  }
});

it("ends a take with Enter held on the stop button, like Space anywhere", async () => {
  // Why this test matters: the button says "Hold to stop" and can have the
  // focus; without Enter a person on a keyboard is stuck in the take. A short
  // press must not end it, as a short tap does not.
  const page = await open();
  await page.press("Place the stage", "King", "Record");
  await pass(3);
  const again = async () => {
    await page.press("Retake", "Record");
    await pass(3);
  };
  for (const [key, on] of [["Enter", "#stop"], [" ", "#stop"], [" ", "body"]]) {
    for (const { brief, held, holdS } of await pages.checkKey(page, key, on, [0.1, 0.5, 1.5], again)) {
      expect([brief, held], `"${key}" on ${on}, hold ${holdS} s`).toEqual(["recording", "reviewing"]);
    }
  }
  page.key("down", "Enter", "body");
  await pass(2);
  expect(page.state()).toBe("recording");
});
