// @ts-check
/**
 * `/splat/` in a real browser: the page that makes a splat opens under its
 * own policy, says what it needs, and loads nothing from another host.
 * Why it matters: the legal page says that it contacts no other service.
 * Only a browser shows that the policy lets the page's own script run. The
 * forwards from the page's old addresses are the site worker's, which this
 * server does not run: `site-worker.test.ts` holds them.
 */
import { expect, test } from "@playwright/test";

const LOCAL = ["localhost", "127.0.0.1"];

test("opens the page that makes a splat, from this site alone", async ({
  page,
}) => {
  /** @type {string[]} */
  const elsewhere = [];
  /** @type {string[]} */
  const errors = [];
  page.on("request", (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith("http") && !LOCAL.includes(hostname))
      elsewhere.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/splat/?steps=500");
  await expect(page).toHaveTitle("Make a splat");
  const start = page.locator("#open");
  await expect(start.getByRole("heading")).toBeVisible();
  // Also without a graphics card for the training: a saved splat needs none.
  await expect(
    start.getByRole("button", { name: "Open a zip file" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Privacy" })).toBeVisible();
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

/**
 * Why this test matters: the page's policy, its styles and the question to the
 * browser meet only here. On a phone the scan must be the one thing that looks
 * like a button, and must lead to the recorder in the same tab.
 */
test("begins with the scan where the browser has AR", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "xr", {
      value: { isSessionSupported: async () => true },
    }),
  );
  await page.route("**/recorder/?for=splat", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>The recorder</h1>" }),
  );
  await page.goto("/splat/");
  const start = page.locator("#open");
  await expect(
    start.getByRole("button", { name: "I have a recording or a splat" }),
  ).toBeVisible();
  const scan = start.getByRole("link", { name: "Start scanning" });
  await expect(scan).toBeInViewport();
  await scan.click();
  await expect(page.getByRole("heading")).toHaveText("The recorder");
  await page.goBack();
  await expect(scan).toBeVisible();
});
