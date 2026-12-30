// @ts-check
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { drawSheet, drawSixteen, drawTwoRows } from "./character-sheet.js";
import { onEveryScreen } from "./every-screen.js";

/**
 * Why this test matters: the character maker (`characters.html`) is the
 * only way a guide character gets onto a device, and most of what can go
 * wrong with it lives at device seams the unit tests replace: the cut
 * worker, the private file system, canvas PNG writing, downloads and file
 * inputs. These walk the real page with a synthetic four-pose sheet drawn
 * here (not by the code under test): make, save, find it in the library
 * after a reload, give it away as a file and take that file back in, and
 * the refusals and failures a person meets, each with its in-progress and
 * final state. A layout pin per viewport keeps the arrangement chosen in
 * the prototype (`public/prototypes/character-library-1/maker.html`).
 *
 * What they cannot catch: how good the cut is on real image-AI pictures
 * (the cut's own unit tests and a by-eye check), and a clipboard paste
 * (headless Chromium has no user clipboard to grant).
 */

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "phone sideways", width: 844, height: 390 },
  { name: "desktop", width: 1440, height: 900 },
];

/** A plain white picture: nothing to cut. */
function drawBlank() {
  const c = document.createElement("canvas");
  c.width = 1536;
  c.height = 1024;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, c.width, c.height);
  return c.toDataURL("image/png").split(",")[1];
}

/** Records every label a button shows, so a short in-progress label that
 *  is gone before an assertion could look is still seen. */
async function recordLabels(page, selector) {
  await page.evaluate((sel) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(sel));
    const seen = [el.textContent?.trim() ?? ""];
    new MutationObserver(() => seen.push(el.textContent?.trim() ?? "")).observe(
      el,
      { childList: true, characterData: true, subtree: true },
    );
    /** @type {any} */ (window).__labels = seen;
  }, selector);
}
const labels = (page) =>
  page.evaluate(() => /** @type {any} */ (window).__labels);

/**
 * A slow cut worker and a slow PNG writer, switched on from the test with
 * `window.__cutDelay` and `window.__pngDelay` (ms): a worker's final
 * answer (not its phase reports) and a canvas's toBlob are held that long.
 * `window.__cutPosts` counts the cut requests sent, `window.__cutAnswers`
 * the final answers handed to the page; the count moves after the page's
 * handler ran, so a test that sees it can look at what the answer did.
 * `window.__onCutPost`, when set, is called as each cut request is sent,
 * so a test can act at that moment rather than after a guessed delay.
 * Installed before the page loads, so the page's own worker is wrapped.
 */
function slowSeams() {
  const w = /** @type {any} */ (window);
  w.__cutDelay = 0;
  w.__pngDelay = 0;
  w.__cutPosts = 0;
  w.__cutAnswers = 0;
  w.__onCutPost = null;
  const RealWorker = window.Worker;
  window.Worker = class extends RealWorker {
    /** @param {any} m @param {any} [t] */
    postMessage(m, t) {
      if (m && m.type === "cut") {
        w.__cutPosts += 1;
        w.__onCutPost?.();
      }
      super.postMessage(m, t);
    }
    set onmessage(fn) {
      super.onmessage = (/** @type {MessageEvent} */ ev) => {
        if (ev.data && ev.data.type === "phase") return fn?.call(this, ev);
        setTimeout(() => {
          fn?.call(this, ev);
          w.__cutAnswers += 1;
        }, w.__cutDelay);
      };
    }
    get onmessage() {
      return super.onmessage;
    }
  };
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, ...rest) {
    toBlob.call(this, (b) => setTimeout(() => cb(b), w.__pngDelay), ...rest);
  };
}
/**
 * Holds every file write of the library until `window.__releaseWrites()`;
 * `window.__writesHeld` counts the writes waiting. A held write means the
 * pictures are written and the library itself is saving.
 */
function holdWrites() {
  const w = /** @type {any} */ (window);
  const real = FileSystemFileHandle.prototype.createWritable;
  w.__writesHeld = 0;
  const gate = new Promise((release) => (w.__releaseWrites = release));
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    w.__writesHeld += 1;
    await gate;
    return real.apply(this, args);
  };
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
const counter = (page, name) =>
  page.evaluate((n) => /** @type {any} */ (window)[n], name);

async function toStep4(page) {
  await page.goto("/characters.html");
  await page.locator("#makeBtn").click();
  await page.locator("#desc").fill("a friendly fox ranger with a green hat");
  for (let i = 0; i < 3; i++) await page.locator("#nextBtn").click();
  await expect(page.locator('[data-panel="3"]')).toBeVisible();
}

