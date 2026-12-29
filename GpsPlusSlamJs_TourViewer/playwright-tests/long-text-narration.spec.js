// @ts-check
import { expect, test } from "@playwright/test";

/** The check page's voice credit (`CHECK_VOICE_CREDIT` in
 *  `src/checks/long-text-check.ts`). */
const CHECK_VOICE_CREDIT =
  "Demo narration: a generated tone pattern standing in for a recorded voice";

/**
 * Why these tests matter: a narrated text is read along in two places,
 * the reading sheet and the narration box, and both are driven by a
 * timing file checked against the text it was made for. In a real
 * browser (the Custom Highlight API, layout, the frame loop) these pin
 * through the check page `check.html?view=long-text&voice=...`:
 * - the sheet marks the sentence and the word the voice is at, and moves
 *   with it;
 * - a stale timing gives plain text with the voice, and says nothing about
 *   it to the visitor;
 * - a timing is read only when its text opens, and once;
 * - the narration box lands where the scroll box prototype put it
 *   (`public/prototypes/hud-calm-r5-1-scroll-box/`, its `.nbox` CSS
 *   numbers, copied here, not from the code under test), with its gaps,
 *   at a phone upright, a phone sideways and a desktop; the speaker's
 *   name starts the first line, the synthetic voice's disclosure and its
 *   credit right after it, then the first words; the scrollbar's thumb
 *   sits where the scroll is; and it lights the voice's word.
 * The page's clock stands still until moved (no sound plays), so what is
 * pinned is the read-along against a known time, not the audio itself.
 */

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "phone sideways", width: 844, height: 390 },
  { name: "desktop", width: 1440, height: 900 },
];

async function open(page, query, viewport = VIEWPORTS[0]) {
  const errors = /** @type {string[]} */ ([]);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });
  // `query` starts with "?"; its keys follow the view's own.
  await page.goto(`/check.html?view=long-text&${query.slice(1)}`);
  await page.waitForFunction(() => window.__longTextCheck?.voice() != null);
  return errors;
}

async function voice(page) {
  const v = await page.evaluate(() => window.__longTextCheck?.voice());
  if (v === undefined || v === null) throw new Error("no voice on the page");
  return v;
}

async function sheet(page) {
  const s = await page.evaluate(() => window.__longTextCheck?.state().sheet);
  if (s === undefined) throw new Error("no check page");
  return s;
}

/** The segment the demo position is in, and the one a sentence later. */
async function demo(page) {
  return page.evaluate(() => {
    const check = window.__longTextCheck;
    if (check === undefined) throw new Error("no check page");
    const k = check.segments.findIndex((s) => s.startMs === check.demoMs - 60);
    return { k, ms: check.demoMs, segments: check.segments };
  });
}

function near(actual, want, slack = 1.5) {
  expect(
    Math.abs(actual - want),
    `${String(actual)} vs ${String(want)}`,
  ).toBeLessThan(slack);
}

test("a narrated text reads along in the sheet: the sentence and the word the voice is at", async ({
  page,
}) => {
  const errors = await open(page, "?voice=timed");
  await page.waitForFunction(
    () => window.__longTextCheck?.state().sheet.mode === "live",
  );
  const { k, ms, segments } = await demo(page);
  expect(k).toBeGreaterThan(6);
  await page.evaluate((at) => window.__longTextCheck?.at(at), ms);
  let s = await sheet(page);
  // The prototype's demo: the third sentence, its seventh word.
  expect(s.sentence).toBe(2);
  expect((await voice(page)).wordText).toBe(segments[k].text);
  const sentenceBox = await page.evaluate(() =>
    window.__longTextCheck?.voiceRect(),
  );
  const wordBox = await page.evaluate(() => window.__longTextCheck?.wordRect());
  expect(sentenceBox).not.toBeNull();
  expect(wordBox).not.toBeNull();
  // The voice moves on: the word follows it, then the sentence.
  await page.evaluate(
    (at) => window.__longTextCheck?.at(at),
    segments[k + 1].startMs + 10,
  );
  expect((await voice(page)).wordText).toBe(segments[k + 1].text);
  const sentences = await page.evaluate(
    () => window.__longTextCheck?.state().sheet.sentences,
  );
  expect(sentences).toBeGreaterThan(4);
  const later = segments.findLast((seg) => seg.startMs < ms + 20_000);
  await page.evaluate((at) => window.__longTextCheck?.at(at), later.startMs);
  s = await sheet(page);
  expect(s.sentence).toBeGreaterThan(2);
  expect((await voice(page)).wordText).toBe(later.text);
  // The voice's controls, and no reading-mark readout of the silent sheet.
  await expect(page.getByTestId("long-text-play")).toBeVisible();
  await expect(page.getByTestId("long-text-back")).toBeVisible();
  await expect(page.getByTestId("long-text-position")).toBeHidden();
  await expect(page.getByTestId("long-text-credit")).toContainText(
    "Synthetic voice",
  );
  expect(errors).toEqual([]);
});

