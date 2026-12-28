// @ts-check
import { expect, test } from "@playwright/test";

import {
  installTourViewerArFakes,
  measureWithGpsFirst,
  standAt,
} from "./ar-fakes.js";
import { fieldsOutOfSight } from "./phone-keyboard.js";
import { E2E_QR_TEXT } from "./qr-fixture.mjs";

/**
 * Why these tests matter: in a WebXR DOM overlay `#ar-root` IS the screen,
 * and nothing in it can be scrolled into view by a creator holding a phone
 * at a poster. A test on a phone found the print-size offer's buttons below
 * the bottom edge: the framework's AR canvas (window-sized, inserted as
 * `#ar-root`'s first child) sat in the page flow and pushed the whole panel
 * down a screen height. No test saw it because the AR fakes inserted no
 * canvas and nothing measured the overlay. Every control the creator can
 * see must lie within one screen height of the overlay's top, in the
 * tallest state the panel reaches (the offer, the live readout,
 * `?debug=1`), on small phones.
 */

const RANGES_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/tour.zip";
/** Tours whose gate stands an item of each kind: a pin, pictures, a model;
 *  and a long text. */
const BLOCKS_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/blocks-tour.zip";
const LONG_TEXT_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/long-text-tour.zip";

/**
 * The visible `#ar-root` controls whose bottom edge lies more than one
 * screen height below the overlay's top - measured without scrolling: on
 * the device `#ar-root` fills the screen from its top edge.
 */
async function controlsBelowTheFold(page) {
  return page.evaluate(() => {
    const root = /** @type {HTMLElement} */ (
      document.getElementById("ar-root")
    );
    const top = root.getBoundingClientRect().top;
    return [...root.querySelectorAll("button, input")]
      .map((el) => /** @type {HTMLElement} */ (el))
      .filter((el) => el.offsetParent !== null)
      .filter(
        (el) => el.getBoundingClientRect().bottom - top > window.innerHeight,
      )
      .map((el) => el.id || el.dataset.testid || el.tagName);
  });
}

// One phone: the smallest supported screen. The check is vertical only
// (no control below the screen's bottom), and taller phones (360x800,
// 390x844) give the panel more height. The one width rule between them,
// `@media (width <= 380px)` in index.html, tightens the creator's chips in
// AR, not this panel, and makes nothing taller, so whatever fits here
// fits there.
const PHONES = [{ width: 360, height: 640 }];

