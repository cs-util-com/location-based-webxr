// The page: shows the state of `guide.js` and turns taps into its next one.
import { OUTLINES } from "../theater-new-play/outlines.js";
import { BUILT_IN, builtIn, drawn, fromFile, fromSaved, listSaved, pixelsOf } from "../theater-skeleton-shared/figures.js";
import { groundOf, toCell, toPoint } from "../theater-skeleton-shared/ground.js";
import { guessSkeleton } from "../theater-skeleton-shared/guess.js";
import { keepSkeleton, keptSkeleton } from "../theater-skeleton-shared/skeleton.js";
import * as guide from "./guide.js";
import { createView } from "./view.js";

const $ = (query) => document.querySelector(query);
/** A reward is this long; a tap ends it sooner. */
const CHEER_S = 1.8;
const GLASS = { size: 132, above: 104, zoom: 1.9, lingerMs: 650 };
const DRAWN = ["robot", "lady", "arms-up", "wave", "ghost", "cat"];
/** The marks: a line under the chin, a cap, a ring, where legs part, an ankle. */
const SIGNS = {
  neck: "M12 26c5 10 27 10 32 0",
  shoulderR: "M14 40c0-14 8-22 22-24", shoulderL: "M42 40c0-14-8-22-22-24",
  crotch: "M14 44 28 22l14 22",
  // An arrow from beside it.
  armR: "M2 28h26M17 17l11 11-11 11", armL: "M54 28H28M39 17 28 28l11 11",
};
const RING = "M28 14a14 14 0 1 0 .01 0Z";

let look = null;
let state = null;
let ground = null;
let finger = null;
let glassUntil = 0;
const view = createView($(".stage canvas"), eachFrame);

function say(text) {
  $(".says").textContent = text;
  $(".says").hidden = !text;
}

// ---- who ----
async function open(card, load) {
  if (card.ariaBusy === "true") return;
  card.ariaBusy = "true";
  say("");
  try {
    const next = await load();
    // The card shows that it is taken before the page is busy.
    await new Promise((done) => setTimeout(done, 30));
    look = next;
    const pixels = pixelsOf(look.pictures.idle);
    ground = groundOf(pixels);
    document.body.dataset.page = "play";
    become(guide.begin(guessSkeleton(pixels, look.layout, look.neckSeen), keptSkeleton(look.key)));
  } catch (error) {
    say(error.message);
  }
  card.ariaBusy = "false";
}
function addCard(name, load, key) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "card";
  card.dataset.key = key;
  card.append(document.createElement("i"), Object.assign(document.createElement("span"), { textContent: name }));
  card.onclick = () => open(card, load);
  $(".cards").append(card);
  return async () => {
    // One after the other, so the page can be used in between.
    await new Promise((done) => setTimeout(done));
    const { idle } = (await load()).pictures;
    const small = document.createElement("canvas");
    [small.width, small.height] = [(idle.width * 240) / idle.height, 240];
    small.getContext("2d").drawImage(idle, 0, 0, small.width, small.height);
    card.firstChild.append(small);
  };
}
async function fillCards() {
  // A browser that keeps no characters has none to show.
  const saved = await listSaved().catch(() => []);
  const cards = [
    ...saved.map((one) => addCard(one.name, () => fromSaved(one), `saved:${one.id}`)),
    ...BUILT_IN.map(({ id, name }) => addCard(name, async () => builtIn(id), `builtin:${id}`)),
    ...DRAWN.map((id) => addCard(OUTLINES.find((o) => o.id === id).name, async () => drawn(id), `drawn:${id}`)),
  ];
  for (const paint of cards) await paint().catch(() => {});
}
$(".own input").onchange = ({ target }) => {
  const [file] = target.files;
  target.value = "";
  if (file) open($(".own"), () => fromFile(file));
};

