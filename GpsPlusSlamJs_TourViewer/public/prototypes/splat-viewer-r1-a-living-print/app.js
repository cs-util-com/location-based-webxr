/**
 * The living print: one print fills the screen and is a window into the
 * place, the others lie at its edge. This file holds the page: what is shown,
 * hands and keys, and the walk through the states. Slow work is in worker.js,
 * the live picture in live.js, the maths in hold.js, the words in words.js.
 */
import {
  HOLDS,
  OVERVIEW_START,
  firstView,
  goTo,
  heldOverview,
  heldView,
  liveFov,
  makeLine,
  orbitStep,
  overviewPose,
  poseOf,
  project,
  settle,
  settleOverview,
  walkStep,
} from "./hold.js";
import { createLive, hasWebGl2 } from "./live.js";
import { buildPanel, demoFile, readAddress } from "./panel.js";
import {
  NOTES,
  REFUSALS,
  backOf,
  isGone,
  shortWord,
  verdictLine,
  walkLength,
  walkLine,
  whichLine,
} from "./words.js";

const $ = (id) => document.getElementById(id);
const el = Object.fromEntries(
  ["table", "print", "front", "window", "live", "cover", "pencil", "numbers", "ring", "note",
    "blank", "home", "close", "edge", "rule", "here", "verdict", "hand", "which", "back",
    "sheet", "trainer", "file", "proto", "protoBody"].map((id) => [id, $(id)]),
);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const options = readAddress();

/* ----- what is open and what is on top ----- */

/** page: "start" | "wait" | "refused" | "walk"; at: a stretch's index or "walk". */
const S = {
  page: "start",
  drop: false,
  part: null,
  refusal: null,
  job: 0,
  walk: null,
  at: 0,
  view: 0,
  live: "none",
  noDepth: null,
  turned: false,
  fromTrainer: false,
  trainer: false,
  hold: options.hold,
  stuck: null,
};

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const asks = new Map();
let asked = 0;
const ask = (op, what) =>
  new Promise((answer) => {
    asks.set(++asked, answer);
    worker.postMessage({ op, ask: asked, ...what });
  });

function open(what) {
  S.job++;
  S.part = null;
  S.page = "wait";
  S.turned = false;
  stopLive();
  render();
  worker.postMessage({ op: "open", job: S.job, ...what });
}

const openDemo = (more = {}) =>
  open({ demo: { density: options.density, missing: [], path: options.path, ...more } });

worker.onmessage = ({ data }) => {
  if (data.ask !== undefined) {
    asks.get(data.ask)?.(data.value);
    asks.delete(data.ask);
    return;
  }
  if (data.job !== S.job) return;
  if (data.type === "progress") S.part = data.part;
  if (data.type === "refused") {
    S.page = "refused";
    S.refusal = data.kind;
  }
  if (data.type === "opened") {
    S.walk = {
      line: makeLine(data.points),
      guessed: data.guessed,
      stretches: data.stretches.map((s) => ({ ...s, still: null })),
      still: null,
    };
    S.at = Math.max(0, S.walk.stretches.findIndex((s) => !isGone(s)));
  }
  if (data.type === "print") {
    // One state holds the others back on purpose, to look at the wait.
    if (S.stuck !== null && data.index > 0) return;
    S.walk.stretches[data.index].still = canvasOf(data.still);
    if (S.page === "wait") {
      S.page = "walk";
      if (!S.trainer) void show(S.at);
    }
  }
  if (data.type === "walk" && S.stuck === null) {
    S.walk.still = canvasOf(data.still);
    whenWalkReady.splice(0).forEach((go) => go());
  }
  render();
};
const whenWalkReady = [];

function canvasOf({ w, h, pixels }) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d").putImageData(new ImageData(pixels, w, h), 0, 0);
  return c;
}
function paint(canvas, still) {
  canvas.width = still.width;
  canvas.height = still.height;
  canvas.getContext("2d").drawImage(still, 0, 0);
}

/* ----- the view: what the hand asks for, and what is shown ----- */

const M = {
  asked: null,
  shown: null,
  eye: { x: 0, y: 0 },
  eyeAim: { x: 0, y: 0 },
  pull: { x: 0, y: 0 },
  tween: null,
  holding: false,
  swayFrom: null,
  last: 0,
  frame: 0,
};
const onWalk = () => S.at === "walk";
const stretch = () => S.walk?.stretches[S.at];
const hold = () => HOLDS[S.hold];
const startView = () => (onWalk() ? { ...OVERVIEW_START } : firstView(stretch().limits));
const held = (v) => (onWalk() ? heldOverview(v) : heldView(v, hold(), stretch().limits));
const settled = (v) => (onWalk() ? settleOverview(v) : settle(v, hold(), stretch().limits));
const canMove = () =>
  S.page === "walk" && S.live === "on" && !S.turned && (onWalk() || !isGone(stretch()));

const box = () => ({ w: el.window.clientWidth, h: el.window.clientHeight });
function lens(v) {
  const { w, h } = box();
  const aspect = w / h;
  if (onWalk()) {
    const pose = overviewPose(S.walk.line, aspect, v);
    return { pose, fov: pose.fov, aspect, eye: { x: M.eye.x * pose.far * 0.12, y: M.eye.y * pose.far * 0.12, paper: pose.far } };
  }
  return { pose: poseOf(S.walk.line, v), fov: liveFov(aspect), aspect, eye: { ...M.eye, paper: 2.6 } };
}

