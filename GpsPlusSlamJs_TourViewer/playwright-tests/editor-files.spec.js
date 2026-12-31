// @ts-check
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
} from "@zip.js/zip.js";

import { fileCommand, fileItem, openAnother, save } from "./editor-menus.js";
import {
  answerTiles,
  autosaveOutOfTheWay,
  backedUp,
  downloadedNames,
  editorTour,
  geo,
  newEditorPage,
  noSavePicker,
  offerExistingOpfsFile,
  offerOpfsFile,
  openThroughChooser,
  saveAndRead,
  wrappedTour,
} from "./editor-tours.js";
import {
  ADDED_ELSEWHERE,
  FOUNTAIN,
  TOWN_HALL,
  WRAPPED_PIN,
  captionOf,
  deleteOfferedDraft,
  editText,
  expectCaption,
  GONE,
  placeOf,
  remove,
  sessionEdit,
  tourShown,
  withoutWebgl,
} from "./editor-session.js";

/**
 * Why these tests matter: what the editor keeps of a creator's work - the
 * file it writes, the copy it downloads, the draft this browser keeps until
 * a save - does not depend on the view the tour is drawn in. These walks
 * check exactly that, so they run with no 3D view at all: WebGL is refused
 * before the page loads, the opened tour shows the page that says the 3D
 * view cannot open, and the File menu, the status line, the toasts and the
 * draft stay in use. An edit goes through the editor session the way a
 * control of the page would (the dev server's `window.__tourEditor` hook,
 * then its `edited()`, which follows it as an edit made here: the status,
 * the draft and the autosave told), and what the tour holds is read from
 * the manifest the page would write. They were the map editor's (rail and
 * card) and moved here when the map is to be removed: measured on six of
 * them, about 3 s a test this way against 1-3 min on the globe in the
 * software renderer. Where a walk is about the editor's own controls, it
 * stays with the view that has them.
 */

// The page prefers the browser's file picker; these open through the file
// input, so the picker is taken away (a walk that opens in place puts its
// own back after the page loads), and WebGL is refused for every page of
// the context, so a second tab opens without a 3D view too.
test.beforeEach(async ({ context }) => {
  await withoutWebgl(context);
});

/**
 * Open `buffer` through the real file chooser and wait for the tour: with
 * no WebGL, the page that says the 3D view cannot open.
 * @param {import("@playwright/test").Page} page
 * @param {Buffer} buffer
 * @param {string} name
 */
async function openFile(page, buffer, name) {
  await openThroughChooser(page, buffer, name);
  await tourShown(page);
}

/**
 * Open the origin-private file the page's picker offers (in place) and
 * wait for the tour.
 * @param {import("@playwright/test").Page} page
 */
async function openOffered(page) {
  await page.locator(".start-choice:has(#start-tour)").click();
  await page.locator("#choose-btn").click();
  await page.locator("#start-open").click();
  await tourShown(page);
}

// ---------------------------------------------------------------------------
// The editor's draft (M6 E2c): edits survive a closed tab.
//
// A page is reopened with `context.newPage()` in the SAME browser context
// (a new context has an empty origin-private file system), and every page
// is closed only after the draft says it is backed up (`data-draft` =
// `saved`): `page.close()` skips `beforeunload`, so nothing else waits for
// the draft's writes. The browser lets go of the closed page's draft lock a
// moment later; a tour opened before that keeps no backup and offers
// nothing, so the new page waits for it (`pageAfterClosed`).
// ---------------------------------------------------------------------------

/**
 * Wait until no page of this browser holds an editor draft's lock.
 * @param {import("@playwright/test").Page} page
 */
async function draftLetGo(page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () =>
          ((await navigator.locks.query()).held ?? [])
            .map((lock) => lock.name ?? "")
            .filter((name) =>
              name.startsWith("gps-plus-slam/tour-viewer-editor/draft/"),
            ),
        ),
      { message: "the closed page's draft lock is let go" },
    )
    .toEqual([]);
}

/**
 * A new editor page once every earlier one is closed and its draft can be
 * taken over.
 * @param {import("@playwright/test").BrowserContext} context
 */
async function pageAfterClosed(context) {
  const next = await newEditorPage(context);
  await draftLetGo(next);
  return next;
}

test("edits survive a closed tab: the same file reopened offers them, and Restore brings them back @pr", async ({
  page,
  context,
}) => {
  // Why (M6 E2c): a closed tab, a crash or a reload lost every edit not
  // yet saved; the draft keeps them in this browser and the next open of
  // the same file offers them - changes and deletions named apart.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Kept in the browser");
  await remove(page, FOUNTAIN);
  await expect(page.locator("#save-status")).toHaveText(
    "2 changes not saved - kept in this browser until you save",
  );
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change and 1 deletion");
  // Until it is answered the tour is the file's.
  expect(await captionOf(next, FOUNTAIN)).toBe("Fountain");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(offer).toBeHidden();
  await expectCaption(next, TOWN_HALL, "Kept in the browser");
  await expectCaption(next, FOUNTAIN, GONE);
  await expect(next.locator("#save-status")).toHaveText(
    "2 changes not saved - kept in this browser until you save",
  );
});

