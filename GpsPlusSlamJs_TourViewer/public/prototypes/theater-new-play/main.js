// The page: hears taps and fields, asks the store, draws the figures.
import { drawFigure, drawHead } from "./figure.js";
import { morph } from "./morph.js";
import { findHead } from "./outline.js";
import { HEIGHT as HEIGHT_PX, OUTLINES, paintOutline, WIDTH } from "./outlines.js";
import { backgroundOfPic, BUILT_IN, cutOut, drawingOf, EXAMPLES, hasMouths, isReady, nameOfPic, paintExample, readPicture, takeExample, talkOf } from "./pictures.js";
import * as P from "./play.js";
import { hear, hush, loudAt, sentenceSeconds } from "./speech.js";
import { createStore, firstState, topOf } from "./store.js";
import { cleanName, promptFor } from "./text.js";
import { answerNote, pageFrame, pageView, protoView, saysView, sheetView } from "./views.js";

const $ = (selector) => document.querySelector(selector);
const [proto, page, sheet, says, file] = ["#proto", "#page", "#sheet", "#says", "#file"].map($);
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");

// `?dir=text&start=handed` begins there.
const query = new URLSearchParams(location.search);
const pick = (name, all) => (all.includes(query.get(name)) ? query.get(name) : undefined);
const store = createStore(firstState(pick("dir", ["cast", "text"]), pick("start", ["nothing", "handed", "spoken"])));
const { dispatch, getState } = store;
const change = (run, told) => dispatch({ type: "play", run, says: told });
const say = (text, isBad) => dispatch({ type: "say", text, isBad });
/** The figure that is open, or undefined. */
const open = () => P.figureOf(getState().play, pageFrame(getState()).id);

/* ---- what the figures do just now: nobody else reads it ---- */

const NOD_S = 1;
/** Who speaks, since when, and for how long. "*" is everybody. */
const speaking = new Map();
const speak = (id, { seconds = sentenceSeconds(), nods = 0 } = {}) => speaking.set(id, { from: performance.now() / 1000, nods, seconds });
/** Two nods and a sentence: the proof that head and picture fit. */
const prove = (id) => speak(id, { nods: 2 });
let turned = 0;
let neckDrag = null;

function motionOf(id, now) {
  const s = speaking.get(id) ?? speaking.get("*");
  const sway = isCalm.matches ? 0 : now + Number(id.slice(1) || 0) * 1.7;
  if (!s) return { loud: 0, nod: 0, sway };
  const t = now - s.from;
  const nodding = s.nods * (NOD_S / 2);
  if (t > nodding + s.seconds) {
    speaking.delete(speaking.has(id) ? id : "*");
    return { loud: 0, nod: 0, sway };
  }
  return { loud: loudAt(t - nodding, s.seconds), nod: t < nodding ? Math.sin((t / NOD_S) * 2 * Math.PI) ** 2 : 0, sway };
}

/* ---- drawing ---- */

const FEET = 7;
const byId = (id) => P.figureOf(getState().play, id);
const JESTER = { id: "f0", name: "Jester", pic: { from: "builtin", id: "jester" }, back: null, neckAt: null };

/** Who is on a canvas. The comparison shows the open figure, or the jester. */
function figureOn(canvas) {
  const { figure, builtin, talk } = canvas.dataset;
  if (figure) return byId(figure);
  if (builtin) return { ...JESTER, name: "", pic: { from: "builtin", id: builtin } };
  const shown = getState().stack.findLast((s) => s.view === "figure");
  const mine = shown && byId(shown.id);
  if (!mine?.pic || backgroundOfPic(mine.pic).kind !== "none") return JESTER;
  return talk === "drawn" && !hasMouths(mine.pic) ? JESTER : mine;
}

function size(el, w, h) {
  el.style.width = `${Math.round(w)}px`;
  el.style.height = `${Math.round(h)}px`;
}

/** Gives each figure of a stage its size: all to one scale, as large as they
 *  fit side by side. */
