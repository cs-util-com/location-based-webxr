// @ts-check
// The character maker walk the specs share (character-maker.spec.js on the
// maker's own page, the editor's specs with the maker over the editor): a
// synthetic four-pose sheet drawn here, not by the code under test, and the
// maker's six steps from the description to the saved character.
import { expect } from "@playwright/test";

/** Four outlined figures on near-white, the fourth pointing to the right,
 *  the mouths closed, half open, wide open, closed. Runs in the page; the
 *  PNG as base64. */
export function drawSheet() {
  const w = 1536;
  const h = 1024;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#fefefe";
  x.fillRect(0, 0, w, h);
  const H = 560;
  const foot = 880;
  for (const k of [0, 1, 2, 3]) {
    const cx = (k + 0.5) * (w / 4);
    x.lineWidth = 6;
    x.strokeStyle = "#221a14";
    x.fillStyle = "#d67a30";
    x.beginPath();
    x.ellipse(cx, foot - H * 0.33, H * 0.17, H * 0.33, 0, 0, Math.PI * 2);
    x.fill();
    x.stroke();
    x.beginPath();
    x.arc(cx, foot - H * 0.8, H * 0.15, 0, Math.PI * 2);
    x.fill();
    x.stroke();
    if (k === 3) {
      x.beginPath();
      x.rect(cx + H * 0.12, foot - H * 0.55, H * 0.2, H * 0.06);
      x.fill();
      x.stroke();
    }
    x.fillStyle = "#461616";
    x.fillRect(cx - 20, foot - H * 0.74, 40, k === 1 ? 10 : k === 2 ? 22 : 3);
  }
  return c.toDataURL("image/png").split(",")[1];
}

/** The same four figures above four more, with a staff on the left: from
 *  behind (the staff on the right), stepping, with the staff raised between
 *  the feet of the row above, and leaning back. `wrongHand` leaves the staff
 *  of the back where it is seen from the front. Runs in the page; the PNG as
 *  base64. */
export function drawTwoRows(wrongHand = false) {
  const w = 1536;
  const h = 1024;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#fefefe";
  x.fillRect(0, 0, w, h);
  const H = 420;
  x.lineWidth = 5;
  x.strokeStyle = "#221a14";
  for (let k = 0; k < 8; k++) {
    const cx = ((k % 4) + 0.5) * (w / 4);
    const foot = k < 4 ? 450 : 990;
    const isBack = k === 4;
    const lean = k === 7 ? -18 : 0;
    /** @param {string} fill @param {() => void} trace */
    const inked = (fill, trace) => {
      x.fillStyle = fill;
      x.beginPath();
      trace();
      x.fill();
      x.stroke();
    };
    const step = k === 5 ? 34 : 0;
    for (const side of [-1, 1]) {
      inked("#3d4f7a", () =>
        x.rect(cx + side * (26 + step) - 18, foot - H * 0.3, 36, H * 0.3),
      );
    }
    inked(isBack ? "#a8561c" : "#d67a30", () =>
      x.rect(cx - 62 + lean / 2, foot - H * 0.7, 124, H * 0.42),
    );
    inked(isBack ? "#5a3418" : "#f0c090", () =>
      x.arc(cx + lean, foot - H * 0.84, H * 0.16, 0, Math.PI * 2),
    );
    const side = isBack && !wrongHand ? 1 : -1;
    const up = k === 6 ? H * 0.55 : 0;
    inked("#d67a30", () =>
      x.rect(cx + side * 80 - 22, foot - H * 0.55 - up / 2, 44, 20 + up / 2),
    );
    inked("#8a6a3a", () =>
      x.rect(cx + side * 96 - 5, foot - H * 0.8 - up / 2, 10, H * 0.7),
    );
    if (k === 3) inked("#d67a30", () => x.rect(cx + 50, foot - 250, 90, 26));
    if (isBack) continue;
    x.fillStyle = "#221a14";
    for (const eye of [-22, 22]) {
      x.fillRect(cx + eye - 5 + lean, foot - H * 0.89, 10, 12);
    }
    x.fillStyle = "#461616";
    x.fillRect(cx - 18 + lean, foot - H * 0.79, 36, [3, 10, 22, 3][k] ?? 5);
  }
  return c.toDataURL("image/png").split(",")[1];
}

/** A square sheet of 4 x 4: the eight of a sheet of two rows, and below them
 *  strike, cast, guard, kneeling, sitting (with a loose knife before it) and
 *  three that lie, a loose knife in front of each. Transparent. Runs in the
 *  page; the PNG as base64. */