for (const viewport of PHONES) {
  test(`every AR panel control fits a ${viewport.width}x${viewport.height} screen, with the size offer open${viewport.height === 640 ? " @pr" : ""}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    // A print that came out at 96 % of the typed 0.16 m (the owner's).
    await installTourViewerArFakes(page, { printSizeM: 0.154 });
    await page.goto("/?debug=1");
    await page.getByTestId("link-input").fill(RANGES_ARCHIVE);
    await page.getByTestId("open-button").click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-tour-open",
      "settled",
      {
        timeout: 15000,
      },
    );
    const step = page.getByTestId("step-measure");
    if (!(await step.evaluate((el) => /** @type {any} */ (el).open))) {
      await page.getByTestId("station-measure").click();
    }
    // The troubleshooting recording's marker is one more line inside the
    // overlay - part of the tallest state the panel reaches.
    await page.getByTestId("record-session").check();
    await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
    await page.getByTestId("enter-ar").click();
    await expect(page.getByTestId("recording-marker")).toBeVisible();
    await page.evaluate((text) => {
      /** @type {any} */ (window).__tourViewerTest.armQrDetection(text);
    }, E2E_QR_TEXT);
    await expect
      .poll(
        async () => {
          await page.evaluate(() => {
            /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
          });
          return page.getByTestId("size-offer-use").isVisible();
        },
        { timeout: 20000 },
      )
      .toBe(true);

    expect(await controlsBelowTheFold(page)).toEqual([]);
    // The offer sits above the status line (the owner's decision).
    const offerY = (await page.getByTestId("size-offer").boundingBox())?.y ?? 0;
    const statusY =
      (await page.getByTestId("setup-status").boundingBox())?.y ?? 0;
    expect(offerY).toBeLessThan(statusY);
  });
}

for (const viewport of PHONES) {
  test(`every AR panel control fits a ${viewport.width}x${viewport.height} screen, with the longest scan-to-open note`, async ({
    page,
  }) => {
    // With no tour open the panel carries the code's status line, whose
    // longest form is a file not hosted yet - one more line of text above
    // the controls on a small phone.
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page);
    await page.goto("/?debug=1");
    const step = page.getByTestId("step-measure");
    if (!(await step.evaluate((el) => /** @type {any} */ (el).open))) {
      await page.getByTestId("station-measure").click();
    }
    await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
    await page.getByTestId("enter-ar").click();
    const missing = `https://gps.csutil.com/tour/?qr=${encodeURIComponent(
      "http://127.0.0.1:5197/ranges-ok/does-not-exist.zip",
    )}`;
    await page.evaluate((text) => {
      /** @type {any} */ (window).__tourViewerTest.armQrDetection(text);
    }, missing);
    await expect
      .poll(
        async () => {
          await page.evaluate(() => {
            /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
          });
          return page.getByTestId("setup-status").textContent();
        },
        { timeout: 20000 },
      )
      .toMatch(/in view to try again/);

    expect(await controlsBelowTheFold(page)).toEqual([]);
  });
}

for (const viewport of PHONES) {
  test(`every AR panel control fits a ${viewport.width}x${viewport.height} screen, with an object selected by a tap`, async ({
    page,
  }) => {
    // The editing state: a hosted tour reopened, its stored code measured
    // again, and the hosted pin selected by a tap on it - its card with
    // the menu behind "More" open, and the recording marker.
    await page.setViewportSize(viewport);
    await installTourViewerArFakes(page);
    await page.goto("/?debug=1");
    await page.getByTestId("link-input").fill(RANGES_ARCHIVE);
    await page.getByTestId("open-button").click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-tour-open",
      "settled",
      {
        timeout: 15000,
      },
    );
    const step = page.getByTestId("step-measure");
    if (!(await step.evaluate((el) => /** @type {any} */ (el).open))) {
      await page.getByTestId("station-measure").click();
    }
    await page.getByTestId("record-session").check();
    await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
    await page.getByTestId("enter-ar").click();
    await measureWithGpsFirst(page);

    // Selected by a tap on it (polish round M3: the chooser is gone).
    await page.evaluate(() => {
      const t = /** @type {any} */ (window).__tourViewerTest;
      t.pickId = "fixturepin01";
      t.tapXr();
    });
    const selected = page.locator(
      '[data-testid="object-row"][data-selected="true"]',
    );
    await expect(selected.getByTestId("object-edit")).toBeVisible();
    await expect(selected.getByTestId("object-close")).toBeVisible();
    await selected.getByTestId("object-more").click();
    await expect(selected.getByTestId("object-move")).toBeVisible();
    // Object mode: the place buttons step aside.
    await expect(page.getByTestId("setup-pin")).toBeHidden();

    expect(await controlsBelowTheFold(page)).toEqual([]);
  });
}

/** The box of a test id, in viewport pixels. */
async function box(page, testId) {
  const b = await page.getByTestId(testId).boundingBox();
  if (b === null) throw new Error(`${testId} has no box`);
  return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
}

/**
 * A wide sans-serif in place of the UI font. Windows renders the stack in
 * Corbel, a narrow face; a Linux runner falls back to a much wider one, and
 * the chip row that fit locally overflowed the 360 px screen there (left
 * edge at -3.86 px). Every layout check below runs in the wide face, so a
 * local run sees what a phone with wide fonts sees.
 */
const WIDE_UI_FONT =
  ':root { --font-ui: "DejaVu Sans", Verdana, sans-serif !important; }';

/**
 * A creator's AR session on `viewport`, in the wide face, with the hosted
 * tour open, its code measured and GPS aligned: the H1 strip as it stands
 * when placing is possible.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ width: number, height: number }} viewport
 * @param {string} [archive]
 */
async function enterTheStrip(page, viewport, archive) {
  await enterBeforeTheCode(page, viewport, archive);
  await measureWithGpsFirst(page);
}

/**
 * A creator's AR session on `viewport`, in the wide face, with the hosted
 * tour open (its code measured in an earlier visit) and nothing seen yet
 * in this one: the visit as it starts, with the scan card up.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ width: number, height: number }} viewport
 * @param {string} [archive]
 */
async function enterBeforeTheCode(page, viewport, archive = RANGES_ARCHIVE) {
  await page.setViewportSize(viewport);
  await installTourViewerArFakes(page);
  await page.goto("/");
  await page.addStyleTag({ content: WIDE_UI_FONT });
  await page.getByTestId("link-input").fill(archive);
  await page.getByTestId("open-button").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-tour-open",
    "settled",
    {
      timeout: 15000,
    },
  );
  if (
    !(await page
      .getByTestId("step-measure")
      .evaluate((el) => /** @type {any} */ (el).open))
  ) {
    await page.getByTestId("station-measure").click();
  }
  await expect(page.getByTestId("enter-ar")).toBeEnabled({ timeout: 10000 });
  await page.getByTestId("enter-ar").click();
}

for (const viewport of [
  { width: 412, height: 915 },
  { width: 360, height: 640 },
  { width: 320, height: 640 },
  { width: 915, height: 412 },
]) {
  test(`the creator's HUD in AR is H1 on ${viewport.width}x${viewport.height}: the card top left, Done top right, the chips at the bottom (polish round M3, D-P4)`, async ({
    page,
  }) => {
    // Why: the owner chose H1 - the camera view kept clear, the readout a
    // card at the top, the way out a chip beside it, the place actions a
    // row of chips at the bottom with "Place a pin" first. A test that only
    // asked whether each control is visible passed the old stacked panel;
    // this pins where each one sits (root CLAUDE.md: a chosen prototype is
    // pinned by positions, not presence).
    await enterTheStrip(page, viewport);

    const done = await box(page, "enter-ar");
    const card = await box(page, "setup-status");
    const pin = await box(page, "setup-pin");
    const photo = await box(page, "setup-photo");
    const newStation = await box(page, "setup-new-station");
    const undo = await box(page, "setup-undo");
    // Done: a chip at the top right.
    await expect(page.getByTestId("enter-ar")).toHaveText("Done");
    expect(done.top).toBeLessThan(40);
    expect(viewport.width - done.right).toBeLessThan(40);
    // The card: top left, beside Done, never under it.
    expect(card.top).toBeLessThan(40);
    expect(card.left).toBeLessThan(40);
    expect(card.right).toBeLessThanOrEqual(done.left);
    // The chips: at the bottom, one row, "Place a pin" first, centred.
    // "New station here" (D8) sits centred just above that row on every
    // screen, never off screen.
    expect(viewport.height - pin.bottom).toBeLessThan(80);
    expect(Math.abs(pin.top - photo.top)).toBeLessThan(6);
    expect(pin.right).toBeLessThanOrEqual(photo.left);
    const middle = (pin.left + photo.right) / 2;
    expect(Math.abs(middle - viewport.width / 2)).toBeLessThan(2);
    expect(newStation.bottom).toBeLessThanOrEqual(pin.top);
    expect(pin.top - newStation.bottom).toBeLessThan(16);
    expect(
      Math.abs((newStation.left + newStation.right) / 2 - viewport.width / 2),
    ).toBeLessThan(2);
    // The whole row on screen, at every width down to 320 px in the wide
    // face: a centred row wider than the screen spills off both edges.
    expect(pin.left).toBeGreaterThanOrEqual(0);
    expect(photo.right).toBeLessThanOrEqual(viewport.width);
    expect(newStation.left).toBeGreaterThanOrEqual(0);
    expect(newStation.right).toBeLessThanOrEqual(viewport.width);
    // The persistent Undo: its own line, centred just above "New
    // station here", there and dimmed while nothing can be taken back.
    await expect(page.getByTestId("setup-undo")).toBeDisabled();
    await expect(page.getByTestId("setup-undo")).toHaveText("Undo");
    expect(undo.bottom).toBeLessThanOrEqual(newStation.top);
    expect(newStation.top - undo.bottom).toBeLessThan(16);
    expect(
      Math.abs((undo.left + undo.right) / 2 - viewport.width / 2),
    ).toBeLessThan(2);
    // The focus and reading order is the order on screen (WCAG 2.4.3):
    // top to bottom, then left to right - never CSS `order` or a reversed
    // wrap, which move the boxes but not the tab stops.
    expect(
      await page
        .getByTestId("setup-controls")
        .evaluate((el) =>
          [...el.querySelectorAll("button")]
            .filter((b) => b.getClientRects().length > 0)
            .map((b) => b.dataset.testid),
        ),
    ).toEqual(["setup-undo", "setup-new-station", "setup-pin", "setup-photo"]);
    // The camera view between them is clear: nothing of the panel there,
    // measured from the topmost chip (the Undo, on its own line).
    expect(undo.top - card.bottom).toBeGreaterThan(viewport.height * 0.3);
    // The technical line is ?debug=1's only.
    await expect(page.getByTestId("ar-status")).toBeHidden();
  });
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 320, height: 640 },
  { width: 412, height: 915 },
  { width: 915, height: 412 },
]) {
  test(`the creator's scan card sits under the readout on ${viewport.width}x${viewport.height}, clear of the strip and the screen centre`, async ({
    page,
  }) => {
    // Why: the visitor's card sits in the middle of the camera view, where
    // a creator aims the placing ring; the creator's variant must leave the
    // middle and the action strip free, or the hint would cover what it
    // asks the creator to do. Pinned by positions, in the wide face.
    await enterBeforeTheCode(page, viewport);
    await expect(page.getByTestId("setup-controls")).toBeVisible();
    await expect(page.getByTestId("scan-card")).toBeVisible();
    const card = await box(page, "scan-card-panel");
    const readout = await box(page, "setup-status");
    const done = await box(page, "enter-ar");
    const close = await box(page, "scan-card-close");
    const undo = await box(page, "setup-undo");
    const newStation = await box(page, "setup-new-station");
    const pin = await box(page, "setup-pin");
    // Under the readout and Done, never over them: under the readout's
    // two clamped lines too, the tallest it gets while the card shows,
    // whatever it says now (its fixed offset is sized for them).
    expect(card.top).toBeGreaterThanOrEqual(readout.bottom);
    expect(card.top).toBeGreaterThanOrEqual(done.bottom);
    const twoLinesBottom = await page
      .getByTestId("setup-status")
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return (
          el.getBoundingClientRect().top +
          parseFloat(s.borderTopWidth) +
          2 * parseFloat(s.lineHeight) +
          parseFloat(s.borderBottomWidth)
        );
      });
    expect(card.top).toBeGreaterThanOrEqual(twoLinesBottom);
    // Above the strip: its topmost chip, the Undo, and the rest below it.
    expect(card.bottom).toBeLessThanOrEqual(undo.top);
    expect(card.bottom).toBeLessThanOrEqual(newStation.top);
    expect(card.bottom).toBeLessThanOrEqual(pin.top);
    // The screen centre, where the ring aims, stays clear.
    expect(card.bottom).toBeLessThan(viewport.height / 2 - 16);
    // On screen, centred, and its close a 44 px target inside it.
    expect(card.left).toBeGreaterThanOrEqual(0);
    expect(card.right).toBeLessThanOrEqual(viewport.width);
    expect(
      Math.abs((card.left + card.right) / 2 - viewport.width / 2),
    ).toBeLessThan(2);
    expect(close.right - close.left).toBeGreaterThanOrEqual(44);
    expect(close.bottom - close.top).toBeGreaterThanOrEqual(44);
    expect(close.right).toBeLessThanOrEqual(card.right);
    expect(close.top).toBeGreaterThanOrEqual(card.top);
    // The size offer shows above the readout and pushes it below the
    // card's offset, so the card steps aside while it shows. Read in one
    // synchronous step: the next render may hide the offer again. The
    // card is read shown first, so a card hidden for another reason
    // cannot pass for one the offer hid.
    const [before, after] = await page.evaluate(() => {
      const offer = document.querySelector('[data-testid="size-offer"]');
      const card = document.querySelector('[data-testid="scan-card"]');
      if (!(offer instanceof HTMLElement) || card === null) {
        return ["missing", "missing"];
      }
      const was = offer.hidden;
      const shown = getComputedStyle(card).display;
      offer.hidden = false;
      const offered = getComputedStyle(card).display;
      offer.hidden = was;
      return [shown, offered];
    });
    expect(before, "the card shows before the offer").not.toBe("none");
    expect(before).not.toBe("missing");
    expect(after, "the card steps aside while the offer shows").toBe("none");
  });
}

