// @ts-check
/**
 * Why this test matters: only a browser has a clipboard, a keyboard and a real
 * disk. A text that somebody pasted has to be there after a reload with those
 * who speak in it, and nobody who has none may be held up on the way into AR.
 *
 * AR is made up: see `theater-phone.js.md`.
 */
import { expect, test } from "@playwright/test";
import { handOn, replaceTheDevice } from "./theater-phone.js";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

const TEXT = "King: Who took my crown?\nAda (a pause): Not me.\n\nKing: Oh.";

for (const size of [
  { width: 412, height: 915 },
  { width: 800, height: 360 },
  { width: 360, height: 640 },
]) {
  test(`a text is pasted, brings somebody new, and is taken out, at ${size.width} x ${size.height}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize(size);
    await replaceTheDevice(page);
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/theater.html");
    const cast = page.locator("#cast-page");
    const names = cast.locator(".who .stands span");
    const entry = cast.locator(".entry");
    const paper = cast.locator("#cast-text");
    const done = cast.locator(".done");
    const sheet = cast.locator("dialog");
    const main = cast.locator(".main");
    /** The page leaves out a tap that comes at once after a change.
     * @param {Locator} it
     * @param {Locator} then */
    const tap = (it, then) =>
      expect(async () => {
        if (!(await then.isVisible())) await it.click({ timeout: 1000 });
        await expect(then).toBeVisible({ timeout: 700 });
      }).toPass({ timeout: 15_000 });
    /** Nothing lies outside of the screen or on something else, and a thumb
     *  meets every button. */
    const outOfReach = () =>
      cast.evaluate((root) => {
        const top = root.querySelector("dialog[open]") ?? root;
        const all = [...top.querySelectorAll("button, select, textarea")]
          .filter((one) => one.checkVisibility({ visibilityProperty: true }))
          .filter((one) => !one.closest(".standing"));
        return all
          .filter((one) => {
            const box = one.getBoundingClientRect();
            const middle = document.elementFromPoint(
              (box.left + box.right) / 2,
              one.id === "cast-text" ? box.top + 9 : (box.top + box.bottom) / 2,
            );
            return (
              Math.min(box.width, box.height) < 43.5 ||
              box.left < 0 ||
              box.top < 0 ||
              box.right > innerWidth ||
              box.bottom > innerHeight ||
              !(one.contains(middle) || /** @type {any} */ (one).disabled)
            );
          })
          .map((one) => one.outerHTML.slice(0, 80));
      });
    /** The browser takes no finger for a moment after it has pasted. */
    const expectInReach = () => expect.poll(outOfReach).toEqual([]);

    await tap(page.locator("#begin"), cast);
    await expectInReach();
    await expect(entry).toContainText("Write or paste a text");
    await tap(entry, paper);
    await expectInReach();

    // The prompt for an app outside, and its answer.
    await expect(async () => {
      await cast.locator(".copy-prompt").click({ timeout: 1000 });
      await expect(cast.locator(".script-state")).toContainText("Copied", {
        timeout: 700,
      });
    }).toPass({ timeout: 15_000 });
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    expect(await copied()).toContain("Name: words");
    await page.evaluate((text) => navigator.clipboard.writeText(text), TEXT);
    await expect(done).toHaveText("Paste");
    await expect(async () => {
      const paste = cast.getByRole("button", { name: "Paste", exact: true });
      if (await paste.isVisible()) await paste.click({ timeout: 1000 });
      await expect(paper).toHaveValue(TEXT, { timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await expect(cast.locator(".script-state")).toContainText(
      "Ada is new here.",
    );
    await expectInReach();

    // What is typed stays where it is under the caret.
    await paper.press("ControlOrMeta+End");
    const place = await paper.boundingBox();
    await paper.pressSequentially("\nBob: Me!");
    expect(await paper.boundingBox()).toEqual(place);
    await expect(cast.locator(".script-state")).toContainText("Ada and Bob");

    // A reload in the middle of it.
    await page.goBack();
    await expect(entry).toContainText("Not used yet");
    await expect(cast.locator("footer .said")).toContainText("The text waits");
    await page.reload();
    await tap(page.locator("#card-cast"), cast);
    await tap(entry, paper);
    await expect(paper).toHaveValue(`${TEXT}\nBob: Me!`);

    await tap(done, sheet);
    await expectInReach();
    await sheet.getByLabel("Bob").selectOption({ label: "Bob is new" });
    await tap(sheet.getByRole("button", { name: "Use the text" }), main);
    await expect(names).toHaveText(["King", "Ada", "Bob"]);
    await expect(entry).toContainText("4 lines");
    await expectInReach();
    const undo = cast.locator('[data-does="undo"]');
    await expect(async () => {
      if ((await names.count()) > 0) await undo.click({ timeout: 1000 });
      await expect(names).toHaveCount(0, { timeout: 700 });
    }).toPass({ timeout: 15_000 });
    await expect(entry).toContainText("Write or paste a text");
    const redo = cast.locator('[data-does="redo"]');
    await expect(async () => {
      if ((await names.count()) === 0) await redo.click({ timeout: 1000 });
      await expect(names).toHaveCount(3, { timeout: 700 });
    }).toPass({ timeout: 15_000 });

    await page.goBack();
    await expect(page.locator("#start-page")).toBeVisible();
    await page.reload();
    await tap(page.locator("#card-cast"), cast);
    await expect(names).toHaveText(["King", "Ada", "Bob"]);
    await expect(entry).toContainText("King: Who took my crown?");

    // Without the text the play is as it was.
    await tap(entry, paper);
    await expect(async () => {
      if ((await paper.inputValue()) !== "") {
        await cast.locator(".take-out").click({ timeout: 1000 });
      }
      await expect(paper).toHaveValue("", { timeout: 700 });
    }).toPass({ timeout: 15_000 });
    await tap(cast.locator('[data-does="back"]'), main);
    await expect(names).toHaveText(["King", "Ada", "Bob"]);

    const { isIn, tap: tapInAr } = handOn(page);
    await expect(async () => {
      if (await main.isVisible()) await main.click({ timeout: 1000 });
      await isIn("placing", 2000);
    }).toPass({ timeout: 15_000 });
    await tapInAr("Put the stage here", "choosing");
    await tapInAr("Add the King", "ready");
    expect(errors).toEqual([]);
  });
}
