// @ts-check
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

import { drawGuardSheet, drawSheet, makeCharacter } from "./character-sheet.js";
import {
  installTourViewerArFakes,
  lockFixtureCode,
  seedAlignment,
  standAt,
} from "./ar-fakes.js";
import {
  afterFrames,
  answerHosts,
  gotoEditor,
  openSampleIn3d,
  openZip,
} from "./editor3d-fixture.js";
import { fileCommand, save } from "./editor-menus.js";
import { editorTour, openThroughChooser } from "./editor-tours.js";
import { serveZip } from "./serve-zip.js";
import { stationBlocks } from "./tour-fixture.mjs";

/**
 * Why this test matters: a guide character reaches a tour in four places
 * that only meet in the page - the maker (its cut worker and its library in
 * the origin-private file system), the maker shown over the editor in a
 * frame of the same origin, the editor's Characters list reading that
 * library when the maker closes, and the tour file written with the
 * character's two pictures. This walks it as a creator does: a station's
 * "+" menu, "Character", the maker over the editor, a character made and
 * saved there, back to the tour, where he stands in the station; then the
 * tour saved and opened again in a new page, the character and his
 * pictures still in it, and the Characters list showing him as in this
 * tour. The sheet is drawn by the test, not by the code under test.
 *
 * The second test takes a character added with the add menu through the
 * 3D view (drawn at a free spot, selected with the gizmo, listed, moved)
 * and into the visitor's world.
 *
 * What they cannot catch: how good the cut is on real image-AI pictures,
 * and how the figure looks.
 */

test.describe.configure({ mode: "default" });

/** @param {import("@playwright/test").Page} page */
function tourNow(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.manifest(),
  );
}

/** @param {Buffer} zip */
async function entries(zip) {
  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(zip)));
  /** @type {Map<string, Uint8Array>} */
  const out = new Map();
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    out.set(entry.filename, await entry.getData(new Uint8ArrayWriter()));
  }
  await reader.close();
  return out;
}

/** The station's free character naming `characterId`, if any.
 *  @param {any} manifest @param {string} stationId @param {string} characterId */
function standing(manifest, stationId, characterId) {
  const station = manifest.stations.find(
    (/** @type {any} */ s) => s.id === stationId,
  );
  return stationBlocks(station).find(
    (/** @type {any} */ b) =>
      b.kind === "character" && b.character === characterId,
  );
}