/** A pin text as long as a creator is likely to type. */
const LONG_PIN_TEXT = "The old fountain behind the market hall";

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`the strip's Undo names a deleted pin's long text without overflowing a ${viewport.width}x${viewport.height} screen`, async ({
    page,
  }, testInfo) => {
    // Why: the persistent Undo says what it takes back, so its label is as
    // long as the pin's text. The chip row once spilled off a 320 px screen
    // in a wide face (see WIDE_UI_FONT); a long label must end in an
    // ellipsis on its own line, never widen the strip past the screen or
    // push a control off it.
    const capture = process.env.PLAYWRIGHT_CAPTURE === "1";
    const shot = (name) =>
      capture
        ? page.screenshot({ path: testInfo.outputPath(name) })
        : Promise.resolve();
    await enterTheStrip(page, viewport);
    await shot("undo-disabled.png");
    await page.evaluate(() => {
      const t = /** @type {any} */ (window).__tourViewerTest;
      t.pickId = "fixturepin01";
      t.tapXr();
    });
    const selected = page.locator(
      '[data-testid="object-row"][data-selected="true"]',
    );
    await selected.getByTestId("object-edit").click();
    const sheet = page.getByTestId("ar-sheet");
    await sheet.locator('[data-field="title"]').fill(LONG_PIN_TEXT);
    await sheet.locator('[data-act="close"]').click();
    await expect(page.getByTestId("object-list-note")).toHaveText(/^Saved/);
    await selected.getByTestId("object-more").click();
    await selected.getByTestId("object-delete").click();
    const chip = page.getByTestId("setup-undo");
    await expect(chip).toBeEnabled();
    // The whole text is the chip's name; only the drawing is cut.
    await expect(chip).toHaveText(`Undo: delete "${LONG_PIN_TEXT}"`);
    await shot("undo-enabled.png");

    const undo = await box(page, "setup-undo");
    const label = await box(page, "setup-undo-label");
    const newStation = await box(page, "setup-new-station");
    const pin = await box(page, "setup-pin");
    expect(undo.left).toBeGreaterThanOrEqual(0);
    expect(undo.right).toBeLessThanOrEqual(viewport.width);
    expect(label.right).toBeLessThanOrEqual(undo.right);
    // One line: no taller than the chip's own minimum.
    expect(undo.bottom - undo.top).toBeLessThan(50);
    expect(undo.bottom).toBeLessThanOrEqual(newStation.top);
    expect(newStation.bottom).toBeLessThanOrEqual(pin.top);
    // Nothing the creator sees over the camera crosses a screen edge. (The
    // page under the overlay is not measured: on the device the camera
    // covers it, and the fake session leaves it showing.)
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("#setup-panel *")]
          .map((el) => /** @type {HTMLElement} */ (el))
          .filter((el) => el.getClientRects().length > 0)
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < -0.5 || r.right > window.innerWidth + 0.5;
          })
          .map((el) => el.id || el.dataset.testid || el.tagName),
      ),
    ).toEqual([]);
    expect(await controlsBelowTheFold(page)).toEqual([]);
  });
}