test("a copied photo survives a closed tab: Restore brings it back and the save after it writes its picture", async ({
  page,
  context,
}) => {
  // Why: the copy's picture lives only in the draft until a save writes
  // it, and the browser hands a stored file out as a snapshot of its
  // entry. The restore writes the copy into that same entry again; a
  // snapshot still held then stops reading, and every save after the
  // restore failed. Only a real origin-private file system shows this.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  const copyId = await page.evaluate(async (id) => {
    // @ts-expect-error - the editor's dev-only test hook.
    const hook = window.__tourEditor;
    const result = await hook.editor().duplicateObject(id);
    hook.edited();
    return result.kind === "duplicated" ? result.id : result.kind;
  }, FOUNTAIN);
  await expectCaption(page, copyId, "Fountain copy");
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(offer).toBeHidden();
  await expectCaption(next, copyId, "Fountain copy");
  const saved = await saveAndRead(next);
  const copy = saved.manifest.objects.find(
    (/** @type {{ id: string }} */ o) => o.id === copyId,
  );
  expect(copy?.kind).toBe("picture");
  expect(saved.names).toContain(copy.imageAsset.path);
});

test("a station renamed through the editor session survives a closed tab: the draft offers it, and Restore brings it back", async ({
  page,
  context,
}) => {
  // Why: a station's name is a tour-level edit no object's record names,
  // so only the draft's whole stations bring it back after a reload. No
  // control of this page renames a station yet; the dev server's hook
  // reaches the editor session the way a later view will.
  const buffer = await editorTour({ station: true });
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await expect(page.locator("#tour-name")).toHaveText("Editor fixture");
  const outcome = await page.evaluate(() => {
    // @ts-expect-error - the editor's dev-only test hook.
    const hook = window.__tourEditor;
    const result = hook.editor().editStation("gate", {
      title: "The east gate",
    });
    hook.edited();
    return result.kind;
  });
  expect(outcome).toBe("edited");
  await expect(page.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("a station");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(offer).toBeHidden();
  await expect(next.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );
  const title = await next.evaluate(
    () =>
      // @ts-expect-error - the editor's dev-only test hook.
      window.__tourEditor
        .editor()
        .model()
        .items.find((i) => i.id === "station:gate")?.title,
  );
  expect(title).toBe("The east gate");
});

test("Just look keeps the earlier edits for the next open, and Delete it throws them away", async ({
  page,
  context,
}) => {
  // Why: looking is not deleting - a mis-tap must not cost the work - and
  // "Delete it" is the one way to drop it.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Asked about twice");
  await backedUp(page);
  await page.close();
  const second = await pageAfterClosed(context);
  await openFile(second, buffer, "editor-fixture.zip");
  await second.locator("#draft-modal button", { hasText: "Just look" }).click();
  await backedUp(second);
  await second.close();
  const third = await pageAfterClosed(context);
  await openFile(third, buffer, "editor-fixture.zip");
  await third.locator("#draft-modal button", { hasText: "Delete it" }).click();
  await backedUp(third);
  await third.close();
  const fourth = await pageAfterClosed(context);
  await openFile(fourth, buffer, "editor-fixture.zip");
  await expect(fourth.locator("#tour-name")).toHaveText("Editor fixture");
  await backedUp(fourth);
  await expect(fourth.locator("#draft-modal")).toBeHidden();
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

test("no edit is taken before the earlier work is decided, and Delete it says it runs with every answer off", async ({
  page,
  context,
}) => {
  // Why: an edit made over an undecided draft is built on a tour that
  // Restore replaces, so the page has to ask before a character is typed.
  // "Just look" leaves the tour readable, and the first key asks again. And
  // while "Delete it" runs (async-ui-feedback) it says so, and no second
  // answer can start over it.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Kept in the browser");
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await expect(offer.locator("#draft-restore")).toBeFocused();
  const inFile = await captionOf(next, TOWN_HALL);
  const tryEdit = () =>
    next.evaluate(
      ({ id, text }) =>
        // @ts-expect-error - the editor's dev-only test hook.
        window.__tourEditor.edit((/** @type {any} */ session) =>
          session.editText(id, text),
        ),
      { id: TOWN_HALL, text: "Typed too early" },
    );
  await tryEdit();
  expect(await captionOf(next, TOWN_HALL)).toBe(inFile);
  await next.keyboard.press("Escape");
  await expect(offer).toBeHidden();
  expect(await asksBeforeLeaving(next), "nothing waits").toBe(false);
  await tryEdit();
  await expect(offer).toBeVisible();
  expect(await captionOf(next, TOWN_HALL)).toBe(inFile);
  expect(await asksBeforeLeaving(next), "nothing waits").toBe(false);
  // "Delete it" ends at its commit point, the draft's meta written to
  // reject the offered work (`editor-draft.ts` `discard`); the files go
  // after it, unawaited. So the meta write is what is held here, until the
  // test lets it go: holding only the removals held nothing, and the
  // offer could go before its progress was looked at. Only the meta file
  // (`meta.blob`, the store's name for its key) is held; every other
  // write goes through.
  await next.evaluate(() => {
    const proto = FileSystemFileHandle.prototype;
    const original = proto.createWritable;
    /** @type {(() => void)[]} */
    const queued = [];
    proto.createWritable = function (...args) {
      if (this.name !== "meta.blob") return original.apply(this, args);
      return new Promise((resolve, reject) => {
        queued.push(() => {
          original.apply(this, args).then(resolve, reject);
        });
      });
    };
    // @ts-expect-error - read by the test below.
    window.__letWritesGo = () => {
      proto.createWritable = original;
      for (const go of queued.splice(0)) go();
    };
  });
  await offer.locator("button", { hasText: "Delete it" }).click();
  await expect(
    offer.locator("button", { hasText: "Deleting..." }),
  ).toBeVisible();
  // The three answers; the reload is hidden until a Restore breaks off.
  const answers = offer.locator("button:visible");
  await expect(answers).toHaveCount(3);
  for (const button of await answers.all()) {
    await expect(button).toBeDisabled();
  }
  // @ts-expect-error - set above.
  await next.evaluate(() => window.__letWritesGo());
  await expect(offer).toBeHidden();
  expect(await captionOf(next, TOWN_HALL)).toBe(inFile);
  // Decided: the change made again is taken.
  await editText(next, TOWN_HALL, "Typed after the answer");
  await expectCaption(next, TOWN_HALL, "Typed after the answer");
});

test("a Restore that breaks off leaves only a reload, and the whole earlier work is offered again", async ({
  page,
  context,
}) => {
  // Why: such a Restore can leave a part of the earlier work in the open
  // tour. The page must then neither save that half tour nor ask about it
  // as unsaved work, and its reload must lead back to the whole choice. No
  // input is known that makes Restore throw, so the fault is put into the
  // session's module as the page loads it, right before the Restore ends.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Kept in the browser");
  await remove(page, FOUNTAIN);
  await backedUp(page);
  await page.close();
  let breaks = true;
  await context.route(/\/editor-session\.ts/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const end = body.lastIndexOf("restoringFrom = null;");
    expect(end, "the Restore's end is found").toBeGreaterThan(0);
    await route.fulfill({
      response,
      body: breaks
        ? `${body.slice(0, end)}throw new Error("no room");${body.slice(end)}`
        : body,
    });
  });
  const next = await pageAfterClosed(context);
  /** @type {string[]} */
  const asked = [];
  next.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  /** @type {string[]} */
  const downloads = [];
  next.on("download", (d) => downloads.push(d.suggestedFilename()));
  await openThroughChooser(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await offer.locator("#draft-restore").click();
  await expect(offer.locator("#draft-error")).toContainText(
    "could not be restored",
  );
  await expect(offer.locator("button:visible")).toHaveText(["Reload the page"]);
  // The tour does hold the restored part, and the page claims none of it.
  expect(await captionOf(next, TOWN_HALL)).toBe("Kept in the browser");
  await expect(next.locator("#save-status")).toHaveText("No changes");
  await next.keyboard.press("Escape");
  await next.keyboard.press("Control+s");
  await expect(offer).toBeVisible();
  breaks = false;
  await Promise.all([
    next.waitForEvent("load"),
    offer.locator("#draft-reload").click(),
  ]);
  // The reload waits for a save that runs, so one begun by Ctrl+S would have
  // delivered its download by now.
  expect(downloads).toEqual([]);
  expect(asked).toEqual([]);
  await openThroughChooser(next, buffer, "editor-fixture.zip");
  // The question itself is waited for: it shows before the 3D view's code
  // has loaded.
  await expect(offer).toContainText("1 change and 1 deletion");
  await offer.locator("#draft-restore").click();
  await expect(offer).toBeHidden();
  await expectCaption(next, TOWN_HALL, "Kept in the browser");
  await expectCaption(next, FOUNTAIN, GONE);
});

test("an edit after a download is offered by the downloaded file: the tour carries its own id from its first save", async ({
  page,
  context,
}) => {
  // Why: a tour of notes alone was keyed by its content, which every save
  // rewrites - so the file a download made opened under another key and an
  // edit made after the download was not offered by it. The first save
  // writes the tour's own id; the file is keyed by it and the draft follows
  // it there, while the original keeps what it offered: "the download arrived"
  // only means that the browser started it, never that the copy was put in
  // place.
  await noSavePicker(page);
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Downloaded once");
  const download = page.waitForEvent("download");
  await save(page);
  const saved = readFileSync(await (await download).path());
  await remove(page, FOUNTAIN);
  await backedUp(page);
  await page.close();
  const copy = await pageAfterClosed(context);
  await openFile(copy, saved, "editor-fixture.zip");
  await expectCaption(copy, TOWN_HALL, "Downloaded once");
  await expect(copy.locator("#draft-modal")).toContainText("1 deletion");
  await copy.close();
  const original = await pageAfterClosed(context);
  await openFile(original, buffer, "editor-fixture.zip");
  await expect(original.locator("#draft-modal")).toContainText("1 change");
});

test("a download of a tour that carries a walk leaves it out by default, and keeps it only when the switch is ticked", async ({
  page,
  context,
}) => {
  // Why: the tour file people open does not carry the debug data unless the
  // creator asks (a co-author's copy) - the walk is saved apart. The switch
  // hides after a save, so the tick is tried on a second open of the same
  // tour. Changed expectation: in M1 the switch started ticked whenever the
  // file carried a walk, and only an untick left it out.
  const tour = await wrappedTour({ pin: true });
  await noSavePicker(page);
  await page.goto("/edit.html");
  await openFile(page, tour, "wrapped.zip");
  await expect(fileItem(page, "keepWalk")).toHaveJSProperty("hidden", false);
  await expect(fileItem(page, "keepWalk")).toContainText(
    "Keep the debug data in the tour file",
  );
  await expect(fileItem(page, "keepWalk")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await editText(page, WRAPPED_PIN, "Lean by default");
  const lean = page.waitForEvent("download");
  await save(page);
  const leanNames = await downloadedNames(await lean);
  expect(leanNames).toContain("mytour/tour.json");
  expect(leanNames).not.toContain("mytour/actions/000001.json");
  expect(leanNames).not.toContain("mytour/session.json");
  expect(leanNames).not.toContain("mytour/images/frame-000002.png");
  await expect(
    page.locator(".toast", { hasText: "leaves out the debug data" }),
  ).toHaveCount(1);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, tour, "wrapped.zip");
  // The lean download left the edit unsaved, so the second open offers it
  // back, and an edit made before the answer waits for it: answered first.
  await deleteOfferedDraft(next);
  await expect(fileItem(next, "keepWalk")).toHaveJSProperty("hidden", false);
  await fileCommand(next, "keepWalk");
  await expect(fileItem(next, "keepWalk")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await editText(next, WRAPPED_PIN, "Kept on request");
  const kept = next.waitForEvent("download");
  await save(next);
  const keptNames = await downloadedNames(await kept);
  expect(keptNames).toContain("mytour/actions/000001.json");
  expect(keptNames).toContain("mytour/session.json");
  expect(keptNames).toContain("mytour/images/frame-000002.png");
  await expect(
    next.locator(".toast", { hasText: "leaves out the debug data" }),
  ).toHaveCount(0);
});

test("a lean download of a recording tour: the original still offers, the lean copy opens without an offer", async ({
  page,
  context,
}) => {
  // Why: the copy without the walk has another key than the tour it came
  // from. Since the tour carries its own id, the draft follows the download
  // to it and the copy, which holds the edit, offers nothing - while the
  // original keeps its draft, since a download clears nothing.
  await noSavePicker(page);
  const original = await wrappedTour({ pin: true });
  await page.goto("/edit.html");
  await openFile(page, original, "wrapped.zip");
  await editText(page, WRAPPED_PIN, "In the lean copy");
  // Lean by default: the switch starts unticked.
  await expect(fileItem(page, "keepWalk")).toHaveJSProperty("hidden", false);
  await expect(fileItem(page, "keepWalk")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  const download = page.waitForEvent("download");
  await save(page);
  const lean = readFileSync(await (await download).path());
  await backedUp(page);
  await page.close();
  const leanPage = await pageAfterClosed(context);
  await openFile(leanPage, lean, "wrapped.zip");
  await expectCaption(leanPage, WRAPPED_PIN, "In the lean copy");
  await backedUp(leanPage);
  await expect(leanPage.locator("#draft-modal")).toBeHidden();
  await leanPage.close();
  const originalPage = await pageAfterClosed(context);
  await openFile(originalPage, original, "wrapped.zip");
  await expect(originalPage.locator("#draft-modal")).toContainText("1 change");
});

test("a tour of notes alone saved in place and reopened keeps the edit made after the save", async ({
  page,
  context,
}) => {
  // Why: such a tour's key changes with every save; the draft follows the
  // key of the bytes written, so the later edit is found by the next open
  // of the saved file.
  await autosaveOutOfTheWay(page);
  await page.goto("/edit.html");
  await offerOpfsFile(page, await editorTour(), "editor-fixture.zip");
  await openOffered(page);
  await expect(page.locator("#tour-name")).toHaveText("Editor fixture");
  await editText(page, TOWN_HALL, "Saved in place");
  await save(page);
  await expect(page.locator("#save-status")).toHaveText(
    "Saved to editor-fixture.zip",
  );
  await remove(page, FOUNTAIN);
  await expect(page.locator("#save-status")).toHaveText("1 change not saved");
  await backedUp(page);
  await page.close();
  const next = await context.newPage();
  await answerTiles(next);
  await next.goto("/edit.html");
  await draftLetGo(next);
  await offerExistingOpfsFile(next, "editor-fixture.zip");
  await openOffered(next);
  await expectCaption(next, TOWN_HALL, "Saved in place");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 deletion");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expectCaption(next, FOUNTAIN, GONE);
});

/**
 * Another program writes the walk-built tour's file: one more note in it.
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 */
async function writeElsewhere(page, name) {
  const elsewhere = await wrappedTour({ pin: true, extra: true });
  await page.evaluate(
    async ([file, b64]) => {
      const root = await navigator.storage.getDirectory();
      const w = await (await root.getFileHandle(file)).createWritable();
      await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      await w.close();
    },
    [name, elsewhere.toString("base64")],
  );
}

test("the changed-on-disk refusal points to the browser's copy, and the file opened again offers the edits", async ({
  page,
}) => {
  // Why: another program wrote the file before the first save, so the page
  // cannot rebuild - the draft still holds the edits, and a tour built on a
  // walk recording keeps its key through that write, so opening it again
  // offers them.
  await autosaveOutOfTheWay(page);
  await page.goto("/edit.html");
  await offerOpfsFile(page, await wrappedTour({ pin: true }), "wrapped.zip");
  await openOffered(page);
  await expect(page.locator("#tour-name")).toHaveText("Wrapped fixture");
  await editText(page, WRAPPED_PIN, "Before the other program");
  await backedUp(page);
  await writeElsewhere(page, "wrapped.zip");
  await save(page);
  await expect(
    page.locator(".toast", { hasText: "this browser keeps a copy of them" }),
  ).toBeVisible();
  // Save cannot work here, so the status must not send the creator to it: it
  // says what the toast says.
  await expect(page.locator("#save-status")).toHaveText(
    "1 change not saved - it cannot be saved here: open the file again",
  );
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await openAnother(page);
  await page.locator(".start-choice:has(#start-tour)").click();
  await page.locator("#choose-btn").click();
  await page.locator("#start-open").click();
  // The file as the other program wrote it, then the draft offered on it.
  await expectCaption(page, ADDED_ELSEWHERE, "Added elsewhere");
  const offer = page.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expectCaption(page, WRAPPED_PIN, "Before the other program");
  await expectCaption(page, ADDED_ELSEWHERE, "Added elsewhere");
});

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [700, 900],
]) {
  test(`at ${width}x${height} the file is opened again with the refusal's toast still standing`, async ({
    page,
  }) => {
    // Why: that toast stays until it is closed and says to open the file
    // again. On a narrow page it took half the width, grew over the top bar
    // and covered the File menu, the only way to do so.
    await page.setViewportSize({ width, height });
    await autosaveOutOfTheWay(page);
    await page.goto("/edit.html");
    await offerOpfsFile(page, await wrappedTour({ pin: true }), "wrapped.zip");
    await openOffered(page);
    await expect(page.locator("#tour-name")).toHaveText("Wrapped fixture");
    await editText(page, WRAPPED_PIN, "Before the other program");
    await backedUp(page);
    await writeElsewhere(page, "wrapped.zip");
    await save(page);
    const toast = page.locator(".toast", { hasText: "Not saved to" });
    await expect(toast).toBeVisible();
    page.once("dialog", (dialog) => {
      void dialog.accept();
    });
    await openAnother(page);
    await page.locator(".start-choice:has(#start-tour)").click();
    await page.locator("#choose-btn").click();
    await expect(toast).toBeAttached();
    await page.locator("#start-open").click();
    await expectCaption(page, ADDED_ELSEWHERE, "Added elsewhere");
  });
}

test("a phone's draft and the editor's for one tour file stay apart", async ({
  page,
  context,
}) => {
  // Why: the phone keys a file-opened tour by the same file key; sharing
  // one namespace, each page's sweeps would take the other's records. The
  // editor's namespace is its own.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "The editor's text");
  await backedUp(page);
  // The phone's draft for the same file: its namespace is the editor's
  // without the "editor:" prefix.
  const phoneDir = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const drafts = await root.getDirectoryHandle("drafts");
    /** @type {string[]} */
    const names = [];
    // @ts-expect-error - the async iterator is not in every DOM typing.
    for await (const name of drafts.keys()) names.push(name);
    const mine = names.find((n) => decodeURIComponent(n).startsWith("editor:"));
    if (mine === undefined) throw new Error(`no editor draft in ${names}`);
    const phone = encodeURIComponent(
      decodeURIComponent(mine).slice("editor:".length),
    );
    const dir = await drafts.getDirectoryHandle(phone, { create: true });
    /** @param {string} key @param {string} text */
    const put = async (key, text) => {
      const h = await dir.getFileHandle(`${encodeURIComponent(key)}.blob`, {
        create: true,
      });
      const w = await h.createWritable();
      await w.write(text);
      await w.close();
    };
    await put(
      "meta",
      JSON.stringify({ tourUrl: "phone", sizeM: 0.16, level: null }),
    );
    await put(
      "object:pin-markup",
      JSON.stringify({
        format: 4,
        block: {
          id: "pin-markup",
          kind: "shortText",
          view: "pin",
          caption: "The phone's text",
          createdAtIso: "2026-10-13T00:00:00.000Z",
        },
        geo: { lat: 48.5204, lon: 9.0537, alt: 340, headingDeg: 0 },
      }),
    );
    return phone;
  });
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Delete it" }).click();
  await backedUp(next);
  // The phone's records are untouched by the editor's open and delete.
  const phoneKeys = await next.evaluate(async (dirName) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (
      await root.getDirectoryHandle("drafts")
    ).getDirectoryHandle(dirName);
    /** @type {string[]} */
    const names = [];
    // @ts-expect-error - the async iterator is not in every DOM typing.
    for await (const name of dir.keys()) names.push(decodeURIComponent(name));
    return names.sort();
  }, phoneDir);
  expect(phoneKeys).toEqual(["meta.blob", "object:pin-markup.blob"]);
});

