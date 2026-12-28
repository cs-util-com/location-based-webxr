// @ts-check
import { expect, test } from "@playwright/test";

import {
  downloadedZip,
  finishAndDownload,
  installTourViewerArFakes,
  levelTexts,
  openFixtureTour as openTour,
  readZip,
  worldManifest,
} from "./ar-fakes.js";
import { FRAME_MS, enterArAndMeasure } from "./camera-frames.js";
import { E2E_QR_ARCHIVE } from "./qr-fixture.mjs";

/**
 * Editing placed objects, end to end (move, edit and delete alongside
 * create). Why these tests matter: the unit tests prove each piece - the
 * model, the list, the pick, the move's code correction - but only the
 * composed page shows that the list the creator sees, the tap in AR, the
 * draft and the Finish all act on the SAME objects, and that what the
 * creator changed is what the downloaded zip carries: a hosted pin's new
 * text replacing the old one, a deleted photo gone WITH its jpg.
 */

/** The fixture tour's hosted pin (archive-server.mjs). */
const FIXTURE_PIN = "fixturepin01";
/** The fakes' control surface on `window` (ar-fakes.js). */
const TEST_KEY = "__tourViewerTest";

test.beforeEach(async ({ page }) => {
  await installTourViewerArFakes(page);
});

function row(page, title) {
  return page.getByTestId("object-row").filter({
    has: page.getByTestId("object-title").getByText(title, { exact: true }),
  });
}

test("the list edits a hosted pin on the page - no AR needed - and the Finish writes the new text in its place", async ({
  page,
}) => {
  await openTour(page);
  // The hosted zip's pin is listed on the page (a desktop, no session).
  const hosted = row(page, "Fixture pin");
  await expect(hosted).toBeVisible();
  await expect(hosted.getByTestId("object-detail")).toHaveText(
    /^Pin · in the zip · \d+ m from the code$/,
  );
  // No Move on the page: that needs the reticle.
  await expect(hosted.getByTestId("object-move")).toHaveCount(0);

  await hosted.getByTestId("object-edit").click();
  await page.getByTestId("object-edit-input").fill("The renamed pin");
  await page.getByTestId("object-edit-save").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Saved "The renamed pin"/,
  );
  const renamed = row(page, "The renamed pin");
  await expect(renamed.getByTestId("object-detail")).toHaveText(
    /changed, not yet in the zip/,
  );

  await enterArAndMeasure(page);
  await finishAndDownload(page, 0);
  const zip = await downloadedZip(page, 0);
  const pins = zip.manifest.objects.filter((o) => o.id === FIXTURE_PIN);
  // Replaced in place: one record, the new text.
  expect(pins).toHaveLength(1);
  expect(pins[0]?.kind === "shortText" && pins[0].caption).toBe(
    "The renamed pin",
  );
});

