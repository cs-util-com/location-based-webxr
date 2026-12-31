// @ts-check
import { readFileSync, writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { expect, test } from "@playwright/test";
import {
  drawGuardSheet,
  drawSheet,
  drawTwoRows,
  makeCharacter,
} from "./character-sheet.js";

/**
 * Why this test matters: the rules of the skeleton have unit tests, but only a
 * browser shows that a finger on a zoomed picture arrives at the point it is
 * on, that the names can be read on a phone, and that a copy follows.
 */

/** @typedef {import("@playwright/test").Page} Page */

/** @template T @param {Page} page @param {(probe: any) => T} what */
const ask = (page, what) =>
  page.evaluate(`(${what.toString()})(/** @type {any} */ (window).__skeleton)`);
/** @param {Page} page */
async function isReady(page) {
  await page.waitForFunction(() => "__skeleton" in window);
  await expect
    .poll(() => ask(page, (p) => p.isReady()), { timeout: 20_000 })
    .toBe(true);
}

/** @param {Page} page @param {{x: number, y: number}} from
 *  @param {{x: number, y: number}} to */
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
}

test("names, a point after zooming in, a copy beside, and a setting @pr", async ({
  page,
}) => {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "Ada, arms apart" }).click();
  await expect(page.locator("#figure")).toHaveText("Ada, arms apart");
  await isReady(page);

  // All fifteen names, none over another one.
  const names = page.locator(".name:visible");
  await expect(names).toHaveCount(15);
  const boxes = await names.evaluateAll((all) =>
    all.map((one) => one.getBoundingClientRect().toJSON()),
  );
  boxes.forEach((a, i) => {
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(a.right).toBeLessThanOrEqual(390);
    for (const b of boxes.slice(i + 1)) {
      const isApart =
        a.right <= b.left ||
        b.right <= a.left ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5;
      expect(isApart).toBe(true);
    }
  });

  // Zoomed in on a hand, which then goes as far as the finger does.
  const far = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  const before = /** @type {any} */ (await ask(page, (p) => p.state().view));
  // A wheel tells whole pixels only.
  const wheel = { x: Math.round(far.x), y: Math.round(far.y) };
  await page.mouse.move(wheel.x, wheel.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
  await expect
    .poll(() => ask(page, (p) => p.state().view.px))
    .toBeGreaterThan(2000);
  const hand = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  const { px } = /** @type {any} */ (await ask(page, (p) => p.state().view));
  const times = px / before.px;
  expect(hand.x).toBeCloseTo(wheel.x + (far.x - wheel.x) * times, 0);
  expect(hand.y).toBeCloseTo(wheel.y + (far.y - wheel.y) * times, 0);
  await drag(
    page,
    { x: hand.x + 6, y: hand.y + 6 },
    { x: hand.x + 66, y: hand.y + 86 },
  );
  await expect(page.locator('[data-point="handR"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(async () => {
      const at = /** @type {any} */ (
        await ask(page, (p) => p.pointAt("handR"))
      );
      return Math.hypot(at.x - hand.x - 60, at.y - hand.y - 80);
    })
    .toBeLessThan(1);
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  // Everything, then the figure again, and a copy right beside it.
  await page.getByRole("button", { name: "Show everything" }).click();
  await page.getByRole("button", { name: "Show the figure" }).click();
  await expect(page.locator(".name:visible")).toHaveCount(15);
  const copy = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  const beside = { x: 330, y: 340 };
  // By its chest: its middle is at the edge of what the card leaves free.
  await drag(page, { x: copy.x, y: copy.y - 40 }, { x: 330, y: 300 });
  await page.mouse.up();
  const now = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  expect(Math.hypot(now.x - beside.x, now.y - beside.y)).toBeLessThan(1);
  // Its ring turns it.
  const knob = /** @type {any} */ (await ask(page, (p) => p.knobAt()));
  await drag(page, knob, { x: knob.x - 60, y: knob.y - 10 });
  await page.mouse.up();
  await expect
    .poll(() => ask(page, (p) => p.state().moved.turning.turnDeg))
    .toBeGreaterThan(180);

  // The walk of an arm that is held still.
  const swing = () =>
    ask(page, (p) => {
      const all = [0, 0.2, 0.4, 0.6].map(
        (part) => p.momentOf("walking", part).limbs.armR.upper,
      );
      return Math.max(...all) - Math.min(...all);
    });
  await expect.poll(swing).toBeGreaterThan(0.1);
  await page.locator('[data-point="elbowR"]').click();
  await page.getByRole("button", { name: "is held still" }).click();
  await expect.poll(swing).toBe(0);

  // Something stiff in the other hand, and one end of it dragged.
  // The copy is where its name was, which is there once the point is chosen.
  const left = /** @type {any} */ (await ask(page, (p) => p.pointAt("handL")));
  await page.mouse.click(left.x, left.y);
  await expect(page.locator('[data-point="handL"]')).toBeVisible();
  await page.getByRole("button", { name: "something stiff" }).click();
  await expect
    .poll(() => ask(page, (p) => p.state().skeleton.held.L !== null))
    .toBe(true);
  const tip = /** @type {any} */ (await ask(page, (p) => p.pointAt("tipL")));
  await drag(page, tip, { x: tip.x + 12, y: tip.y - 20 });
  await page.mouse.up();
  const held = () => ask(page, (p) => p.state().skeleton.held.L.tip);
  const dragged = await held();
  await expect(page.locator('[data-point="tipL"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(errors).toEqual([]);

  // All of it is there again.
  await page.reload();
  await isReady(page);
  expect(
    await ask(page, (p) => p.state().moved.turning.turnDeg),
  ).toBeGreaterThan(180);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "Ada, arms apart" }).click();
  await expect(page.locator("#figure")).toHaveText("Ada, arms apart");
  await isReady(page);
  expect(await held()).toEqual(dragged);
});