test("a stale track shows plain text with the voice, and no notice", async ({
  page,
}) => {
  const errors = await open(page, "?voice=stale");
  await page.waitForFunction(
    () => window.__longTextCheck?.voice()?.verdict === "stale",
  );
  const s = await sheet(page);
  expect(s.mode).toBe("plain");
  expect(s.marked).toBe(false);
  expect(s.word).toBeNull();
  expect(await page.evaluate(() => window.__longTextCheck?.voiceRect())).toBe(
    null,
  );
  expect(await page.evaluate(() => window.__longTextCheck?.markRect())).toBe(
    null,
  );
  // The voice still plays.
  await expect(page.getByTestId("long-text-play")).toBeVisible();
  // Nothing on the page tells the visitor the read-along is off.
  const said = await page.locator("body").innerText();
  expect(said).not.toMatch(
    /stale|timing|read-along|may differ|captions are off/iu,
  );
  // The reason goes where the app sends it (the console), not on screen.
  expect((await voice(page)).warnings.join(" ")).toMatch(/text changed/u);
  expect(errors).toEqual([]);
});

test("a timing is read only when its text opens, and once", async ({
  page,
}) => {
  const errors = await open(page, "?voice=timed&open=0");
  let v = await voice(page);
  expect(v.timingReads).toBe(0);
  expect(v.verdict).toBe("unread");
  await page.evaluate(() => window.__longTextCheck?.show());
  await page.waitForFunction(
    () => window.__longTextCheck?.state().sheet.mode === "live",
  );
  expect((await voice(page)).timingReads).toBe(1);
  await page.getByTestId("long-text-close").click();
  await page.evaluate(() => window.__longTextCheck?.show());
  await page.waitForFunction(
    () => window.__longTextCheck?.state().sheet.mode === "live",
  );
  v = await voice(page);
  expect(v.timingReads).toBe(1);
  expect(v.verdict).toBe("live");
  expect(errors).toEqual([]);
});

/** The scroll box prototype's `.nbox` at each viewport, for a text
 *  longer than three lines: as wide as it may be (80 % of the width, at
 *  most 720 px), centred, 18 px over the bottom (10 px on a phone
 *  sideways), padding 9 / 10 / 11 / 14 inside a 1 px border, a window of
 *  three 22 px lines, a 3 px scrollbar at its right edge. */
function expectedBox(viewport) {
  const { width, height } = viewport;
  const w = Math.min(0.8 * width, 720);
  const sideways = width > height && height <= 520;
  return {
    left: (width - w) / 2,
    right: (width + w) / 2,
    bottom: height - (sideways ? 10 : 18),
    pad: { top: 9, right: 10, bottom: 11, left: 14 },
    rows: 3,
    lineHeight: 22,
    bar: 3,
  };
}