test("a second tab on the same tour keeps no backup and says so", async ({
  page,
  context,
}) => {
  // Why: two tabs writing one draft would each sweep the other's records;
  // only the tab holding the draft writes it.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await backedUp(page);
  const second = await newEditorPage(context);
  await openFile(second, buffer, "editor-fixture.zip");
  await expect(
    second.locator(".toast", { hasText: "keeps no backup copy" }),
  ).toBeVisible();
  await expect(second.locator("body")).toHaveAttribute("data-draft", "off");
  // The first tab still backs up.
  await editText(page, TOWN_HALL, "The first tab's edit");
  await backedUp(page);
});

test("a refused in-place write keeps the edits in the browser for the next open", async ({
  page,
  context,
}) => {
  // Why (E2c): a write that fails leaves the edits only on this page;
  // closed now, they come back from the draft.
  const buffer = await wrappedTour({ pin: true });
  await noSavePicker(page);
  await page.goto("/edit.html");
  await offerOpfsFile(page, buffer, "wrapped.zip");
  await page.evaluate(() => {
    // @ts-expect-error - the e2e's own picker, around the real handle.
    const real = window.showOpenFilePicker;
    // @ts-expect-error - the e2e's own picker.
    window.showOpenFilePicker = async () => {
      const [handle] = await real();
      return [
        {
          kind: "file",
          name: handle.name,
          getFile: () => handle.getFile(),
          requestPermission: () => Promise.resolve("granted"),
          createWritable: () =>
            Promise.resolve({
              write: () => Promise.reject(new Error("the disk is full")),
              close: () => Promise.resolve(),
              abort: () => Promise.resolve(),
            }),
        },
      ];
    };
  });
  await openOffered(page);
  await expect(page.locator("#tour-name")).toHaveText("Wrapped fixture");
  await editText(page, WRAPPED_PIN, "Not written, still kept");
  await save(page);
  await expect(
    page.locator(".toast", { hasText: "the disk is full" }),
  ).toBeVisible();
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "wrapped.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expectCaption(next, WRAPPED_PIN, "Not written, still kept");
});