/** @param {Page} page @param {Parameters<typeof drawGuardSheet>[0]} how */
async function openSheet(page, how) {
  const b64 = await page.evaluate(drawGuardSheet, how);
  await page.locator("#file").setInputFiles({
    name: "guard.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
}

/** Drops files onto the page. @param {Page} page
 *  @param {readonly {name: string, b64: string}[]} files */
const drop = (page, files) =>
  page.evaluate((given) => {
    const all = new DataTransfer();
    for (const { name, b64 } of given) {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      all.items.add(new File([bytes], name, { type: "image/png" }));
    }
    const how = { dataTransfer: all, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new DragEvent("drop", how));
  }, files);
/** The smallest sheet, which is the quickest to cut. @param {Page} page */
const smallSheet = (page) => page.evaluate(drawSheet).then(String);

/**
 * Why this test matters: the drawings go through a worker, three textures and
 * three meshes before a strike shows its own face. Only the page shows that a
 * strike in the stance of the first drawing is bent, that a lunge is shown as
 * it is and says so, and that a sheet that was refused is no figure.
 */
test("a sheet of 16: bent in the stance, as it is in a lunge, refused in words", async ({
  page,
}) => {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await isReady(page);
  const drawings = () => ask(page, (p) => p.drawings());
  const bent = /** @type {any} */ (await drawings());
  expect(bent.count).toBe(16);
  for (const id of ["strike", "cast", "guard"]) {
    expect(bent.own[id].is).toBe("bent");
    expect(bent.own[id].share).toBeGreaterThan(0.95);
  }
  await expect(page.locator(".drawing-name")).toHaveCount(16);
  const strike = page.locator('[data-copy="strike"]');
  await expect(strike).toHaveAttribute("data-other", "");
  // The copy of the strike is seen at once, under the buttons.
  const at = /** @type {any} */ (await ask(page, (p) => p.copyAt("strike")));
  expect(at.y).toBeGreaterThan(56);
  // With everything on a phone the names of the points would cover it.
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(page.locator(".name:visible")).toHaveCount(0);
  const guessOf = () =>
    ask(page, (p) => {
      const { figure, guess } = p.state();
      return { aspect: figure.aspect, points: guess.points };
    });
  const alone = await guessOf();

  // A sheet whose strike has a stance of its own.
  await openSheet(page, { lunge: true });
  await expect
    .poll(async () => /** @type {any} */ (await drawings()).own.strike.is, {
      timeout: 20_000,
    })
    .toBe("as it is");
  await isReady(page);
  await expect(strike).toHaveAttribute("data-other", /Another stance/);
  // Its lunge reaches further, and yet each point is where it was: only the
  // mouths and the back say how the figure is cut, so that a skeleton that a
  // device kept goes on to fit.
  expect(await guessOf()).toEqual(alone);

  // One whose sword is too long for its cell is no figure at all.
  await openSheet(page, { isOut: true });
  const status = page.locator("#status");
  await expect(status).toContainText("cell of its own", { timeout: 20_000 });
  await expect(status).toContainText("10 (cast) reaches out");
  expect(/** @type {any} */ (await drawings()).own.strike.is).toBe("as it is");
  await expect(status).toHaveClass(/dismissable/);
  await status.click();
  await expect(status).toBeHidden();
  expect(errors).toEqual([]);
});

/** One figure and nothing else. Runs in the page; the PNG as base64. */
function drawAlone() {
  const c = document.createElement("canvas");
  [c.width, c.height] = [300, 600];
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#a33b2e";
  x.arc(150, 100, 60, 0, 7);
  x.fill();
  x.fillRect(135, 150, 30, 40);
  x.fillRect(80, 180, 140, 220);
  for (const left of [90, 160]) x.fillRect(left, 390, 50, 190);
  return c.toDataURL("image/png").split(",")[1];
}

/** Why this test matters: a saved character has its drawings in three kinds of
 *  files, and one figure alone must still open as one. */
test("a saved character has all its drawings, a single figure has none", async ({
  page,
}) => {
  await page.goto("/characters.html?start=new");
  await page.locator("#desc").fill("a guard");
  for (let i = 0; i < 3; i++) await page.locator("#nextBtn").click();
  const b64 = await page.evaluate(drawGuardSheet, {});
  await page.locator("#picFile").setInputFiles({
    name: "guard.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
  await expect(page.locator('[data-panel="4"]')).toBeVisible({
    timeout: 20_000,
  });
  await page.locator("#nextBtn").click();
  await page.locator("#charName").fill("Gerd");
  await page.locator("#nextBtn").click();
  await expect(page.locator("#savedBox")).toContainText("Gerd is on", {
    timeout: 20_000,
  });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("Gerd");
  const saved = /** @type {any} */ (await ask(page, (p) => p.drawings()));
  expect(saved.count).toBe(16);
  expect(saved.own.strike.is).toBe("bent");

  const one = await page.evaluate(drawAlone);
  await page.locator("#file").setInputFiles({
    name: "alone.png",
    mimeType: "image/png",
    buffer: Buffer.from(/** @type {string} */ (one), "base64"),
  });
  await expect(page.locator("#figure")).toHaveText("alone", {
    timeout: 20_000,
  });
  await isReady(page);
  expect(await ask(page, (p) => p.drawings().count)).toBe(0);
});

// Why: the skeleton is kept by one page, put into a file and taken away by
// another, and read again by the first. Only a browser has all of them, with
// the storage that they share.
test("a corrected point goes with the character's file and comes back with it", async ({
  page,
}) => {
  const kept = () =>
    page.evaluate(() =>
      Object.entries(localStorage).filter(([key]) =>
        key.startsWith("theater-skeleton.saved:"),
      ),
    );
  const openRita = async () => {
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    await page.locator("#figure").click();
    await page
      .locator("#who")
      .getByRole("button", { name: /^Ranger Rita/ })
      .click();
    await expect(page.locator("#figure")).toHaveText("Ranger Rita");
    await isReady(page);
  };
  const hand = () => ask(page, (p) => p.state().skeleton.points.handR);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/characters.html");
  await page.locator("#makeBtn").click();
  await makeCharacter(page, page, "Ranger Rita");

  await openRita();
  const guessed = await hand();
  const at = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  await drag(page, at, { x: at.x + 14, y: at.y - 24 });
  await page.mouse.up();
  const corrected = await hand();
  expect(corrected).not.toEqual(guessed);
  const [[oldKey, text]] = await kept();

  await page.goto("/characters.html");
  const row = page.locator("#libList li", { hasText: "Ranger Rita" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row.locator('[data-act="file"]').click(),
  ]);
  const file = await download.path();
  await row.locator('[data-act="delete"]').click();
  await row.locator("[data-ok]").click();
  await expect(row).toHaveCount(0);
  expect(await kept()).toEqual([]);

  await page.locator("#impFile").setInputFiles(file);
  await expect(row).toBeVisible();
  const [[newKey, again]] = await kept();
  expect(newKey).not.toBe(oldKey);
  expect(JSON.parse(again)).toEqual(JSON.parse(text));
  await openRita();
  expect(await hand()).toEqual(corrected);
});

/** Why this test matters: a person who brings a character to a device whose small
 *  storage is full keeps the character and loses its corrected skeleton. Only
 *  these words say so. */
test("an import whose skeleton finds no room says so", async ({ page }) => {
  await page.goto("/characters.html");
  await page.locator("#makeBtn").click();
  await makeCharacter(page, page, "Ranger Rita");
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("Ranger Rita");
  const at = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  await drag(page, at, { x: at.x + 14, y: at.y - 24 });
  await page.mouse.up();

  await page.goto("/characters.html");
  const row = page.locator("#libList li", { hasText: "Ranger Rita" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row.locator('[data-act="file"]').click(),
  ]);
  const file = await download.path();
  await page.evaluate(() => {
    // Smaller and smaller pieces, until not one more character fits.
    for (let size = 1 << 20; size >= 1; size = Math.floor(size / 2)) {
      try {
        for (let n = 0; ; n++) {
          localStorage.setItem(`full-${size}-${n}`, "x".repeat(size));
        }
      } catch {
        // This size does not fit any more.
      }
    }
  });
  await page.locator("#impFile").setInputFiles(file);
  await expect(
    page.getByText("Its skeleton could not be kept on this device."),
  ).toBeVisible();
  await expect(row).toHaveCount(2);
});

/** Every file that is written waits until `release` is called.
 *  @param {Page} page */
async function holdWrites(page) {
  await page.evaluate(() => {
    const all = /** @type {any} */ (window);
    const { prototype } = FileSystemFileHandle;
    const write = prototype.createWritable;
    /** @type {Promise<void>} */
    const held = new Promise((done) => {
      all.release = () => {
        prototype.createWritable = write;
        done();
      };
    });
    prototype.createWritable = async function (...args) {
      await held;
      return write.apply(this, args);
    };
  });
}
/** @param {Page} page */
const release = (page) =>
  page.evaluate(() => /** @type {any} */ (window).release());

/** No new cut of a picture that was cut already is made until `releaseCuts` is
 *  called, so that one that is being saved lets other pictures pass.
 *  @param {Page} page */
async function holdCuts(page) {
  await page.evaluate(() => {
    const { prototype } = Worker;
    const post = prototype.postMessage;
    /** @type {(() => void)[]} */
    const held = [];
    prototype.postMessage = function (
      /** @type {any} */ data,
      /** @type {any[]} */ ...rest
    ) {
      const send = () => post.call(this, data, ...rest);
      if (data?.type === "cut" && data.picture === undefined) held.push(send);
      else send();
    };
    /** @type {any} */ (window).releaseCuts = () => {
      prototype.postMessage = post;
      for (const send of held) send();
    };
  });
}
/** @param {Page} page */
const releaseCuts = (page) =>
  page.evaluate(() => /** @type {any} */ (window).releaseCuts());

/** The names in the list, with the list left open. @param {Page} page */
async function listed(page) {
  await page.locator("#figure").click();
  return page.locator("#saved b");
}

/** No file can be written until `release` is called. @param {Page} page */
const refuseWrites = (page) =>
  page.evaluate(() => {
    const { prototype } = FileSystemFileHandle;
    const write = prototype.createWritable;
    /** @type {any} */ (window).release = () => {
      prototype.createWritable = write;
    };
    prototype.createWritable = () =>
      Promise.reject(new DOMException("disk full", "QuotaExceededError"));
  });

/** Moves the right hand and gives its new place. @param {Page} page */
async function correctHand(page) {
  const at = /** @type {any} */ (await ask(page, (p) => p.pointAt("handR")));
  const hand = () => ask(page, (p) => p.state().skeleton.points.handR);
  const guessed = await hand();
  await drag(page, at, { x: at.x + 14, y: at.y - 24 });
  await page.mouse.up();
  expect(await hand()).not.toEqual(guessed);
  return hand();
}

/** Why this test matters: whoever opens a sheet and closes the page has the
 *  pictures nowhere else. The character, its name and what a finger corrected
 *  have to be there again, and there has to be one of it. */
test("a sheet that is opened is a character, also after a reload", async ({
  page,
}) => {
  // Several figures are made ready, each for seconds without a graphics card.
  test.slow();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await expect(page.locator("#rename")).toBeHidden();
  await openSheet(page, {});
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  const corrected = await correctHand(page);

  await page.getByRole("button", { name: "Give it a name" }).click();
  await page.locator("#name").fill("Gerd");
  await page.locator("#name").press("Enter");
  await expect(page.locator("#figure")).toHaveText("Gerd");

  await page.reload();
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("Gerd");
  expect(await ask(page, (p) => p.state().skeleton.points.handR)).toEqual(
    corrected,
  );
  await expect(await listed(page)).toHaveText(["Gerd"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  // Each thing to tap is as large as a finger, once the sheet has moved in:
  // on its way a button measures a hair less.
  await expect
    .poll(() =>
      page
        .locator("#who button:visible")
        .evaluateAll((all) =>
          all
            .map((one) => one.getBoundingClientRect())
            .filter(({ width, height }) => width < 44 || height < 44),
        ),
    )
    .toEqual([]);
});

/** Why this test matters: a full disk must cost neither the work on the figure
 *  nor leave two of it once there is room. */
test("a save that fails can be repeated, with what was corrected", async ({
  page,
}) => {
  // Several figures are made ready, each for seconds without a graphics card.
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await refuseWrites(page);
  await openSheet(page, {});
  const card = page.locator("#unsaved");
  await expect(card).toBeVisible({ timeout: 20_000 });
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("guard");
  const corrected = await correctHand(page);
  const again = card.getByRole("button");
  await again.click();
  await expect(page.getByText(/^guard was not saved: disk full/)).toBeVisible();
  await expect(again).toHaveText("Save it again");
  // It was disabled and is gone in the end: who uses the keyboard goes on from
  // there all the same.
  await expect(again).toBeFocused();

  await release(page);
  await again.click();
  await expect(page.locator("#figure")).toHaveText("Guide 1");
  await expect(page.locator("#figure")).toBeFocused();
  await expect(card).toBeHidden();
  await page.reload();
  await isReady(page);
  expect(await ask(page, (p) => p.state().skeleton.points.handR)).toEqual(
    corrected,
  );
  await expect(await listed(page)).toHaveText(["Guide 1"]);
});

/** Why this test matters: a save takes seconds, in which people go on
 *  correcting. What they moved then has to be with the character, whichever way
 *  the sheet is saved again and whatever is on the canvas afterwards. */
for (const way of ["by its button", "by opening its file again"]) {
  test(`a point corrected during a save counts: ${way}`, async ({
    page,
  }, testInfo) => {
    // Several figures are made ready, each for seconds without a graphics card.
    test.slow();
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    await refuseWrites(page);
    // A file of the disk: opened twice it is known again by its time.
    const file = testInfo.outputPath("guard.png");
    const b64 = await page.evaluate(drawGuardSheet, {});
    writeFileSync(file, Buffer.from(b64, "base64"));
    await page.locator("#file").setInputFiles(file);
    const card = page.locator("#unsaved");
    await expect(card).toBeVisible({ timeout: 20_000 });
    await isReady(page);
    await release(page);
    await holdWrites(page);
    const hand = () => ask(page, (p) => p.state().skeleton.points.handR);
    /** @type {unknown} */
    let corrected;
    if (way === "by its button") {
      await card.getByRole("button").click();
      await expect(card.getByRole("button")).toHaveText("Saving…");
      corrected = await correctHand(page);
      await page.locator("#figure").click();
      await page.getByRole("button", { name: "King", exact: true }).click();
      await expect(page.locator("#figure")).toHaveText("King");
      await isReady(page);
      await release(page);
      await expect(page.getByText("Saved on this device:")).toBeVisible();
    } else {
      await page.locator("#file").setInputFiles(file);
      await expect(page.locator("#status")).toHaveText("Saving…", {
        timeout: 20_000,
      });
      // The finger is still down when the save ends.
      const guessed = await hand();
      const at = /** @type {any} */ (
        await ask(page, (p) => p.pointAt("handR"))
      );
      await drag(page, at, { x: at.x + 14, y: at.y - 24 });
      corrected = await hand();
      expect(corrected).not.toEqual(guessed);
      await release(page);
      await expect(page.getByText("Saved on this device:")).toBeVisible();
      await isReady(page);
      expect(await hand()).toEqual(corrected);
      await page.mouse.up();
    }
    await page.reload();
    await isReady(page);
    await expect(page.locator("#figure")).toHaveText("Guide 1");
    expect(await hand()).toEqual(corrected);
  });
}

/** Why this test matters: whoever drops a second picture while the first is
 *  still written has both afterwards, each with its own drawings and name. */
test("a second picture during a save waits, and both are kept", async ({
  page,
}) => {
  // Several figures are made ready, each for seconds without a graphics card.
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await holdWrites(page);
  await openSheet(page, {});
  const status = page.locator("#status");
  await expect(status).toHaveText("Saving…", { timeout: 20_000 });
  const second = await page.evaluate(drawGuardSheet, { lunge: true });
  await drop(page, [{ name: "second.png", b64: String(second) }]);
  await expect(status).toHaveText(/^The picture before this one comes first/);
  await release(page);
  await expect(page.locator("#figure")).toHaveText("Guide 2", {
    timeout: 20_000,
  });
  await isReady(page);
  const strike = () => ask(page, (p) => p.drawings().own.strike.is);
  expect(await strike()).toBe("as it is");
  await expect(await listed(page)).toHaveText(["Guide 2", "Guide 1"]);
  await page
    .locator("#saved")
    .getByRole("button", { name: /^Guide 1/ })
    .click();
  await expect(page.locator("#figure")).toHaveText("Guide 1");
  await isReady(page);
  expect(await strike()).toBe("bent");
});

/** Why this test matters: a file that was removed cannot be read back, so the
 *  character may only go once nobody can undo it any more. */
test("a deleted character comes back with Undo, and goes without it", async ({
  page,
}) => {
  // Several figures are made ready, each for seconds without a graphics card.
  test.slow();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await isReady(page);
  const corrected = await correctHand(page);
  const kept = () =>
    page.evaluate(
      () =>
        Object.keys(localStorage).filter((key) =>
          key.startsWith("theater-skeleton.saved:"),
        ).length,
    );
  const remove = async () => {
    await page.getByRole("button", { name: "More for Guide 1" }).click();
    await expect(page.getByText(/keep their own copy/)).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
  };
  const rows = await listed(page);
  await expect(rows).toHaveCount(1);
  await remove();
  await expect(rows).toHaveCount(0);
  await expect(page.locator("#figure")).toHaveText("King");
  await page.locator("#offers").getByRole("button", { name: "Undo" }).click();
  await expect(rows).toHaveText(["Guide 1"]);
  await expect(page.locator("#figure")).toHaveText("Guide 1");
  await isReady(page);
  expect(await ask(page, (p) => p.state().skeleton.points.handR)).toEqual(
    corrected,
  );

  await remove();
  await expect.poll(kept, { timeout: 15_000 }).toBe(0);
  await page.reload();
  await isReady(page);
  await expect(await listed(page)).toHaveCount(0);
  await expect(page.locator("#saved")).toContainText("No characters are saved");
});

/** The file with other bytes in its record, as many as before.
 *  @param {Buffer} png @param {string} from @param {string} to */
function withRecord(png, from, to) {
  const at = png.indexOf(from);
  const start = png.lastIndexOf("tEXt", at) - 4;
  const end = start + 8 + png.readUInt32BE(start);
  const out = Buffer.from(png);
  out.write(to, at, "latin1");
  out.writeUInt32BE(crc32(out.subarray(start + 4, end)), end);
  return out;
}
/** The same character by a page that is not there yet. @param {Buffer} png */
const fromNewer = (png) => withRecord(png, '"format":1', '"format":9');
/** Its record cannot be read, and its name with it. @param {Buffer} png */
const withoutName = (png) => withRecord(png, '"format":1', '"format"!1');

/** Only the pixels are left of it. @param {Buffer} png */
function bare(png) {
  const kept = [png.subarray(0, 8)];
  for (let at = 8; at < png.length;) {
    const end = at + 12 + png.readUInt32BE(at);
    if (/^I/.test(png.toString("latin1", at + 4, at + 8))) {
      kept.push(png.subarray(at, end));
    }
    at = end;
  }
  return Buffer.concat(kept);
}

/** The own file of the character that `drawGuardSheet` makes, opened and saved
 *  on the page. @param {Page} page */
async function characterFile(page) {
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await isReady(page);
  await listed(page);
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as file" }).click(),
  ]);
  return readFileSync(await download.path());
}

/** Why this test matters: a character's own file that is cut like a sheet loses
 *  its corrected skeleton without a word, and nobody is asked for a missing
 *  name. */
test("a character's file opened as a picture is imported", async ({ page }) => {
  // Several figures are made ready, each for seconds without a graphics card.
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await isReady(page);
  const corrected = await correctHand(page);
  await listed(page);
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as file" }).click(),
  ]);
  const file = await download.path();
  await page.locator("#file").setInputFiles(file);
  await expect(page.getByText("Imported Guide 1 onto")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  expect(await ask(page, (p) => p.state().skeleton.points.handR)).toEqual(
    corrected,
  );
  await expect(await listed(page)).toHaveText(["Guide 1", "Guide 1"]);

  // A record that cannot be read has no name.
  const nameless = {
    name: "nameless.png",
    mimeType: "image/png",
    buffer: withoutName(readFileSync(file)),
  };
  await page.locator("#file").setInputFiles(nameless);
  const question = page.locator("#asks").getByRole("textbox");
  await expect(question).toBeFocused({ timeout: 20_000 });
  await question.fill("Gerd");
  await question.press("Enter");
  await expect(page.locator("#figure")).toHaveText("Gerd", {
    timeout: 20_000,
  });

  // Whoever closes the question has called it off. Were it still open, every
  // later picture would wait for it for ever.
  await page.locator("#file").setInputFiles(nameless);
  await expect(question).toBeFocused({ timeout: 20_000 });
  await page.locator("#asks .close").click();
  await expect(page.getByText("Not imported")).toBeVisible();
  await page.locator("#file").setInputFiles(nameless);
  await expect(question).toBeFocused({ timeout: 20_000 });
});

/** Why this test matters: many ways of sending a picture leave only its pixels.
 *  Cut as a sheet, the 16 drawings of a character's file become four pictures of
 *  three small figures each, saved as if they were a character. */
test("a file of 16 drawings that lost its record asks for the name", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const buffer = bare(await characterFile(page));
  const file = { name: "sent.png", mimeType: "image/png", buffer };
  await page.locator("#file").setInputFiles(file);
  const question = page.locator("#asks").getByRole("textbox");
  await expect(question).toBeFocused({ timeout: 20_000 });
  await expect(page.locator("#asks")).toContainText(
    "Only its upper four poses were taken",
  );
  await question.fill("Gerd");
  await question.press("Enter");
  await expect(page.locator("#figure")).toHaveText("Gerd", {
    timeout: 20_000,
  });
});

/** Why this test matters: an import sheet that stays open when it is finished
 *  with lies over the character that comes after it, and nothing behind it can
 *  be tapped. */
test("a refused import makes way for the next picture", async ({ page }) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const file = { name: "newer.png", mimeType: "image/png" };
  const buffer = fromNewer(await characterFile(page));
  const b64 = await smallSheet(page);
  await page.locator("#file").setInputFiles({ ...file, buffer });
  const refusal = page.locator("#asks .errcard");
  await expect(refusal).toBeVisible({ timeout: 20_000 });
  await drop(page, [{ name: "good.png", b64 }]);
  await expect(page.locator("#figure")).toHaveText("Guide 2", {
    timeout: 20_000,
  });
  await expect(refusal).toBeHidden();
  await page.getByRole("button", { name: "Give it a name" }).click();
  await expect(page.locator("#name")).toBeFocused();
});

/** Why this test matters: of two files dropped at once the second can take the
 *  words of the refusal away and leave an empty sheet over the canvas. */
test("a refused import before a good one is told, and no sheet stays", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const good = await characterFile(page);
  await page.reload();
  await isReady(page);
  await drop(page, [
    { name: "newer.png", b64: fromNewer(good).toString("base64") },
    { name: "good.png", b64: good.toString("base64") },
  ]);
  await expect(page.getByText("Imported Guide 1 onto")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("#notes .bad")).toHaveText(
    /^newer\.png was not imported: .*made by a newer version.*Update this page/,
  );
});

