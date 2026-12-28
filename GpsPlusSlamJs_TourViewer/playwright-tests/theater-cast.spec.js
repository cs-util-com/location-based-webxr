// @ts-check
/**
 * Why this test matters: only a browser decodes a picture, keeps it on a real
 * disk, reads a character of the maker's library and draws the figure. A play
 * that a person put together has to be there after a reload, and in AR.
 *
 * The pictures are drawn here. AR is made up: see `theater-phone.js.md`.
 */
import { expect, test } from "@playwright/test";
import { drawTwoRows } from "./character-sheet.js";
import { handOn, replaceTheDevice } from "./theater-phone.js";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

/** A person before a wall of this colour, or cut out; as a PNG.
 * @param {Page} page
 * @param {string | null} wall */
async function picture(page, wall) {
  const url = await page.evaluate((colour) => {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 600;
    const pen = /** @type {CanvasRenderingContext2D} */ (
      canvas.getContext("2d")
    );
    if (colour !== null) {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 300, 600);
    }
    pen.fillStyle = "#7a4fa0";
    pen.fillRect(130, 170, 40, 70);
    pen.fillRect(60, 235, 180, 340);
    pen.beginPath();
    pen.ellipse(150, 110, 65, 80, 0, 0, 7);
    pen.fill();
    return canvas.toDataURL("image/png");
  }, wall);
  const buffer = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  return { name: "picture.png", mimeType: "image/png", buffer };
}

