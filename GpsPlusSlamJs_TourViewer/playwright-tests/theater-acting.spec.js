// @ts-check
/**
 * Why this test matters: the text, a real recorder, a real decoder and a real
 * layout meet only here. Whoever acts the second figure has to hear the first
 * one when its line comes, see the text run along, and find all of it on the
 * disk afterwards, also what an undo took back.
 *
 * AR and the voice are made up: see `theater-phone.js.md`.
 */
import { expect, test } from "@playwright/test";
import {
  areApart,
  handOn,
  replaceTheDevice,
  voicesPlayed,
} from "./theater-phone.js";
import { onEveryScreen } from "./every-screen.js";

/** @typedef {import("@playwright/test").Locator} Locator */

const TEXT = [
  "King: Who took my crown?",
  "Jester: Not me.",
  "King: Then who was it?",
  "Jester: The squirrel, up there.",
].join("\n");

/** Upright, small and sideways. */
const SCREENS = [
  { width: 412, height: 915 },
  { width: 360, height: 640 },
  { width: 800, height: 360 },
];

test("two characters are acted with a text, the second one hears the first, and all of it can be reached on every screen", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SCREENS[0]);
  await replaceTheDevice(page);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const words = page.locator(".dock p");
  const thumb = page.locator(".thumb");
  const now = page.locator(".play-text .now");
  const { button, isIn, until, tap } = handOn(page);
  /** The page leaves out a tap that comes at once after a change.
   * @param {Locator} it
   * @param {Locator} then */
  const open = (it, then) =>
    expect(async () => {
      if (!(await then.isVisible())) await it.click({ timeout: 1000 });
      await expect(then).toBeVisible({ timeout: 700 });
    }).toPass({ timeout: 15_000 });
  /** Each of these can be tapped on every screen: a trial click waits until
   *  nothing covers it, and does not press it.
   * @param {Locator[]} all */
  const canBeTapped = async (...all) => {
    await onEveryScreen(page, SCREENS, async () => {
      for (const one of all) await one.click({ trial: true, timeout: 5000 });
    });
    await page.setViewportSize(SCREENS[0]);
  };
  /** Into the recording of a character, from the strip.
   * @param {string} name */
  const record = async (name) => {
    const lane = page.locator(".strip").getByRole("button", { name });
    await until(() => lane.first().click({ timeout: 1000 }), "ready");
    await expect(words).toContainText("The text runs along");
    await tap(`Record the ${name}`, "countdown");
    await expect(now).toContainText("Who took my crown?");
    await isIn("recording", 15_000);
  };
  /** The own line comes, is spoken for a while and is over.
   * @param {string} line
   * @param {string} button */
  const say = async (line, button = "Done") => {
    await expect(now).toContainText(line, { timeout: 15_000 });
    await expect(thumb).toHaveAttribute("data-is", "said");
    const second = page.locator(".taping span");
    const at = await second.textContent();
    await expect(second).not.toHaveText(at ?? "", { timeout: 5000 });
    if (button !== "Done") {
      await page.getByRole("button", { name: button }).click();
      return;
    }
    // A tap at once after the line came is left out: a person taps again.
    const mine = now.filter({ hasText: line });
    await expect(async () => {
      if ((await mine.count()) > 0) await thumb.click({ timeout: 1000 });
      await expect(mine).toHaveCount(0, { timeout: 700 });
    }).toPass({ timeout: 15_000 });
  };

  await page.goto("/theater.html");
  const cast = page.locator("#cast-page");
  const paper = cast.locator("#cast-text");
  await open(page.locator("#begin"), cast);
  await open(cast.locator(".entry"), paper);
  await paper.fill(TEXT);
  await open(cast.locator(".done"), cast.locator(".main"));
  const main = cast.locator(".main");
  await until(() => main.click({ timeout: 1000 }), "placing");
  await tap("Put the stage here", "choosing");

  // The first one is alone: nobody has a voice yet.
  await record("King");
  await onEveryScreen(page, SCREENS, async (size) => {
    const boxes = [".play-text", ".aside", ".thumb"].map((part) =>
      page.locator(part).boundingBox(),
    );
    const parts = (await Promise.all(boxes)).map((box) => {
      if (box === null) throw new Error("a part of the page is missing");
      const { x, y, width, height } = box;
      return { left: x, top: y, right: x + width, bottom: y + height };
    });
    for (const [i, a] of parts.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0);
      expect(a.top).toBeGreaterThanOrEqual(0);
      expect(a.right).toBeLessThanOrEqual(size.width);
      expect(a.bottom).toBeLessThanOrEqual(size.height);
      for (const b of parts.slice(i + 1)) expect(areApart(a, b)).toBe(true);
    }
    for (const name of ["Say it again", "Stop"]) {
      const box = await button(name).boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThan(43.5);
    }
  });
  await canBeTapped(button("Say it again"), button("Stop"));
  await say("Who took my crown?");
  await expect(thumb).toHaveText(/Listen to the Jester|You are next/);
  await say("Then who was it?");
  // The rest of the text is over by itself.
  await isIn("reviewing", 20_000);
  await canBeTapped(button("Keep"));
  await tap("Keep", "kept");
  await canBeTapped(button("Next character"));
  await tap("Next character", "choosing");

  // The second one hears him when his line comes, and says one line twice.
  await record("Jester");
  await expect(thumb).toHaveText(/Cut in/);
  await expect.poll(() => voicesPlayed(page)).toBeGreaterThan(0);
  await say("Not me.", "Say it again");
  // His line is not heard again: the own one begins anew at once.
  await say("Not me.");
  await say("The squirrel, up there.");
  await isIn("reviewing", 20_000);
  await expect(words).toContainText("The Jester's take");
  await expect(words).not.toContainText("lines are in it");
  await tap("Keep", "kept");

  const blocks = page.locator(".strip .block");
  /** Where each begins and how long it is, as parts of the longest one: how
   *  much of the strip is empty is another matter. */
  const places = () =>
    blocks.evaluateAll((all) => {
      const boxes = all.map((one) => one.getBoundingClientRect());
      const px = Math.max(...boxes.map(({ width }) => width));
      const left = Math.min(...boxes.map((box) => box.left));
      return boxes.flatMap((box) => [(box.left - left) / px, box.width / px]);
    });
  await canBeTapped(button("Another take"));
  await tap("Another take", "choosing");
  await expect(blocks).toHaveCount(2);
  // One undo takes back the take and the new times of the other one.
  await expect(async () => {
    const undo = page.getByRole("button", { name: /^Undo/ }).first();
    if ((await blocks.count()) > 1) await undo.click({ timeout: 1000 });
    await expect(blocks).toHaveCount(1, { timeout: 700 });
  }).toPass({ timeout: 15_000 });
  await expect(async () => {
    const redo = page.getByRole("button", { name: /^Redo/ }).first();
    if ((await blocks.count()) < 2) await redo.click({ timeout: 1000 });
    await expect(blocks).toHaveCount(2, { timeout: 700 });
  }).toPass({ timeout: 15_000 });
  // The strip may be laid out a moment after its blocks are there.
  let before = await places();
  await expect(async () => {
    before = await places();
    expect(before.every(Number.isFinite)).toBe(true);
  }).toPass({ timeout: 5000 });

  await page.reload();
  await expect(page.locator("#status")).toHaveText("The scene has 2 takes.");
  await button("Start AR").click();
  await isIn("placing");
  // The blocks are there before the strip is seen: only the step tells that
  // the tap was taken.
  await tap("Put the stage here", "takes");
  await expect(blocks).toHaveCount(2);
  // Within a part of a pixel, which a rounded number would tell apart.
  await expect(async () => {
    const after = await places();
    expect(after).toHaveLength(before.length);
    for (const [i, part] of after.entries()) {
      expect(Math.abs(part - (before[i] ?? NaN))).toBeLessThan(0.005);
    }
  }).toPass({ timeout: 5000 });
  expect(errors).toEqual([]);
});