/** Why this test matters: whoever is asked for a name and drops one more picture
 *  meanwhile loses the first character if the question goes away. */
test("a question for a name stays when another picture comes", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const buffer = withoutName(await characterFile(page));
  const file = { name: "nameless.png", mimeType: "image/png", buffer };
  await page.locator("#file").setInputFiles(file);
  const question = page.locator("#asks").getByRole("textbox");
  await expect(question).toBeFocused({ timeout: 20_000 });
  await question.fill("Ger");
  await drop(page, [{ name: "next.png", b64: await smallSheet(page) }]);
  await expect(page.locator("#status")).toHaveText(
    /^The picture before this one comes first/,
  );
  await expect(question).toHaveValue("Ger");
  await question.fill("Gerd");
  await question.press("Enter");
  await expect(page.getByText("Imported Gerd")).toBeVisible({
    timeout: 20_000,
  });
});

/** Why this test matters: of several pictures the one that is not kept is named
 *  only once. Those words must not be gone when the next picture is there. */
test("each picture that failed is named beside the one that was saved", async ({
  page,
}) => {
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const b64 = await smallSheet(page);
  const broken = await page.evaluate(drawGuardSheet, { isOut: true });
  // Only the first save finds no room.
  await page.evaluate(() => {
    const { prototype } = FileSystemFileHandle;
    const write = prototype.createWritable;
    prototype.createWritable = () => {
      prototype.createWritable = write;
      return Promise.reject(new DOMException("disk full"));
    };
  });
  await drop(page, [
    { name: "broken.png", b64: String(broken) },
    { name: "first.png", b64 },
    { name: "alone.png", b64: String(await page.evaluate(drawAlone)) },
    { name: "last.png", b64 },
  ]);
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 30_000,
  });
  const bad = page.locator("#notes .bad");
  await expect(bad).toHaveText([
    /^broken\.png was not opened: .*cell of its own/,
    "first was not saved: disk full. Open it again.",
    /^alone is one figure alone/,
  ]);
});