function nudge() {
  if (M.frame === 0) M.frame = requestAnimationFrame(step);
}

const DIMS = ["s", "side", "yaw", "pitch", "zoom"];
const mix = (a, b, t) =>
  Object.fromEntries(DIMS.filter((k) => a[k] != null && b[k] != null).map((k) => [k, a[k] + (b[k] - a[k]) * t]));

function step(now) {
  M.frame = 0;
  if (M.asked === null || S.live !== "on") return;
  const dt = Math.min(0.1, (now - (M.last || now)) / 1000);
  M.last = now;
  let busy = false;
  if (M.tween !== null) {
    const t = Math.min(1, (now - M.tween.start) / M.tween.ms);
    M.asked = { ...M.tween.to, ...mix(M.tween.from, M.tween.to, t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) };
    if (t >= 1) M.tween = null;
    busy = true;
  } else if (!M.holding) {
    const rest = settled(M.asked);
    const far = Math.max(...DIMS.map((k) => Math.abs((rest[k] ?? 0) - (M.asked[k] ?? 0))));
    if (far > 0.004) {
      M.asked = { ...rest, ...mix(M.asked, rest, calm.matches ? 1 : 1 - Math.exp(-dt / 0.16)) };
      busy = true;
    } else M.asked = rest;
  }
  if (M.swayFrom !== null) {
    const t = (now - M.swayFrom) / 1000;
    M.eyeAim = t < 3.2 ? { x: Math.sin(t * 2.2) * 0.2 * (1 - t / 3.2), y: Math.sin(t * 1.4) * 0.05 * (1 - t / 3.2) } : { x: 0, y: 0 };
    if (t >= 3.2) M.swayFrom = null;
    busy = true;
  }
  const aimed = { x: M.eyeAim.x + M.pull.x, y: M.eyeAim.y + M.pull.y };
  const soft = calm.matches ? 1 : 1 - Math.exp(-dt / 0.12);
  for (const k of ["x", "y"]) {
    const gap = aimed[k] - M.eye[k];
    M.eye[k] += gap * soft;
    if (Math.abs(gap) > 0.0015) busy = true;
  }
  M.shown = held(M.asked);
  drawView();
  if (busy || M.holding) nudge();
  else M.last = 0;
}

function drawView() {
  const { pose, fov, eye } = lens(M.shown);
  live.aim(pose, fov, eye);
  live.draw();
  renderView();
}

function moveTo(to, ms = 750) {
  M.swayFrom = null;
  if (calm.matches) M.asked = to;
  else M.tween = { from: M.asked, to: { ...to, s: to.s ?? null }, start: performance.now(), ms };
  nudge();
}

/** A move of the hand: it stops whatever was under way. */
function byHand(change) {
  if (!canMove()) return;
  M.tween = null;
  M.swayFrom = null;
  M.eyeAim = { x: 0, y: 0 };
  M.asked = change(M.asked);
  nudge();
}

const turn = (right, up) =>
  byHand((v) =>
    onWalk()
      ? { ...v, yaw: v.yaw + right, pitch: v.pitch + up }
      : orbitStep(v, right, up, hold()),
  );
/** Metres ahead and to the right; from above, closer in and along the walk. */
const walkBy = (forward, right) =>
  byHand((v) => {
    if (!onWalk()) return walkStep(v, forward, right);
    const { line } = S.walk;
    const long = line.toM - line.fromM;
    const middle = (line.fromM + line.toM) / 2;
    const s = (v.s ?? middle) + (right * long) / 30;
    return { ...v, zoom: Math.max(0.3, Math.min(1.05, v.zoom - forward * 0.09)), s: Math.min(line.toM, Math.max(line.fromM, s)) };
  });

/* ----- putting a print on top ----- */

let live = null;
let starting = null;

function stopLive() {
  M.asked = null;
  M.tween = null;
  S.live = "none";
  S.view++;
  live?.clear();
}

async function startLive() {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  el.live.replaceChildren(canvas);
  live = await createLive(canvas, {
    density: options.pixels,
    onDirty: () => S.live === "on" && nudge(),
    onLost() {
      live = null;
      starting = null;
      M.asked = null;
      S.live = "lost";
      render();
    },
  });
}