for (const viewport of VIEWPORTS) {
  test(`the narration box lands where the prototype put it, with its gaps, the name on the first line, and lights the word (${viewport.name})`, async ({
    page,
  }) => {
    const errors = await open(page, "?voice=timed&look=captions", viewport);
    await page.waitForFunction(
      () => window.__longTextCheck?.voice()?.captions?.shown === true,
    );
    // The box fades in: measure it where it comes to rest (the name's
    // breathing while the voice plays never finishes, and moves nothing).
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (a) =>
            a.playState === "finished" ||
            a.effect?.getTiming().iterations === Infinity,
        ),
    );
    const { k, segments } = await demo(page);
    const v = await voice(page);
    const p = v.captionParts;
    const want = expectedBox(viewport);
    for (const name of [
      "box",
      "win",
      "col",
      "who",
      "disc",
      "firstWord",
      "sbar",
      "thumb",
    ]) {
      if (p[name] === null) throw new Error(`the box's ${name} is not drawn`);
    }
    near(p.box.left, want.left);
    near(p.box.right, want.right);
    near(p.box.bottom, want.bottom);
    // The window inside the padding and the 1 px border, three lines high.
    near(p.win.top - p.box.top, 1 + want.pad.top);
    near(p.win.left - p.box.left, 1 + want.pad.left);
    near(p.box.right - p.win.right, 1 + want.pad.right);
    near(p.box.bottom - p.win.bottom, 1 + want.pad.bottom);
    near(p.win.bottom - p.win.top, want.rows * want.lineHeight);
    expect(v.captions?.rows).toBe(want.rows);
    expect(v.captions?.lines).toBeGreaterThan(want.rows);
    // The scrollbar at the window's right edge, 2 px in from top and bottom.
    near(p.sbar.right, p.win.right);
    near(p.sbar.right - p.sbar.left, want.bar);
    near(p.sbar.top - p.win.top, 2);
    near(p.win.bottom - p.sbar.bottom, 2);
    // The thumb: its share of the 62 px track is the share of the lines
    // shown (never under 14 px), its place the share scrolled.
    const lines = v.captions?.lines ?? 0;
    const track = want.rows * want.lineHeight - 4;
    const thumbH = Math.max(14, (track * want.rows) / lines);
    const scrolled = Math.min(
      1,
      Math.max(0, (v.captions?.scroll ?? 0) / (lines - want.rows)),
    );
    near(p.thumb.bottom - p.thumb.top, thumbH);
    near(p.thumb.top - p.sbar.top, scrolled * (track - thumbH));
    // The intended differences from the prototype: the speaker's name is
    // not a line of its own but starts the words, on their first line,
    // and the synthetic voice's disclosure and credit follow it there.
    near(p.who.left, p.col.left);
    // The disclosure is smaller type on the name's baseline, so its box
    // starts lower: "the same line" is within half a line height.
    const sameLine = (a, b) => Math.abs(a - b) < want.lineHeight / 2;
    expect(sameLine(p.disc.top, p.who.top)).toBe(true);
    await expect(page.getByTestId("narration-box-who")).toHaveText("Narrator");
    await expect(page.getByTestId("narration-box-disclosure")).toHaveText(
      ` · synthetic voice · ${CHECK_VOICE_CREDIT}`,
    );
    // The first words run on right after it: on the disclosure's last
    // line, or at the start of the next one when they do not fit there.
    const discEnd = await page
      .getByTestId("narration-box-disclosure")
      .evaluate((el) => {
        const r = [...el.getClientRects()].at(-1);
        return r === undefined ? null : { top: r.top, right: r.right };
      });
    if (discEnd === null) throw new Error("the disclosure has no box");
    // Where the browser put every part, line by line.
    const laid = await page.getByTestId("narration-box").evaluate((box) => {
      const top = (el) => el.getBoundingClientRect().top;
      const who = box.querySelector(".nb-col .nb-who");
      const disc = box.querySelector(".nb-col .nb-disc");
      const rects = disc === null ? [] : [...disc.getClientRects()];
      return {
        who: who === null ? null : top(who),
        discFirstLeft: rects[0]?.left ?? null,
        discTops: rects.map((r) => r.top),
        wordTops: [...box.querySelectorAll(".nb-col .nb-w")].map(top),
      };
    });
    if (laid.who === null || laid.discFirstLeft === null) {
      throw new Error("the name or the disclosure has no box");
    }
    // The disclosure starts right after the name, on its line.
    expect(laid.discFirstLeft).toBeGreaterThanOrEqual(p.who.right - 0.5);
    // Every word sits on the 22 px grid the scroll moves by: smaller type
    // on the first line must not make it taller.
    for (const wordTop of laid.wordTops) {
      const off = (wordTop - laid.who) / want.lineHeight;
      near(off * want.lineHeight, Math.round(off) * want.lineHeight, 1);
    }
    // The box counts every line, the ones only the name and its
    // disclosure take too, so the last line can scroll into view.
    const lineOf = (top) => Math.round((top - laid.who) / want.lineHeight);
    const drawnLines = new Set(
      [laid.who, ...laid.discTops, ...laid.wordTops].map(lineOf),
    ).size;
    expect(v.captions?.lines).toBe(drawnLines);
    if (sameLine(p.firstWord.top, discEnd.top)) {
      expect(p.firstWord.left).toBeGreaterThanOrEqual(discEnd.right - 0.5);
    } else {
      near(p.firstWord.top, discEnd.top + want.lineHeight, want.lineHeight / 2);
      near(p.firstWord.left, p.col.left);
    }
    // The demo's word is lit, and follows the voice.
    expect(v.captions?.word).toBe(segments[k].text);
    await page.evaluate(
      (at) => window.__longTextCheck?.at(at),
      segments[k + 1].startMs + 10,
    );
    expect((await voice(page)).captions?.word).toBe(segments[k + 1].text);
    // At the start of the voice the box opens on the name and its
    // disclosure, even when a long credit puts the first words lower.
    await page.evaluate(() => window.__longTextCheck?.at(0));
    await page.waitForFunction(
      () => window.__longTextCheck?.voice()?.captions?.scroll === 0,
    );
    const opening = await voice(page);
    if (opening.captionParts.who === null) throw new Error("no name drawn");
    expect(opening.captionParts.who.top).toBeGreaterThanOrEqual(
      opening.captionParts.win.top - 0.5,
    );
    expect(errors).toEqual([]);
  });
}

