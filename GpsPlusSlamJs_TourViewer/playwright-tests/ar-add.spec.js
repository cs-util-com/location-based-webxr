// @ts-check
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

import {
  downloadedZip,
  enterArAndMeasure,
  finishAndDownload,
  installTourViewerArFakes,
  letGoOfItem,
  openFixtureTour,
  openTextForm,
} from "./ar-fakes.js";
import { E2E_QR_TEXT } from "./qr-fixture.mjs";

/*
 * Why these tests matter: "Add" is the one way to put something into a tour
 * while standing in it. In AR nothing can be scrolled into view behind the
 * list, so a row past the edge is a kind that cannot be added; and the
 * creator aims with the camera view, so the list has to leave them some.
 */

/** @param {string} name */
const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

/** A second of silence. */
function sound() {
  const samples = 8000;
  const wav = Buffer.alloc(44 + samples);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return wav.fill(128, 44);
}

/** A file for each kind that is made of one, as a phone would hand it over.
 *
 * @type {Record<string, (page: import("@playwright/test").Page) => Promise<{
 *   name: string, mimeType: string, buffer: Buffer }>>} */
const FILES = {
  picture: async (page) => {
    // Larger than a tour shows it, so it is made smaller on the way in.
    const bytes = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(3000, 2000);
      const g = /** @type {any} */ (canvas.getContext("2d"));
      const sky = g.createLinearGradient(0, 0, 3000, 2000);
      sky.addColorStop(0, "#4f8fe8");
      sky.addColorStop(1, "#e9a23b");
      g.fillStyle = sky;
      g.fillRect(0, 0, 3000, 2000);
      const blob = await canvas.convertToBlob({ type: "image/jpeg" });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    return {
      name: "sky.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(bytes),
    };
  },
  video: async () => ({
    name: "clip.webm",
    mimeType: "video/webm",
    buffer: fixture("tiny-clip.webm"),
  }),
  audio: async () => ({
    name: "bells.wav",
    mimeType: "audio/wav",
    buffer: sound(),
  }),
  model: async () => ({
    name: "bust.glb",
    mimeType: "model/gltf-binary",
    buffer: fixture("asset-optimizer/model-marble-bust.glb"),
  }),
};
/** The list's word for each, and its file's extension in the tour. */
const KINDS = /** @type {const} */ ([
  ["picture", "Picture", "webp"],
  ["video", "Video", "webm"],
  ["audio", "Sound", "wav"],
  ["model", "3D model", "glb"],
]);

/** Open the list at `kind` and its file picker.
 *
 * @param {import("@playwright/test").Page} page
 * @param {string} kind */
async function openPicker(page, kind) {
  await page.getByTestId("setup-add").click();
  await page.getByTestId(`ar-add-${kind}`).click();
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByTestId("ar-add-choose").click(),
  ]);
  return picker;
}

/** How many items the drafts on this device hold, whole. A look that comes
 *  before the folder is made, or while a file of it is replaced, finds
 *  nothing there yet: a poll looks again.
 *
 * @param {import("@playwright/test").Page} page */
function itemsOnDisk(page) {
  return page.evaluate(async () => {
    try {
      const root = await navigator.storage.getDirectory();
      const drafts = await root.getDirectoryHandle("drafts");
      let count = 0;
      for await (const draft of /** @type {any} */ (drafts).values()) {
        for await (const [name, file] of draft.entries()) {
          // A file still being written is there, and empty.
          if (name.startsWith("object") && (await file.getFile()).size > 0) {
            count += 1;
          }
        }
      }
      return count;
    } catch (err) {
      if (/** @type {any} */ (err).name === "NotFoundError") return 0;
      throw err;
    }
  });
}

/** The camera view ends on its own, as the phone would end it.
 *
 * @param {import("@playwright/test").Page} page */