test("an undo of a delete of an edited note keeps the edit for the next open", async ({
  page,
  context,
}) => {
  // Why: the delete removed the edited record from the draft; its undo must
  // write it again, or the edit is on screen and gone from the browser's
  // copy. The undo is the page's own Ctrl+Z.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  await editText(page, TOWN_HALL, "Edited, deleted, undone");
  await remove(page, TOWN_HALL);
  await expectCaption(page, TOWN_HALL, GONE);
  await page.keyboard.press("Control+z");
  await expectCaption(page, TOWN_HALL, "Edited, deleted, undone");
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await expect(offer).not.toContainText("deletion");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expectCaption(next, TOWN_HALL, "Edited, deleted, undone");
});

test("a moved photo note survives a closed tab", async ({ page, context }) => {
  // Why: a photo note's edit carries no bytes - they are in the opened file
  // - and the read dropped a photo record without its bytes, so the move
  // was lost.
  const buffer = await editorTour();
  await page.goto("/edit.html");
  await openFile(page, buffer, "editor-fixture.zip");
  const before = await placeOf(page, FOUNTAIN);
  // About 35 m north-east of where it stands (`geo(-10, 20)` in
  // editor-tours.js), through the editor's one move: a whole pose, with
  // the note's height and turn as they were.
  await sessionEdit(
    page,
    {
      act: "pose",
      id: FOUNTAIN,
      args: [{ ...geo(20, 40), rotation: [0, 0, 0, 1] }],
    },
    "moved",
  );
  await expect(page.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );
  const moved = await placeOf(page, FOUNTAIN);
  expect(moved).toBeDefined();
  expect(moved).not.toEqual(before);
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, buffer, "editor-fixture.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(next.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );
  // The move itself came back, not only a count of changes.
  expect(await placeOf(next, FOUNTAIN)).toEqual(moved);
});