/** `from`: the rectangle of the small print it grows out of. */
async function show(at, from = null) {
  stopLive();
  const view = S.view;
  const stale = () => view !== S.view;
  S.at = at;
  S.turned = false;
  delete document.documentElement.dataset.shown;
  const still = onWalk() ? S.walk.still : stretch().still;
  if (from !== null && still !== null) await fly(still, from, el.window.getBoundingClientRect());
  if (stale()) return;
  M.asked = null;
  render();
  if (!onWalk() && isGone(stretch())) return shown();
  M.asked = startView();
  M.shown = held(M.asked);
  M.eye = { x: 0, y: 0 };
  M.eyeAim = { x: 0, y: 0 };
  paint(el.cover, still);
  el.window.dataset.fresh = "false";
  void el.window.offsetWidth;
  el.window.dataset.fresh = String(from === null);
  if (onWalk()) {
    // Its still depends on the shape of the window: drawn for this one.
    const { pose, fov, aspect } = lens(M.shown);
    const h = aspect > 1 ? 480 : 720;
    const fresh = await ask("still", { at, pose, fov, w: Math.round(h * aspect), h });
    if (stale()) return;
    paint(el.cover, canvasOf(fresh));
  }
  renderView();
  if (S.noDepth !== null) return shown();
  S.live = "wait";
  render();
  try {
    starting ??= startLive();
    await starting;
  } catch (error) {
    console.warn("The live picture did not start:", error);
    starting = null;
    if (stale()) return;
    S.noDepth = hasWebGl2() ? "offline" : "none";
    S.live = "none";
    render();
    return shown();
  }
  const bytes = await ask("ply", { at });
  if (stale()) return;
  try {
    const { w, h } = box();
    live.resize(w, h);
    const { pose, fov, eye } = lens(M.shown);
    live.aim(pose, fov, eye);
    if (!(await live.load(bytes, stale)) || stale()) return;
  } catch (error) {
    console.warn("The live picture did not appear:", error);
    if (stale()) return;
    S.noDepth = "offline";
    S.live = "none";
    render();
    return shown();
  }
  S.live = "on";
  M.last = 0;
  if (!onWalk() && !calm.matches && !options.quiet) M.swayFrom = performance.now();
  render();
  drawView();
  nudge();
  shown();
}
const shown = () => {
  document.documentElement.dataset.shown = String(S.at);
};

