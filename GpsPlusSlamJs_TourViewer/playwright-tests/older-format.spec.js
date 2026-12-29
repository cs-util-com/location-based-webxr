// @ts-check
import { expect, test } from "@playwright/test";

/**
 * A tour of an older format (the archive server's
 * `/ranges-ok/v4-tour.zip`, a format 4 tour) on both creator pages.
 *
 * Why these tests matter: no reader for an older format exists, so one sentence
 * is the whole answer, the same on both pages.
 */

const V4_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/v4-tour.zip";
const REFUSED =
  "This tour is in an older format (version 4) that this version of the app no longer opens; it has to be made again.";

test("the phone refuses a tour of an older format", async ({ page }) => {
  await page.goto("/?nocache=1");
  await page.getByTestId("link-input").fill(V4_ARCHIVE);
  await page.getByTestId("open-button").click();
  await expect(page.getByTestId("error")).toHaveText(REFUSED, {
    timeout: 15000,
  });
});

test("the editor refuses a tour of an older format", async ({ page }) => {
  const zip = await (await fetch(V4_ARCHIVE)).arrayBuffer();
  await page.addInitScript(() => {
    // @ts-expect-error - the e2e takes the picker away on purpose: the
    // file input opens.
    delete window.showOpenFilePicker;
  });
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({ status: 404 }),
  );
  await page.goto("/edit.html");
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".start-choice:has(#start-tour)").click();
  await page.locator("#drop").click();
  await (
    await chooser
  ).setFiles({
    name: "older.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zip),
  });
  await page.locator("#start-open").click();
  await expect(page.locator("#open-error")).toHaveText(REFUSED, {
    timeout: 15000,
  });
});