/** Deletes one of the list, which is open afterwards.
 *  @param {Page} page @param {string} name */
async function removeListed(page, name) {
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
}
/** Why this test matters: a character that is deleted while it is still being
 *  fetched must not come onto the canvas: points would be corrected on
 *  something that is gone a moment later. */
test("a character deleted while it is fetched is not shown", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const b64 = await smallSheet(page);
  await drop(
    page,
    ["a.png", "b.png", "c.png"].map((name) => ({ name, b64 })),
  );
  await expect(page.locator("#figure")).toHaveText("Guide 3", {
    timeout: 30_000,
  });
  await expect(await listed(page)).toHaveCount(3);
  // The pictures of a character are read only when the test says so.
  await page.evaluate(() => {
    const { prototype } = FileSystemFileHandle;
    const read = prototype.getFile;
    /** @type {Promise<void>} */
    const held = new Promise((done) => {
      /** @type {any} */ (window).release = done;
    });
    prototype.getFile = async function () {
      if (this.name.endsWith(".png")) await held;
      return read.call(this);
    };
  });
  await removeListed(page, "Guide 3");
  await removeListed(page, "Guide 2");
  await expect(page.locator("#saved b")).toHaveText(["Guide 1"]);
  await release(page);
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("Guide 1");
});

/** Undo stays, and with it all else that lasts six seconds, until `lapse` is
 *  called. Runs in the page. */
function holdLong() {
  const all = /** @type {any} */ (window);
  const { setTimeout: set, clearTimeout: clear } = window;
  const held = new Map();
  all.setTimeout = (/** @type {any} */ run, /** @type {number} */ ms) => {
    const id = set(ms === 6000 ? () => {} : run, ms);
    if (ms === 6000) held.set(id, run);
    return id;
  };
  all.clearTimeout = (/** @type {number} */ id) => {
    held.delete(id);
    clear(id);
  };
  all.lapse = () => {
    const due = [...held.values()];
    held.clear();
    for (const run of due) run();
  };
}
/** @param {Page} page */
const holdUndo = (page) => page.evaluate(holdLong);
const undoOf = (/** @type {Page} */ page) =>
  page.locator("#offers").getByRole("button", { name: "Undo" });

/** The storage is full as long as there are so many characters.
 *  @param {Page} page @param {number} many */
const fullWith = (page, many) =>
  page.evaluate((most) => {
    const { prototype } = FileSystemFileHandle;
    const write = prototype.createWritable;
    prototype.createWritable = async function (...args) {
      const root = await navigator.storage.getDirectory();
      const all = /** @type {any} */ (
        await root.getDirectoryHandle("characters")
      );
      let whole = 0;
      for await (const one of all.values()) {
        // The file is there, and empty, before its record is written.
        const isWhole = await one
          .getFileHandle("character.json")
          .then((/** @type {FileSystemFileHandle} */ file) => file.getFile())
          .then(
            (/** @type {File} */ { size }) => size > 0,
            () => false,
          );
        if (isWhole) whole++;
      }
      if (whole >= most) throw new DOMException("disk full");
      return write.apply(this, args);
    };
  }, many);

/** Why this test matters: whoever deletes a character to make room for a sheet
 *  taps "Save it again" at once. Until Undo is gone there is no room: a save
 *  that does not wait is refused, and the next character is deleted in vain. */
test("saving again waits for the room of a deleted character", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await fullWith(page, 1);
  await holdUndo(page);
  await openSheet(page, {});
  const again = page.locator("#unsaved button");
  await expect(again).toBeVisible({ timeout: 20_000 });
  const rows = await listed(page);
  const close = page.locator("#who .close");
  await removeListed(page, "Guide 1");
  await close.click();
  await again.click();
  await expect(again).toHaveText("Saving…");
  // Taken back there is no room, which is said at once.
  await undoOf(page).click();
  await expect(page.getByText("guard was not saved: disk full")).toBeVisible();
  await expect(again).toHaveText("Save it again");

  await listed(page);
  await expect(rows).toHaveText(["Guide 1"]);
  await removeListed(page, "Guide 1");
  await close.click();
  await again.click();
  await expect(again).toHaveText("Saving…");
  await page.evaluate(() => /** @type {any} */ (window).lapse());
  await expect(page.locator("#unsaved")).toBeHidden({ timeout: 20_000 });
  await expect(page.locator("#figure")).toHaveText("Guide 1");
  await expect(await listed(page)).toHaveText(["Guide 1"]);
});

/** Why this test matters: a pasted picture that is not saved is nowhere but on
 *  the canvas. Undo of an older delete must not put the deleted character
 *  there. */
