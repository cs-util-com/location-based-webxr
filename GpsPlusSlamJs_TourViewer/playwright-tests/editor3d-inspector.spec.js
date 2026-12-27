// @ts-check
import { expect, test } from "@playwright/test";
import {
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import {
  createEmptyTourManifest,
  serializeTourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import {
  SQUARE_GROUND_M,
  answerHosts,
  dockSettled,
  openSampleIn3d,
  openZip,
  gotoEditor,
} from "./editor3d-fixture.js";
import { save } from "./editor-menus.js";
import { offerOpfsFile, readOpfsTour } from "./editor-tours.js";
import { useWideFont } from "./wide-font.js";
import { stationBlocks } from "./tour-fixture.mjs";

/**
 * Why these tests matter: the inspector is where a creator types a
 * station's name, its description and its radius, its place and heading,
 * and a pin's words, and where they put things back on the ground. Each
 * must reach the tour as ONE step (one undo), count as a change, be saved
 * and come back on the next open; a value that is no number must be said
 * and write nothing; a radius lowered under its items must leave them
 * where they are and say so; a locked station's place must not take a
 * typed value. Only the page shows the fields, the shell, the session and
 * the save working together. The last test pins the inspector's fields
 * in place, by the studio prototype's measures, at a phone, a phone in
 * landscape, a tablet and a desktop.
 */

// One worker for the file, its tests in order: software-drawn 3D views
// side by side are several times slower than one after another.
test.describe.configure({ mode: "default" });

/** The geoid's N at the square (m): the file's heights are ellipsoidal. */
const N_M = 45.68;

/** @param {import("@playwright/test").Page} page */
function tourNow(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.manifest(),
  );
}

/**
 * A station of the tour as it stands.
 * @param {import("@playwright/test").Page} page
 * @param {string} id
 */
async function stationNow(page, id) {
  const tour = await tourNow(page);
  return tour.stations.find((/** @type {any} */ s) => s.id === id);
}

/** @param {import("@playwright/test").Page} page */
function revision(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.editor().revision(),
  );
}

/** @param {import("@playwright/test").Page} page */
function selected(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.selected(),
  );
}

/**
 * The inspector's typed field `name`.
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 */
function field(page, name) {
  return page.locator(`#shell-inspector [data-field="${name}"]`);
}

/**
 * The inspector's command `act`.
 * @param {import("@playwright/test").Page} page
 * @param {string} act
 */
function act(page, act) {
  return page.locator(`#shell-inspector [data-act="${act}"]`);
}

/**
 * Two stations a and b along the square, each with a pin 5 m north of
 * its anchor and 1.5 m up; b stands 3 m over the ground. Station a's pin
 * reads `captionA` ("Pin a" by default). As a zip.
 */
async function twoPinTour(captionA = "Pin a") {
  const station = (
    /** @type {string} */ id,
    /** @type {number} */ dLat,
    /** @type {number} */ upM,
  ) => ({
    id,
    title: `Station ${id.toUpperCase()}`,
    geo: {
      lat: 48.13725 + dLat,
      lon: 11.57549,
      alt: SQUARE_GROUND_M + N_M + upM,
      headingDeg: 0,
    },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    children: [
      {
        id: `p${id}`,
        kind: "shortText",
        view: "pin",
        caption: id === "a" ? captionA : `Pin ${id}`,
        createdAtIso: "2026-10-25T09:00:00.000Z",
        pose: { position: [5, 1.5, 0], rotation: [0, 0, 0, 1] },
      },
    ],
  });
  const manifest = {
    ...createEmptyTourManifest(),
    title: "Two pins",
    tourId: "fedcba9876543210fedcba9876543210",
    stations: [station("a", 0, 0), station("b", 0.0004, 3)],
  };
  const writer = new ZipWriter(new Uint8ArrayWriter());
  await writer.add(
    "tour.json",
    new TextReader(serializeTourManifest(/** @type {any} */ (manifest))),
  );
  return Buffer.from(await writer.close());
}

/**
 * The editor with `zip` open in the 3D view; saves go to a download.
 * @param {import("@playwright/test").Page} page
 * @param {Buffer} zip
 */
async function openTour(page, zip) {
  await page.context().addInitScript(() => {
    // @ts-expect-error - absent in this browser for the test.
    delete window.showOpenFilePicker;
    // @ts-expect-error - absent in this browser for the test.
    delete window.showSaveFilePicker;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await answerHosts(page);
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await openZip(page, zip, "two-pins.zip");
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await expect(page.locator("#tree-body .card")).toHaveCount(2);
}

/**
 * Select a station by its tree card.
 * @param {import("@playwright/test").Page} page
 * @param {string} id
 */
async function selectStation(page, id) {
  await page.locator(`#tree-body .card[data-station="${id}"] .pick`).click();
  await expect.poll(() => selected(page)).toBe(`station:${id}`);
}

/**
 * The tour.json of a saved zip.
 * @param {Buffer} zip
 */
async function savedTour(zip) {
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(zip)));
  const entry = (await reader.getEntries()).find(
    (e) => e.filename === "tour.json",
  );
  const text = (await entry?.getData?.(new TextWriter())) ?? "{}";
  await reader.close();
  return JSON.parse(text);
}

