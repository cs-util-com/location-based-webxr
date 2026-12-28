// Variant A: the figure already moves by a guessed skeleton. A person says that
// it is good, or pulls the points of the skeleton to where they belong.
import { BUILT_IN, builtIn, drawn, fromFile, fromSaved, listSaved, pixelsOf, smaller } from "../theater-skeleton-shared/figures.js";
import { groundOf, toLine } from "../theater-skeleton-shared/ground.js";
import { guessSkeleton } from "../theater-skeleton-shared/guess.js";
import { createStage } from "../theater-skeleton-shared/stage.js";
import { DERIVED, keepSkeleton, keptSkeleton, LIMBS, MARKED, pointsOf, withLimb, withPoint } from "../theater-skeleton-shared/skeleton.js";

const NAMES = { neck: "Chin", crown: "Top of the head", crotch: "Where the legs part", shoulder: "shoulder", hand: "hand", foot: "foot", hip: "hip", elbow: "elbow", knee: "knee", arm: "arm", leg: "leg" };
/** The preview while a finger drags: small and coarse, so it is built at once. */
const QUICK = { px: 300, mesh: { rows: 100 }, everyMs: 120 };
/** Seconds of the demo at which a moved point shows best. */
const SHOWS = { head: 5.2, limb: 12.6 };
/** Px on the screen. */
const TOUCH = { point: 90, limb: 34, moved: 6 };
const LOUPE = { above: 96, zoom: 2.4, half: 66 };
/** Units of the drawing for one height of the picture. */
const UNIT = 1000;
const SURE = 0.5;

const $ = (id) => document.getElementById(id);
const [pick, loupe, sheet, hint, footer] = [$("pick"), $("loupe"), $("sheet"), $("hint"), document.querySelector("footer")];
const stage = createStage($("live"), (ms) => ($("live").dataset.ms = ms.toFixed(2)));

let look = null;
let quick = null;
let ground = null;
let guess = null;
let skeleton = null;
let before = [];
let more = false;
let limb = null;
let isKept = false;
let held = null;

const sideOf = (name) => (/[RL]$/.test(name) ? name.at(-1) : "M");
const nameOf = (name) => (sideOf(name) === "M" ? NAMES[name] : `${sideOf(name) === "R" ? "Right" : "Left"} ${NAMES[name.slice(0, -1)]}`);
const shownPoints = () => (more ? [...MARKED, ...DERIVED] : MARKED);
/** Lets the page paint once before something slow. */
const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (className, text, onclick) => el("button", { className, textContent: text, onclick });

// ---- the figure ----
async function take(load) {
  document.body.classList.add("is-busy");
  hint.textContent = "Getting it ready.";
  await painted();
  try {
    look = await load();
  } catch (e) {
    document.body.classList.remove("is-busy");
    say();
    return e.message;
  }
  quick = smaller(look, QUICK.px);
  const pixels = pixelsOf(look.pictures.idle);
  ground = groundOf(pixels);
  guess = guessSkeleton(pixels, look.layout, look.neckSeen);
  const kept = keptSkeleton(look.key);
  skeleton = kept ?? guess;
  [before, limb, isKept] = [[], null, kept !== null];
  await open("look");
  return null;
}

/** Shows a screen; the small copy of the fix screen is the quick one. */
async function open(screen) {
  document.body.dataset.screen = screen;
  document.body.classList.add("is-busy");
  render();
  await painted();
  stage.show([screen === "fix" ? { look: quick, skeleton, mesh: QUICK.mesh } : { look, skeleton }]);
  if (screen === "fix") stage.seek(SHOWS.limb);
  document.body.classList.remove("is-busy");
  render();
}

let waits = 0;
/** The copy goes on with the skeleton as it is now, a few times a second. */
function preview() {
  if (waits) return;
  waits = setTimeout(() => {
    waits = 0;
    if (document.body.dataset.screen === "fix") stage.change(0, skeleton);
  }, QUICK.everyMs);
}

function change(next) {
  before.push(skeleton);
  skeleton = next;
  preview();
  render();
}

// ---- the words and buttons of each screen ----
function say() {
  const isFix = document.body.dataset.screen === "fix";
  const unsure = MARKED.some((name) => skeleton?.sure[name] < SURE);
  if (document.body.classList.contains("is-busy")) hint.textContent = "Getting it ready.";
  else if (held?.isMoved) hint.textContent = nameOf(held.name);
  else if (!isFix) hint.textContent = isKept ? "" : "Its skeleton is a guess.";
  else hint.textContent = unsure ? "Pull the points into place. Hollow ones are unsure." : "Pull a point, or tap an arm or a leg.";
}

function render() {
  const isFix = document.body.dataset.screen === "fix";
  $("who").textContent = look?.name ?? "Figure";
  $("undo").disabled = before.length === 0;
  $("reset").disabled = JSON.stringify(skeleton) === JSON.stringify(guess);
  say();
  if (document.body.classList.contains("is-busy")) footer.replaceChildren();
  else if (isFix) footer.replaceChildren(...(limb ? limbParts() : fixParts()));
  else footer.replaceChildren(...lookParts());
  if (isFix) draw();
}

