// @ts-check
// The sheets that the specs bring to the character maker, drawn here and not by
// the code under test, and the short ways to a saved character: through the
// maker, and straight into the library.
import { expect } from "@playwright/test";

/** Four outlined figures on near-white, the fourth pointing to the right,
 *  the mouths closed, half open, wide open, closed. Runs in the page; the
 *  PNG as base64. */
export function drawSheet() {
  const w = 1536;
  const h = 1024;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#fefefe";
  x.fillRect(0, 0, w, h);
  const H = 560;
  const foot = 880;
  for (const k of [0, 1, 2, 3]) {
    const cx = (k + 0.5) * (w / 4);
    x.lineWidth = 6;
    x.strokeStyle = "#221a14";
    x.fillStyle = "#d67a30";
    x.beginPath();
    x.ellipse(cx, foot - H * 0.33, H * 0.17, H * 0.33, 0, 0, Math.PI * 2);
    x.fill();
    x.stroke();
    x.beginPath();
    x.arc(cx, foot - H * 0.8, H * 0.15, 0, Math.PI * 2);
    x.fill();
    x.stroke();
    if (k === 3) {
      x.beginPath();
      x.rect(cx + H * 0.12, foot - H * 0.55, H * 0.2, H * 0.06);
      x.fill();
      x.stroke();
    }
    x.fillStyle = "#461616";
    x.fillRect(cx - 20, foot - H * 0.74, 40, k === 1 ? 10 : k === 2 ? 22 : 3);
  }
  return c.toDataURL("image/png").split(",")[1];
}

/** The same four figures above four more, with a staff on the left: from
 *  behind (the staff on the right), stepping, with the staff raised between
 *  the feet of the row above, and leaning back. `wrongHand` leaves the staff
 *  of the back where it is seen from the front. Runs in the page; the PNG as
 *  base64. */
export function drawTwoRows(wrongHand = false) {
  const w = 1536;
  const h = 1024;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.fillStyle = "#fefefe";
  x.fillRect(0, 0, w, h);
  const H = 420;
  x.lineWidth = 5;
  x.strokeStyle = "#221a14";
  for (let k = 0; k < 8; k++) {
    const cx = ((k % 4) + 0.5) * (w / 4);
    const foot = k < 4 ? 450 : 990;
    const isBack = k === 4;
    const lean = k === 7 ? -18 : 0;
    /** @param {string} fill @param {() => void} trace */
    const inked = (fill, trace) => {
      x.fillStyle = fill;
      x.beginPath();
      trace();
      x.fill();
      x.stroke();
    };
    const step = k === 5 ? 34 : 0;
    for (const side of [-1, 1]) {
      inked("#3d4f7a", () =>
        x.rect(cx + side * (26 + step) - 18, foot - H * 0.3, 36, H * 0.3),
      );
    }
    inked(isBack ? "#a8561c" : "#d67a30", () =>
      x.rect(cx - 62 + lean / 2, foot - H * 0.7, 124, H * 0.42),
    );
    inked(isBack ? "#5a3418" : "#f0c090", () =>
      x.arc(cx + lean, foot - H * 0.84, H * 0.16, 0, Math.PI * 2),
    );
    const side = isBack && !wrongHand ? 1 : -1;
    const up = k === 6 ? H * 0.55 : 0;
    inked("#d67a30", () =>
      x.rect(cx + side * 80 - 22, foot - H * 0.55 - up / 2, 44, 20 + up / 2),
    );
    inked("#8a6a3a", () =>
      x.rect(cx + side * 96 - 5, foot - H * 0.8 - up / 2, 10, H * 0.7),
    );
    if (k === 3) inked("#d67a30", () => x.rect(cx + 50, foot - 250, 90, 26));
    if (isBack) continue;
    x.fillStyle = "#221a14";
    for (const eye of [-22, 22]) {
      x.fillRect(cx + eye - 5 + lean, foot - H * 0.89, 10, 12);
    }
    x.fillStyle = "#461616";
    x.fillRect(cx - 18 + lean, foot - H * 0.79, 36, [3, 10, 22, 3][k] ?? 5);
  }
  return c.toDataURL("image/png").split(",")[1];
}

