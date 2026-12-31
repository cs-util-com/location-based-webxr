// @ts-check
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import {
  drawSheet,
  drawSixteen,
  drawTwoRows,
  keepCharacter,
  makeCharacter,
} from "./character-sheet.js";

/**
 * Why these tests matter: characters are made on one page
 * (`theater-skeleton.html`), and `characters.html` only leads there. Whoever
 * saved the old link must arrive with what stood in it, and find what they
 * made before. What a character's file holds of its sheet is seen only where
 * the cut worker, the private file system and a canvas that writes a PNG meet.
 *
 * How the points, the drawings and the saves of that page behave is in
 * `theater-skeleton.spec.js`, the page over the Tour Editor in
 * `editor3d-characters.spec.js`.
 */

/** @typedef {import("@playwright/test").Page} Page */

/** @param {Page} page */
const isThere = (page) =>
  expect(page.locator("body:not([data-busy])")).toBeVisible({
    timeout: 60_000,
  });

/** Opens a sheet that `draw` paints, and waits until it is a character.
 *  @param {Page} page @param {() => string | undefined} draw */
async function bring(page, draw) {
  const b64 = String(await page.evaluate(draw));
  await page.locator("#file").setInputFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 40_000,
  });
  await isThere(page);
}

/** The file of the only character. @param {Page} page */
async function saveAsFile(page) {
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as file" }).click(),
  ]);
  await page.locator("#one .close").click();
  await page.locator("#who .close").click();
  return readFile(await download.path());
}

/** Leaves a drawing out, or takes it in. @param {Page} page
 *  @param {number} index @param {string} deed @param {string} after */
async function mark(page, index, deed, after) {
  const all = page.getByRole("button", { name: "Show everything" });
  if (await all.isVisible()) await all.click();
  const { x, y } = await page.evaluate(
    (i) => /** @type {any} */ (window).__skeleton.drawingAt(i),
    index,
  );
  await page.mouse.click(x, y);
  await page.getByRole("button", { name: deed, exact: true }).click();
  await expect(
    page.getByRole("button", { name: after, exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  await page.locator("#drawing .close").click();
}

/**
 * What the picture of a character file shows: its size, which of its 512 x
 * 1024 cells hold a figure, row by row, and the chunks of the file. The
 * packed pixels go with it, to compare two files by.
 * @param {import("@playwright/test").Page} page @param {Buffer} file
 */
async function lookAt(page, file) {
  const types = [];
  const packed = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    if (type === "IDAT") packed.push(file.subarray(at + 8, at + 8 + length));
    if (types.at(-1) !== type) types.push(type);
    at += 12 + length;
  }
  const shown = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const { width, height } = picture;
    const c = new OffscreenCanvas(width, height);
    const x = /** @type {OffscreenCanvasRenderingContext2D} */ (
      c.getContext("2d")
    );
    x.drawImage(picture, 0, 0);
    const figures = [];
    for (let top = 0; top < height; top += 1024) {
      for (let left = 0; left < width; left += 512) {
        const { data } = x.getImageData(left, top, 512, 1024);
        const solid = data.filter((v, i) => i % 4 === 3 && v > 200).length;
        figures.push(solid > 5000);
      }
    }
    return { size: [width, height], figures };
  }, file.toString("base64"));
  return { ...shown, types, packed: Buffer.concat(packed) };
}