test("a narrated text with a stale track shows no box", async ({ page }) => {
  const errors = await open(page, "?voice=stale&look=captions");
  await page.waitForFunction(
    () => window.__longTextCheck?.voice()?.verdict === "stale",
  );
  expect((await voice(page)).captions?.shown).toBe(false);
  await expect(page.getByTestId("narration-box")).toHaveClass(/nb-off/u);
  expect(errors).toEqual([]);
});

/**
 * Why these tests matter: the read line (the line holding the lit word,
 * or the first word before any is lit) must never leave the box's window
 * while the words are dragged, and the voice must go on from a line the
 * visitor can see. Two ways once carried it out: a press at either end
 * (the read line already at the window's edge, so a drag back from the
 * end or ahead from the start moved it out before the voice left it), and
 * a drag far past either end (the words stretched 0.3 of the finger
 * without limit while the voice stopped at the end).
 * Each drag is a real one: past the tap slop the box must be scrubbing,
 * and after the release the voice must have moved the drag's way; a drag
 * past an end must reach it (the voice at its end or start, the words
 * stretched past the last line), so the layout cannot quietly drop it.
 * Seated a few lines from an end, so a finger that stays on the screen
 * gets there at every viewport. Sampled after every move and every frame
 * of the settle, for touch and mouse, 12 px a move (60 px fast) and one
 * case at 3 px. Tolerance: 1 px, sub-pixel layout only (a word that left
 * the window by a line is 22 px out).
 */
const IN_VIEW_SLACK_PX = 1;

/** Where the read line and the voice's line are against the window, once in
 *  each of `frames` frames, or until the words have come to rest. The page
 *  reads itself: a question from outside takes longer than a frame. */
async function readLines(page, frames) {
  return page.evaluate(
    async ({ slack, frames }) => {
      const read = () => {
        // A missing page hook or box throws here, and fails the test.
        const check = window.__longTextCheck;
        const box = document.querySelector('[data-testid="narration-box"]');
        const win = box.querySelector(".nb-win").getBoundingClientRect();
        const words = [...box.querySelectorAll(".nb-col .nb-w")];
        const lit = box.querySelectorAll(".nb-col .nb-w.nb-on");
        const line = lit.length > 0 ? lit[lit.length - 1] : words[0];
        const v = check.voice();
        const now = v.nowMs;
        const k = check.segments.findLastIndex((s) => s.startMs <= now - 0.001);
        const spoken = words[Math.max(0, k)];
        const at = (el) => {
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            inside: r.top >= win.top - slack && r.bottom <= win.bottom + slack,
          };
        };
        return {
          read: at(line),
          spoken: at(spoken),
          win: { top: Math.round(win.top), bottom: Math.round(win.bottom) },
          words: words.length,
          segments: check.segments.length,
          scroll: v.captions.scroll,
          scrubbing: v.captions.scrubbing,
          lines: v.captions.lines,
          rows: v.captions.rows,
          nowMs: now,
        };
      };
      const seen = [];
      while (seen.length < frames) {
        await new Promise((done) => requestAnimationFrame(done));
        seen.push(read());
        if (seen.length > 1 && seen.at(-1).scroll === seen.at(-2).scroll) break;
      }
      return seen;
    },
    { slack: IN_VIEW_SLACK_PX, frames },
  );
}

/** The same in the next frame. */
const readLine = async (page) => (await readLines(page, 1))[0];