function fly(still, from, to) {
  if (calm.matches || from.width === 0) return Promise.resolve();
  const box = document.createElement("div");
  box.className = "flyer";
  const c = document.createElement("canvas");
  paint(c, still);
  box.append(c);
  Object.assign(box.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.width}px`, height: `${to.height}px` });
  document.body.append(box);
  const start = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  const flight = box.animate(
    [{ transform: `${start} rotate(-2deg)` }, { transform: "none" }],
    { duration: 460, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)", fill: "both" },
  );
  return flight.finished.then(() => {
    // The print below is ready a frame later: no gap in between.
    requestAnimationFrame(() => requestAnimationFrame(() => box.remove()));
  });
}

const rectOf = (node) => node.querySelector(".small-frame")?.getBoundingClientRect() ?? null;

function choose(at, node) {
  if (S.page !== "walk") return;
  if (at === "walk" && S.walk.still === null) return;
  if (at !== "walk" && !isGone(S.walk.stretches[at]) && S.walk.stretches[at].still === null) return;
  if (at === S.at && S.live !== "lost") {
    if (S.turned) flip(false);
    else goHome();
    return;
  }
  void show(at, node === null ? null : rectOf(node));
}

function neighbour(way) {
  const order = ["walk", ...S.walk.stretches.keys()];
  const at = order[order.indexOf(S.at) + way];
  if (at !== undefined) choose(at, el.sheet.querySelector(`[data-at="${at}"]`));
}

const goHome = () => canMove() && moveTo(startView());

function flip(on) {
  if (S.page !== "walk") return;
  S.turned = on;
  render();
  (on ? el.back : el.verdict).focus({ preventScroll: true });
}

/* ----- from the trainer page and back to it ----- */

async function openFromTrainer(at, node) {
  const from = node.querySelector(".small-frame").getBoundingClientRect();
  S.trainer = false;
  S.fromTrainer = true;
  S.at = at;
  render();
  el.table.style.opacity = "0";
  const arrives = show(at, from);
  requestAnimationFrame(() => {
    el.table.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm.matches ? 1 : 420 });
    el.table.style.opacity = "";
  });
  await arrives;
}

async function backToTrainer() {
  const from = el.window.getBoundingClientRect();
  const at = onWalk() ? 0 : S.at;
  const still = onWalk() ? S.walk.still : stretch().still;
  stopLive();
  S.trainer = true;
  S.fromTrainer = false;
  S.turned = false;
  render();
  const node = el.trainer.querySelector(`[data-at="${at}"]`);
  node.scrollIntoView({ block: "nearest" });
  if (still !== null) await fly(still, from, rectOf(node));
  node.focus({ preventScroll: true });
}

/* ----- drawing the page ----- */

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const CROSS = '<svg viewBox="0 0 92 66" aria-hidden="true"><path d="M8 8h76v50H8zM8 46l22-18 17 13 12-9 25 17"/><path class="cross" d="M26 14l40 38M66 14L26 52"/></svg>';
const PICTURE = '<svg viewBox="0 0 92 66" aria-hidden="true"><path d="M8 8h76v50H8zM8 46l22-18 17 13 12-9 25 17M66 22a5 5 0 1 0 .1 0"/></svg>';

/** A refused file leaves the walk that was open where it was. */
const walkIsWhole = () => S.walk !== null && S.walk.still !== null;

let blankKey = "";
function renderBlank() {
  let html = null;
  let drop = "";
  if (S.drop) {
    html = `${PICTURE}<h2>Let go to open it</h2>`;
    drop = "true";
  } else if (S.page === "start") {
    html = `${PICTURE}<h2>Step into your walk</h2><p>Open the zip file that the trainer page saved.</p>
      <div class="actions"><button type="button" class="btn btn--accent" data-act="choose">Open a saved walk</button></div>
      <button type="button" class="btn btn--quiet" data-act="demo">No file? Look at a drawn example</button>`;
    drop = "asks";
  } else if (S.page === "wait") {
    html = `<h2>Getting your walk out</h2><p>The first print comes up as soon as the file is read.</p>
      <div class="develops" role="progressbar" aria-label="Opening"><span></span></div>`;
  } else if (S.page === "refused") {
    const [head, body] = REFUSALS[S.refusal];
    html = `${CROSS}<h2>${esc(head)}</h2><p>${esc(body)}</p>
      <div class="actions"><button type="button" class="btn btn--accent" data-act="choose">Choose another file</button></div>
      ${walkIsWhole() ? '<button type="button" class="btn btn--quiet" data-act="return">Go back to your walk</button>' : ""}`;
  } else if (S.live === "lost") {
    html = `${PICTURE}<h2>The picture went away</h2><p>The computer needed its graphics for something else. Your file is fine.</p>
      <div class="actions"><button type="button" class="btn btn--accent" data-act="again">Show it again</button></div>`;
  } else if (!onWalk() && isGone(stretch())) {
    const why = stretch().damaged
      ? "This part of the file is damaged. Copying the file again may bring it back."
      : "The trainer did not finish it, or it was left out when the walk was saved. The other stretches are here.";
    html = `${CROSS}<h2>Stretch ${stretch().info.number} is missing</h2><p>${why}</p>`;
  }
  const key = `${html}|${drop}`;
  el.blank.hidden = html === null;
  if (key !== blankKey) {
    blankKey = key;
    el.blank.innerHTML = html ?? "";
    el.blank.dataset.drop = drop;
  }
  const bar = el.blank.querySelector(".develops");
  if (bar !== null) {
    bar.dataset.busy = String(S.part === null);
    bar.style.setProperty("--part", S.part ?? 0);
    if (S.part !== null) bar.setAttribute("aria-valuenow", Math.round(S.part * 100));
  }
}

const HATCH = '<svg viewBox="0 0 40 30" aria-hidden="true"><path d="M13 9l14 12M27 9L13 21"/></svg>';
const PLUS = '<svg viewBox="0 0 40 30" aria-hidden="true"><path d="M20 9v12M14 15h12"/></svg>';

/** One small print; built once, then only told what changed. */
function smallPrint(at, label) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "small";
  b.dataset.at = at;
  b.innerHTML = '<span class="small-frame"></span><span class="small-word"></span>';
  b.setAttribute("aria-label", label);
  return b;
}

let sheetOf = null;
function renderSheet() {
  el.table.dataset.alone = String(S.page !== "walk");
  if (S.page !== "walk") return;
  if (sheetOf !== S.walk) {
    sheetOf = S.walk;
    const walk = smallPrint("walk", "The whole walk");
    walk.dataset.walk = "true";
    const add = smallPrint("open", "Open another walk");
    add.querySelector(".small-frame").innerHTML = PLUS;
    add.querySelector(".small-word").textContent = "open";
    el.sheet.replaceChildren(
      walk,
      ...S.walk.stretches.map((s, i) => smallPrint(i, `${whichLine(s, S.walk.stretches.length)}. ${verdictLine(s)}`)),
      add,
    );
  }
  const ends = S.live === "on" && M.shown !== null && !onWalk() ? M.shown.ahead : 0;
  const calls = ends > 0.45 ? S.at + 1 : ends < -0.45 ? S.at - 1 : null;
  for (const b of el.sheet.children) {
    const { at } = b.dataset;
    if (at === "open") continue;
    const s = at === "walk" ? null : S.walk.stretches[Number(at)];
    const still = s === null ? S.walk.still : s.still;
    const gone = s !== null && isGone(s);
    const current = String(S.at) === at;
    if (current && b.getAttribute("aria-current") !== "true") {
      b.setAttribute("aria-current", "true");
      b.scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm.matches ? "auto" : "smooth" });
    }
    if (!current) b.removeAttribute("aria-current");
    b.dataset.calls = String(calls !== null && String(calls) === at);
    b.setAttribute("aria-disabled", String(still === null && !gone));
    if (s !== null && !gone && still !== null) b.dataset.verdict = s.info.verdict ?? "";
    b.querySelector(".small-word").textContent =
      s === null ? "all of it" : gone ? "missing" : still === null ? "coming" : shortWord(s);
    const frame = b.querySelector(".small-frame");
    const stage = gone ? "gone" : still !== null ? "picture" : "waits";
    if (frame.dataset.stage !== stage) {
      frame.dataset.stage = stage;
      frame.innerHTML = gone ? HATCH : stage === "waits" ? '<span class="small-part"><span></span></span>' : "";
      if (stage === "picture") {
        const c = document.createElement("canvas");
        paint(c, still);
        frame.append(c);
      }
    }
    const part = frame.querySelector(".small-part");
    if (part !== null) part.style.setProperty("--part", S.stuck?.[at] ?? 0);
  }
}

function renderEdge() {
  const walk = S.page === "walk";
  el.edge.hidden = !walk;
  el.print.dataset.verdict = "";
  if (!walk) return;
  const { stretches } = S.walk;
  if (onWalk()) {
    el.hand.textContent = "Your whole walk";
    el.which.textContent = `${walkLength(stretches)}: ${walkLine(stretches)}`;
  } else {
    el.hand.textContent = verdictLine(stretch());
    el.which.textContent = whichLine(stretch(), stretches.length);
    if (!isGone(stretch())) el.print.dataset.verdict = stretch().info.verdict ?? "";
  }
  el.verdict.disabled = onWalk() || isGone(stretch());
  el.verdict.setAttribute(
    "aria-label",
    `${el.hand.textContent}. ${el.which.textContent}.${el.verdict.disabled ? "" : " Turn the print over for the numbers."}`,
  );
  // The pencil line on the edge is the walk; the piece on top is drawn dark.
  const [a, b] = [stretches[0].info.fromM, stretches.at(-1).info.toM];
  const at = (m) => ((m - a) / (b - a)) * 100;
  el.rule.innerHTML = stretches
    .map((s, i) => {
      const on = onWalk() || i === S.at;
      const colour = isGone(s) ? "var(--ink-dim)" : `var(--${s.info.verdict ?? "ink-dim"})`;
      return `<path d="M${at(s.info.fromM) + 0.6} 3H${at(s.info.toM) - 0.6}" stroke="${on ? colour : "var(--paper-edge)"}"${isGone(s) ? ' stroke-dasharray="3 5"' : ""} style="stroke-width:${on ? 3.5 : 2}"/>`;
    })
    .join("");
}

function renderBack() {
  el.back.hidden = !S.turned;
  el.print.dataset.turned = String(S.turned);
  el.front.inert = S.turned;
  if (!S.turned) return;
  const [title, rows] = backOf(stretch(), S.walk.stretches.length);
  el.back.setAttribute("aria-label", `${title}. ${rows.map((r) => r.join(": ")).join(". ")}. Turn the print back.`);
  el.back.innerHTML = `<span class="back-page"><span class="back-title">${esc(title)}</span>${rows
    .map(([k, v]) => `<span class="back-row"><span>${esc(k)}</span><span>${esc(v)}</span></span>`)
    .join("")}<span class="back-tip">Higher is sharper. Tap to turn the print back.</span></span>`;
}

function renderTrainer() {
  el.trainer.hidden = !S.trainer;
  el.table.inert = S.trainer;
  if (!S.trainer || S.walk === null) return;
  if (el.trainer.childElementCount === 0) {
    el.trainer.innerHTML = '<h2>Your walk is trained<span class="stand-in">Drawn stand-in of the trainer page</span></h2><div class="trainer-row"></div><p class="trainer-hint">Tap a print to step inside.</p>';
    el.trainer.querySelector(".trainer-row").append(
      ...S.walk.stretches.map((s, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "trainer-print";
        b.dataset.at = i;
        b.dataset.verdict = s.info.verdict;
        b.innerHTML = `<span class="small-frame"><span class="trainer-mark">${esc(verdictLine(s).split(":")[0])}</span></span><span class="trainer-cap"><strong>Stretch ${s.info.number}</strong> ${Math.round(s.info.fromM)}-${Math.round(s.info.toM)} m</span>`;
        return b;
      }),
    );
  }
  S.walk.stretches.forEach((s, i) => {
    const frame = el.trainer.querySelectorAll(".small-frame")[i];
    if (s.still === null || frame.querySelector("canvas") !== null) return;
    const c = document.createElement("canvas");
    paint(c, s.still);
    frame.prepend(c);
  });
  if (S.walk.stretches.every((s) => s.still !== null)) document.documentElement.dataset.shown = "trainer";
}

/** Everything that changes with every frame of a move. */
let noteOff = 0;
let told = "";
function say(text) {
  if (text !== null) {
    clearTimeout(noteOff);
    noteOff = 0;
    if (told !== text) {
      told = text;
      el.note.textContent = text;
    }
    el.note.dataset.on = "true";
  } else if (el.note.dataset.on === "true" && noteOff === 0) {
    noteOff = setTimeout(() => {
      el.note.dataset.on = "false";
      told = "";
      noteOff = 0;
    }, 1400);
  }
}

function noteFor(v) {
  if (S.noDepth === "none") return NOTES.stillOnly;
  if (S.noDepth === "offline") return NOTES.offline;
  if (onWalk()) return S.walk.guessed ? NOTES.guessed : null;
  const next = S.walk.stretches[S.at + 1];
  const before = S.walk.stretches[S.at - 1];
  if (v.ahead > 0.45) return next === undefined ? NOTES.ended : NOTES.goesOn(next.info.number);
  if (v.ahead < -0.45) return before === undefined ? NOTES.began : NOTES.cameFrom(before.info.number);
  return v.over > 0.45 ? NOTES.border : null;
}

function renderView() {
  const v = M.shown;
  const ready = S.page === "walk" && v !== null && M.asked !== null;
  el.pencil.innerHTML = "";
  el.numbers.hidden = !(ready && onWalk());
  el.here.hidden = !ready || onWalk();
  if (!ready) {
    el.home.hidden = true;
    say(null);
    return;
  }
  const css = el.window.style;
  const strain = onWalk() ? 0 : Math.max(0, v.over);
  css.setProperty("--over", (strain * 0.95).toFixed(3));
  css.setProperty("--from", `${50 + (v.side > hold().side || v.yaw > hold().yaw ? -26 : v.side < -hold().side || v.yaw < -hold().yaw ? 26 : 0)}%`);
  css.setProperty("--px", (M.eye.x * 4).toFixed(2));
  css.setProperty("--py", (M.eye.y * 4).toFixed(2));
  const { line, stretches } = S.walk;
  const look = lens(v);
  const { w, h } = box();
  el.pencil.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const onPaper = (q) => {
    const p = project(look.pose, look.fov, look.aspect, q, look.eye);
    return p === null ? null : [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
  };
  const trace = (from, to, drop) => {
    let d = "";
    let pen = "M";
    const n = Math.max(2, Math.ceil(to - from));
    for (let i = 0; i <= n; i++) {
      const [x, y, z] = line.at(from + ((to - from) * i) / n).p;
      const p = onPaper([x, y - drop, z]);
      if (p === null) {
        pen = "M";
        continue;
      }
      d += `${pen}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      pen = "L";
    }
    return d;
  };
  if (onWalk()) {
    const colour = { good: "#52c98f", weak: "#e9c04a", poor: "#ff5a5a" };
    el.pencil.innerHTML = stretches
      .map((s, i) => {
        const d = trace(s.info.fromM + 0.8, s.info.toM - 0.8, 1.4);
        const dash = isGone(s) || S.walk.guessed ? ' stroke-dasharray="2 11"' : "";
        return `<path d="${d}" stroke="rgb(20 24 34 / .7)" stroke-width="8"${dash}/><path d="${d}" stroke="${isGone(s) ? "#fff" : (colour[s.info.verdict] ?? "#fff")}" stroke-width="4.5"${dash} data-i="${i}"/>`;
      })
      .join("");
    if (el.numbers.childElementCount !== stretches.length || el.numbers.dataset.job !== String(S.job)) {
      el.numbers.dataset.job = S.job;
      el.numbers.replaceChildren(
        ...stretches.map((s, i) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "mark";
          b.dataset.at = i;
          b.dataset.verdict = isGone(s) ? "" : (s.info.verdict ?? "");
          b.textContent = s.info.number;
          b.setAttribute("aria-label", `${whichLine(s, stretches.length)}. ${verdictLine(s)}`);
          return b;
        }),
      );
    }
    stretches.forEach((s, i) => {
      const p = onPaper(line.at((s.info.fromM + s.info.toM) / 2).p);
      const b = el.numbers.children[i];
      b.hidden = p === null;
      if (p !== null) b.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
    });
  } else {
    const [a, b] = [stretches[0].info.fromM, stretches.at(-1).info.toM];
    el.here.style.setProperty("--at", Math.min(1, Math.max(0, (v.s - a) / (b - a))).toFixed(4));
    if (strain > 0.02 && !S.walk.guessed) {
      const d = trace(stretch().info.fromM, stretch().info.toM, 1.42);
      el.pencil.innerHTML = `<path d="${d}" stroke="#f2971f" stroke-width="5" opacity="${Math.min(1, strain * 1.6).toFixed(2)}"/>`;
    }
  }
  const first = startView();
  const away = onWalk()
    ? Math.abs(v.yaw) > 6 || Math.abs(v.pitch) > 5 || v.zoom < 0.94
    : Math.abs(v.s - first.s) > 0.8 || Math.abs(v.side) > 0.6 || Math.abs(v.yaw) > 14 || Math.abs(v.pitch - first.pitch) > 12;
  el.home.hidden = !(canMove() && away);
  say(noteFor(v));
}