test("the tour's name typed in step 3 is the title the Finish writes", async ({
  page,
}) => {
  // Why: the name is a change of the tour document, handed over when the
  // field is left. A Finish started while the name is still in its field (a
  // tap that never blurs it, or a key) fires no "change", so the Finish
  // commits the field itself (`main.ts`'s `beforeFinish`). The unit tests
  // prove the rename and that hook's call; only the composed page shows the
  // typed name reaching the written tour through it. The name must reach
  // the Finish WITHOUT its "change": with one, the test passes with the
  // hook removed. The wizard keeps one step open at a time, so the field
  // (step 3) and the Finish (step 4) are never visible together, and
  // switching steps by hand leaves the field. So the Finish is clicked as a
  // creator clicks it, in an open step 4, and the field holds a name typed
  // and never committed: its "input" events, no "change" - the state a
  // Finish that starts before the field's change finds.
  test.setTimeout(90_000);
  await openTour(page);
  await row(page, "Fixture pin").getByTestId("object-edit").click();
  await page.getByTestId("object-edit-input").fill("Renamed at the desk");
  await page.getByTestId("object-edit-save").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Saved "Renamed at the desk"/,
  );
  await expect(page.getByTestId("step-measure")).toHaveAttribute("open", "");
  const finish = page.getByTestId("setup-finish");
  await expect(finish).toBeVisible();
  await expect(finish).toBeEnabled();
  await page.getByTestId("tour-name-input").evaluate((field) => {
    const input = /** @type {HTMLInputElement} */ (field);
    input.value = "Castle walk";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await finish.click();
  // As long as `finishAndDownload` waits: a Finish rebuilds the zip.
  await expect
    .poll(
      () =>
        page.evaluate(
          (key) => /** @type {any} */ (window)[key].downloads.length,
          TEST_KEY,
        ),
      { timeout: 30_000 },
    )
    .toBe(1);
  await expect(page.getByTestId("tour-name-error")).toBeHidden();
  const zip = await downloadedZip(page, 0);
  expect(zip.manifest.title).toBe("Castle walk");
});

test("a desk edit is finished without entering AR, and the hosted code's level is not rewritten", async ({
  page,
}) => {
  // A Finish and BOTH zips read back in node (the hosted one for the
  // byte comparison): longer than the 30 s default allows on a loaded
  // machine - its first runs reached "Saved as" and timed out reading.
  test.setTimeout(90_000);
  // Why this matters: the owner decided a tour can be edited at the desk
  // and finished there - no walk to a printed code. Finish used to need a
  // measured code in hand. The unit tests prove the readiness rule and the
  // rebuild; only the composed page shows that the button is offered on a
  // desktop with no session, and that the zip it writes keeps the hosted
  // level exactly (nothing was measured, so nothing may move).
  await openTour(page);
  await row(page, "Fixture pin").getByTestId("object-edit").click();
  await page.getByTestId("object-edit-input").fill("Renamed at the desk");
  await page.getByTestId("object-edit-save").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Saved "Renamed at the desk"/,
  );
  // The AR session was never started.
  await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });

  const finish = page.getByTestId("setup-finish");
  await expect(finish).toBeEnabled();
  await finishAndDownload(page, 0);
  // Nothing is left to write after it.
  await expect(finish).toBeHidden();
  const zip = await downloadedZip(page, 0);
  const pins = zip.manifest.objects.filter((o) => o.id === FIXTURE_PIN);
  expect(pins).toHaveLength(1);
  expect(pins[0]?.kind === "shortText" && pins[0].caption).toBe(
    "Renamed at the desk",
  );
  const hosted = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, E2E_QR_ARCHIVE);
  const hostedLevels = await levelTexts(new Uint8Array(hosted));
  expect(Object.keys(hostedLevels)).not.toHaveLength(0);
  expect(zip.levels).toEqual(hostedLevels);
});

test("a deleted photo leaves the zip with its jpg, and a deleted hosted pin leaves the manifest", async ({
  page,
}) => {
  await openTour(page);
  await enterArAndMeasure(page);
  await page.evaluate(() => {
    /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
  });
  await page.getByTestId("setup-photo").click();
  await expect(page.getByTestId("setup-status")).toContainText(
    /1 object placed/,
  );
  await finishAndDownload(page, 0);
  const first = await downloadedZip(page, 0);
  const photo = first.manifest.objects.find((o) => o.kind === "picture");
  expect(photo, "the photo is in the first zip").toBeDefined();
  const jpg = photo?.kind === "picture" ? photo.imageAsset.path : "";
  expect(first.names).toContain(jpg);

  // On the page now (the Finish ended the session): delete both. The list
  // is step 5's; the Finish lands on step 6 (polish round M2, B9), and
  // editing means going back to step 5 (the owner's words).
  await page.getByTestId("station-measure").click();
  // The fixture's station holds three photos of its own, beside the one
  // just taken: every photo goes, one at a time.
  const photos = row(page, "Photo");
  await expect(photos).toHaveCount(4);
  for (let left = 3; left >= 0; left -= 1) {
    await photos.first().getByTestId("object-delete").click();
    await expect(page.getByTestId("object-list-note")).toHaveText(
      /Deleted the photo - it leaves the zip when you save the tour/,
    );
    await expect(photos).toHaveCount(left);
  }
  await row(page, "Fixture pin").getByTestId("object-delete").click();
  await expect(row(page, "Fixture pin")).toHaveCount(0);

  await finishAndDownload(page, 1);
  const second = await downloadedZip(page, 1);
  expect(second.manifest.objects.map((o) => o.id)).toEqual([]);
  expect(second.names).not.toContain(jpg);
});