async function bringPicture(page, draw, ...args) {
  const b64 = await page.evaluate(draw, ...args);
  await page.locator("#picFile").setInputFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
}

test.describe("character maker", () => {
  test("makes a character, keeps it over a reload, and gives it away and back as a file", async ({
    page,
    browser,
  }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await expect(page.locator("#summary")).toContainText("4 poses found");
    // "As drawn" is preselected; "Steady body" is one tap away.
    await expect(
      page.locator('input[name="style"][value="drawn"]'),
    ).toBeChecked();
    await page
      .locator('input[name="style"][value="steady"]')
      .check({ force: true });
    await expect(page.locator("#toasts")).toContainText("Steady body chosen");
    // The cut settings are folded away until asked for.
    await expect(page.locator("#cutBox")).not.toHaveAttribute("open", "");

    await page.locator("#nextBtn").click();
    await page.locator("#charName").fill("Ranger Rita");
    await recordLabels(page, "#nextBtn");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toContainText(
      "Ranger Rita is on this device now",
    );
    expect(await labels(page)).toContain("Saving...");
    await expect(page.locator("#toasts")).toContainText(
      "Saved on this device: Ranger Rita",
    );

    await page.reload();
    await expect(page.locator("#libList li")).toHaveCount(1);
    const row = page.locator("#libList li").first();
    await expect(row).toContainText("Ranger Rita");
    await expect(row.locator("img.thumb")).toHaveAttribute(
      "src",
      /^data:image\/png/,
    );

    const downloaded = page.waitForEvent("download");
    await row.locator('[data-act="file"]').click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toMatch(/^Ranger Rita.*\.png$/);
    const path = await file.path();

    // Another browser profile: an empty library takes the file in.
    const other = await browser.newContext();
    const page2 = await other.newPage();
    await page2.goto("/characters.html");
    await expect(page2.locator("#libCount")).toHaveText("0 characters");
    // The downloaded copy has no file extension, so the browser gives it no
    // type: the import must go by the bytes, as it must for a file a chat
    // app saved without one.
    await page2.locator("#impFile").setInputFiles(path);
    await expect(page2.locator("#libList li")).toHaveCount(1);
    await expect(page2.locator("#libList li").first()).toContainText(
      "Ranger Rita",
    );
    await expect(page2.locator("#toasts")).toContainText(
      "Imported Ranger Rita",
    );
    await other.close();
    expect(errors).toEqual([]);
  });

  // Why: only the page joins the worker's lower row, the author's choice and
  // the private file system. A back that is lost on this way is missed much
  // later, when somebody turns round in a play.
  test("takes a sheet of two rows, leaves a drawing out and keeps the rest, also as a file", async ({
    page,
  }) => {
    await toStep4(page);
    await bringPicture(page, drawTwoRows);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    const strip = page.locator("#framesStrip figure");
    await expect(strip).toHaveCount(8);
    await expect(strip.nth(4)).toContainText("5. Back");
    await expect(strip.nth(7)).toContainText("8. Hurt");
    await expect(page.locator("#summary")).toContainText("8 poses found");
    await expect(page.locator("#backHint")).toBeHidden();
    // The upper row is needed: it has nothing to leave it out with.
    await expect(page.locator("[data-leave-out]")).toHaveCount(4);
    await strip.nth(5).getByRole("button").click();
    await expect(strip.nth(5).getByRole("button")).toHaveText("Take in");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#facts")).toContainText(
      "7 poses: resting, two talking, pointing, back, raised, hurt",
    );
    await page.locator("#charName").fill("Two Rows");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toBeVisible();
    await page.locator("#toHome").click();
    const row = page.locator("#libList li", { hasText: "Two Rows" });
    const saveAsFile = async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        row.locator('[data-act="file"]').click(),
      ]);
      return readFile(await download.path());
    };
    const file = await saveAsFile();
    // Whoever opens the file as a picture sees both rows.
    const seen = await lookAt(page, file);
    expect(seen.size).toEqual([2048, 2048]);
    expect(seen.figures).toEqual([
      ...[true, true, true, true],
      ...[true, false, true, true],
    ]);
    expect(seen.types).toEqual(["IHDR", "IDAT", "tEXt", "IEND"]);
    await row.locator('[data-act="delete"]').click();
    await row.locator("[data-ok]").click();
    await expect(row).toHaveCount(0);
    await page.locator("#impFile").setInputFiles({
      name: "two-rows.png",
      mimeType: "image/png",
      buffer: file,
    });
    await expect(row).toBeVisible();
    // A soft edge is rounded once and not again each time it is handed on.
    const again = await lookAt(page, await saveAsFile());
    expect(again.packed.equals(seen.packed)).toBe(true);
    const stored = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const all = await root.getDirectoryHandle("characters");
      for await (const id of /** @type {any} */ (all).keys()) {
        const folder = await all.getDirectoryHandle(id);
        /** @param {string} name */
        const read = async (name) =>
          (await folder.getFileHandle(name)).getFile();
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
          const x = /** @type {CanvasRenderingContext2D} */ (
            c.getContext("2d")
          );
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
    const upper = await lookAt(page, await saveAsFile());
    expect(upper.size).toEqual([2048, 1024]);
    await expect(
      page.getByText("Only the upper four poses of Two Rows are in the file"),
    ).toBeVisible();
    // Brought as a new drawing, the finished file is sent to the import.
    await page.locator("#picFile").setInputFiles({
      name: "two-rows.png",
      mimeType: "image/png",
      buffer: file,
    });
    await expect(page.locator("#cutErr")).toContainText("Import character");
  });

  // Why: only the page joins the worker's 16 drawings, the author's choice,
  // the private file system and the file. The eight new ones are in no other
  // place yet, so one that is lost here is missed much later.
  test("takes a sheet of 16 drawings and has them all after a reload, also as a file", async ({
    page,
  }) => {
    await toStep4(page);
    await bringPicture(page, drawSixteen);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await expect(page.locator("#summary")).toContainText("16 poses found");
    const strip = page.locator("#framesStrip figure");
    await expect(strip).toHaveCount(16);
    await expect(strip.nth(8)).toContainText("9. Strike");
    await expect(strip.nth(15)).toContainText("16. Defeated face down");
    await expect(page.locator("[data-leave-out]")).toHaveCount(12);
    // Each can be left out, and taken in again.
    await strip.nth(9).getByRole("button").click();
    await strip.nth(10).getByRole("button").click();
    await strip.nth(10).getByRole("button").click();
    await expect(strip.nth(9)).toHaveClass(/left-out/);
    await expect(strip.nth(10)).not.toHaveClass(/left-out/);
    await page.locator("#nextBtn").click();
    await expect(page.locator("#facts")).toContainText("15 poses");
    await expect(page.locator("#facts")).not.toContainText("cast");
    await page.locator("#backBtn").click();
    await strip.nth(9).getByRole("button").click();
    await page.locator("#nextBtn").click();
    await expect(page.locator("#facts")).toContainText("16 poses");
    await page.locator("#charName").fill("Sixteen");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toBeVisible();

    await page.reload();
    const row = page.locator("#libList li", { hasText: "Sixteen" });
    /** Which of the file's 16 drawings can be seen, and its bytes. */
    const saveAsFile = async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        row.locator('[data-act="file"]').click(),
      ]);
      const file = await readFile(await download.path());
      const seen = await page.evaluate(async (b64) => {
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
      return { file, seen };
    };
    const all = { size: [2048, 3072], drawn: Array(16).fill(true) };
    const { file, seen } = await saveAsFile();
    expect(seen).toEqual(all);
    await row.locator('[data-act="delete"]').click();
    await row.locator("[data-ok]").click();
    await expect(row).toHaveCount(0);
    await page.locator("#impFile").setInputFiles({
      name: "sixteen.png",
      mimeType: "image/png",
      buffer: file,
    });
    await expect(row).toBeVisible();
    const again = await saveAsFile();
    expect(again.seen).toEqual(all);
    // Brought as a new drawing, the finished file is sent to the import.
    await page.locator("#picFile").setInputFiles({
      name: "sixteen.png",
      mimeType: "image/png",
      buffer: file,
    });
    await expect(page.locator("#cutErr")).toContainText("Import character");
  });

  // Why: the hint is all that tells an author of a staff that would change
  // hands; and a sheet of one row must not be called broken.
  test("says what is odd about a back, and that one row has none", async ({
    page,
  }) => {
    await toStep4(page);
    await bringPicture(page, drawTwoRows, true);
    await expect(page.locator("#backHint")).toContainText("the wrong hand");
    await page.locator('[data-leave-out="0"]').click();
    await expect(page.locator("#backHint")).toBeHidden();
    await page.locator("#restart").click();
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator("#framesStrip figure")).toHaveCount(4);
    await expect(page.locator("#bottomNote")).toContainText("has one row");
  });

  test("the prompt step says the prompt is not sent and links the privacy page", async ({
    page,
  }) => {
    // Why this test matters: the page starts error reporting, so a report
    // can leave the device and the sentence may promise only that the prompt
    // itself is not sent; the privacy page beside it says what a report holds.
    await page.goto("/characters.html");
    await page.locator("#makeBtn").click();
    await page.locator("#desc").fill("a friendly fox ranger with a green hat");
    await page.locator("#nextBtn").click();
    const step = page.locator('[data-panel="1"]');
    await expect(step).toBeVisible();
    await expect(step).toContainText(
      "This page does not send your prompt anywhere: you copy it and paste it yourself.",
    );
    await expect(step).not.toContainText("sends nothing anywhere");
    await expect(page.getByTestId("maker-privacy")).toHaveAttribute(
      "href",
      "/legal/#privacy",
    );
    await expect(page.getByTestId("maker-privacy")).toBeVisible();
  });

  test("a picture that cannot be cut says why, and a JPEG is refused on import", async ({
    page,
  }) => {
    await toStep4(page);
    await bringPicture(page, drawBlank);
    await expect(page.locator("#cutErr")).toBeVisible();
    await expect(page.locator("#cutErr")).toContainText("No figure was found");
    await expect(page.locator('[data-panel="3"]')).toBeVisible();
    await expect(page.locator("#toasts .err")).toBeVisible();

    await page.locator("#toHome").click();
    await page.locator("#impFile").setInputFiles({
      name: "photo.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]),
    });
    await expect(page.locator("#homeErr")).toBeVisible();
    await expect(page.locator("#homeErr")).toContainText("Nothing was added.");
    await expect(page.locator("#libList li.empty-line")).toBeVisible();
    await expect(page.locator("#importBtn")).toBeEnabled();
  });

  test("a failed save says so, restores the button and keeps the character", async ({
    page,
  }) => {
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.evaluate(() => {
      FileSystemFileHandle.prototype.createWritable = () =>
        Promise.reject(new DOMException("disk full", "QuotaExceededError"));
    });
    await recordLabels(page, "#nextBtn");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#toasts .err")).toContainText(
      "Saving did not work",
    );
    expect(await labels(page)).toContain("Saving...");
    await expect(page.locator("#nextBtn")).toBeEnabled();
    await expect(page.locator("#nextBtn")).not.toHaveText("Saving...");
    await expect(page.locator("#restart")).toBeEnabled();
    await expect(page.locator("#savedBox")).toBeHidden();
  });

  // Why: Discard on the library view starts a new character, so the next
  // "Make a character" must show an empty description, not the discarded
  // text the draft no longer holds; its Undo brings the text back.
  test("a discarded character leaves no text behind, and Undo brings it back", async ({
    page,
  }) => {
    await page.goto("/characters.html");
    await page.locator("#makeBtn").click();
    // The box holds no more than the draft keeps over a reload.
    await expect(page.locator("#desc")).toHaveAttribute("maxlength", "2000");
    await page.locator("#desc").fill("a friendly fox ranger with a green hat");
    await page.locator("#toHome").click();
    await page.locator("#draftRow [data-discard]").click();
    await expect(page.locator("#draftRow")).toBeHidden();
    await page.locator("#makeBtn").click();
    await expect(page.locator("#desc")).toHaveValue("");

    await page.locator("#toHome").click();
    await page.locator("#makeBtn").click();
    await page.locator("#desc").fill("a sleepy owl librarian");
    await page.locator("#toHome").click();
    await page.locator("#draftRow [data-discard]").click();
    await page.locator("#undoBox button").click();
    await page.locator("#draftRow [data-continue]").click();
    await expect(page.locator("#desc")).toHaveValue("a sleepy owl librarian");

    // What was wrong with its picture goes with it, too.
    await bringPicture(page, drawBlank);
    await expect(page.locator("#cutErr")).toBeVisible();
    await page.locator("#toHome").click();
    await page.locator("#draftRow [data-discard]").click();
    await page.locator("#makeBtn").click();
    await page.locator("#steps button").nth(3).click();
    await expect(page.locator('[data-panel="3"]')).toBeVisible();
    await expect(page.locator("#cutErr")).toBeHidden();
    await expect(page.locator("#phases")).toBeHidden();
  });

  // Why: Undo of "Start over" brings the old character back with its cut;
  // once a new picture is cut, that Undo would put the old picture over
  // the new one, so the new picture takes the offer away.
  test("a new picture takes away the Undo of Start over", async ({ page }) => {
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#restart").click();
    await expect(page.locator("#undoBox button")).toBeVisible();
    await bringPicture(page, drawSheet);
    // Read at once: the offer would also go by itself after a few seconds,
    // so a later look could not tell the two apart.
    expect(await page.locator("#undoBox button").count()).toBe(0);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await expect(page.locator("#summary")).toContainText("4 poses found");

    // Nor does it show what "Adjust the cut" said of the picture before it.
    await page.evaluate(() => {
      const r = /** @type {HTMLInputElement} */ (
        document.querySelector("#rEdge")
      );
      r.value = String(Number(r.value) + 4);
      r.dispatchEvent(new Event("input"));
    });
    await expect(page.locator("#cutStatus")).toContainText("Updated.");
    await bringPicture(page, drawSixteen);
    await expect(page.locator("#summary")).toContainText("16 poses found");
    await expect(page.locator("#cutStatus")).toHaveText("");
  });

  // Why: "Adjust the cut" cuts the picture again in the worker. When that
  // answer arrives after "Start over", there is no cut on the page for it
  // to replace, so it is dropped, and the Undo that follows shows the old
  // cut without a line claiming it was just updated. The same holds when
  // Start over comes before the re-cut even began: the "Cutting again"
  // line does not stay behind.
  test("a re-cut that lands after Start over is dropped", async ({ page }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    const posts = await counter(page, "__cutPosts");
    const answers = await counter(page, "__cutAnswers");
    await page.evaluate(() => {
      /** @type {any} */ (window).__cutDelay = 1500;
      const r = /** @type {HTMLInputElement} */ (
        document.querySelector("#rEdge")
      );
      r.value = String(Number(r.value) + 1);
      r.dispatchEvent(new Event("input"));
    });
    await expect.poll(() => counter(page, "__cutPosts")).toBe(posts + 1);
    await page.locator("#restart").click();
    await expect.poll(() => counter(page, "__cutAnswers")).toBe(answers + 1);
    await page.locator("#undoBox button").click();
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await expect(page.locator("#cutStatus")).toHaveText("");
    await expect(page.locator("#stage")).not.toHaveClass(/recutting/);

    // A slider moved and Start over in one go: the re-cut has not begun.
    await page.evaluate(() => {
      const r = /** @type {HTMLInputElement} */ (
        document.querySelector("#rEdge")
      );
      r.value = String(Number(r.value) - 1);
      r.dispatchEvent(new Event("input"));
      /** @type {HTMLButtonElement} */ (
        document.querySelector("#restart")
      ).click();
    });
    await expect(page.locator("#cutStatus")).toHaveText("");
    await expect(page.locator("#stage")).not.toHaveClass(/recutting/);
  });

  // Why: after a cut the page waits a moment before it shows the check
  // step; a second picture brought in during that moment starts its own
  // cut, and the first cut's end must not mark the second one as over
  // (the picture buttons would come back while it still cuts).
  test("the end of one cut does not end the next one", async ({ page }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    const sheet = await page.evaluate(drawSheet);
    await page.evaluate((b64) => {
      const w = /** @type {any} */ (window);
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const second = new File([bytes], "second.png", { type: "image/png" });
      const pick = /** @type {HTMLButtonElement} */ (
        document.querySelector("#pickBtn")
      );
      const input = /** @type {HTMLInputElement} */ (
        document.querySelector("#picFile")
      );
      const toasts = /** @type {HTMLElement} */ (
        document.querySelector("#toasts")
      );
      w.__enabledWhileCutting = false;
      let sent = false;
      // The moment the first cut reports its result, the second picture
      // comes in, and its answer is held back.
      new MutationObserver(() => {
        if (sent || !toasts.textContent?.includes("Four poses found")) return;
        sent = true;
        w.__cutDelay = 1500;
        const dt = new DataTransfer();
        dt.items.add(second);
        input.files = dt.files;
        input.dispatchEvent(new Event("change"));
      }).observe(toasts, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      new MutationObserver(() => {
        if (sent && w.__cutAnswers < 2 && !pick.disabled) {
          w.__enabledWhileCutting = true;
        }
      }).observe(pick, { attributes: true, attributeFilter: ["disabled"] });
    }, sheet);
    await page.locator("#picFile").setInputFiles({
      name: "sheet.png",
      mimeType: "image/png",
      buffer: Buffer.from(sheet, "base64"),
    });
    await expect
      .poll(() => counter(page, "__cutAnswers"), { timeout: 15000 })
      .toBe(2);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    expect(await counter(page, "__enabledWhileCutting")).toBe(false);
  });

  // Why: the pictures are written before the character is saved, and a
  // name typed meanwhile is the one the author sees, so it is the one
  // saved.
  test("a name typed while the pictures are written is the one saved", async ({
    page,
  }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.locator("#charName").fill("Ranger Rita");
    await page.evaluate(() => {
      /** @type {any} */ (window).__pngDelay = 800;
    });
    await page.locator("#nextBtn").click();
    await expect(page.locator("#nextBtn")).toHaveText("Saving...");
    await page.locator("#charName").fill("Ranger Rob");
    await expect(page.locator("#savedBox")).toContainText(
      "Ranger Rob is on this device now",
    );
  });

  // Why: the save reads the name late (above), and a Discard while it runs
  // would put a fresh draft in its place; an Undo of that Discard would
  // bring back a draft the library had saved without marking it, and the
  // next save would make a second copy. So Discard waits while the
  // character is saved, like Start over, and says why; once the save has
  // ended the library view shows the one character and no unfinished
  // draft. The library writes are held, not the pictures: while the
  // pictures are written the save's own generation check already stops
  // it, so only the library write needs the wait.
  test("Discard waits while the character is saved", async ({ page }) => {
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.locator("#charName").fill("Ranger Rita");
    await page.evaluate(holdWrites);
    await page.locator("#nextBtn").click();
    await expect.poll(() => counter(page, "__writesHeld")).toBeGreaterThan(0);
    await page.locator("#toHome").click();
    const discard = page.locator("#draftRow [data-discard]");
    await expect(discard).toBeDisabled();
    await expect(discard).toHaveAttribute(
      "title",
      "Discard waits until the character is saved",
    );
    await expect(page.locator("#draftRow [data-saving]")).toHaveText(
      "Saving...",
    );
    await page.evaluate(() => /** @type {any} */ (window).__releaseWrites());
    await expect(page.locator("#libCount")).toHaveText("1 character");
    await expect(page.locator("#draftRow")).toBeHidden();
    await expect(page.locator("#toasts")).toContainText(
      "Saved on this device: Ranger Rita",
    );
  });

  // Why: a picture brought in while the pictures are written starts another
  // character, so the save stops before the library writes anything and
  // says so; the new picture's cut is held, so its own toast cannot cover
  // that line.
  test("a new picture while the pictures are written stops the save", async ({
    page,
  }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      w.__pngDelay = 800;
      w.__cutDelay = 5000;
    });
    await page.locator("#nextBtn").click();
    await expect(page.locator("#nextBtn")).toHaveText("Saving...");
    await bringPicture(page, drawSheet);
    await expect(page.locator("#toasts")).toContainText(
      "The character was not saved, because a new one was started meanwhile.",
    );
    await page.reload();
    await expect(page.locator("#libCount")).toHaveText("0 characters");
  });

  // Why: once the library writes, the save goes through even when a new
  // picture starts another character meanwhile; the new draft is not
  // marked as saved, so the toast must not read as if this page still
  // showed the saved one: it says where the character went. The new
  // picture is not lost either: its cut arrives, it is not shown as saved,
  // and saving it makes a second character, not a change of the first.
  test("a new picture while the library writes leaves an honest toast", async ({
    page,
  }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.locator("#charName").fill("Ranger Rita");
    await page.evaluate(holdWrites);
    await page.locator("#nextBtn").click();
    await expect.poll(() => counter(page, "__writesHeld")).toBeGreaterThan(0);
    await page.evaluate(() => {
      /** @type {any} */ (window).__cutDelay = 2000;
    });
    await bringPicture(page, drawSheet);
    await page.evaluate(() => /** @type {any} */ (window).__releaseWrites());
    await expect(page.locator("#toasts")).toContainText(
      "Saved on this device: Ranger Rita. A new character was started meanwhile",
    );
    await expect(page.locator("#savedBox")).toBeHidden();
    await expect(page.locator('[data-panel="4"]')).toBeVisible({
      timeout: 15000,
    });
    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toBeHidden();
    // The new picture goes on with the same draft, its name included.
    await expect(page.locator("#charName")).toHaveValue("Ranger Rita");
    await page.locator("#charName").fill("Ranger Rob");
    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toContainText(
      "Ranger Rob is on this device now",
    );
    await page.reload();
    await expect(page.locator("#libCount")).toHaveText("2 characters");
    await expect(page.locator("#libList")).toContainText("Ranger Rita");
    await expect(page.locator("#libList")).toContainText("Ranger Rob");
  });

  // Why: Start over sits in the header next to the save; while the
  // character is written it waits, so a tap cannot replace the draft being
  // saved, and it comes back when the save has ended.
  test("Start over waits while the character is saved", async ({ page }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await page.locator("#nextBtn").click();
    await page.evaluate(() => {
      /** @type {any} */ (window).__pngDelay = 800;
    });
    await page.locator("#nextBtn").click();
    await expect(page.locator("#nextBtn")).toHaveText("Saving...");
    await expect(page.locator("#restart")).toBeDisabled();
    await expect(page.locator("#savedBox")).toBeVisible();
    await expect(page.locator("#restart")).toBeEnabled();
  });

  // Why: a re-cut from the sliders shows "Cutting again" over a dimmed
  // stage. A new picture brought in while one re-cut runs and the next
  // waits ends the waiting one as aborted; the line and the dimming of a
  // cut that is gone must not stay behind over the new picture's check.
  // The aborted re-cut leaves them alone (a newer slider change may own
  // them); the running one clears them when it lands without a cut, and
  // the new picture's cut waits for it, so they are gone before its check.
  test("a new picture during a re-cut leaves no re-cut line behind", async ({
    page,
  }) => {
    await page.addInitScript(slowSeams);
    await toStep4(page);
    const sheet = await page.evaluate(drawSheet);
    await page.locator("#picFile").setInputFiles({
      name: "sheet.png",
      mimeType: "image/png",
      buffer: Buffer.from(sheet, "base64"),
    });
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    const posts = await counter(page, "__cutPosts");
    const answers = await counter(page, "__cutAnswers");
    // The moment the first re-cut is sent, a second change asks for a
    // re-cut that waits behind it (the sliders wait 220 ms), and the new
    // picture comes in after that request (300 ms) and replaces it. Both
    // are page timers set while the first request is sent, and its answer
    // is held 1500 ms after it arrives, so they fire in this order under
    // any load.
    await page.evaluate((b64) => {
      const w = /** @type {any} */ (window);
      const r = /** @type {HTMLInputElement} */ (
        document.querySelector("#rEdge")
      );
      const nudge = (/** @type {number} */ d) => {
        r.value = String(Number(r.value) + d);
        r.dispatchEvent(new Event("input"));
      };
      w.__cutDelay = 1500;
      w.__onCutPost = () => {
        w.__onCutPost = null;
        queueMicrotask(() => {
          nudge(-1);
          setTimeout(() => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const dt = new DataTransfer();
            dt.items.add(
              new File([bytes], "second.png", { type: "image/png" }),
            );
            const input = /** @type {HTMLInputElement} */ (
              document.querySelector("#picFile")
            );
            input.files = dt.files;
            input.dispatchEvent(new Event("change"));
          }, 300);
        });
      };
      nudge(1);
    }, sheet);
    await expect
      .poll(() => counter(page, "__cutAnswers"), { timeout: 15000 })
      .toBe(answers + 2);
    // The first re-cut and the new picture were sent; the replaced re-cut
    // never was.
    expect(await counter(page, "__cutPosts")).toBe(posts + 2);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await expect(page.locator("#cutStatus")).toHaveText("");
    await expect(page.locator("#stage")).not.toHaveClass(/recutting/);
  });

  // Why: the arrangement chosen in the prototype, on every screen, step by
  // step: the check of the cut, the save step and the library.
  // Why: the save step and the library view are the two the creator
  // meets every time; a style change that stacked the picture over the
  // name, or let the buttons drift off the column, would pass a check
  // for presence alone. The numbers are the prototype's, measured side
  // by side at these viewports.
  test("keeps the prototype's arrangement, save step and library view on every screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await toStep4(page);
    await bringPicture(page, drawSheet);
    await expect(page.locator('[data-panel="4"]')).toBeVisible();
    await onEveryScreen(page, VIEWPORTS, async (vp) => {
      const talk = await page.locator("#pvTalk").boundingBox();
      const beckon = await page.locator("#pvBeckon").boundingBox();
      const rail = await page.locator("#rail").boundingBox();
      const body = await page.locator("#body").boundingBox();
      const actions = await page.locator(".actions").boundingBox();
      if (!talk || !beckon || !rail || !body || !actions)
        throw new Error("not laid out");
      // The two moving previews stand side by side, the same size.
      expect(Math.abs(talk.y - beckon.y)).toBeLessThan(2);
      expect(beckon.x).toBeGreaterThan(talk.x + talk.width);
      expect(Math.abs(talk.width - beckon.width)).toBeLessThan(2);
      // The Back / Next bar sits at the bottom of the window.
      expect(actions.y + actions.height).toBeGreaterThan(vp.height - 2);
      if (vp.name === "desktop") {
        // The steps are a column on the left of the panel.
        expect(rail.x + rail.width).toBeLessThanOrEqual(body.x + 1);
        expect(rail.height).toBeGreaterThan(body.height / 2);
      } else if (vp.name === "phone sideways") {
        // The steps move into the header line to leave height for the panel.
        expect(rail.y + rail.height).toBeLessThanOrEqual(body.y + 1);
        expect(rail.height).toBeLessThan(70);
      } else {
        // The steps are a row above the panel, across the width.
        expect(rail.y + rail.height).toBeLessThanOrEqual(body.y + 1);
        expect(rail.width).toBeGreaterThan(vp.width * 0.8);
      }
    });

    await page.locator("#nextBtn").click();
    await page.locator("#charName").fill("Ranger Rita");
    /** @param {string} selector */
    const box = async (selector) => {
      const b = await page.locator(selector).first().boundingBox();
      if (b === null) throw new Error(`${selector} is not laid out`);
      return b;
    };
    await onEveryScreen(page, VIEWPORTS, async () => {
      const head = await box('[data-panel="5"] h2');
      const grid = await box(".save-grid");
      const pic = await box("#pvSave");
      const name = await box("#charName");
      const facts = await box("#facts");
      // The picture on the left at 3:4, the name and the facts beside it,
      // 16 px apart, the name field to the grid's right edge.
      expect(head.y + head.height).toBeLessThanOrEqual(grid.y);
      expect(Math.abs(pic.x - grid.x)).toBeLessThan(2);
      expect(Math.abs(pic.y - grid.y)).toBeLessThan(2);
      expect(Math.abs(pic.width / pic.height - 0.75)).toBeLessThan(0.02);
      expect(Math.round(name.x - (pic.x + pic.width))).toBe(16);
      expect(
        Math.abs(name.x + name.width - (grid.x + grid.width)),
      ).toBeLessThan(2);
      expect(facts.y).toBeGreaterThan(name.y + name.height);
      expect(Math.abs(facts.x - name.x)).toBeLessThan(2);
    });

    await page.locator("#nextBtn").click();
    await expect(page.locator("#savedBox")).toBeVisible();
    await page.locator("#toHome").click();
    await expect(
      page.locator("#libList li", { hasText: "Ranger Rita" }),
    ).toBeVisible();
    await onEveryScreen(page, VIEWPORTS, async () => {
      const lead = await box("#homeLead");
      const make = await box("#makeBtn");
      const imp = await box("#importBtn");
      const libHead = await box(".lib-head");
      const list = await box("#libList");
      const row = await box("#libList li");
      // The two buttons on one line under the lead, starting at its left
      // edge, 10 px apart; the list's head 16 px under them; each row the
      // list's whole width.
      expect(make.y).toBeGreaterThan(lead.y + lead.height - 1);
      expect(Math.abs(make.x - lead.x)).toBeLessThan(2);
      expect(
        Math.abs(make.y + make.height / 2 - (imp.y + imp.height / 2)),
      ).toBeLessThan(2);
      expect(Math.round(imp.x - (make.x + make.width))).toBe(10);
      expect(Math.round(libHead.y - (make.y + make.height))).toBe(16);
      expect(Math.abs(libHead.x - lead.x)).toBeLessThan(2);
      expect(list.y).toBeGreaterThanOrEqual(libHead.y + libHead.height);
      expect(Math.abs(row.width - list.width)).toBeLessThan(2);
      expect(Math.abs(row.x - lead.x)).toBeLessThan(2);
    });
  });

  // Why: the library's two buttons are one line in the prototype, and a
  // wider system font (Linux's, measured in CI) put "Import character..."
  // under "Make a character". Widened letters stand in for any wider font:
  // the row stays one line, the buttons one height, inside the column.
  test("keeps the library's two buttons on one line with a wider font", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/characters.html");
    await expect(page.locator("#makeBtn")).toBeVisible();
    await page.addStyleTag({
      content: "#makeBtn, #importBtn { letter-spacing: 6px; }",
    });
    const make = await page.locator("#makeBtn").boundingBox();
    const imp = await page.locator("#importBtn").boundingBox();
    const lead = await page.locator("#homeLead").boundingBox();
    if (make === null || imp === null || lead === null) {
      throw new Error("not laid out");
    }
    expect(Math.abs(make.y - imp.y)).toBeLessThan(2);
    expect(Math.abs(make.height - imp.height)).toBeLessThan(2);
    expect(Math.round(imp.x - (make.x + make.width))).toBe(10);
    expect(imp.x + imp.width).toBeLessThan(lead.x + lead.width + 1);
  });
});