export function drawSixteen() {
  const cell = 512;
  const c = document.createElement("canvas");
  c.width = 4 * cell;
  c.height = 4 * cell;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.lineWidth = 5;
  x.strokeStyle = "#221a14";
  /** @param {string} fill @param {() => void} trace */
  const inked = (fill, trace) => {
    x.fillStyle = fill;
    x.beginPath();
    trace();
    x.fill();
    x.stroke();
  };
  /** A figure 400 high whose feet stand at 0. @param {number} k */
  const figure = (k) => {
    const isBack = k === 4;
    const step = k === 5 || k === 8 ? 34 : 0;
    for (const side of [-1, 1]) {
      inked("#3d4f7a", () => x.rect(side * (26 + step) - 18, -120, 36, 118));
    }
    inked(isBack ? "#a8561c" : "#d67a30", () => x.rect(-62, -285, 124, 170));
    inked(isBack ? "#5a3418" : "#f0c090", () =>
      x.arc(0, -340, 60, 0, Math.PI * 2),
    );
    if (isBack) return;
    x.fillStyle = "#221a14";
    for (const eye of [-22, 22]) x.fillRect(eye - 5, -360, 10, 12);
    x.fillStyle = "#461616";
    x.fillRect(-18, -318, 36, [3, 10, 22, 3][k] ?? 5);
  };
  /** @param {number} from @param {number} to @param {number} y */
  const knife = (from, to, y) =>
    inked("#8a6a3a", () => x.rect(from, y, to - from, 10));
  for (let k = 0; k < 16; k++) {
    x.save();
    x.translate(((k % 4) + 0.5) * cell, (Math.floor(k / 4) + 0.95) * cell);
    if (k < 11) figure(k);
    if (k === 3) inked("#d67a30", () => x.rect(50, -250, 90, 26));
    if (k === 6 || k === 9) inked("#d67a30", () => x.rect(64, -430, 26, 190));
    if (k === 7) inked("#b02020", () => x.rect(-40, -240, 80, 20));
    if (k === 8) knife(50, 235, -240);
    if (k === 10) inked("#d67a30", () => x.rect(50, -270, 70, 90));
    if (k === 11 || k === 12) {
      x.save();
      x.translate(0, k === 11 ? 0 : -30);
      x.scale(1, 0.65);
      figure(k);
      x.restore();
      if (k === 12) knife(-60, 80, -18);
    }
    if (k > 12) {
      x.save();
      x.translate(k === 14 ? -200 : 200, -100);
      x.rotate(k === 14 ? Math.PI / 2 : -Math.PI / 2);
      figure(k);
      x.restore();
      knife(-70, 90, -20);
    }
    x.restore();
  }
  return c.toDataURL("image/png").split(",")[1];
}

/**
 * The maker's steps from the first one to the saved character: describe,
 * skip the prompt and the image AI, bring the sheet in, keep the cut, name
 * and save. `maker` is the maker's page, or its frame over the editor;
 * `page` draws the sheet.
 * @param {import("@playwright/test").Page | import("@playwright/test").FrameLocator} maker
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 */
export async function makeCharacter(maker, page, name) {
  await maker.locator("#desc").fill("a friendly fox ranger with a green hat");
  for (let i = 0; i < 3; i++) await maker.locator("#nextBtn").click();
  await expect(maker.locator('[data-panel="3"]')).toBeVisible();
  const b64 = await page.evaluate(drawSheet);
  await maker.locator("#picFile").setInputFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
  // The cut runs in a worker. Over the editor the 3D view stops drawing
  // while the maker shows; measured on a desktop at 1440 x 900, the cut
  // took 1.0-1.4 s that way against 12-23 s beside a software-drawn view,
  // so 20 s leaves a slower runner room. A cut that failed says so in the
  // maker, and that text is what the failure shows.
  await expect(
    maker.locator('[data-panel="4"]:not([hidden]), #cutErr:not([hidden])'),
  ).toBeVisible({ timeout: 20_000 });
  await expect(maker.locator("#cutErr")).toBeHidden();
  await expect(maker.locator('[data-panel="4"]')).toBeVisible();
  await maker.locator("#nextBtn").click();
  await maker.locator("#charName").fill(name);
  await maker.locator("#nextBtn").click();
  // Writing the pictures: measured 0.1 s with the 3D view paused, 19 s
  // beside it drawing.
  await expect(maker.locator("#savedBox")).toContainText(
    `${name} is on this device now`,
    { timeout: 20_000 },
  );
}