test("the add menu's Character: made in the maker over the editor, standing in the station, saved and opened again", async ({
  page,
  context,
}) => {
  // Two editor pages and the maker over a software-drawn 3D view, which
  // pauses while the maker shows: measured 2026-11-10 at 1440 x 900, the
  // cut took about 1 s, the save 0.1 s and the add 3.5-3.8 s (12-23 s,
  // 19 s and 25 s before the pause). The budget leaves a slower runner
  // room for the two page loads.
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.addInitScript(() => {
    // The save goes to a download, and the file input opens it again.
    // @ts-expect-error - absent in this browser for the test.
    delete window.showOpenFilePicker;
    // @ts-expect-error - absent in this browser for the test.
    delete window.showSaveFilePicker;
  });
  await answerHosts(page);
  await openSampleIn3d(page);

  // The station's "+": the type menu, then "Character".
  const gate = page.locator('#tree-body .card[data-station="gate"]');
  await gate.locator(".head").hover();
  await gate.locator(".head .add").click();
  const menu = page.locator("#tree-add-menu");
  await expect(menu).toBeVisible();
  await menu.locator('[data-kind="character"]').click();

  // The maker over the editor, on a new character.
  const dialog = page.locator("#characters-maker");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#characters-maker-frame")).toHaveAttribute(
    "src",
    /theater-skeleton\.html\?in=editor&start=new$/,
  );
  const maker = page.frameLocator("#characters-maker-frame");
  await makeCharacter(maker, page, "Ranger Rita");
  // Every toast the page shows from here on, so the short working toast
  // is seen even when it is gone before an assertion could look.
  await page.evaluate(() => {
    const box = /** @type {HTMLElement} */ (document.getElementById("toasts"));
    /** @type {string[]} */
    const seen = [];
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes) seen.push(n.textContent ?? "");
    }).observe(box, { childList: true });
    /** @type {any} */ (window).__toastsSeen = seen;
  });
  await page.locator("#characters-maker-back").click();
  await expect(dialog).toBeHidden();

  // Back in the tour: declared, standing in the station, selected, said.
  // His pictures are read and copied in beside the software-drawn view
  // (3.5-3.8 s measured), so the outcome gets time; any outcome is waited
  // for, so a refusal fails with the words the page said. The working
  // toast shown from the maker's close is gone with the outcome.
  const outcome = page.locator(".toast").filter({
    hasText: /Ranger Rita|nothing was added|could not be read|was not added/,
  });
  await expect(outcome.first()).toBeVisible({ timeout: 30_000 });
  await expect(outcome.first()).toContainText('Added Ranger Rita to "');
  await expect(
    page.locator(".toast", { hasText: "Adding the character to the tour" }),
  ).toHaveCount(0);
  const seen = await page.evaluate(
    () => /** @type {any} */ (window).__toastsSeen,
  );
  const working = seen.findIndex((/** @type {string} */ t) =>
    t.includes("Adding the character to the tour..."),
  );
  const added = seen.findIndex((/** @type {string} */ t) =>
    t.includes("Added Ranger Rita"),
  );
  expect(working).toBeGreaterThanOrEqual(0);
  expect(working).toBeLessThan(added);
  const made = await tourNow(page);
  const rita = (made.characters ?? []).find(
    (/** @type {any} */ c) => c.name === "Ranger Rita",
  );
  expect(rita).toBeTruthy();
  const item = standing(made, "gate", rita.id);
  expect(item).toMatchObject({ kind: "character", view: "speak" });
  expect(
    await page.evaluate(() =>
      /** @type {any} */ (window).__tourEditor.selected(),
    ),
  ).toBe(item.id);

  // Saved: the declaration with both pictures, the item naming him.
  const download = page.waitForEvent("download");
  await save(page);
  const saved = readFileSync(await (await download).path());
  const files = await entries(saved);
  const written = JSON.parse(
    new TextDecoder().decode(files.get("tour.json") ?? new Uint8Array()),
  );
  const declared = written.characters.find(
    (/** @type {any} */ c) => c.id === rita.id,
  );
  expect(declared?.name).toBe("Ranger Rita");
  for (const assetId of [declared.image, declared.frames]) {
    const path = written.assets.find(
      (/** @type {any} */ a) => a.id === assetId,
    )?.path;
    expect(path, `the file for ${String(assetId)}`).toBeTruthy();
    expect(files.get(path)?.byteLength ?? 0).toBeGreaterThan(100);
  }
  expect(standing(written, "gate", rita.id)).toBeTruthy();

  // Opened again in a new page: he is still there, and the list says so.
  await page.close();
  const next = await context.newPage();
  await next.setViewportSize({ width: 1440, height: 900 });
  await answerHosts(next);
  await gotoEditor(next);
  await expect(next.locator("body")).toHaveAttribute("data-editor", "ready");
  await openZip(next, saved, "sample-with-rita.zip");
  await expect(next.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  const reopened = await tourNow(next);
  expect(standing(reopened, "gate", rita.id)).toBeTruthy();
  await fileCommand(next, "characters");
  await expect(next.locator("#characters-panel")).toBeVisible();
  await expect(next.locator("#characters-tour li")).toHaveCount(1);
  await expect(next.locator("#characters-tour li")).toContainText(
    "Ranger Rita",
  );
  // The device's list is a look into the private file system that also
  // fingerprints each character's sheet to know him in the tour, and then
  // draws his thumbnail, all beside the 3D view loading in software:
  // measured 2026-11-19 locally, the look ended after about 4 s and the
  // row came 2 s later, past the default 5 s. So the test waits for the
  // page's own end of the look, then for the row, with a budget that
  // leaves a slower runner room.
  await expect(next.locator("#characters-lib-status")).toContainText(
    "looked when this list opened",
    { timeout: 30_000 },
  );
  const onDevice = next.locator("#characters-lib li", {
    hasText: "Ranger Rita",
  });
  await expect(onDevice).toContainText("In this tour", { timeout: 15_000 });
  await expect(onDevice.locator("[data-add]")).toHaveCount(0);
});