test("a tap in AR selects the object under the ring, a tap on the panel does not, and the menu behind More takes the pin to the ring", async ({
  page,
}) => {
  await openTour(page);
  await enterArAndMeasure(page);

  // In AR the list waits for a selection.
  await expect(page.getByTestId("object-list-hint")).toHaveText(
    /Tap an item to select it/,
  );
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, FIXTURE_PIN],
  );
  // The hosted pin was among the rendered objects, and is selected.
  expect(
    await page.evaluate(
      (key) => /** @type {any} */ (window)[key].pickTargets,
      TEST_KEY,
    ),
  ).toContain(FIXTURE_PIN);
  const selected = page.locator(
    '[data-testid="object-row"][data-selected="true"]',
  );
  await expect(selected.getByTestId("object-title")).toHaveText("Fixture pin");
  // One main action; the others wait behind "More".
  await expect(selected.getByTestId("object-edit")).toHaveText("Edit");
  await expect(selected.getByTestId("object-delete")).toHaveCount(0);
  await selected.getByTestId("object-more").click();
  await expect(selected.getByTestId("object-delete")).toBeVisible();

  // THE GUARD: a tap on Delete in the overlay is a DOM click AND an XR
  // select; the select must not also pick what stands behind the button.
  // Nothing is under the ring now, so a select that got through would
  // clear the selection.
  const fired = await page.evaluate((key) => {
    const t = /** @type {any} */ (window)[key];
    t.pickId = null;
    return t.tapXr('[data-testid="object-delete"]');
  }, TEST_KEY);
  expect(fired, "the panel cancels beforexrselect").toBe(false);
  await expect(selected).toHaveCount(1);
  // A tap on the scene with nothing under the ring clears it.
  await page.evaluate(
    (key) => /** @type {any} */ (window)[key].tapXr(),
    TEST_KEY,
  );
  await expect(selected).toHaveCount(0);

  // Select again and move it to the ring, by the name a screen reader says.
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, FIXTURE_PIN],
  );
  await selected.getByRole("button", { name: "More", exact: true }).click();
  await selected
    .getByRole("button", { name: "Move to the ring", exact: true })
    .click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Moved "Fixture pin" to the ring/,
  );
  await finishAndDownload(page, 0);
  const zip = await downloadedZip(page, 0);
  const moved = zip.manifest.objects.find((o) => o.id === FIXTURE_PIN);
  // The fixture's pin stood at 47.50009 N 8.7 E; the reticle is elsewhere.
  expect(moved?.geo.lon).not.toBeCloseTo(8.7, 6);
});

test("Delete offers Undo beside its outcome, which brings a hosted pin back; the Undo goes when its time is up", async ({
  page,
}) => {
  // M4 review #5: Delete had no confirm and no undo. The page list is the
  // DOM half of the unit-tested Undo (authoring-settle.test.ts): the button
  // sits beside the outcome, restores the row, and is withdrawn when the
  // hold timer (the `schedule` seam, fired by hand) runs out.
  await openTour(page);
  await row(page, "Fixture pin").getByTestId("object-delete").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Deleted "Fixture pin"/,
  );
  await expect(row(page, "Fixture pin")).toHaveCount(0);
  await page.getByTestId("object-undo").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Restored "Fixture pin"/,
  );
  await expect(
    row(page, "Fixture pin").getByTestId("object-detail"),
  ).toHaveText(/in the zip/);

  await row(page, "Fixture pin").getByTestId("object-delete").click();
  await expect(page.getByTestId("object-undo")).toBeVisible();
  await page.evaluate(
    (key) => /** @type {any} */ (window)[key].fireTimers(),
    TEST_KEY,
  );
  await expect(page.getByTestId("object-undo")).toBeHidden();
  await expect(row(page, "Fixture pin")).toHaveCount(0);
});