/** A square sheet of 4 x 4: the eight of a sheet of two rows, and below them
 *  strike, cast, guard, kneeling, sitting (with a loose knife before it) and
 *  three that lie, a loose knife in front of each. Transparent. Runs in the
 *  page; the PNG as base64. */
export function drawSixteen() {
  const cell = 512;
  const c = document.createElement("canvas");
  c.width = 4 * cell;
  c.height = 4 * cell;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.lineWidth = 5;
  x.strokeStyle = "#221a14";
  /** @param {string} fill @param {() => void} trace */
  const inked = (fill, trace) => {
    x.fillStyle = fill;
    x.beginPath();
    trace();
    x.fill();
    x.stroke();
  };
  /** A figure 400 high whose feet stand at 0. @param {number} k */
  const figure = (k) => {
    const isBack = k === 4;
    const step = k === 5 || k === 8 ? 34 : 0;
    for (const side of [-1, 1]) {
      inked("#3d4f7a", () => x.rect(side * (26 + step) - 18, -120, 36, 118));
    }
    inked(isBack ? "#a8561c" : "#d67a30", () => x.rect(-62, -285, 124, 170));
    inked(isBack ? "#5a3418" : "#f0c090", () =>
      x.arc(0, -340, 60, 0, Math.PI * 2),
    );
    if (isBack) return;
    x.fillStyle = "#221a14";
    for (const eye of [-22, 22]) x.fillRect(eye - 5, -360, 10, 12);
    x.fillStyle = "#461616";
    x.fillRect(-18, -318, 36, [3, 10, 22, 3][k] ?? 5);
  };
  /** @param {number} from @param {number} to @param {number} y */
  const knife = (from, to, y) =>
    inked("#8a6a3a", () => x.rect(from, y, to - from, 10));
  for (let k = 0; k < 16; k++) {
    x.save();
    x.translate(((k % 4) + 0.5) * cell, (Math.floor(k / 4) + 0.95) * cell);
    if (k < 11) figure(k);
    if (k === 3) inked("#d67a30", () => x.rect(50, -250, 90, 26));
    if (k === 6 || k === 9) inked("#d67a30", () => x.rect(64, -430, 26, 190));
    if (k === 7) inked("#b02020", () => x.rect(-40, -240, 80, 20));
    if (k === 8) knife(50, 235, -240);
    if (k === 10) inked("#d67a30", () => x.rect(50, -270, 70, 90));
    if (k === 11 || k === 12) {
      x.save();
      x.translate(0, k === 11 ? 0 : -30);
      x.scale(1, 0.65);
      figure(k);
      x.restore();
      if (k === 12) knife(-60, 80, -18);
    }
    if (k > 12) {
      x.save();
      x.translate(k === 14 ? -200 : 200, -100);
      x.rotate(k === 14 ? Math.PI / 2 : -Math.PI / 2);
      figure(k);
      x.restore();
      knife(-70, 90, -20);
    }
    x.restore();
  }
  return c.toDataURL("image/png").split(",")[1];
}

/**
 * Makes a character of the test's own four-pose sheet on the character maker,
 * which is a page of its own or shows in a frame over the editor, and gives it
 * its name.
 * @param {import("@playwright/test").Page | import("@playwright/test").FrameLocator} maker
 * @param {import("@playwright/test").Page} page
 * @param {string} name
 */
export async function makeCharacter(maker, page, name) {
  // A file that is there before the page listens is heard by nobody.
  await expect(maker.locator("#figure")).toHaveText(/\S/, { timeout: 60_000 });
  const b64 = await page.evaluate(drawSheet);
  await maker.locator("#file").setInputFiles({
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(b64, "base64"),
  });
  // The cut runs in a worker beside a software-drawn view. A cut that failed
  // says so in the status line, and that text is what the failure shows.
  const status = maker.locator("#status.bad:not([hidden])");
  await expect(
    maker.locator('#rename[aria-label="Give it a name"]:visible').or(status),
  ).toBeVisible({ timeout: 40_000 });
  await expect(status).toBeHidden();
  await maker.locator("#rename").click();
  await maker.locator("#name").fill(name);
  await maker.locator("#name").press("Enter");
  await expect(maker.locator("#figure")).toHaveText(name);
}