/** The geoid's N at the fixture's square (m): the tour's heights are
 *  ellipsoidal, the answered relief's over the geoid. */
const GEOID_N_M = 45.68;

/** The blocks tour (the stations tour whose gate holds a placed arch, two
 *  pictures and two free characters), as the test's archive server
 *  serves it: its gate's code is the one the visitor's fakes lock. */
const BLOCKS_ARCHIVE = "http://127.0.0.1:5197/ranges-ok/blocks-tour.zip";

/** The two editor hooks the walk reads.
 *  @param {import("@playwright/test").Page} page @param {string} id */
function pointOf(page, id) {
  return page.evaluate(
    (who) => /** @type {any} */ (window).__tourEditor.view3dPointOf(who),
    id,
  );
}

/** @param {import("@playwright/test").Page} page */
function revision(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).__tourEditor.editor().revision(),
  );
}

/**
 * How many points of a 4 px grid round `id`'s canvas point a press there
 * selects `id` by: his figure's footprint on the screen (0 when he is not
 * drawn).
 * @param {import("@playwright/test").Page} page @param {string} id
 */
function footprint(page, id) {
  return page.evaluate((who) => {
    const hook = /** @type {any} */ (window).__tourEditor;
    const foot = hook.view3dScreenOf(who);
    if (foot === null) return 0;
    let cells = 0;
    for (let dx = -160; dx <= 160; dx += 4) {
      for (let dy = -160; dy <= 160; dy += 4) {
        if (hook.view3dUnder(foot[0] + dx, foot[1] + dy)?.pick === who) {
          cells++;
        }
      }
    }
    return cells;
  }, id);
}