/**
 * What of `root` a finger cannot use: a control under 44 px, and whatever
 * crosses an edge of the screen. A row that scrolls sideways is one thing at
 * the sides; what the sheet's body scrolls may lie above or below it. All of
 * it is fixed to the screen, so the page's own scroll does not count.
 * @param {import("@playwright/test").Page} page
 * @param {string} root
 * @returns {Promise<string[]>}
 */
function unfitFor(page, root) {
  return page.evaluate((selector) => {
    const bad = [];
    const size = `${String(innerWidth)}x${String(innerHeight)}`;
    for (const el of document.querySelectorAll(`${selector} *`)) {
      if (!(el instanceof HTMLElement) || el.getClientRects().length === 0) {
        continue;
      }
      const { act, field, lw, testid } = el.dataset;
      const name = `${size} ${act ?? field ?? lw ?? testid ?? `${el.tagName}.${el.className}`}`;
      const edges = (el.closest(".lw-tools") ?? el).getBoundingClientRect();
      if (edges.left < -0.5 || edges.right > innerWidth + 0.5) {
        bad.push(
          `${name} from ${String(Math.round(edges.left))} to ${String(Math.round(edges.right))}`,
        );
      }
      if (
        el.closest(".dbody") === null &&
        (edges.top < -0.5 || edges.bottom > innerHeight + 0.5)
      ) {
        bad.push(
          `${name} down from ${String(Math.round(edges.top))} to ${String(Math.round(edges.bottom))}`,
        );
      }
      if (!el.matches("button, input, textarea, select")) continue;
      // A number's box and a tick's label are what the finger takes.
      const touched = el.closest(".num, label") ?? el;
      const { width, height } = touched.getBoundingClientRect();
      const across = el.matches("button") ? Math.min(width, height) : height;
      if (across < 43.5) {
        bad.push(
          `${name} is ${String(Math.round(width))} by ${String(Math.round(height))}`,
        );
      }
    }
    return bad;
  }, root);
}