/**
 * Saves a made-up character straight into the library of this device, for
 * tests in which no maker can run. `page` is any page of the dev server.
 * @param {import("@playwright/test").Page} page @param {string} name
 */
export function keepCharacter(page, name) {
  return page.evaluate(async (called) => {
    const [{ createCharacterLibrary }, { opfsLibraryStore }] =
      await Promise.all([
        import(/* @vite-ignore */ "/src/characters/character-library.ts"),
        import(/* @vite-ignore */ "/src/characters/opfs-library-store.ts"),
      ]);
    /** @param {number} many */
    const drawn = (many) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [512 * many, 1024];
      const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
      for (let k = 0; k < many; k++) {
        x.fillStyle = "#3f8f86";
        x.fillRect(k * 512 + 146, 470, 220, 513);
        x.fillStyle = "#f0c090";
        x.fillRect(k * 512 + 166, 200, 180, 290);
        x.fillStyle = "#661111";
        x.fillRect(k * 512 + 216, 400, 80, [6, 24, 48, 6][k] ?? 6);
      }
      return new Promise((done) => c.toBlob(done));
    };
    const library = createCharacterLibrary(await opfsLibraryStore());
    await library.save({
      ...{ name: called, steady: false, describedAs: "" },
      ...{ frames: await drawn(4), image: await drawn(1) },
    });
  }, name);
}

/** A square sheet of 16 of a guard with arms and a sword. Strike, cast and
 *  guard stand as the first drawing does, with another face and small lines at
 *  the sword; `free` and `sword` turn an arm of theirs outwards, degrees. With
 *  `lunge` the strike is a lunge, the cast has both arms up and the guard the
 *  sword before the body. `isOut`: the sword of the cast reaches out of its
 *  cell. Transparent, or with `isPale` on white, and the light grey blade has
 *  no ink line: the first cut takes it for a shadow. Runs in the page; the PNG
 *  as base64.
 *  @param {{free?: number, sword?: number, lunge?: boolean, isOut?: boolean,
 *  isPale?: boolean, size?: number}} how */