test("in AR a delete is taken back by the strip's persistent Undo, which names it and outlives the note's hold", async ({
  page,
}) => {
  // The persistent Undo: the phone's only Undo used to
  // be the note's, for 8 s. In AR the strip's Undo is the one Undo: the
  // note says what happened, the strip says what it will take back, and it
  // stays until the document moves on.
  await openTour(page);
  await enterArAndMeasure(page);
  const chip = page.getByTestId("setup-undo");
  await expect(chip).toBeDisabled();
  await expect(chip).toHaveText("Undo");
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, FIXTURE_PIN],
  );
  const selected = page.locator(
    '[data-testid="object-row"][data-selected="true"]',
  );
  await selected.getByTestId("object-more").click();
  await selected.getByTestId("object-delete").click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Deleted "Fixture pin"/,
  );
  await expect(page.getByTestId("object-undo")).toBeHidden();
  await expect(chip).toBeEnabled();
  await expect(chip).toHaveText('Undo: delete "Fixture pin"');
  // The note's hold runs out; the strip's Undo stays.
  await page.evaluate(
    (key) => /** @type {any} */ (window)[key].fireTimers(),
    TEST_KEY,
  );
  await expect(chip).toBeEnabled();

  await chip.click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Restored "Fixture pin"/,
  );
  await expect(chip).toBeDisabled();
  await expect(chip).toHaveText("Undo");
  // Back in the tour: a tap selects it again.
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, FIXTURE_PIN],
  );
  await expect(selected.getByTestId("object-title")).toHaveText("Fixture pin");

  // The sheet's own Delete is the same one: the sheet goes with its item,
  // and the Undo is back on the strip.
  await selected.getByTestId("object-edit").click();
  const sheet = page.getByTestId("ar-sheet");
  await sheet.locator('[data-act="delete"]').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("setup-panel")).toBeVisible();
  await expect(chip).toHaveText('Undo: delete "Fixture pin"');
  await chip.click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    /Restored "Fixture pin"/,
  );
});

/** The stations tour whose gate stands a pin, two plane pictures, a model
 *  and two characters as free items. */
const BLOCKS_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/blocks-tour.zip";

/** The object ids drawn in the AR scene, however deep: under the fake
 *  scene (earlier visits) or the world group (this visit). An id counts
 *  only when something stands under it: a mesh, line, sprite or points,
 *  or a child at all (the fixture model is an empty glb scene, drawn as
 *  its loaded group). An empty preview root, as a kind nothing draws
 *  leaves, does not count. */
function drawnIds(page) {
  return page.evaluate((key) => {
    const w = /** @type {any} */ (window);
    /** @param {any} o @returns {boolean} */
    const hasLook = (o) =>
      Boolean(o.isMesh || o.isLine || o.isSprite || o.isPoints) ||
      (o.children ?? []).length > 0;
    /** @param {any} o @returns {string[]} */
    const ids = (o) => [
      ...(typeof o.userData?.objectId === "string" && hasLook(o)
        ? [o.userData.objectId]
        : []),
      ...(o.children ?? []).flatMap(ids),
    ];
    const roots = [w[key].fakeScene, w.__tourViewerSeams.getArWorldGroup()];
    return [...new Set(roots.filter(Boolean).flatMap(ids))].sort();
  }, TEST_KEY);
}

/** Open {@link BLOCKS_ARCHIVE} at the step AR is entered from. */
async function openBlocksTour(page) {
  await page.goto("/?nocache=1");
  await page.getByTestId("link-input").fill(BLOCKS_ARCHIVE);
  await page.getByTestId("open-button").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-tour-open",
    "settled",
    { timeout: 15000 },
  );
  // As `openFixtureTour` does for its own tour: the card shows one step,
  // and AR is entered from the measure step.
  const step = page.getByTestId("step-measure");
  if (!(await step.evaluate((el) => /** @type {any} */ (el).open))) {
    await page.getByTestId("station-measure").click();
  }
}

