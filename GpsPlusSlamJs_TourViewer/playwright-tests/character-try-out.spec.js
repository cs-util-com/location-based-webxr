// @ts-check
import { expect, test } from "@playwright/test";

/**
 * Why this test matters: only a browser bends the theater's figure, reads a
 * saved character from the private file system and tells how a phone is
 * turned. It checks that a figure at the limits of its movement stays inside
 * the picture on two phones, which no unit test sees: a hat or a wide head
 * reaches further than any size says.
 */

const PHONES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
];
const KING = "builtin:king";
const SQUIRREL = "builtin:squirrel";
/** Drawn by `saveCharacter`: a head as wide as the maker lets one be. */
const MADE = "made";

/** Saves a made-up character through the library. Runs in the page. */
async function saveCharacter() {
  const [{ createCharacterLibrary }, { opfsLibraryStore }] = await Promise.all([
    import(/* @vite-ignore */ "/src/characters/character-library.ts"),
    import(/* @vite-ignore */ "/src/characters/opfs-library-store.ts"),
  ]);
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1024;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  for (const k of [0, 1, 2, 3]) {
    const middle = k * 512 + 256;
    x.fillStyle = "#3f8f86";
    x.fillRect(middle - 110, 470, 220, 513);
    x.fillStyle = "#f0c090";
    x.fillRect(middle - 40, 420, 80, 60);
    x.beginPath();
    x.ellipse(middle, 235, 230, 194, 0, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#661111";
    x.fillRect(middle - 40, 330, 80, [6, 24, 48, 6][k] ?? 6);
  }
  const blob = await new Promise((done) => c.toBlob(done));
  const library = createCharacterLibrary(await opfsLibraryStore());
  const request = { steady: false, describedAs: "", frames: blob, image: blob };
  return (await library.save({ ...request, name: "Bighead" })).libraryId;
}

/** Frames come only when they are asked for. Runs in the page. */
function framesByHand() {
  const w = /** @type {any} */ (window);
  let ms = 0;
  let waiting = /** @type {FrameRequestCallback[]} */ ([]);
  w.requestAnimationFrame = (/** @type {FrameRequestCallback} */ one) =>
    waiting.push(one);
  w.__frame = (/** @type {number} */ after) => {
    ms += after;
    const now = waiting;
    waiting = [];
    for (const one of now) one(ms);
  };
}
/** The picture `after` ms: with 0 it is the same moment once more. */
const frame = (page, after) =>
  page.evaluate((ms) => {
    /** @type {any} */ (window).__frame(ms);
    const canvas = /** @type {HTMLCanvasElement} */ (
      document.querySelector("#stage canvas")
    );
    return canvas.toDataURL();
  }, after);

/** Tells the page 30 times a second how the phone is turned. */
const holdPhone = (page, alpha, beta) =>
  page.evaluate(
    ([a, b]) => {
      const w = /** @type {any} */ (window);
      clearInterval(w.__phone);
      w.__phone = setInterval(
        () =>
          window.dispatchEvent(
            new DeviceOrientationEvent("deviceorientation", {
              ...{ alpha: a, beta: b, gamma: 0 },
            }),
          ),
        33,
      );
    },
    [alpha, beta],
  );

/** Where something is drawn, parts of the canvas; read in the frame in which
 *  it was drawn. */
const drawnBox = (page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => {
          const from = /** @type {HTMLCanvasElement} */ (
            document.querySelector("#stage canvas")
          );
          const c = document.createElement("canvas");
          const [w, h] = [(c.width = from.width), (c.height = from.height)];
          const x = /** @type {CanvasRenderingContext2D} */ (
            c.getContext("2d")
          );
          x.drawImage(from, 0, 0);
          const { data } = x.getImageData(0, 0, w, h);
          const box = { left: 1, right: 0, top: 1, bottom: 0 };
          for (let i = 0; i < w * h; i++) {
            // The figure only: its spot and its shadow are clear.
            if (data[i * 4 + 3] < 250) continue;
            const [px, py] = [(i % w) / w, Math.floor(i / w) / h];
            box.left = Math.min(box.left, px);
            box.right = Math.max(box.right, px);
            box.top = Math.min(box.top, py);
            box.bottom = Math.max(box.bottom, py);
          }
          // The middle of its upper fifth, which is its head.
          const low = box.top + (box.bottom - box.top) / 5;
          let [sum, count] = [0, 0];
          for (let i = 0; i < w * Math.floor(low * h); i++) {
            if (data[i * 4 + 3] < 250) continue;
            sum += (i % w) / w;
            count += 1;
          }
          done({ ...box, head: sum / count });
        }),
      ),
  );

async function expectInside(page) {
  const box = await drawnBox(page);
  expect(box.right - box.left).toBeGreaterThan(0.1);
  expect(box.left).toBeGreaterThan(0.005);
  expect(box.right).toBeLessThan(0.995);
  expect(box.top).toBeGreaterThan(0.005);
  expect(box.bottom).toBeLessThan(0.995);
  return box;
}

async function open(page, variant, who) {
  await page.goto("/character-try-out.html");
  const id = who === MADE ? await page.evaluate(saveCharacter) : who;
  // The newest saved one is chosen without being asked for.
  const query = who === MADE ? "" : `&character=${id}`;
  await page.goto(`/character-try-out.html?v=${variant}${query}`);
  await expect(page.locator("#stage")).toHaveAttribute("aria-busy", "false");
  await expect
    .poll(async () => (await drawnBox(page)).right)
    .toBeGreaterThan(0.5);
  await expect(page.locator("#faces [aria-pressed=true]")).toHaveAttribute(
    "data-character",
    id,
  );
}