async function endAr(page) {
  await page.evaluate(() => {
    /** @type {any} */ (window).__tourViewerTest.sessionEndCallback({
      requestedByApp: false,
    });
  });
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-ar-active",
    "true",
  );
}

/** @param {import("@playwright/test").Page} page */
async function creatorInAr(page) {
  await installTourViewerArFakes(page, E2E_QR_TEXT);
  await openFixtureTour(page);
  await enterArAndMeasure(page);
}

/** What of the open list does not fit: a button under 44 px, past an edge of
 *  the screen or over another one, rows that have to be scrolled to.
 *
 * @param {import("@playwright/test").Page} page */
function misfits(page) {
  return page.getByTestId("ar-add").evaluate((sheet) => {
    const wrong = [];
    for (const button of sheet.querySelectorAll("button")) {
      if (button.closest("[hidden]") !== null) continue;
      const { left, right, top, bottom, width, height } =
        button.getBoundingClientRect();
      const name = button.dataset["testid"] ?? button.textContent;
      if (width < 44 || height < 44) wrong.push(`${name}: ${width}x${height}`);
      if (left < 0 || right > innerWidth) wrong.push(`${name}: past the side`);
      if (top < 0 || bottom > innerHeight) wrong.push(`${name}: below`);
    }
    const rows = sheet.querySelector(".dbody");
    if (rows !== null) {
      if (rows.scrollWidth > rows.clientWidth) wrong.push("wider than shown");
      if (rows.scrollHeight > rows.clientHeight)
        wrong.push("higher than shown");
      const boxes = [...rows.querySelectorAll("button, .ar-add-views")].map(
        (el) => ({ el, box: el.getBoundingClientRect() }),
      );
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const apart =
            a.box.right <= b.box.left ||
            b.box.right <= a.box.left ||
            a.box.bottom <= b.box.top ||
            b.box.bottom <= a.box.top;
          // A view stands inside its own row, whole.
          const inside = a.el.contains(b.el) && b.box.bottom <= a.box.bottom;
          if (!apart && !inside) {
            wrong.push(`${b.el.textContent} over ${a.el.textContent}`);
          }
        }
      }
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
      "Picture",
      "Video",
      "Sound",
      "3D model",
    ]);
    expect(await misfits(page)).toEqual([]);
    const top = await list.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(viewport.height * 0.3);
    // Phones have wider faces than the one this browser falls back to.
    await page.addStyleTag({
      content:
        '.ar-sheet.ar-add { --s-sans: "DejaVu Sans", Verdana, sans-serif !important; }',
    });
    expect(await misfits(page)).toEqual([]);
    // The files of a kind: the button for the phone's own stays in sight.
    await page.getByTestId("ar-add-picture").click();
    await expect(page.getByTestId("ar-add-choose")).toBeVisible();
    expect(await misfits(page)).toEqual([]);
    expect(
      await list.evaluate((el) => el.getBoundingClientRect().top),
    ).toBeGreaterThanOrEqual(viewport.height * 0.3);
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
  await expect(status).toContainText(`${String(count + 1)} items placed`);
  await expect(page.getByTestId("object-title")).toContainText("New long text");
  await page.getByTestId("setup-undo").click();
  await expect(page.getByTestId("setup-add")).toBeVisible();
  await expect(page.getByTestId("object-title")).toBeHidden();
});

test("a look at the drafts before anything is written counts no item", async ({
  page,
}) => {
  // Why: the poll after an item is placed can look before the drafts folder
  // exists, or while a file of it is replaced; a look that throws ends the
  // poll, red, for an item that is on its way.
  await page.goto("/");
  expect(await itemsOnDisk(page)).toBe(0);
  // A write replaces the file: listed a moment ago, it is not there now.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const drafts = await root.getDirectoryHandle("drafts", { create: true });
    const draft = await drafts.getDirectoryHandle("a", { create: true });
    await draft.getFileHandle("object-1.json", { create: true });
    FileSystemFileHandle.prototype.getFile = () =>
      Promise.reject(new DOMException("replaced", "NotFoundError"));
  });
  expect(await itemsOnDisk(page)).toBe(0);
});