test("a picture moved to the ring in AR and taken back with the strip's Undo stands in the zip where it stood, facing as it faced", async ({
  page,
}) => {
  // Why this test matters: the visit's end re-poses what was moved in it
  // from where the ring put it, so an Undo that only put the picture's spot
  // back would be undone again by the Finish, after the creator last saw
  // the item in place.
  await page.setViewportSize({ width: 360, height: 640 });
  const response = await page.request.get(BLOCKS_ARCHIVE);
  const hosted = await readZip(new Uint8Array(await response.body()));
  /** @param {{ objects: { id: string, geo: unknown }[] }} manifest */
  const pictureGeo = ({ objects }) =>
    objects.find((o) => o.id === "gate-photo")?.geo;
  const stood = pictureGeo(worldManifest(hosted.json["tour.json"]));
  expect(stood).toBeDefined();

  await openBlocksTour(page);
  await enterArAndMeasure(page);
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, "gate-photo"],
  );
  const selected = page.locator(
    '[data-testid="object-row"][data-selected="true"]',
  );
  await selected.getByTestId("object-more").click();
  await selected.getByTestId("object-move").click();
  const note = page.getByTestId("object-list-note");
  await expect(note).toHaveText(/Moved the photo to the ring/);
  // Close the item: the strip is back, and says what it takes back.
  await selected.getByTestId("object-close").click();
  const chip = page.getByTestId("setup-undo");
  await expect(chip).toHaveText("Undo: move the photo");
  await chip.click();
  await expect(note).toHaveText(/The photo is back where it stood/);
  await expect(chip).toBeDisabled();

  // Everything is as it was in the file, so Done has nothing to save: it
  // ends the visit. A pin's new text then gives the Finish something to
  // write.
  await page.getByTestId("enter-ar").click();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-ar-active",
    "true",
  );
  const sign = row(page, "Gate sign");
  await sign.getByTestId("object-edit").click();
  await page.getByTestId("object-edit-input").fill("Gate sign 2");
  await page.getByTestId("object-edit-save").click();
  await expect(row(page, "Gate sign 2")).toHaveCount(1);
  await finishAndDownload(page, 0);
  const zip = await downloadedZip(page, 0);
  expect(zip.manifest.objects.find((o) => o.id === "gate-pin")?.caption).toBe(
    "Gate sign 2",
  );
  expect(pictureGeo(zip.manifest)).toEqual(stood);
});

test("in AR the creator sees the pin, pictures, model and characters drawn, a tap selects the model, Delete takes it out and Undo brings it back", async ({
  page,
}) => {
  // Why this test matters: the creator's AR previews drew only pins and
  // photos, so a model, a framed picture or a character could be neither
  // seen nor tapped in AR, and so never deleted there. Every free item of
  // this tour (a pin, two plane pictures, a model, two characters) must
  // stand in the scene by its id, a deleted one must go and come back on
  // Undo. The other kinds and views are unit-tested
  // (`creator-previews.test.ts`, `content-placement.test.ts`).
  await openBlocksTour(page);
  await enterArAndMeasure(page);
  const items = [
    "gate-arch",
    "gate-knight",
    "gate-photo",
    "gate-pin",
    "gate-porter",
    "gate-warden",
  ];
  await expect
    .poll(
      async () => {
        await page.evaluate((key) => {
          /** @type {any} */ (window)[key].emitFrames(1);
        }, TEST_KEY);
        const drawn = await drawnIds(page);
        return items.filter((id) => drawn.includes(id));
      },
      { timeout: 20000, intervals: [FRAME_MS] },
    )
    .toEqual(items);

  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, "gate-arch"],
  );
  const selected = page.locator(
    '[data-testid="object-row"][data-selected="true"]',
  );
  await expect(selected).toHaveCount(1);
  await selected.getByTestId("object-more").click();
  await selected.getByTestId("object-delete").click();
  await expect
    .poll(async () => (await drawnIds(page)).includes("gate-arch"), {
      timeout: 10000,
    })
    .toBe(false);
  expect(await drawnIds(page)).toContain("gate-pin");
  // The strip's Undo renders it again.
  await page.getByTestId("setup-undo").click();
  await expect
    .poll(async () => (await drawnIds(page)).includes("gate-arch"), {
      timeout: 10000,
    })
    .toBe(true);
});

