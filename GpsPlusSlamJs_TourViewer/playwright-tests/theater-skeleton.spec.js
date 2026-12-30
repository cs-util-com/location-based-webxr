// @ts-check
import { expect, test } from "@playwright/test";
import { drawGuardSheet } from "./character-sheet.js";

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
  await page.locator('[data-point="handL"]').click();
  await page.getByRole("button", { name: "something stiff" }).click();
  await expect(page.locator('[data-point="tipL"]')).toBeVisible();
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
  await expect(page.locator("#figure")).toHaveText("guard", {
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

  // Another sheet, by the older prompt.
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
  await status.click();
  await expect(status).toBeHidden();
  expect(errors).toEqual([]);
});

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

  const one = await page.evaluate(() => {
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
  });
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