test("an edit after a download, with the downloaded copy put in place, is offered by that copy", async ({
  page,
  context,
}) => {
  // Why: the copy holds another version of the note than the draft, and only
  // the creator can say which one counts. The copy is known by the tour's own id, walk or not.
  await noSavePicker(page);
  await page.goto("/edit.html");
  await openFile(page, await wrappedTour({ pin: true }), "wrapped.zip");
  // The tour carries its own id, so the lean default copy (unticked) keeps
  // the draft all the same.
  await expect(fileItem(page, "keepWalk")).toHaveJSProperty("hidden", false);
  await expect(fileItem(page, "keepWalk")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await editText(page, WRAPPED_PIN, "In the download");
  const download = page.waitForEvent("download");
  await save(page);
  const copy = readFileSync(await (await download).path());
  await editText(page, WRAPPED_PIN, "After the download");
  await expect(page.locator("#save-status")).toHaveText(
    "1 change not saved - kept in this browser until you save",
  );
  await backedUp(page);
  await page.close();
  const next = await pageAfterClosed(context);
  await openFile(next, copy, "wrapped.zip");
  await expectCaption(next, WRAPPED_PIN, "In the download");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expectCaption(next, WRAPPED_PIN, "After the download");
});

// ---------------------------------------------------------------------------
// The files brought in: a voice's bytes are kept by the draft until a save.
// ---------------------------------------------------------------------------

const LONG_TEXT_TOUR = "http://127.0.0.1:5197/ranges-ok/long-text-tour.zip";

/** Bytes no two offsets of which repeat in a short run: a stand-in voice.
 * @param {number} size */
function voiceBytes(size) {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) b[i] = (i * 31 + (i >> 8)) & 0xff;
  return b;
}

