// The page: the puppet on the table, its pins, and the way to the stage.
import { createHistory } from "../theater-pins-a-timeline/history.js";
import { builtIn, pixelsOf, smaller } from "../theater-skeleton-shared/figures.js";
import { groundOf } from "../theater-skeleton-shared/ground.js";
import { guessSkeleton } from "../theater-skeleton-shared/guess.js";
import { partsOf } from "../theater-skeleton-shared/parts.js";
import { keepSkeleton, keptSkeleton, pointsOf, withLimb } from "../theater-skeleton-shared/skeleton.js";
import { heldBack, movedTo, partAt, PARTS, swing, turnOf } from "./grab.js";
import { createPicker, thumbOf } from "./picker.js";
import { createView } from "./view.js";

const $ = (id) => document.getElementById(id);
const [table, pins, bubble, glass, hint] = ["table", "pins", "bubble", "glass", "hint"].map($);
/** A pin is small to see and large to hit; page pixels. */
const HIT = 24;
const NEAR = 18;
/** Less than this is a tap. */
const TAP = 6;
const GLASS = { px: 132, zoom: 2.4, away: 112 };
/** While a pin moves, the part sways so far about it and so fast. */
const SWAY = { most: 0.24, speed: 5.5 };
/** The hem of a robe follows a leg only half of the way before it tears. */
const ROBE = 0.5;
/** The figure as it lies there, and one quick enough to build under a finger. */
const FINE = { px: 800, mesh: { rows: 120 } };
const QUICK = { px: 420, mesh: { rows: 100, triangles: 500 } };
/** The fine figure is built when the finger has rested so long. */
const REST_MS = 900;
const SAY = {
  start: "Pull an arm, a leg or the head.",
  pull: "Bends in the wrong place? Drag its pin.",
  pin: "Let go where it should bend.",
  end: (word) => `Let go on the ${word}.`,
  lost: "This browser keeps nothing. Copy it on the stage.",
  tape: "This arm is taped to the body. Tap the tape to change that.",
  body: "This part stays. Pull an arm, a leg or the head.",
  stage: "Tap the figure to put it back on the table.",
};
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isTaped = (part) => part.startsWith("arm") && !doc.now.limbs[part].swings;

// The figure on the table, and what follows from it.
let doc, look, fineLook, quickLook, guess, ground, points, parts, box;
/** What the finger holds, and the part whose pin was tapped. */
let [grip, open] = [null, null];
let stands = false;
let [isRough, isKept] = [false, true];
let due = { quick: false, fineAt: Infinity, notBefore: 0 };
const turns = Object.fromEntries(Object.keys(PARTS).map((part) => [part, { angle: 0, speed: 0 }]));

const say = (text) => hint.textContent === text || (hint.textContent = text);
const sayStart = () => say(isKept ? SAY.start : SAY.lost);
const toPage = ([x, y]) => [box.x + x * box.scale, box.y + y * box.scale];
const toPicture = ([x, y]) => [(x - box.x) / box.scale, (y - box.y) / box.scale];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/** Where the pin of a part is to be touched: its tape lies on the upper arm. */
const pinAt = (part) => toPage(isTaped(part) ? mix(points[PARTS[part].pin], points[`elbow${part.at(-1)}`], 0.45) : points[PARTS[part].pin]);

const view = createView($("view"), tick);
const openPicker = createPicker($("picker"), async (load) => {
  say("One moment.");
  // The words first: finding the parts takes a while.
  await new Promise((done) => setTimeout(done, 40));
  try {
    take(await load());
  } catch (error) {
    say(`${error.message} The figure from before is still here.`);
  }
});

function take(next) {
  const pixels = pixelsOf(next.pictures.idle);
  const first = guessSkeleton(pixels, next.layout, next.neckSeen);
  const skeleton = keptSkeleton(next.key) ?? first;
  [look, fineLook, quickLook, guess, ground] = [next, smaller(next, FINE.px), smaller(next, QUICK.px), first, groundOf(pixels, QUICK.mesh.rows)];
  doc = createHistory(skeleton);
  $("who").replaceChildren(thumbOf(look), Object.assign(document.createElement("span"), { textContent: look.name }));
  openBubble(null);
  build(false);
  refresh();
  sayStart();
  if (!calm) Object.keys(PARTS).filter((part) => !isTaped(part)).forEach((part, n) => setTimeout(() => (turns[part].speed += n % 2 ? 1.9 : -1.9), 350 + n * 130));
}

// ---- the figure ----
function build(quick, skeleton = doc.now) {
  points = pointsOf(skeleton, ground);
  parts = partsOf(ground, points, skeleton.limbs);
  view.show(quick ? quickLook : fineLook, skeleton, (points.footR[0] + points.footL[0]) / 2, (quick ? QUICK : FINE).mesh);
  isRough = quick;
}
function change(skeleton) {
  doc.change(skeleton, "step");
  settle();
}
/** A step a person made: kept at once, built finely when the finger rests. */
function settle() {
  isKept = keepSkeleton(look.key, doc.now);
  build(true);
  due.fineAt = performance.now() + REST_MS;
  refresh();
  sayStart();
}

