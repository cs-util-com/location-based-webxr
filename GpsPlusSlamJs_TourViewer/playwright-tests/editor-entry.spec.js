// @ts-check
import { expect, test } from "@playwright/test";

import { openAnother, save } from "./editor-menus.js";
import { setNoGps, tourShown } from "./editor-session.js";

/**
 * The desktop editor's small fixes and its way in.
 */

// Without WebGL: nothing here is about the view, and the 3D view would
// ask the relief and map hosts for tiles. The file pickers stay: the new
// tour's save question needs them.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    /** @type {any} */ (HTMLCanvasElement.prototype).getContext = function (
      /** @type {string} */ kind,
      /** @type {unknown[]} */ ...rest
    ) {
      return kind.startsWith("webgl") ? null : real.call(this, kind, ...rest);
    };
  });
});

test("Save with nothing changed says so in a toast, and saves nothing", async ({
  page,
}) => {
  // Why: pressing Save on the sample and "nothing happened" - the status
  // line already read "No changes", and Save only swapped it for "Nothing
  // to save" in the same spot. A click needs an answer the creator sees
  // (root CLAUDE.md, async feedback).
  await page.goto("/edit.html");
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await page.locator(".start-choice:has(#start-example)").click();
  await page.locator("#start-open").click();
  await expect(page.locator("#topbar")).toBeVisible();
  let downloads = 0;
  page.on("download", () => {
    downloads += 1;
  });
  await save(page);
  await expect(
    page.locator(".toast", { hasText: "Nothing to save" }),
  ).toBeVisible();
  await expect(page.locator("#save-status")).toHaveText("Nothing to save");
  expect(downloads).toBe(0);
});

/**
 * Why these tests matter (W1 step 5): a creator whose tour is hosted had
 * to download the zip before the editor could open it. The link is
 * fetched through the viewer's own transport and opened as a chosen file
 * is; the dialog is busy while it runs and says why a link did not open.
 */
test.describe("open a tour from its link", () => {
  test("opens the tour behind the link, busy until it has @pr", async ({
    page,
  }) => {
    await page.goto("/edit.html");
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    /** @type {(() => void) | undefined} */
    let release;
    const held = new Promise((resolve) => {
      release = () => {
        resolve(undefined);
      };
    });
    await page.route("**/ranges-ok/sample-tour.zip", async (route) => {
      await held;
      await route.continue();
    });
    await page.locator(".start-choice:has(#start-tour)").click();
    await page
      .locator("#link-input")
      .fill("http://127.0.0.1:5197/ranges-ok/sample-tour.zip");
    const open = page.locator("#start-open");
    await open.click();
    // In progress: the controls are off and the dialog says what runs.
    await expect(open).toBeDisabled();
    await expect(page.locator("#open-status")).toHaveText(
      "Fetching the tour from its link…",
    );
    release?.();
    await expect(page.locator("#topbar")).toBeVisible({ timeout: 15000 });
    await expect(page.locator("#tour-file")).toHaveText("sample-tour.zip");
    await expect(page.locator("#open-modal")).toBeHidden();
    await expect(open).toBeEnabled();
  });

  test("says why a link did not open, and gives the controls back", async ({
    page,
  }) => {
    await page.goto("/edit.html");
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    await page.locator(".start-choice:has(#start-tour)").click();
    await page
      .locator("#link-input")
      .fill("http://127.0.0.1:5197/no-cors/tour.zip");
    await page.locator("#start-open").click();
    await expect(page.locator("#open-error")).toContainText(
      "Download the file to this computer, then choose it above.",
      { timeout: 15000 },
    );
    await expect(page.locator("#start-open")).toBeEnabled();
    await expect(page.locator("#open-status")).toHaveText("");
  });

  test("refuses text that is not a link, without a request", async ({
    page,
  }) => {
    await page.goto("/edit.html");
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    await page.locator(".start-choice:has(#start-tour)").click();
    await page.locator("#link-input").fill("castle.zip");
    await page.locator("#start-open").click();
    await expect(page.locator("#open-error")).toContainText(
      "That is not a web link",
    );
  });
});

/**
 * A stand-in save dialog that waits: `window.__answerSave(name)` answers
 * it with a file of that name in the page's private file system, or
 * `null` dismisses it. `window.__saveAsks` counts the calls.
 * @param {import("@playwright/test").Page} page
 */