function fit() {
  for (const stage of page.querySelectorAll(".stage")) {
    const canvases = [...stage.querySelectorAll("canvas")].map((canvas) => ({ canvas, figure: figureOn(canvas) })).filter((x) => x.figure);
    const all = canvases.map((x) => ({ ...x, d: drawingOf(x.figure), m: x.figure.heightM }));
    const box = getComputedStyle(stage);
    const wide = stage.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    const high = stage.clientHeight - parseFloat(box.paddingTop) - parseFloat(box.paddingBottom);
    if (all[0]?.canvas.dataset.mode === "talk") {
      for (const { canvas, d } of all) {
        const px = Math.min((high - stage.querySelector("figcaption").offsetHeight - 14) / 1.16, ((wide / 3) * 0.86 * d.height) / d.width);
        size(canvas, (px * d.width * 1.15) / d.height, px * 1.12 + FEET);
        canvas.dataset.px = px;
      }
      continue;
    }
    if (stage.dataset.fit !== "1") {
      const [{ canvas, d, m }] = all;
      const isBeside = stage.dataset.fit === "person";
      const tallest = isBeside ? Math.max(P.PERSON_M, m) : m;
      let px = (high / 1.14) * (m / tallest);
      px = Math.min(px, (wide * (isBeside ? 0.6 : 0.8) * d.height) / d.width);
      size(canvas, Math.max(60, (px * d.width * 1.2) / d.height), px * 1.12 + FEET);
      canvas.dataset.px = px;
      if (isBeside) size(stage.querySelector(".person"), ((px / m) * P.PERSON_M * 60) / 170, (px / m) * P.PERSON_M);
      placeNeck();
      continue;
    }
    const gap = 8;
    const label = all.length ? stage.querySelector(".one:not(.add)").offsetHeight - all[0].canvas.offsetHeight : 44;
    const room = wide - all.length * (gap + 4);
    const across = all.reduce((sum, { d, m }) => sum + (d.width / d.height) * m, 0);
    const highest = Math.max(...all.map(({ m }) => m), P.PERSON_M * 0.8);
    let k = Math.max(Math.min((high - label) / (highest * 1.14), room / Math.max(0.01, across)), 60 / highest);
    // A long name may be wider than its figure: then all get a little smaller.
    for (let tries = 0; tries < 6; tries++) {
      for (const { canvas, d, m } of all) {
        const px = m * k;
        size(canvas, Math.max(48, (px * d.width) / d.height + 4), px * 1.12 + FEET);
        canvas.dataset.px = px;
      }
      if (stage.scrollWidth <= stage.clientWidth || k * highest <= 60) break;
      k = Math.max(k * 0.93, 60 / highest);
    }
  }
}

function placeNeck() {
  const line = $("#neck");
  const canvas = page.querySelector('[data-mode="big"]');
  if (!line || !canvas) return;
  const { head, height } = drawingOf(open());
  const at = neckDrag ?? head.neck / height;
  const px = Number(canvas.dataset.px);
  const stage = line.parentElement.getBoundingClientRect();
  const foot = canvas.getBoundingClientRect().bottom - FEET - stage.top;
  line.style.top = `${foot - (1 - at) * px}px`;
  line.setAttribute("aria-valuenow", Math.round((1 - at) * 100));
}