function expectRead(m, where) {
  expect(
    m.read.inside,
    `${where}: read "${m.read.text}" ${m.read.top}-${m.read.bottom} against the window ${m.win.top}-${m.win.bottom}, scroll ${m.scroll}`,
  ).toBe(true);
}

/** After a release: every frame of the settle keeps the read line in
 *  view (unless `eachFrame` is false), and the voice goes on from a line
 *  in view. */
async function expectSettled(page, where, eachFrame = true) {
  const seen = await readLines(page, 240);
  if (eachFrame) for (const m of seen) expectRead(m, `${where}, settling`);
  const m = seen.at(-1);
  expectRead(m, `${where}, settled`);
  expect(
    m.spoken.inside,
    `${where}: the voice at ${m.nowMs} ms is on "${m.spoken.text}" ${m.spoken.top}-${m.spoken.bottom}, the window ${m.win.top}-${m.win.bottom}`,
  ).toBe(true);
}

/** Puts the voice at `ms` and waits for the box to come to rest there
 *  (a jump of the voice, not a scroll: the box eases after it). */
async function seat(page, ms) {
  await page.evaluate((at) => window.__longTextCheck?.at(at), ms);
  await expectSettled(page, `seated at ${ms} ms`, false);
}

async function winCentre(page) {
  const v = await voice(page);
  const win = v.captionParts.win;
  return { x: (win.left + win.right) / 2, y: (win.top + win.bottom) / 2 };
}

/** The voice time of the first word on line `line` (of the box's
 *  lines, the name's line 0), 1 ms into it so that word is lit. */
async function lineStartMs(page, line) {
  return page.evaluate((want) => {
    const check = window.__longTextCheck;
    const box = document.querySelector('[data-testid="narration-box"]');
    const who = box.querySelector(".nb-col .nb-who").getBoundingClientRect();
    const words = [...box.querySelectorAll(".nb-col .nb-w")];
    const k = words.findIndex(
      (w) => Math.round((w.getBoundingClientRect().top - who.top) / 22) >= want,
    );
    return check.segments[Math.max(0, k)].startMs + 1;
  }, line);
}

/** The line of the first word (after the name and its disclosure). */
async function firstWordLine(page) {
  return page.evaluate(() => {
    const box = document.querySelector('[data-testid="narration-box"]');
    const who = box.querySelector(".nb-col .nb-who").getBoundingClientRect();
    const w = box.querySelector(".nb-col .nb-w").getBoundingClientRect();
    return Math.round((w.top - who.top) / 22);
  });
}

/** The drags every input makes: [name, seat, dy (px, up < 0), px a move,
 *  passes an end]. A seat is "nearEnd" (3 lines before the last),
 *  "nearStart" (the line after the first word's), "end" or "start". */
const DRAGS = [
  ["ahead past the end", "nearEnd", -220, 12, "end"],
  ["fast, ahead past the end", "nearEnd", -220, 60, "end"],
  ["back past the start", "nearStart", 120, 12, "start"],
  ["fast, back past the start", "nearStart", 120, 60, "start"],
  ["slow, back from the end", "end", 120, 3, null],
  ["fast, back from the end", "end", 120, 60, null],
  ["ahead from the start", "start", -120, 12, null],
  ["fast, ahead from the start", "start", -120, 60, null],
];

async function seatMs(page, seat, total) {
  const lines = (await voice(page)).captions.lines;
  if (seat === "end") return total;
  if (seat === "start") return 0;
  if (seat === "nearEnd") return lineStartMs(page, lines - 3);
  return lineStartMs(page, (await firstWordLine(page)) + 1);
}

/** Drags by `reach` px from (x, y) in moves of about `step` px,
 *  checking the read line after each, and releases. Returns the scroll
 *  furthest the drag's way. */
async function drag(page, input, cdp, { x, y, reach, step, where }) {
  const touch = (type, ty) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: ty }],
    });
  if (input === "touch") await touch("touchStart", y);
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  const steps = Math.max(1, Math.round(Math.abs(reach) / step));
  const way = reach < 0 ? Math.max : Math.min;
  let furthest = reach < 0 ? -Infinity : Infinity;
  for (let i = 1; i <= steps; i += 1) {
    const ny = y + (reach * i) / steps;
    if (input === "touch") await touch("touchMove", ny);
    else await page.mouse.move(x, ny);
    const m = await readLine(page);
    const at = `${where}, ${String(Math.round(ny - y))} px`;
    expectRead(m, at);
    // Past the tap slop (8 px) the box scrubs: a drag that died (a
    // cancelled pointer, a lost capture) fails here.
    if (Math.abs(ny - y) > 10) expect(m.scrubbing, at).toBe(true);
    furthest = way(furthest, m.scroll);
  }
  if (input === "touch") await touch("touchEnd", y + reach);
  else await page.mouse.up();
  return furthest;
}

