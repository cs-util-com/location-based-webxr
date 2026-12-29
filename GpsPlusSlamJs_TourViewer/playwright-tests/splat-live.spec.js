// @ts-check
/**
 * `/splat/` in a real browser: the page that makes a splat opens under its
 * own policy, says what it needs, and loads nothing from another host.
 * Why it matters: it shares its address with an older page that loads its
 * trainer from another host, and the legal page says that this one does not.
 * Only a browser shows that the policy lets the page's own script run. The
 * forward from `/splat/live/` is the site worker's, which this server does
 * not run: `site-worker.test.ts` holds it.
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
  // Also there where the page refuses for want of a graphics card.
  await expect(
    start.getByRole("link", { name: "Look at a splat you saved" }),
  ).toHaveAttribute("href", "view/");
  await expect(page.getByRole("link", { name: "Privacy" })).toBeVisible();
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});