let frames = 0;
/** The frame in which the last figure was made: that takes a moment. */
let madeIn = -1;
function draw(canvas, now) {
  const figure = figureOn(canvas);
  if (!figure) return;
  const { mode, talk } = canvas.dataset;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  if (!w || !h) return;
  const dpr = Math.min(2, devicePixelRatio);
  // Small heads wait their turn, one in a frame, so that a tap is answered.
  if (mode === "head" && !isReady(figure) && madeIn === frames) return;
  if (!isReady(figure)) madeIn = frames;
  const drawing = drawingOf(figure);
  if (mode === "head" && canvas.drawing === drawing && canvas.width === Math.round(w * dpr)) return;
  canvas.drawing = drawing;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  if (mode === "head") {
    drawHead(c, drawing, Math.min(w, h));
    return;
  }
  const px = Number(canvas.dataset.px);
  if (!px) return;
  const pose = motionOf(mode === "talk" ? "*" : figure.id, now);
  c.translate(w / 2, h - FEET);
  c.fillStyle = "rgb(0 0 0 / 30%)";
  c.beginPath();
  c.ellipse(0, 0, Math.min(w / 2, px * 0.2), 5, 0, 0, 7);
  c.fill();
  drawFigure(c, drawing, { px, ...pose, talk: talk ?? talkOf(figure), yaw: mode === "big" ? turned : 0 });
}

function everyFrame(ms) {
  const now = ms / 1000;
  frames++;
  for (const canvas of document.querySelectorAll("canvas[data-mode]")) draw(canvas, now);
  const frame = pageFrame(getState());
  const bubble = $("#bubble");
  if (bubble) bubble.hidden = !speaking.has(frame.id) || frame.tab === "head" || frame.tab === "height";
  // While the neck is put right the figure goes on nodding.
  if (frame.view === "figure" && frame.tab === "head" && neckDrag === null && !isCalm.matches && !speaking.has(frame.id) && frames % 150 === 0) {
    speak(frame.id, { seconds: 0, nods: 2 });
  }
  requestAnimationFrame(everyFrame);
}

/* ---- the page follows the store ---- */

/** What the page makes of the answer that is in the field. */
function drawAnswer() {
  const answer = $("#answer");
  if (!answer) return;
  $("#answer-note").textContent = answerNote(answer.value);
  $("#take-answer").disabled = !answer.value.trim();
}

let last = {};
let hushIn;
function render() {
  const state = getState();
  const frame = pageFrame(state);
  morph(proto, protoView(state));
  morph(page, pageView(state));
  const below = sheetView(state);
  if (below !== null) {
    morph(sheet, below);
    if (!sheet.open) sheet.showModal();
    if (last.top?.view !== topOf(state).view) sheet.scrollTop = 0;
    drawAnswer();
  } else if (sheet.open) sheet.close();
  morph(says, saysView(state));
  if (state.says !== last.says) {
    clearTimeout(hushIn);
    if (state.says) hushIn = setTimeout(() => dispatch({ type: "hush" }), 9000);
  }
  const lines = $("#lines");
  if (lines && last.frame?.view === "words" && state.play.rows.length > last.rows) {
    lines.querySelector(".line:last-of-type")?.scrollIntoView({ block: "end" });
  }
  if (last.frame?.view !== frame.view || last.frame?.id !== frame.id || last.frame?.tab !== frame.tab) {
    turned = 0;
    if (frame.view === "necks") showNecks();
  }
  last = { says: state.says, frame, top: topOf(state), rows: state.play.rows.length };
  for (const c of sheet.querySelectorAll("canvas[data-example]:not([data-done])")) {
    c.dataset.done = "1";
    c.getContext("2d").drawImage(paintExample(EXAMPLES.find((e) => e.id === c.dataset.example)), 0, 0);
  }
  fit();
  follow();
}

/** Every step deeper is one step in the browser's history, so that the
 *  phone's back gesture goes up here and does not leave the page. */
let depth = 0;
function follow() {
  const want = getState().stack.length - 1;
  while (depth < want) history.pushState({ depth: ++depth }, "");
  if (depth > want) {
    const by = want - depth;
    depth = want;
    history.go(by);
  }
}
history.replaceState({ depth: 0 }, "");
addEventListener("popstate", (e) => {
  const to = e.state?.depth ?? 0;
  if (to > depth) history.go(depth - to);
  else if (to < depth) {
    depth = to;
    dispatch({ type: "back", depth: to + 1 });
  }
});