for (const state of ["not saved", "still being saved"]) {
  test(`Undo of a delete leaves a figure that is ${state}`, async ({
    page,
  }) => {
    test.slow();
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    await openSheet(page, {});
    const figure = page.locator("#figure");
    await expect(figure).toHaveText("Guide 1", { timeout: 20_000 });
    await holdUndo(page);
    await (state === "not saved" ? refuseWrites(page) : holdWrites(page));
    await listed(page);
    await removeListed(page, "Guide 1");
    await openSheet(page, {});
    if (state === "not saved") {
      await expect(page.locator("#unsaved")).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(page.locator("#status")).toHaveText("Saving…", {
        timeout: 20_000,
      });
    }
    await undoOf(page).click();
    await release(page);
    await isReady(page);
    if (state === "not saved") {
      await expect(page.locator("#unsaved")).toBeVisible();
      await expect(figure).toHaveText("guard");
      await expect(await listed(page)).toHaveText(["Guide 1"]);
    } else {
      await expect(figure).toHaveText("Guide 2");
      await expect(await listed(page)).toHaveText(["Guide 2", "Guide 1"]);
    }
  });
}

/** Why this test matters: a picture of one figure alone is never saved. If Undo
 *  of an older delete takes it off the canvas, a pasted one is gone. */
test("Undo of a delete leaves a figure that is alone", async ({ page }) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await drop(page, [{ name: "a.png", b64: await smallSheet(page) }]);
  const figure = page.locator("#figure");
  await expect(figure).toHaveText("Guide 1", { timeout: 20_000 });
  await holdUndo(page);
  await listed(page);
  await removeListed(page, "Guide 1");
  const b64 = String(await page.evaluate(drawAlone));
  await drop(page, [{ name: "alone.png", b64 }]);
  await expect(figure).toHaveText("alone", { timeout: 20_000 });
  await isReady(page);
  await undoOf(page).click();
  await expect(await listed(page)).toHaveText(["Guide 1"]);
  await isReady(page);
  await expect(figure).toHaveText("alone");
});

/** Why this test matters: the copies stand still during a save. One that a
 *  finger drags has to follow all the same, or its name goes on without it. */
test("a copy that is dragged during a save follows", async ({ page }) => {
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await page.getByRole("button", { name: "Show everything" }).click();
  await holdWrites(page);
  const b64 = await smallSheet(page);
  await drop(page, [{ name: "guard.png", b64 }]);
  await expect(page.locator("#status")).toHaveText("Saving…", {
    timeout: 20_000,
  });
  const at = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  // Each picture that is drawn has an object of its own.
  await page.evaluate(() => {
    const all = /** @type {any} */ (window);
    all.last = all.__skeleton.cost();
  });
  await drag(page, at, { x: at.x + 60, y: at.y + 20 });
  await page.waitForFunction(() => {
    const all = /** @type {any} */ (window);
    return all.__skeleton.cost() !== all.last;
  });
  await page.mouse.up();
  const now = /** @type {any} */ (await ask(page, (p) => p.copyAt("turning")));
  expect(now.x - at.x).toBeCloseTo(60, 0);
  await release(page);
});

/** Why this test matters: the copies stand still during a save, which takes
 *  seconds. A copy that is tapped then has to answer like any other time. */
for (const way of ["is tapped shows its ring", "gets a slider moved bends"]) {
  test(`a copy that ${way} during a save`, async ({ page }) => {
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    await page.getByRole("button", { name: "Show everything" }).click();
    await holdWrites(page);
    const b64 = await smallSheet(page);
    await drop(page, [{ name: "guard.png", b64 }]);
    await expect(page.locator("#status")).toHaveText("Saving…", {
      timeout: 20_000,
    });
    if (way === "is tapped shows its ring") {
      const at = /** @type {any} */ (
        await ask(page, (p) => p.copyAt("turning"))
      );
      await page.mouse.click(at.x, at.y);
      // What turns it is there only when the canvas was drawn with it.
      await expect.poll(() => ask(page, (p) => p.knobAt())).not.toBeNull();
    } else {
      // Each picture that is drawn has an object of its own.
      await page.evaluate(() => {
        const all = /** @type {any} */ (window);
        all.last = all.__skeleton.cost();
      });
      await page.locator("#strength").fill("0.4");
      await page.waitForFunction(() => {
        const all = /** @type {any} */ (window);
        return all.__skeleton.cost() !== all.last;
      });
    }
    await release(page);
  });
}

/** Why this test matters: the description on the maker's page has to be here,
 *  and whoever has no clipboard needs the text selected to copy it by hand. */
test("a new character: the kept description, and the prompt by hand", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await page.goto("/characters.html?start=new");
  await page.locator("#desc").fill("a guard with a lamp");
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await page.locator("#figure").click();
  await page.getByRole("button", { name: "New character" }).click();
  const text = page.locator("#description");
  await expect(text).toHaveValue("a guard with a lamp");
  await text.fill("a guard with a bell");
  await page.getByRole("button", { name: "Copy the prompt" }).click();
  await expect(page.locator("#copy-note")).toBeVisible();
  expect(await page.evaluate(() => String(getSelection()))).toContain(
    "a guard with a bell",
  );
  await page.goto("/characters.html?start=new");
  await expect(page.locator("#desc")).toHaveValue("a guard with a bell");
});

/** @param {Page} page */
async function showAll(page) {
  const all = page.getByRole("button", { name: "Show everything" });
  // It is there only while something is out of sight, and gone in the very
  // frame that draws all of it.
  if (await all.isVisible()) await all.click();
  await expect(all).toBeHidden();
}
/** Taps a drawing of the sheet. @param {Page} page @param {number} index */
async function tapDrawing(page, index) {
  await showAll(page);
  const { x, y } = /** @type {any} */ (
    await page.evaluate(
      (i) => /** @type {any} */ (window).__skeleton.drawingAt(i),
      index,
    )
  );
  await page.mouse.click(x, y);
}
/** The same, which opens it. @param {Page} page @param {number} index */
async function openDrawing(page, index) {
  await tapDrawing(page, index);
  const panel = page.locator("#drawing");
  await expect(panel).toBeVisible();
  return panel;
}
/** Where a point is in the pixels of the resting drawing, from its crown and
 *  its middle, whatever the edge of its picture is. @param {Page} page */
const handOnFigure = (page) =>
  ask(page, (p) => {
    const { figure, skeleton } = p.state();
    const { crown, feet, middle } = figure.rest;
    const [x, y] = skeleton.points.handR;
    return [x - middle, y - crown].map((v) => v / (feet - crown));
  });

/** Why this test matters: a back that was drawn wrong is the reason to leave a
 *  drawing out. It must be possible to change one's mind a day later, and the
 *  points that were put right must not move by it. */
test("a back is left out, and taken in again after a reload", async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  await correctHand(page);
  const hand = /** @type {any} */ (await handOnFigure(page));

  const panel = await openDrawing(page, 4);
  await expect(panel.locator("h2")).toHaveText("back");
  await panel.getByRole("button", { name: "Leave it out" }).click();
  await expect(panel.locator("#is-out")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Take it in" })).toBeFocused();
  await panel.getByRole("button", { name: "Close" }).click();
  const caption = page.locator(".drawing-name", { hasText: /^back$/ });
  await expect(caption).toHaveAttribute("data-note", "left out");

  await page.reload();
  await isReady(page);
  await expect(caption).toHaveAttribute("data-note", "left out");
  const after = /** @type {any} */ (await handOnFigure(page));
  hand.forEach((/** @type {number} */ v, /** @type {number} */ i) =>
    expect(after[i]).toBeCloseTo(v, 5),
  );
  await openDrawing(page, 4);
  await panel.getByRole("button", { name: "Take it in again" }).click();
  await expect(
    panel.getByRole("button", { name: "Leave it out" }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(caption).toHaveAttribute("data-note", "");

  // The first row carries the figure.
  await openDrawing(page, 0);
  await expect(panel.locator("#why-it-stays")).toContainText("cannot be left");
  await expect(panel.locator("#leave-out")).toBeHidden();
});

/** Why this test matters: a new cut makes a new character on the device. For
 *  the person it is the same one: with its name, its points and the way back,
 *  and once. */
test("a new cut keeps the name, a corrected point and Undo", async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  await correctHand(page);
  await page.getByRole("button", { name: "Give it a name" }).click();
  await page.locator("#name").fill("Gerd");
  await page.locator("#name").press("Enter");
  await expect(page.locator("#figure")).toHaveText("Gerd");
  const idOf = () => ask(page, (p) => p.state().figure.libraryId);
  const first = await idOf();
  const hand = /** @type {any} */ (await handOnFigure(page));

  const panel = await openDrawing(page, 0);
  await panel.getByText("Adjust the cut").click();
  await expect(panel.locator("#no-picture")).toBeHidden();
  await expect(panel.locator("#feet-light")).toBeInViewport();
  await panel.locator("#rEdge").fill("60");
  await expect(panel.locator("#cutStatus")).toContainText("Updated.", {
    timeout: 20_000,
  });
  // Nothing is saved while the sliders move.
  expect(await idOf()).toBe(first);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Saved with the new cut: Gerd")).toBeVisible({
    timeout: 20_000,
  });
  await expect.poll(idOf).not.toBe(first);
  await isReady(page);
  const moved = /** @type {any} */ (await handOnFigure(page));
  hand.forEach((/** @type {number} */ v, /** @type {number} */ i) =>
    expect(moved[i]).toBeCloseTo(v, 2),
  );
  await expect(await listed(page)).toHaveText(["Gerd"]);
  await page.locator("#who").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await page.getByRole("button", { name: "Redo" }).click();

  await page.reload();
  await isReady(page);
  await expect(page.locator("#figure")).toHaveText("Gerd");
  const again = /** @type {any} */ (await handOnFigure(page));
  moved.forEach((/** @type {number} */ v, /** @type {number} */ i) =>
    expect(again[i]).toBeCloseTo(v, 5),
  );
  // Its picture is not open any more. Who saw the sliders a moment ago is told
  // where they are.
  await openDrawing(page, 0);
  await expect(panel.locator("#adjust")).toBeHidden();
  await expect(panel.locator("#no-picture")).toContainText(
    "open its picture again",
  );
});