// ---- the state on the page ----
function become(next) {
  const was = state;
  state = next;
  const { phase } = state;
  const step = guide.stepOf(state);
  const isAsking = phase === "ask";
  view.show(look, state.skeleton);
  view.aim(guide.frameOf(state, look.pictures.idle.width / look.pictures.idle.height));
  const act = { ask: step.arm ? "arms" : "still", cheer: step.shows }[phase] ?? "demo";
  if (was?.phase !== phase || was.at !== state.at || was.queue !== state.queue) view.act(act);
  if (phase === "end" && was?.phase !== "end") keepSkeleton(look.key, state.skeleton);

  const isUnsure = guide.isUnsure(state, step);
  const isMoved = state.moved.length > 0;
  const name = look.name === "Your picture" ? "Your figure" : `The ${look.name}`;
  $(".words h1").textContent = { ask: step.ask, cheer: step.cheer, end: "Look, it is alive!", done: `${name} is ready.` }[phase];
  $(".words p").textContent = {
    ask: step.arm ? step.tap : isUnsure ? `Hard to see here. ${step.tap}` : isMoved ? "Drag it if it is not quite right." : `Not there? ${step.tap}`,
    cheer: "", end: "Something looks odd? Tap that part.", done: "It moves like this in your play.",
  }[phase];
  $(".yes").textContent = { ask: isMoved ? "Done" : step.arm ? "Next" : "Yes, right", cheer: "Go on", end: "Looks good", done: "Another figure" }[phase];
  $(".choice").hidden = !(isAsking && step.arm);
  for (const button of document.querySelectorAll(".choice button")) button.ariaPressed = String(step.arm && button.dataset.swings === String(state.skeleton.limbs[step.arm].swings));
  $(".copy").hidden = phase !== "done";
  $(".copy").textContent = "Copy";
  $(".over").hidden = phase === "done" || (state.at === 0 && isAsking && !isMoved);
  $(".whole").hidden = !isAsking || state.whole || isUnsure || Boolean(step.arm);
  $(".way").hidden = state.queue.length === 1 || (!isAsking && phase !== "cheer");
  $(".way").replaceChildren(...state.queue.map((_, n) => Object.assign(document.createElement("li"), { className: n === state.at && isAsking ? "now" : n <= state.at ? "gone" : "" })));
  showMarks(isAsking ? (step.arm ? [step.arm] : step.places) : []);
}
function showMarks(names) {
  const box = $(".marks");
  if (box.dataset.names === names.join()) return;
  box.dataset.names = names.join();
  box.replaceChildren(...names.map((name) => {
    const mark = document.createElement("i");
    mark.dataset.at = name;
    const sign = SIGNS[name] ?? RING;
    mark.className = name;
    mark.innerHTML = `<svg viewBox="0 0 56 56"><path d="${sign}"/><path d="${sign}"/></svg>`;
    return mark;
  }));
}
function eachFrame(time) {
  if (state?.phase === "cheer" && time > CHEER_S) become(guide.onward(state));
  const { children } = $(".marks");
  const places = [...children].map((mark) => {
    const { points } = state.skeleton;
    const [side, { at }] = [mark.dataset.at.at(-1), mark.dataset];
    const [a, b] = at.startsWith("arm") ? [points[`shoulder${side}`], points[`hand${side}`]] : [points[at], points[at]];
    return view.toPage([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  });
  // Two marks close to each other are smaller, so neither covers the other.
  const apart = places.length === 2 ? Math.hypot(places[0][0] - places[1][0], places[0][1] - places[1][1]) : Infinity;
  places.forEach(([x, y], n) => (children[n].style.transform = `translate(${x}px, ${y}px) scale(${Math.max(0.5, Math.min(1, apart / 60))})`));
  $(".glass").hidden = !finger && performance.now() > glassUntil;
}

// ---- a finger on the figure ----
/** A place inside of the figure: a tap a little beside a hand means the hand.
 *  Where the legs part there is often nothing, so that stays as it is. */
function inside(name, [x, y]) {
  const wide = ground.w / ground.h / 2;
  const p = [Math.max(-wide, Math.min(wide, x)), Math.max(0.01, Math.min(0.99, y))];
  if (name === "crotch") return p;
  const [cx, cy] = toCell(ground, p);
  let [best, least] = [null, Infinity];
  ground.solid.forEach((on, i) => {
    const far = on ? Math.hypot((i % ground.w) + 0.5 - cx, Math.floor(i / ground.w) + 0.5 - cy) : Infinity;
    if (far < least) [best, least] = [i, far];
  });
  return least < 1 || best === null ? p : toPoint(ground, (best % ground.w) + 0.5, Math.floor(best / ground.w) + 0.5);
}
/** The place under the finger, large, above it; beside it where the page ends. */
function showGlass([x, y], place) {
  const glass = $(".glass");
  const { size, above, zoom } = GLASS;
  const ratio = Math.min(2, devicePixelRatio);
  [glass.width, glass.height] = [size * ratio, size * ratio];
  const { idle } = look.pictures;
  const pen = glass.getContext("2d");
  const k = (view.scale() * zoom * ratio) / idle.height;
  const middle = (size * ratio) / 2;
  pen.drawImage(idle, middle - (place[0] * idle.height + idle.width / 2) * k, middle - place[1] * idle.height * k, idle.width * k, idle.height * k);
  // A small cross says which place it is, and hides none of it.
  pen.translate(middle, middle);
  for (const [colour, width] of [["#2a1406", 5], ["#ffc65c", 2.5]]) {
    [pen.strokeStyle, pen.lineWidth] = [colour, width * ratio];
    pen.stroke(new Path2D(["M0-18V-7", "M0 18V7", "M-18 0H-7", "M18 0H7"].join("")));
  }
  const wide = $(".stage").clientWidth;
  const hasRoom = y > above + size / 2;
  const beside = x > wide / 2 ? -above : above;
  glass.style.transform = `translate(${Math.max(4, Math.min(wide - size - 4, x + (hasRoom ? 0 : beside) - size / 2))}px, ${Math.max(4, hasRoom ? y - above - size / 2 : y - size / 2)}px)`;
  glass.hidden = false;
}
const stage = $(".stage > canvas");
const pageOf = (event) => [event.offsetX, event.offsetY];
function follow(event) {
  const at = pageOf(event);
  const place = inside(finger.name, view.toPlace(at));
  finger.place = place;
  // The mark goes with the finger; the figure is built when it lets go.
  state = { ...state, skeleton: { ...finger.from.skeleton, points: { ...finger.from.skeleton.points, [finger.name]: place } } };
  showGlass(at, place);
}
stage.onpointerdown = (event) => {
  if (finger || !state) return;
  if (state.phase === "cheer") return become(guide.onward(state));
  const at = view.toPlace(pageOf(event));
  if (state.phase !== "ask") {
    const queue = guide.questionsAt(state.skeleton, at);
    if (queue) become(guide.askAgain(state, queue));
    return;
  }
  const name = guide.markAt(state, guide.stepOf(state), at);
  if (!name) return;
  stage.setPointerCapture(event.pointerId);
  finger = { id: event.pointerId, name, from: state };
  follow(event);
};
stage.onpointermove = (event) => finger?.id === event.pointerId && follow(event);
const release = (isMeant) => (event) => {
  if (finger?.id !== event.pointerId) return;
  const { name, place, from } = finger;
  finger = null;
  glassUntil = performance.now() + GLASS.lingerMs;
  if (!isMeant) return become(from);
  // The page shows the mark first: building the figure takes a moment.
  const next = guide.put(from, name, place);
  state = next;
  setTimeout(() => state === next && become(next), 30);
};
stage.onpointerup = release(true);
stage.onpointercancel = release(false);

// ---- buttons ----
const guessBelow = ([x, y]) => guessSkeleton(pixelsOf(look.pictures.idle), { ...look.layout, neck: y, neckX: x }, "neck");
function toPick() {
  state = null;
  document.body.dataset.page = "pick";
}
$(".yes").onclick = () => {
  if (state.phase === "ask") become(guide.confirm(state, guessBelow));
  else if (state.phase === "cheer") become(guide.onward(state));
  else if (state.phase === "end") {
    if (!keepSkeleton(look.key, state.skeleton)) say("This browser keeps nothing. Copy it to have it later.");
    become({ ...state, phase: "done" });
  } else toPick();
};
$(".back").onclick = () => {
  say("");
  const before = guide.back(state);
  if (before) become(before);
  else toPick();
};
$(".over").onclick = () => become(guide.again(state));
$(".whole").onclick = () => become({ ...state, whole: true });
$(".choice").onclick = ({ target }) => {
  const button = target.closest("button");
  if (button) become(guide.swing(state, button.dataset.swings === "true"));
};
$(".copy").onclick = async () => {
  const button = $(".copy");
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(JSON.stringify(state.skeleton));
    button.textContent = "Copied";
  } catch {
    button.textContent = "Not copied. Tap to try again";
  }
  button.disabled = false;
};
fillCards();