async function heldSaveDialog(page) {
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__saveAsks = 0;
    w.showSaveFilePicker = () => {
      w.__saveAsks += 1;
      return new Promise((resolve, reject) => {
        w.__answerSave = async (/** @type {string | null} */ name) => {
          if (name === null) {
            reject(
              new DOMException("The user aborted a request.", "AbortError"),
            );
            return;
          }
          const root = await navigator.storage.getDirectory();
          resolve(await root.getFileHandle(name, { create: true }));
        };
      });
    };
  });
}

/**
 * Why these tests matter: the start card asks where the creator starts
 * from, then opens the editor with one button. A new tour must ask where
 * it is saved while the question shows, and must never be offered an
 * earlier new tour's changes; the example is only looked at, so it never
 * asks where to save before anything is seen.
 */
test.describe("the start card", () => {
  test("a new tour asks where it is saved with the question shown, then opens with the first station's hint", async ({
    page,
  }) => {
    await heldSaveDialog(page);
    await page.goto("/edit.html");
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    const open = page.locator("#start-open");
    await expect(open).toBeDisabled();
    await expect(page.locator("#start-summary")).toHaveText(
      "Choose where you start from.",
    );
    await page.locator(".start-choice:has(#start-new)").click();
    await expect(open).toBeEnabled();
    // The card says it, above the toasts; once the tour is open behind the
    // dialog, the card is gone and a toast says it on.
    const hasText = "Where should your new tour be saved?";
    await page.evaluate((text) => {
      const w = /** @type {any} */ (window);
      const status = document.getElementById("open-status");
      new MutationObserver(() => {
        const card = document.getElementById("open-modal");
        const said = status?.textContent ?? "";
        if (card?.hidden === false && said.includes(text)) {
          (w.__saidInCard ??= []).push(said);
        }
      }).observe(/** @type {Node} */ (status), { childList: true });
    }, hasText);
    await open.click();
    const question = page.locator(".toast", { hasText });
    await expect(question).toBeVisible();
    await expect(page.locator("#open-modal")).toBeHidden();
    // Also beside the line about the open itself, which came after it.
    expect(
      await page.evaluate(() => /** @type {any} */ (window).__saidInCard),
    ).toEqual([hasText, `${hasText}\nOpening new-tour.zip…`]);
    await page.evaluate(() =>
      /** @type {any} */ (window).__answerSave("first.zip"),
    );
    await expect(question).toHaveCount(0);
    await expect(page.locator("#open-modal")).toBeHidden();
    await expect(page.locator("#tour-file")).toHaveText("first.zip");
    await expect(
      page.locator(".toast", {
        hasText: "Right-click the ground to place your first station.",
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => /** @type {any} */ (window).__saveAsks),
    ).toBe(1);
  });

  test("a scan that cannot be read is said in the card, not in a toast under it", async ({
    page,
  }) => {
    // Why: the card lies above the toasts, so a refusal there is unseen.
    await page.addInitScript(() => {
      /** @type {any} */ (window).showOpenFilePicker = () =>
        Promise.resolve([
          {
            kind: "file",
            name: "walk.zip",
            getFile: () => Promise.reject(new Error("it was moved")),
          },
        ]);
    });
    await page.goto("/edit.html");
    await page.locator(".start-choice:has(#start-new)").click();
    await page.locator("#start-scan-btn").click();
    await expect(page.locator("#open-error")).toHaveText(
      /^The chosen file could not be read: /,
    );
    await expect(page.locator("#open-error")).toBeVisible();
    await expect(page.locator(".toast")).toHaveCount(0);
  });

  test("a second new tour is never offered the first one's changes", async ({
    page,
  }) => {
    await heldSaveDialog(page);
    await page.goto("/edit.html");
    await page.locator(".start-choice:has(#start-new)").click();
    await page.locator("#start-open").click();
    await page.evaluate(() => /** @type {any} */ (window).__answerSave(null));
    await expect(page.locator("#topbar")).toBeVisible();
    await setNoGps(page, true);
    await expect(page.locator("body")).toHaveAttribute("data-draft", "saved");
    // The unsaved-work guard asks before the card shows again.
    let asked = 0;
    page.on("dialog", (dialog) => {
      asked += 1;
      void dialog.accept();
    });
    await openAnother(page);
    expect(asked).toBe(1);
    await page.locator(".start-choice:has(#start-new)").click();
    await page.locator("#start-open").click();
    await page.evaluate(() => /** @type {any} */ (window).__answerSave(null));
    await expect(page.locator("#open-modal")).toBeHidden();
    await expect(page.locator("#draft-modal")).toBeHidden();
    await page.locator("#tour-name").click();
    await expect(page.locator("#details-no-gps")).not.toBeChecked();
  });

  test("the example opens to look around and asks nowhere to save", async ({
    page,
  }) => {
    await heldSaveDialog(page);
    await page.goto("/edit.html");
    await page.locator(".start-choice:has(#start-example)").click();
    await expect(page.locator("#start-scan-step")).toBeHidden();
    await expect(page.locator("#start-summary")).toHaveText(
      "Opens the example tour to look around. Nothing is saved unless you choose Save.",
    );
    await page.locator("#start-open").click();
    await expect(page.locator("#topbar")).toBeVisible();
    await expect(page.locator("#tour-file")).toHaveText("marienplatz-tour.zip");
    expect(
      await page.evaluate(() => /** @type {any} */ (window).__saveAsks),
    ).toBe(0);
  });
});

/** The link that opens the example, with a knob of the globe beside it. */
const EXAMPLE_LINK = "/edit.html?dust=0&start=example";
const EXAMPLE_ZIP = "**/samples/marienplatz-tour.zip";

/**
 * Record, frame by frame from before the page's first paint, whether the
 * start card was ever visible, and count what could stand in a visitor's
 * way: the browser's own questions and its save dialog.
 * @param {import("@playwright/test").Page} page
 */
async function watchTheWay(page) {
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__way = { cardFrames: 0, frames: 0, asks: [] };
    const look = () => {
      const card = document.getElementById("open-modal");
      if (card !== null) {
        w.__way.frames += 1;
        if (card.getClientRects().length > 0) w.__way.cardFrames += 1;
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    const count = (/** @type {any} */ on, /** @type {string} */ name) => {
      if (on === undefined) return;
      on[name] = () => {
        w.__way.asks.push(name);
        return Promise.resolve(false);
      };
    };
    count(StorageManager.prototype, "persist");
    count(Notification, "requestPermission");
    count(w, "showSaveFilePicker");
    count(w, "showOpenFilePicker");
    for (const name of ["alert", "confirm", "prompt"]) count(w, name);
  });
}

/** @param {import("@playwright/test").Page} page @returns {Promise<{ cardFrames: number, frames: number, asks: string[] }>} */
const theWay = (page) => page.evaluate(() => /** @type {any} */ (window).__way);

/**
 * Why these tests matter: a public post links the editor at work, so the
 * link must open the example with no click, say what it does from the first
 * paint, never flash the start card, and ask nothing. Where the example
 * does not arrive, the visitor gets the card, one press from trying again.
 * The landing on the globe is `editor3d-globe-start.spec.js`'s.
 */
test.describe("the link that opens the example", () => {
  test("says it loads from the first paint and opens the example, the start card never seen and nothing asked", async ({
    page,
  }) => {
    await watchTheWay(page);
    /** @type {() => void} */
    let letCode = () => undefined;
    const codeHeld = new Promise((resolve) => {
      letCode = () => {
        resolve(undefined);
      };
    });
    await page.route("**/src/editor/edit-main.ts*", async (route) => {
      await codeHeld;
      await route.continue();
    });
    /** @type {() => void} */
    let letTour = () => undefined;
    const tourHeld = new Promise((resolve) => {
      letTour = () => {
        resolve(undefined);
      };
    });
    await page.route(EXAMPLE_ZIP, async (route) => {
      await tourHeld;
      await route.continue();
    });
    await page.goto(EXAMPLE_LINK, { waitUntil: "commit" });
    const loading = page.locator("#start-loading");
    const card = page.locator("#open-modal");
    // The page alone, none of the editor's code there yet.
    await expect(loading).toBeVisible();
    await expect(loading).toHaveText("Fetching the example tour…");
    await expect(card).toBeHidden();
    letCode();
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    await expect(loading).toBeVisible();
    await expect(loading).toHaveText("Fetching the example tour…");
    const entries = await page.evaluate(() => history.length);
    letTour();
    await tourShown(page);
    await expect(loading).toBeHidden();
    await expect(page.locator("#tour-file")).toHaveText("marienplatz-tour.zip");
    const way = await theWay(page);
    expect(way.frames).toBeGreaterThan(0);
    expect(way).toMatchObject({ cardFrames: 0, asks: [] });
    // Neither the address nor the history was touched.
    expect(new URL(page.url()).search).toBe("?dust=0&start=example");
    expect(await page.evaluate(() => history.length)).toBe(entries);

    // Open... shows the card as ever, and a reload opens the example again.
    await openAnother(page);
    await expect(card).toBeVisible();
    await expect(page.locator("#start-example")).not.toBeChecked();
    await page.locator("#open-cancel").click();
    await tourShown(page);
    await expect(loading).toBeHidden();
    await page.reload();
    await tourShown(page);
    await expect(page.locator("#tour-file")).toHaveText("marienplatz-tour.zip");
    expect((await theWay(page)).cardFrames).toBe(0);
  });

  test("a failed fetch shows the start card with the reason and the example chosen, and one press tries again", async ({
    page,
  }) => {
    await page.route(EXAMPLE_ZIP, (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.goto(EXAMPLE_LINK);
    await expect(page.locator("#open-error")).toBeVisible();
    await expect(page.locator("#open-error")).toHaveText(
      "The example tour could not be fetched: the example answered 404",
    );
    await expect(page.locator("#start-loading")).toBeHidden();
    await expect(page.locator("#start-example")).toBeChecked();
    await page.unroute(EXAMPLE_ZIP);
    await page.locator("#start-open").click();
    await tourShown(page);
    await expect(page.locator("#tour-file")).toHaveText("marienplatz-tour.zip");
  });

  test("a file that is no tour shows the start card with the reason too", async ({
    page,
  }) => {
    // Why: a host that answers a missing file with a page (200, HTML) must
    // not leave the visitor before a loading line that never ends.
    await page.route(EXAMPLE_ZIP, (route) =>
      route.fulfill({ status: 200, body: "<!doctype html>" }),
    );
    await page.goto(EXAMPLE_LINK);
    await expect(page.locator("#open-error")).toBeVisible();
    await expect(page.locator("#open-error")).not.toBeEmpty();
    await expect(page.locator("#start-loading")).toBeHidden();
    await expect(page.locator("#start-example")).toBeChecked();
    await expect(page.locator("#start-open")).toBeEnabled();
  });

  test("an editor that cannot load says so in place of the loading line", async ({
    page,
  }) => {
    // Why: only the editor's code ends the loading line. Where that code
    // does not arrive, the line would promise a tour that never comes.
    await page.route("**/src/editor/edit-main.ts*", (route) => route.abort());
    await page.goto(EXAMPLE_LINK);
    await expect(page.locator("#start-loading")).toHaveText(
      "The editor could not be loaded. Reload the page to try again.",
    );
    await expect(page.locator("#start-loading")).toBeVisible();
  });

  test("an example that never arrives ends in the start card, not in an endless loading line", async ({
    page,
  }) => {
    // Why: a stalled connection (a phone changing networks) answers
    // nothing at all, so no error ever comes by itself.
    await page.clock.install();
    await page.route(EXAMPLE_ZIP, () => undefined);
    await page.goto(EXAMPLE_LINK);
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    // A slow line is still loading: it keeps its time.
    await page.clock.runFor(50_000);
    await expect(page.locator("#start-loading")).toBeVisible();
    await expect(page.locator("#open-error")).toBeHidden();
    await page.clock.runFor(15_000);
    await expect(page.locator("#open-error")).toHaveText(
      "The example tour could not be fetched: no answer within a minute",
    );
    await expect(page.locator("#open-error")).toBeVisible();
    await expect(page.locator("#start-loading")).toBeHidden();
    await expect(page.locator("#start-example")).toBeChecked();
    await expect(page.locator("#start-open")).toBeEnabled();
  });

  test("a returning visitor's unsaved changes are offered back, never dropped", async ({
    page,
    context,
  }) => {
    await watchTheWay(page);
    await page.goto(EXAMPLE_LINK);
    await tourShown(page);
    await setNoGps(page, true);
    // Now there is work worth keeping: the browser is asked once to keep it.
    expect((await theWay(page)).asks).toEqual(["persist"]);
    await expect(page.locator("body")).toHaveAttribute("data-draft", "saved");
    await page.close();
    const next = await context.newPage();
    await next.goto(EXAMPLE_LINK);
    const offer = next.locator("#draft-modal");
    await expect(offer).toBeVisible();
    await expect(next.locator("#open-modal")).toBeHidden();
    await next.locator("#draft-restore").click();
    await expect(offer).toBeHidden();
    await next.locator("#tour-name").click();
    await expect(next.locator("#details-no-gps")).toBeChecked();
  });

  test("an unknown value changes nothing: the start card, nothing chosen", async ({
    page,
  }) => {
    await page.goto("/edit.html?start=other");
    await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
    await expect(page.locator("#open-modal")).toBeVisible();
    await expect(page.locator("#start-loading")).toBeHidden();
    await expect(page.locator("#start-open")).toBeDisabled();
  });
});