function showNecks() {
  for (const box of page.querySelectorAll("[data-outline]")) {
    const o = OUTLINES.find(({ id }) => id === box.dataset.outline);
    const c = box.querySelector("canvas").getContext("2d", { willReadFrequently: true });
    paintOutline(c, o);
    const { neck, sure } = findHead(c.getImageData(0, 0, WIDTH, HEIGHT_PX));
    const isRight = neck >= o.neck[0] && neck <= o.neck[1];
    c.fillStyle = "rgb(138 183 244 / 45%)";
    c.fillRect(0, o.neck[0], WIDTH, o.neck[1] - o.neck[0]);
    c.fillStyle = isRight ? "#fff" : "#ef4444";
    c.fillRect(0, neck - 3, WIDTH, 6);
    box.querySelector("b").textContent = `${isRight ? "Right" : "Wrong"}${sure === "neck" ? "" : ", a guess"}`;
    box.classList.toggle("is-wrong", !isRight);
  }
}

/* ---- what a tap does ---- */

function choosePicture(pic) {
  const { id } = open();
  change((play) => {
    const f = P.figureOf(play, id);
    const known = pic.from === "builtin" && BUILT_IN.find((b) => b.id === pic.id);
    const name = f.name || (nameOfPic(pic) && P.freeName(play, nameOfPic(pic)));
    const heightM = known && f.heightM === P.PERSON_M ? known.heightM : f.heightM;
    return P.changeFigure(play, id, { pic, back: null, neckAt: null, name, heightM });
  });
  prove(id);
}

let fileFor = "front";
file.addEventListener("change", async () => {
  const [chosen] = file.files;
  file.value = "";
  if (!chosen || !open()) return;
  const { id } = open();
  say("Reading the picture ...");
  try {
    let pic = await readPicture(chosen);
    if (open()?.id !== id) return;
    dispatch({ type: "hush" });
    if (fileFor === "front") choosePicture(pic);
    else {
      if (backgroundOfPic(pic).kind === "plain") pic = cutOut(pic);
      if (backgroundOfPic(pic).kind !== "none") {
        say("There is something behind the figure in that picture. The back needs one that is cut out. The old back stays.", true);
        return;
      }
      change((play) => P.changeFigure(play, id, { back: pic }));
      turnRound();
    }
  } catch {
    say("This file could not be read as a picture. A PNG, JPEG or WebP works.", true);
  }
});