for (const [kind, word, ext] of KINDS) {
  test(`a ${kind} chosen from the phone stands at the ring, comes back after a closed tab, and is saved with its file`, async ({
    page,
  }) => {
    // Why: each kind goes through a reader of its own in the browser (a
    // canvas, a video element, the model loader), which no unit test runs.
    test.slow();
    await creatorInAr(page);
    const file = await FILES[kind]?.(page);
    if (file === undefined) throw new Error(`no file for a ${kind}`);
    const picker = await openPicker(page, kind);
    /** @type {string[]} */
    const workers = [];
    page.on("worker", (worker) => workers.push(worker.url()));
    await picker.setFiles(file);
    const status = page.getByTestId("setup-status");
    const title = file.name.replace(/\.\w+$/, "");
    await expect(status).toContainText(`${word} "${title}" placed`);
    await expect(page.getByTestId("object-title")).toContainText(title);
    await expect(page.getByTestId("object-list-note")).not.toContainText(
      /not shown/,
    );
    // Why: a large picture decoded on the page holds up the camera view, and
    // the picture comes out the same.
    if (kind === "picture") {
      expect(workers.join()).toContain("asset-optimizer.worker");
    }

    // The tab closes; the same tour is opened again. The note comes before the
    // item's record is written, and a tab closed in between keeps the file
    // alone.
    await expect.poll(() => itemsOnDisk(page), { timeout: 10_000 }).toBe(1);
    await page.reload();
    await openFixtureTour(page);
    await expect(page.getByTestId("draft-offer-text")).toContainText("1 thing");
    await page.getByTestId("draft-restore").click();
    await expect(page.getByTestId("draft-offer")).toBeHidden();
    await finishAndDownload(page, 0);
    const { names, manifest } = await downloadedZip(page, 0);
    const item = manifest.objects.find(
      (/** @type {any} */ o) => o.title === title,
    );
    expect(item?.kind).toBe(kind);
    const own = manifest.assets.find(
      (/** @type {any} */ a) =>
        a.id === (item.image ?? item.video ?? item.audio ?? item.asset),
    );
    expect(own?.path).toMatch(new RegExp(`\\.${ext}$`));
    expect(names).toContain(own.path);
    if (kind === "picture") expect(own.width).toBe(1600);
    if (kind === "video") {
      expect(names).toContain(
        manifest.assets.find((/** @type {any} */ a) => a.id === item.poster)
          ?.path,
      );
    }
  });
}

test("a file that comes after the camera view ended is in the tour, and the list places it at the next visit", async ({
  page,
}) => {
  // Why: whether a phone keeps the camera view open behind its file picker
  // is not known. The file must be worth the way back into AR.
  test.slow();
  await creatorInAr(page);
  const picker = await openPicker(page, "audio");
  await endAr(page);
  await picker.setFiles((await FILES["audio"]?.(page)) ?? []);
  await expect(page.getByTestId("setup-status")).toContainText(
    '"bells.wav" is in your tour. Start creating again and place it with Add.',
  );
  await enterArAndMeasure(page);
  await page.getByTestId("setup-add").click();
  await page.getByTestId("ar-add-audio").click();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await misfits(page)).toEqual([]);
  await page
    .getByTestId("ar-add")
    .locator(".ar-add-file", { hasText: "bells.wav" })
    .click();
  await expect(page.getByTestId("setup-status")).toContainText(
    'Sound "bells" placed',
  );
});