/** Why this test matters: without a mouse the way back from the start of the
 *  page is seventeen steps, after each drawing that is looked at. */
test("the keyboard is at the drawing again when its sheet closes", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  const caption = page.locator(".drawing-name", { hasText: /^back$/ });
  const panel = page.locator("#drawing");
  await caption.focus();
  await caption.press("Enter");
  await panel.getByRole("button", { name: "Leave it out" }).press("Enter");
  await expect(panel.getByRole("button", { name: "Take it in" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(caption).toBeFocused();

  await caption.press("Enter");
  await panel.getByText("Adjust the cut").press("Enter");
  await panel.locator("#rEdge").fill("60");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  await expect(caption).toBeFocused();
});

/** Opens a sheet and moves a slider of its cut, which is not saved yet: the
 *  sheet with the slider is still open. `name`: what the character is called
 *  then. @param {Page} page */
async function movedCut(page, name = "Guide 1") {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.getByText(`Saved on this device: ${name}`)).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  const panel = await openDrawing(page, 0);
  await panel.getByText("Adjust the cut").click();
  await panel.locator("#rEdge").fill("60");
  await expect(panel.locator("#cutStatus")).toContainText("Updated.", {
    timeout: 20_000,
  });
  return panel.getByRole("button", { name: "Close" });
}

/** Why this test matters: who deletes a character to make room for a new cut
 *  has done what helps, and must not be told once more that there is none. */
test("saving a cut again waits for the room of a deleted character", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await drop(page, [{ name: "a.png", b64: await smallSheet(page) }]);
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  const close = await movedCut(page, "Guide 2");
  await fullWith(page, 2);
  await holdUndo(page);
  await close.click();
  const again = page.locator("#unsaved button");
  await expect(again).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#unsaved p")).toHaveText(
    "The new cut of Guide 2 is not saved: disk full",
  );
  await listed(page);
  await removeListed(page, "Guide 1");
  await page.locator("#who .close").click();
  await again.click();
  await expect(page.locator("#status")).toHaveText("Saving the new cut…");
  await expect(page.locator("#unsaved")).toBeHidden();
  // Whoever looks at another figure meanwhile has asked for the cut all the
  // same.
  await page.locator("#figure").click();
  await page.locator("#built-in button").first().click();
  await expect(page.locator("#status")).toHaveText(
    "Saving the new cut of Guide 2…",
    { timeout: 20_000 },
  );
  await page.evaluate(() => /** @type {any} */ (window).lapse());
  await expect(page.getByText("Saved with the new cut: Guide 2")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("#unsaved")).toBeHidden();
  await expect(await listed(page)).toHaveText(["Guide 2"]);
});

/** Why this test matters: a new cut is another character on the device, and the
 *  one before it is removed. Whoever looks at that one and corrects a point,
 *  because something else was asked for meanwhile, corrects nothing. */
for (const way of ["a picture that is refused", "the same one in the list"]) {
  test(`a point is kept after a new cut during which came ${way}`, async ({
    page,
  }) => {
    test.slow();
    const close = await movedCut(page);
    const idOf = () => ask(page, (p) => p.state().figure.libraryId);
    const first = await idOf();
    const broken = String(await page.evaluate(drawGuardSheet, { isOut: true }));
    await holdWrites(page);
    await close.click();
    if (way === "the same one in the list") {
      const rows = await listed(page);
      await rows.filter({ hasText: "Guide 1" }).click();
      await expect(
        page.getByText("Guide 1 is being saved. Try it again in a moment."),
      ).toBeVisible();
      await page.locator("#who .close").click();
    } else {
      await drop(page, [{ name: "broken.png", b64: broken }]);
    }
    await release(page);
    await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible(
      { timeout: 20_000 },
    );
    if (way === "a picture that is refused") {
      await expect(page.locator("#status.bad")).toHaveText(/^broken\.png/, {
        timeout: 20_000,
      });
    }
    await isReady(page);
    expect(await idOf()).not.toBe(first);
    const corrected = await correctHand(page);
    await page.reload();
    await isReady(page);
    await expect(page.locator("#figure")).toHaveText("Guide 1");
    expect(await ask(page, (p) => p.state().skeleton.points.handR)).toEqual(
      corrected,
    );
    await expect(await listed(page)).toHaveText(["Guide 1"]);
  });
}

/** Why this test matters: a new cut that is saved behind another figure takes
 *  long, a quarter of a minute beside moving copies. Who sees no word of it
 *  closes the page, and the cut is gone. */
test("a new cut that is saved behind another figure is told, and nothing moves", async ({
  page,
}) => {
  test.slow();
  const close = await movedCut(page);
  await holdWrites(page);
  await close.click();
  await page.locator("#figure").click();
  await page.locator("#built-in button").first().click();
  const status = page.locator("#status");
  await expect(status).toHaveText("Saving the new cut of Guide 1…", {
    timeout: 20_000,
  });
  await isReady(page);
  const isMoving = () =>
    page.evaluate(async () => {
      const probe = /** @type {any} */ (window).__skeleton;
      const before = probe.cost();
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      return probe.cost() !== before;
    });
  await expect.poll(isMoving).toBe(false);
  await expect(status).toBeVisible();
  await release(page);
  await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await expect(status).toBeHidden();
  await expect.poll(isMoving).toBe(true);
});

/** Moves the slider of the open sheet and closes it. The new cut is asked for
 *  and not made: `holdCuts`. @param {Page} page */
async function closeWithHeldCut(page) {
  await holdCuts(page);
  const panel = page.locator("#drawing");
  await panel.locator("#rEdge").fill("80");
  await panel.getByRole("button", { name: "Close" }).click();
}
const BEING_SAVED = "Guide 1 is being saved. Try it again in a moment.";
/** Neither the canvas nor the keyboard opens a drawing now, and the page says
 *  why. @param {Page} page */
async function opensNoDrawing(page) {
  const words = page.getByText(BEING_SAVED);
  await tapDrawing(page, 0);
  await expect(words).toBeVisible();
  await page.locator(".drawing-name").first().press("Enter");
  await expect(page.locator("#drawing")).toBeHidden();
}

/** Why this test matters: a new cut that is finished while another one is being
 *  saved would be dropped, although its sheet says that it is saved when that
 *  closes. So nothing of a cut can be changed until then, also on another
 *  figure, and the page says so. */
test("no cut is changed while that of another figure is being saved", async ({
  page,
}) => {
  test.slow();
  await movedCut(page);
  await closeWithHeldCut(page);
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 2", {
    timeout: 20_000,
  });
  const status = page.locator("#status");
  await expect(status).toHaveText("Saving the new cut of Guide 1…");
  await isReady(page);
  await opensNoDrawing(page);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "How it talks" }).click();
  await expect(page.locator("#talk")).toBeHidden();
  await expect(page.locator("#menu").getByText(BEING_SAVED)).toBeVisible();
  await page.locator("#menu .close").click();

  // It counts until the last file is written.
  await holdWrites(page);
  await releaseCuts(page);
  await opensNoDrawing(page);
  await release(page);
  await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await expect(status).toBeHidden();
  const panel = await openDrawing(page, 0);
  await panel.getByText("Adjust the cut").click();
  await panel.locator("#rEdge").fill("60");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Saved with the new cut: Guide 2")).toBeVisible({
    timeout: 20_000,
  });
});

/** Why this test matters: a picture that is refused leaves the character on the
 *  canvas, idle, while its own cut is being saved. A second cut of it was lost
 *  behind words that read as if it were saved, and "Leave it out" said that the
 *  character is not on this device. */