function tick(dt, now) {
  if (!look || stands) return;
  if (grip?.kind === "pin" && grip.moved && due.quick && now > due.notBefore) {
    const began = performance.now();
    build(true, grip.skeleton);
    // Never more than half of the time: the finger comes first.
    due = { ...due, quick: false, notBefore: now + 2 * (performance.now() - began) };
  }
  if (!grip && now > due.fineAt) {
    due.fineAt = Infinity;
    if (isRough) build(false);
  }
  const how = calm ? { drag: 30 } : undefined;
  for (const part of Object.keys(PARTS)) {
    if (grip?.part === part && grip.kind === "pull") turns[part] = { angle: grip.angle, speed: 0 };
    else if (grip?.part === part && grip.moved && !isTaped(part)) turns[part] = { angle: SWAY.most * Math.sin(((now - grip.since) / 1000) * SWAY.speed), speed: 0 };
    else turns[part] = swing(turns[part], dt, how);
    view.pose[part] = turns[part].angle;
  }
  view.held = grip?.part ?? null;
}

// ---- what lies on the figure ----
function lay() {
  const [W, H] = [innerWidth, innerHeight];
  const flat = W > H && H <= 500;
  const room = flat ? { top: 16, bottom: 16, side: 186 } : { top: 124, bottom: 92, side: 16 };
  const { width, height } = look.pictures.idle;
  const scale = Math.min(H - room.top - room.bottom, ((W - 2 * room.side) * height) / width);
  box = { x: W / 2, y: room.top + (H - room.top - room.bottom - scale) / 2, scale };
  view.lay(box);
}
function place(node, [x, y]) {
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
}
function refresh() {
  if (!look) return;
  lay();
  for (const [part, { pin, end }] of Object.entries(PARTS)) {
    const node = pins.querySelector(`[data-part="${part}"]`);
    const taped = isTaped(part);
    node.classList.toggle("taped", taped);
    node.classList.toggle("open", open === part);
    node.setAttribute("aria-expanded", String(open === part));
    place(node, pinAt(part));
    if (taped) {
      const [a, b] = [points[pin], points[`elbow${part.at(-1)}`]];
      node.style.setProperty("--lies", `${(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI - 90}deg`);
    }
    if (open === part) place(ring, toPage(points[end]));
  }
  ring.hidden = open === null || isTaped(open);
  $("undo").disabled = doc.undoable === null;
  $("guess").hidden = JSON.stringify([doc.now.points, doc.now.limbs]) === JSON.stringify([guess.points, guess.limbs]);
}
function openBubble(part) {
  open = part;
  bubble.hidden = part === null;
  if (part === null) return;
  const { end, word } = PARTS[part];
  bubble.textContent = isTaped(part) ? "" : `Drag the red ring to the ${word}.`;
  if (part.startsWith("arm")) {
    const taped = isTaped(part);
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: taped ? "Let it swing" : "Tape it to the body" });
    button.addEventListener("click", () => {
      openBubble(null);
      change(withLimb(doc.now, part, { swings: taped }));
      if (taped && !calm) turns[part].speed = 3;
    });
    bubble.prepend(button);
  }
  // On the side of the pin where the part and its ring are not.
  const [x, y] = pinAt(part);
  const [w, h] = [bubble.offsetWidth, bubble.offsetHeight];
  const below = toPage(points[end])[1] < y;
  const top = below ? y + 30 : y - 30 - h;
  place(bubble, [Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)), Math.max(8, Math.min(innerHeight - h - 8, top))]);
}
function drawGlass(point, [x, y]) {
  const [ratio, { idle }] = [2, look.pictures];
  glass.width = glass.height = GLASS.px * ratio;
  const pen = glass.getContext("2d");
  pen.setTransform(ratio, 0, 0, ratio, glass.width / 2, glass.height / 2);
  pen.fillStyle = "#dcb486";
  pen.fillRect(-GLASS.px, -GLASS.px, 2 * GLASS.px, 2 * GLASS.px);
  const high = box.scale * GLASS.zoom;
  const wide = (high * idle.width) / idle.height;
  pen.drawImage(idle, -wide / 2 - point[0] * high, -point[1] * high, wide, high);
  const aim = new Path2D("M9 0A9 9 0 1 1-9 0A9 9 0 1 1 9 0H18M-9 0H-18M0 9V18M0-9V-18");
  for (const [colour, width] of [["#fffaf0", 5], ["#b3261e", 2]]) {
    [pen.strokeStyle, pen.lineWidth] = [colour, width];
    pen.stroke(aim);
  }
  // Above the finger; near the top beside it, where there is more room.
  const above = y - GLASS.away - GLASS.px / 2 > (innerHeight > 500 ? 96 : 4);
  place(glass, above ? [Math.max(70, Math.min(innerWidth - 70, x)), y - GLASS.away] : [x + (x > innerWidth / 2 ? -GLASS.away : GLASS.away), Math.max(70, y)]);
}