/** What a keyboard leaves at the least: about 30 % of a phone held
 *  sideways. */
const LEAST_OVER_KEYBOARD_PX = 116;

for (const { item, archive, id, change } of [
  {
    item: "a pin",
    archive: BLOCKS_ARCHIVE,
    id: "gate-pin",
    change: "short-view:sign",
  },
  {
    item: "a picture",
    archive: BLOCKS_ARCHIVE,
    id: "gate-photo",
    change: "picture-view:framed",
  },
  {
    item: "a model",
    archive: BLOCKS_ARCHIVE,
    id: "gate-arch",
    change: "view:toy",
  },
  {
    item: "a long text",
    archive: LONG_TEXT_ARCHIVE,
    id: "gate-essay",
    change: null,
  },
  // It has no card: the line that names it opens the sheet.
  { item: "a station", archive: BLOCKS_ARCHIVE, id: null, change: null },
]) {
  test(`the sheet about ${item} in AR leaves the scene its part and fits every screen, over a keyboard too`, async ({
    page,
  }) => {
    // Why: the sheet lies over the camera and holds more than its height,
    // so a control off the edge, one too small for a finger or a field
    // under the keyboard cannot be used at all, and one that covers the
    // scene hides what is being edited. Every screen is measured in the
    // same visit, in the wide face, with an outcome and its Undo at the
    // sheet's foot, where they take the most room.
    test.setTimeout(120_000);
    await enterTheStrip(page, { width: 360, height: 640 }, archive);
    await page.addStyleTag({
      content:
        '.ar-sheet { --s-sans: "DejaVu Sans", Verdana, sans-serif !important; --s-mono: "DejaVu Sans Mono", monospace !important; }',
    });
    if (id === null) {
      // At the gate, the ring in its circle.
      await standAt(page, 2, 1, 1);
    } else {
      await page.evaluate((picked) => {
        const t = /** @type {any} */ (window).__tourViewerTest;
        t.pickId = picked;
        t.tapXr();
      }, id);
    }
    const card = page.locator(
      '[data-testid="object-row"][data-selected="true"]',
    );
    const line = page.getByTestId("creator-station-edit");
    /** A camera frame, which writes the station's line. */
    const frame = () =>
      page.evaluate(() => {
        const t = /** @type {any} */ (window).__tourViewerTest;
        t.reticlePosition = [2, 400.5, 1];
        t.emitFrames(1);
      });
    const sheet = page.getByTestId("ar-sheet");
    const grip = sheet.locator(".ar-sheet-grip");
    /** The sheet's edge and what of the screen is above it. */
    const top = async () => (await sheet.boundingBox())?.y ?? 0;
    /** Lets the grip go at `y`. */
    const dragTo = async (/** @type {number} */ y) => {
      const at = await grip.boundingBox();
      if (at === null) throw new Error("the grip has no box");
      const x = at.x + at.width / 2;
      const from = at.y + at.height / 2;
      const hold = from - (await top());
      await page.mouse.move(x, from);
      await page.mouse.down();
      await page.mouse.move(x, (from + y + hold) / 2);
      await page.mouse.move(x, y + hold);
      await page.mouse.up();
    };

    for (const viewport of [
      { width: 360, height: 640 },
      { width: 412, height: 915 },
      { width: 320, height: 640 },
      { width: 915, height: 412 },
    ]) {
      const { width, height } = viewport;
      await page.setViewportSize(viewport);
      if (id === null) {
        await frame();
        await expect(line).toBeVisible();
        expect(await unfitFor(page, "#creator-station")).toEqual([]);
        expect(await unfitFor(page, "#setup-controls")).toEqual([]);
        await line.click();
      } else {
        // The card, with what is behind "More".
        await card.getByTestId("object-more").click();
        await expect(card.getByTestId("object-delete")).toBeVisible();
        expect(await unfitFor(page, "#object-list")).toEqual([]);
        expect(await unfitFor(page, "#setup-controls")).toEqual([]);
        await card.getByTestId("object-edit").click();
      }
      await expect(sheet).toBeVisible({ timeout: 20_000 });
      // One change of the item, so its outcome and Undo stand at the foot.
      const undo = page.getByTestId("setup-undo");
      if (change !== null && (await undo.isHidden())) {
        await sheet.locator(`[data-act="${change}"]`).click();
      } else if (change === null) {
        await sheet.locator('[data-field="title"]').fill(`On ${String(width)}`);
        await sheet.locator('[data-field="title"]').blur();
      }
      await expect(undo).toBeEnabled();
      expect(await top()).toBeCloseTo(height * 0.34, -1);
      expect(
        await sheet.evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toMatch(/^rgb\(/);

      // As high as it goes: 30 % of the screen stays the scene's.
      await dragTo(0);
      expect(await top()).toBeGreaterThanOrEqual(height * 0.3 - 1);
      expect(await top()).toBeLessThan(height * 0.3 + 2);
      expect(await unfitFor(page, '[data-testid="ar-sheet"]')).toEqual([]);
      // The outcome is read beside its Undo, however long that one's name.
      expect(
        (await page.getByTestId("object-list-note").boundingBox())?.width ?? 0,
      ).toBeGreaterThan(((await sheet.boundingBox())?.width ?? 0) * 0.44);

      // Low, as somebody leaves it who looks at the scene; typing in it
      // over a keyboard shows the whole field all the same.
      await dragTo(height * 0.75);
      expect(await top()).toBeCloseTo(height * 0.7, -1);
      const fields = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '[data-testid="ar-sheet"] :is(textarea, input[type="text"])',
          ),
        ]
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => {
            const { field } = /** @type {HTMLElement} */ (el).dataset;
            return field === undefined
              ? ".ar-sheet .lw-writer textarea"
              : `.ar-sheet [data-field="${field}"]`;
          }),
      );
      expect(fields.length).toBeGreaterThan(1);
      const most = height - LEAST_OVER_KEYBOARD_PX;
      expect(
        await fieldsOutOfSight(page, {
          fields,
          keyboards: [...[100, 200, 260, 330].filter((px) => px < most), most],
          topPx: 0,
          at: [0.1, 0.5, 0.9],
        }),
      ).toEqual([]);

      // Let go under the lowest it stays at, it is closed; the card is back,
      // or the station's line.
      await dragTo(height * 0.95);
      await expect(sheet).toBeHidden();
      if (id === null) {
        await frame();
        await expect(line).toBeEnabled();
        await expect(page.getByTestId("setup-pin")).toBeVisible();
      } else {
        await expect(card.getByTestId("object-edit")).toBeVisible();
      }
    }
  });
}