// Why: the add menu's Character ends in a free character the creator
// then works with like any other item, and the visitor must see him too.
// Each link is a different module (the free spot, the 3D view's figure,
// the gizmo, the tree, the visitor's stage), so only the page shows that
// a character made in the maker gets through all of them: drawn in the 3D
// view at a spot clear of the station's other items, selected with the
// gizmo's handles, a row in the station's list, moved by the gizmo as one
// step, and standing in the world when the saved tour is visited. The
// maker draws its sheet in the test and every host is answered by the
// test, so nothing goes to the network.
test("a character added with the add menu is drawn at a free spot, selected with handles, listed, moved by the gizmo and drawn for the visitor", async ({
  page,
  context,
}) => {
  // The maker over the software-drawn view (about 25 s with the add, as
  // measured for the walk above), the drag (5-6 s), the save and a
  // visitor's page.
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.addInitScript(() => {
    // @ts-expect-error - absent in this browser for the test.
    delete window.showOpenFilePicker;
    // @ts-expect-error - absent in this browser for the test.
    delete window.showSaveFilePicker;
  });
  const blocks = Buffer.from(
    await (await page.request.get(BLOCKS_ARCHIVE)).body(),
  );
  // The ground answered at the gate's own height (its height is over the
  // ellipsoid, the relief's over the geoid), so a new item put on the
  // ground stands beside the gate's other items, not far above or below.
  const blocksTour = JSON.parse(
    new TextDecoder().decode((await entries(blocks)).get("tour.json")),
  );
  const gateAlt = blocksTour.stations.find(
    (/** @type {any} */ s) => s.id === "gate",
  ).geo.alt;
  await answerHosts(page, { groundM: gateAlt - GEOID_N_M });
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await openZip(page, blocks, "blocks-tour.zip");
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });

  const gate = page.locator('#tree-body .card[data-station="gate"]');
  await gate.locator(".head").hover();
  await gate.locator(".head .add").click();
  await page.locator('#tree-add-menu [data-kind="character"]').click();
  const maker = page.frameLocator("#characters-maker-frame");
  await makeCharacter(maker, page, "Ranger Rita");
  await page.locator("#characters-maker-back").click();
  await expect(page.locator("#characters-maker")).toBeHidden();
  const outcome = page.locator(".toast").filter({
    hasText: /Ranger Rita|nothing was added|could not be read|was not added/,
  });
  await expect(outcome.first()).toBeVisible({ timeout: 30_000 });
  await expect(outcome.first()).toContainText('Added Ranger Rita to "');
  const made = await tourNow(page);
  const rita = (made.characters ?? []).find(
    (/** @type {any} */ c) => c.name === "Ranger Rita",
  );
  const item = standing(made, "gate", rita?.id);
  expect(item, "his item in the gate").toBeTruthy();
  const id = /** @type {string} */ (item.id);
  await expect
    .poll(() =>
      page.evaluate(() => /** @type {any} */ (window).__tourEditor.selected()),
    )
    .toBe(id);

  // Framed (F), as a creator looks at what he just added: from the
  // tour's overview he is a few pixels tall.
  await page.keyboard.press("f");

  // A row in the station's list.
  await expect(page.locator(`#tree-body [data-select="${id}"]`)).toBeVisible();

  // Drawn in the 3D view: a footprint a press selects him by.
  await expect
    .poll(() => footprint(page, id), { timeout: 20_000 })
    .toBeGreaterThan(0);

  // At a free spot: more than 2 m from every other item of the gate the
  // view draws (a new item keeps 2.2 m in the station's plane).
  const his = await pointOf(page, id);
  const gateStation = made.stations.find(
    (/** @type {any} */ s) => s.id === "gate",
  );
  let others = 0;
  for (const block of stationBlocks(gateStation)) {
    if (block.id === id) continue;
    const at = await pointOf(page, block.id);
    if (at === null || his === null) continue;
    others++;
    expect(
      Math.hypot(at[0] - his[0], at[1] - his[1], at[2] - his[2]),
      `${String(block.id)} from him (m)`,
    ).toBeGreaterThan(2);
  }
  expect(others, "other items drawn at the gate").toBeGreaterThan(0);

  // Selected: the gizmo's handles show; its disc moves him, one step.
  // Brought closer with the zoom button, as a creator does: framed, he
  // still stands among the gate's labels and figures, his disc a few
  // pixels across (the top view looks down where the camera stands, and
  // leaves him off the screen).
  await expect
    .poll(() =>
      page.evaluate(() =>
        /** @type {any} */ (window).__tourEditor.view3dHandle("middle"),
      ),
    )
    .not.toBeNull();
  const canvas = await page.locator("#view3d canvas").boundingBox();
  if (canvas === null) throw new Error("no canvas");
  // A point of his disc no other item covers: from some headings one of
  // the gate's figures stands in front of his feet, and a press over
  // another item is that item's (a tap selects it), never the disc's;
  // nor in reach of his turn knob (half its 42 px), which takes a press.
  const gripOf = () =>
    page.evaluate((who) => {
      const hook = /** @type {any} */ (window).__tourEditor;
      const at = hook.view3dHandle("middle");
      if (at === null) return null;
      const knob = hook.view3dHandle("knob");
      const offKnob = (/** @type {number} */ x, /** @type {number} */ y) =>
        knob === null || Math.hypot(knob[0] - x, knob[1] - y) > 30;
      for (let r = 0; r <= 80; r += 4) {
        for (let a = 0; a < 360; a += 15) {
          const x = at[0] + r * Math.cos((a * Math.PI) / 180);
          const y = at[1] + r * Math.sin((a * Math.PI) / 180);
          const under = hook.view3dUnder(x, y);
          if (
            under?.onDisc === true &&
            (under.pick ?? who) === who &&
            offKnob(x, y)
          ) {
            return /** @type {[number, number]} */ ([x, y]);
          }
        }
      }
      return null;
    }, id);
  // Zoomed in until one shows: at the distance Frame stands back to, his
  // disc may lie wholly under other items (labels, his neighbour), and the
  // zoom hides that framing rather than failing on it.
  let grip = await gripOf();
  for (let zooms = 0; grip === null && zooms < 6; zooms++) {
    await page.locator("#zoom-in").click();
    await afterFrames(page, 2);
    grip = await gripOf();
  }
  expect(grip, "a point of his disc no other item covers").not.toBeNull();
  if (grip === null) return;
  const from = { x: canvas.x + grip[0], y: canvas.y + grip[1] };
  const steps = await revision(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + i * 8, from.y + i * 3);
  }
  await page.mouse.up();
  await expect.poll(() => revision(page)).toBe(steps + 1);
  const moved = await pointOf(page, id);
  if (his === null || moved === null) throw new Error("he is not drawn");
  expect(
    Math.hypot(moved[0] - his[0], moved[2] - his[2]),
    "moved by the drag (m)",
    // Any clear move counts: the metres per pixel follow the framing.
  ).toBeGreaterThan(0.1);
  expect(
    standing(await tourNow(page), "gate", rita.id),
    "his saved item after the drag",
  ).not.toEqual(item);

  // Saved, then visited: he stands in the world beside the gate's three
  // figures (its story's knight and its two free characters).
  const download = page.waitForEvent("download");
  await save(page);
  const saved = readFileSync(await (await download).path());
  const visitor = await context.newPage();
  await serveZip(
    visitor,
    "/e2e/character-tour.zip",
    saved,
    "e2e-character-tour",
  );
  await installTourViewerArFakes(visitor);
  const link = new URL("/e2e/character-tour.zip", page.url()).href;
  await visitor.goto(`/?qr=${encodeURIComponent(link)}`);
  await expect(visitor.locator("body")).toHaveAttribute(
    "data-tour-open",
    "settled",
    { timeout: 15_000 },
  );
  const enter = visitor.getByTestId("enter-ar");
  await expect(enter).toBeEnabled({ timeout: 10_000 });
  await enter.click();
  await seedAlignment(visitor);
  await standAt(visitor, 0, 0, 0);
  await lockFixtureCode(visitor);
  await expect
    .poll(
      () =>
        visitor.evaluate(() => {
          /** @type {any} */ (window).__tourViewerTest.emitFrames(1);
          /** @param {any} o @returns {boolean} */
          const holdsFigure = (o) =>
            o.name === "station-character" ||
            (o.children ?? []).some(holdsFigure);
          return /** @type {any} */ (
            window
          ).__tourViewerTest.fakeScene.children.filter(
            (/** @type {any} */ c) =>
              c.name === "station-stage:gate" && holdsFigure(c),
          ).length;
        }),
      { timeout: 20_000 },
    )
    .toBe(4);
});