function render() {
  const walk = S.page === "walk";
  document.documentElement.dataset.page = S.trainer ? "trainer" : S.page === "refused" ? S.refusal : S.page;
  el.window.hidden = !walk;
  el.window.dataset.from = onWalk() && walk ? "above" : "";
  el.window.dataset.live = String(S.live === "on");
  el.window.dataset.still = String(!canMove());
  el.window.setAttribute(
    "aria-label",
    !walk
      ? "Your walk"
      : `${onWalk() ? "The whole walk from above" : whichLine(stretch(), S.walk.stretches.length)}. Drag or use the arrow keys to look around and walk, Home for the first view, Page Up and Page Down for the other prints.`,
  );
  el.close.hidden = !S.fromTrainer;
  el.print.dataset.closable = String(S.fromTrainer);
  renderBlank();
  renderEdge();
  renderBack();
  renderTrainer();
  renderView();
  renderSheet();
  panel?.render();
}

/* ----- hands ----- */

const fingers = new Map();
let tap = null;
let lastTap = null;

/** Degrees per pixel: a drag across the window turns about once around the
 *  part of it that can be seen. */
const turnRate = () => 70 / Math.max(320, Math.min(box().w, 700));

el.window.addEventListener("pointerdown", (e) => {
  // A number on the whole walk is no obstacle: a drag may begin on it, and
  // a tap on it is a tap on its stretch.
  if (!canMove()) return;
  el.window.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tap = fingers.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  M.holding = true;
  M.asked = settled(M.asked);
});
el.window.addEventListener("pointermove", (e) => {
  const was = fingers.get(e.pointerId);
  if (was === undefined) {
    if (e.pointerType === "mouse" && canMove() && !calm.matches && M.swayFrom === null) {
      const r = el.window.getBoundingClientRect();
      M.eyeAim = {
        x: ((e.clientX - r.x) / r.width - 0.5) * 0.44,
        y: -((e.clientY - r.y) / r.height - 0.5) * 0.24,
      };
      nudge();
    }
    return;
  }
  const dx = e.clientX - was.x;
  const dy = e.clientY - was.y;
  if (tap !== null && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 9) tap = null;
  if (fingers.size === 1) {
    if (tap !== null) return;
    if (e.buttons & 2 || e.shiftKey) walkBy(dy * 0.025, -dx * 0.012);
    else {
      M.pull = { x: Math.max(-0.12, Math.min(0.12, M.pull.x - dx * 0.0012)), y: Math.max(-0.06, Math.min(0.06, M.pull.y + dy * 0.0006)) };
      turn(-dx * turnRate(), dy * turnRate() * 0.8);
    }
  } else {
    const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
    const before = Math.hypot(was.x - other.x, was.y - other.y);
    const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    walkBy(Math.log(Math.max(20, after) / Math.max(20, before)) * 6 + dy * 0.008, -dx * 0.006);
  }
  was.x = e.clientX;
  was.y = e.clientY;
});
function letGo(e) {
  if (!fingers.delete(e.pointerId)) return;
  if (fingers.size > 0) return;
  M.holding = false;
  M.pull = { x: 0, y: 0 };
  nudge();
  if (e.type !== "pointerup" || tap === null || e.timeStamp - tap.t > 350) return;
  if (onWalk()) return void tapOnWalk(e);
  if (lastTap !== null && e.timeStamp - lastTap.t < 360 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 34) {
    lastTap = null;
    void goToSpot(e);
  } else lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
}
el.window.addEventListener("pointerup", letGo);
el.window.addEventListener("pointercancel", letGo);
el.window.addEventListener("pointerleave", () => {
  if (fingers.size > 0 || M.swayFrom !== null) return;
  M.eyeAim = { x: 0, y: 0 };
  nudge();
});
el.window.addEventListener("contextmenu", (e) => e.preventDefault());