test("a choice that is cancelled, and a file of the wrong kind, leave nothing behind and are said", async ({
  page,
}) => {
  await creatorInAr(page);
  const picker = await openPicker(page, "audio");
  await picker.setFiles((await FILES["model"]?.(page)) ?? []);
  const status = page.getByTestId("setup-status");
  await expect(status).toContainText("Nothing was added.");
  await openPicker(page, "audio");
  await page
    .locator('#ar-root input[type="file"]')
    .evaluate((input) => input.dispatchEvent(new Event("cancel")));
  await expect(status).toContainText("No file was chosen");
  await page.getByTestId("setup-add").click();
  await page.getByTestId("ar-add-audio").click();
  await expect(page.getByTestId("ar-add")).toContainText(
    "This tour has no file of this kind yet.",
  );
});

/** Two taps of one finger at once; the second one's click says that it is
 *  the second (`detail`).
 *
 * @param {import("@playwright/test").Page} page
 * @param {number} x
 * @param {number} y */
async function doubleTap(page, x, y) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__taps = [];
    window.addEventListener(
      "click",
      (event) => {
        if (event.isTrusted) w.__taps.push(event.detail);
      },
      { capture: true },
    );
  });
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
  await expect
    .poll(() => page.evaluate(() => /** @type {any} */ (window).__taps))
    .toEqual([1, 2]);
}

test.describe("a double tap", () => {
  test.use({ hasTouch: true, viewport: { width: 412, height: 915 } });

  for (const [button, press] of /** @type {const} */ ([
    ["Add", "setup-add"],
    ["Take a photo", "setup-photo"],
  ])) {
    test(`on "Choose a file" does not press "${button}", which comes under the finger`, async ({
      page,
    }) => {
      // Why: the list closes with the first tap, and the second one lands on
      // the panel's buttons. A photo nobody wanted stood in the tour.
      await creatorInAr(page);
      const behind = await page.getByTestId(press).boundingBox();
      await page.getByTestId("setup-add").click();
      await page.getByTestId("ar-add-audio").click();
      const choose = page.getByTestId("ar-add-choose");
      const box = await choose.boundingBox();
      if (behind === null || box === null) throw new Error("no button");
      // Both buttons are under this spot, or this shows nothing.
      const x = behind.x + behind.width / 2;
      const y = Math.max(box.y, behind.y) + 4;
      expect(y).toBeLessThan(
        Math.min(box.y + box.height, behind.y + behind.height),
      );
      let pickers = 0;
      page.on("filechooser", () => (pickers += 1));
      await doubleTap(page, x, y);
      await expect.poll(() => pickers).toBe(1);
      await expect(page.getByTestId("ar-add")).toBeHidden();
      await expect(page.getByTestId("setup-photo")).toBeEnabled();
      await expect(page.getByTestId("setup-status")).not.toContainText(
        /Photo|Capturing|placed/,
      );
    });
  }

  test("on a kind places none of the files that come under the finger", async ({
    page,
  }) => {
    await creatorInAr(page);
    const picker = await openPicker(page, "audio");
    await picker.setFiles((await FILES["audio"]?.(page)) ?? []);
    await expect(page.getByTestId("setup-status")).toContainText(
      "1 item placed",
    );
    await letGoOfItem(page);
    await page.getByTestId("setup-add").click();
    const list = page.getByTestId("ar-add");
    const kind = await page.getByTestId("ar-add-audio").boundingBox();
    // The file's row stands where the second tap lands, or this shows nothing.
    await page.getByTestId("ar-add-audio").click();
    const row = await list.locator(".ar-add-file").first().boundingBox();
    if (kind === null || row === null) throw new Error("no row");
    const y = kind.y + kind.height / 2;
    expect(y).toBeGreaterThan(row.y);
    expect(y).toBeLessThan(row.y + row.height);
    await page.getByTestId("ar-add-back").click();
    await doubleTap(page, kind.x + kind.width / 2, y);
    await expect(list.locator(".ar-add-file")).toHaveCount(1);
    await expect(list).toBeVisible();
    await expect(page.getByTestId("setup-status")).not.toContainText(
      "2 items placed",
    );
  });
});