/** Saves somebody as the character maker does. Runs in the page. */
async function saveCharacter() {
  const [{ createCharacterLibrary }, { opfsLibraryStore }] = await Promise.all([
    import(/* @vite-ignore */ "/src/characters/character-library.ts"),
    import(/* @vite-ignore */ "/src/characters/opfs-library-store.ts"),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  pen.fillStyle = "#3f8f86";
  for (const k of [0, 1, 2, 3]) {
    const middle = k * 512 + 256;
    pen.fillRect(middle - 110, 470, 220, 513);
    pen.fillRect(middle - 40, 420, 80, 60);
    pen.beginPath();
    pen.ellipse(middle, 235, 150, 194, 0, 0, 7);
    pen.fill();
  }
  const blob = await new Promise((done) => canvas.toBlob(done));
  const library = createCharacterLibrary(await opfsLibraryStore());
  const request = { steady: false, describedAs: "", frames: blob, image: blob };
  await library.save({ ...request, name: "Fox" });
}

for (const size of [
  { width: 412, height: 915 },
  { width: 800, height: 360 },
  { width: 360, height: 640 },
]) {
  test(`a play is put together, is there after a reload, and is acted, at ${size.width} x ${size.height}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await replaceTheDevice(page);
    /** @type {string[]} */
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/theater.html");
    await page.evaluate(saveCharacter);
    const cast = page.locator("#cast-page");
    const main = cast.locator(".main");
    const names = cast.locator(".who .stands span");
    const sheet = cast.locator("dialog");
    const large = cast.locator(".large");
    const back = cast.locator('[data-does="back"]');
    const undo = cast.locator('[data-does="undo"]');
    const metres = cast.locator("output");
    /** The page leaves out a tap that comes at once after a change.
     * @param {Locator} it
     * @param {Locator} then */
    const tap = (it, then) =>
      expect(async () => {
        if (!(await then.isVisible())) await it.click({ timeout: 1000 });
        await expect(then).toBeVisible({ timeout: 700 });
      }).toPass({ timeout: 15_000 });
    /** Nothing lies outside of the screen, and a thumb meets every button. */
    const expectInReach = async () => {
      const wrong = await cast.evaluate((root) =>
        [...root.querySelectorAll("button, a, input")]
          .filter((one) => one.checkVisibility())
          // These scroll.
          .filter((one) => !one.closest(".standing, .panel, dialog"))
          .map((one) => ({ one, box: one.getBoundingClientRect() }))
          .filter(
            ({ box }) =>
              Math.min(box.width, box.height) < 43.5 ||
              box.left < 0 ||
              box.top < 0 ||
              box.right > innerWidth ||
              box.bottom > innerHeight,
          )
          .map(({ one }) => one.outerHTML.slice(0, 80)),
      );
      expect(wrong).toEqual([]);
    };
    /** Gives the one that was picked a name and puts it on the stage.
     * @param {string} name
     * @param {boolean} [isKnown] it has that name already */
    const add = async (name, isKnown = false) => {
      const field = cast.locator("#cast-name");
      await expect(field).toBeVisible({ timeout: 15_000 });
      if (!isKnown) await field.fill(name);
      await expect(field).toHaveValue(name);
      await tap(cast.getByRole("button", { name: "Put on the stage" }), large);
      await expect(sheet).toBeHidden();
      await expectInReach();
    };

    await tap(page.locator("#begin"), cast);
    await expect(main).toHaveText("Add somebody");
    await expectInReach();

    // A picture with its wall, which goes by one tap.
    await tap(main, sheet);
    await cast.locator("#cast-file").setInputFiles(await picture(page, "#fff"));
    await add("Ada");
    const cut = cast.getByRole("button", { name: "Take the background away" });
    await expect(cut).toBeVisible();
    await expect(async () => {
      if (await cut.isVisible()) await cut.click({ timeout: 1000 });
      await expect(cut).toBeHidden({ timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    await expect(cast.getByRole("tab", { name: "Head" })).toBeVisible();

    // Another height, and back.
    await cast.getByRole("tab", { name: "Height" }).click();
    await cast.locator(".slider").fill("1.2");
    await expect(metres).toHaveText("1.20\u00a0m");
    await expect(undo).toHaveAttribute("aria-label", "Undo the height of Ada");
    await expect(async () => {
      const label = await undo.getAttribute("aria-label");
      if (label?.includes("height")) await undo.click({ timeout: 1000 });
      await expect(metres).toHaveText("1.70\u00a0m", { timeout: 700 });
    }).toPass({ timeout: 15_000 });
    await tap(back, main);
    await expect(names).toHaveText(["Ada"]);

    // One of the character maker, and one who does not stay.
    const more = cast.getByRole("button", { name: "Add somebody" });
    await tap(more, sheet);
    await tap(
      cast.locator(".choice", { hasText: "Fox" }),
      cast.locator("#cast-name"),
    );
    await add("Fox", true);
    await tap(back, main);
    await tap(more, sheet);
    await cast.locator("#cast-file").setInputFiles(await picture(page, null));
    await add("Bea");
    await tap(cast.getByRole("button", { name: "Remove Bea" }), main);
    await expect(names).toHaveText(["Ada", "Fox"]);
    await expectInReach();
    // Both are as tall as a person.
    await expect(async () => {
      const [a = 0, b = 99] = await cast
        .locator(".who img")
        .evaluateAll((all) => all.map((one) => one.clientHeight));
      expect(Math.abs(a - b)).toBeLessThan(3);
      expect(a).toBeGreaterThan(90);
    }).toPass({ timeout: 5000 });

    // The gesture closes the page, and the play stays.
    await page.goBack();
    await expect(page.locator("#start-page")).toBeVisible();
    await page.reload();
    await expect(page.locator("#card-cast")).toContainText("Ada and Fox");
    await tap(page.locator("#card-cast"), cast);
    await expect(names).toHaveText(["Ada", "Fox"]);

    const { isIn, tap: tapInAr } = handOn(page);
    await expect(main).toHaveText("Act it");
    await expect(async () => {
      if (await main.isVisible()) await main.click({ timeout: 1000 });
      await isIn("placing", 2000);
    }).toPass({ timeout: 15_000 });
    await tapInAr("Put the stage here", "choosing");
    await tapInAr("Add Ada", "ready");
    await tapInAr("Record Ada", "countdown");
    await expect(page.locator(".count")).toContainText(
      "You are Ada. Ada will stand where you are.",
    );
    expect(errors).toEqual([]);
  });
}

// Why this test matters: the cut runs in a Worker that this page starts by
// itself, and only a browser shows that the built page finds it.
test("a sheet of poses is one figure, or the whole picture when asked", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await replaceTheDevice(page);
  await page.goto("/theater.html");
  const cast = page.locator("#cast-page");
  // The page leaves out a tap that comes at once after a change.
  await expect(async () => {
    if (await cast.isHidden()) {
      await page.locator("#begin").click({ timeout: 1000 });
    }
    await cast.locator(".main").click({ timeout: 1000 });
    await expect(cast.locator("dialog")).toBeVisible({ timeout: 700 });
  }).toPass({ timeout: 15_000 });
  const data = await page.evaluate(drawTwoRows);
  await cast.locator("#cast-file").setInputFiles({
    ...{ name: "sheet.png", mimeType: "image/png" },
    buffer: Buffer.from(data ?? "", "base64"),
  });
  const cut = cast.locator("form .cut-from");
  await expect(cut).toContainText("Cut from a sheet of 8 poses.", {
    timeout: 20_000,
  });
  await cast.locator("#cast-name").fill("Ada");
  const figure = cast.locator(".panel .cut-from");
  await expect(async () => {
    await cast
      .getByRole("button", { name: "Put on the stage" })
      .click({ timeout: 1000 });
    await expect(figure).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  // It is cut out: there is no background to be taken away.
  await expect(cast.locator(".notice")).toBeHidden();
  await expect(async () => {
    if (await figure.isVisible()) {
      await figure.getByRole("button").click({ timeout: 1000 });
    }
    await expect(cast.locator(".notice")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15_000 });
  await expect(figure).toBeHidden();
});