/**
 * Bring `bytes` in as the essay's voice through the editor session, as the
 * Narration section does; the session's answer.
 * @param {import("@playwright/test").Page} page
 * @param {Buffer} bytes
 */
function importVoice(page, bytes) {
  return page.evaluate(
    async (data) => {
      // @ts-expect-error - the editor's dev-only test hook.
      const hook = window.__tourEditor;
      const file = new File([new Uint8Array(data)], "gate-voice.wav", {
        type: "audio/wav",
      });
      const outcome = await hook.editor().editNarration("gate-essay", {
        kind: "voice",
        file,
        fileName: file.name,
      });
      hook.edited();
      return outcome;
    },
    [...bytes],
  );
}

/**
 * The essay's voice entry in the zip a save downloads, as bytes.
 * @param {import("@playwright/test").Page} page
 */
async function savedVoice(page) {
  const download = page.waitForEvent("download");
  await save(page);
  const zip = readFileSync(await (await download).path());
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(zip)));
  const entries = await reader.getEntries();
  const named = (/** @type {string} */ n) =>
    entries.find((e) => e.filename === n);
  const tourEntry = named("tour.json");
  if (tourEntry?.getData === undefined) throw new Error("no tour.json");
  const tour = JSON.parse(await tourEntry.getData(new TextWriter()));
  // The essay's own voice: the tour carries other sounds too.
  /** @type {(v: any) => any} */
  const essayIn = (v) =>
    Array.isArray(v)
      ? v.map(essayIn).find((e) => e !== undefined)
      : v !== null && typeof v === "object"
        ? v.id === "gate-essay"
          ? v
          : essayIn(Object.values(v))
        : undefined;
  const audio = essayIn(tour)?.narration?.audio;
  const voice = tour.assets.find((/** @type {any} */ a) => a.id === audio);
  const entry = named(voice?.path ?? "");
  const bytes =
    entry?.getData === undefined
      ? undefined
      : Buffer.from(await entry.getData(new Uint8ArrayWriter()));
  await reader.close();
  return { zip, bytes, path: voice?.path };
}