function turnRound() {
  const from = turned;
  const to = Math.cos(turned) > 0 ? Math.PI : 0;
  const start = performance.now();
  const step = (now) => {
    const k = isCalm.matches ? 1 : Math.min(1, (now - start) / 700);
    turned = from + (to - from) * k;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const linesOnly = (play) => play.rows.filter((r) => r.kind === "line");
function actFrom(line) {
  const all = linesOnly(getState().play);
  const at = Math.max(0, line ? all.findIndex((r) => r.id === line) : all.findIndex((r) => !r.take));
  dispatch({ type: "open", view: { view: "act", at } });
  sayLine(at);
}
function sayLine(at) {
  const line = linesOnly(getState().play)[at];
  speaking.clear();
  if (line) speak(line.who, { seconds: Math.min(6, 0.6 + line.words.length * 0.05) });
}

async function copyPrompt() {
  const { play, about } = getState();
  const prompt = promptFor({ names: play.figures.map((f) => f.name).filter(Boolean), about });
  try {
    await navigator.clipboard.writeText(prompt);
    if (topOf(getState()).view === "ask") dispatch({ type: "turn", to: { copied: true, failed: false } });
  } catch {
    if (topOf(getState()).view !== "ask") return;
    dispatch({ type: "turn", to: { failed: true } });
    getSelection().selectAllChildren($("#prompt"));
  }
}

const back = () => dispatch({ type: "back" });
const line = () => topOf(getState()).id;
const DO = {
  back,
  act: () => actFrom(),
  undo: () => dispatch({ type: "undo" }),
  hush: () => dispatch({ type: "hush" }),
  dir: (dir) => dispatch({ type: "dir", dir }),
  start: (start) => dispatch({ type: "start", start }),
  open: (view) => dispatch({ type: "open", view: { view } }),
  newFigure: () => dispatch({ type: "newFigure" }),
  figure(id) {
    dispatch({ type: "select", id });
    dispatch({ type: "open", view: { view: "figure", id, tab: "picture" } });
    prove(id);
  },
  next: (id) => dispatch({ type: "turn", to: { id, tab: "picture" } }),
  select: (id) => dispatch({ type: "select", id }),
  writing: (is) => dispatch({ type: "writing", is: is === "1" }),
  line: (id) => dispatch({ type: "open", view: { view: "line", id } }),
  tab(tab) {
    dispatch({ type: "turn", to: { tab } });
    if (tab === "head") speak(open().id, { seconds: 0, nods: 2 });
    if (tab === "back") turnRound();
  },
  speak() {
    prove(open().id);
    setTimeout(hear, NOD_S * 1000);
  },
  hear() {
    speaking.clear();
    speak("*");
    hear();
  },
  hearLine: () => hear(),
  file(which) {
    fileFor = which;
    file.click();
  },
  builtin: (id) => choosePicture({ from: "builtin", id }),
  example(id) {
    back();
    choosePicture(takeExample(id));
  },
  noPicture() {
    const { id } = open();
    change((play) => P.changeFigure(play, id, { pic: null, back: null, neckAt: null }));
    prove(id);
  },
  cutOut: () => choosePicture(cutOut(open().pic)),
  neck: () => setNeck(null),
  talk(talk) {
    const { id } = open();
    change((play) => P.changeFigure(play, id, { talk }));
    speak(id);
  },
  "back-made": () => change((play) => P.changeFigure(play, open().id, { back: null })),
  removeFigure() {
    const f = open();
    const n = P.linesOf(getState().play, f.id).length;
    back();
    change((play) => P.removeFigure(play, f.id), `${f.name || "The figure"} left.${n ? ` ${n === 1 ? "The line stays" : `The ${n} lines stay`} in the text.` : ""}`);
  },
  give: (who) => change((play) => P.giveLine(play, line(), who)),
  removeLine() {
    const id = line();
    back();
    change((play) => P.removeLine(play, id), "The line is gone.");
  },
  keepVoice: () => change((play) => P.keepVoice(play, line())),
  oldWords() {
    const id = line();
    change((play) => P.changeLine(play, id, { words: play.rows.find((r) => r.id === id).take.words }));
  },
  speakAnew: () => actFrom(line()),
  copyPrompt,
  takeAnswer() {
    const answer = $("#answer").value;
    $("#answer").value = "";
    const before = P.textOf(getState().play);
    back();
    dispatch({ type: "writing", is: false });
    change((play) => P.setText(play, before ? `${before}\n\n${answer}` : answer), "The answer is in the text.");
  },
  nextLine() {
    const { at } = topOf(getState());
    dispatch({ type: "turn", to: { at: at + 1 } });
    sayLine(at + 1);
  },
  be(id) {
    if (!linesOnly(getState().play).length) dispatch({ type: "turn", to: { who: id } });
  },
};

document.addEventListener("click", (e) => {
  // The sheet's own padding is the sheet too: only a tap outside closes it.
  if (e.target === sheet) {
    const { left, right, top, bottom } = sheet.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) back();
    return;
  }
  const it = e.target.closest?.("[data-do]");
  if (!it) return;
  const what = it.dataset.do;
  const at = what.indexOf(":");
  if (what === "back:made") return DO["back-made"]();
  if (at < 0) DO[what]();
  else DO[what.slice(0, at)](what.slice(at + 1));
});
sheet.addEventListener("cancel", (e) => {
  e.preventDefault();
  back();
});

/* ---- fields ---- */

const lineUnderCursor = ({ value, selectionStart: at }) => value.slice(value.lastIndexOf("\n", at - 1) + 1).split("\n")[0].trim();
document.addEventListener("input", ({ target }) => {
  const { id, value } = target;
  if (id === "all") {
    dispatch({ type: "typing", line: lineUnderCursor(target) });
    change((play) => P.setText(play, value));
  } else if (id === "name") change((play) => P.changeFigure(play, open().id, { name: value }));
  else if (id === "height") change((play) => P.changeFigure(play, open().id, { heightM: Number(value) }));
  else if (id === "words") change((play) => P.changeLine(play, line(), { words: value }));
  else if (id === "line-note") change((play) => P.changeLine(play, line(), { note: value }));
  else if (id === "part") change((play) => P.setPart(play, line(), target.checked));
  else if (id === "about") dispatch({ type: "about", text: value });
  else if (id === "answer") drawAnswer();
});
document.addEventListener("focusout", ({ target }) => {
  if (target.id === "all") dispatch({ type: "typing", line: null });
  if (target.id === "name" && open()) {
    const typed = cleanName(target.value);
    const { name } = open();
    if (typed && typed !== name) say(`There is already somebody called ${typed}.`, true);
  }
  // The field shows again what was really taken.
  if (target.matches("#name, #words, #line-note, #all")) setTimeout(render);
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "name" && e.key === "Enter") e.target.blur();
  if (e.target.id === "neck" && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    const { head, height } = drawingOf(open());
    setNeck(head.neck / height + (e.key === "ArrowUp" ? -0.01 : 0.01));
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const field = $("#say");
  const { play, selected } = getState();
  const text = field.value;
  const who = P.figureOf(play, selected) ?? play.figures[0];
  field.value = "";
  if (!text.trim()) return;
  if (who) change((p) => P.addLine(p, who.id, text));
  else change((p) => P.setText(p, `${P.textOf(p)}\n${text}`));
  const added = getState().play.rows.at(-1);
  if (added?.who) speak(added.who, { seconds: Math.min(3, 0.4 + text.length * 0.05) });
});

/* ---- pulling the neck, turning the figure ---- */

function setNeck(neckAt) {
  const { id } = open();
  change((play) => P.changeFigure(play, id, { neckAt: neckAt === null ? null : Math.min(0.85, Math.max(0.04, neckAt)) }));
  speak(id, { seconds: 0, nods: 2 });
}
page.addEventListener("pointerdown", (e) => {
  const stage = e.target.closest(".one-figure");
  if (!stage || e.target.closest("button")) return;
  const { tab } = pageFrame(getState());
  if (tab === "head") {
    const canvas = stage.querySelector("canvas");
    const foot = canvas.getBoundingClientRect().bottom - FEET;
    const { head, height } = drawingOf(open());
    // The line keeps its distance to the finger, which would hide it.
    const px = Number(canvas.dataset.px);
    const at = (y) => 1 - (foot - y) / px;
    const off = head.neck / height - at(e.clientY);
    speaking.delete(open().id);
    drag(e, (now) => {
      neckDrag = Math.min(0.85, Math.max(0.04, at(now.clientY) + off));
      placeNeck();
    }, (isDone) => {
      const to = neckDrag;
      neckDrag = null;
      if (isDone && to !== null) setNeck(to);
      else placeNeck();
    });
  } else if (tab === "back") {
    const from = turned;
    drag(e, (now) => (turned = from + (now.clientX - e.clientX) * 0.02), () => {});
  }
});
function drag(start, move, end) {
  const target = start.target;
  target.setPointerCapture(start.pointerId);
  const over = (e) => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", over);
    target.removeEventListener("pointercancel", over);
    end(e.type === "pointerup");
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", over);
  target.addEventListener("pointercancel", over);
}

store.subscribe(render);
addEventListener("resize", fit);
document.addEventListener("visibilitychange", () => document.hidden && hush());
render();
requestAnimationFrame(everyFrame);
