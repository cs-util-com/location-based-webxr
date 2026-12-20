// @ts-check
import { expect, test } from "@playwright/test";

/**
 * Why these tests matter: the check asks whether two phones connect with no
 * server between them. If the page itself could not do it, its answer "it
 * did not open" would say nothing about the phones. So two pages pair here
 * for real: once by a code read from a camera picture and once by text,
 * and measure over the link. And the page must open without internet, the
 * state in which it is used.
 */

const PAGE = "/two-phones-check.html";

/**
 * One phone: the page in a browser context of its own. Its camera shows a
 * canvas on which the test draws what lies in front of it.
 *
 * @param {import("@playwright/test").Browser} browser
 */
async function openPhone(browser) {
  const context = await browser.newContext({
    permissions: ["camera"],
    viewport: { width: 412, height: 839 },
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const picture = new Image();
    const draw = () => {
      const paint = canvas.getContext("2d");
      if (paint === null) return;
      paint.fillStyle = "#8a8a8a";
      paint.fillRect(0, 0, 640, 480);
      // A third of the picture's width: held at arm's length, not close.
      if (picture.src !== "" && picture.complete) {
        paint.drawImage(picture, 210, 130, 220, 220);
      }
    };
    setInterval(draw, 100);
    Object.assign(window, {
      __holdInFront: (/** @type {string} */ src) => (picture.src = src),
    });
    navigator.mediaDevices.getUserMedia = () => {
      draw();
      return Promise.resolve(canvas.captureStream(10));
    };
  });
  await page.goto(PAGE);
  return { context, page };
}

/**
 * @param {import("@playwright/test").Page} page
 * @param {"I show first" | "I scan first"} role
 * @param {"This phone's hotspot" | "The other phone's hotspot"} network
 */
async function choose(page, role, network) {
  await page.getByRole("button", { name: /^Step 2/ }).click();
  await page.getByRole("button", { name: role }).click();
  await page.getByRole("button", { name: network }).click();
  await page.getByRole("button", { name: "Next step" }).click();
  await page.locator("#start").click();
}

test("two pages connect by their codes alone and count each other's messages @pr", async ({
  browser,
}) => {
  // Two pages start, pair and count: the waits below add up to more than the
  // usual limit.
  test.slow();
  const a = await openPhone(browser);
  const b = await openPhone(browser);
  await choose(a.page, "I show first", "This phone's hotspot");
  await choose(b.page, "I scan first", "The other phone's hotspot");

  // B reads A's code with its camera.
  const code = a.page.locator("#code");
  await expect(code).toBeVisible();
  const src = await code.getAttribute("src");
  await b.page.evaluate(
    (shown) =>
      /** @type {any} */ (window).__holdInFront(/** @type {string} */ (shown)),
    src,
  );
  await expect(b.page.locator("#code")).toBeVisible({ timeout: 20000 });

  // B's answer goes back as text.
  await a.page
    .getByRole("button", { name: "Scan the other phone's code" })
    .click();
  await a.page.getByText("Hand the code over as text", { exact: true }).click();
  await a.page
    .locator("#paste")
    .fill(await b.page.locator("#code-text").inputValue());
  await a.page.getByRole("button", { name: "Use this code" }).click();
  for (const { page } of [a, b]) {
    await expect(page.locator("#result")).toContainText("The link is open.", {
      timeout: 20000,
    });
    await expect(page.locator("#result")).toContainText("The messages go from");
  }

  // One press counts on both phones.
  await a.page.getByRole("button", { name: "Next step" }).click();
  await a.page.getByRole("button", { name: "Count for 30 seconds" }).click();
  await expect(b.page.locator("#status")).toContainText("Counting");
  // At least five seconds counted; a slow machine may skip a second.
  await expect(a.page.locator("#status")).toContainText(
    /\b(1?\d|2[0-5]) s left/,
    { timeout: 15000 },
  );
  await a.page.getByRole("button", { name: "Stop now" }).click();
  await expect(a.page.locator("#result")).toContainText("There and back:", {
    timeout: 10000,
  });

  await a.context.close();
  await b.context.close();
});

test("the page opens again without internet, its code reader included", async ({
  browser,
}) => {
  test.slow();
  const { context, page } = await openPhone(browser);
  await page.getByRole("button", { name: "Get ready" }).click();
  await expect(page.locator("#status")).toHaveText(
    "Ready. This page now opens without internet.",
    { timeout: 60000 },
  );
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#progress")).toContainText("Step 2 of 6");

  // Another phone's code, read offline.
  const other = await openPhone(browser);
  await choose(other.page, "I show first", "This phone's hotspot");
  const code = other.page.locator("#code");
  await expect(code).toBeVisible();
  await choose(page, "I scan first", "The other phone's hotspot");
  await page.evaluate(
    (shown) =>
      /** @type {any} */ (window).__holdInFront(/** @type {string} */ (shown)),
    await code.getAttribute("src"),
  );
  await expect(page.locator("#code")).toBeVisible({ timeout: 20000 });
  await other.context.close();
  await context.close();
});