for (const viewport of PHONES) {
  test.describe(`on a phone of ${viewport.width} px`, () => {
    test.use({ viewport });

    for (const who of [KING, SQUIRREL, MADE]) {
      test(`${who}: finger, limits, rest`, async ({ page }) => {
        await open(page, "a", who);
        const rest = await expectInside(page);
        const at = await page.locator("#stage").boundingBox();
        if (!at) throw new Error("no stage");
        const x = viewport.width / 2;
        const y = at.y + (rest.top + 0.1) * at.height;
        await page.mouse.move(x, y);
        await page.mouse.down();
        // It looks down: its head is clearly lower.
        await page.mouse.move(x, y + 170);
        await expect
          .poll(async () => (await drawnBox(page)).top)
          .toBeGreaterThan(rest.top + 0.03);
        await expectInside(page);
        // It looks up: as high as at rest again, but no longer than that.
        await page.mouse.move(x, y - 170);
        await expect
          .poll(async () => (await drawnBox(page)).top)
          .toBeLessThan(rest.top + 0.02);
        expect((await drawnBox(page)).top).toBeGreaterThan(rest.top - 0.01);
        await expectInside(page);
        // Up and to the side: its head leans back.
        await page.mouse.move(x + 170, y - 170);
        await expect
          .poll(async () => (await drawnBox(page)).left)
          .toBeLessThan(rest.left - 0.01);
        await expectInside(page);
        await page.mouse.up();
        await expect
          .poll(async () => (await drawnBox(page)).top)
          .toBeGreaterThan(rest.top - 0.01);
      });

      test(`${who}: the phone is the head`, async ({ page }) => {
        await open(page, "b", who);
        await holdPhone(page, 10, 60);
        const hold = page.locator("#hold");
        await expect(hold).toBeVisible();
        const rest = await expectInside(page);
        await hold.hover();
        await page.mouse.down();
        await expect(hold).toContainText("Now move the phone");
        // To the person's left: the figure looks to its own left, which is
        // the right of who stands before it.
        await holdPhone(page, 80, 60);
        await expect
          .poll(async () => (await drawnBox(page)).head)
          .toBeGreaterThan(rest.head + 0.03);
        await expectInside(page);
        await page.mouse.up();
      });

      test(`${who}: the small play, from the front and the side`, async ({
        page,
      }) => {
        await open(page, "c", who);
        await expectInside(page);
        const x = viewport.width / 2;
        await page.mouse.move(x, 400);
        await page.mouse.down();
        await page.mouse.move(x + viewport.width / 2, 400, { steps: 4 });
        await page.mouse.up();
        await expect(page.locator("#hint")).toBeHidden();
        await expectInside(page);
      });
    }

    // Why: it is opened on a phone to be looked at, with nothing to tap first;
    // and what is compared has to be the same moment of the same figure.
    test("opens in the play with skeletons, and one switch draws it as today", async ({
      page,
    }) => {
      await page.addInitScript(framesByHand);
      await page.goto("/character-try-out.html");
      await page.evaluate(saveCharacter);
      await page.goto("/character-try-out.html?play=skeleton");
      const [today, skeleton] = ["Today", "Skeleton"].map((name) =>
        page.getByRole("button", { name, exact: true }),
      );
      await expect(skeleton).toHaveAttribute("aria-pressed", "true");
      const hint = page.locator("#hint");
      await expect
        .poll(
          async () => {
            for (let n = 0; n < 10; n++) await frame(page, 16);
            return hint.textContent();
          },
          { timeout: 25_000, intervals: [0] },
        )
        .toContain("Drag");
      await expect(page.locator("button:visible")).toHaveCount(2);
      // As it walks across.
      for (let n = 0; n < 135; n++) await frame(page, 100);
      const bent = await frame(page, 0);
      await today.click();
      const now = await frame(page, 0);
      await skeleton.click();
      expect(await frame(page, 0)).toBe(bent);
      expect(now).not.toBe(bent);
      await expect(page).toHaveURL(/play=skeleton/);
      await page.mouse.move(180, 300);
      await page.mouse.down();
      await page.mouse.move(300, 300, { steps: 4 });
      await page.mouse.up();
      expect(await frame(page, 0)).not.toBe(bent);
      await expect(hint).toBeHidden();
      // Nothing of the footer is there, unless it has something to say.
      await expect(page.locator("#try-out footer")).toBeHidden();
      await page.goto("/character-try-out.html?play=skeleton&character=gone");
      await expect(page.locator("#note")).toBeVisible();
      await expect(page.locator("#who")).toBeHidden();
    });

    test("has targets for a thumb, and says when there is no sensor", async ({
      page,
    }) => {
      await open(page, "b", KING);
      // Chromium could be asked, and says no without a person.
      const hold = page.locator("#hold");
      await expect(async () => {
        if (await hold.isVisible()) await hold.click();
        await expect(page.locator("#hint")).toContainText("finger", {
          timeout: 500,
        });
      }).toPass();
      for (const target of await page.locator("button:visible").all()) {
        const box = await target.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(48);
        expect(box?.height).toBeGreaterThanOrEqual(48);
      }
    });
  });
}