const spotOf = (e) => {
  const r = el.window.getBoundingClientRect();
  return { x: ((e.clientX - r.x) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.y) / r.height) * 2, r };
};

/** From above, a tap opens the stretch it falls on. */
function tapOnWalk(e) {
  const { r } = spotOf(e);
  let best = { d: 90, i: -1 };
  const look = lens(M.shown);
  S.walk.stretches.forEach((s, i) => {
    for (let m = s.info.fromM + 1; m < s.info.toM; m += 1) {
      const p = project(look.pose, look.fov, look.aspect, S.walk.line.at(m).p, look.eye);
      if (p === null) continue;
      const d = Math.hypot(((p.x + 1) / 2) * r.width - (e.clientX - r.x), ((1 - p.y) / 2) * r.height - (e.clientY - r.y));
      if (d < best.d) best = { d, i };
    }
  });
  if (best.i >= 0) choose(best.i, el.sheet.querySelector(`[data-at="${best.i}"]`));
}

async function goToSpot(e) {
  const { x, y, r } = spotOf(e);
  el.ring.dataset.on = "false";
  Object.assign(el.ring.style, { left: `${e.clientX - r.x}px`, top: `${e.clientY - r.y}px` });
  void el.ring.offsetWidth;
  el.ring.dataset.on = "true";
  const view = S.view;
  const { pose, fov, aspect } = lens(M.shown);
  const spot = await ask("pick", { at: S.at, pose, fov, aspect, spot: { x, y } });
  if (view !== S.view || !canMove()) return;
  const from = settled(M.asked);
  // Nothing solid there (sky): a few steps that way.
  moveTo(spot === null ? settled(walkStep(from, 4, 0)) : goTo(S.walk.line, spot, from, hold(), stretch().limits));
}