function lookParts() {
  const fix = button("link", "Fix", () => open("fix"));
  if (!isKept) return [el("h1", { textContent: "Does it move well?" }), button("btn btn--accent main", "Looks good", keep), fix];
  return [button("btn btn--accent main", "Next figure", choose), el("div", { className: "pair" }, fix, button("link", "Copy", copy))];
}

function keep() {
  isKept = keepSkeleton(look.key, skeleton);
  render();
  hint.textContent = isKept ? "Kept on this device." : "This browser keeps nothing. Copy it instead.";
  if (!isKept) footer.append(button("link", "Copy", copy));
}

async function copy({ currentTarget: from }) {
  const text = JSON.stringify(skeleton, null, 1);
  try {
    await navigator.clipboard.writeText(text);
    from.textContent = "Copied";
  } catch {
    showSheet("Copy this", el("textarea", { value: text, readOnly: true, onfocus: (e) => e.target.select() }));
  }
}

function fixParts() {
  const points = button("quiet", "More points", () => render((more = !more)));
  points.setAttribute("role", "switch");
  points.setAttribute("aria-checked", more);
  const done = button("btn btn--accent main", "Done", () => {
    isKept = false;
    open("look");
  });
  return [points, done];
}

function limbParts() {
  const { swings, front } = skeleton.limbs[limb];
  const choice = (label, options, value, set) => {
    const group = el("div", {}, ...options.map(([text, v]) => {
      const one = button("", text, () => v !== value && change(withLimb(skeleton, limb, set(v))));
      one.setAttribute("role", "radio");
      one.setAttribute("aria-checked", v === value);
      return one;
    }));
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", label);
    return group;
  };
  const box = el("div", { className: `limb side-${sideOf(limb)}` }, el("h2", { textContent: nameOf(limb) }),
    choice("Movement", [["Swings", true], ["Stays with the body", false]], swings, (v) => ({ swings: v })));
  // What stays is part of the body: neither in front of it nor behind.
  if (swings) box.append(choice("Place", [["In front", true], ["Behind", false]], front, (v) => ({ front: v })));
  return [box, button("btn btn--accent main", "OK", () => {
    limb = null;
    render();
  })];
}

// ---- the picture with the stick figure ----
/** The figure fills the drawing; `px` is one pixel of the screen in it. */
function draw() {
  const { idle } = look.pictures;
  const wide = (idle.width / idle.height) * UNIT;
  if (pick.dataset.key !== look.key) {
    pick.dataset.key = look.key;
    pick.innerHTML = `<image id="photo" href="${idle.toDataURL()}" x="${-wide / 2}" width="${wide}" height="${UNIT}"/><g id="bones"></g>`;
    pick.setAttribute("viewBox", `${-wide / 2 - 40} -40 ${wide + 80} ${UNIT + 80}`);
  }
  const px = 1 / pick.getScreenCTM().a;
  const all = pointsOf(skeleton, ground);
  const at = (name) => all[name].map((v) => v * UNIT);
  const line = (names, className, width) => `<polyline class="bone ${className}" stroke-width="${width * px}" points="${names.map(at).join(" ")}"/>`;
  const bones = [["neck", "crotch"], ["crown", "neck"], ["shoulderR", "neck", "shoulderL"], ["hipR", "crotch", "hipL"]].map((names) => [names, "side-M"]);
  for (const [name, names] of Object.entries(LIMBS)) bones.push([names, `side-${sideOf(name)}${skeleton.limbs[name].swings ? "" : " stays"}${limb === name ? " chosen" : ""}`]);
  const spots = shownPoints().map((name) => {
    const [x, y] = at(name);
    const isHeld = held?.isMoved && held.name === name;
    const kind = isHeld ? "held" : skeleton.sure[name] < SURE ? "unsure" : "";
    return `<circle class="spot side-${sideOf(name)} ${kind}" cx="${x}" cy="${y}" r="${(isHeld ? 5 : MARKED.includes(name) ? 9 : 6) * px}" stroke-width="${(isHeld ? 1.5 : 2.5) * px}"/>`;
  });
  $("bones").innerHTML = bones.map(([names, className]) => line(names, "under", className.includes("chosen") ? 13 : 7) + line(names, className, className.includes("chosen") ? 8 : 3.5)).join("") + spots.join("");
  for (const dotted of pick.querySelectorAll(".stays")) dotted.style.strokeDasharray = `${0.1 * px} ${8 * px}`;
}

const placeOf = (e) => {
  const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(pick.getScreenCTM().inverse());
  return [x / UNIT, y / UNIT];
};
const nearest = (list, far) => list.map((name) => [far(name), name]).sort(([a], [b]) => a - b)[0];