// Why: Escape and Back are pressed without a look at what is open. One that
// takes the maker away with a name half typed, or in the middle of a save,
// costs the character; and on a phone nothing of the maker may lie under the
// dialog's own bar.
test("the maker over the editor: whole on a phone and a desktop, Escape goes one step back, and Back brings what is still being saved", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    // @ts-expect-error - absent in this browser for the test.
    delete window.showOpenFilePicker;
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await answerHosts(page);
  await gotoEditor(page);
  await expect(page.locator("body")).toHaveAttribute("data-editor", "ready");
  await openThroughChooser(page, await editorTour(), "editor-fixture.zip");
  await expect(page.locator("body")).toHaveAttribute("data-view", "3d", {
    timeout: 60_000,
  });
  await fileCommand(page, "characters");
  await page.locator("#characters-make").click();
  const dialog = page.locator("#characters-maker");
  const maker = page.frameLocator("#characters-maker-frame");
  const [sheet, list] = [maker.locator("#new"), maker.locator("#who")];
  await expect(sheet).toBeVisible();
  await expect(maker.locator("body:not([data-busy])")).toBeVisible({
    timeout: 60_000,
  });

  // The sheet that opened by itself has the keyboard.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(dialog).toBeVisible();

  await makeCharacter(maker, page, "Ranger Rita");
  await maker.locator("#rename").click();
  await maker.locator("#name").press("Escape");
  await expect(maker.locator("#name-it")).toBeHidden();
  await expect(dialog).toBeVisible();

  for (const size of [
    { width: 360, height: 740 },
    { width: 740, height: 360 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(size);
    const frame = maker.locator("html");
    await expect
      .poll(() =>
        frame.evaluate((html) => {
          const [wide, high] = [innerWidth, innerHeight];
          const seen = ["#figure", "#rename", "#more", "#see", "#tray"].map(
            (id) => html.querySelector(id)?.getBoundingClientRect(),
          );
          return (
            html.scrollWidth <= wide &&
            seen.every(
              (b) =>
                b !== undefined &&
                b.left >= 0 &&
                b.top >= 0 &&
                b.right <= wide &&
                b.bottom <= high,
            )
          );
        }),
      )
      .toBe(true);
    const box = await page.locator("#characters-maker-frame").boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height);
    expect(box?.width).toBeGreaterThan(size.width - 2);

    await maker.locator("#figure").click();
    await expect(list).toBeVisible();
    await expect(list.locator("#in-editor")).toBeVisible();
    await expect(list.locator("#to-editor")).toBeHidden();
    // Its cross stands at the edge of the sheet, also held sideways.
    await expect
      .poll(() =>
        list.evaluate((all) => {
          const cross = all.querySelector("header button");
          if (cross === null) return Infinity;
          return (
            all.getBoundingClientRect().right -
            cross.getBoundingClientRect().right
          );
        }),
      )
      .toBeLessThan(40);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(dialog).toBeVisible();
  }

  // A point's panel, then nothing: that one is for the dialog.
  const point = maker.locator(".name:visible").first();
  await point.click();
  await expect(maker.locator("#panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(maker.locator("#panel")).toBeHidden();
  await expect(dialog).toBeVisible();

  // A picture that cannot be opened: "Back" waits for that, too, and stays, so
  // that the reason is read.
  const back = page.locator("#characters-maker-back");
  const trouble = maker.locator("#status.bad");
  const isOut = String(await page.evaluate(drawGuardSheet, { isOut: true }));
  // Its fault is held until "Back" waits: one that is said before is known to
  // whoever presses "Back", and holds nobody up.
  const frame = maker.locator("html");
  await frame.evaluate(() => {
    const { prototype } = Worker;
    const post = prototype.postMessage;
    /** @type {(() => void)[]} */
    const held = [];
    prototype.postMessage = function (
      /** @type {any} */ data,
      /** @type {any[]} */ ...rest
    ) {
      held.push(() => post.call(this, data, ...rest));
    };
    /** @type {any} */ (window).releaseCuts = () => {
      prototype.postMessage = post;
      for (const send of held) send();
    };
  });
  await maker.locator("#file").setInputFiles({
    name: "too-long-a-sword.png",
    mimeType: "image/png",
    buffer: Buffer.from(isOut, "base64"),
  });
  await back.click();
  await expect(back).toHaveText("Saving...");
  await expect(trouble).toBeHidden();
  await frame.evaluate(() => /** @type {any} */ (window).releaseCuts());
  await expect(trouble).toContainText("cell of its own", {
    timeout: 30_000,
  });
  await expect(back).toHaveText(/Back to the tour/);
  await expect(dialog).toBeVisible();

  // One that nobody waited for, because another one was opened meanwhile, holds
  // "Back" up in the same way: its fault is only said in a note.
  const b64 = String(await page.evaluate(drawSheet));
  for (const [name, data] of [
    ["left-behind.png", isOut],
    ["after-it.png", b64],
  ]) {
    await maker.locator("#file").setInputFiles({
      ...{ name: String(name), mimeType: "image/png" },
      buffer: Buffer.from(String(data), "base64"),
    });
  }
  await back.click();
  await expect(
    maker.locator("#notes .bad", { hasText: "left-behind.png" }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(back).toHaveText(/Back to the tour/, { timeout: 60_000 });
  await expect(dialog).toBeVisible();

  // A second picture is still being cut when "Back" is pressed.
  await maker.locator("#file").setInputFiles({
    name: "second.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
  await back.click();
  await expect(back).toHaveText("Saving...");
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  const onDevice = page.locator("#characters-lib li");
  await expect(onDevice).toHaveCount(3, { timeout: 30_000 });
  await expect(onDevice.filter({ hasText: "Ranger Rita" })).toHaveCount(1);
  await expect(onDevice.filter({ hasText: "Guide 1" })).toHaveCount(1);
  await expect(onDevice.filter({ hasText: "Guide 2" })).toHaveCount(1);

  // "Rename or delete" begins with the list. With nothing open Escape leaves,
  // as it does without a frame.
  await page.locator("#characters-manage").click();
  await expect(maker.locator("body:not([data-busy])")).toBeVisible({
    timeout: 60_000,
  });
  await expect(list).toBeVisible();
  await expect(list).toContainText("Ranger Rita");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(dialog).toBeVisible();
  await maker.locator("#figure").focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
