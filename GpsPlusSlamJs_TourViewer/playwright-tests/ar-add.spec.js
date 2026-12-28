// @ts-check
import { expect, test } from "@playwright/test";

import {
  enterArAndMeasure,
  installTourViewerArFakes,
  letGoOfItem,
  openFixtureTour,
  openTextForm,
} from "./ar-fakes.js";
import { E2E_QR_TEXT } from "./qr-fixture.mjs";

/**
 * Why these tests matter: "Add" is the one way to put something into a tour
 * while standing in it. In AR nothing can be scrolled into view behind the
 * list, so a row past the edge is a kind that cannot be added; and the
 * creator aims with the camera view, so the list has to leave them some.
 */

/** @param {import("@playwright/test").Page} page */
async function creatorInAr(page) {
  await installTourViewerArFakes(page, E2E_QR_TEXT);
  await openFixtureTour(page);
  await enterArAndMeasure(page);
}

/** What of the open list does not fit: a button under 44 px or past an edge
 *  of the screen, a list that scrolls sideways.
 *
 * @param {import("@playwright/test").Page} page */
function misfits(page) {
  return page.getByTestId("ar-add").evaluate((sheet) => {
    const wrong = [];
    for (const button of sheet.querySelectorAll("button")) {
      const { left, right, top, bottom, width, height } =
        button.getBoundingClientRect();
      const name = button.dataset["testid"] ?? button.textContent;
      if (width < 44 || height < 44) wrong.push(`${name}: ${width}x${height}`);
      if (left < 0 || right > innerWidth) wrong.push(`${name}: past the side`);
      if (top < 0 || bottom > innerHeight) wrong.push(`${name}: below`);
    }
    const rows = sheet.querySelector(".dbody");
    if (rows !== null && rows.scrollWidth > rows.clientWidth) {
      wrong.push("the rows scroll sideways");
    }
    return wrong;
  });
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 412, height: 915 },
  { width: 320, height: 640 },
  { width: 915, height: 412 },
]) {
  test(`the list of what can be added fits ${viewport.width}x${viewport.height} and leaves the scene its part`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await creatorInAr(page);
    await page.getByTestId("setup-add").click();
    const list = page.getByTestId("ar-add");
    await expect(list).toBeVisible();
    await expect(list.locator(".ar-add-label")).toHaveText([
      "Short text",
      "Long text",
    ]);
    expect(await misfits(page)).toEqual([]);
    const top = await list.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(viewport.height * 0.3);
    await page.getByTestId("ar-add-close").click();
    await expect(list).toBeHidden();
    await expect(page.getByTestId("setup-add")).toBeVisible();
  });
}

test("a short text in each of its views and a long text stand at the ring, selected, each with its Undo", async ({
  page,
}) => {
  await creatorInAr(page);
  const status = page.getByTestId("setup-status");
  const undo = page.getByTestId("setup-undo-label");
  let count = 0;
  for (const [view, word] of [
    ["pin", "Pin"],
    ["sign", "Sign"],
    ["edgeHint", "Edge hint"],
    ["ground", "Ground arrow"],
  ]) {
    await openTextForm(page, view);
    await page.getByTestId("pin-label").fill(`A ${view}`);
    await page.getByTestId("pin-save").click();
    count += 1;
    await expect(status).toContainText(`${word} "A ${view}" placed`);
    await expect(page.getByTestId("object-title")).toContainText(`A ${view}`);
    await expect(undo).toHaveText(
      `Undo: placing the ${String(word).toLowerCase()} "A ${view}"`,
    );
  }
  await letGoOfItem(page);
  await page.getByTestId("setup-add").click();
  await page.getByTestId("ar-add-longText").click();
  await expect(status).toContainText(`Long text placed`);
  await expect(status).toContainText(`${String(count + 1)} objects placed`);
  await expect(page.getByTestId("object-title")).toContainText("New long text");
  await page.getByTestId("setup-undo").click();
  await expect(page.getByTestId("setup-add")).toBeVisible();
  await expect(page.getByTestId("object-title")).toBeHidden();
});