test("a station's name, description and radius typed in the inspector are one step each, saved, and open again", async ({
  page,
  context,
}) => {
  test.slow();
  await openTour(page, await twoPinTour());
  await selectStation(page, "a");
  const start = await revision(page);

  // The name: Enter keeps it, the tree says it.
  await field(page, "title").fill("Market gate");
  await field(page, "title").press("Enter");
  await expect
    .poll(async () => (await stationNow(page, "a")).title)
    .toBe("Market gate");
  expect(await revision(page)).toBe(start + 1);
  await expect(
    page.locator('#tree-body .card[data-station="a"]'),
  ).toContainText("Market gate");

  // Escape puts the tour's value back and writes nothing; the station
  // stays selected.
  await field(page, "title").fill("Not this");
  await field(page, "title").press("Escape");
  await expect(field(page, "title")).toHaveValue("Market gate");
  expect(await revision(page)).toBe(start + 1);
  expect(await selected(page)).toBe("station:a");

  // The description is prose: Enter starts a new line and writes nothing.
  // Tab leaves it, which keeps it, and the focus lands on the next field
  // although the edit draws the inspector again (Chromium drops a focus
  // whose target a draw took out of the page).
  await field(page, "description").fill("Where the market");
  await field(page, "description").press("Enter");
  await field(page, "description").pressSequentially("meets");
  expect(await revision(page)).toBe(start + 1);
  await field(page, "description").press("Tab");
  await expect
    .poll(async () => (await stationNow(page, "a")).description)
    .toBe("Where the market\nmeets");
  expect(await revision(page)).toBe(start + 2);
  // A button is handed the focus too: the Place disclosure is next, and
  // the radius is in it, first.
  await expect(act(page, "position")).toBeFocused();
  await expect(act(page, "position")).toContainText("Place");
  await act(page, "position").press("Enter");
  await expect(act(page, "position")).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.locator("#shell-inspector .pos .f").first().locator(".flabel, label"),
  ).toHaveText("Radius");

  // The radius, typed with a comma, lowered under the pin: the pin stays
  // in the station, and a line says it stands outside the circle.
  await field(page, "radius").fill("3,5");
  await field(page, "radius").press("Tab");
  await expect
    .poll(async () => (await stationNow(page, "a")).foundRadiusM)
    .toBe(3.5);
  expect(await revision(page)).toBe(start + 3);
  await expect(page.locator("#shell-inspector .warn")).toHaveText(
    "1 item stands outside the circle: visitors see it only from inside the circle.",
  );
  // Tab selected the next field's text, as it does in a field no draw
  // replaced, so typing replaces the value.
  await expect(field(page, "east")).toBeFocused();
  expect(
    await field(page, "east").evaluate((/** @type {any} */ input) => [
      input.selectionEnd - input.selectionStart,
      input.value.length,
    ]),
  ).toEqual([
    (await field(page, "east").inputValue()).length,
    (await field(page, "east").inputValue()).length,
  ]);
  expect(
    stationBlocks(await stationNow(page, "a")).map(
      (/** @type {any} */ i) => i.id,
    ),
  ).toEqual(["pa"]);

  // A value that is no number is said, and writes nothing.
  await field(page, "radius").fill("ten");
  await field(page, "radius").press("Enter");
  await expect(
    page.locator(".toast", { hasText: "Type a number, like 12.5" }),
  ).toBeVisible();
  await expect(field(page, "radius")).toHaveValue("3.5");
  expect(await revision(page)).toBe(start + 3);

  // One undo takes back the radius alone; redo brings it again.
  await page.locator("#studio-undo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).foundRadiusM)
    .toBe(25);
  expect((await stationNow(page, "a")).description).toBe(
    "Where the market\nmeets",
  );
  await page.locator("#studio-redo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).foundRadiusM)
    .toBe(3.5);

  // Saved, and opened again: the three fields as typed.
  const download = page.waitForEvent("download");
  await save(page);
  const saved = await (await download).path();
  const { readFileSync } = await import("node:fs");
  const zip = readFileSync(saved);
  const written = (await savedTour(zip)).stations[0];
  expect(written).toMatchObject({
    id: "a",
    title: "Market gate",
    description: "Where the market\nmeets",
    foundRadiusM: 3.5,
  });
  const next = await context.newPage();
  await openTour(next, zip);
  await selectStation(next, "a");
  await expect(field(next, "title")).toHaveValue("Market gate");
  await expect(field(next, "description")).toHaveValue(
    "Where the market\nmeets",
  );
  await act(next, "position").click();
  await expect(field(next, "radius")).toHaveValue("3.5");
});

/**
 * Whether the page asks before it is left now: the page's own
 * `beforeunload` listener run on a cancellable event, without leaving.
 * @param {import("@playwright/test").Page} page
 */
function asksBeforeLeaving(page) {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test("typing not yet left in an inspector field asks before the tab closes and holds the autosave", async ({
  page,
}) => {
  // Why: the 3D inspector is the editor's only place to type, and a field
  // being typed in is in no tour and no draft until it is left. Closing
  // the tab mid-typing, with no other change, lost the words without a
  // question; and an autosave falling due mid-typing wrote the tour
  // without them and said it was saved.
  test.slow();
  // A long delay, so the typing below surely starts before the save is
  // due, however slow the runner.
  await page.addInitScript(() => {
    /** @type {any} */ (window).__tourEditorAutosave = {
      delayMs: 10_000,
      maxWaitMs: 3_600_000,
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await answerHosts(page);
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await offerOpfsFile(page, await twoPinTour(), "two-pins.zip");
  await page.locator(".start-choice:has(#start-tour)").click();
  await page.locator("#choose-btn").click();
  await page.locator("#start-open").click();
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await expect(page.locator("body")).toHaveAttribute("data-autosave", "idle");
  await selectStation(page, "a");
  const start = await revision(page);

  // Typing alone, nothing committed: leaving asks. Escape puts the
  // tour's value back, and then nothing is left to lose.
  expect(await asksBeforeLeaving(page)).toBe(false);
  await field(page, "title").fill("Market gate");
  expect(await asksBeforeLeaving(page)).toBe(true);
  expect(await revision(page)).toBe(start);
  await field(page, "title").press("Escape");
  expect(await asksBeforeLeaving(page)).toBe(false);

  // A committed name, then a description being typed when the save falls
  // due: the save waits for it.
  await field(page, "title").fill("Market gate");
  await field(page, "title").press("Enter");
  await expect(page.locator("body")).toHaveAttribute(
    "data-autosave",
    "waiting",
  );
  await field(page, "description").fill("Where the market");
  await expect(page.locator("body")).toHaveAttribute("data-autosave", "held", {
    timeout: 30_000,
  });
  expect((await readOpfsTour(page, "two-pins.zip"))["tour.json"]).not.toContain(
    "Market gate",
  );
  // Leaving the field ends the hold: one save writes both.
  await field(page, "description").press("Tab");
  await expect(page.locator("#save-status")).toHaveText(
    "Saved to two-pins.zip",
    { timeout: 30_000 },
  );
  const saved = (await readOpfsTour(page, "two-pins.zip"))["tour.json"];
  expect(saved).toContain("Market gate");
  expect(saved).toContain("Where the market");

  // The real close, mid-typing with everything else saved: the browser
  // asks.
  await field(page, "title").fill("Not left yet");
  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
});

test("a station's Name and Description are labelled fields: the description grows, each is its own undo step and change, kept over a reload by the draft, saved and opened again", async ({
  page,
  context,
}) => {
  // Why (AU-2, the owner's audit of 2026-10-27): the owner could not see
  // how to correct a station's name and description in the desktop editor:
  // the name was an unlabelled borderless title, the description one row
  // high. Both are now labelled fields, found by their labels as a screen
  // reader finds them; the description grows with its text; and every edit
  // goes through one shared tour document: one undo step per field, counted
  // as a change, backed up by the draft, saved.
  test.slow();
  const zip = await twoPinTour();
  await openTour(page, zip);
  await selectStation(page, "a");
  const inspector = page.locator("#shell-inspector");
  const name = inspector.getByLabel("Name", { exact: true });
  const description = inspector.getByLabel("Description", { exact: true });
  await expect(name).toHaveValue("Station A");
  await expect(name).toHaveAttribute("data-field", "title");
  await expect(description).toHaveAttribute("data-field", "description");
  await expect(inspector.locator("label", { hasText: "Name" })).toBeVisible();
  await expect(
    inspector.locator("label", { hasText: "Description" }),
  ).toBeVisible();
  const start = await revision(page);

  await name.fill("Market gate");
  await name.press("Enter");
  await expect
    .poll(async () => (await stationNow(page, "a")).title)
    .toBe("Market gate");
  // The head shows the name it now has.
  await expect(page.locator("#inspector-head .ttl")).toHaveText("Market gate");

  // The description grows with its text, line by line.
  const empty = (await description.boundingBox())?.height ?? 0;
  const text = [
    "Where the market",
    "meets the old wall,",
    "the gate stood",
    "until 1870:",
    "look for the stones",
    "set in the road.",
  ].join("\n");
  await description.fill(text);
  const grown = (await description.boundingBox())?.height ?? 0;
  expect(grown).toBeGreaterThan(empty + 20);
  await description.press("Tab");
  await expect
    .poll(async () => (await stationNow(page, "a")).description)
    .toBe(text);
  // Two steps on the history, one changed station on the status line
  // (the line counts what changed, not the keystrokes).
  expect(await revision(page)).toBe(start + 2);
  await expect(page.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );

  // One undo per field: the description first, then the name.
  await page.locator("#studio-undo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).description ?? "")
    .toBe("");
  expect((await stationNow(page, "a")).title).toBe("Market gate");
  await page.locator("#studio-undo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).title)
    .toBe("Station A");
  await page.locator("#studio-redo").click();
  await page.locator("#studio-redo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).description)
    .toBe(text);
  await expect(name).toHaveValue("Market gate");
  await expect(description).toHaveValue(text);

  // A reload: the draft offers both, and Restore brings them back.
  await expect(page.locator("body")).toHaveAttribute("data-draft", "saved");
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await openZip(page, zip, "two-pins.zip");
  const offer = page.locator("#draft-modal");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(offer).toBeHidden();
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await selectStation(page, "a");
  await expect(name).toHaveValue("Market gate");
  await expect(description).toHaveValue(text);

  // Saved, and opened again in a new page: both as typed.
  const download = page.waitForEvent("download");
  await save(page);
  const saved = await (await download).path();
  const { readFileSync } = await import("node:fs");
  const written = readFileSync(saved);
  expect((await savedTour(written)).stations[0]).toMatchObject({
    id: "a",
    title: "Market gate",
    description: text,
  });
  const next = await context.newPage();
  await openTour(next, written);
  await selectStation(next, "a");
  const again = next.locator("#shell-inspector");
  await expect(again.getByLabel("Name", { exact: true })).toHaveValue(
    "Market gate",
  );
  await expect(again.getByLabel("Description", { exact: true })).toHaveValue(
    text,
  );
});

test("a short text's caption and Description are typed in the inspector: one step each, refused over the cap, saved and opened again", async ({
  page,
  context,
}) => {
  // Why (B2c): a block's other text fields are typed in the inspector by
  // the format's caps (block-fields.ts). The field is found by its label,
  // its count is the format's and is read with it (aria-describedby), an
  // edit is one undo step in the tour document, a text over the cap changes
  // nothing, and what was typed is saved.
  test.slow();
  await openTour(page, await twoPinTour());
  await selectStation(page, "a");
  await page
    .locator('#tree-body .card[data-station="a"] [data-select="pa"]')
    .click();
  await expect.poll(() => selected(page)).toBe("pa");
  const inspector = page.locator("#shell-inspector");
  await expect(inspector.locator(".sub")).toHaveText("Pin in Station A");
  const description = inspector.getByLabel("Description", { exact: true });
  await expect(description).toHaveAttribute("data-field", "description");
  // The count the field names (its ids are drawn afresh with the
  // inspector, so read the name each time). The count comes first; a field
  // whose text was refused names its "Not saved" mark after it.
  const countOf = async () => {
    const ids = await description.getAttribute("aria-describedby");
    return inspector.locator(`#${(ids ?? "").split(" ")[0]}`);
  };
  await expect(await countOf()).toHaveText("0 / 160");
  const start = await revision(page);
  const blockNow = async () =>
    stationBlocks(await stationNow(page, "a")).find(
      (/** @type {any} */ b) => b.id === "pa",
    );

  // The caption, typed in the body's text area labelled Text and left:
  // one step.
  const caption = inspector.getByLabel("Text", { exact: true });
  await expect(caption).toHaveAttribute("data-field", "title");
  await expect(caption).toHaveValue("Pin a");
  await caption.fill("The old well");
  await caption.press("Tab");
  await expect
    .poll(async () => (await blockNow())?.caption)
    .toBe("The old well");
  expect(await revision(page)).toBe(start + 1);

  await description.fill("Under the arch");
  await expect(await countOf()).toHaveText("14 / 160");
  await description.press("Tab");
  await expect
    .poll(async () => (await blockNow())?.description)
    .toBe("Under the arch");
  expect(await revision(page)).toBe(start + 2);
  await page.locator("#studio-undo").click();
  await expect.poll(async () => (await blockNow())?.description ?? "").toBe("");
  await page.locator("#studio-redo").click();
  await expect
    .poll(async () => (await blockNow())?.description)
    .toBe("Under the arch");

  // Over the cap: marked as it is typed, and nothing written (undo and
  // redo moved the revision too: compare with it as it stands now). The
  // refused text stays in the field, so the creator can shorten it rather
  // than type it again.
  const beforeOver = await revision(page);
  await description.fill("x".repeat(161));
  const over = await countOf();
  await expect(over).toHaveText("161 / 160");
  await expect(over).toHaveAttribute("data-over", "");
  await description.press("Tab");
  await expect(
    page.locator(".toast", {
      hasText: "A description takes at most 160 characters.",
    }),
  ).toBeVisible();
  expect(await revision(page)).toBe(beforeOver);
  expect((await blockNow())?.description).toBe("Under the arch");
  await expect(description).toHaveValue("x".repeat(161));
  await expect(await countOf()).toHaveText("161 / 160");
  await expect(description).toHaveAccessibleDescription(/Not saved/);

  // Saved, and opened again in a new page: as typed.
  const download = page.waitForEvent("download");
  await save(page);
  const saved = await (await download).path();
  const { readFileSync } = await import("node:fs");
  const written = readFileSync(saved);
  expect(
    stationBlocks((await savedTour(written)).stations[0])[0],
  ).toMatchObject({
    id: "pa",
    caption: "The old well",
    description: "Under the arch",
  });
  const next = await context.newPage();
  await openTour(next, written);
  await selectStation(next, "a");
  await next
    .locator('#tree-body .card[data-station="a"] [data-select="pa"]')
    .click();
  await expect(
    next.locator("#shell-inspector").getByLabel("Description", { exact: true }),
  ).toHaveValue("Under the arch");
  await expect(field(next, "title")).toHaveValue("The old well");
});

test("a pin text of several lines is typed in the inspector's text area: its lines kept, one step, saved and opened again", async ({
  page,
  context,
}) => {
  // Why: a pin's text is typed in the inspector's text area labelled
  // Text, whatever its lines, where Enter starts a new line. Its lines must reach the tour as
  // one step and come back on the next open, as typed.
  test.slow();
  await openTour(page, await twoPinTour("Pin a\nby the gate"));
  await selectStation(page, "a");
  await page
    .locator('#tree-body .card[data-station="a"] [data-select="pa"]')
    .click();
  await expect.poll(() => selected(page)).toBe("pa");
  const inspector = page.locator("#shell-inspector");
  const text = inspector.getByLabel("Text", { exact: true });
  await expect(text).toHaveAttribute("data-field", "title");
  await expect(text).toHaveValue("Pin a\nby the gate");
  const start = await revision(page);
  const blockNow = async () =>
    stationBlocks(await stationNow(page, "a")).find(
      (/** @type {any} */ b) => b.id === "pa",
    );

  await text.fill("The old well");
  await text.press("Enter");
  await text.pressSequentially("north side");
  await text.press("Tab");
  await expect
    .poll(async () => (await blockNow())?.caption)
    .toBe("The old well\nnorth side");
  expect(await revision(page)).toBe(start + 1);

  const download = page.waitForEvent("download");
  await save(page);
  const saved = await (await download).path();
  const { readFileSync } = await import("node:fs");
  const written = readFileSync(saved);
  expect(
    stationBlocks((await savedTour(written)).stations[0])[0],
  ).toMatchObject({ id: "pa", caption: "The old well\nnorth side" });
  const next = await context.newPage();
  await openTour(next, written);
  await selectStation(next, "a");
  await next
    .locator('#tree-body .card[data-station="a"] [data-select="pa"]')
    .click();
  await expect(
    next.locator("#shell-inspector").getByLabel("Text", { exact: true }),
  ).toHaveValue("The old well\nnorth side");
});

test("Put items on the ground, Put on the ground, Add a pin, a pin's text and a typed place are one step each", async ({
  page,
}) => {
  // Its flows run one after another: about 67 s on CI, 89 at the worst of 25.
  test.setTimeout(180_000);
  await openTour(page, await twoPinTour());
  await selectStation(page, "a");
  const ground = SQUARE_GROUND_M + N_M;
  const pinAlt = async (/** @type {string} */ station) => {
    const at = await page.evaluate(
      (id) => /** @type {any} */ (window).__tourEditor.view3dPointOf(id),
      `p${station}`,
    );
    return at;
  };
  expect(await pinAlt("a")).not.toBeNull();

  // Station a's pin stands 1.5 m up: once the ground has loaded, the
  // command says one item is off it.
  await expect(act(page, "ground-items")).toContainText("1 off", {
    timeout: 30_000,
  });
  const start = await revision(page);
  await act(page, "ground-items").click();
  await expect(
    page.locator(".toast", { hasText: "Put 1 item on the ground" }),
  ).toBeVisible();
  expect(await revision(page)).toBe(start + 1);
  const anchor = (await stationNow(page, "a")).geo.alt;
  expect(
    stationBlocks(await stationNow(page, "a"))[0].pose.position[1],
  ).toBeCloseTo(0, 1);
  expect(anchor).toBeCloseTo(ground, 1);
  // Nothing off it now: the command is off.
  await expect(act(page, "ground-items")).toBeDisabled();
  await page.locator("#studio-undo").click();
  await expect
    .poll(
      async () =>
        stationBlocks(await stationNow(page, "a"))[0].pose.position[1],
    )
    .toBeCloseTo(1.5, 1);

  // Station b stands 3 m over the ground; locked, its own Put on the
  // ground is off, and its place takes no typing.
  await selectStation(page, "b");
  await page.locator('#shell-inspector [data-act="position"]').click();
  await expect(act(page, "ground")).toBeDisabled();
  await expect(field(page, "east")).toHaveAttribute("readonly", "");
  await act(page, "lock").click();
  await expect(act(page, "ground")).toBeEnabled();
  await expect(act(page, "ground")).toContainText("3.0 m up");
  const before = await revision(page);
  await act(page, "ground").click();
  await expect(
    page.locator(".toast", { hasText: "Put on the ground" }),
  ).toBeVisible();
  expect(await revision(page)).toBe(before + 1);
  expect((await stationNow(page, "b")).geo.alt).toBeCloseTo(ground, 1);

  // A typed place: 5 m further east, where the 3D view draws it.
  const was = await page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.view3dPointOf("station:b"),
  );
  const east = Number(await field(page, "east").inputValue());
  await field(page, "east").fill(String(east + 5));
  await field(page, "east").press("Enter");
  await expect.poll(() => revision(page)).toBe(before + 2);
  const now = await page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.view3dPointOf("station:b"),
  );
  expect(now[0] - was[0]).toBeCloseTo(5, 1);
  expect(now[2] - was[2]).toBeCloseTo(0, 1);
  // A typed heading: the station faces it.
  await field(page, "heading").fill("90");
  await field(page, "heading").press("Enter");
  await expect.poll(() => revision(page)).toBe(before + 3);
  await expect(field(page, "heading")).toHaveValue("90.0");

  // Add a pin (the row's "+"): a new pin in b, selected and said; its
  // words typed in the body's text area and left.
  await page.locator('#tree-body .card[data-station="b"] .head .add').click();
  await page.locator('#tree-add-menu [data-kind="shortText"]').click();
  await expect(
    page.locator(".toast", { hasText: 'Added a pin to "Station B"' }),
  ).toBeVisible();
  expect(await revision(page)).toBe(before + 4);
  const pin = await selected(page);
  expect(
    stationBlocks(await stationNow(page, "b")).map(
      (/** @type {any} */ i) => i.id,
    ),
  ).toContain(pin);
  await expect(field(page, "title")).toHaveValue("New pin 2");
  await field(page, "title").fill("Look up");
  await field(page, "title").press("Tab");
  await expect
    .poll(
      async () =>
        stationBlocks(await stationNow(page, "b")).find(
          (/** @type {any} */ i) => i.id === pin,
        )?.caption,
    )
    .toBe("Look up");
  expect(await revision(page)).toBe(before + 5);

  // A draw while typing: a change made elsewhere (the radius, through the
  // session) draws the inspector again under the cursor. Chromium fires
  // the field's focusout during that draw; the half-typed words are not
  // written, and stay, focused. Finished and left by Tab, they are one
  // step, the next field has the focus, and one undo takes them back
  // alone.
  await selectStation(page, "a");
  const typedFrom = await revision(page);
  await field(page, "description").fill("By the foun");
  await page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor
      .editor()
      .editStation("a", { foundRadiusM: 24 }),
  );
  // Drawn again: the Place row says the new radius.
  await expect(act(page, "position").locator(".sum")).toContainText("r 24 m");
  expect(await revision(page)).toBe(typedFrom + 1);
  await expect(field(page, "description")).toBeFocused();
  await expect(field(page, "description")).toHaveValue("By the foun");
  await field(page, "description").press("End");
  await field(page, "description").pressSequentially("tain");
  await field(page, "description").press("Tab");
  await expect
    .poll(async () => (await stationNow(page, "a")).description)
    .toBe("By the fountain");
  expect(await revision(page)).toBe(typedFrom + 2);
  await expect(act(page, "position")).toBeFocused();
  await page.locator("#studio-undo").click();
  await expect
    .poll(async () => (await stationNow(page, "a")).description ?? "")
    .toBe("");
  expect((await stationNow(page, "a")).foundRadiusM).toBe(24);

  // An item typed into another station's circle asks first: No leaves it
  // in its station, where it was typed, and says so; Yes changes it. Typed
  // out of every circle it asks nothing and stays. A move makes no station.
  /** @type {string[]} */
  const asked = [];
  let answer = false;
  page.on("dialog", (dialog) => {
    asked.push(dialog.message());
    void (answer ? dialog.accept() : dialog.dismiss());
  });
  const stationsBefore = (await tourNow(page)).stations.length;
  const homeOfPin = async () =>
    (await tourNow(page)).stations.find((/** @type {any} */ s) =>
      stationBlocks(s).some((/** @type {any} */ i) => i.id === "pa"),
    ).id;
  await page
    .locator('#tree-body .card[data-station="a"] [data-select="pa"]')
    .click();
  await expect.poll(() => selected(page)).toBe("pa");
  await act(page, "position").click();
  // 60 m north of a: inside b's circle (b is 44 m north, its radius 25).
  await field(page, "north").fill("60");
  await field(page, "north").press("Enter");
  await expect(
    page.locator(".toast", {
      hasText: `"Pin a" stays in Station A, outside its circle`,
    }),
  ).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("Station A");
  expect(asked[0]).toContain("Station B");
  expect(await homeOfPin()).toBe("a");
  // Undo takes the move back, and this time the answer is Yes.
  await page.locator("#studio-undo").click();
  answer = true;
  await field(page, "north").fill("60");
  await field(page, "north").press("Enter");
  await expect(
    page.locator(".toast", { hasText: `"Pin a" is now in Station B` }),
  ).toBeVisible();
  expect(await homeOfPin()).toBe("b");
  expect(asked).toHaveLength(2);
  // One step: its Undo gives it back to its station.
  await page.locator("#studio-undo").click();
  await expect.poll(homeOfPin).toBe("a");
  // Out of every circle: no question, and no new station.
  await field(page, "north").fill("-100");
  await field(page, "north").press("Enter");
  await expect(
    page.locator(".toast", {
      hasText: `"Pin a" stays in Station A, outside its circle`,
    }),
  ).toHaveCount(1);
  expect(asked).toHaveLength(2);
  expect(await homeOfPin()).toBe("a");
  expect((await tourNow(page)).stations).toHaveLength(stationsBefore);
});

/**
 * The inspector's fields at one window size, by the prototype's
 * measures: the name in the head, the commands, a field's label and its
 * box, the card's pictures, all inside the dock and the window.
 * @param {import("@playwright/test").Page} page
 * @param {{ width: number, height: number }} size
 */
async function expectInspectorLayout(page, size) {
  const at = `at ${String(size.width)}x${String(size.height)}`;
  const l = await inspectorLayoutOf(page);
  const dock = l.dock;
  expect(dock.x, at).toBeGreaterThanOrEqual(0);
  expect(dock.x + dock.width, at).toBeLessThanOrEqual(size.width);
  // The head: the station's name as text, 6 px after the kind's icon
  // (AU-2: the name is typed in its labelled field below).
  expect(l.title.x - (l.icon.x + l.icon.width), at).toBe(6);
  // The commands: 28 px rows, 6 px in from the dock's edge (a phone's
  // sheet has no border at its side; docked, the line beside it is the
  // docking's splitter), one under another - Delete last, after a 1 px
  // separator 4 px from each.
  expect(l.acts.length, at).toBe(2);
  let last = null;
  for (const b of l.acts) {
    expect(b.height, at).toBe(28);
    expect(b.x - dock.x, at).toBe(6);
    if (last !== null)
      expect(b.y - (last.y + last.height), at).toBeCloseTo(9, 0);
    last = b;
  }
  await expect(
    page.locator("#inspector-body > .acts > .act").last(),
  ).toHaveAttribute("data-act", "delete");
  // A field: its label 74 px, its box 6 px after, 24 px high (the
  // description three lines, 52 px, AU-2), inside the dock's 12 px
  // padding (and its left border: the dock is flush with the window's
  // right edge). The name first, the description under it.
  expect(l.fields.description.row.y, at).toBeGreaterThan(l.fields.title.row.y);
  for (const name of /** @type {const} */ ([
    "title",
    "description",
    "radius",
  ])) {
    const { row: r, label, shown } = l.fields[name];
    expect(label.width, `${name} ${at}`).toBe(74);
    // The radius: its slider after the label, its number after the slider.
    const first = name === "radius" ? l.slider : shown;
    expect(first.x - (label.x + label.width), `${name} ${at}`).toBe(6);
    if (name === "radius") {
      expect(shown.x, at).toBeGreaterThanOrEqual(l.slider.x + l.slider.width);
    }
    expect(shown.height, `${name} ${at}`).toBe(
      name === "description" ? 52 : 24,
    );
    // Its 12 px padding from the dock's edge (no border at its side, as
    // above).
    expect(r.x - dock.x, `${name} ${at}`).toBe(12);
    expect(shown.x + shown.width, `${name} ${at}`).toBeLessThanOrEqual(
      dock.x + dock.width - 12 + 0.5,
    );
  }
  // The card's pictures: 54 x 32 px, after the label's 74 px and a 6 px
  // gap, the label centred beside them.
  const { thumb, tag } = l;
  expect([thumb.width, thumb.height], at).toEqual([54, 32]);
  expect(tag.width, at).toBe(74);
  expect(thumb.x - (tag.x + tag.width), at).toBe(6);
  expect(
    Math.abs(tag.y + tag.height / 2 - (thumb.y + thumb.height / 2)),
    at,
  ).toBeLessThanOrEqual(1);
  // Place, open: the radius, then the anchor, the heading, the height.
  expect(l.positionRows, at).toEqual(["Radius", "Anchor", "Heading", "Height"]);
}

/**
 * Everything `expectInspectorLayout` reads, in one round trip to the page:
 * each read through Playwright waits on the software-drawn 3D view, about
 * 31 of them per size. As the locators it replaces: a field's row is its
 * nearest `div` ancestor whose class holds an "f", each single part must
 * be the only match (a throw names it otherwise), "Card image" is matched
 * as Playwright's `hasText` does (any case, inside the text).
 * @param {import("@playwright/test").Page} page
 */
function inspectorLayoutOf(page) {
  return page.evaluate(() => {
    /** @param {Element} el */
    const rect = (el) => {
      if (el.getClientRects().length === 0) {
        throw new Error(`not shown: ${el.outerHTML.slice(0, 80)}`);
      }
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    /** @param {ParentNode} root @param {string} selector */
    const one = (root, selector) => {
      const all = root.querySelectorAll(selector);
      if (all.length !== 1) {
        throw new Error(`${String(all.length)} matches, not one: ${selector}`);
      }
      return /** @type {Element} */ (all[0]);
    };
    /** @param {Element} el */
    const rowOf = (el) => {
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        if (p.tagName === "DIV" && p.className.includes("f")) return p;
      }
      throw new Error("no field row");
    };
    const fieldOf = (/** @type {string} */ name) => {
      const input = one(document, `#shell-inspector [data-field="${name}"]`);
      const row = rowOf(input);
      const shownEl =
        name === "radius"
          ? /** @type {Element} */ (input.parentElement)
          : input;
      return {
        row: rect(row),
        label: rect(one(row, "label")),
        shown: rect(shownEl),
      };
    };
    const tags = [
      ...document.querySelectorAll("#shell-inspector .flabel"),
    ].filter((t) => (t.textContent ?? "").toLowerCase().includes("card image"));
    if (tags.length !== 1) {
      throw new Error(`${String(tags.length)} "Card image" labels, not one`);
    }
    const thumb = document.querySelector("#shell-inspector button.thumb");
    if (thumb === null) throw new Error("no card picture");
    return {
      dock: rect(one(document, "#shell-inspector")),
      icon: rect(one(document, "#inspector-head .hic")),
      title: rect(one(document, "#inspector-head .ttl")),
      acts: [
        ...document.querySelectorAll("#inspector-body > .acts > .act"),
      ].map(rect),
      fields: {
        title: fieldOf("title"),
        description: fieldOf("description"),
        radius: fieldOf("radius"),
      },
      slider: rect(
        one(document, '#shell-inspector [data-act="radius-slider"]'),
      ),
      thumb: rect(thumb),
      tag: rect(/** @type {Element} */ (tags[0])),
      positionRows: [
        ...document.querySelectorAll(
          "#shell-inspector .pos > .f > :is(label, .flabel)",
        ),
      ].map((r) => r.textContent ?? ""),
    };
  });
}

test("the inspector's fields sit in place at a phone, a phone in landscape, a tablet and a desktop", async ({
  page,
}) => {
  test.slow();
  await useWideFont(page);
  await answerHosts(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSampleIn3d(page);
  // The gate, whose card can show the tour's image: the picker shows.
  await selectStation(page, "gate");
  for (const size of [
    { width: 1440, height: 900 },
    { width: 820, height: 1180 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await dockSettled(page, size.width);
    await expect(field(page, "title")).toBeVisible();
    // A folded dock (the dock rule at a narrow window) shows its head
    // only: unfold it to measure.
    const fold = page.locator('#inspector-head [data-act="fold"]');
    if ((await fold.getAttribute("aria-label")) === "Show the details") {
      await fold.click();
    }
    const disc = page.locator('#shell-inspector [data-act="position"]');
    if ((await disc.getAttribute("aria-expanded")) !== "true") {
      await disc.click();
    }
    await expectInspectorLayout(page, size);
  }
});

/**
 * The editor with the blocks tour (a story with a character, an untitled
 * picture, a titled picture and a model at its gate) open in the 3D view,
 * the gate selected; saves go to a download.
 * @param {import("@playwright/test").Page} page
 */
async function openBlocksTour(page) {
  const zip = Buffer.from(
    await (
      await fetch("http://127.0.0.1:5197/ranges-ok/blocks-tour.zip")
    ).arrayBuffer(),
  );
  await page.context().addInitScript(() => {
    // @ts-expect-error - absent in this browser for the test.
    delete window.showOpenFilePicker;
    // @ts-expect-error - absent in this browser for the test.
    delete window.showSaveFilePicker;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await answerHosts(page);
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await openZip(page, zip, "blocks-tour.zip");
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await selectStation(page, "gate");
}

/**
 * The gate's blocks of a saved zip, through the browser's download.
 * @param {import("@playwright/test").Page} page
 */
async function savedGateBlocks(page) {
  const download = page.waitForEvent("download");
  await save(page);
  const { readFileSync } = await import("node:fs");
  const written = readFileSync(await (await download).path());
  const gate = (await savedTour(written)).stations.find(
    (/** @type {any} */ s) => s.id === "gate",
  );
  return (/** @type {string} */ id) =>
    stationBlocks(gate).find((/** @type {any} */ b) => b.id === id);
}

// Why: a picture's title and alt text and a model's title are typed in
// the inspector by the format's caps; each edit must reach the shared tour
// document and be written by the save. The tree names an untitled picture
// by its kind, a titled one by its title. A draft reload and a new open
// of the saved file are not repeated here: the draft keeps an item's
// edits ("edits survive a closed tab" in editor-files.spec.js), and a
// station's typed fields come back over a reload and a new open above.
test("a picture's and a model's fields are typed in the inspector, the tree names them, and the save writes them", async ({
  page,
}) => {
  test.slow();
  await openBlocksTour(page);
  const inspector = page.locator("#shell-inspector");
  const card = page.locator('#tree-body .card[data-station="gate"]');
  // An untitled picture is named by its kind in the tree.
  await expect(card.locator('[data-select="gate-knight"]')).toContainText(
    "Photo",
  );
  const blockNow = async (/** @type {string} */ id) =>
    stationBlocks(await stationNow(page, "gate")).find(
      (/** @type {any} */ b) => b.id === id,
    );

  await card.locator('[data-select="gate-photo"]').click();
  await expect.poll(() => selected(page)).toBe("gate-photo");
  await expect(inspector.locator(".sub")).toHaveText("Photo in The gate");
  await inspector.getByLabel("Title", { exact: true }).fill("Dusk");
  await inspector.getByLabel("Title", { exact: true }).press("Enter");
  await expect
    .poll(async () => (await blockNow("gate-photo"))?.title)
    .toBe("Dusk");
  const alt = inspector.getByLabel("Alt text", { exact: true });
  await alt.fill("The gate's two towers against a red sky");
  await alt.press("Tab");
  await expect
    .poll(async () => (await blockNow("gate-photo"))?.alt)
    .toBe("The gate's two towers against a red sky");
  // The picture is now named by its title.
  await expect(card.locator('[data-select="gate-photo"]')).toContainText(
    "Dusk",
  );

  await card.locator('[data-select="gate-arch"]').click();
  await expect.poll(() => selected(page)).toBe("gate-arch");
  await expect(inspector.locator(".sub")).toHaveText("3D model in The gate");
  const modelTitle = inspector.getByLabel("Title", { exact: true });
  await expect(modelTitle).toHaveValue("The arch");
  await modelTitle.fill("The castle arch");
  await modelTitle.press("Enter");
  await expect
    .poll(async () => (await blockNow("gate-arch"))?.title)
    .toBe("The castle arch");

  // Saved: as typed, the caption it already had kept.
  const savedBlock = await savedGateBlocks(page);
  expect(savedBlock("gate-photo")).toMatchObject({
    title: "Dusk",
    alt: "The gate's two towers against a red sky",
    caption: "The gate at dusk",
  });
  expect(savedBlock("gate-arch")).toMatchObject({ title: "The castle arch" });
});

// Why: a story's blocks (the 3D view draws none of them) are selected in
// the story's folder and their texts typed in their own inspector: the
// station's lists only the story. A character's line is one step that
// undo takes back and redo puts again, a name over its cap writes nothing,
// and the save writes what was typed. A story's entries come back from
// the draft after a reload in editor3d-tree.spec.js.
test("a story's entry shows its own texts in its own inspector: one step each, undone and redone, refused over its cap, and saved", async ({
  page,
}) => {
  test.slow();
  await openBlocksTour(page);
  const inspector = page.locator("#shell-inspector");
  const card = page.locator('#tree-body .card[data-station="gate"]');
  // The station lists its story, not the story's parts.
  await expect(
    inspector.locator('[data-act="goto:story:gate-story"]'),
  ).toBeVisible();
  await expect(inspector.locator('[data-act="goto:sir-kay"]')).toHaveCount(0);
  await expect(inspector.locator(".isec.character")).toHaveCount(0);
  await card.locator('[data-folder="gate-story"]').click();
  await card.locator('[data-select="sir-kay"]').click();
  await expect.poll(() => selected(page)).toBe("sir-kay");
  // His name heads his own parts, on a line of its own: it once ran into
  // the "View" label after it ("Sir KayView").
  const kayLabels = inspector.locator(
    '.character[data-block="sir-kay"] > .flabel',
  );
  await expect(kayLabels.nth(0)).toHaveText("Sir Kay");
  await expect(kayLabels.nth(1)).toHaveText("View");
  // Both boxes read in one go, the element found in the same call: a
  // locator's evaluate finds it first, and a redraw in between measured a
  // detached element (no boxes) now and then.
  const labels = await page.evaluate(() => {
    const el = document.querySelector(
      '#shell-inspector .character[data-block="sir-kay"]',
    );
    const [name, view] = [
      ...(el?.querySelectorAll(":scope > .flabel") ?? []),
    ].map((l) => l.getBoundingClientRect());
    return {
      nameHeight: name?.height ?? 0,
      nameBottom: (name?.y ?? 0) + (name?.height ?? 0),
      viewTop: view?.y ?? Number.NaN,
    };
  });
  expect(labels.nameHeight).toBeGreaterThan(0);
  expect(labels.viewTop).toBeGreaterThanOrEqual(labels.nameBottom - 0.5);
  const kayNow = async () =>
    stationBlocks(await stationNow(page, "gate")).find(
      (/** @type {any} */ b) => b.id === "sir-kay",
    );

  const kayCaption = field(page, "block:sir-kay:caption");
  await expect(kayCaption).toHaveValue("Halt, traveller!");
  await expect(field(page, "block:sir-kay:name")).toHaveValue("Sir Kay");
  const beforeKay = await revision(page);
  await kayCaption.fill("Halt! Who goes there?");
  await kayCaption.press("Tab");
  await expect
    .poll(async () => (await kayNow())?.caption)
    .toBe("Halt! Who goes there?");
  expect(await revision(page)).toBe(beforeKay + 1);
  await page.locator("#studio-undo").click();
  await expect
    .poll(async () => (await kayNow())?.caption)
    .toBe("Halt, traveller!");
  await page.locator("#studio-redo").click();
  await expect
    .poll(async () => (await kayNow())?.caption)
    .toBe("Halt! Who goes there?");
  const kayName = field(page, "block:sir-kay:name");
  await kayName.fill("x".repeat(81));
  await kayName.press("Tab");
  await expect(
    page.locator(".toast", { hasText: "A name takes at most 80 characters." }),
  ).toBeVisible();
  expect((await kayNow())?.name).toBe("Sir Kay");

  // Saved: as typed.
  const savedBlock = await savedGateBlocks(page);
  expect(savedBlock("sir-kay")).toMatchObject({
    name: "Sir Kay",
    caption: "Halt! Who goes there?",
  });
});