test("no cut is changed while that of the same figure is being saved", async ({
  page,
}) => {
  test.slow();
  await movedCut(page);
  const idOf = () => ask(page, (p) => p.state().figure.libraryId);
  const first = await idOf();
  const broken = String(await page.evaluate(drawGuardSheet, { isOut: true }));
  await closeWithHeldCut(page);
  await holdWrites(page);
  await drop(page, [{ name: "broken.png", b64: broken }]);
  await expect(page.locator("#status")).toHaveText(
    "Saving the new cut of Guide 1…",
    { timeout: 20_000 },
  );
  await opensNoDrawing(page);
  await releaseCuts(page);
  await opensNoDrawing(page);
  await release(page);
  await expect.poll(idOf, { timeout: 20_000 }).not.toBe(first);
  await isReady(page);
  // The very next try does what it says.
  const panel = await openDrawing(page, 4);
  await panel.getByRole("button", { name: "Leave it out" }).click();
  await expect(panel.locator("#is-out")).toBeVisible();
  await expect(page.getByText("Nothing was changed")).toHaveCount(0);
});

/** Why this test matters: a note about a full disk goes away after some seconds.
 *  Whoever still looks at the character needs the button for another try, also
 *  when a picture was refused in between. */
test("a new cut that fails behind a refused picture can be saved again", async ({
  page,
}) => {
  test.slow();
  await movedCut(page);
  const broken = String(await page.evaluate(drawGuardSheet, { isOut: true }));
  await closeWithHeldCut(page);
  await refuseWrites(page);
  await drop(page, [{ name: "broken.png", b64: broken }]);
  await expect(page.locator("#status")).toHaveText(
    "Saving the new cut of Guide 1…",
    { timeout: 20_000 },
  );
  await releaseCuts(page);
  await expect(page.locator("#unsaved p")).toHaveText(
    "The new cut of Guide 1 is not saved: disk full",
    { timeout: 20_000 },
  );
  // What was refused is told as well.
  await expect(page.locator("#status.bad")).toHaveText(/^broken\.png/);
  await release(page);
  await page.getByRole("button", { name: "Save it again" }).click();
  await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("#unsaved")).toBeHidden();
});

/** Why this test matters: a name is given while a cut waits for room on the
 *  disk. Words with the old one are about somebody who is not in the list. */
test("what is said of a new cut has the name of now", async ({ page }) => {
  test.slow();
  const close = await movedCut(page);
  await refuseWrites(page);
  await close.click();
  const line = page.locator("#unsaved p");
  await expect(line).toHaveText(
    "The new cut of Guide 1 is not saved: disk full",
    { timeout: 20_000 },
  );
  await release(page);
  await page.getByRole("button", { name: "Give it a name" }).click();
  await page.locator("#name").fill("Gerd");
  await page.locator("#name").press("Enter");
  await expect(line).toHaveText("The new cut of Gerd is not saved: disk full");
  await holdWrites(page);
  await page.getByRole("button", { name: "Save it again" }).click();
  await page.locator("#figure").click();
  await page.locator("#built-in button").first().click();
  await expect(page.locator("#status")).toHaveText(
    "Saving the new cut of Gerd…",
    { timeout: 20_000 },
  );
  await release(page);
  await expect(page.getByText("Saved with the new cut: Gerd")).toBeVisible({
    timeout: 20_000,
  });
});

/** Why this test matters: a browser tells the page a moment later that a sheet
 *  was closed. On a slow phone the next drawing can be open by then: a save that
 *  begins under it would drop what is moved there. */
test("a drawing that is opened at once after another keeps its sliders", async ({
  page,
}) => {
  test.slow();
  await movedCut(page);
  const idOf = () => ask(page, (p) => p.state().figure.libraryId);
  const first = await idOf();
  await page.evaluate(() => {
    const at = (/** @type {string} */ what) =>
      /** @type {HTMLElement} */ (document.querySelector(what));
    at("#drawing .close").click();
    at(".drawing-name:nth-of-type(2)").click();
  });
  const panel = page.locator("#drawing");
  await expect(panel.locator("h2")).not.toHaveText("resting");
  await expect(panel).toBeVisible();
  await expect(page.locator("#status")).toBeHidden();
  expect(await idOf()).toBe(first);
  await panel.getByText("Adjust the cut").click();
  await panel.locator("#rEdge").fill("140");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Saved with the new cut: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  await openDrawing(page, 0);
  await expect(panel.locator("#rEdge")).toHaveValue("140");
});

/** Where the right hand is from the belt of the guard, in heights of its
 *  resting drawing, whatever the edges of that and of its picture are.
 *  @param {Page} page */
const handFromBelt = (page) =>
  ask(page, (p) => {
    const { figure, skeleton } = p.state();
    const { crown, feet, middle } = figure.rest;
    const drawing = /** @type {HTMLCanvasElement} */ (
      document.querySelector(".drawing-name")?.previousElementSibling
    );
    const { width, height } = drawing;
    const { data } = /** @type {CanvasRenderingContext2D} */ (
      drawing.getContext("2d")
    ).getImageData(0, 0, width, height);
    let [sumX, sumY, count] = [0, 0, 0];
    for (let i = 0; i < width * height; i++) {
      const [r, g, b, a] = data.subarray(4 * i, 4 * i + 4);
      const isBelt =
        Math.abs(Number(r) - 232) + Math.abs(Number(g) - 193) < 12 &&
        Math.abs(Number(b) - 90) < 12;
      if (!isBelt || a !== 255) continue;
      sumX += (i % width) + 0.5;
      sumY += Math.floor(i / width) + 0.5;
      count++;
    }
    const [x, y] = skeleton.points.handR;
    return {
      width,
      x: (x - middle) / (feet - crown) - (sumX / count - width / 2) / height,
      y: (y - crown) / (feet - crown) - sumY / count / height,
    };
  });

/** Why this test matters: to bring back a sword that the first cut took for a
 *  shadow is what the settings are for. It moves the edge of the drawing and
 *  nothing of the body, which the points belong to. */
test("a sword that a new cut brings back moves no point", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, { isPale: true });
  await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  await correctHand(page);
  const before = /** @type {any} */ (await handFromBelt(page));
  const isOnBody = async () => {
    const now = /** @type {any} */ (await handFromBelt(page));
    // The points of a figure of 500 pixels are within one of them.
    expect(Math.abs(now.x - before.x)).toBeLessThan(0.002);
    expect(Math.abs(now.y - before.y)).toBeLessThan(0.002);
    return now;
  };
  const isPressed = async (/** @type {string} */ name) => {
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("button", { name })).toBeDisabled();
  };
  const panel = page.locator("#drawing");
  const switchShadow = async () => {
    const id = await ask(page, (p) => p.state().figure.libraryId);
    await openDrawing(page, 0);
    await panel.getByText("Adjust the cut").click();
    await panel.getByText("Remove a ground shadow").click();
    await panel.getByRole("button", { name: "Close" }).click();
    await expect
      .poll(() => ask(page, (p) => p.state().figure.libraryId), {
        timeout: 20_000,
      })
      .not.toBe(id);
    await isReady(page);
  };
  await switchShadow();
  const wide = await isOnBody();
  expect(wide.width).toBeGreaterThan(before.width + 20);
  // Undo goes to the guess of this picture, and Redo to the same spot.
  await isPressed("Undo");
  await isPressed("Redo");
  await isOnBody();

  await switchShadow();
  const back = await isOnBody();
  expect(back.width).toBe(before.width);
  expect(back.x).toBeCloseTo(before.x, 6);
  expect(back.y).toBeCloseTo(before.y, 6);
  await page.reload();
  await isReady(page);
  await isOnBody();
});

/** Three pictures that each fail with a long reason: two are told in notes, the
 *  last one, which was asked for, on the page. @param {Page} page */
async function threeFaults(page) {
  const b64 = String(await page.evaluate(drawGuardSheet, { isOut: true }));
  const names = ["the first of them", "the second of them", "the third"];
  await drop(
    page,
    names.map((name) => ({ name: `${name}.png`, b64 })),
  );
  await expect(page.locator("#status.bad")).toHaveText(/^the third.*alone/, {
    timeout: 30_000,
  });
  await expect(page.locator("#notes .bad")).toHaveText([/alone/, /alone/]);
}
/** Those of `buttons` that a finger does not reach at their middle.
 *  @param {import("@playwright/test").Locator} buttons */
const covered = (buttons) =>
  buttons.evaluateAll((all) =>
    all
      .filter((one) => {
        const { left, top, width, height } = one.getBoundingClientRect();
        if (width === 0) return false;
        const at = [left + width / 2, top + height / 2];
        const hit = document.elementFromPoint(...at);
        return !one.contains(hit) && !hit?.contains(one);
      })
      .map((one) => one.ariaLabel ?? one.textContent.trim()),
  );

/** Why this test matters: the reasons of a fault are long, and several can
 *  stand at once. They must not lie over the buttons of a sheet or over the
 *  slider. */