// ---- the finger ----
function gripAt(at) {
  if (open && !ring.hidden && apart(at, toPage(points[PARTS[open].end])) < HIT) return { kind: "pin", part: open, name: PARTS[open].end };
  const near = Object.keys(PARTS).map((part) => [part, apart(at, pinAt(part))]).sort((a, b) => a[1] - b[1])[0];
  if (near[1] < HIT) return { kind: isTaped(near[0]) ? "tape" : "pin", part: near[0], name: PARTS[near[0]].pin };
  const part = partAt(ground, parts, points, toPicture(at), NEAR / box.scale);
  if (part === null) return null;
  return { kind: part === "body" ? "body" : isTaped(part) ? "tape" : "pull", part };
}
const nodeOf = ({ part, name }) => (name === PARTS[part]?.end ? ring : pins.querySelector(`[data-part="${part}"]`));

table.addEventListener("pointerdown", (event) => {
  if (stands) return void stand(false);
  if (event.target.closest("#bubble") || grip || !look) return;
  const at = [event.clientX, event.clientY];
  const found = gripAt(at);
  if (!found) return void (openBubble(null), refresh());
  event.preventDefault();
  table.setPointerCapture(event.pointerId);
  grip = { ...found, id: event.pointerId, from: at, moved: false, since: performance.now(), angle: 0, skeleton: doc.now };
  if (grip.kind === "pin") nodeOf(grip).classList.add("held");
  if (grip.kind === "pull") grip.start = turns[grip.part].angle;
});
table.addEventListener("pointermove", (event) => {
  if (grip?.id !== event.pointerId) return;
  const at = [event.clientX, event.clientY];
  const isFirst = !grip.moved && apart(at, grip.from) >= TAP;
  if (!grip.moved && !isFirst) return;
  grip.moved = true;
  const { kind, part, name } = grip;
  if (isFirst) {
    if (!(kind === "pin" && name === PARTS[part].end)) openBubble(null);
    bubble.hidden = true;
    if (kind === "pin") grip.point = points[name];
    say(kind === "pin" && name !== PARTS[part].pin ? SAY.end(PARTS[part].word) : SAY[kind]);
    ring.hidden = kind !== "pin" || open === null;
  }
  if (kind === "pull") {
    const pin = toPage(points[PARTS[part].pin]);
    grip.angle = heldBack(grip.start + turnOf(pin, grip.from, at), PARTS[part].most * (parts.robe && part.startsWith("leg") ? ROBE : 1));
  } else if (kind === "pin") {
    const to = [grip.point[0] + (at[0] - grip.from[0]) / box.scale, grip.point[1] + (at[1] - grip.from[1]) / box.scale];
    grip.skeleton = movedTo(doc.now, points, name, to, look.pictures.idle.width / look.pictures.idle.height / 2);
    const now = grip.skeleton.points[name];
    place(nodeOf(grip), toPage(now));
    glass.hidden = false;
    drawGlass(now, at);
    due.quick = true;
  }
});
function letGo(event) {
  if (grip?.id !== event.pointerId) return;
  const was = grip;
  grip = null;
  glass.hidden = true;
  nodeOf(was)?.classList.remove("held");
  const isDone = event.type === "pointerup";
  if (was.kind === "pin" && was.moved) {
    if (isDone) change(was.skeleton);
    else build(true);
  } else if (isDone && !was.moved) openBubble(was.name && open !== was.part ? was.part : null);
  if (was.moved && open) openBubble(open);
  refresh();
}
table.addEventListener("pointerup", letGo);
table.addEventListener("pointercancel", letGo);

function stand(on) {
  stands = on;
  if (on && isRough) build(false);
  due.fineAt = Infinity;
  openBubble(null);
  document.body.classList.toggle("stands", on);
  view.stand(on);
  $("walk").textContent = on ? "Back to the table" : "Let it walk";
  $("copy").hidden = !on;
  $("copy").textContent = "Copy";
  if (on) say(SAY.stage);
  else sayStart();
  refresh();
}

// ---- the page ----
const ring = Object.assign(document.createElement("div"), { className: "pin ring", hidden: true });
for (const part of Object.keys(PARTS)) {
  const node = Object.assign(document.createElement("button"), { type: "button", className: "pin" });
  node.dataset.part = part;
  node.setAttribute("aria-label", `Pin of the ${part === "head" ? "head" : `${part.slice(0, 3)} on the ${part.endsWith("R") ? "left" : "right"}`}`);
  // A finger is handled by the table; this is the Enter key.
  node.addEventListener("click", (event) => event.detail === 0 && (openBubble(open === part ? null : part), refresh()));
  pins.append(node);
}
pins.append(ring);
$("who").addEventListener("click", openPicker);
$("walk").addEventListener("click", () => look && stand(!stands));
$("undo").addEventListener("click", () => {
  doc.undo();
  openBubble(null);
  settle();
});
$("guess").addEventListener("click", () => (openBubble(null), change(guess)));
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(doc.now));
    $("copy").textContent = "Copied";
  } catch {
    $("copy").textContent = "Not allowed";
  }
});
addEventListener("resize", () => {
  openBubble(null);
  refresh();
});
take(builtIn("king"));