let wheelRest = 0;
el.table.addEventListener(
  "wheel",
  (e) => {
    if (e.target.closest(".sheet, .back") !== null && !e.ctrlKey) return;
    e.preventDefault();
    if (e.target.closest(".window") === null || !canMove()) return;
    const by = e.deltaMode === 1 ? 30 : 1;
    M.holding = true;
    if (wheelRest === 0) M.asked = settled(M.asked);
    walkBy(-e.deltaY * by * 0.008, e.deltaX * by * 0.004);
    clearTimeout(wheelRest);
    wheelRest = setTimeout(() => {
      wheelRest = 0;
      M.holding = fingers.size > 0;
      nudge();
    }, 140);
  },
  { passive: false },
);
for (const type of ["gesturestart", "gesturechange"]) {
  document.addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener("touchmove", (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });

/** Tilting a phone is moving the head: only around how it is held now. */
let level = null;
addEventListener("deviceorientation", (e) => {
  if (e.gamma === null || e.beta === null || calm.matches || !canMove() || M.holding) return;
  if (M.swayFrom !== null) return;
  const flat = screen.orientation?.angle ?? 0;
  const [across, along] = flat === 90 ? [e.beta, -e.gamma] : flat === 270 ? [-e.beta, e.gamma] : [e.gamma, e.beta];
  level ??= { across, along };
  level.across += (across - level.across) * 0.01;
  level.along += (along - level.along) * 0.01;
  const cut = (x, m) => Math.max(-m, Math.min(m, x));
  const aim = { x: cut((across - level.across) * 0.012, 0.22), y: cut(-(along - level.along) * 0.008, 0.12) };
  if (Math.hypot(aim.x - M.eyeAim.x, aim.y - M.eyeAim.y) < 0.004) return;
  M.eyeAim = aim;
  nudge();
});

/* ----- keys and buttons ----- */

addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || S.trainer || el.proto.contains(e.target)) return;
  if (e.key === "Escape") {
    if (S.turned) flip(false);
    else if (S.fromTrainer) void backToTrainer();
    return;
  }
  if (S.page !== "walk" || S.turned) return;
  if (e.key === "PageDown" || e.key === "PageUp") {
    e.preventDefault();
    neighbour(e.key === "PageDown" ? 1 : -1);
    return;
  }
  if (!canMove()) return;
  const moves = {
    ArrowLeft: () => (e.shiftKey ? walkStep(M.asked, 0, -0.6) : orbitStep(M.asked, -14, 0, hold())),
    ArrowRight: () => (e.shiftKey ? walkStep(M.asked, 0, 0.6) : orbitStep(M.asked, 14, 0, hold())),
    ArrowUp: () => walkStep(M.asked, 1.5, 0),
    ArrowDown: () => walkStep(M.asked, -1.5, 0),
  };
  if (e.key === "Home") goHome();
  else if (e.key in moves) {
    if (onWalk()) {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") walkBy(e.key === "ArrowUp" ? 1.5 : -1.5, 0);
      else turn(e.key === "ArrowLeft" ? -9 : 9, 0);
    } else {
      if (M.tween !== null) M.asked = M.tween.to;
      const to = moves[e.key]();
      // Past the end a key pulls like a hand does, and springs back.
      if (calm.matches) byHand(() => to);
      else moveTo(to, 220);
    }
  } else return;
  e.preventDefault();
});

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b === null || el.proto.contains(b)) return;
  const at = b.dataset.at === undefined || b.dataset.at === "walk" ? b.dataset.at : Number(b.dataset.at);
  if (b === el.home) {
    goHome();
    el.window.focus({ preventScroll: true });
  } else if (b === el.close) void backToTrainer();
  else if (b === el.verdict) flip(true);
  else if (b === el.back) flip(false);
  else if (b.dataset.act === "choose" || b.dataset.at === "open") el.file.click();
  else if (b.dataset.act === "demo") openDemo();
  else if (b.dataset.act === "again") void show(S.at);
  else if (b.dataset.act === "return") {
    S.page = "walk";
    void show(S.at);
  }
  else if (b.classList.contains("small")) choose(at, b);
  else if (b.classList.contains("mark")) choose(at, el.sheet.querySelector(`[data-at="${at}"]`));
  else if (b.classList.contains("trainer-print") && S.walk.stretches[at].still !== null) void openFromTrainer(at, b);
});