test.describe("the old address of the character maker", () => {
  // Why: a tour's author has it as a bookmark, with what stood behind it.
  test("leads to the page of now, with its query and section, and Back goes past it", async ({
    page,
  }) => {
    await page.goto("/legal.html?here");
    await page.goto("/check.html");
    await page.goto("/characters.html?start=new&in=editor#drawings");
    await expect(page).toHaveURL(
      /\/theater-skeleton\.html\?start=new&in=editor#drawings$/,
    );
    await expect(page.locator("#new")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/check\.html$/);
  });

  test("shows a link where no script runs", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${baseURL}/characters.html`);
    await expect(page.getByTestId("maker-moved")).toHaveAttribute(
      "href",
      "./theater-skeleton.html",
    );
    await expect(page.getByTestId("maker-moved")).toBeVisible();
    await context.close();
  });

  // Why: the characters and the words were kept by another page. They are
  // hours of somebody's work, and no copy of them is anywhere else.
  test("finds the characters and the description that a browser has", async ({
    page,
  }) => {
    await page.goto("/check.html");
    await keepCharacter(page, "Ranger Rita");
    await page.evaluate(() =>
      localStorage.setItem(
        "characters:maker-draft",
        JSON.stringify({ step: 1, desc: "a fox with a hat", savedId: "" }),
      ),
    );
    await page.goto("/characters.html");
    await expect(page.locator("#figure")).toHaveText("Ranger Rita", {
      timeout: 60_000,
    });
    await page.locator("#figure").click();
    await expect(page.locator("#saved")).toContainText("Ranger Rita");
    await page.getByRole("button", { name: "New character" }).click();
    await expect(page.locator("#description")).toHaveValue("a fox with a hat");
  });
});

// Why: who asks for a new one and gets the last one sees no way to begin, and
// corrects the wrong figure. All that a beginner needs has to be on a phone.
test("start=new begins with a new character, not with the newest", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/check.html");
  await keepCharacter(page, "Ranger Rita");
  await page.goto("/theater-skeleton.html?start=new");
  const sheet = page.locator("#new");
  await expect(sheet).toBeVisible();
  await isThere(page);
  await expect(page.locator("#figure")).not.toHaveText("Ranger Rita");

  // A prompt that describes nobody is not copied.
  await sheet.getByRole("button", { name: "Copy the prompt" }).click();
  await expect(sheet.locator("#no-words")).toBeVisible();
  await sheet.getByText("Need an idea?").click();
  await expect
    .poll(() =>
      sheet
        .locator("button:visible, summary:visible, label:has(input):visible")
        .evaluateAll((all) =>
          all
            .map((one) => one.getBoundingClientRect())
            .filter(({ width, height }) => width < 44 || height < 44),
        ),
    )
    .toEqual([]);
  await sheet.getByRole("button", { name: /lighthouse keeper/ }).click();
  await expect(sheet.locator("#description")).toHaveValue(/lighthouse keeper/);
  await expect(sheet.locator("#no-words")).toBeHidden();
  expect(await sheet.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(
    0,
  );

  // The finished picture is brought from this very sheet.
  const chooser = page.waitForEvent("filechooser");
  await sheet
    .getByRole("button", { name: "Open the finished picture" })
    .click();
  await (
    await chooser
  ).setFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(String(await page.evaluate(drawSheet)), "base64"),
  });
  await expect(sheet).toBeHidden();
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 40_000,
  });
});

// Why: the page reports its errors, so a report can leave the device: the
// sentence may promise only that the prompt itself is not sent. The privacy
// page beside it says what a report holds, and the switch turns them off.
test("the prompt is said not to be sent, beside the privacy page and the switch", async ({
  page,
}) => {
  await page.goto("/theater-skeleton.html?start=new");
  const sheet = page.locator("#new");
  await expect(sheet).toContainText(
    "This page does not send your prompt anywhere: you copy it and paste it yourself.",
  );
  await expect(sheet).not.toContainText("sends nothing anywhere");
  await expect(sheet.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "href",
    "/legal/#privacy",
  );
  await expect(
    sheet.getByRole("checkbox", { name: "Send error reports" }),
  ).toBeVisible();
});

// Why: a file is how a character gets onto another device, and a chat app may
// have taken its ending away. The import goes by the bytes.
test("a character's file is taken in on another device, also without its ending", async ({
  page,
  browser,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isThere(page);
  await makeCharacter(page, page, "Ranger Rita");
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "More for Ranger Rita" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as file" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Ranger Rita.*\.png$/);
  const other = await browser.newContext();
  const there = await other.newPage();
  await there.goto("/theater-skeleton.html");
  await isThere(there);
  await there.locator("#file").setInputFiles(await download.path());
  await expect(there.getByText("Imported Ranger Rita onto")).toBeVisible({
    timeout: 20_000,
  });
  await other.close();
});

// Why: only the page joins the worker's lower row, what a person left out and
// the private file system. A back that is lost on this way is missed much
// later, when somebody turns round in a play.
test("a sheet of two rows without one drawing is kept whole, also as a file", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isThere(page);
  await bring(page, drawTwoRows);
  await expect(page.locator(".drawing-name")).toHaveCount(8);
  await mark(page, 5, "Leave it out", "Take it in again");
  const file = await saveAsFile(page);
  // Whoever opens the file as a picture sees both rows.
  const seen = await lookAt(page, file);
  expect(seen.size).toEqual([2048, 2048]);
  expect(seen.figures).toEqual([
    ...[true, true, true, true],
    ...[true, false, true, true],
  ]);
  expect(seen.types).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator("#who .close").click();
  await page.locator("#file").setInputFiles({
    name: "two-rows.png",
    mimeType: "image/png",
    buffer: file,
  });
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 40_000,
  });
  await isThere(page);
  // The one that was deleted is off the device when its Undo is gone.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const root = await navigator.storage.getDirectory();
          const all = await root.getDirectoryHandle("characters");
          let count = 0;
          for await (const _ of /** @type {any} */ (all).keys()) count++;
          return count;
        }),
      { timeout: 20_000 },
    )
    .toBe(1);
  // A soft edge is rounded once and not again each time it is handed on.
  const again = await lookAt(page, await saveAsFile(page));
  expect(again.packed.equals(seen.packed)).toBe(true);
  const stored = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const all = await root.getDirectoryHandle("characters");
    for await (const id of /** @type {any} */ (all).keys()) {
      const folder = await all.getDirectoryHandle(id);
      /** @param {string} name */
      const read = async (name) => (await folder.getFileHandle(name)).getFile();
      const { bottomRow } = JSON.parse(
        await (await read("character.json")).text(),
      );
      const sizes = [];
      const solid = [];
      for (const name of ["frames.png", "bottom.png"]) {
        const picture = await createImageBitmap(await read(name));
        sizes.push([picture.width, picture.height]);
        const c = document.createElement("canvas");
        c.width = picture.width;
        c.height = picture.height;
        const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
        x.drawImage(picture, 0, 0);
        for (let k = 0; k < 4; k++) {
          const { data } = x.getImageData(k * 512, 0, 512, 1024);
          solid.push(data.some((v, i) => i % 4 === 3 && v > 200));
        }
      }
      return { bottomRow, sizes, solid };
    }
    return null;
  });
  expect(stored?.sizes).toEqual([
    [2048, 1024],
    [2048, 1024],
  ]);
  expect(stored?.bottomRow[1]).toBeNull();
  expect(stored?.solid).toEqual([
    ...[true, true, true, true],
    ...[true, false, true, true],
  ]);
  // A lower row that is gone from the device is not passed over in silence.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const all = await root.getDirectoryHandle("characters");
    for await (const id of /** @type {any} */ (all).keys()) {
      await (await all.getDirectoryHandle(id)).removeEntry("bottom.png");
    }
  });
  const upper = await lookAt(page, await saveAsFile(page));
  expect(upper.size).toEqual([2048, 1024]);
  await expect(
    page.getByText("Only the upper four poses of Guide 1 are in the file"),
  ).toBeVisible();
});

// Why: the eight drawings of the lower rows are in files of their own. One that
// is lost on the way through the file is missed only when a play needs it.
test("a sheet of 16 has them all after a reload, also as a file", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isThere(page);
  await bring(page, drawSixteen);
  await expect(page.locator(".drawing-name")).toHaveCount(16);
  await mark(page, 9, "Leave it out", "Take it in again");
  await mark(page, 9, "Take it in again", "Leave it out");
  await page.reload();
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 60_000,
  });
  /** Which of the file's 16 drawings can be seen. @param {Buffer} file */
  const drawingsOf = (file) =>
    page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes]));
      const c = new OffscreenCanvas(picture.width, picture.height);
      const x = /** @type {OffscreenCanvasRenderingContext2D} */ (
        c.getContext("2d")
      );
      x.drawImage(picture, 0, 0);
      const drawn = [];
      for (let i = 0; i < 16; i++) {
        const [top, high] =
          i < 8
            ? [1024 * Math.floor(i / 4), 1024]
            : [2048 + 512 * Math.floor((i - 8) / 4), 512];
        const { data } = x.getImageData((i % 4) * 512, top, 512, high);
        const solid = data.filter((v, p) => p % 4 === 3 && v > 200).length;
        drawn.push(solid > 5000);
      }
      return { size: [picture.width, picture.height], drawn };
    }, file.toString("base64"));
  const all = { size: [2048, 3072], drawn: Array(16).fill(true) };
  const file = await saveAsFile(page);
  expect(await drawingsOf(file)).toEqual(all);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator("#who .close").click();
  await page.locator("#file").setInputFiles({
    name: "sixteen.png",
    mimeType: "image/png",
    buffer: file,
  });
  await expect(page.getByText("Imported Guide 1 onto")).toBeVisible({
    timeout: 40_000,
  });
  await isThere(page);
  expect(await drawingsOf(await saveAsFile(page))).toEqual(all);
});

// Why: whoever brings the wrong file has to read what is wrong with it. Without
// words the old figure just stays, as if nothing had been chosen.
test("a picture without a figure, and one that is broken, say why and are not kept", async ({
  page,
}) => {
  await page.goto("/theater-skeleton.html");
  await isThere(page);
  const blank = await page.evaluate(() => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [800, 400];
    return c.toDataURL("image/png").split(",")[1];
  });
  const status = page.locator("#status.bad");
  await page.locator("#file").setInputFiles({
    name: "blank.png",
    mimeType: "image/png",
    buffer: Buffer.from(String(blank), "base64"),
  });
  await expect(status).toContainText("There is nobody in this picture.", {
    timeout: 20_000,
  });
  await page.locator("#file").setInputFiles({
    name: "photo.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]),
  });
  await expect(status).toContainText("photo", { timeout: 20_000 });
  await page.locator("#figure").click();
  await expect(page.locator("#saved")).toContainText(
    "No characters are saved on this device yet.",
  );
});

// Why: a light rim is seen on a dark ground only, and a visitor sees the figure
// on a meadow or on snow. The feet stay beside it on dark and light.
test("a drawing is seen on the chosen ground", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isThere(page);
  await bring(page, drawSheet);
  const all = page.getByRole("button", { name: "Show everything" });
  if (await all.isVisible()) await all.click();
  const at = await page.evaluate(() =>
    /** @type {any} */ (window).__skeleton.drawingAt(0),
  );
  await page.mouse.click(at.x, at.y);
  const corner = () =>
    page.locator("#large").evaluate((c) => {
      const pen = /** @type {HTMLCanvasElement} */ (c).getContext("2d");
      return [...(pen?.getImageData(2, 637, 1, 1).data ?? [])].slice(0, 3);
    });
  const dark = await corner();
  expect(Math.max(...dark)).toBeLessThan(60);
  const snow = page.locator("#drawing").getByRole("button", {
    name: "Snow and sky",
  });
  await snow.click();
  await expect(snow).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => Math.min(...(await corner())))
    .toBeGreaterThan(200);
});
