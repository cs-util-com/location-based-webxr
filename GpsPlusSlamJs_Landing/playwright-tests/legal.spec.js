// @ts-check
import { test, expect } from "./e2e-test.js";

/**
 * Why these tests matter: /legal/ is the one legal notice and privacy page
 * for every app on the site, and every app links it. It must load on its own
 * (its text needs no script), show both sections with the contact
 * address and no unfinished placeholder, and keep the claims
 * that were held to the code: the Tour Viewer's storage claims (no offline
 * copy of the app, the clear control by its real name, the trust records as
 * a visit history), the Recorder's error reports, the 3-day log retention,
 * and the right to object. It must read on a phone without sideways
 * scrolling, and it must not print a console error.
 */

test("the legal page loads with both sections, the contact address, no placeholder and the claims held to the code @pr", async ({
  page,
}) => {
  /** @type {string[]} */
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/legal/index.html#privacy");
  await expect(page.locator("#notice h2")).toHaveText("Legal notice");
  await expect(page.locator("#privacy h2")).toHaveText("Privacy");
  // No bracketed marker such as "[EXIF: ...]" is left anywhere on the page.
  await expect(page.locator("main")).not.toContainText(/\[[^\]]*\]/);
  const notice = page.locator("#notice");
  await expect(notice).toContainText("support@csutil.com");
  await expect(notice).toContainText(
    "The operator's name and postal address are given on request",
  );
  await expect(notice).toContainText("Tours are made by their creators.");

  const privacy = page.locator("#privacy");
  await expect(privacy).toContainText("the apps set no cookies");
  await expect(privacy).toContainText("The log is deleted after 3 days.");
  await expect(privacy).toContainText("keeps no offline copy of itself");
  await expect(privacy).toContainText('under "Other settings"');
  await expect(privacy).toContainText("a history of the tours opened");
  // Said once for every app that sends reports, beside the switch.
  await expect(privacy).toContainText("Sentry's US data region");
  await expect(page.getByTestId("error-reports")).toContainText(
    "one page load in ten",
  );
  await expect(privacy.locator("b", { hasText: "object" })).toBeVisible();
  // The switch is the way to object to error reports: off survives a reload.
  const reports = page.getByRole("checkbox", { name: "Send error reports" });
  await expect(reports).toBeChecked();
  await reports.uncheck();
  await page.reload();
  await expect(reports).not.toBeChecked();
  // The page states no "Last updated" date: a hand-written one is easily
  // left behind by a change and then tells the reader something false.
  await expect(page.locator("main")).not.toContainText(/last updated/i);

  // Nothing scrolls sideways on a phone.
  await page.setViewportSize({ width: 360, height: 640 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
