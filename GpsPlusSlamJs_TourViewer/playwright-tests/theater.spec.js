// @ts-check
/**
 * Why this test matters: a recorder that gives real bytes, a real disk that
 * is written while a page goes, and a decoder that has to read a voice with
 * no end are the parts that a unit test can only pretend. Together they
 * decide whether a take is still there after the page is gone in the middle
 * of it.
 *
 * A reload is no crash: the page is told that it goes (`pagehide`) and ends the
 * take. What is left of a page that is not told is tested over a disk in
 * memory, in `src/theater/theater-director.test.ts`.
 *
 * AR and the voice are made up: see `theater-phone.js.md`.
 */
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { handOn, replaceTheDevice, voicesPlayed } from "./theater-phone.js";

test("a take is still there after the page was gone in the middle of it, and is played, kept and saved @pr", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await replaceTheDevice(page);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The page asks before it goes in the middle of a take.
  page.on("dialog", (dialog) => void dialog.accept());
  const status = page.locator("#status");
  const words = page.locator(".dock p");
  const { button, isIn, tap } = handOn(page);

  await page.goto("/theater.html");
  await expect(status).toHaveText("Nothing is recorded yet.");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await tap("Add the King", "ready");
  await expect(button("Record the King")).toBeInViewport({ ratio: 1 });
  await tap("Record the King", "countdown");
  await expect(page.locator(".count")).toContainText("You are the King.");
  await isIn("recording", 15_000);
  await expect(page.locator(".rec")).toHaveText(/^King 0:(0[3-9]|[1-5]\d)$/, {
    timeout: 15_000,
  });

  await page.reload();
  await expect(status).toContainText("1 take waits for your decision.");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "recovering");
  await expect(words).toHaveText(
    /^The King's take of 0:(0[2-9]|[1-5]\d) waits for your decision\.$/,
  );
  await tap("Watch it", "reviewing");
  // The voice is read and plays, though its file has no proper end.
  await expect(button("Pause")).toBeVisible();
  await expect(page.locator(".head b")).toHaveText(/^0:(0[2-9]|[1-5]\d)$/, {
    timeout: 15_000,
  });
  await expect(words).toContainText("Not kept yet.");
  await expect(words).not.toContainText("cannot");
  await tap("Keep", "kept");
  await expect(words).toContainText("The King's take is saved.");

  await page.reload();
  await expect(status).toHaveText("The scene has 1 take.");
  await page.getByText("Files", { exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button("Save the recordings").click(),
  ]);
  expect(file.suggestedFilename()).toMatch(
    /^\d{4}-\d\d-\d\d-\d{4}-theater-.*\.zip$/,
  );
  await expect(status).toContainText("Saved as");
  // The names in a zip are plain text.
  const zip = (await readFile(await file.path())).toString("latin1");
  for (const name of [
    "scene.json",
    "log.json",
    "take-start.json",
    "voice-0.webm",
  ]) {
    expect(zip).toContain(name);
  }
  expect(errors).toEqual([]);
});

// Why this test matters: one person plays all parts one after the other. The
// second voice can only answer the first if that one plays while the second
// is recorded, from real files and through the browser's own sound.
test("a second character is recorded while the first one plays, both are kept, and deleted with the scene", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await replaceTheDevice(page);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const status = page.locator("#status");
  const words = page.locator(".dock p");
  const { button, isIn, tap, act, hold } = handOn(page);

  await page.goto("/theater.html");
  await expect(status).toHaveText("Nothing is recorded yet.");
  await button("Start AR").click();
  await isIn("placing");
  await tap("Put the stage here", "choosing");
  await tap("Add the King", "ready");
  await act("King");
  // Nobody plays along with the first one.
  expect(await voicesPlayed(page)).toBe(0);
  await hold();
  await tap("Keep", "kept");

  await tap("Next character", "choosing");
  await tap("Add the Squirrel", "ready");
  await expect(words).toHaveText(
    "From 0:00, while the King plays. Tap a figure to move it.",
  );
  const before = await voicesPlayed(page);
  await tap("Record the Squirrel", "countdown");
  await expect(page.locator(".count")).toContainText(
    "The Squirrel will stand in front of your phone.",
  );
  await isIn("recording", 15_000);
  // He leads up to the take. A page that hung counts anew, and he with it.
  const along = await voicesPlayed(page);
  expect(along).toBeGreaterThan(before);
  await expect(page.locator(".rec")).toHaveText(/^Squirrel 0:0[1-9]$/, {
    timeout: 15_000,
  });
  await hold();
  // A bench was seen below it: nothing is said of the floor.
  await expect(words).toContainText("The Squirrel's take");
  await expect(words).not.toContainText("floor");
  await expect
    .poll(() => voicesPlayed(page), { timeout: 15_000 })
    .toBe(along + 2);
  await tap("Keep", "kept");
  await expect(words).toContainText("The Squirrel's take is saved.");

  await page.reload();
  await expect(status).toHaveText("The scene has 2 takes.");
  await page.getByText("Files", { exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button("Save the recordings").click(),
  ]);
  const zip = (await readFile(await file.path())).toString("latin1");
  const voices = zip.match(/[0-9a-z]{9}-[0-9a-z]{4}\/voice-0\.webm/g) ?? [];
  expect(new Set(voices).size).toBe(2);

  // Nothing of them is left on the disk once the person says so.
  // The page leaves out a tap that comes at once after a change, as after
  // it was opened: a person taps again, too.
  const question = page.locator("#question");
  await expect(async () => {
    if (!(await question.isVisible())) {
      await button("Delete the scene").click({ timeout: 1000 });
    }
    await expect(question).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(question).toContainText("the whole scene: 2 takes of the scene");
  await expect(async () => {
    if (await question.isVisible()) {
      await button("Delete for good").click({ timeout: 1000 });
    }
    await expect(question).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(status).toHaveText("The scene is deleted.");
  await page.reload();
  await expect(status).toHaveText("Nothing is recorded yet.");
  const names = await page.evaluate(async () => {
    /** @type {string[]} */
    const found = [];
    /** @param {FileSystemDirectoryHandle} folder */
    const look = async (folder) => {
      for await (const [name, handle] of folder.entries()) {
        found.push(name);
        if (handle.kind === "directory") await look(handle);
      }
    };
    await look(await navigator.storage.getDirectory());
    return found;
  });
  expect(names).toContain("scene.json");
  expect(names.filter((name) => /voice|pose|take|deleted/.test(name))).toEqual(
    [],
  );
  expect(errors).toEqual([]);
});