pick.addEventListener("pointerdown", (e) => {
  if (held || document.body.classList.contains("is-busy")) return;
  const [all, place] = [pointsOf(skeleton, ground), placeOf(e)];
  const px = 1 / (pick.getScreenCTM().a * UNIT);
  const [far, name] = nearest(shownPoints(), (n) => Math.hypot(all[n][0] - place[0], all[n][1] - place[1]));
  const [aside, bone] = nearest(Object.keys(LIMBS), (n) => Math.min(...[0, 1].map((i) => toLine(...place, all[LIMBS[n][i]], all[LIMBS[n][i + 1]]))));
  pick.setPointerCapture(e.pointerId);
  held = { id: e.pointerId, from: [e.clientX, e.clientY], place, name: far < TOUCH.point * px ? name : null, start: all[name], limb: aside < TOUCH.limb * px ? bone : null, was: skeleton, isMoved: false };
});
pick.addEventListener("pointermove", (e) => {
  if (e.pointerId !== held?.id || !held.name) return;
  if (!held.isMoved) {
    if (Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < TOUCH.moved) return;
    held.isMoved = true;
    limb = null;
    stage.seek(["neck", "crown"].includes(held.name) ? SHOWS.head : SHOWS.limb);
    render();
  }
  // It moves as far as the finger does, wherever that took hold of it.
  const [x, y] = placeOf(e);
  const edge = ground.w / ground.h / 2;
  const to = [Math.max(-edge, Math.min(edge, held.start[0] + x - held.place[0])), Math.max(0, Math.min(1, held.start[1] + y - held.place[1]))];
  skeleton = withPoint(skeleton, held.name, to.map((v) => Math.round(v * 1e4) / 1e4));
  preview();
  draw();
  magnify(e, to);
});
function letGo(e) {
  if (e.pointerId !== held?.id) return;
  const { isMoved, was, limb: tapped } = held;
  held = null;
  loupe.toggleAttribute("hidden", true);
  if (e.type === "pointercancel") skeleton = was;
  else if (isMoved) before.push(was);
  else limb = tapped;
  if (isMoved) preview();
  render();
}
for (const end of ["pointerup", "pointercancel"]) pick.addEventListener(end, letGo);

/** What is under the finger, above it; at the top edge beside it. */
function magnify(e, [px, py]) {
  const box = $("still").getBoundingClientRect();
  const [x, y] = [e.clientX - box.left, e.clientY - box.top];
  const isHigh = y < LOUPE.above + LOUPE.half;
  const aside = isHigh ? (x > box.width / 2 ? -LOUPE.above : LOUPE.above) : 0;
  loupe.style.left = `${Math.max(LOUPE.half, Math.min(box.width - LOUPE.half, x + aside))}px`;
  loupe.style.top = `${Math.max(LOUPE.half, isHigh ? y : y - LOUPE.above)}px`;
  const seen = (2 * LOUPE.half) / LOUPE.zoom / pick.getScreenCTM().a;
  // The bare picture and a small ring: the bones would hide the spot.
  loupe.innerHTML = `<use href="#photo"/><circle class="spot held side-${sideOf(held.name)}" cx="${px * UNIT}" cy="${py * UNIT}" r="${seen / 14}" stroke-width="${seen / 44}"/>`;
  loupe.setAttribute("viewBox", `${px * UNIT - seen / 2} ${py * UNIT - seen / 2} ${seen} ${seen}`);
  loupe.toggleAttribute("hidden", false);
}

$("undo").onclick = () => {
  skeleton = before.pop();
  preview();
  render();
};
$("reset").onclick = () => change(guess);
addEventListener("resize", () => look && render());

// ---- who ----
function showSheet(title, ...parts) {
  const close = button("round", "\u2715", () => sheet.close());
  close.setAttribute("aria-label", "Close");
  sheet.replaceChildren(el("header", {}, el("h2", { textContent: title }), close), ...parts);
  if (!sheet.open) sheet.showModal();
}
async function choose() {
  const bad = el("p", { className: "bad", hidden: true });
  const row = (text, load) => button("deed", text, async () => {
    const problem = await take(load);
    if (problem === null) return sheet.close();
    bad.textContent = problem;
    bad.hidden = false;
  });
  const saved = el("div", {}, el("p", { className: "dim", textContent: "Looking for your characters." }));
  $("file").onchange = async ({ target }) => {
    const [file] = target.files;
    target.value = "";
    if (file) await row("", () => fromFile(file)).onclick();
  };
  showSheet("Who?", bad, saved, button("deed", "Open a picture", () => $("file").click()), ...BUILT_IN.map(({ id, name }) => row(name, () => builtIn(id))), row("Robot", () => drawn("robot")));
  try {
    const list = await listSaved();
    saved.replaceChildren(...(list.length ? list.map((one) => row(one.name, () => fromSaved(one))) : [el("p", { className: "dim", textContent: "No characters are saved on this device yet." })]));
  } catch (e) {
    saved.replaceChildren(el("p", { className: "dim", textContent: e.message }));
  }
}
$("who").onclick = choose;

const [first] = await listSaved().catch(() => []);
const problem = await take(() => (first ? fromSaved(first) : builtIn("king")));
if (problem !== null) await take(() => builtIn("king"));