test("in AR Edit opens the item's sheet: its size and view change, one of them is taken back with the item still selected, and Done writes the rest", async ({
  page,
}) => {
  // Why this test matters: the sheet is code of its own that comes late,
  // over the page's one store, draft and Undo. Only the composed page shows
  // that the creator sees it coming, that what they change in it is what the
  // file holds, and that a text still in its field when they tap Done is
  // not lost.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 640 });
  /** @type {() => void} */
  let arrive = () => undefined;
  const held = new Promise((done) => {
    arrive = () => done(undefined);
  });
  await page.route("**/src/ar-edit/index.ts*", async (route) => {
    await held;
    await route.continue();
  });
  await openBlocksTour(page);
  await enterArAndMeasure(page);
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, "gate-arch"],
  );
  const selected = page.locator(
    '[data-testid="object-row"][data-selected="true"]',
  );
  const edit = selected.getByTestId("object-edit");
  const sheet = page.getByTestId("ar-sheet");
  await edit.click();
  await expect(edit).toHaveText("Opening…");
  await expect(edit).toBeDisabled();
  arrive();
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("setup-panel")).toBeHidden();
  await expect(sheet.locator('[data-field="title"]')).toHaveValue("The arch");

  const note = sheet.getByTestId("object-list-note");
  const chip = sheet.getByTestId("setup-undo");
  await sheet.locator('[data-field="size"]').fill("3");
  await sheet.locator('[data-field="size"]').blur();
  await expect(note).toHaveText(/^Saved the size of "The arch"/);
  await expect(chip).toHaveText('Undo: the size of "The arch"');
  await sheet.locator('[data-act="view:toy"]').click();
  await expect(chip).toHaveText('Undo: the view of "The arch"');
  await chip.click();
  await expect(note).toHaveText(/^Undone: the view of "The arch"/);
  const placed = sheet.locator('[data-act="view:placed"]');
  await expect(placed).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.locator('[data-field="size"]')).toHaveValue("3.00");

  // X goes back to the card of the same item, and the outcome with it.
  await sheet.locator('[data-act="close"]').click();
  await expect(sheet).toBeHidden();
  await expect(selected.getByTestId("object-title")).toHaveText("The arch");
  await expect(page.getByTestId("object-list-note")).toHaveText(/^Undone/);

  await edit.click();
  await sheet.locator('[data-field="title"]').fill("The great arch");
  await finishAndDownload(page, 0);
  await expect(sheet).toBeHidden();
  const zip = await downloadedZip(page, 0);
  expect(zip.manifest.objects.find((o) => o.id === "gate-arch")).toMatchObject({
    title: "The great arch",
    sizeM: 3,
    view: "placed",
  });
});

test("in AR a sheet whose code does not come is said on the card, and Edit opens it once the connection is back", async ({
  page,
}) => {
  // Why this test matters: Edit is tapped outdoors. The browser keeps a
  // failed import for the page's life, so a page that asked for the code in
  // a dead spot could not open the sheet again before a reload, which ends
  // the visit; only a browser shows that.
  let reachable = false;
  await page.route("**/src/ar-edit-loader.ts*", (route) =>
    route.request().method() === "HEAD" && !reachable
      ? route.abort()
      : route.continue(),
  );
  await openTour(page);
  await enterArAndMeasure(page);
  await page.evaluate(
    ([key, id]) => {
      /** @type {any} */ (window)[key].pickId = id;
      /** @type {any} */ (window)[key].tapXr();
    },
    [TEST_KEY, FIXTURE_PIN],
  );
  const edit = page
    .locator('[data-testid="object-row"][data-selected="true"]')
    .getByTestId("object-edit");
  await edit.click();
  await expect(page.getByTestId("object-list-note")).toHaveText(
    "The editing did not load. Check the connection, then tap Edit again.",
  );
  await expect(page.getByTestId("ar-sheet")).toHaveCount(0);
  await expect(edit).toBeEnabled();

  reachable = true;
  await edit.click();
  await expect(page.getByTestId("ar-sheet")).toBeVisible({ timeout: 20_000 });
});