test("a voice brought in survives a closed tab with its bytes, and the saved file reopens with the same bytes", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  // Why: a file brought in exists only in the page until a save writes
  // it. The draft keeps its bytes before the record naming it, so a
  // reload brings both back; the save after the reload must write the
  // very bytes brought in, and a reopen of that file must carry them on.
  const tour = Buffer.from(await (await fetch(LONG_TEXT_TOUR)).arrayBuffer());
  const voice = voiceBytes(300_000);
  await noSavePicker(page);
  await page.goto("/edit.html");
  await openFile(page, tour, "long-text-tour.zip");
  expect(await importVoice(page, voice)).toEqual({ kind: "edited" });
  await backedUp(page);
  await page.close();

  const next = await pageAfterClosed(context);
  await openFile(next, tour, "long-text-tour.zip");
  const offer = next.locator("#draft-modal");
  await expect(offer).toContainText("1 change");
  await offer.locator("button", { hasText: "Restore" }).click();
  await expect(offer).toBeHidden();
  const saved = await savedVoice(next);
  expect(saved.path).toMatch(/^content\/[0-9a-f]{64}\.wav$/);
  expect(saved.bytes?.equals(voice)).toBe(true);
  await backedUp(next);
  await next.close();

  const reopened = await pageAfterClosed(context);
  await openFile(reopened, saved.zip, "long-text-tour.zip");
  await expect
    .poll(() =>
      reopened.evaluate(
        async () =>
          // @ts-expect-error - the editor's dev-only test hook.
          (await window.__tourEditor.editor().narration("gate-essay")).hasVoice,
      ),
    )
    .toBe(true);
  // A save with nothing changed asks for no file: one change elsewhere,
  // so this save copies the voice from the reopened file.
  expect(
    await reopened.evaluate(() => {
      // @ts-expect-error - the editor's dev-only test hook.
      const hook = window.__tourEditor;
      const editor = hook.editor();
      const outcome = editor.setNeedsNoGps(!editor.needsNoGps());
      hook.edited();
      return outcome.kind;
    }),
  ).toBe("changed");
  const again = await savedVoice(reopened);
  expect(again.bytes?.equals(voice)).toBe(true);
});

test("a voice the browser cannot keep is still in the tour, and the page says the edits are not backed up", async ({
  page,
}) => {
  // Why: a full disk refuses the draft's write of the file; the voice is
  // in the tour all the same (a save writes it), and the page must not
  // claim a backup it does not have.
  const tour = Buffer.from(await (await fetch(LONG_TEXT_TOUR)).arrayBuffer());
  await page.goto("/edit.html");
  await openFile(page, tour, "long-text-tour.zip");
  await backedUp(page);
  await page.evaluate(() => {
    const write = FileSystemWritableFileStream.prototype.write;
    FileSystemWritableFileStream.prototype.write = function (data) {
      return data instanceof Blob && data.size > 1000
        ? Promise.reject(new DOMException("full", "QuotaExceededError"))
        : write.call(this, data);
    };
  });
  expect(await importVoice(page, voiceBytes(50_000))).toEqual({
    kind: "edited",
    notBackedUp: true,
  });
  await expect(page.locator("body")).toHaveAttribute("data-draft", "off");
  expect(
    await page.evaluate(
      async () =>
        // @ts-expect-error - the editor's dev-only test hook.
        (await window.__tourEditor.editor().narration("gate-essay")).hasVoice,
    ),
  ).toBe(true);
});