export function drawGuardSheet(how = {}) {
  const cell = 512;
  const c = document.createElement("canvas");
  c.width = 4 * cell;
  c.height = 4 * cell;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  x.lineCap = x.lineJoin = "round";
  if (how.isPale) {
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
  }
  /** @param {string} fill @param {number} line @param {() => void} trace */
  const inked = (fill, line, trace) => {
    x.beginPath();
    trace();
    x.fillStyle = fill;
    x.fill();
    if (line === 0) return;
    x.lineWidth = line;
    x.strokeStyle = "#221a14";
    x.stroke();
  };
  /** @param {string} colour @param {number} wide
   *  @param {readonly (readonly number[])[]} points */
  const limb = (colour, wide, points) => {
    for (const [w, ink] of /** @type {const} */ ([
      [wide + 8, "#221a14"],
      [wide, colour],
    ])) {
      x.beginPath();
      points.forEach(([px, py], i) =>
        i === 0
          ? x.moveTo(/** @type {number} */ (px), /** @type {number} */ (py))
          : x.lineTo(/** @type {number} */ (px), /** @type {number} */ (py)),
      );
      x.lineWidth = w;
      x.strokeStyle = ink;
      x.stroke();
    }
  };
  /** An arm from its shoulder at 0, hanging outwards to the right.
   *  @param {boolean} hasSword @param {number} long */
  const arm = (hasSword, long = 130) => {
    if (hasSword) {
      inked("#c9d2dc", how.isPale ? 0 : 4, () => {
        x.moveTo(44, 108);
        x.lineTo(58, 100);
        x.lineTo(58 + long * 0.62, 100 + long * 0.78);
        x.lineTo(40 + long * 0.55, 108 + long * 0.72);
        x.closePath();
      });
      limb("#8a5a2a", 8, [
        [36, 122],
        [66, 96],
      ]);
    }
    limb("#a33b2e", 26, [
      [0, 0],
      [28, 50],
      [44, 96],
    ]);
    inked("#f0c090", 4, () => x.arc(48, 108, 15, 0, 7));
  };
  /** @param {number} side @param {number} turn @param {() => void} draw */
  const at = (side, turn, draw) => {
    x.save();
    x.translate(side * 52, -262);
    x.scale(side, 1);
    x.rotate((-turn * Math.PI) / 180);
    draw();
    x.restore();
  };
  /** @param {number} k @param {number} free @param {number} sword */
  const figure = (k, free = 0, sword = 0, legs = 0, long = 130) => {
    const isBack = k === 4;
    const hand = isBack ? 1 : -1;
    for (const side of [-1, 1]) {
      limb("#3d4f7a", 34, [
        [side * 26, -130],
        [side * (30 + legs / 2), -70],
        [side * (30 + legs), -22],
      ]);
      inked("#4a3524", 4, () =>
        x.ellipse(side * (36 + legs), -12, 26, 11, 0, 0, 7),
      );
    }
    inked(isBack ? "#7f2c22" : "#c4503f", 5, () => {
      x.moveTo(-60, -280);
      x.lineTo(60, -280);
      x.lineTo(54, -110);
      x.lineTo(-54, -110);
      x.closePath();
    });
    inked("#e8c15a", 4, () => x.rect(-56, -168, 112, 18));
    at(-hand, free, () => arm(false));
    at(hand, sword, () => arm(true, long));
    inked("#f0c090", 5, () => x.rect(-16, -300, 32, 24));
    inked(isBack ? "#5a3418" : "#f0c090", 5, () => x.arc(0, -340, 52, 0, 7));
    inked("#5a3418", 4, () => {
      x.arc(0, -346, 54, Math.PI, 0);
      x.quadraticCurveTo(0, isBack ? -290 : -372, -54, -346);
    });
    if (isBack) return;
    const isAct = k > 7 && k < 11;
    for (const eye of [-20, 20]) {
      inked("#221a14", 0, () => x.arc(eye, -336, 6, 0, 7));
      limb("#221a14", isAct ? 1 : 0.1, [
        [eye - 12, isAct && eye < 0 ? -360 : -352],
        [eye + 12, isAct && eye > 0 ? -360 : -352],
      ]);
    }
    const open = [3, 9, 17, 3][k] ?? (isAct ? 14 : 4);
    inked("#461616", 0, () => x.ellipse(0, -312, 16, open / 2 + 1, 0, 0, 7));
  };
  for (let k = 0; k < 16; k++) {
    x.save();
    x.translate(((k % 4) + 0.5) * cell, (Math.floor(k / 4) + 0.95) * cell);
    const isAct = k > 7 && k < 11;
    if (isAct && how.lunge !== true) {
      x.scale(how.size ?? 1, how.size ?? 1);
      figure(
        k,
        how.free ?? 0,
        how.sword ?? 0,
        0,
        how.isOut && k === 9 ? 330 : 130,
      );
      if (k === 8) {
        for (const n of [0, 1, 2]) {
          limb("#f7f0d0", 3, [
            [-168 - 8 * n, -120 + 26 * n],
            [-190 - 8 * n, -112 + 26 * n],
          ]);
        }
      }
    } else if (k === 8) figure(k, 60, 78, 62);
    else if (k === 9) figure(k, 125, 100);
    else if (k === 10) figure(k, 20, -62, 24);
    else if (k === 3) figure(k, 55);
    else if (k === 5) figure(k, 10, 0, 34);
    else if (k === 6) figure(k, 130);
    else if (k === 7) figure(k, 30, -20);
    else if (k === 11 || k === 12) {
      x.scale(1, k === 11 ? 0.7 : 0.62);
      figure(k, 0, 0, k === 12 ? 30 : 0);
    } else if (k > 12) {
      x.translate(k === 14 ? -200 : 200, -90);
      x.rotate(k === 14 ? Math.PI / 2 : -Math.PI / 2);
      x.scale(0.62, 1);
      figure(k);
    } else figure(k);
    x.restore();
  }
  return c.toDataURL("image/png").split(",")[1];
}