test("a file that lands while another item's text is typed takes neither its sheet nor its words", async ({
  page,
}) => {
  // Why: reading a file takes seconds, and the creator goes on meanwhile. The
  // sheet changed to the new item, and the rest of the words went into it.
  await creatorInAr(page);
  const picker = await openPicker(page, "audio");
  // The picker of this browser covers nothing: the visit goes on behind it.
  await openTextForm(page, "sign");
  await page.getByTestId("pin-label").fill("Mill");
  await page.getByTestId("pin-save").click();
  await page.getByTestId("object-edit").click();
  const sheet = page.getByTestId("ar-sheet");
  await expect(sheet).toBeVisible();
  const text = sheet.getByRole("textbox").first();
  await text.click();
  await text.fill("First ha");
  await picker.setFiles((await FILES["audio"]?.(page)) ?? []);
  await expect(page.getByTestId("setup-status")).toContainText(
    'Sound "bells" placed',
  );
  await page.keyboard.type("lf");
  await expect(text).toHaveValue("First half");
});

for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
  test(`the selected item's card reads over any camera picture on a ${colorScheme} page`, async ({
    page,
  }) => {
    // Why: the card is dark in both modes, and its words had the page's
    // colours: dark ink on a dark card on a phone in light mode, outdoors.
    await page.emulateMedia({ colorScheme });
    await creatorInAr(page);
    await openTextForm(page, "sign");
    await page.getByTestId("pin-label").fill("The old mill");
    await page.getByTestId("pin-save").click();
    await expect(page.getByTestId("object-title")).toContainText("mill");
    const card = page.getByTestId("object-list");
    for (const [ground, colour] of [
      ["black", "#000"],
      ["grey", "#808080"],
      ["white", "#fff"],
    ]) {
      // The camera's picture, behind everything the overlay shows.
      await page.evaluate((c) => {
        const root = /** @type {HTMLElement} */ (
          document.getElementById("ar-root")
        );
        let back = document.getElementById("test-ground");
        if (back === null) {
          back = document.createElement("div");
          back.id = "test-ground";
          back.style.cssText = "position:fixed;inset:0;z-index:0";
          root.prepend(back);
        }
        back.style.background = c;
      }, /** @type {string} */ (colour));
      const shot = await card.screenshot({ animations: "disabled" });
      const contrasts = await card.evaluate(async (el, png) => {
        /** @param {readonly number[]} rgb */
        const luminance = (rgb) => {
          const [r = 0, g = 0, b = 0] = rgb.map((v) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const image = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${png}`)).blob(),
        );
        const canvas = new OffscreenCanvas(image.width, image.height);
        const g = /** @type {any} */ (canvas.getContext("2d"));
        g.drawImage(image, 0, 0);
        // Inside the card's edge, where no word or button stands.
        const behind = luminance(
          [...g.getImageData(Math.round(image.width / 2), 4, 1, 1).data].slice(
            0,
            3,
          ),
        );
        return [...el.querySelectorAll(".object-title, .object-detail")].map(
          (word) => {
            const { color, textShadow } = getComputedStyle(word);
            const [r = 0, gr = 0, b = 0, a = 1] = (
              color.match(/[\d.]+/g) ?? []
            ).map(Number);
            const own = luminance([r, gr, b]);
            const [hi, lo] = own > behind ? [own, behind] : [behind, own];
            return {
              word: word.className,
              glow: /rgba?\(0, 0, 0/.test(textShadow),
              solid: a === 1,
              ratio: (hi + 0.05) / (lo + 0.05),
            };
          },
        );
      }, shot.toString("base64"));
      expect(contrasts).toHaveLength(2);
      for (const { word, glow, solid, ratio } of contrasts) {
        expect(ratio, `${word} over ${ground}`).toBeGreaterThanOrEqual(4.5);
        expect([glow, solid], word).toEqual([true, true]);
      }
    }
  });
}