test("three long faults cover no button and no slider of a phone", async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await threeFaults(page);
  expect(
    await covered(page.locator(":is(header, #dock) button, #strength")),
  ).toEqual([]);
  await page.locator("#figure").click();
  const sheet = page.locator("#who");
  for (const name of [
    "Close",
    "Open a picture or a character file",
    "Paste a picture",
  ]) {
    const button = sheet.getByRole("button", { name });
    await expect(button).toBeInViewport({ ratio: 1 });
    await expect.poll(() => covered(button)).toEqual([]);
  }
  // All of the sheet comes into sight.
  const last = sheet.getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  expect(await covered(last)).toEqual([]);
});

/** Why this test matters: at a desk the copies stand beside the figure, where
 *  the names of its points can lie over their faces. */
test("in a wide window no name lies over a copy, and a touched point has its own", async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  await openSheet(page, {});
  await expect(page.getByText("Saved on this device:")).toBeVisible({
    timeout: 20_000,
  });
  await isReady(page);
  const names = page.locator(".name:visible");
  await expect(names).toHaveCount(0);
  const { x, y } = /** @type {any} */ (
    await ask(page, (p) => p.pointAt("handL"))
  );
  await page.mouse.click(x, y);
  await expect(names).toHaveText(["Left hand"]);
  const box = /** @type {any} */ (await names.boundingBox());
  const beside = /** @type {any} */ (
    await ask(page, (p) => ["walking", "talking"].map((id) => p.copyAt(id)))
  );
  for (const copy of beside) {
    const isApart = copy.x > box.x + box.width || copy.x < box.x;
    expect(isApart).toBe(true);
  }
  // Near enough to the figure all of them have room.
  await page.getByRole("button", { name: "Show the figure" }).click();
  await expect(names).toHaveCount(15);
});

/** Why this test matters: a sheet that cannot be cut can be the last thing
 *  asked for. The figure that was just deleted must not stay on the canvas
 *  because of it. */
test("a broken picture does not keep a deleted character on the canvas", async ({
  page,
}) => {
  test.slow();
  await page.goto("/theater-skeleton.html");
  await isReady(page);
  const b64 = String(await page.evaluate(drawGuardSheet, { isOut: true }));
  await openSheet(page, {});
  await expect(page.locator("#figure")).toHaveText("Guide 1", {
    timeout: 20_000,
  });
  await isReady(page);
  await listed(page);
  await page.getByRole("button", { name: "More for Guide 1" }).click();
  await page.evaluate((given) => {
    const bytes = Uint8Array.from(atob(given), (c) => c.charCodeAt(0));
    const files = new DataTransfer();
    files.items.add(new File([bytes], "broken.png", { type: "image/png" }));
    /** @type {HTMLElement} */ (document.querySelector("#one-delete")).click();
    document.dispatchEvent(new DragEvent("drop", { dataTransfer: files }));
  }, b64);
  await expect(page.locator("#notes .bad")).toHaveText(/^broken\.png was not/, {
    timeout: 20_000,
  });
  await expect(page.locator("#figure")).not.toHaveText("Guide 1");
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });

  /** A saved sheet of 8, all of it in sight. @param {Page} page
   *  @param {{width: number, height: number}} size */
  async function sheetOfEight(page, size) {
    await page.setViewportSize(size);
    await page.goto("/theater-skeleton.html");
    await isReady(page);
    const b64 = String(await page.evaluate(drawTwoRows));
    await drop(page, [{ name: "eight.png", b64 }]);
    await expect(page.getByText("Saved on this device: Guide 1")).toBeVisible({
      timeout: 20_000,
    });
    await isReady(page);
  }
  /** @param {Page} page @param {number} index */
  const drawingAt = (page, index) =>
    page.evaluate(
      (i) => /** @type {any} */ (window).__skeleton.drawingAt(i),
      index,
    );
  /** @param {Page} page @param {{x: number, y: number}} at */
  const tap = (page, { x, y }) => page.touchscreen.tap(x, y);

  /** Why this test matters: the sheet of a drawing comes up under the finger
   *  that asked for it. The click that a browser sends after a tap belongs to
   *  the canvas; beside the sheet it closes it at once. */
  test("a tap opens each drawing, whose sheet stays", async ({ page }) => {
    test.slow();
    await sheetOfEight(page, { width: 360, height: 640 });
    const panel = page.locator("#drawing");
    const close = panel.getByRole("button", { name: "Close" });
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7]) {
      await showAll(page);
      await tap(page, await drawingAt(page, index));
      // A click of that tap comes before this one, which needs an open sheet.
      await close.tap({ timeout: 3000 });
      await expect(panel).toBeHidden();
    }
  });

  /** Why this test matters: a drawing can lie where the button to leave it out
   *  comes up. Nobody pressed that one, and the character is changed. */
  test("a tap where the button to leave it out comes up leaves nothing out", async ({
    page,
  }) => {
    test.slow();
    await sheetOfEight(page, { width: 1024, height: 768 });
    const panel = page.locator("#drawing");
    const close = panel.getByRole("button", { name: "Close" });
    await showAll(page);
    await tap(page, await drawingAt(page, 5));
    const deed = panel.getByRole("button", { name: "Leave it out" });
    const box = /** @type {any} */ (await deed.boundingBox());
    await close.tap();
    await expect(panel).toBeHidden();
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const from = await drawingAt(page, 5);
    const ground = { x: 500, y: 90 };
    await drag(page, ground, {
      x: ground.x + to.x - from.x,
      y: ground.y + to.y - from.y,
    });
    await page.mouse.up();
    const now = await drawingAt(page, 5);
    expect(Math.hypot(now.x - to.x, now.y - to.y)).toBeLessThan(2);
    await tap(page, to);
    await expect(panel.locator("h2")).toHaveText("step");
    await close.tap();
    await expect(panel).toBeHidden();
    await expect(
      page.locator('.drawing-name[data-note="left out"]'),
    ).toHaveCount(0);
    expect(
      await ask(page, (p) =>
        p.state().figure.drawings.some((/** @type {any} */ one) => one.isOut),
      ),
    ).toBe(false);
  });

  /** Why this test matters: whoever takes the click of a tap away can take the
   *  tap, the drag or the pinch with it. */
  test("points and copies are tapped and dragged, and two fingers zoom", async ({
    page,
  }) => {
    test.slow();
    await sheetOfEight(page, { width: 360, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    /** @param {"touchStart" | "touchMove" | "touchEnd"} type
     *  @param {readonly {x: number, y: number}[]} at */
    const touch = (type, ...at) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at.map(({ x, y }, id) => ({ x, y, id })),
      });
    const selected = () => ask(page, (p) => p.state().selected);
    await showAll(page);
    await page.getByRole("button", { name: "Show the figure" }).click();

    const hand = /** @type {any} */ (
      await ask(page, (p) => p.pointAt("handR"))
    );
    await tap(page, hand);
    await expect.poll(selected).toEqual({ is: "point", name: "handR" });
    await touch("touchStart", hand);
    await touch("touchMove", { x: hand.x + 10, y: hand.y - 20 });
    await touch("touchMove", { x: hand.x + 20, y: hand.y - 40 });
    await touch("touchEnd");
    await expect
      .poll(() => ask(page, (p) => p.pointAt("handR").y))
      .toBeCloseTo(hand.y - 40, 0);
    expect(await ask(page, (p) => p.state().past.length)).toBe(1);

    await showAll(page);
    const copy = /** @type {any} */ (
      await ask(page, (p) => p.copyAt("turning"))
    );
    await tap(page, copy);
    await expect.poll(selected).toEqual({ is: "copy", id: "turning" });

    const px = () => ask(page, (p) => p.state().view.px);
    const before = /** @type {number} */ (await px());
    const [left, right] = [
      { x: 140, y: 300 },
      { x: 220, y: 300 },
    ];
    await touch("touchStart", left);
    await touch("touchStart", left, right);
    await touch("touchMove", { ...left, x: 100 }, { ...right, x: 260 });
    await touch("touchEnd");
    await expect.poll(px).toBeCloseTo(before * 2, 0);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  /** Why this test matters: "Saved on this device" stands over the canvas for
   *  six seconds, and how high depends on the font. Whoever taps a copy that is
   *  seen beside or behind it must not wonder why nothing happens. */
  test("a tap goes through a short note to the copy behind it", async ({
    page,
  }) => {
    test.slow();
    await page.addInitScript(holdLong);
    await sheetOfEight(page, { width: 360, height: 640 });
    await showAll(page);
    const note = page.getByText("Saved on this device: Guide 1");
    const { x, y, width, height } = /** @type {any} */ (
      await note.boundingBox()
    );
    const middle = { x: x + width / 2, y: y + height / 2 };
    const copy = /** @type {any} */ (
      await ask(page, (p) => p.copyAt("turning"))
    );
    const ground = { x: 20, y: 80 };
    await drag(page, ground, {
      x: ground.x + middle.x - copy.x,
      y: ground.y + middle.y - copy.y,
    });
    await page.mouse.up();
    await tap(page, middle);
    await expect
      .poll(() => ask(page, (p) => p.state().selected))
      .toEqual({ is: "copy", id: "turning" });
    await expect(note).toBeVisible();
  });
});