el.file.addEventListener("change", () => {
  const [file] = el.file.files;
  el.file.value = "";
  if (file !== undefined) openFile(file);
});
function openFile(file) {
  S.trainer = false;
  S.fromTrainer = false;
  S.stuck = null;
  open({ file });
}
addEventListener("dragover", (e) => {
  e.preventDefault();
  if (S.drop) return;
  S.drop = true;
  render();
});
addEventListener("dragleave", (e) => {
  if (e.relatedTarget !== null) return;
  S.drop = false;
  render();
});
addEventListener("drop", (e) => {
  e.preventDefault();
  S.drop = false;
  const [file] = e.dataTransfer.files;
  if (file === undefined) render();
  else openFile(file);
});

new ResizeObserver(() => {
  const { w, h } = box();
  if (live === null || w === 0 || S.live === "none") return;
  live.resize(w, h);
  if (S.live === "on") drawView();
}).observe(el.window);

/* ----- the prototype's own panel ----- */

const STATES = {
  start: () => {
    S.job++;
    S.page = "start";
    stopLive();
  },
  drop: () => {
    STATES.start();
    S.drop = true;
  },
  reading: () => {
    S.job++;
    S.page = "wait";
    S.part = 0.38;
    stopLive();
  },
  loading: () => {
    openDemo();
    S.stuck = { 1: 0.55, 2: 0, walk: 0 };
  },
  stretch: () => openDemo(),
  walk: () => {
    openDemo();
    whenWalkReady.push(() => void show("walk"));
  },
  weak: () => openDemoAt(1),
  poor: () => openDemoAt(2),
  missing: () => openDemoAt(1, { missing: [1] }),
  "not-a-package": () => open({ file: demoFile("not-a-package") }),
  practice: () => open({ file: demoFile("practice") }),
  newer: () => open({ file: demoFile("newer") }),
  damaged: () => open({ file: demoFile("damaged") }),
  empty: () => open({ file: demoFile("empty") }),
  "no-webgl": () => {
    S.noDepth = "none";
    openDemo();
  },
  lost: () => {
    openDemo();
    whenShown(() => live.loseContext());
  },
  trainer: () => {
    S.trainer = true;
    openDemo();
  },
};
function openDemoAt(at, more) {
  openDemo(more);
  whenWalkReady.push(() => void show(at));
}
function whenShown(go) {
  if (S.live === "on") go();
  else requestAnimationFrame(() => whenShown(go));
}

function toState(name) {
  whenWalkReady.length = 0;
  Object.assign(S, { drop: false, stuck: null, trainer: false, fromTrainer: false, turned: false, noDepth: null, walk: null });
  el.trainer.replaceChildren();
  delete document.documentElement.dataset.shown;
  STATES[name]();
  render();
}

const panel = buildPanel(el.protoBody, {
  options,
  states: Object.keys(STATES),
  hold: () => S.hold,
  onState: toState,
  onHold(name) {
    S.hold = name;
    render();
    nudge();
  },
});
if (!hasWebGl2()) S.noDepth = "none";
if (options.state in STATES && options.state !== "start") toState(options.state);
else render();

/** For a test browser: the picture stands still and can be looked at. */
window.__print = { S, M, isStill: () => M.frame === 0 };