test("autosave follows the tour's size both ways: off over the cap, on again once no step names the voice", async ({
  page,
}) => {
  // Why: a file brought in may take the tour over the autosave's cap, and
  // the cap is judged on what the next save in place would rewrite. Judged
  // only one way, a tour back under the cap stayed saved only by hand for
  // the rest of the visit.
  const tour = Buffer.from(await (await fetch(LONG_TEXT_TOUR)).arrayBuffer());
  await page.addInitScript((maxBytes) => {
    // @ts-expect-error - the editor's dev-only autosave cap and timings.
    window.__tourEditorAutosave = {
      maxBytes,
      delayMs: 3_600_000,
      maxWaitMs: 3_600_000,
    };
  }, tour.length + 100_000);
  await page.goto("/edit.html");
  await offerOpfsFile(page, tour, "long-text-tour.zip");
  await openOffered(page);
  await expect(page.locator("body")).toHaveAttribute("data-autosave", "idle");
  expect(await importVoice(page, voiceBytes(300_000))).toEqual({
    kind: "edited",
  });
  await expect(page.locator("body")).toHaveAttribute("data-autosave", "off");
  await expect(page.locator("#save-status")).toContainText("large tour");
  // The undo takes the voice out, but its redo still names the file, so
  // the next save still writes it: autosave stays off.
  await page.keyboard.press("Control+z");
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          // @ts-expect-error - the editor's dev-only test hook.
          (await window.__tourEditor.editor().narration("gate-essay")).hasVoice,
      ),
    )
    .toBe(false);
  await expect(page.locator("body")).toHaveAttribute("data-autosave", "off");
  // An edit after the undo drops that redo: the save no longer writes it.
  expect(
    await page.evaluate(() => {
      // @ts-expect-error - the editor's dev-only test hook.
      const hook = window.__tourEditor;
      const editor = hook.editor();
      const outcome = editor.setNeedsNoGps(!editor.needsNoGps());
      hook.edited();
      return outcome.kind;
    }),
  ).toBe("changed");
  await expect(page.locator("body")).toHaveAttribute(
    "data-autosave",
    /^(idle|waiting)$/,
  );
  await expect(page.locator("#save-status")).not.toContainText("large tour");
});

test("a target attached after a copy was saved judges the autosave by the tour, not by the file it attaches", async ({
  page,
  context,
}) => {
  // Why (#881 review): when the save target comes later than the open,
  // the tour may have outgrown the file the target names. A second tab
  // brings a voice in and saves a copy (a download) before "Edit here
  // anyway": the copy took the voice in, so nothing is added any more,
  // yet the next in-place save rewrites the tour with the voice. Judged
  // on the attached file's size (the old formula, `file.size` plus the
  // added bytes), the tour looked under the cap and saved by itself.
  // The cap sits between the two readings; a cap of 1 byte, as in the
  // other large-tour tests, cannot tell them apart.
  const tour = Buffer.from(await (await fetch(LONG_TEXT_TOUR)).arrayBuffer());
  await page.goto("/edit.html");
  await offerOpfsFile(page, tour, "long-text-tour.zip");
  await openOffered(page);
  const second = await context.newPage();
  await noSavePicker(second);
  await second.addInitScript((maxBytes) => {
    // @ts-expect-error - the editor's dev-only autosave cap and timings.
    window.__tourEditorAutosave = {
      maxBytes,
      delayMs: 3_600_000,
      maxWaitMs: 3_600_000,
    };
  }, tour.length + 100_000);
  await second.goto("/edit.html");
  await offerOpfsFile(second, tour, "long-text-tour.zip");
  await openOffered(second);
  const told = second.locator(".toast", { hasText: "Another tab is editing" });
  await expect(told).toBeVisible();
  // The draft is the first tab's, so the second tab's voice is not
  // backed up there; the subject here is the autosave.
  expect(await importVoice(second, voiceBytes(300_000))).toEqual({
    kind: "edited",
    notBackedUp: true,
  });
  const download = second.waitForEvent("download");
  await save(second);
  await download;
  await told.locator("button", { hasText: "Edit here anyway" }).click();
  await expect(second.locator("body")).toHaveAttribute("data-autosave", "off");
  // The target is attached (the large-tour note is said only for a file
  // written in place): an edit now waits for Save, not for the autosave.
  await second.evaluate(() => {
    // @ts-expect-error - the editor's dev-only test hook.
    const hook = window.__tourEditor;
    const editor = hook.editor();
    editor.setNeedsNoGps(!editor.needsNoGps());
    hook.edited();
  });
  await expect(second.locator("#save-status")).toContainText("large tour");
  await expect(second.locator("body")).toHaveAttribute("data-autosave", "off");
});