for (const viewport of VIEWPORTS) {
  // A finger on the phones and the mouse on the desktop: each width of the
  // box and each input once. What the browser does with a finger or a mouse
  // does not depend on the width, and the box hears the same events of both.
  for (const input of [viewport.name === "desktop" ? "mouse" : "touch"]) {
    test(`a ${input} drag keeps the read line in the narration box, slow or fast, past either end (${viewport.name}) @pr`, async ({
      browser,
    }) => {
      // Eight drags of about 90 moves in all, each move and each frame of
      // the eight settles a round trip to the page.
      test.setTimeout(60_000);
      const context = await browser.newContext({
        baseURL: test.info().project.use.baseURL,
        viewport: { width: viewport.width, height: viewport.height },
        hasTouch: input === "touch",
        isMobile: input === "touch",
      });
      const page = await context.newPage();
      const errors = await open(page, "?voice=timed&look=captions", viewport);
      await page.waitForFunction(
        () => window.__longTextCheck?.voice()?.captions?.shown === true,
      );
      const { firstMs, endMs } = await page.evaluate(() => ({
        firstMs: window.__longTextCheck?.segments[0]?.startMs ?? 0,
        endMs: window.__longTextCheck?.segments.at(-1)?.endMs ?? 0,
      }));
      const first = await readLine(page);
      expect(first.words).toBe(first.segments);
      const cdp = input === "touch" ? await context.newCDPSession(page) : null;
      for (const [name, from, dy, step, passes] of DRAGS) {
        const where = `${input} ${name}`;
        const seated = await seatMs(page, from, endMs);
        await seat(page, seated);
        const { x, y } = await winCentre(page);
        // Both stay on the screen: a mouse that leaves the page reaches
        // the box only as the browser routes it.
        const reach = Math.max(2 - y, Math.min(dy, viewport.height - 2 - y));
        const furthest = await drag(page, input, cdp, {
          x,
          y,
          reach,
          step,
          where,
        });
        const after = await voice(page);
        expect(after.captions?.scrubbing, where).toBe(false);
        // The voice moved the drag's way (no seat is at the end it goes to).
        if (dy < 0) expect(after.nowMs, where).toBeGreaterThan(seated);
        else expect(after.nowMs, where).toBeLessThan(seated);
        // A drag past an end got there: the voice at it (and past the
        // end, the words stretched past the last line).
        if (passes === "end") {
          expect(after.nowMs, where).toBeGreaterThanOrEqual(endMs);
          const top = after.captions.lines - after.captions.rows;
          expect(furthest, `${where}: past the last line`).toBeGreaterThan(top);
        } else if (passes === "start") {
          // The words may not stretch above the first line here: with the
          // name and disclosure on lines of their own the first word's line
          // would leave the window, so the voice shows it got there.
          expect(after.nowMs, where).toBeLessThanOrEqual(firstMs);
        } else if (dy > 0) {
          // A drag back from the end stops short of the start: a tap that
          // sent the voice to its start would pass the direction check.
          expect(after.nowMs, where).toBeGreaterThan(firstMs);
        } else {
          expect(after.nowMs, where).toBeLessThan(endMs);
        }
        await expectSettled(page, where);
      }
      expect(errors).toEqual([]);
      await context.close();
    });
  }

  test(`the arrow keys keep the read line in the narration box (${viewport.name}) @pr`, async ({
    page,
  }) => {
    const errors = await open(page, "?voice=timed&look=captions", viewport);
    await page.waitForFunction(
      () => window.__longTextCheck?.voice()?.captions?.shown === true,
    );
    const demoMs = await page.evaluate(() => window.__longTextCheck?.demoMs);
    await seat(page, demoMs ?? 0);
    const box = page.getByTestId("narration-box");
    await box.focus();
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"]) {
      await page.keyboard.press(key);
      await expectSettled(page, key);
    }
    expect(errors).toEqual([]);
  });
}
